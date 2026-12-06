import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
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
import {
  addToAppleWallet,
  addToGoogleWallet,
  fetchWalletStatus,
  isAndroid,
  isApplePhone,
  type WalletStatus,
} from '../lib/wallet';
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
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [geoOk, setGeoOk] = useState(false);
  const [privateMode] = useState(() => isPrivateBrowsing());
  const [geoStatus, setGeoStatus] = useState('');
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [wallet, setWallet] = useState<WalletStatus>({ ok: false, apple: false, google: false });
  const watchId = useRef<number | null>(null);
  const lastNotify = useRef(0);
  const customerIdRef = useRef('');

  const featured = campaigns[0];
  const photo = (branch?.photo_url || featured?.image_url || '').trim();
  const heroImg = photo || CAFE_HERO;
  const logo = (branch?.logo_url || business?.logo_url || '').trim();
  const showApple = wallet.apple && (isApplePhone() || !isAndroid());
  const showGoogle = wallet.google && (isAndroid() || !isApplePhone());
  const walletReady = wallet.apple || wallet.google;

  useEffect(() => {
    void fetchWalletStatus().then(setWallet);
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
        await showLocalNotification(n.title, n.body, n.url);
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

  async function ensureRegistered() {
    if (!branch) throw new Error('Local no encontrado');
    if (customerIdRef.current) return customerIdRef.current;
    const deviceId = getDeviceId();
    const customer = await api.registerCustomer(deviceId, branch.id, '');
    customerIdRef.current = customer.id;
    setCustomerIdForBranch(branch.id, customer.id);
    await api.saveConsent(customer.id);
    await api.savePushSubscription({
      customer_id: customer.id,
      branch_id: branch.id,
      device_id: deviceId,
      endpoint: `local://${deviceId}`,
      keys: { source: 'wallet-or-web', country: 'PE' },
    });
    return customer.id;
  }

  /** Flujo rápido: Wallet (sin formularios) */
  async function onAppleWallet() {
    if (!branch) return;
    if (privateMode) {
      setError('Cierra Navegación privada y vuelve a abrir el link.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await ensureRegistered();
      setDone(true);
      setStatus('Abriendo Apple Wallet…');
      await addToAppleWallet(branch, featured);
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }

  async function onGoogleWallet() {
    if (!branch) return;
    setBusy(true);
    setError('');
    try {
      await ensureRegistered();
      setDone(true);
      setStatus('Abriendo Google Wallet…');
      await addToGoogleWallet(branch, featured);
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }

  /** Fallback web si Wallet aún no tiene certificados */
  async function activateWeb() {
    if (!branch) return;
    if (privateMode) {
      setError('Cierra Navegación privada y abre el link normal.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      setStatus('Un momento…');
      const cid = await ensureRegistered();
      setStatus('Toca Permitir…');
      try {
        await requestCurrentPosition();
        setGeoOk(true);
        await startGeofence(cid, branch);
      } catch (geoErr) {
        setGeoStatus(geoErrorMessage(geoErr));
      }
      await ensureNotificationPermission();
      setDone(true);
      setStatus('Listo. Ya estás en la lista.');
    } catch (e) {
      setError(String((e as Error).message || e));
      setStatus('');
    } finally {
      setBusy(false);
    }
  }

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
        <p className="mt-2 text-sm text-[#6b5344]">Vuelve a escanear el QR del local.</p>
      </main>
    );
  }

  return (
    <main className="cafe-skin relative min-h-screen pb-16">
      {incoming ? (
        <div className="fixed inset-x-0 top-0 z-50 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <button
            type="button"
            onClick={() => setIncoming(null)}
            className="mx-auto flex w-full max-w-md items-start gap-3 rounded-2xl bg-[#1c1410]/95 px-4 py-3 text-left text-white shadow-lg"
          >
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f3e6d8] text-lg text-[#3b2416]">
              {(branch?.name || 'C').slice(0, 1)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-semibold tracking-wide text-[#e8c9a8] uppercase">
                {branch?.name}
              </span>
              <span className="block text-sm font-semibold">{incoming.title}</span>
              <span className="block text-xs text-white/80">{incoming.body}</span>
            </span>
          </button>
        </div>
      ) : null}

      <section className="relative h-[40vh] min-h-[240px] w-full overflow-hidden bg-[#3b2416]">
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
                Perú · S/
              </p>
              <h1 className="font-display text-3xl text-white">{branch?.name}</h1>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto -mt-5 max-w-md px-4">
        {privateMode && (
          <div className="mb-3 rounded-2xl bg-[#9a3412] px-4 py-3 text-sm text-white">
            Estás en Navegación privada. Ciérrala y abre el link otra vez.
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
              <p className="text-sm text-[#6b5344]">Pronto nuevas promociones.</p>
            )}
          </div>
        </article>

        <section className="cafe-card mt-4 space-y-3 p-5">
          <h3 className="text-lg font-semibold text-[#2a1810]">Guarda y listo</h3>
          <p className="text-sm text-[#6b5344]">
            Un toque. Sin instalar app. Te avisamos con las promos.
          </p>

          {walletReady ? (
            <div className="space-y-2">
              {showApple || (!isAndroid() && wallet.apple) ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onAppleWallet()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-black px-4 py-3.5 text-[15px] font-semibold text-white"
                >
                  {busy ? 'Preparando…' : 'Añadir a Apple Wallet'}
                </button>
              ) : null}
              {showGoogle || (!isApplePhone() && wallet.google) ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onGoogleWallet()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1a73e8] px-4 py-3.5 text-[15px] font-semibold text-white"
                >
                  {busy ? 'Preparando…' : 'Añadir a Google Wallet'}
                </button>
              ) : null}
            </div>
          ) : (
            <>
              <p className="rounded-xl bg-[#faf4ec] px-3 py-2 text-xs text-[#6b5344]">
                Wallet (Apple/Google) se activa cuando cargues los certificados. Mientras tanto:
              </p>
              <button
                type="button"
                disabled={busy || done}
                onClick={() => void activateWeb()}
                className="cafe-btn w-full"
              >
                {busy ? 'Activando…' : done ? 'Ya activado ✓' : 'Activar avisos'}
              </button>
            </>
          )}

          {walletReady && !done ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void activateWeb()}
              className="w-full text-center text-xs font-semibold text-[#8a7260] underline"
            >
              O activar avisos en el navegador
            </button>
          ) : null}

          {done ? (
            <p className="text-sm font-semibold text-[#3d7a4a]">
              Listo ✓ {geoStatus ? `· ${geoStatus}` : ''}
            </p>
          ) : null}
          {error ? <p className="text-sm text-[#9a3412]">{error}</p> : null}
          {status ? <p className="text-sm text-[#3b2416]">{status}</p> : null}
        </section>
      </div>
    </main>
  );
}
