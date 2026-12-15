// Temperature, humidity, fine dust and CO₂ over time: one reading per sensor every 5 minutes, for 31 days.
import fs from 'node:fs';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const STEP = 5 * MIN;
const KEEP = 31 * DAY;
/** How far back each range goes, and how much time one point on the chart covers. */
export const RANGES = { day: [DAY, 10 * MIN], week: [7 * DAY, 60 * MIN], month: [30 * DAY, 4 * 60 * MIN] };

const round = (n) => Math.round(n * 100) / 100;

export class Trends {
  constructor(store, now = Date.now) {
    Object.assign(this, { store, now });
    this.sensors = store.read('trend-sensors.json', {}); // key → { name, kind, device, type }
    this.load();
  }

  load() {
    let text = '';
    try { text = fs.readFileSync(this.store.file('trends.jsonl'), 'utf8'); } catch { /* none yet */ }
    const oldest = this.now() - KEEP;
    this.rows = text.split('\n').flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } })
      .filter((r) => r?.t > oldest && r.v && typeof r.v === 'object');
    this.store.writeText('trends.jsonl', this.rows.map((r) => JSON.stringify(r) + '\n').join(''));
    this.trimmed = this.now();
  }

  due() { return Math.floor(this.now() / STEP) !== Math.floor((this.rows.at(-1)?.t ?? 0) / STEP); }

  /** `readings` is a list of { key, name, kind, device, type, value }. */
  add(readings) {
    const good = readings.filter((r) => Number.isFinite(r.value));
    if (!good.length || !this.due()) return;
    let changed = false;
    for (const { key, name, kind, device, type } of good) {
      const s = this.sensors[key];
      if (s?.name === name && s.device === device) continue;
      this.sensors[key] = { name, kind, device, type };
      changed = true;
    }
    if (changed) this.store.write('trend-sensors.json', this.sensors);
    const row = { t: this.now(), v: Object.fromEntries(good.map((r) => [r.key, round(r.value)])) };
    this.rows.push(row);
    fs.appendFileSync(this.store.file('trends.jsonl'), JSON.stringify(row) + '\n', { mode: 0o600 });
    if (this.now() - this.trimmed > DAY) this.load();
  }

  series(range) {
    const [length, bucket] = RANGES[range];
    const to = this.now();
    const from = to - length;
    const all = new Map();
    for (const { t, v } of this.rows) {
      if (t < from) continue;
      for (const [key, value] of Object.entries(v)) {
        if (!this.sensors[key]) continue;
        const s = all.get(key) ?? { low: value, high: value, last: null, buckets: new Map() };
        all.set(key, s);
        s.low = Math.min(s.low, value);
        s.high = Math.max(s.high, value);
        s.last = [t, value];
        const at = Math.floor(t / bucket) * bucket;
        const b = s.buckets.get(at) ?? [0, 0, 0];
        s.buckets.set(at, [b[0] + t, b[1] + value, b[2] + 1]);
      }
    }
    return {
      from, to, bucket,
      series: [...all].map(([key, s]) => ({
        key, ...this.sensors[key], low: s.low, high: s.high,
        latest: to - s.last[0] < 15 * MIN ? s.last[1] : null, // old readings aren't "now"
        points: [...s.buckets.values()].map(([t, v, n]) => [Math.round(t / n), round(v / n)])
      })).sort((a, b) => a.name.localeCompare(b.name))
    };
  }
}
