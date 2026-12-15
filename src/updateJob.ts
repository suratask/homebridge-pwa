// Updates: back up, install, restart, then check that everything came back. They keep running while
// the person looks at other screens, so they are kept here. What was there before is saved on the
// device, so the check still works if the app is closed in between.
import { useEffect, useState } from 'preact/hooks';
import type { Backend } from './api';
import { stripAnsi } from './ansi';
import { missing, type Device } from './inventory';

export type Step = 'backup' | 'install' | 'restart' | 'check' | 'done';
export interface Result { missing: string[]; stopped: string[]; old: string[]; total: number }
export interface Job {
  names: string[]; titles: string[]; output: string; step: Step; shown: boolean;
  failed?: string; result?: Result; backupAt?: number;
  before?: Device[]; down?: string[]; // plugins that weren't running before either
  versions?: Record<string, string>; restartedAt?: number; whole?: boolean;
}
export const isBusy = (j: Job | null) => !!j && !j.failed && (j.step === 'backup' || j.step === 'install' || j.step === 'check');

const KEY = 'hb.update';
const KEEP = 24 * 3_600_000;
const CHECK_EVERY = 4000;
const GIVE_UP = 4 * 60_000;

function load(): Job | null {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) ?? 'null') as (Job & { at: number }) | null;
    return j && Date.now() - j.at < KEEP ? { ...j, shown: false } : null;
  } catch { return null; }
}
let job: Job | null = load();
const listeners = new Set<(j: Job | null) => void>();
function put(j: Job | null) {
  job = j;
  // Only worth keeping between a finished installation and the end of the check.
  if (j && !j.failed && (j.step === 'restart' || j.step === 'check')) localStorage.setItem(KEY, JSON.stringify({ ...j, output: '', at: Date.now() }));
  else localStorage.removeItem(KEY);
  listeners.forEach((f) => f(j));
}
const change = (c: Partial<Job>) => { if (job) put({ ...job, ...c }); };
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface Target { name: string; title: string; version?: string }

export async function startUpdate(api: Backend, targets: Target[], finished: () => void) {
  if (job && (isBusy(job) || job.step === 'restart') && !job.failed) { change({ shown: true }); return; }
  const names = targets.map((t) => t.name);
  put({ names, titles: targets.map((t) => t.title), output: '', step: 'backup', shown: true });
  try {
    const [before, bridges] = await Promise.all([api.devices(), api.bridges()]);
    const down = bridges.filter((b) => b.state !== 'up').map((b) => b.id);
    const backupAt = await api.saveBackup();
    change({ before, down, backupAt, step: 'install', versions: Object.fromEntries(targets.flatMap((t) => (t.version ? [[t.name, t.version]] : []))) });
  } catch (e) {
    change({ shown: true, failed: `The backup didn't work, so nothing was installed. ${text(e)}` });
    return;
  }
  try {
    for (const name of names) await api.updatePlugin(name, (t) => change({ output: (job!.output + stripAnsi(t)).slice(-50_000) }));
    change({ step: 'restart', shown: true });
  } catch (e) {
    change({ shown: true, failed: text(e) });
  }
  finished();
}

/** Restarts only the updated plugins if each runs on its own bridge, otherwise all of Homebridge. */
export async function restartAndCheck(api: Backend) {
  if (!job || job.step !== 'restart') return;
  const own = (await api.bridges()).filter((b) => job!.names.includes(b.plugin));
  const whole = job.names.some((n) => !own.some((b) => b.plugin === n));
  if (whole) await api.restart(); else for (const b of own) await api.restartBridge(b.id);
  change({ step: 'check', restartedAt: Date.now(), whole });
  await check(api);
}

let checking = false;
export async function check(api: Backend, again = false) {
  if (!job?.before || checking) return;
  checking = true;
  if (again) change({ step: 'check', result: undefined, restartedAt: Date.now() - 60_000 });
  const started = Date.now();
  try {
    // Until Homebridge has really stopped, it still lists everything from before.
    await wait(Math.max(0, (job.restartedAt ?? 0) + (api.demo ? 2000 : job.whole ? 30_000 : 12_000) - Date.now()));
    let result: Result | undefined, good = 0;
    while (job?.step === 'check') {
      try {
        const [after, bridges, plugins] = await Promise.all([api.devices(), api.bridges(), api.plugins()]);
        const gone = missing(job.before ?? [], after);
        result = {
          missing: gone.map((d) => d.name), total: after.length,
          stopped: bridges.filter((b) => b.state !== 'up' && !job?.down?.includes(b.id)).map((b) => b.name),
          old: Object.entries(job.versions ?? {}).filter(([n, v]) => plugins.some((p) => p.name === n && p.installedVersion !== v)).map(([n]) => n)
        };
        good = result.missing.length || result.stopped.length ? 0 : good + 1;
      } catch { good = 0; /* still starting */ }
      if (good > 1 || Date.now() - started > (again ? 20_000 : GIVE_UP)) break;
      await wait(CHECK_EVERY);
    }
    if (job?.step === 'check') change(result ? { step: 'done', shown: true, result } : { shown: true, step: 'done', failed: "Homebridge isn't answering yet. Look at the logs, or check again in a minute." });
  } finally { checking = false; }
}

/** Carries on with a check that was interrupted. */
export const resume = (api: Backend) => { if (job?.step === 'check' && !job.failed) check(api); };

export const showJob = (shown: boolean) => (!shown && job && (job.failed || job.step === 'done') ? put(null) : change({ shown }));

export function useJob() {
  const [j, setJ] = useState(job);
  useEffect(() => { listeners.add(setJ); setJ(job); return () => { listeners.delete(setJ); }; }, []);
  return j;
}
