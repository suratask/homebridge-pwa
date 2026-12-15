// Homebridge lists every service of a device separately: a door sensor is one entry and its battery
// another. This folds the supporting entries into the device's real tiles.

import type { Accessory, Battery } from './api';

const BATTERY = new Set(['Battery', 'BatteryService']);

/** Plumbing that HomeKit uses for itself. Switching these by hand can stop recording or streaming. */
const INTERNAL = new Set([
  'CameraOperatingMode', 'CameraRTPStreamManagement', 'CameraRecordingManagement', 'CameraEventRecordingManagement',
  'DataStreamTransportManagement', 'DataStreamManagement', 'SiriEndpoint', 'Siri', 'AudioStreamManagement', 'TargetControl',
  'TargetControlManagement', 'TransferTransportManagement', 'WiFiTransport', 'ThreadTransport', 'Diagnostics', 'Pairing',
  'AccessoryRuntimeInformation', 'AccessoryMetrics', 'FirmwareUpdate', 'PowerManagement', 'WiFiSatellite', 'Tunnel', 'ServiceLabel'
]);

/** Parts of a camera, doorbell, keypad or TV. They only get a tile if the device has nothing else. */
const PARTS = new Set(['Speaker', 'Microphone', 'TelevisionSpeaker', 'InputSource']);

const isSupporting = (a: Accessory) => BATTERY.has(a.type) || INTERNAL.has(a.type) || PARTS.has(a.type);

function batteryOf(a: Accessory): Battery {
  const v = a.values;
  return {
    level: typeof v.BatteryLevel === 'number' ? v.BatteryLevel : undefined,
    low: Number(v.StatusLowBattery ?? 0) === 1,
    charging: v.ChargingState === 1
  };
}

/** The tile to keep for a device made only of supporting entries, so no device ever disappears. */
function standIn(parts: Accessory[]): Accessory {
  const a = parts.find((p) => p.type === 'CameraOperatingMode')
    ?? parts.find((p) => PARTS.has(p.type))
    ?? parts.find((p) => BATTERY.has(p.type))
    ?? parts[0];
  return INTERNAL.has(a.type) ? { ...a, writable: [] } : a;
}

function tv(a: Accessory, parts: Accessory[], speaker?: Accessory): Accessory {
  const inputs = a.writable.includes('ActiveIdentifier')
    ? parts.filter((p) => p.type === 'InputSource' && typeof p.values.Identifier === 'number')
      .map((p) => ({ id: p.values.Identifier as number, name: String(p.values.ConfiguredName || p.name) }))
    : [];
  return {
    ...a,
    ...(inputs.length && { inputs }),
    ...(speaker && { volumeId: speaker.id }),
    ...(speaker?.writable.includes('Mute') && { muted: Boolean(speaker.values.Mute) })
  };
}

/** Keeps the order of the list. Entries without a `device` are never grouped with others. */
export function foldDevices(list: Accessory[]): Accessory[] {
  const devices = new Map<string, Accessory[]>();
  list.forEach((a, i) => {
    const key = a.device ?? `#${i}`;
    devices.set(key, [...(devices.get(key) ?? []), a]);
  });

  const shown = new Map<string, Accessory>();
  for (const parts of devices.values()) {
    const main = parts.filter((a) => !isSupporting(a));
    const camera = parts.some((a) => a.type === 'CameraRTPStreamManagement') ? parts[0].device?.split('/')[0] : undefined;
    const source = parts.find((a) => BATTERY.has(a.type));
    // Homebridge calls a TV's speaker "Speaker" in its list.
    const speaker = parts.find((a) => PARTS.has(a.type) && a.writable.includes('VolumeSelector'));
    for (const part of main.length ? main : [standIn(parts)]) {
      const a = part.type === 'Television' ? tv(part, parts, speaker) : camera ? { ...part, camera } : part;
      // Some sensors report a low battery themselves instead of having a battery entry.
      const battery = source ? batteryOf(source) : 'StatusLowBattery' in a.values ? batteryOf(a) : undefined;
      shown.set(a.id, battery ? { ...a, battery } : a);
    }
  }
  return list.flatMap((a) => shown.get(a.id) ?? []);
}
