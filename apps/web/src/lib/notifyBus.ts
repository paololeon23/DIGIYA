/** Bus de avisos entre pestañas del mismo origen (modo local / demo). */

const CHANNEL = 'digiya-notify';
const STORAGE_KEY = 'digiya_push_broadcast';

export type DigiyaNotifyPayload = {
  at: number;
  notifications: Array<{
    customer_id: string;
    device_id: string;
    title: string;
    body: string;
    url: string;
    campaign?: unknown;
  }>;
  campaign?: unknown;
};

export function broadcastNotify(payload: DigiyaNotifyPayload) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* ignore quota */
  }
  try {
    const bc = new BroadcastChannel(CHANNEL);
    bc.postMessage(payload);
    bc.close();
  } catch {
    /* Browser sin BroadcastChannel */
  }
}

export function listenNotify(handler: (payload: DigiyaNotifyPayload) => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    try {
      handler(JSON.parse(e.newValue) as DigiyaNotifyPayload);
    } catch {
      /* ignore */
    }
  };

  let bc: BroadcastChannel | null = null;
  try {
    bc = new BroadcastChannel(CHANNEL);
    bc.onmessage = (ev) => {
      if (ev.data) handler(ev.data as DigiyaNotifyPayload);
    };
  } catch {
    bc = null;
  }

  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('storage', onStorage);
    bc?.close();
  };
}
