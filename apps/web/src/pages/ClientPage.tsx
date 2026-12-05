import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import {
  ensureNotificationPermission,
  geoErrorMessage,
  getCustomerIdForBranch,
  getDeviceId,
  requestCurrentPosition,
  setCustomerIdForBranch,
  showLocalNotification,
  watchPosition,
} from '../lib/device';
import type { Branch, Business, Campaign } from '../types';

const CAFE_HERO =
  'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80';

function isPrivateBrowsing(): boolean {
  try {
    localStorage.setItem('__digiya_t', '1');
    localStorage.removeItem('__digiya_t');
  } catch {
    return true;
  }
  // iOS Safari privada: a menudo no hay serviceWorker o está restringido
  try {
    if (!navigator.cookieEnabled) return true;
  } catch {
    return true;
  }
  return false;
}

export function ClientPage() {
  const { slug = '' } = useParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [branch, setBranch] = useState<Branch | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [geoOk, setGeoOk] = useState(false);
  const [privateMode] = useState(() => isPrivateBrowsing());
  const [geoStatus, setGeoStatus] = useState('');
  const watchId = useRef<number | null>(null);
  const lastNotify = useRef(0);
  const customerIdRef = useRef('');

  const featured = campaigns[0];
  const photo = (branch?.photo_url || featured?.image_url || '').trim();
  const heroImg = photo || CAFE_HERO;
  const logo = (branch?.logo_url || business?.logo_url || '').trim();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const data = await api.getBranchBySlug(slug);
        if (cancelled) return;
        setBranch(data.branch);
        setBusiness(data.business);
        setCampaigns(data.campaigns);
        const existing = getCustomerIdForBranch(data.branch.id);
        if (existing) {
          customerIdRef.current = existing;
          setDone(true);
        }
      } catch (e) {
        if (!cancelled) setError(String((e as Error).message || e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    if (!done) return;
    const tick = async () => {
      try {
        const { items } = await api.pollNotifications(getDeviceId());
        for (const n of items) {
          await showLocalNotification(n.title, n.body, n.url);
          setStatus('Nueva promo recibida');
        }
      } catch {
        /* ignore */
      }
    };
    void tick();
    const id = window.setInterval(tick, 5000);
    return () => window.clearInterval(id);
  }, [done]);

  useEffect(() => {
    return () => {
      if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    };
  }, []);

  async function startGeofence(cid: string, br: Branch) {
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    setGeoStatus('Buscando GPS…');
    watchId.current = watchPosition(
      async (coords) => {
        setGeoOk(true);
        setGeoStatus(`GPS activo (±${Math.round(coords.accuracy)} m)`);
        try {
          const result = await api.checkGeofence({
            customer_id: cid,
            branch_id: br.id,
            lat: coords.latitude,
            lng: coords.longitude,
            accuracy_m: coords.accuracy,
          });
          if (result.inside) setGeoStatus(`Cerca del local · ${result.distance_m} m`);
          else if (result.distance_m != null) setGeoStatus(`A ${result.distance_m} m`);
          if (result.notified && result.notification) {
            const now = Date.now();
            if (now - lastNotify.current > 10000) {
              lastNotify.current = now;
              await showLocalNotification(
                result.notification.title,
                result.notification.body,
                result.notification.url,
              );
            }
          }
        } catch (e) {
          setGeoStatus(String((e as Error).message || e));
        }
      },
      (err) => setGeoStatus(geoErrorMessage(err)),
    );
  }

  async function activateSimple() {
    if (!branch) return;
    if (privateMode) {
      setError(
        'Cierra Navegación privada y abre el link otra vez. En privada el iPhone bloquea la ubicación.',
      );
      return;
    }
    if (!name.trim()) {
      setError('Escribe tu nombre');
      return;
    }
    if (!consent) {
      setError('Marca que aceptas recibir promociones');
      return;
    }

    setError('');
    setBusy(true);

    try {
      setStatus('Registrando…');
      const deviceId = getDeviceId();
      const customer = await api.registerCustomer(deviceId, branch.id, name.trim());
      customerIdRef.current = customer.id;
      setCustomerIdForBranch(branch.id, customer.id);
      await api.saveConsent(customer.id);

      let locationOn = false;
      setStatus('Cuando salga el aviso → toca Permitir');
      try {
        await requestCurrentPosition();
        locationOn = true;
        setGeoOk(true);
        setGeoStatus('Ubicación ON');
      } catch (geoErr) {
        setGeoOk(false);
        setGeoStatus(geoErrorMessage(geoErr));
      }

      setStatus('Avisos: toca Permitir');
      const notifOn = await ensureNotificationPermission();
      await api.savePushSubscription({
        customer_id: customer.id,
        branch_id: branch.id,
        device_id: deviceId,
        endpoint: `local://${deviceId}`,
        keys: { source: 'web', name: name.trim() },
      });

      setDone(true);
      if (locationOn) {
        await startGeofence(customer.id, branch);
        setStatus(
          notifOn
            ? `Listo, ${name.trim()}. Ya te llegarán las promos.`
            : `Listo, ${name.trim()}. Registro OK. Activa avisos en Ajustes si quieres notificaciones.`,
        );
      } else {
        setStatus(
          `Listo, ${name.trim()}. Quedaste registrado. Para GPS: cierra privada y en Ajustes → Safari → Ubicación → Permitir, luego reintenta abajo.`,
        );
      }
    } catch (e) {
      setError(String((e as Error).message || e));
      setStatus('');
    } finally {
      setBusy(false);
    }
  }

  async function retryGeo() {
    if (!branch || !customerIdRef.current) return;
    if (privateMode) {
      setError('Sal de Navegación privada primero.');
      return;
    }
    setBusy(true);
    setError('');
    setStatus('Toca Permitir en el aviso…');
    try {
      await requestCurrentPosition();
      setGeoOk(true);
      setGeoStatus('Ubicación ON');
      await startGeofence(customerIdRef.current, branch);
      setStatus('Ubicación activada. Perfecto.');
    } catch (e) {
      setError(geoErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!done || !branch || !customerIdRef.current || !geoOk) return;
    void startGeofence(customerIdRef.current, branch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, branch?.id, geoOk]);

  if (loading) {
    return (
      <main className="cafe-skin flex min-h-screen items-center justify-center px-6">
        <p className="text-sm text-[#6b5344]">Cargando…</p>
      </main>
    );
  }

  if (error && !branch) {
    return (
      <main className="cafe-skin mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
        <p className="text-[#9a3412]">{error}</p>
        <Link className="mt-3 font-semibold underline" to="/admin">
          Panel DIGIYA
        </Link>
      </main>
    );
  }

  return (
    <main className="cafe-skin relative min-h-screen pb-16">
      <section className="relative h-[38vh] min-h-[240px] w-full overflow-hidden bg-[#3b2416]">
        <img
          src={heroImg}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.opacity = '0';
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#2a1810] via-[#2a1810]/55 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 px-5 pb-8">
          <div className="flex items-center gap-3">
            {logo ? (
              <img src={logo} alt="" className="h-12 w-12 rounded-2xl object-cover" />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f3e6d8] font-display text-xl">
                {(branch?.name || 'C').slice(0, 1)}
              </div>
            )}
            <div>
              <p className="text-[10px] font-semibold tracking-widest text-[#e8c9a8] uppercase">
                Cafetería
              </p>
              <h1 className="font-display text-3xl text-white">{branch?.name}</h1>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto -mt-5 max-w-md px-4">
        {privateMode && (
          <div className="mb-3 rounded-2xl bg-[#9a3412] px-4 py-3 text-sm text-white">
            Estás en <strong>Navegación privada</strong>. El GPS no funciona ahí. Cierra la
            privada, abre otra vez el link normal y listo.
          </div>
        )}

        <article className="cafe-card overflow-hidden">
          <div className="border-b border-[#eadfce] bg-[#faf4ec] px-5 py-3 text-[11px] font-semibold tracking-widest text-[#8b6914] uppercase">
            Promo del día
          </div>
          <div className="space-y-2 px-5 py-5">
            {featured ? (
              <>
                <h2 className="font-display text-2xl text-[#2a1810]">{featured.title}</h2>
                {featured.price ? (
                  <p className="text-3xl font-bold text-[#b45309]">S/ {featured.price}</p>
                ) : null}
                <p className="text-sm text-[#6b5344]">{featured.description}</p>
              </>
            ) : (
              <p className="text-sm text-[#6b5344]">Sin promo activa.</p>
            )}
          </div>
        </article>

        {!done ? (
          <section className="cafe-card mt-4 space-y-3 p-5">
            <h3 className="text-lg font-semibold text-[#2a1810]">Recibir promociones</h3>
            <p className="text-sm text-[#6b5344]">
              Pon tu nombre y activa. En los avisos del celular toca <strong>Permitir</strong>.
            </p>
            <label>
              <span className="mb-1 block text-xs font-semibold tracking-wide text-[#8a7260] uppercase">
                Tu nombre
              </span>
              <input
                className="w-full rounded-xl border border-[#eadfce] bg-white px-3 py-3 text-[15px] outline-none focus:border-[#8b5a2b]"
                placeholder="Ej. Paolo"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
              />
            </label>
            <label className="flex items-start gap-3 rounded-xl bg-[#f3e6d8]/70 p-3 text-sm">
              <input
                type="checkbox"
                className="mt-1 accent-[#8b5a2b]"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                Quiero recibir promos de <strong>{branch?.name}</strong>
              </span>
            </label>
            {error ? <p className="text-sm text-[#9a3412]">{error}</p> : null}
            {status ? <p className="text-sm text-[#3b2416]">{status}</p> : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => void activateSimple()}
              className="cafe-btn w-full"
            >
              {busy ? 'Activando…' : 'Activar y recibir promos'}
            </button>
          </section>
        ) : (
          <section className="cafe-card mt-4 space-y-3 bg-[#f3faf4] p-5">
            <h3 className="font-semibold text-[#2a1810]">
              Listo{name ? `, ${name}` : ''} ✓
            </h3>
            <p className="text-sm text-[#6b5344]">
              {geoOk ? 'Ubicación activa' : 'Ubicación pendiente'} · Ya estás en la lista de promos.
            </p>
            {geoStatus ? (
              <p className="text-xs font-semibold text-[#3d7a4a]">{geoStatus}</p>
            ) : null}
            {!geoOk && (
              <button
                type="button"
                disabled={busy || privateMode}
                onClick={() => void retryGeo()}
                className="cafe-btn w-full bg-[#167a5a]"
              >
                Activar ubicación
              </button>
            )}
            {error ? <p className="text-sm text-[#9a3412]">{error}</p> : null}
            {status ? <p className="text-sm text-[#3b2416]">{status}</p> : null}
          </section>
        )}

        <p className="mt-8 text-center text-[10px] tracking-widest text-[#a8907c] uppercase">
          Tecnología DIGIYA
        </p>
      </div>
    </main>
  );
}
