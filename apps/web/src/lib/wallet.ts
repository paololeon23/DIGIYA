import { getDeviceId } from './device';
import type { Branch, Campaign } from '../types';

export type WalletStatus = {
  ok: boolean;
  apple: boolean;
  google: boolean;
  country?: string;
  currency?: string;
  message?: string;
};

export async function fetchWalletStatus(): Promise<WalletStatus> {
  try {
    const res = await fetch('/api/wallet/status');
    if (!res.ok) return { ok: false, apple: false, google: false };
    return (await res.json()) as WalletStatus;
  } catch {
    return { ok: false, apple: false, google: false };
  }
}

function payload(branch: Branch, campaign?: Campaign | null) {
  return {
    device_id: getDeviceId(),
    branch: {
      id: branch.id,
      name: branch.name,
      slug: branch.slug,
      address: branch.address,
      lat: branch.lat,
      lng: branch.lng,
      geofence_radius_m: branch.geofence_radius_m,
    },
    campaign: campaign
      ? {
          title: campaign.title,
          description: campaign.description,
          price: campaign.price,
        }
      : undefined,
  };
}

/** Descarga .pkpass e inicia “Añadir a Apple Wallet” en iPhone */
export async function addToAppleWallet(branch: Branch, campaign?: Campaign | null) {
  const res = await fetch('/api/wallet/apple', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload(branch, campaign)),
  });

  const type = res.headers.get('content-type') || '';
  if (!res.ok || type.includes('application/json')) {
    const err = await res.json().catch(() => ({ error: 'No se pudo generar la tarjeta' }));
    throw new Error((err as { error?: string }).error || 'Apple Wallet no disponible');
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  // En iPhone Safari abre el diálogo de Wallet
  window.location.href = url;
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Abre el flujo “Guardar en Google Wallet” */
export async function addToGoogleWallet(branch: Branch, campaign?: Campaign | null) {
  const res = await fetch('/api/wallet/google', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload(branch, campaign)),
  });
  const data = (await res.json()) as { ok?: boolean; saveUrl?: string; error?: string };
  if (!res.ok || !data.saveUrl) {
    throw new Error(data.error || 'Google Wallet no disponible');
  }
  window.location.href = data.saveUrl;
}

export function isAndroid(): boolean {
  return /Android/i.test(navigator.userAgent);
}

export function isApplePhone(): boolean {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent);
}
