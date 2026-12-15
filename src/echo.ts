// The Echo Show plugin lists an Echo's Do Not Disturb and shortcut switches as devices of their own. Here they belong to the Echo.

import { isEchoShow } from './accessory';
import type { Accessory } from './api';

const DND = 'Echo Do Not Disturb', SHORTCUT = 'Echo shortcut';
const lower = (s: string) => s.trim().toLowerCase();

/** Every Echo has its own bridge, so this goes by name: "Office Echo" and "Office Echo Do Not Disturb". The longest name that fits wins. */
export function joinEchos(list: Accessory[]): Accessory[] {
  const echos = list.filter(isEchoShow).sort((a, b) => b.name.length - a.name.length);
  const parts = new Map<string, Accessory[]>();
  const used = new Set<string>();
  for (const a of list) {
    if (a.type !== 'Switch' || (a.model !== DND && a.model !== SHORTCUT)) continue;
    const echo = echos.find((e) => a.model === DND ? lower(a.name) === `${lower(e.name)} do not disturb` : lower(a.name).startsWith(`${lower(e.name)} `));
    if (!echo) continue;
    used.add(a.id);
    parts.set(echo.id, [...(parts.get(echo.id) ?? []), a]);
  }
  return list.filter((a) => !used.has(a.id)).map((a) => (parts.has(a.id) ? { ...a, parts: parts.get(a.id) } : a));
}

/** Shortcut switches are not shown: the remote already has a button for each shortcut. */
export const doNotDisturb = (a: Accessory) => a.parts?.find((p) => p.model === DND);
