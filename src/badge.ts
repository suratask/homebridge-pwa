import { DoorState, type Accessory } from './api';

/** Puts a badge on the Home Screen icon while any garage door is not closed (installed app only). */
export function updateBadge(list: Accessory[] | undefined) {
  if (!list || !('setAppBadge' in navigator)) return;
  const open = list.filter((a) => a.type === 'GarageDoorOpener' && a.values.CurrentDoorState !== DoorState.CLOSED).length;
  (open ? navigator.setAppBadge(open) : navigator.clearAppBadge()).catch(() => { /* not allowed here */ });
}
