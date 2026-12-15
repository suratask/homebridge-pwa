import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../context';
import { useStored } from '../hooks';
import { defaultPrefs, disablePush, enablePush, isSubscribed, pushProblem, savePrefs, type Prefs } from '../push';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

const kinds: [keyof Prefs & ('garage' | 'battery' | 'plugins' | 'updates' | 'night'), string][] = [
  ['garage', 'Garage left open'], ['battery', 'Low battery'], ['plugins', 'Plugin stopped'],
  ['updates', 'Updates available'], ['night', 'Night check at bedtime']
];

export function NotificationsSheet({ onClose }: { onClose: () => void }) {
  const { api, toast } = useApp();
  const [saved, setPrefs] = useStored<Prefs>('hb.push', defaultPrefs);
  const prefs = { ...defaultPrefs, ...saved }; // kinds added since then
  const [on, setOn] = useState<boolean | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(pushProblem);

  useEffect(() => {
    isSubscribed().then(setOn);
    api.app<{ publicKey: string; available: boolean }>('GET', '/app/push')
      .then((r) => (r.available ? setKey(r.publicKey) : setProblem("This server isn't set up for notifications. Update the app on your Homebridge machine.")))
      .catch((e) => setProblem(e.message));
  }, [api]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
    setOn(await isSubscribed());
    setBusy(false);
  };
  const change = (p: Partial<Prefs>) => {
    const next = { ...prefs, ...p };
    const before = prefs;
    setPrefs(next);
    if (on) savePrefs(api, next).catch((e) => { setPrefs(before); toast(e.message); });
  };

  return (
    <Sheet title="Notifications" onClose={onClose}>
      {problem ? <p class="note"><Icon name="bell" size={18} /> {problem}</p> : (
        <>
          <div class="card list org-list">
            {kinds.map(([k, label]) => (
              <div key={k} class="org-row">
                <span id={`push-${k}`}>{label}</span>
                <button role="switch" aria-checked={prefs[k]} aria-labelledby={`push-${k}`} class="switch" onClick={() => change({ [k]: !prefs[k] })} />
              </div>
            ))}
            {prefs.garage && (
              <label class="org-row">
                <span>Garage open for</span>
                <select value={prefs.garageMinutes} onChange={(e) => change({ garageMinutes: Number(e.currentTarget.value) })}>
                  {[5, 10, 15, 30, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}
                </select>
                <Icon name="chevron" size={14} />
              </label>
            )}
            {prefs.night && (
              <label class="org-row">
                <span>Bedtime</span>
                <input type="time" required value={prefs.nightTime} onChange={(e) => { if (e.currentTarget.value) change({ nightTime: e.currentTarget.value }); }} />
              </label>
            )}
          </div>
          {prefs.night && <p class="muted small">You only get the bedtime message if something is open, unlocked or still on.</p>}
          {on
            ? <button class="btn" disabled={busy} onClick={() => run(() => disablePush(api))}><Icon name="bell" /> Turn off on this device</button>
            : <button class="btn primary" disabled={busy || !key || on === null} onClick={() => run(async () => { await enablePush(api, key!, prefs); toast('Test notification sent.'); })}>{busy ? 'Turning on…' : 'Turn on for this device'}</button>}
        </>
      )}
      <p class="muted small">Smoke, CO and break-in alarms are not sent from here. Keep using your alarm company's app for those.</p>
      <button class="btn" onClick={onClose}>Close</button>
    </Sheet>
  );
}
