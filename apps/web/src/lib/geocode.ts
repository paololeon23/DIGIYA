/** Geocoding multi-fuente (2026): Photon + Open-Meteo + Nominatim */

export type GeoHit = {
  lat: number;
  lng: number;
  display_name: string;
  precision: 'street' | 'place' | 'approx';
};

function cleanQuery(address: string) {
  return address.replace(/\s+/g, ' ').trim();
}

async function fromPhoton(q: string): Promise<GeoHit[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lang=es`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    features?: Array<{
      geometry: { coordinates: [number, number] };
      properties: {
        name?: string;
        street?: string;
        housenumber?: string;
        city?: string;
        district?: string;
        state?: string;
        country?: string;
        type?: string;
      };
    }>;
  };
  return (data.features || []).map((f) => {
    const p = f.properties;
    const parts = [
      [p.street, p.housenumber].filter(Boolean).join(' '),
      p.name,
      p.district,
      p.city,
      p.state,
      p.country,
    ].filter(Boolean);
    const streetLevel = !!(p.street || p.housenumber);
    return {
      lat: f.geometry.coordinates[1],
      lng: f.geometry.coordinates[0],
      display_name: parts.join(', ') || q,
      precision: streetLevel ? 'street' : 'place',
    } satisfies GeoHit;
  });
}

async function fromOpenMeteo(q: string): Promise<GeoHit[]> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
    q,
  )}&count=5&language=es&format=json`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    results?: Array<{
      latitude: number;
      longitude: number;
      name: string;
      admin1?: string;
      country?: string;
    }>;
  };
  return (data.results || []).map((hit) => ({
    lat: hit.latitude,
    lng: hit.longitude,
    display_name: [hit.name, hit.admin1, hit.country].filter(Boolean).join(', '),
    precision: 'place' as const,
  }));
}

async function fromNominatim(q: string): Promise<GeoHit[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&q=${encodeURIComponent(q)}`;
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const arr = (await res.json()) as Array<{
      lat: string;
      lon: string;
      display_name: string;
      type?: string;
      class?: string;
    }>;
    return arr.map((hit) => ({
      lat: Number(hit.lat),
      lng: Number(hit.lon),
      display_name: hit.display_name,
      precision:
        hit.type === 'house' || hit.class === 'building' || hit.type === 'yes'
          ? 'street'
          : 'place',
    }));
  } catch {
    return [];
  }
}

/** Variantes de búsqueda para calles locales (ej. Trujillo) */
function queryVariants(address: string): string[] {
  const q = cleanQuery(address);
  const variants = [q];
  // Si no menciona país/ciudad, reforzar Perú
  if (!/per[uú]/i.test(q)) variants.push(`${q}, Peru`);
  if (!/trujillo/i.test(q) && /jorge\s*ch[aá]vez/i.test(q)) {
    variants.push(`${q}, Trujillo, Peru`);
  }
  // Solo ciudad+país si la dirección es larga
  const cityMatch = q.match(/([^,]+),\s*([^,]+),\s*per[uú]/i);
  if (cityMatch) variants.push(`${cityMatch[1].trim()}, ${cityMatch[2].trim()}, Peru`);
  return [...new Set(variants)];
}

export async function searchPlaces(address: string): Promise<GeoHit[]> {
  const variants = queryVariants(address);
  const hits: GeoHit[] = [];
  const seen = new Set<string>();

  for (const q of variants) {
    const batch = [
      ...(await fromPhoton(q)),
      ...(await fromOpenMeteo(q)),
      ...(await fromNominatim(q)),
    ];
    for (const h of batch) {
      const key = `${h.lat.toFixed(5)},${h.lng.toFixed(5)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push(h);
    }
    if (hits.length >= 5) break;
  }

  // Preferir resultados a nivel calle
  hits.sort((a, b) => {
    const score = (x: GeoHit) => (x.precision === 'street' ? 0 : x.precision === 'place' ? 1 : 2);
    return score(a) - score(b);
  });

  return hits.slice(0, 6);
}

export async function geocodeAddress(address: string): Promise<GeoHit> {
  const hits = await searchPlaces(address);
  if (!hits.length) {
    throw new Error(
      'No se encontraron coordenadas. Prueba “Ciudad, Perú”, o haz clic en el mapa / usa tu ubicación.',
    );
  }
  return hits[0];
}
