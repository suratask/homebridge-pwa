// The night check: what is still open, unlocked or on. The server repeats it at bedtime (server/night.mjs)
// for the accessories listed here, so both follow the same choices.

import { DoorState, type Accessory } from './api';
import { doorState, isEchoShow, isOn, tapAction } from './accessory';
import type { Arranged } from './organizer';

export type Attention = 'open' | 'unlocked' | 'on';

/** What an accessory is checked for, or null. Purifiers, fans and blinds often stay on or open at night, so they don't count. */
export function checkedFor(a: Accessory): Attention | null {
  switch (a.type) {
    case 'GarageDoorOpener': case 'ContactSensor': case 'Door': case 'Window': return 'open';
    case 'LockMechanism': return 'unlocked';
    case 'Lightbulb': case 'Switch': case 'Outlet': case 'HeaterCooler': return 'on';
    case 'Television': return isEchoShow(a) ? null : 'on';
    default: return null;
  }
}

/** The word to show if it needs attention now. */
export function attention(a: Accessory): Attention | null {
  const what = checkedFor(a);
  return what && (what === 'unlocked' ? !isOn(a) : isOn(a)) ? what : null;
}

export const candidates = (all: Arranged[]) => all.filter((a) => !a.hidden && checkedFor(a));
export const needsAttention = (all: Arranged[], skip: string[]) => candidates(all).filter((a) => !skip.includes(a.id) && attention(a));

/** "Garage Door open · 2 on" */
export function nightSummary(list: Arranged[]): string {
  const out = (['open', 'unlocked', 'on'] as const).flatMap((w) => {
    const these = list.filter((a) => attention(a) === w);
    return these.length ? [these.length === 1 ? `${these[0].name} ${w}` : `${these.length} ${w}`] : [];
  });
  return out.join(' · ') || 'Nothing open or left on';
}

/** The button that settles it, or null if it can't be done from here. */
export function settle(a: Accessory): { label: string; characteristic: string; value: unknown } | null {
  if (a.type === 'GarageDoorOpener') {
    return a.writable.includes('TargetDoorState') && doorState(a) !== DoorState.CLOSING ? { label: 'Close', characteristic: 'TargetDoorState', value: DoorState.CLOSED } : null;
  }
  const t = tapAction(a);
  return t && { label: a.type === 'LockMechanism' ? 'Lock' : 'Turn off', ...t };
}

export interface NightItem { name: string; at: string[] }

/** What the server needs to check the same things. Sorted, so that only real changes are sent. */
export const nightItems = (all: Arranged[], skip: string[]): NightItem[] => candidates(all)
  .filter((a) => !skip.includes(a.id))
  .map((a) => ({ name: a.name, at: [a.at, a.doorSensor?.at].filter((x): x is string => !!x) }))
  .filter((x) => x.at.length)
  .sort((x, y) => (x.at[0] < y.at[0] ? -1 : 1));
