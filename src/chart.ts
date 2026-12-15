// The arithmetic behind the trend charts.

/** Round numbers that cover lo…hi. */
export function niceTicks(lo: number, hi: number, count = 3): number[] {
  const rough = (hi - lo) / count || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  const first = Math.floor(lo / step);
  const last = Math.ceil(hi / step);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(6)));
}

/** Widens a nearly flat range, so small wobbles don't look like big swings. */
export function widen(lo: number, hi: number, least: number, floor?: number): [number, number] {
  const extra = Math.max(0, least - (hi - lo)) / 2;
  let [a, b] = [lo - extra, hi + extra];
  if (floor !== undefined && a < floor) { b += floor - a; a = floor; }
  return [a, b];
}

/** Splits the line where readings are missing, so a gap isn't drawn as a steady value. */
export function segments(points: [number, number][], bucket: number): [number, number][][] {
  const out: [number, number][][] = [];
  points.forEach((p, i) => {
    if (i === 0 || p[0] - points[i - 1][0] > bucket * 2.5) out.push([]);
    out.at(-1)!.push(p);
  });
  return out;
}

/** Clock times (day) or midnights (week, month) to mark along the bottom. */
export function timeTicks(from: number, to: number, range: 'day' | 'week' | 'month'): number[] {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  const out: number[] = [];
  while (d.getTime() <= to) {
    if (d.getTime() >= from) out.push(d.getTime());
    if (range === 'day') d.setHours(d.getHours() + 6);
    else d.setDate(d.getDate() + (range === 'week' ? 1 : 7));
  }
  return out;
}
