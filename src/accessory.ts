// How each kind of accessory is shown and switched.

import { DoorState, type Accessory } from './api';
import type { IconName } from './components/Icon';

export function iconFor(a: Accessory): IconName {
  switch (a.type) {
    case 'GarageDoorOpener': return 'garage';
    case 'Lightbulb': return 'bulb';
    case 'LockMechanism': return a.values.LockCurrentState === 1 ? 'lock' : 'unlock';
    case 'Television': return 'tv';
    case 'Fan': case 'Fanv2': return 'fan';
    case 'Outlet': case 'Switch': return 'plug';
    case 'MotionSensor': case 'OccupancySensor': return 'motion';
    case 'Thermostat': case 'TemperatureSensor': case 'HeaterCooler': return 'temp';
    case 'WindowCovering': case 'Window': return 'blinds';
    case 'ContactSensor': case 'Door': return 'door';
    case 'HumiditySensor': return 'drop';
    case 'Battery': case 'BatteryService': return 'battery';
    case 'CameraOperatingMode': return 'camera';
    default: return 'sensor';
  }
}

const doorWords = ['Open', 'Closed', 'Opening', 'Closing', 'Stopped'];

export function doorState(a: Accessory): number {
  const v = a.values.CurrentDoorState;
  return typeof v === 'number' ? v : DoorState.CLOSED;
}

export function describe(a: Accessory): string {
  const v = a.values;
  switch (a.type) {
    case 'GarageDoorOpener': return doorWords[doorState(a)] ?? 'Unknown';
    case 'LockMechanism': return v.LockCurrentState === 1 ? 'Locked' : v.LockCurrentState === 0 ? 'Unlocked' : 'Jammed';
    case 'MotionSensor': return v.MotionDetected ? 'Motion' : 'Clear';
    case 'OccupancySensor': return v.OccupancyDetected ? 'Occupied' : 'Clear';
    case 'ContactSensor': return v.ContactSensorState ? 'Open' : 'Closed';
    case 'TemperatureSensor': return `${formatTemp(v.CurrentTemperature)}`;
    case 'HumiditySensor': return `${Math.round(Number(v.CurrentRelativeHumidity ?? 0))}%`;
    case 'WindowCovering': case 'Window': case 'Door': {
      const p = Number(v.CurrentPosition ?? 0);
      return p <= 0 ? 'Closed' : p >= 100 ? 'Open' : `${Math.round(p)}% open`;
    }
    case 'Battery': case 'BatteryService': return typeof v.BatteryLevel === 'number' ? `${Math.round(v.BatteryLevel)}%` : v.StatusLowBattery === 1 ? 'Low' : 'OK';
    case 'CameraOperatingMode': return Number(v.HomeKitCameraActive ?? 1) ? 'Camera' : 'Camera off';
    case 'Thermostat': {
      const mode = ['Off', 'Heating', 'Cooling'][Number(v.CurrentHeatingCoolingState ?? 0)] ?? 'Auto';
      return `${mode} · ${formatTemp(v.TargetTemperature)}`;
    }
    default:
      if ('On' in v || 'Active' in v) {
        const on = isOn(a);
        return on && typeof v.Brightness === 'number' ? `On · ${v.Brightness}%` : on ? 'On' : 'Off';
      }
      return a.type.replace(/([a-z])([A-Z])/g, '$1 $2');
  }
}

/** "Battery 82%", "Battery low · 12%", or null if the device has none. */
export function batteryText(a: Accessory): string | null {
  const b = a.battery;
  if (!b) return null;
  const level = b.level === undefined ? '' : `${Math.round(b.level)}%`;
  if (b.low) return `Battery low${level ? ` · ${level}` : ''}`;
  return `Battery ${level || 'OK'}${b.charging ? ' · Charging' : ''}`;
}

/** Whether the tile should look "lit". */
export function isOn(a: Accessory): boolean {
  const v = a.values;
  switch (a.type) {
    case 'GarageDoorOpener': return doorState(a) !== DoorState.CLOSED;
    case 'LockMechanism': return v.LockCurrentState === 1;
    case 'MotionSensor': return !!v.MotionDetected;
    case 'ContactSensor': return v.ContactSensorState === 1;
    case 'WindowCovering': case 'Window': case 'Door': return Number(v.CurrentPosition ?? 0) > 0;
    case 'Thermostat': return Number(v.CurrentHeatingCoolingState ?? 0) > 0;
    default: return v.On === true || v.On === 1 || v.Active === 1;
  }
}

/** The change a tap makes, or null if the accessory cannot be switched from a tile. */
export function tapAction(a: Accessory): { characteristic: string; value: unknown } | null {
  const w = a.writable;
  if (a.type === 'GarageDoorOpener' && w.includes('TargetDoorState')) {
    const s = doorState(a);
    const opening = s === DoorState.CLOSED || s === DoorState.CLOSING || s === DoorState.STOPPED;
    return { characteristic: 'TargetDoorState', value: opening ? DoorState.OPEN : DoorState.CLOSED };
  }
  if (a.type === 'LockMechanism' && w.includes('LockTargetState')) {
    return { characteristic: 'LockTargetState', value: a.values.LockTargetState === 1 ? 0 : 1 };
  }
  if (a.type === 'WindowCovering' && w.includes('TargetPosition')) {
    return { characteristic: 'TargetPosition', value: isOn(a) ? 0 : 100 };
  }
  if (w.includes('On')) return { characteristic: 'On', value: !isOn(a) };
  if (w.includes('Active')) return { characteristic: 'Active', value: isOn(a) ? 0 : 1 };
  return null;
}

function formatTemp(c: unknown): string {
  const n = Number(c);
  if (!Number.isFinite(n)) return '–';
  const fahrenheit = navigator.language === 'en-US';
  return fahrenheit ? `${Math.round(n * 9 / 5 + 32)}°` : `${n.toFixed(1)}°`;
}

export function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
