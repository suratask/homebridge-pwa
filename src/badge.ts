import type { Accessory } from './api';
import { isOpenGarage } from './accessory';

/** Puts a badge on the Home Screen icon while any garage door is not closed (installed app only). */
export function updateBadge(list: Accessory[] | undefined) {
  if (!list || !('setAppBadge' in navigator)) return;
  const open = list.filter(isOpenGarage).length;
  (open ? navigator.setAppBadge(open) : navigator.clearAppBadge()).catch(() => { /* not allowed here */ });
}
