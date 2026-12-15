// Turning notifications on and off on this device.
import type { Backend } from './api';

export interface Prefs { garage: boolean; garageMinutes: number; battery: boolean; plugins: boolean; updates: boolean; night: boolean; nightTime: string }
export const defaultPrefs: Prefs = { garage: true, garageMinutes: 10, battery: true, plugins: true, updates: true, night: false, nightTime: '22:30' };

const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Why notifications can't be used here, or null if they can. */
export function pushProblem(): string | null {
  if (!window.isSecureContext) return 'Notifications need the https:// address of this app.';
  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  if (isIos && !installed) return 'Add this app to your Home Screen first (Share → Add to Home Screen), then open it from there.';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return "This browser doesn't support notifications.";
  if (Notification.permission === 'denied') return "Notifications are blocked for this app. Allow them in your device's settings.";
  return null;
}

/** Bedtime is meant in the time zone this device is in. */
const here = (prefs: Prefs) => ({ ...prefs, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const current = async () => {
  const reg = await navigator.serviceWorker?.getRegistration();
  return (await reg?.pushManager?.getSubscription()) ?? null;
};
export const isSubscribed = async () => !!(await current().catch(() => null)) && 'Notification' in window && Notification.permission === 'granted';

export async function enablePush(api: Backend, publicKey: string, prefs: Prefs) {
  // Asked first: iPhones only allow it straight after a tap.
  if (await Notification.requestPermission() !== 'granted') throw new Error("Notifications weren't allowed.");
  const reg = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: bytes(publicKey) };
  const subscription = await reg.pushManager.subscribe(options).catch(async () => {
    // Left over from another server or an older key.
    await (await reg.pushManager.getSubscription())?.unsubscribe();
    return reg.pushManager.subscribe(options);
  });
  try {
    await api.app('PUT', '/app/push', { subscription: subscription.toJSON(), prefs: here(prefs), test: true });
  } catch (e) { await subscription.unsubscribe().catch(() => {}); throw e; }
}

export async function savePrefs(api: Backend, prefs: Prefs) {
  const s = await current();
  if (s) await api.app('PUT', '/app/push', { subscription: s.toJSON(), prefs: here(prefs) });
}

export async function disablePush(api: Backend) {
  const s = await current();
  if (!s) return;
  await api.app('DELETE', '/app/push', { endpoint: s.endpoint }).catch(() => { /* the server forgets it once messages bounce */ });
  await s.unsubscribe();
}
