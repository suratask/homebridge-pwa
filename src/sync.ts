// Keeps names, rooms, order, favorites and hidden items the same on every device of one person.
// The app's own server stores them (see server/app-api.mjs); older servers without it are fine too.

import type { Backend } from './api';
import { getLayout, onLayoutChange, updateLayout, type Layout } from './organizer';

const KEYS = ['names', 'rooms', 'renamedRooms', 'roomOrder', 'order', 'hidden', 'favorites', 'nightSkip'] as const;
export type Shared = Pick<Layout, (typeof KEYS)[number]>;
interface Saved { rev: number; layout?: Shared }
interface Known { user: string; rev: number; base: Shared }
export type SyncState = { status: 'off' | 'on' } | { status: 'choose'; theirs: Saved };

const KEY = 'hb.sync';
/** Arrangements saved before a list existed don't have it. */
const none = (k: string) => (['names', 'rooms', 'renamedRooms'].includes(k) ? {} : []);
export const pick = (l: Layout | Shared) => Object.fromEntries(KEYS.map((k) => [k, l[k] ?? none(k)])) as unknown as Shared;
const same = (a: unknown, b: unknown) => stable(a) === stable(b);
const stable = (v: unknown): string => (v && typeof v === 'object' && !Array.isArray(v)
  ? `{${Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${k}:${stable(x)}`)}}` : JSON.stringify(v));
export const isBlank = (s: Shared) => KEYS.every((k) => Object.keys(s[k]).length === 0);

/** Puts the changes made here since `base` on top of what another device saved. */
export function merge(...versions: [base: Shared, mine: Shared, theirs: Shared]): Shared {
  const [base, mine, theirs] = versions.map(pick);
  const out = { ...theirs } as Record<string, unknown>;
  for (const k of KEYS) {
    const [b, m, t] = [base[k], mine[k], theirs[k]];
    if (same(b, m)) continue;
    if (k === 'hidden' || k === 'favorites' || k === 'nightSkip') {
      const [bs, ms, ts] = [b as string[], m as string[], t as string[]];
      // A changed order can't be merged item by item, so the newest one is used as it is.
      out[k] = ms.length === bs.length ? ms
        : [...ts.filter((x) => ms.includes(x) || !bs.includes(x)), ...ms.filter((x) => !bs.includes(x) && !ts.includes(x))];
    } else if (Array.isArray(m)) out[k] = m;
    else {
      const [bo, mo] = [b as Record<string, string>, m as Record<string, string>];
      const next = { ...(t as Record<string, string>) };
      for (const id of new Set([...Object.keys(bo), ...Object.keys(mo)])) {
        if (bo[id] === mo[id]) continue;
        if (mo[id] === undefined) delete next[id]; else next[id] = mo[id];
      }
      out[k] = next;
    }
  }
  return out as unknown as Shared;
}

/** Starts syncing; returns a function that stops it. `onState` reports when the person has to choose. */
export function startSync(api: Backend, user: string, onState: (s: SyncState) => void) {
  let stopped = false;
  let applying = false;
  let busy = false;
  let again = false;
  let waiting = false; // for the person's choice
  let timer: ReturnType<typeof setTimeout> | undefined;

  const known = (): Known | null => {
    try { const k = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return k?.user === user ? k : null; } catch { return null; }
  };
  const remember = (s: Saved) => localStorage.setItem(KEY, JSON.stringify({ user, rev: s.rev, base: s.layout }));
  const apply = (s: Shared) => { applying = true; updateLayout(() => s); applying = false; };
  const put = (rev: number, layout: Shared) => api.app<Saved & { conflict?: boolean }>('PUT', '/app/layout', { rev, layout });

  const run = async () => {
    if (stopped || waiting) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      const theirs = await api.app<Saved>('GET', '/app/layout');
      if (theirs.layout) theirs.layout = pick(theirs.layout);
      if (stopped) return;
      const k = known();
      const mine = pick(getLayout());
      if (!theirs.layout) {
        if (!isBlank(mine)) remember(await put(theirs.rev, mine));
      } else if (!k) {
        if (isBlank(mine) || same(mine, theirs.layout)) { apply(theirs.layout); remember(theirs); } else {
          waiting = true;
          onState({ status: 'choose', theirs });
          return;
        }
      } else {
        const next = merge(k.base, mine, theirs.layout);
        const saved = same(next, theirs.layout) ? theirs : await put(theirs.rev, next);
        // The layout may have been changed again while this was on its way.
        const now = pick(getLayout());
        remember(saved);
        if (same(now, mine)) { if (!same(now, saved.layout)) apply(saved.layout!); } else { apply(merge(mine, now, saved.layout!)); again = true; }
      }
      onState({ status: 'on' });
    } catch (e) {
      // Another device saved first: fetch its version and combine again.
      if (e instanceof Error && e.message.startsWith('409')) again = true;
      else onState({ status: 'off' }); // offline, or a server without this: tried again later
    } finally {
      busy = false;
      if (again) { again = false; soon(); }
    }
  };
  const soon = () => { clearTimeout(timer); timer = setTimeout(run, 800); };
  const unsubscribe = onLayoutChange(() => { if (!applying) soon(); });
  const onVisible = () => { if (!document.hidden) run(); };
  document.addEventListener('visibilitychange', onVisible);
  const every = setInterval(() => { if (!document.hidden) run(); }, 60_000);
  run();

  return {
    choose(which: 'mine' | 'theirs', theirs: Saved) {
      localStorage.setItem('hb.layout.before-sync', JSON.stringify(getLayout()));
      if (which === 'theirs') apply(theirs.layout!);
      remember(theirs);
      waiting = false;
      onState({ status: 'on' });
      run(); // "mine" now counts as a change made here, so it is uploaded
    },
    stop() { stopped = true; clearTimeout(timer); clearInterval(every); unsubscribe(); document.removeEventListener('visibilitychange', onVisible); }
  };
}
