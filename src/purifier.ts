// Shows an air purifier and its light, night mode, air quality and filter as one tile.

import type { Accessory } from './api';

const PARTS = new Set(['FilterMaintenance', 'AirQualitySensor', 'Lightbulb', 'Switch']);

/** "Kitchen Purifier Night Mode" → "Night Mode" when the purifier is called "Kitchen Purifier". */
function partName(part: Accessory, main: Accessory): string {
  const own = main.name.trim().toLowerCase();
  const short = part.name.trim().toLowerCase().startsWith(own) ? part.name.trim().slice(own.length).trim() : part.name.trim();
  if (part.type === 'Lightbulb' && /^(led|light)?$/i.test(short)) return 'Display light';
  return short || part.name;
}

/** Only joins entries of the same physical device, and only if it has exactly one purifier. */
export function joinPurifiers(list: Accessory[]): Accessory[] {
  const joined = new Map<string, Accessory>();
  const used = new Set<string>();
  for (const a of list) {
    if (a.type !== 'AirPurifier' || !a.device) continue;
    const same = list.filter((x) => x.device === a.device);
    if (same.filter((x) => x.type === 'AirPurifier').length !== 1) continue;
    const parts = same.filter((x) => PARTS.has(x.type)).map((p) => ({ ...p, name: partName(p, a) }));
    if (!parts.length) continue;
    parts.forEach((p) => used.add(p.id));
    joined.set(a.id, { ...a, parts });
  }
  return list.filter((a) => !used.has(a.id)).map((a) => joined.get(a.id) ?? a);
}

const part = (a: Accessory, type: string) => a.parts?.find((p) => p.type === type);

/** Percent left, or null if the purifier doesn't say. */
export function filterLife(a: Accessory): number | null {
  const v = part(a, 'FilterMaintenance')?.values.FilterLifeLevel ?? a.values.FilterLifeLevel;
  return typeof v === 'number' ? v : null;
}
export const filterDue = (a: Accessory) => Number(part(a, 'FilterMaintenance')?.values.FilterChangeIndication ?? a.values.FilterChangeIndication ?? 0) === 1;
export const airOf = (a: Accessory) => part(a, 'AirQualitySensor');

export function describePurifier(a: Accessory): string {
  const v = a.values;
  const on = v.Active === 1 || v.Active === true;
  const how = v.TargetAirPurifierState === 1 ? 'Auto' : typeof v.RotationSpeed === 'number' ? `${Math.round(v.RotationSpeed)}%` : '';
  return [on ? 'On' : 'Off', on && how, filterDue(a) && 'Change filter'].filter(Boolean).join(' · ');
}
