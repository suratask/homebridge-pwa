// Notices a new version of the app. It is used the next time the app opens, or at once with a tap.
import { useEffect, useState } from 'preact/hooks';

let ready = false;
const listeners = new Set<(v: boolean) => void>();

export function watchForUpdates() {
  const sw = navigator.serviceWorker;
  if (!sw || import.meta.env.DEV) return;
  // Without one, this is the first visit and there is nothing to update.
  let had = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (had) { ready = true; listeners.forEach((f) => f(true)); }
    had = true;
  });
  // A tapped notification says which screen to show.
  sw.addEventListener('message', (e) => { if (typeof e.data?.open === 'string' && e.data.open.startsWith('#/')) location.hash = e.data.open; });
  sw.register('/sw.js').then((reg) => {
    let last = Date.now();
    const check = () => {
      if (document.hidden || Date.now() - last < 60_000) return;
      last = Date.now();
      reg.update().catch(() => { /* offline: checked again later */ });
    };
    document.addEventListener('visibilitychange', check);
    setInterval(check, 30 * 60_000);
  }).catch(() => { /* not allowed over plain http */ });
}

export function useUpdateReady() {
  const [v, setV] = useState(ready);
  useEffect(() => { listeners.add(setV); setV(ready); return () => { listeners.delete(setV); }; }, []);
  return v;
}
