import { MapContainer, TileLayer, Marker, Circle, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import { useEffect } from 'react';

const pinIcon = L.icon({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

/** Zoom según radio: radio chico → más cerca (máx precisión calle) */
function zoomForRadius(radiusM: number) {
  if (radiusM <= 150) return 18;
  if (radiusM <= 300) return 17;
  if (radiusM <= 600) return 16;
  return 15;
}

function ClickHandler({ onPick }: { onPick?: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e) {
      onPick?.(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

function Recenter({
  lat,
  lng,
  radiusM,
  precisionZoom,
}: {
  lat: number;
  lng: number;
  radiusM: number;
  precisionZoom?: boolean;
}) {
  const map = useMap();
  useEffect(() => {
    const z = precisionZoom ? Math.max(zoomForRadius(radiusM), 17) : zoomForRadius(radiusM);
    map.flyTo([lat, lng], z, { duration: 0.75 });
  }, [lat, lng, radiusM, precisionZoom, map]);
  return null;
}

export function GeofenceMap({
  lat,
  lng,
  radiusM,
  onPick,
  height = 320,
  precisionZoom = false,
}: {
  lat: number;
  lng: number;
  radiusM: number;
  onPick?: (lat: number, lng: number) => void;
  height?: number;
  precisionZoom?: boolean;
}) {
  const safeLat = Number.isFinite(lat) ? lat : -12.0464;
  const safeLng = Number.isFinite(lng) ? lng : -77.0428;
  const safeRadius = Number.isFinite(radiusM) && radiusM >= 100 ? radiusM : 500;

  return (
    <div
      style={{ height }}
      className="relative overflow-hidden rounded-2xl border border-digiya-line shadow-sm"
    >
      <MapContainer
        center={[safeLat, safeLng]}
        zoom={zoomForRadius(safeRadius)}
        scrollWheelZoom
        style={{ height: '100%', width: '100%' }}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Recenter
          lat={safeLat}
          lng={safeLng}
          radiusM={safeRadius}
          precisionZoom={precisionZoom}
        />
        <Marker
          position={[safeLat, safeLng]}
          icon={pinIcon}
          draggable={!!onPick}
          eventHandlers={{
            dragend: (e) => {
              const m = e.target as L.Marker;
              const pos = m.getLatLng();
              onPick?.(pos.lat, pos.lng);
            },
          }}
        />
        <Circle
          center={[safeLat, safeLng]}
          radius={safeRadius}
          pathOptions={{ color: '#0d3d30', fillColor: '#5ee2b0', fillOpacity: 0.22 }}
        />
        {onPick ? <ClickHandler onPick={onPick} /> : null}
      </MapContainer>
      {onPick ? (
        <p className="pointer-events-none absolute bottom-2 left-2 right-2 rounded-lg bg-white/90 px-2 py-1.5 text-[11px] font-medium text-digiya-forest shadow-sm backdrop-blur">
          Arrastra el pin o haz clic en el mapa para precisión de calle (±5–15 m)
        </p>
      ) : null}
    </div>
  );
}
