// How the person has arranged their accessories: names, rooms, order, hidden items and favorites.
// Saved on this device (localStorage) and shared by every screen through one small store.

import { useEffect, useState } from 'preact/hooks';
import { DoorState, type Accessory } from './api';
import { describe, doorState, isAlert, isOn } from './accessory';
import { degrees } from './units';

export type Category = 'lights' | 'power' | 'climate' | 'security' | 'sensors' | 'media' | 'other';

export const categories: { id: Category; label: string }[] = [
  { id: 'lights', label: 'Lights' },
  { id: 'power', label: 'Power' },
  { id: 'climate', label: 'Climate' },
  { id: 'security', label: 'Doors & Locks' },
  { id: 'sensors', label: 'Sensors' },
  { id: 'media', label: 'Media' },
  { id: 'other', label: 'Other' }
];

export function categoryOf(type: string): Category {
  switch (type) {
    case 'Lightbulb': return 'lights';
    case 'Switch': case 'Outlet': case 'StatelessProgrammableSwitch': return 'power';
    case 'Thermostat': case 'HeaterCooler': case 'Fan': case 'Fanv2': case 'AirPurifier':
    case 'TemperatureSensor': case 'HumidifierDehumidifier': return 'climate';
    case 'LockMechanism': case 'GarageDoorOpener': case 'Door': case 'Window': case 'WindowCovering':
    case 'SecuritySystem': return 'security';
    case 'MotionSensor': case 'OccupancySensor': case 'ContactSensor': case 'HumiditySensor': case 'LightSensor':
    case 'LeakSensor': case 'SmokeSensor': case 'CarbonMonoxideSensor': case 'CarbonDioxideSensor': case 'AirQualitySensor': return 'sensors';
    case 'Television': case 'Speaker': case 'SmartSpeaker': case 'TelevisionSpeaker': return 'media';
    default: return 'other';
  }
}

export interface Layout {
  names: Record<string, string>; // accessory id → custom name
  rooms: Record<string, string>; // accessory id → room it was moved to
  renamedRooms: Record<string, string>; // Homebridge room name → custom room name
  roomOrder: string[];
  order: string[]; // accessory ids, in the order the person dragged them
  hidden: string[];
  nightSkip: string[]; // left out of the night check
  favorites: string[];
  view: 'rooms' | 'types';
  collapsed: string[]; // section keys
}

const KEY = 'hb.layout';
const empty: Layout = { names: {}, rooms: {}, renamedRooms: {}, roomOrder: [], order: [], hidden: [], favorites: [], nightSkip: [], view: 'rooms', collapsed: [] };

function load(): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    // Favorites used to be kept on their own: carry them over.
    const oldFavs = JSON.parse(localStorage.getItem('hb.favorites') ?? '[]');
    return { ...empty, favorites: Array.isArray(oldFavs) ? oldFavs : [], ...(saved ?? {}) };
  } catch {
    return { ...empty };
  }
}

let state: Layout = load();
const listeners = new Set<(l: Layout) => void>();

export function updateLayout(change: (l: Layout) => Partial<Layout>) {
  state = { ...state, ...change(state) };
  localStorage.setItem(KEY, JSON.stringify(state));
  listeners.forEach((l) => l(state));
}

export const getLayout = () => state;
export function onLayoutChange(f: () => void) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

export function useLayout(): Layout {
  const [layout, setLayout] = useState(state);
  useEffect(() => {
    listeners.add(setLayout);
    setLayout(state);
    return () => { listeners.delete(setLayout); };
  }, []);
  return layout;
}

export function resetLayout() {
  // Keeps favorites, the night check and the chosen view: only arranging is undone.
  updateLayout(() => ({ ...empty, view: state.view, favorites: state.favorites, nightSkip: state.nightSkip }));
}

/** An accessory as the person has arranged it. `name` and `room` are the shown values. */
export interface Arranged extends Accessory {
  originalName: string;
  originalRoom: string;
  hidden: boolean;
  favorite: boolean;
  category: Category;
}

/** Entries that are shown inside this one's tile. Choices made for them before they were joined still count. */
export const joinedIds = (a: Accessory) => [...(a.doorSensor ? [a.doorSensor.id] : []), ...(a.parts ?? []).map((p) => p.id)];

export function arrange(list: Accessory[], l: Layout): Arranged[] {
  const rank = new Map(l.order.map((id, i) => [id, i]));
  return list
    .map((a) => ({
      ...a,
      name: l.names[a.id] || a.name,
      room: l.rooms[a.id] || joinedIds(a).map((id) => l.rooms[id]).find(Boolean) || l.renamedRooms[a.room] || a.room,
      originalName: a.name,
      originalRoom: a.room,
      hidden: l.hidden.includes(a.id),
      favorite: [a.id, ...joinedIds(a)].some((id) => l.favorites.includes(id)),
      category: categoryOf(a.type)
    }))
    .sort((a, b) => (rank.get(a.id) ?? 1e6) - (rank.get(b.id) ?? 1e6) || a.name.localeCompare(b.name));
}

/** Room names in the person's order, then any others alphabetically. */
export function roomsOf(list: Arranged[], l: Layout): string[] {
  const present = [...new Set(list.map((a) => a.room))];
  const known = l.roomOrder.filter((r) => present.includes(r));
  return [...known, ...present.filter((r) => !known.includes(r)).sort()];
}

export interface Section { key: string; title: string; items: Arranged[] }

export function sections(list: Arranged[], l: Layout): Section[] {
  if (l.view === 'types') {
    return categories
      .map((c) => ({ key: `type:${c.id}`, title: c.label, items: list.filter((a) => a.category === c.id) }))
      .filter((s) => s.items.length);
  }
  return roomsOf(list, l)
    .map((r) => ({ key: `room:${r}`, title: r, items: list.filter((a) => a.room === r) }))
    .filter((s) => s.items.length);
}

/**
 * Moves `id` to just before `beforeId` within `group` (the ids of one section, as shown),
 * or to the end when beforeId is null. Only order within a section matters.
 */
export function reorder(group: string[], id: string, beforeId: string | null) {
  const next = group.filter((x) => x !== id);
  const at = beforeId ? next.indexOf(beforeId) : -1;
  next.splice(at < 0 ? next.length : at, 0, id);
  updateLayout((l) => ({ order: [...next, ...l.order.filter((x) => !next.includes(x))] }));
}

export function renameRoom(from: string, to: string) {
  const name = to.trim();
  if (!name || name === from) return;
  updateLayout((l) => {
    const renamedRooms = { ...l.renamedRooms };
    // Any Homebridge room currently shown as `from` is now shown as `to`.
    for (const [orig, shown] of Object.entries(renamedRooms)) if (shown === from) renamedRooms[orig] = name;
    if (!Object.values(l.renamedRooms).includes(from)) renamedRooms[from] = name;
    const rooms = Object.fromEntries(Object.entries(l.rooms).map(([id, r]) => [id, r === from ? name : r]));
    return { renamedRooms, rooms, roomOrder: l.roomOrder.map((r) => (r === from ? name : r)) };
  });
}

export const toggle = (listKey: 'hidden' | 'favorites' | 'collapsed' | 'nightSkip', id: string) =>
  updateLayout((l) => ({ [listKey]: l[listKey].includes(id) ? l[listKey].filter((x) => x !== id) : [...l[listKey], id] }));

export const toggleFavorite = (a: Arranged) => updateLayout((l) => {
  const ids = [a.id, ...joinedIds(a)];
  return { favorites: a.favorite ? l.favorites.filter((x) => !ids.includes(x)) : [...l.favorites, a.id] };
});

/** The starred tiles, in the order they were starred. */
export function favoritesOf(all: Arranged[], l: Layout): Arranged[] {
  const found = l.favorites.map((id) => all.find((a) => a.id === id || joinedIds(a).includes(id)));
  return [...new Set(found)].filter((a): a is Arranged => !!a && !a.hidden);
}

// ---- Summary chips ("3 lights on", "Front Door unlocked") ----

export interface Summary { key: string; label: string; tone: 'normal' | 'warn' | 'info' | 'alert'; filter: (a: Arranged) => boolean; category?: Category }

/** Sensors in these places say nothing about how warm the home is. Goes by the shown name, the Homebridge name and the room. */
const NOT_INSIDE = /\b(outdoors?|outside|exterior|garage|patio|porch|balcony|(back|front)?yard|garden|driveway|shed)\b/i;
const isInside = (a: Arranged) => ![a.name, a.originalName, a.room].some((t) => NOT_INSIDE.test(t ?? ''));

export function summarize(list: Arranged[]): Summary[] {
  const out: Summary[] = [];
  const shown = list.filter((a) => !a.hidden);

  const alerts = shown.filter(isAlert);
  if (alerts.length) out.push({ key: 'alerts', label: alerts.length === 1 ? `${alerts[0].name}: ${describe(alerts[0])}` : `${alerts.length} alerts`,
    tone: 'alert', filter: (a) => alerts.some((d) => d.id === a.id) });

  const temps = shown.filter(isInside).map((a) => a.values.CurrentTemperature).filter((v): v is number => typeof v === 'number');
  if (temps.length) out.push({ key: 'climate', label: `Inside ${degrees(temps.reduce((s, v) => s + v, 0) / temps.length)}`, tone: 'info',
    filter: (a) => a.category === 'climate', category: 'climate' });

  const openDoors = shown.filter((a) => a.type === 'GarageDoorOpener' && doorState(a) !== DoorState.CLOSED);
  if (openDoors.length) out.push({ key: 'garage', label: openDoors.length === 1 ? `${openDoors[0].name} open` : `${openDoors.length} garage doors open`,
    tone: 'warn', filter: (a) => openDoors.some((d) => d.id === a.id) });

  const unlocked = shown.filter((a) => a.type === 'LockMechanism' && a.values.LockCurrentState !== 1);
  if (unlocked.length) out.push({ key: 'locks', label: unlocked.length === 1 ? `${unlocked[0].name} unlocked` : `${unlocked.length} unlocked`,
    tone: 'warn', filter: (a) => unlocked.some((d) => d.id === a.id) });

  const lights = shown.filter((a) => a.category === 'lights' && isOn(a));
  if (lights.length) out.push({ key: 'lights', label: `${lights.length} light${lights.length === 1 ? '' : 's'} on`, tone: 'normal',
    filter: (a) => a.category === 'lights', category: 'lights' });

  const power = shown.filter((a) => a.category === 'power' && isOn(a));
  if (power.length) out.push({ key: 'power', label: `${power.length} switch${power.length === 1 ? '' : 'es'} on`, tone: 'normal',
    filter: (a) => a.category === 'power', category: 'power' });

  const contacts = shown.filter((a) => a.type === 'ContactSensor' && a.values.ContactSensorState === 1);
  if (contacts.length) out.push({ key: 'contacts', label: contacts.length === 1 ? `${contacts[0].name} open` : `${contacts.length} open`, tone: 'warn',
    filter: (a) => contacts.some((d) => d.id === a.id) });

  const motion = shown.filter((a) => (a.type === 'MotionSensor' && a.values.MotionDetected) || (a.type === 'OccupancySensor' && a.values.OccupancyDetected));
  if (motion.length) out.push({ key: 'motion', label: `Motion: ${motion.map((m) => m.name).join(', ')}`, tone: 'info',
    filter: (a) => a.category === 'sensors', category: 'sensors' });

  // Counted per device, as one device can have several tiles.
  const low = shown.filter((a) => a.battery?.low);
  const lowDevices = new Set(low.map((a) => a.device ?? a.id)).size;
  if (low.length) out.push({ key: 'battery', label: lowDevices === 1 ? `${low[0].name} battery low` : `${lowDevices} low batteries`, tone: 'warn',
    filter: (a) => low.some((d) => d.id === a.id) });

  return out;
}
