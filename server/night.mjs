// The bedtime check: tells each phone, at the time it chose, what is still open, unlocked or on.
// The app decides which accessories count (src/night.ts) and saves that list here, so hidden and
// skipped ones and the names people chose are the same in the app and in the notification.

const WINDOW = 30; // minutes after bedtime in which a late check still makes sense
const strings = (v) => (Array.isArray(v) ? v : []);

export const cleanNight = (items) => strings(items).slice(0, 300).flatMap((x) => {
  const at = strings(x?.at).filter((a) => typeof a === 'string' && /^[0-9A-F:]{17}\/\d+\/\d+$/.test(a)).slice(0, 4);
  return typeof x?.name === 'string' && at.length ? [{ name: x.name.slice(0, 100), at }] : [];
});

export const validTime = (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
export const validZone = (z) => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return typeof z === 'string'; } catch { return false; } };

/** Minutes since `time` was last on the clock in `zone`. */
export function minutesSince(time, zone, now) {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now).split(':').map(Number);
  const [th, tm] = time.split(':').map(Number);
  return (h * 60 + m - th * 60 - tm + 1440) % 1440;
}

/** "Garage Door is open. Porch Light is on." */
export function sentence(found) {
  const shown = found.length > 4 ? found.slice(0, 3) : found;
  return shown.map((f) => `${f.name} is ${f.word}.`).join(' ') + (found.length > shown.length ? ` And ${found.length - shown.length} more.` : '');
}

/** What needs attention. `states` has a word ("open", "unlocked", "on") or null for every accessory that could be read. */
export const findings = (items, states) => items.flatMap((x) => { const word = x.at.map((a) => states.get(a)).find(Boolean); return word ? [{ name: x.name, word }] : []; });

export class Night {
  constructor({ store, phones, notify, readStates, now = Date.now }) { Object.assign(this, { store, phones, notify, readStates, now }); }

  items(user) { const all = this.store.read('night.json', {}); return Object.hasOwn(all, user) ? all[user] : []; }

  save(user, items) {
    const all = this.store.read('night.json', {});
    Object.defineProperty(all, user, { value: cleanNight(items), enumerable: true, configurable: true, writable: true });
    this.store.write('night.json', all);
  }

  /** Names the bedtime check can't see, such as a camera's light, which Homebridge publishes on its own. */
  async unseen(user) {
    const states = await this.readStates();
    return this.items(user).filter((x) => !x.at.some((a) => states.has(a))).map((x) => x.name);
  }

  async tick() {
    const told = this.store.read('night-told.json', {});
    const due = this.phones().filter(({ id, prefs: p }) => p.night && minutesSince(p.nightTime, p.timeZone, this.now()) < WINDOW
      && !(told[id]?.time === p.nightTime && this.now() - told[id].at < 12 * 3_600_000));
    if (!due.length) return;
    // Written down first, so a problem below can't repeat the message every 15 seconds.
    const ids = new Set(this.phones().map((p) => p.id));
    const next = Object.fromEntries(Object.entries(told).filter(([id]) => ids.has(id)));
    for (const { id, prefs } of due) next[id] = { time: prefs.nightTime, at: this.now() };
    this.store.write('night-told.json', next);
    const states = await this.readStates();
    for (const user of new Set(due.map((p) => p.user))) {
      const items = this.items(user);
      const mine = new Set(due.filter((p) => p.user === user).map((p) => p.id));
      const send = (title, body) => this.notify((_, id) => mine.has(id), { title, body, tag: 'night', url: '/#/home' });
      if (!items.length) continue;
      if (!items.some((x) => x.at.some((a) => states.has(a)))) { send('Night check', "Homebridge isn't answering, so nothing could be checked."); continue; }
      const found = findings(items, states);
      if (found.length) send('Before you go to bed', sentence(found));
    }
  }
}
