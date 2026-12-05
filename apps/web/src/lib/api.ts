import type {
  Branch,
  Business,
  Campaign,
  Customer,
  GeofenceResult,
  PublishResult,
} from '../types';

/** DIGIYA Sheets — directo (sin .env por ahora) */
const DEFAULT_GAS_URL =
  'https://script.google.com/macros/s/AKfycbyGnwot_sBnyFIpkfbbd7gY2LAnNeJFfCFBrRFbwi6tigWvP5zfI5Sjsgf7RXgltk9r/exec';
const DEFAULT_ADMIN_TOKEN = 'digiya-admin-demo';

const ENV_GAS_URL = (import.meta.env.VITE_GAS_WEB_APP_URL as string | undefined)?.trim() || '';
const ADMIN_TOKEN =
  (import.meta.env.VITE_ADMIN_TOKEN as string | undefined)?.trim() || DEFAULT_ADMIN_TOKEN;
const GAS_URL_KEY = 'digiya_gas_url';

export function getGasUrl() {
  return (localStorage.getItem(GAS_URL_KEY) || ENV_GAS_URL || DEFAULT_GAS_URL || '').trim();
}

export function setGasUrl(url: string) {
  const clean = url.trim();
  if (clean) localStorage.setItem(GAS_URL_KEY, clean);
  else localStorage.removeItem(GAS_URL_KEY);
}

/** true = aún sin Sheets (API LAN solo en npm run dev) */
export function isUsingLocalStore() {
  return !getGasUrl();
}

export function getAdminToken() {
  return localStorage.getItem('digiya_admin_token') || ADMIN_TOKEN;
}

export function setAdminToken(token: string) {
  localStorage.setItem('digiya_admin_token', token);
}

type ApiResponse<T> = { ok: boolean; data?: T; error?: string };

async function parseJsonSafe(res: Response): Promise<ApiResponse<unknown>> {
  const text = await res.text();
  try {
    return JSON.parse(text) as ApiResponse<unknown>;
  } catch {
    throw new Error(
      'La respuesta de Sheets no es JSON. ¿Desplegaste la Web App como “Cualquiera” y copiaste la URL /exec?',
    );
  }
}

async function callApi<T>(action: string, payload: Record<string, unknown> = {}, admin = false): Promise<T> {
  const body: Record<string, unknown> = { action, ...payload };
  if (admin) body.adminToken = getAdminToken();
  const gasUrl = getGasUrl();

  if (gasUrl) {
    let res: Response;
    try {
      res = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
        redirect: 'follow',
      });
    } catch {
      throw new Error(
        'No se pudo contactar Google Apps Script. Revisa la URL /exec y tu conexión a internet.',
      );
    }
    const json = (await parseJsonSafe(res)) as ApiResponse<T>;
    if (!json.ok) throw new Error(json.error || 'Error en DIGIYA Sheets API');
    return json.data as T;
  }

  const res = await fetch('/api/digiya', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await parseJsonSafe(res)) as ApiResponse<T>;
  if (!json.ok) throw new Error(json.error || 'Error en DIGIYA LAN API');
  return json.data as T;
}

/** Prueba Sheets: health + setup + seed opcional */
export async function connectSheets(gasUrl: string, adminToken: string) {
  setGasUrl(gasUrl);
  setAdminToken(adminToken);
  const health = await callApi<{
    ok: boolean;
    service: string;
    spreadsheetUrl?: string;
    spreadsheetId?: string;
  }>('health');
  const setup = await callApi<{
    message: string;
    sheets: string[];
    spreadsheetUrl?: string;
  }>('setup', {}, true);
  return {
    health,
    setup,
    spreadsheetUrl: setup.spreadsheetUrl || health.spreadsheetUrl || '',
  };
}

export async function getLanPreferUrl(): Promise<string> {
  try {
    const res = await fetch('/api/lan-info');
    const data = (await res.json()) as { prefer: string };
    return data.prefer || window.location.origin;
  } catch {
    return window.location.origin;
  }
}

export async function getPublicClientUrl(slug: string): Promise<string> {
  const origin = window.location.origin;
  // Con Sheets en Netlify / dominio público: usar origin
  if (!origin.includes('localhost') && !origin.includes('127.0.0.1')) {
    return `${origin}/c/${slug}`;
  }
  // Dev local: QR con IP LAN
  const lan = await getLanPreferUrl();
  return `${lan}/c/${slug}`;
}

export const api = {
  health: () => callApi<{ ok: boolean; service: string; spreadsheetUrl?: string }>('health'),

  setup: () =>
    callApi<{ message: string; sheets: string[]; spreadsheetUrl?: string }>('setup', {}, true),

  seedCafeCentral: (data: Record<string, unknown> = {}) =>
    callApi<{ business: Business; branch: Branch; campaign: Campaign; clientPath: string }>(
      'seedCafeCentral',
      data,
      true,
    ),

  listBusinesses: () => callApi<{ items: Business[] }>('listBusinesses', {}, true),

  upsertBusiness: (data: Partial<Business> & { name: string }) =>
    callApi<Business>('upsertBusiness', data, true),

  listBranches: () => callApi<{ items: Branch[] }>('listBranches', {}, true),

  upsertBranch: (data: Partial<Branch> & { name: string; business_id: string }) =>
    callApi<Branch>('upsertBranch', data, true),

  geocodeAddress: (address: string) =>
    callApi<{ lat: number; lng: number; display_name: string }>('geocodeAddress', { address }, true),

  getBranchBySlug: (slug: string) =>
    callApi<{ branch: Branch; business: Business | null; campaigns: Campaign[] }>('getBranchBySlug', {
      slug,
    }),

  listCampaigns: (branch_id?: string) =>
    callApi<{ items: Campaign[] }>('listCampaigns', branch_id ? { branch_id } : {}, true),

  upsertCampaign: (data: Partial<Campaign> & { branch_id: string; title: string }) =>
    callApi<Campaign>('upsertCampaign', data as Record<string, unknown>, true),

  publishCampaign: (id: string) => callApi<PublishResult>('publishCampaign', { id }, true),

  pollNotifications: (device_id: string) =>
    callApi<{ items: Array<{ title: string; body: string; url: string }> }>('pollNotifications', {
      device_id,
    }),

  registerCustomer: (device_id: string, branch_id: string, name = '') =>
    callApi<{ id: string; device_id: string; branch_id: string; name?: string }>('registerCustomer', {
      device_id,
      branch_id,
      name,
    }),

  saveConsent: (customer_id: string) =>
    callApi<unknown>('saveConsent', { customer_id, marketing_opt_in: true }),

  savePushSubscription: (data: {
    customer_id: string;
    branch_id: string;
    endpoint?: string;
    keys?: Record<string, string>;
    device_id?: string;
  }) => callApi<unknown>('savePushSubscription', data as Record<string, unknown>),

  checkGeofence: (data: {
    customer_id: string;
    branch_id: string;
    lat: number;
    lng: number;
    accuracy_m?: number;
  }) => callApi<GeofenceResult>('checkGeofence', data as Record<string, unknown>),

  listCustomers: (branch_id?: string) =>
    callApi<{ items: Customer[] }>('listCustomers', branch_id ? { branch_id } : {}, true),

  listNotificationLogs: () =>
    callApi<{ items: Array<Record<string, unknown>> }>('listNotificationLogs', {}, true),

  listProximityEvents: () =>
    callApi<{ items: Array<Record<string, unknown>> }>('listProximityEvents', {}, true),
};
