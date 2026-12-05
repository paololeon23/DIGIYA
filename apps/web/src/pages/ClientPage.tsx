import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import {
  ensureNotificationPermission,
  geoErrorMessage,
  getCustomerIdForBranch,
  getDeviceId,
  getSavedName,
  isIos,
  isStandaloneApp,
  requestCurrentPosition,
  setCustomerIdForBranch,
  setSavedName,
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
  try {
    if (!navigator.cookieEnabled) return true;
  } catch {
    return true;
  }
  return false;
}

type Incoming = { title: string; body: string; url: string };

export function ClientPage() {
  const { slug = '' } = useParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [branch, setBranch] = useState<Branch | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [name, setName] = useState(() => getSavedName());
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [geoOk, setGeoOk] = useState(false);
  const [notifOk, setNotifOk] = useState(
    () => typeof Notification !== 'undefined' && Notification.permission === 'granted',
  );
  const [privateMode] = useState(() => isPrivateBrowsing());
  const [ios] = useState(() => isIos());
  const [standalone, setStandalone] = useState(() => isStandaloneApp());
  const [geoStatus, setGeoStatus] = useState('');
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const watchId = useRef<number | null>(null);
  const lastNotify = useRef(0);
  const customerIdRef = useRef('');

  const featured = campaigns[0];
  const photo = (branch?.photo_url || featured?.image_url || '').trim();
  const heroImg = photo || CAFE_HERO;
  const logo = (branch?.logo_url || business?.logo_url || '').trim();
  const needsHomeScreen = ios && !standalone;

  useEffect(() => {
    const sync = () => setStandalone(isStandaloneApp());
    sync();
    window.addEventListener('focus', sync);
    return () => window.removeEventListener('focus', sync);
  }, []);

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
    const deliver = async (items: Incoming[]) => {
      for (const n of items) {
        setIncoming(n);
        const shown = await showLocalNotification(n.title, n.body, n.url);
        if (!shown) setStatus(n.title);
      }
    };
    const tick = async () => {
      try {
        const { items } = await api.pollNotifications(getDeviceId());
        if (items?.length) await deliver(items);
      } catch {
        /* ignore */
      }
    };
    void tick();
    const id = window.setInterval(tick, 4000);
    const onVis = () => {
      if (document.visibilityState === 'visible') void tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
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
              const n = {
                title: result.notification.title,
                body: result.notification.body,
                url: result.notification.url || `/c/${slug}`,
              };
              setIncoming(n);
              await showLocalNotification(n.title, n.body, n.url);
            }
          }
        } catch (e) {
          setGeoStatus(String((e as Error).message || e));
        }
      },
      (err) => setGeoStatus(geoErrorMessage(err)),
    );
  }

  /** Un toque: registro + GPS + avisos (como Rondafy: escanear y listo) */
  async function activate() {
    if (!branch) return;
    if (privateMode) {
      setError('Cierra Navegación privada y abre el link normal. En privada el iPhone bloquea todo.');
      return;
    }
    if (!name.trim()) {
      setError('Escribe tu nombre');
      return;
    }

    setError('');
    setBusy(true);

    try {
      setStatus('Guardando…');
      const deviceId = getDeviceId();
      const customer = await api.registerCustomer(deviceId, branch.id, name.trim());
      customerIdRef.current = customer.id;
      setCustomerIdForBranch(branch.id, customer.id);
      setSavedName(name.trim());
      await api.saveConsent(customer.id);

      let locationOn = false;
      setStatus('Toca Permitir en ubicación…');
      try {
        await requestCurrentPosition();
        locationOn = true;
        setGeoOk(true);
        setGeoStatus('Ubicación ON');
      } catch (geoErr) {
        setGeoOk(false);
        setGeoStatus(geoErrorMessage(geoErr));
      }

      let notifOn = false;
      if (!needsHomeScreen) {
        setStatus('Toca Permitir en avisos…');
        notifOn = await ensureNotificationPermission();
        setNotifOk(notifOn);
      }

      await api.savePushSubscription({
        customer_id: customer.id,
        branch_id: branch.id,
        device_id: deviceId,
        endpoint: `local://${deviceId}`,
        keys: { source: 'web', name: name.trim(), ios: String(ios), standalone: String(standalone) },
      });

      setDone(true);
      if (locationOn) await startGeofence(customer.id, branch);

      if (needsHomeScreen) {
        setStatus(`Listo, ${name.trim()}. Un paso más abajo → Añadir a inicio para que te lleguen los avisos.`);
      } else if (notifOn && locationOn) {
        setStatus(`Listo, ${name.trim()}. Ya te llegarán las promos.`);
      } else if (locationOn) {
        setStatus(`Listo, ${name.trim()}. Estás en la lista. Activa avisos si el iPhone lo pide.`);
      } else {
        setStatus(`Listo, ${name.trim()}. Quedaste registrado. Activa ubicación abajo.`);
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
    setStatus('Toca Permitir…');
    try {
      await requestCurrentPosition();
      setGeoOk(true);
      setGeoStatus('Ubicación ON');
      await startGeofence(customerIdRef.current, branch);
      setStatus('Ubicación activada.');
    } catch (e) {
      setError(geoErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function enableNotifs() {
    setBusy(true);
    setError('');
    try {
      if (needsHomeScreen) {
        setError('Primero: Compartir → Añadir a pantalla de inicio. Luego abre el icono y vuelve aquí.');
        return;
      }
      const ok = await ensureNotificationPermission();
      setNotifOk(ok);
      setStatus(ok ? 'Avisos activados ✓' : 'El iPhone bloqueó los avisos. Revisa Ajustes → Notificaciones.');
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
    <main className="cafe-skin relative min-h-screen pb-20">
      {incoming ? (
        <div className="fixed inset-x-0 top-0 z-50 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <button
            type="button"
            onClick={() => setIncoming(null)}
            className="mx-auto flex w-full max-w-md items-start gap-3 rounded-2xl bg-[#1c1410]/95 px-4 py-3 text-left text-white shadow-lg backdrop-blur"
          >
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f3e6d8] text-lg text-[#3b2416]">
              {(branch?.name || 'D').slice(0, 1)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-semibold tracking-wide text-[#e8c9a8] uppercase">
                {branch?.name || 'DIGIYA'}
              </span>
              <span className="block text-sm font-semibold">{incoming.title}</span>
              <span className="block text-xs text-white/80">{incoming.body}</span>
            </span>
          </button>
        </div>
      ) : null}

      <section className="relative h-[36vh] min-h-[220px] w-full overflow-hidden bg-[#3b2416]">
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
                Escaneaste el QR
              </p>
              <h1 className="font-display text-3xl text-white">{branch?.name}</h1>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto -mt-5 max-w-md px-4">
        {privateMode && (
          <div className="mb-3 rounded-2xl bg-[#9a3412] px-4 py-3 text-sm text-white">
            Estás en <strong>Navegación privada</strong>. Ciérrala y abre el link normal — si no, no hay GPS ni avisos.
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
              <p className="text-sm text-[#6b5344]">Pronto habrá promos. Activa y te avisamos.</p>
            )}
          </div>
        </article>

        {!done ? (
          <section className="cafe-card mt-4 space-y-4 p-5">
            <div>
              <h3 className="text-lg font-semibold text-[#2a1810]">Recibir avisos</h3>
              <p className="mt-1 text-sm text-[#6b5344]">
                Como en 10 segundos: tu nombre y un toque. En el aviso del iPhone elige{' '}
                <strong>Permitir</strong>.
              </p>
            </div>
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
            {error ? <p className="text-sm text-[#9a3412]">{error}</p> : null}
            {status ? <p className="text-sm text-[#3b2416]">{status}</p> : null}
            <button type="button" disabled={busy} onClick={() => void activate()} className="cafe-btn w-full">
              {busy ? 'Activando…' : 'Activar y recibir promos'}
            </button>
          </section>
        ) : (
          <section className="cafe-card mt-4 space-y-4 overflow-hidden p-0">
            {/* Tarjeta estilo Wallet */}
            <div className="bg-gradient-to-br from-[#3b2416] to-[#1c1410] px-5 py-5 text-white">
              <p className="text-[10px] font-semibold tracking-widest text-[#e8c9a8] uppercase">
                Tu acceso · {branch?.name}
              </p>
              <h3 className="mt-1 font-display text-2xl">
                {name || getSavedName() || 'Cliente'} ✓
              </h3>
              <p className="mt-2 text-sm text-white/75">
                Ya estás en la lista. Cuando publiquen una promo, te llega el aviso.
              </p>
              <div className="mt-4 flex flex-wrap gap-2 text-[11px] font-semibold">
                <span
                  className={`rounded-full px-2.5 py-1 ${geoOk ? 'bg-[#3d7a4a]' : 'bg-white/15'}`}
                >
                  {geoOk ? 'GPS ON' : 'GPS pendiente'}
                </span>
                <span
                  className={`rounded-full px-2.5 py-1 ${notifOk ? 'bg-[#3d7a4a]' : 'bg-white/15'}`}
                >
                  {notifOk ? 'Avisos ON' : needsHomeScreen ? 'Falta icono' : 'Avisos pendiente'}
                </span>
              </div>
              {geoStatus ? <p className="mt-3 text-xs text-[#e8c9a8]">{geoStatus}</p> : null}
            </div>

            <div className="space-y-3 px-5 pb-5">
              {needsHomeScreen && (
                <div className="rounded-2xl border border-[#eadfce] bg-[#faf4ec] p-4 text-sm text-[#3b2416]">
                  <p className="font-semibold">Para que te llegue en el iPhone (como Rondafy):</p>
                  <ol className="mt-2 list-decimal space-y-1 pl-4 text-[#6b5344]">
                    <li>
                      Abajo toca <strong>Compartir</strong> (cuadrado con flecha)
                    </li>
                    <li>
                      Elige <strong>Añadir a pantalla de inicio</strong>
                    </li>
                    <li>
                      Abre el icono <strong>DIGIYA</strong> y toca Activar avisos
                    </li>
                  </ol>
                </div>
              )}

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

              {!notifOk && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void enableNotifs()}
                  className="cafe-btn w-full"
                >
                  {needsHomeScreen ? 'Ya añadí el icono → Activar avisos' : 'Activar avisos'}
                </button>
              )}

              {error ? <p className="text-sm text-[#9a3412]">{error}</p> : null}
              {status ? <p className="text-sm text-[#3b2416]">{status}</p> : null}
            </div>
          </section>
        )}

        <p className="mt-8 text-center text-[10px] tracking-widest text-[#a8907c] uppercase">
          Tecnología DIGIYA
        </p>
      </div>
    </main>
  );
}
