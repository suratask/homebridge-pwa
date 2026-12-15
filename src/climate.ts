// Shows a thermometer that also measures humidity as one tile.

import type { Accessory } from './api';

/** Only joins entries of the same physical device, and only if it has exactly one of each. */
export function joinClimate(list: Accessory[]): Accessory[] {
  const joined = new Map<string, Accessory>();
  const used = new Set<string>();
  for (const a of list) {
    if (a.type !== 'TemperatureSensor' || !a.device) continue;
    const same = list.filter((x) => x.device === a.device);
    const humidity = same.filter((x) => x.type === 'HumiditySensor');
    if (humidity.length !== 1 || same.filter((x) => x.type === 'TemperatureSensor').length !== 1) continue;
    used.add(humidity[0].id);
    joined.set(a.id, { ...a, parts: humidity });
  }
  return list.filter((a) => !used.has(a.id)).map((a) => joined.get(a.id) ?? a);
}

/** Percent, from a humidity sensor or a tile that includes one. */
export function humidityOf(a: Accessory): number | null {
  const v = a.values.CurrentRelativeHumidity ?? a.parts?.find((p) => p.type === 'HumiditySensor')?.values.CurrentRelativeHumidity;
  return typeof v === 'number' ? v : null;
}
