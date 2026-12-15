// A garage door can have both an opener and a separate door sensor. These rules find the two that belong together.
// src/garage.ts has the same rules for the app; a test checks that they agree.

/** What is left of a name without the words every garage door has: "Left Garage Door Opener" → "left". */
export const doorKey = (name) => name.toLowerCase().replace(/\b(garage|doors?|openers?|sensors?|contact)\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const doorName = (name) => name.replace(/\s+opener$/i, '') || name;

/** Groups garage readings into doors: { key, name, parts }. Two parts only if the match is clear. */
export function doorsIn(sensors) {
  const only = (kind, key) => { const m = sensors.filter((s) => s.kind === kind && doorKey(s.name) === key); return m.length === 1 ? m[0] : null; };
  const doors = [], used = new Set();
  for (const s of sensors) {
    if (s.kind !== 'garage') continue;
    const key = doorKey(s.name), sensor = only('garage', key) && only('garageSensor', key);
    if (sensor) used.add(sensor);
    doors.push({ key: s.key, name: sensor ? doorName(s.name) : s.name, parts: sensor ? [s, sensor] : [s] });
  }
  for (const s of sensors) if (s.kind === 'garageSensor' && !used.has(s)) doors.push({ key: s.key, name: s.name, parts: [s] });
  return doors;
}
