// What a room page shows and what its "All off" button may switch.

import { humidityOf } from './climate';
import { isOn, tapAction } from './accessory';
import type { Arranged } from './organizer';
import { degrees } from './units';

export const roomLink = (room: string) => `#/accessories/room/${encodeURIComponent(room)}`;
/** The room in the address, or null. */
export function roomFromHash(hash: string): string | null {
  const m = hash.match(/^#\/accessories\/room\/(.+)$/);
  try { return m && decodeURIComponent(m[1]); } catch { return null; }
}

/** Never garage doors, locks, blinds, alarms or TVs. */
const CAN_TURN_OFF = new Set(['Lightbulb', 'Switch', 'Outlet', 'Fan', 'Fanv2', 'AirPurifier', 'HeaterCooler', 'HumidifierDehumidifier']);
export const onInRoom = (items: Arranged[]) => items.filter((a) => !a.hidden && CAN_TURN_OFF.has(a.type) && isOn(a) && tapAction(a));

const average = (list: number[]) => list.reduce((s, v) => s + v, 0) / list.length;

/** "72° · 45%" */
export function roomClimate(items: Arranged[]): string {
  const shown = items.filter((a) => !a.hidden);
  const temps = shown.map((a) => a.values.CurrentTemperature).filter((v): v is number => typeof v === 'number');
  const humid = shown.map(humidityOf).filter((v): v is number => v !== null);
  return [temps.length && degrees(average(temps)), humid.length && `${Math.round(average(humid))}%`].filter(Boolean).join(' · ');
}
