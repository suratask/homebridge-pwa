// Which bridges and stand-alone accessories can be added to Apple Home, and which already are.

export interface Pairing {
  id: string;
  name: string;
  code: string; // 8-digit setup code, e.g. 123-45-678
  setupUri: string; // what the QR code holds: X-HM://…
  paired: boolean;
  bridge: boolean; // false for TVs, cameras and other accessories that are added on their own
  accessories?: number; // how many it has running; undefined if that isn't known
}

export interface RawPairing {
  _id: string;
  _username: string;
  _main?: boolean;
  _category?: string;
  _isPaired?: boolean;
  _setupCode?: string;
  _couldBeStale?: boolean;
  name?: string;
  displayName?: string;
  pincode?: string;
}

/**
 * Homebridge remembers every accessory it ever published, including those of removed plugins.
 * `running` holds the number of accessories per bridge address; without it nothing can be ruled out.
 */
export function toPairings(raw: RawPairing[], running?: Map<string, number>): Pairing[] {
  return raw
    .filter((p) => p.pincode && p._setupCode && !p._couldBeStale)
    .map((p) => ({
      id: p._id,
      // Homebridge adds the last four characters of the address to the name; Apple Home shows it like that too.
      name: p.name || p.displayName || 'Homebridge',
      code: p.pincode!,
      setupUri: p._setupCode!,
      paired: !!p._isPaired,
      bridge: !!p._main || p._category === 'bridge',
      accessories: running && (running.get(p._username.toUpperCase()) ?? 0)
    }))
    .filter((p) => p.bridge || p.accessories !== 0)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A bridge with nothing in it adds nothing to Apple Home, so it is kept apart from the useful ones. */
export const isEmpty = (p: Pairing) => p.bridge && p.accessories === 0;
