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

export function ClientPage() {
  const { slug = '' } = useParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [branch, setBranch] = useState<Branch | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState('');
  const [subscribed, setSubscribed] = useState(false);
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
        if (existing) setSubscribed(true);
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

  // Poll LAN: el celular recibe promos publicadas desde el PC
  useEffect(() => {
    if (!subscribed) return;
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
  }, [subscribed]);

  useEffect(() => {
    return () => {
      if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    };
  }, []);

  async function startGeofence(customerId: string, br: Branch) {
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    setGeoStatus('Buscando ubicación…');
    watchId.current = watchPosition(
      async (coords) => {
        setGeoStatus(`GPS ±${Math.round(coords.accuracy)} m`);
        try {
          const result = await api.checkGeofence({
            customer_id: customerId,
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
          } else if (result.reason === 'cooldown') {
            setStatus('Ya te avisamos hace poco');
          }
        } catch (e) {
          setGeoStatus(String((e as Error).message || e));
        }
      },
      (err) => setGeoStatus(geoErrorMessage(err)),
    );
  }

  async function acceptPromos() {
    if (!branch) return;
    if (!consent) {
      setError('Marca la casilla para aceptar promociones de la cafetería');
      return;
    }
    setError('');
    setStatus('Registrando…');
    try {
      const deviceId = getDeviceId();
      const customer = await api.registerCustomer(deviceId, branch.id);
      setCustomerIdForBranch(branch.id, customer.id);
      await api.saveConsent(customer.id);

      // 1) Notificaciones (no bloquea el registro si se niega)
      setStatus('Permiso de avisos…');
      const notifOk = await ensureNotificationPermission();

      await api.savePushSubscription({
        customer_id: customer.id,
        branch_id: branch.id,
        device_id: deviceId,
        endpoint: `local://${deviceId}`,
        keys: { source: 'web-notification-api' },
      });

      // 2) Ubicación opcional: si niega, igual queda suscrito a promos
      setStatus('Permiso de ubicación (opcional)…');
      let geoOk = false;
      try {
        await requestCurrentPosition();
        geoOk = true;
      } catch (geoErr) {
        setError(geoErrorMessage(geoErr));
      }

      setSubscribed(true);
      if (geoOk && notifOk) {
        setStatus('Listo. Promos + ubicación activadas.');
        await startGeofence(customer.id, branch);
      } else if (notifOk && !geoOk) {
        setStatus(
          'Quedaste suscrito a las promos. Para avisos cuando estés cerca, activa la ubicación en Ajustes.',
        );
      } else if (!notifOk && geoOk) {
        setStatus('Registro listo. Activa notificaciones en Ajustes para recibir avisos.');
        await startGeofence(customer.id, branch);
      } else {
        setStatus(
          'Registro listo. Activa notificaciones y ubicación en Ajustes del celular para la experiencia completa.',
        );
      }
    } catch (e) {
      setError(String((e as Error).message || e));
      setStatus('');
    }
  }

  useEffect(() => {
    if (!subscribed || !branch) return;
    const customerId = getCustomerIdForBranch(branch.id);
    if (customerId) void startGeofence(customerId, branch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribed, branch?.id]);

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
          El local aún no está publicado. Ve al{' '}
          <Link className="font-semibold text-[#3b2416] underline" to="/admin">
            panel DIGIYA
          </Link>
          .
        </p>
      </main>
    );
  }

  return (
    <main className="cafe-skin relative min-h-screen pb-16">
      {/* Full-bleed café hero */}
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
              <img
                src={logo}
                alt=""
                className="h-14 w-14 rounded-2xl object-cover ring-2 ring-white/30"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f3e6d8] font-display text-2xl text-[#3b2416] ring-2 ring-white/20">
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
            <p className="animate-rise-delay mt-3 max-w-sm text-sm text-white/75">{branch.address}</p>
          ) : null}
        </div>
      </section>

      <div className="relative z-10 mx-auto -mt-6 max-w-md px-4">
        {/* Promo menu card */}
        <article className="cafe-card animate-rise-delay overflow-hidden">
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
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-bold tracking-tight text-[#b45309]">
                      S/ {featured.price}
                    </span>
                    <span className="text-sm text-[#8a7260]">en mostrador</span>
                  </div>
                ) : null}
                <p className="text-[15px] leading-relaxed text-[#6b5344]">{featured.description}</p>
              </>
            ) : (
              <p className="text-sm text-[#6b5344]">Hoy no hay promo activa. Vuelve pronto.</p>
            )}
          </div>
        </article>

        {/* CTA card — client language, café first */}
        {!subscribed ? (
          <section className="cafe-card animate-rise-late mt-4 space-y-4 p-5">
            <div>
              <h3 className="text-lg font-semibold text-[#2a1810]">
                ¿Quieres las promos de {branch?.name}?
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#6b5344]">
                Actívalas una vez. Cuando publiquemos 2x1, descuentos o especiales, te avisamos —
                sin volver a escanear el QR.
              </p>
            </div>

            <label className="flex items-start gap-3 rounded-2xl bg-[#f3e6d8]/70 p-3.5 text-sm leading-snug text-[#3b2416]">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[#8b5a2b]"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                Acepto recibir promociones de <strong>{branch?.name}</strong>. Este consentimiento
                es aparte de los permisos del celular.
              </span>
            </label>

            <button type="button" onClick={acceptPromos} className="cafe-btn w-full">
              Sí, quiero las promociones
            </button>
            <p className="text-center text-[11px] text-[#8a7260]">
              Pediremos avisos y, si quieres, ubicación para promos cerca del local
            </p>
          </section>
        ) : (
          <section className="cafe-card animate-rise-late mt-4 border-[#c4e0c8] bg-[#f3faf4] p-5">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#3d7a4a]" />
              <h3 className="font-semibold text-[#2a1810]">Ya estás en la lista</h3>
            </div>
            <p className="mt-2 text-sm text-[#6b5344]">
              Te avisaremos de nuevas promos de {branch?.name}. Si te acercas al local, también
              podemos recordártelo.
            </p>
            <p className="mt-3 inline-flex rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#3d7a4a] ring-1 ring-[#c4e0c8]">
              {geoStatus}
            </p>
          </section>
        )}

        {(status || error) && (
          <p
            className={`mt-4 rounded-2xl px-4 py-3 text-sm ${
              error ? 'bg-[#fef2f2] text-[#9a3412]' : 'bg-[#f3e6d8] text-[#3b2416]'
            }`}
          >
            {error || status}
          </p>
        )}

        <p className="mt-8 pb-4 text-center text-[10px] tracking-[0.14em] text-[#a8907c] uppercase">
          Tecnología DIGIYA
        </p>
      </div>
    </main>
  );
}
