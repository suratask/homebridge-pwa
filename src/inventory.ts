// What Homebridge had before an update, to check afterwards that nothing went missing.

export interface Device { bridge: string; name: string }

/** Devices that are no longer there. Two with the same name on one bridge are counted. */
export function missing(before: Device[], after: Device[]): Device[] {
  const left = new Map<string, number>();
  const key = (d: Device) => `${d.bridge}|${d.name}`;
  for (const d of after) left.set(key(d), (left.get(key(d)) ?? 0) + 1);
  return before.filter((d) => {
    const n = left.get(key(d)) ?? 0;
    if (n) left.set(key(d), n - 1);
    return !n;
  });
}
