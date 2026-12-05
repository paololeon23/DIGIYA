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

export async function ensureNotificationPermission() {
  if (!('Notification' in window)) {
    throw new Error('Este navegador no soporta notificaciones');
  }
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') {
    throw new Error('Notificaciones bloqueadas en el navegador');
  }
  const result = await Notification.requestPermission();
  return result === 'granted';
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
