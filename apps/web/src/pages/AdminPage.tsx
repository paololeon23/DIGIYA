import { type FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { BusyModal } from '../components/BusyModal';
import { GeofenceMap } from '../components/GeofenceMap';
import {
  api,
  connectSheets,
  getAdminToken,
  getGasUrl,
  getPublicClientUrl,
  isUsingLocalStore,
  setAdminToken,
} from '../lib/api';
import { searchPlaces, type GeoHit } from '../lib/geocode';
import type { Branch, Business, Campaign, Customer } from '../types';

const STEPS = [
  { id: 1, title: 'Negocio', hint: 'Datos y ubicación' },
  { id: 2, title: 'Promos', hint: 'Campañas' },
  { id: 3, title: 'QR', hint: 'Para el cliente' },
  { id: 4, title: 'Clientes', hint: 'Suscritos y logs' },
] as const;

export function AdminPage() {
  const [step, setStep] = useState(1);
  const [token, setToken] = useState(getAdminToken());
  const [gasUrlInput, setGasUrlInput] = useState(getGasUrl());
  const [sheetsUrl, setSheetsUrl] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyTitle, setBusyTitle] = useState('Guardando…');
  const [busyDetail, setBusyDetail] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [suggestions, setSuggestions] = useState<GeoHit[]>([]);
  const [precisionZoom, setPrecisionZoom] = useState(false);

  const [business, setBusiness] = useState<Business | null>(null);
  const [branch, setBranch] = useState<Branch | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [logs, setLogs] = useState<Array<Record<string, unknown>>>([]);

  const [form, setForm] = useState({
    businessName: 'Café Central',
    logoUrl: '',
    photoUrl: '',
    address: 'Jorge Chávez 360, Trujillo, Peru',
    lat: -8.1116,
    lng: -79.0288,
    radius: 500,
  });

  const [promo, setPromo] = useState({
    title: 'Café + croissant por S/10',
    description: 'Disfruta un café recién hecho y un croissant crujiente a precio especial.',
    price: '10',
    imageUrl: '',
    startsAt: '',
    endsAt: '',
  });

  const [clientUrl, setClientUrl] = useState('');

  useEffect(() => {
    if (!branch) {
      setClientUrl('');
      return;
    }
    void getPublicClientUrl(branch.slug).then(setClientUrl);
  }, [branch]);

  async function refresh() {
    const [branches, businesses] = await Promise.all([api.listBranches(), api.listBusinesses()]);
    const b = branches.items[0] || null;
    const biz = businesses.items.find((x) => x.id === b?.business_id) || businesses.items[0] || null;
    setBranch(b);
    setBusiness(biz);
    if (b) {
      setForm((f) => ({
        ...f,
        businessName: b.name || biz?.name || f.businessName,
        logoUrl: b.logo_url || biz?.logo_url || '',
        photoUrl: b.photo_url || '',
        address: b.address || f.address,
        lat: typeof b.lat === 'number' ? b.lat : f.lat,
        lng: typeof b.lng === 'number' ? b.lng : f.lng,
        radius: b.geofence_radius_m || f.radius,
      }));
      const cams = await api.listCampaigns(b.id);
      setCampaigns(cams.items);
      const cust = await api.listCustomers(b.id);
      setCustomers(cust.items);
    }
    const nlogs = await api.listNotificationLogs();
    setLogs(nlogs.items);
  }

  useEffect(() => {
    if (!unlocked) return;
    void run('Cargando panel…', 'Un momento', async () => {
      await refresh();
      // Si el negocio ya existe, no obligar a re-guardar ubicación
      const branches = await api.listBranches();
      if (branches.items[0]) setStep(2);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocked]);

  function unlock(e: FormEvent) {
    e.preventDefault();
    setAdminToken(token);
    setUnlocked(true);
    setMsg(getGasUrl() ? 'Sesión admin · Google Sheets' : 'Sesión admin · modo LAN');
  }

  async function verifySheets() {
    await run(
      'Verificando Google Sheets…',
      'Un momento',
      async () => {
        const url = gasUrlInput.trim() || getGasUrl();
        const result = await connectSheets(url, token);
        setSheetsUrl(result.spreadsheetUrl || '');
        setGasUrlInput(getGasUrl());
      },
      'Sheets OK. Ya puedes entrar.',
    );
  }

  async function run(title: string, detail: string, fn: () => Promise<void>, successMsg?: string) {
    setBusy(true);
    setBusyTitle(title);
    setBusyDetail(detail);
    setErr('');
    try {
      await fn();
      if (successMsg) setMsg(successMsg);
    } catch (e) {
      setErr(String((e as Error).message || e));
      setMsg('');
    } finally {
      setBusy(false);
      setBusyTitle('Guardando…');
      setBusyDetail('');
    }
  }

  async function seedDemo() {
    await run('Sembrando Café Central…', 'Creando negocio, ubicación y promo demo', async () => {
      await api.setup();
      const seeded = await api.seedCafeCentral({
        address: form.address,
        lat: form.lat,
        lng: form.lng,
        geofence_radius_m: form.radius,
      });
      setBusiness(seeded.business);
      setBranch(seeded.branch);
      await refresh();
      setStep(2);
    }, 'Café Central listo. Ahora revisa o crea promos.');
  }

  async function saveBusiness() {
    await run('Guardando establecimiento…', 'Nombre, dirección y geocerca', async () => {
      if (!form.businessName.trim()) throw new Error('El nombre del local es obligatorio');
      if (!Number.isFinite(form.lat) || !Number.isFinite(form.lng)) {
        throw new Error('Falta la ubicación: busca en el mapa o arrastra el pin');
      }
      const radius = Number.isFinite(form.radius) ? form.radius : 500;
      if (radius < 100 || radius > 1000) throw new Error('El radio debe estar entre 100 y 1000 m');

      const logo = form.logoUrl.trim();
      const photo = form.photoUrl.trim();

      const biz = await api.upsertBusiness({
        id: business?.id,
        name: form.businessName.trim(),
        logo_url: logo,
      });
      const br = await api.upsertBranch({
        id: branch?.id,
        business_id: biz.id,
        name: form.businessName.trim(),
        slug: branch?.slug || 'cafe-central',
        address: form.address.trim(),
        lat: form.lat,
        lng: form.lng,
        geofence_radius_m: radius,
        logo_url: logo,
        photo_url: photo,
      });
      setBusiness(biz);
      setBranch(br);
      await refresh();
      setStep(2);
    }, 'Negocio guardado. Siguiente: promociones.');
  }

  function applyGeo(geo: GeoHit, label?: string) {
    setForm((f) => ({
      ...f,
      lat: geo.lat,
      lng: geo.lng,
      address: geo.display_name || f.address,
    }));
    setPrecisionZoom(true);
    setSuggestions([]);
    setMsg(label || `Ubicación lista (${geo.precision === 'street' ? 'calle' : 'zona'})`);
    setErr('');
  }

  async function geocode() {
    await run('Buscando en el mapa…', 'Photon / OpenStreetMap', async () => {
      const hits = await searchPlaces(form.address);
      if (!hits.length) {
        const geo = await api.geocodeAddress(form.address);
        applyGeo({ ...geo, precision: 'approx' }, 'Coordenadas obtenidas');
        return;
      }
      setSuggestions(hits);
      applyGeo(
        hits[0],
        `Encontrado. Si no es exacto, elige otra sugerencia o arrastra el pin.`,
      );
    });
  }

  async function useMyLocation() {
    await run('Obteniendo tu GPS…', 'Activa ubicación precisa', async () => {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 20000,
          maximumAge: 0,
        });
      });
      setForm((f) => ({ ...f, lat: pos.coords.latitude, lng: pos.coords.longitude }));
      setPrecisionZoom(true);
      setMsg(`GPS ±${Math.round(pos.coords.accuracy)} m — ajusta el pin si hace falta`);
    });
  }

  async function createPromo() {
    await run('Guardando promoción…', promo.title || 'Nueva campaña', async () => {
      if (!branch) throw new Error('Guarda el establecimiento primero (paso 1)');
      if (!promo.title.trim()) throw new Error('El título de la promo es obligatorio');
      await api.upsertCampaign({
        branch_id: branch.id,
        title: promo.title.trim(),
        description: promo.description,
        price: Number(promo.price) || 0,
        image_url: promo.imageUrl.trim(),
        starts_at: promo.startsAt,
        ends_at: promo.endsAt,
        active: false,
      });
      setPromo({
        title: '',
        description: '',
        price: '',
        imageUrl: '',
        startsAt: '',
        endsAt: '',
      });
      await refresh();
    }, 'Promoción creada. Puedes publicar otra o ir al QR.');
  }

  async function publish(id: string) {
    await run('Publicando y notificando…', 'Enviando a clientes suscritos', async () => {
      const result = await api.publishCampaign(id);
      if ('Notification' in window && Notification.permission === 'granted') {
        const n = result.notifications[0];
        if (n) {
          const { showLocalNotification } = await import('../lib/device');
          await showLocalNotification(n.title, n.body, n.url);
        }
      }
      await refresh();
    }, 'Campaña publicada.');
  }

  async function toggleActive(c: Campaign) {
    await run(c.active ? 'Desactivando…' : 'Activando…', c.title, async () => {
      await api.upsertCampaign({
        id: c.id,
        branch_id: c.branch_id,
        title: c.title,
        active: !c.active,
      });
      await refresh();
    }, c.active ? 'Promoción desactivada' : 'Promoción activada');
  }

  async function downloadQr() {
    const svg = document.getElementById('digiya-qr');
    if (!svg || !clientUrl) return;

    await run('Generando QR…', 'PNG para imprimir', async () => {
      const xml = new XMLSerializer().serializeToString(svg);
      const svgUrl = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
      const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = svgUrl;
      });

      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 920;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No se pudo crear la imagen');

      ctx.fillStyle = '#f7efe4';
      ctx.fillRect(0, 0, 720, 920);
      ctx.fillStyle = '#3b2416';
      ctx.beginPath();
      roundRect(ctx, 48, 48, 624, 824, 36);
      ctx.fill();
      ctx.fillStyle = '#faf4ec';
      ctx.beginPath();
      roundRect(ctx, 72, 72, 576, 776, 28);
      ctx.fill();

      ctx.fillStyle = '#3b2416';
      ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('CAFETERÍA', 360, 130);
      ctx.font = '400 48px "Instrument Serif", Georgia, serif';
      ctx.fillText(branch?.name || 'Café Central', 360, 190);
      ctx.fillStyle = '#6b5344';
      ctx.font = '500 18px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Escanea y recibe nuestras promos', 360, 230);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      roundRect(ctx, 160, 270, 400, 400, 24);
      ctx.fill();
      ctx.drawImage(qrImg, 180, 290, 360, 360);
      ctx.fillStyle = '#8a7260';
      ctx.font = '500 14px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Una sola vez · luego te avisamos', 360, 720);
      ctx.fillStyle = '#a8907c';
      ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('TECNOLOGÍA DIGIYA', 360, 780);

      URL.revokeObjectURL(svgUrl);
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `${branch?.slug || 'cafe'}-qr.png`;
      a.click();
    }, 'QR descargado');
  }

  function roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ) {
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  if (!unlocked) {
    return (
      <main className="relative mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-10">
        <BusyModal open={busy} title={busyTitle} detail={busyDetail} />
        <Link to="/" className="mb-8 inline-flex items-center gap-2 text-sm font-medium text-digiya-leaf">
          ← DIGIYA
        </Link>
        <p className="ui-chip w-fit">Admin</p>
        <h1 className="font-display mt-4 text-5xl text-digiya-ink">Panel</h1>
        <p className="mt-3 text-sm text-digiya-mute">
          Sheets ya está conectado. Solo entra y usa el panel.
        </p>

        {(msg || err) && (
          <p
            className={`mt-4 rounded-xl px-4 py-3 text-sm ${
              err ? 'bg-red-50 text-red-800' : 'bg-digiya-mist text-digiya-forest'
            }`}
          >
            {err || msg}
          </p>
        )}

        <form onSubmit={unlock} className="ui-panel mt-6 space-y-4 p-6">
          <h2 className="font-display text-2xl">Entrar</h2>
          <label>
            <span className="ui-label">Admin token</span>
            <input className="ui-input" value={token} onChange={(e) => setToken(e.target.value)} />
            <span className="mt-1 block text-xs text-digiya-mute">digiya-admin-demo</span>
          </label>
          <button type="submit" className="ui-btn-primary w-full py-3" disabled={busy}>
            Entrar al panel
          </button>
          <button
            type="button"
            className="ui-btn-secondary w-full"
            disabled={busy}
            onClick={() => void verifySheets()}
          >
            Verificar Sheets
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="ui-shell min-h-screen py-8 sm:py-10">
      <BusyModal open={busy} title={busyTitle} detail={busyDetail} />

      <header className="animate-rise">
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-digiya-leaf">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-digiya-ink">
            <span className="h-1.5 w-1.5 rounded-full bg-digiya-mint" />
          </span>
          DIGIYA
        </Link>
        <h1 className="font-display mt-3 text-4xl text-digiya-ink">Administración</h1>
        <p className="mt-2 text-sm text-digiya-mute">
          {isUsingLocalStore()
            ? 'Modo LAN (dev). En Netlify conecta Code.gs.'
            : 'Conectado a Google Apps Script + Sheets'}
        </p>
        {sheetsUrl ? (
          <a
            className="mt-1 inline-block text-sm font-semibold text-digiya-signal hover:underline"
            href={sheetsUrl}
            target="_blank"
            rel="noreferrer"
          >
            Abrir hoja DIGIYA
          </a>
        ) : null}
      </header>

      {/* Stepper — clic libre entre pasos */}
      <ol className="mt-8 flex flex-wrap gap-2">
        {STEPS.map((s) => (
          <li key={s.id} className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy || (s.id > 1 && !branch)}
              onClick={() => setStep(s.id)}
              className={`rounded-2xl px-3 py-2 text-left text-sm transition ${
                step === s.id
                  ? 'bg-digiya-ink text-white'
                  : branch || s.id === 1
                    ? 'bg-digiya-mist text-digiya-forest hover:bg-digiya-mint/30'
                    : 'bg-white/70 text-digiya-mute'
              }`}
            >
              <span className="font-semibold">{s.id}. {s.title}</span>
              <span className="mt-0.5 block text-[11px] opacity-80">{s.hint}</span>
            </button>
            {s.id < 4 ? <span className="hidden text-digiya-line sm:inline">→</span> : null}
          </li>
        ))}
      </ol>

      {(msg || err) && (
        <p
          className={`mt-5 rounded-xl px-4 py-3 text-sm ${
            err ? 'border border-red-200 bg-red-50 text-red-800' : 'border border-digiya-mint/40 bg-digiya-mist text-digiya-forest'
          }`}
        >
          {err || msg}
        </p>
      )}

      {/* PASO 1 — NEGOCIO */}
      {step === 1 && (
        <section className="animate-rise mt-6 space-y-6">
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={seedDemo} className="ui-btn-warn">
              Sembrar Café Central
            </button>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="ui-panel space-y-4 p-5 sm:p-6">
              <h2 className="font-display text-2xl">1. Establecimiento</h2>
              <label>
                <span className="ui-label">Nombre</span>
                <input
                  className="ui-input"
                  value={form.businessName}
                  onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                />
              </label>
              <label>
                <span className="ui-label">Logo URL · opcional</span>
                <input
                  className="ui-input"
                  value={form.logoUrl}
                  onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
                  placeholder="Puedes dejarlo vacío"
                />
              </label>
              <label>
                <span className="ui-label">Foto URL · opcional</span>
                <input
                  className="ui-input"
                  value={form.photoUrl}
                  onChange={(e) => setForm({ ...form, photoUrl: e.target.value })}
                  placeholder="Puedes dejarlo vacío"
                />
              </label>
              <label>
                <span className="ui-label">Dirección</span>
                <input
                  className="ui-input"
                  value={form.address}
                  onChange={(e) => {
                    setSuggestions([]);
                    setForm({ ...form, address: e.target.value });
                  }}
                />
              </label>
              {suggestions.length > 1 && (
                <ul className="max-h-40 space-y-1 overflow-auto rounded-xl border border-digiya-line bg-white p-2 text-sm">
                  {suggestions.map((s) => (
                    <li key={`${s.lat}-${s.lng}`}>
                      <button
                        type="button"
                        className="w-full rounded-lg px-2 py-2 text-left hover:bg-digiya-mist"
                        onClick={() => applyGeo(s, `Seleccionado: ${s.display_name}`)}
                      >
                        {s.display_name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={geocode} className="ui-btn-secondary">
                  Buscar en mapa
                </button>
                <button type="button" disabled={busy} onClick={useMyLocation} className="ui-btn-secondary">
                  Usar mi ubicación
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label>
                  <span className="ui-label">Lat</span>
                  <input
                    type="number"
                    step="any"
                    className="ui-input"
                    value={Number.isFinite(form.lat) ? form.lat : ''}
                    onChange={(e) =>
                      setForm({ ...form, lat: e.target.value === '' ? NaN : Number(e.target.value) })
                    }
                  />
                </label>
                <label>
                  <span className="ui-label">Lng</span>
                  <input
                    type="number"
                    step="any"
                    className="ui-input"
                    value={Number.isFinite(form.lng) ? form.lng : ''}
                    onChange={(e) =>
                      setForm({ ...form, lng: e.target.value === '' ? NaN : Number(e.target.value) })
                    }
                  />
                </label>
                <label>
                  <span className="ui-label">Radio m</span>
                  <input
                    type="number"
                    min={100}
                    max={1000}
                    className="ui-input"
                    value={Number.isFinite(form.radius) ? form.radius : 500}
                    onChange={(e) => setForm({ ...form, radius: Number(e.target.value) || 500 })}
                  />
                </label>
              </div>
              <input
                type="range"
                min={100}
                max={1000}
                step={50}
                value={Number.isFinite(form.radius) ? form.radius : 500}
                onChange={(e) => setForm({ ...form, radius: Number(e.target.value) })}
                className="w-full accent-digiya-leaf"
              />
              <button type="button" disabled={busy} onClick={saveBusiness} className="ui-btn-primary w-full py-3">
                {branch ? 'Actualizar negocio' : 'Guardar y continuar → Promos'}
              </button>
              {branch ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setStep(2)}
                  className="ui-btn-secondary w-full"
                >
                  Ya está guardado → Ir a Promos / QR
                </button>
              ) : null}
            </div>
            <div>
              <GeofenceMap
                lat={Number.isFinite(form.lat) ? form.lat : -8.1116}
                lng={Number.isFinite(form.lng) ? form.lng : -79.0288}
                radiusM={Number.isFinite(form.radius) ? form.radius : 500}
                precisionZoom={precisionZoom}
                onPick={(lat, lng) => {
                  setPrecisionZoom(true);
                  setForm((f) => ({ ...f, lat, lng }));
                  setMsg(`Pin: ${lat.toFixed(6)}, ${lng.toFixed(6)}`);
                }}
                height={440}
              />
            </div>
          </div>
        </section>
      )}

      {/* PASO 2 — PROMOS */}
      {step === 2 && (
        <section className="animate-rise mt-6 space-y-6">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ui-btn-secondary" onClick={() => setStep(1)} disabled={busy}>
              ← Atrás
            </button>
            <button
              type="button"
              className="ui-btn-primary"
              disabled={busy || !branch}
              onClick={() => setStep(3)}
            >
              Continuar → QR
            </button>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="ui-panel space-y-3 p-5 sm:p-6">
              <h2 className="font-display text-2xl">2. Nueva promoción</h2>
              <p className="text-sm text-digiya-mute">
                Aquí creas 2x1, descuentos, especiales… Luego publicas para avisar a los clientes.
              </p>
              {!branch && (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  Primero completa el paso 1 y guarda el negocio.
                </p>
              )}
              <input
                className="ui-input"
                placeholder="Título"
                value={promo.title}
                onChange={(e) => setPromo({ ...promo, title: e.target.value })}
              />
              <textarea
                className="ui-input"
                rows={3}
                placeholder="Descripción"
                value={promo.description}
                onChange={(e) => setPromo({ ...promo, description: e.target.value })}
              />
              <input
                className="ui-input"
                placeholder="Precio"
                value={promo.price}
                onChange={(e) => setPromo({ ...promo, price: e.target.value })}
              />
              <input
                className="ui-input"
                placeholder="Imagen URL · opcional"
                value={promo.imageUrl}
                onChange={(e) => setPromo({ ...promo, imageUrl: e.target.value })}
              />
              <div className="grid grid-cols-2 gap-2">
                <label>
                  <span className="ui-label">Inicio · opcional</span>
                  <input
                    type="datetime-local"
                    className="ui-input"
                    value={promo.startsAt}
                    onChange={(e) => setPromo({ ...promo, startsAt: e.target.value })}
                  />
                </label>
                <label>
                  <span className="ui-label">Fin · opcional</span>
                  <input
                    type="datetime-local"
                    className="ui-input"
                    value={promo.endsAt}
                    onChange={(e) => setPromo({ ...promo, endsAt: e.target.value })}
                  />
                </label>
              </div>
              <button type="button" disabled={busy || !branch} onClick={createPromo} className="ui-btn-primary">
                Guardar promoción
              </button>
            </div>
            <div className="space-y-3">
              <h2 className="font-display text-2xl">Tus campañas</h2>
              {!campaigns.length && (
                <p className="text-sm text-digiya-mute">Aún no hay promos. Crea una o siembra Café Central.</p>
              )}
              {campaigns.map((c) => (
                <article key={c.id} className="ui-panel-tight">
                  <h3 className="font-semibold text-digiya-ink">{c.title}</h3>
                  <p className="mt-1 text-sm text-digiya-mute">{c.description}</p>
                  <p className="mt-2 text-sm font-semibold text-digiya-glow">
                    {c.price ? `S/ ${c.price}` : 'Sin precio'}{' '}
                    <span className="ui-chip ml-1">{c.active ? 'Activa' : 'Inactiva'}</span>
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => toggleActive(c)}
                      className="ui-btn-secondary !px-3 !py-1.5 text-xs"
                    >
                      {c.active ? 'Desactivar' : 'Activar'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => publish(c.id)}
                      className="ui-btn-accent !px-3 !py-1.5 text-xs"
                    >
                      Publicar y notificar
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* PASO 3 — QR */}
      {step === 3 && (
        <section className="animate-rise mt-6 space-y-6">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ui-btn-secondary" onClick={() => setStep(2)} disabled={busy}>
              ← Atrás
            </button>
            <button type="button" className="ui-btn-primary" onClick={() => setStep(4)} disabled={busy}>
              Continuar → Clientes
            </button>
          </div>
          <div className="grid gap-6 lg:grid-cols-[auto_1fr]">
            {!branch ? (
              <div className="ui-panel p-6 lg:col-span-2">
                <p className="text-sm">Guarda el negocio en el paso 1 primero.</p>
              </div>
            ) : (
              <>
                <div className="mx-auto w-full max-w-sm overflow-hidden rounded-[1.75rem] bg-[#3b2416] p-3 shadow-lg">
                  <div className="rounded-[1.35rem] bg-[#faf4ec] px-6 pb-6 pt-7 text-center">
                    <p className="text-[11px] font-semibold tracking-[0.18em] text-[#8b6914] uppercase">
                      Cafetería
                    </p>
                    <h2 className="font-display mt-2 text-3xl text-[#2a1810]">{branch.name}</h2>
                    <p className="mt-2 text-sm text-[#6b5344]">Escanea y recibe nuestras promos</p>
                    <div className="mx-auto mt-5 inline-flex rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#eadfce]">
                      {clientUrl ? (
                        <QRCodeSVG id="digiya-qr" value={clientUrl} size={200} level="M" includeMargin />
                      ) : (
                        <p className="p-8 text-sm">Generando…</p>
                      )}
                    </div>
                    <p className="mt-5 text-[10px] font-semibold tracking-[0.16em] text-[#a8907c] uppercase">
                      Tecnología DIGIYA
                    </p>
                  </div>
                </div>
                <div className="ui-panel flex flex-col justify-center p-6 sm:p-8">
                  <h2 className="font-display text-2xl">3. Código QR</h2>
                  <p className="mt-2 text-sm text-digiya-mute">
                    Un QR por local. El cliente escanea → pone su nombre → toca Permitir. Puedes
                    volver aquí cuando quieras y descargar de nuevo.
                  </p>
                  <a className="mt-4 break-all text-sm font-semibold text-digiya-signal" href={clientUrl}>
                    {clientUrl || '…'}
                  </a>
                  <button
                    type="button"
                    className="ui-btn-primary mt-6 w-fit"
                    disabled={!clientUrl || busy}
                    onClick={() => void downloadQr()}
                  >
                    Descargar QR bonito (PNG)
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* PASO 4 — CLIENTES */}
      {step === 4 && (
        <section className="animate-rise mt-6 space-y-6">
          <button type="button" className="ui-btn-secondary" onClick={() => setStep(3)} disabled={busy}>
            ← Atrás
          </button>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="ui-panel p-5 sm:p-6">
              <h2 className="font-display text-2xl">4. Clientes</h2>
              <ul className="mt-4 space-y-2">
                {customers.map((c) => {
                  const raw = String(c.name || '').trim();
                  const looksIso = /^\d{4}-\d{2}-\d{2}T/.test(raw);
                  const label = !raw || looksIso ? 'Sin nombre' : raw;
                  return (
                    <li key={c.id} className="rounded-xl bg-digiya-mist/70 px-3 py-2.5 text-sm">
                      <span className="font-semibold">{label}</span>
                      <span className="ui-chip ml-2">
                        {c.marketing_opt_in ? 'Avisos OK' : 'Sin consent'}
                      </span>
                      {c.has_subscription ? (
                        <span className="ui-chip ml-1">Suscrito</span>
                      ) : null}
                    </li>
                  );
                })}
                {!customers.length && (
                  <li className="text-sm text-digiya-mute">Nadie escaneó aún. Comparte el QR.</li>
                )}
              </ul>
            </div>
            <div className="ui-panel p-5 sm:p-6">
              <h2 className="font-display text-2xl">Logs</h2>
              <ul className="mt-4 max-h-80 space-y-2 overflow-auto">
                {logs.map((l) => (
                  <li key={String(l.id)} className="rounded-xl border border-digiya-line/70 bg-white px-3 py-2 text-xs">
                    {String(l.trigger)} · {String(l.status)}
                    {l.reason ? ` · ${String(l.reason)}` : ''}
                  </li>
                ))}
                {!logs.length && <li className="text-sm text-digiya-mute">Sin eventos todavía.</li>}
              </ul>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
