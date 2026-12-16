// Some TV plugins list the volume as a light, so that HomeKit shows a slider. Here it belongs to the TV's tile.

import type { Accessory } from './api';

/** Only joins entries of the same physical device, and only if it has exactly one TV and one volume slider. */
export function joinTvs(list: Accessory[]): Accessory[] {
  const joined = new Map<string, Accessory>();
  const used = new Set<string>();
  for (const a of list) {
    if (a.type !== 'Television' || !a.device) continue;
    const same = list.filter((x) => x.device === a.device);
    const volume = same.filter((x) => x.type === 'Lightbulb' && /\bvolume$/i.test(x.name.trim()) && x.writable.includes('Brightness'));
    if (volume.length !== 1 || same.filter((x) => x.type === 'Television').length !== 1) continue;
    used.add(volume[0].id);
    joined.set(a.id, { ...a, parts: [{ ...volume[0], name: 'Volume' }] });
  }
  return list.filter((a) => !used.has(a.id)).map((a) => joined.get(a.id) ?? a);
}

const slider = (a: Accessory) => (a.type === 'Television' ? a.parts?.find((p) => p.type === 'Lightbulb') : undefined);

/** The volume slider with its level, while the TV is on. Nothing can be set while it is off. */
export function volumeOf(a: Accessory): { part: Accessory; level: number; muted: boolean } | null {
  const part = slider(a);
  const level = part?.values.Brightness;
  if (!part || a.values.Active !== 1 || typeof level !== 'number') return null;
  return { part, level, muted: !part.values.On };
}

/** "On · 57%", "On · Muted" or "Off". */
export function describeTv(a: Accessory): string {
  const v = volumeOf(a);
  return a.values.Active !== 1 ? 'Off' : v ? `On · ${v.muted ? 'Muted' : `${Math.round(v.level)}%`}` : 'On';
}
