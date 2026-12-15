// Shows a garage door opener and the separate sensor on the same door as one garage door.
// server/garage.mjs has the same rules for alerts and activity; a test checks that they agree.

import { DoorState, type Accessory } from './api';

/** What is left of a name without the words every garage door has: "Left Garage Door Opener" → "left". */
export const doorKey = (name: string) => name.toLowerCase().replace(/\b(garage|doors?|openers?|sensors?|contact)\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const doorName = (name: string) => name.replace(/\s+opener$/i, '') || name;

/** The opener can be a minute behind the sensor, so a shorter difference means nothing. */
const DISAGREE_AFTER = 3 * 60_000;
const since = new Map<string, number>();

export function joinGarages(list: Accessory[], now = Date.now()): Accessory[] {
  const openers = list.filter((a) => a.type === 'GarageDoorOpener');
  const sensors = list.filter((a) => a.type === 'ContactSensor' && /garage/i.test(a.name));
  const only = (from: Accessory[], key: string) => { const m = from.filter((a) => doorKey(a.name) === key); return m.length === 1 ? m[0] : undefined; };
  const joined = new Map<string, Accessory>();
  const used = new Set<string>();
  for (const a of openers) {
    const s = only(openers, doorKey(a.name)) && only(sensors, doorKey(a.name));
    const v = s?.values.ContactSensorState;
    if (!s || typeof v !== 'number') continue;
    used.add(s.id);
    const open = v === 1;
    if (open === ((a.values.CurrentDoorState ?? DoorState.CLOSED) !== DoorState.CLOSED)) since.delete(a.id);
    else if (!since.has(a.id)) since.set(a.id, now);
    const disagrees = now - (since.get(a.id) ?? now) >= DISAGREE_AFTER;
    joined.set(a.id, { ...a, name: doorName(a.name), battery: a.battery ?? s.battery, doorSensor: { id: s.id, at: s.at, open, disagrees } });
  }
  return list.filter((a) => !used.has(a.id)).map((a) => joined.get(a.id) ?? a);
}
