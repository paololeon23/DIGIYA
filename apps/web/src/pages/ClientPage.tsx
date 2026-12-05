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

type Phase = 'consent' | 'location' | 'notifications' | 'done';

export function ClientPage() {
  const { slug = '' } = useParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [branch, setBranch] = useState<Branch | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState('');
  const [phase, setPhase] = useState<Phase>('consent');
  const [busy, setBusy] = useState(false);
  const [geoOk, setGeoOk] = useState(false);
  const [notifOk, setNotifOk] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [geoStatus, setGeoStatus] = useState('GPS inactivo');
  const watchId = useRef<number | null>(null);
  const lastNotify = useRef(0);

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
          setCustomerId(existing);
          setPhase('done');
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
    let unsub = () => {};
    void import('../lib/notifyBus').then(({ listenNotify }) => {
      unsub = listenNotify((payload) => {
        const deviceId = getDeviceId();
        const mine = payload.notifications.find((n) => n.device_id === deviceId);
        if (mine) {
          void showLocalNotification(mine.title, mine.body, mine.url);
          setStatus('Nueva promoción de la cafetería');
        }
      });
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (phase !== 'done') return;
    const tick = async () => {
      try {
        const { items } = await api.pollNotifications(getDeviceId());
        for (const n of items) {
          await showLocalNotification(n.title, n.body, n.url);
          setStatus('Nueva promoción de la cafetería');
        }
      } catch {
        /* ignore */
      }
    };
    void tick();
    const id = window.setInterval(tick, 5000);
    return () => window.clearInterval(id);
  }, [phase]);

  useEffect(() => {
    return () => {
      if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    };
  }, []);

  async function startGeofence(cid: string, br: Branch) {
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    setGeoStatus('Buscando ubicación…');
    watchId.current = watchPosition(
      async (coords) => {
        setGeoStatus(`GPS ±${Math.round(coords.accuracy)} m`);
        try {
          const result = await api.checkGeofence({
            customer_id: cid,
            branch_id: br.id,
            lat: coords.latitude,
            lng: coords.longitude,
            accuracy_m: coords.accuracy,
          });
          if (result.inside) {
            setGeoStatus(`Estás cerca · ${result.distance_m} m`);
          } else if (result.distance_m != null) {
            setGeoStatus(`A ${result.distance_m} m del local`);
          }
          if (result.notified && result.notification) {
            const now = Date.now();
            if (now - lastNotify.current > 10000) {
              lastNotify.current = now;
              await showLocalNotification(
                result.notification.title,
                result.notification.body,
                result.notification.url,
              );
              setStatus('Te avisamos: hay promo cerca');
            }
          }
        } catch (e) {
          setGeoStatus(String((e as Error).message || e));
        }
      },
      (err) => setGeoStatus(geoErrorMessage(err)),
    );
  }

  async function startConsent() {
    if (!branch) return;
    if (!consent) {
      setError('Marca la casilla para aceptar promociones');
      return;
    }
    setError('');
    setBusy(true);
    setStatus('Registrando…');
    try {
      const deviceId = getDeviceId();
      const customer = await api.registerCustomer(deviceId, branch.id);
      setCustomerIdForBranch(branch.id, customer.id);
      setCustomerId(customer.id);
      await api.saveConsent(customer.id);
      setStatus('');
      setPhase('location');
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }

  /** Pedir ubicación con gesto del usuario + coaching para tocar Permitir */
  async function enableLocation() {
    if (!branch || !customerId) return;
    setError('');
    setBusy(true);
    setStatus('Cuando salga el aviso del celular, toca Permitir');
    try {
      await requestCurrentPosition();
      setGeoOk(true);
      setError('');
      setStatus('Ubicación activada ✓');
      setPhase('notifications');
    } catch (geoErr) {
      setGeoOk(false);
      setError(geoErrorMessage(geoErr));
      setStatus('');
    } finally {
      setBusy(false);
    }
  }

  async function enableNotifications() {
    if (!branch || !customerId) return;
    setError('');
    setBusy(true);
    setStatus('Cuando salga el aviso, toca Permitir');
    try {
      const ok = await ensureNotificationPermission();
      setNotifOk(ok);
      await api.savePushSubscription({
        customer_id: customerId,
        branch_id: branch.id,
        device_id: getDeviceId(),
        endpoint: `local://${getDeviceId()}`,
        keys: { source: 'web-notification-api' },
      });
      setPhase('done');
      setStatus(
        ok
          ? 'Todo listo. Promos + ubicación + avisos.'
          : 'Registro listo. Activa notificaciones en Ajustes si quieres avisos.',
      );
      if (geoOk) await startGeofence(customerId, branch);
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }

  async function retryLocation() {
    await enableLocation();
    if (phase === 'done' && customerId && branch) {
      try {
        await requestCurrentPosition();
        setGeoOk(true);
        setError('');
        await startGeofence(customerId, branch);
        setStatus('Ubicación reactivada ✓');
      } catch (e) {
        setError(geoErrorMessage(e));
      }
    }
  }

  useEffect(() => {
    if (phase !== 'done' || !branch || !customerId || !geoOk) return;
    void startGeofence(customerId, branch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, branch?.id, customerId, geoOk]);

  if (loading) {
    return (
      <main className="cafe-skin flex min-h-screen items-center justify-center px-6">
        <div className="text-center">
          <div className="mx-auto h-10 w-10 rounded-full border-2 border-[#c4a484] border-t-[#3b2416] animate-[spin_0.8s_linear_infinite]" />
          <p className="mt-4 text-sm text-[#6b5344]">Preparando tu promo…</p>
        </div>
      </main>
    );
  }

  if (error && !branch) {
    return (
      <main className="cafe-skin mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
        <p className="text-[#9a3412]">{error}</p>
        <p className="mt-3 text-sm text-[#6b5344]">
          Ve al{' '}
          <Link className="font-semibold underline" to="/admin">
            panel DIGIYA
          </Link>
          .
        </p>
      </main>
    );
  }

  return (
    <main className="cafe-skin relative min-h-screen pb-16">
      {/* Modal coaching ubicación */}
      {phase === 'location' && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 px-4 pb-8 sm:items-center">
          <div className="w-full max-w-md rounded-[1.75rem] bg-[#faf4ec] p-6 shadow-2xl">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#8b6914] uppercase">
              Paso 1 de 2 · Ubicación
            </p>
            <h3 className="font-display mt-2 text-3xl text-[#2a1810]">Activa tu ubicación</h3>
            <p className="mt-3 text-sm leading-relaxed text-[#6b5344]">
              Así {branch?.name} puede avisarte cuando estés cerca. En el siguiente mensaje del
              celular toca <strong>Permitir</strong> (no “No permitir”).
            </p>
            <ul className="mt-4 space-y-2 rounded-2xl bg-white/80 p-4 text-sm text-[#3b2416]">
              <li>1. Toca el botón verde abajo</li>
              <li>2. En el aviso de Safari/Chrome → <strong>Permitir</strong></li>
              <li>3. Si ya dijiste que no: Ajustes → Safari → Ubicación → Preguntar / Permitir</li>
            </ul>
            {error ? <p className="mt-3 text-sm text-[#9a3412]">{error}</p> : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => void enableLocation()}
              className="cafe-btn mt-5 w-full bg-[#167a5a]"
            >
              {busy ? 'Esperando permiso…' : 'Permitir ubicación ahora'}
            </button>
            <p className="mt-3 text-center text-[11px] text-[#8a7260]">
              Sin ubicación igual puedes recibir promos; con ubicación te avisamos cerca del local.
            </p>
          </div>
        </div>
      )}

      {/* Modal notificaciones */}
      {phase === 'notifications' && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 px-4 pb-8 sm:items-center">
          <div className="w-full max-w-md rounded-[1.75rem] bg-[#faf4ec] p-6 shadow-2xl">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#8b6914] uppercase">
              Paso 2 de 2 · Avisos
            </p>
            <h3 className="font-display mt-2 text-3xl text-[#2a1810]">Activa notificaciones</h3>
            <p className="mt-3 text-sm leading-relaxed text-[#6b5344]">
              Para enviarte las promos nuevas. En el aviso del celular toca{' '}
              <strong>Permitir</strong>.
            </p>
            {error ? <p className="mt-3 text-sm text-[#9a3412]">{error}</p> : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => void enableNotifications()}
              className="cafe-btn mt-5 w-full"
            >
              {busy ? 'Esperando permiso…' : 'Permitir notificaciones'}
            </button>
          </div>
        </div>
      )}

      <section className="relative h-[42vh] min-h-[280px] w-full overflow-hidden bg-[#3b2416]">
        <img
          src={heroImg}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.opacity = '0';
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#2a1810] via-[#2a1810]/60 to-[#2a1810]/30" />
        <div className="absolute inset-x-0 bottom-0 px-5 pb-8 pt-16">
          <div className="animate-rise flex items-center gap-3">
            {logo ? (
              <img src={logo} alt="" className="h-14 w-14 rounded-2xl object-cover ring-2 ring-white/30" />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f3e6d8] font-display text-2xl text-[#3b2416]">
                {(branch?.name || 'C').slice(0, 1)}
              </div>
            )}
            <div>
              <p className="text-[11px] font-semibold tracking-[0.18em] text-[#e8c9a8] uppercase">
                Cafetería
              </p>
              <h1 className="font-display text-4xl leading-none text-white sm:text-5xl">
                {branch?.name}
              </h1>
            </div>
          </div>
          {branch?.address ? (
            <p className="mt-3 max-w-sm text-sm text-white/75">{branch.address}</p>
          ) : null}
        </div>
      </section>

      <div className="relative z-10 mx-auto -mt-6 max-w-md px-4">
        <article className="cafe-card overflow-hidden">
          <div className="border-b border-[#eadfce] bg-[#faf4ec] px-5 py-3">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#8b6914] uppercase">
              Promo del día
            </p>
          </div>
          <div className="space-y-3 px-5 py-5">
            {featured ? (
              <>
                <h2 className="font-display text-[1.85rem] leading-tight text-[#2a1810]">
                  {featured.title}
                </h2>
                {featured.price ? (
                  <p className="text-3xl font-bold text-[#b45309]">S/ {featured.price}</p>
                ) : null}
                <p className="text-[15px] leading-relaxed text-[#6b5344]">{featured.description}</p>
              </>
            ) : (
              <p className="text-sm text-[#6b5344]">Hoy no hay promo activa.</p>
            )}
          </div>
        </article>

        {phase === 'consent' && (
          <section className="cafe-card mt-4 space-y-4 p-5">
            <h3 className="text-lg font-semibold text-[#2a1810]">
              ¿Quieres las promos de {branch?.name}?
            </h3>
            <p className="text-sm text-[#6b5344]">
              Después te pediremos <strong>ubicación</strong> y <strong>notificaciones</strong>. En
              ambos avisos toca <strong>Permitir</strong>.
            </p>
            <label className="flex items-start gap-3 rounded-2xl bg-[#f3e6d8]/70 p-3.5 text-sm text-[#3b2416]">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[#8b5a2b]"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                Acepto recibir promociones de <strong>{branch?.name}</strong>.
              </span>
            </label>
            {error ? <p className="text-sm text-[#9a3412]">{error}</p> : null}
            <button type="button" disabled={busy} onClick={() => void startConsent()} className="cafe-btn w-full">
              {busy ? 'Registrando…' : 'Continuar y activar ubicación'}
            </button>
          </section>
        )}

        {phase === 'done' && (
          <section className="cafe-card mt-4 space-y-3 border-[#c4e0c8] bg-[#f3faf4] p-5">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#3d7a4a]" />
              <h3 className="font-semibold text-[#2a1810]">Estás en la lista</h3>
            </div>
            <p className="text-sm text-[#6b5344]">
              {geoOk ? 'Ubicación ON · ' : 'Ubicación pendiente · '}
              {notifOk ? 'Avisos ON' : 'Avisos pendientes'}
            </p>
            <p className="inline-flex rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#3d7a4a] ring-1 ring-[#c4e0c8]">
              {geoStatus}
            </p>
            {!geoOk && (
              <div className="rounded-2xl bg-white p-4 text-sm text-[#3b2416]">
                <p className="font-semibold">Para activar ubicación en iPhone:</p>
                <ol className="mt-2 list-decimal space-y-1 pl-4 text-[#6b5344]">
                  <li>Ajustes → Safari → Ubicación → Preguntar / Permitir</li>
                  <li>O Ajustes → busca el sitio → Ubicación → Permitir</li>
                  <li>Vuelve aquí y toca el botón</li>
                </ol>
                <button type="button" className="cafe-btn mt-4 w-full bg-[#167a5a]" onClick={() => void retryLocation()}>
                  Activar ubicación ahora
                </button>
              </div>
            )}
          </section>
        )}

        {(status || (error && phase === 'done')) && (
          <p
            className={`mt-4 rounded-2xl px-4 py-3 text-sm ${
              error && !status ? 'bg-[#fef2f2] text-[#9a3412]' : 'bg-[#f3e6d8] text-[#3b2416]'
            }`}
          >
            {status || error}
          </p>
        )}

        <p className="mt-8 pb-4 text-center text-[10px] tracking-[0.14em] text-[#a8907c] uppercase">
          Tecnología DIGIYA
        </p>
      </div>
    </main>
  );
}
