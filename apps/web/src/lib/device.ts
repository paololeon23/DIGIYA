import { uuid } from './uuid';

const DEVICE_KEY = 'digiya_device_id';

export function getDeviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = uuid();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export function getCustomerIdForBranch(branchId: string) {
  return localStorage.getItem(`digiya_customer_${branchId}`);
}

export function setCustomerIdForBranch(branchId: string, customerId: string) {
  localStorage.setItem(`digiya_customer_${branchId}`, customerId);
}

export async function showLocalNotification(title: string, body: string, url?: string) {
  if (!('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg?.showNotification) {
    await reg.showNotification(title, {
      body,
      icon: '/digiya-icon.svg',
      data: { url: url || '/' },
      tag: `digiya-${url || 'promo'}`,
    });
    return true;
  }

  // Fallback sin SW
  // eslint-disable-next-line no-new
  new Notification(title, { body, icon: '/digiya-icon.svg' });
  return true;
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const result = await Notification.requestPermission();
  return result === 'granted';
}

export function geoErrorMessage(err: GeolocationPositionError | Error | unknown): string {
  const code = (err as GeolocationPositionError)?.code;
  const msg = String((err as Error)?.message || err || '');
  if (code === 1 || /denied/i.test(msg)) {
    return 'Ubicación bloqueada. Sal de Navegación privada, abre el link normal y toca Permitir. Si ya lo hiciste: Ajustes → Safari → Ubicación → Preguntar.';
  }
  if (code === 2 || /unavailable/i.test(msg)) {
    return 'No se pudo obtener la ubicación. Revisa el GPS.';
  }
  if (code === 3 || /timeout/i.test(msg)) {
    return 'La ubicación tardó demasiado. Intenta de nuevo.';
  }
  return msg || 'Error de ubicación';
}

export function requestCurrentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Este celular no soporta ubicación'));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 0,
    });
  });
}

export function watchPosition(
  onPos: (coords: GeolocationCoordinates) => void,
  onErr?: (err: GeolocationPositionError) => void,
) {
  if (!navigator.geolocation) {
    throw new Error('Geolocalización no disponible');
  }
  return navigator.geolocation.watchPosition(
    (pos) => onPos(pos.coords),
    onErr,
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
  );
}
