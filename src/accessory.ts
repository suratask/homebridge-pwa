// How each kind of accessory is shown and switched.

import { DoorState, type Accessory } from './api';
import type { IconName } from './components/Icon';
import { humidityOf } from './climate';
import { airWords, alarmWords, doorWords } from './details';
import { describePurifier } from './purifier';
import { describeTv } from './tv';
import { degrees } from './units';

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
    case 'AirPurifier': return 'air';
    case 'HumiditySensor': case 'LeakSensor': return 'drop';
    case 'SmokeSensor': case 'CarbonMonoxideSensor': case 'CarbonDioxideSensor': return isAlert(a) ? 'warn' : 'sensor';
    case 'SecuritySystem': return isAlert(a) ? 'warn' : 'shield';
    case 'Battery': case 'BatteryService': return 'battery';
    case 'CameraOperatingMode': return 'camera';
    default: return 'sensor';
  }
}

/** Sensors that warn of danger: the characteristic to read, and what to say when it is 1. */
const detectors: Record<string, [characteristic: string, alert: string]> = {
  SmokeSensor: ['SmokeDetected', 'Smoke detected'],
  CarbonMonoxideSensor: ['CarbonMonoxideDetected', 'CO detected'],
  CarbonDioxideSensor: ['CarbonDioxideDetected', 'High CO₂'],
  LeakSensor: ['LeakDetected', 'Leak detected']
};
const NO_READING = 'No reading';

/** Danger that needs attention now: shown in red. */
export function isAlert(a: Accessory): boolean {
  const d = detectors[a.type];
  if (d) return Number(a.values[d[0]] ?? 0) === 1;
  return a.type === 'SecuritySystem' && a.values.SecuritySystemCurrentState === 4;
}

/** Says "Clear" only when the sensor really reports it, never because a value is missing. */
function describeDetector(a: Accessory, [characteristic, alert]: [string, string]): string {
  const v = a.values;
  if (isAlert(a)) return alert;
  if (v.StatusFault === 1) return 'Fault';
  if (v.StatusActive === false || v.StatusActive === 0) return 'Not active';
  return v[characteristic] === 0 || v[characteristic] === false ? 'Clear' : NO_READING;
}

/** If a separate door sensor says "open", the door is never shown as closed. */
export function doorState(a: Accessory): number {
  const v = a.values.CurrentDoorState;
  const state = typeof v === 'number' ? v : DoorState.CLOSED;
  return state === DoorState.CLOSED && a.doorSensor?.open ? DoorState.OPEN : state;
}

/** What to say when the opener and the door sensor have disagreed for a while, or null. */
export const doorWarning = (a: Accessory) => (!a.doorSensor?.disagrees ? null
  : a.doorSensor.open ? 'The sensor says open, but the opener says closed. Check the door.' : 'The sensor says closed, but the opener says it isn\'t. Check the door.');

/** Garage doors, including ones that only have a door sensor. */
export const isOpenGarage = (a: Accessory) => (a.type === 'GarageDoorOpener' ? doorState(a) !== DoorState.CLOSED
  : a.type === 'ContactSensor' && /garage/i.test(a.name) && a.values.ContactSensorState === 1);

export const hasRemote = (a: Accessory) => a.type === 'Television' && a.writable.includes('RemoteKey');
/** Amazon doesn't say whether these are on, so the app doesn't pretend to know. */
export const isEchoShow = (a: Accessory) => a.type === 'Television' && a.model === 'Echo Show with Fire TV';

/** The question to ask before a change that could be dangerous or loud by mistake, or null. */
export function confirmation(a: Accessory & { originalName?: string }, characteristic: string, value: unknown): { title: string; action: string } | null {
  if (characteristic === 'TargetDoorState' && value === DoorState.OPEN) return { title: `Open ${a.name}?`, action: 'Open' };
  if (characteristic === 'LockTargetState' && value === 0 && a.type === 'GarageDoorOpener') return { title: `Let remotes open ${a.name}?`, action: 'Unlock remotes' };
  if (characteristic === 'LockTargetState' && value === 0) return { title: `Unlock ${a.name}?`, action: 'Unlock' };
  if (characteristic === 'SecuritySystemTargetState') {
    return value === 3 ? { title: 'Turn off the alarm?', action: 'Turn off' } : { title: `Set the alarm to ${alarmWords[Number(value)].replace('Armed · ', '')}?`, action: 'Set alarm' };
  }
  if ((characteristic === 'On' || characteristic === 'Active') && value && /siren|panic/i.test(`${a.name} ${a.originalName ?? ''}`)) {
    return { title: `Sound ${a.name}?`, action: 'Sound it' };
  }
  return null;
}

export function describe(a: Accessory): string {
  if (isEchoShow(a)) return a.values.Active ? 'Remote' : a.values.SleepDiscoveryMode === 1 ? 'Screen off' : 'Not responding'; // the plugin gives SleepDiscoveryMode only while it can reach the Echo
  const v = a.values;
  if (detectors[a.type]) return describeDetector(a, detectors[a.type]);
  switch (a.type) {
    case 'AirQualitySensor': return airWords[Number(v.AirQuality ?? -1)] ?? NO_READING;
    case 'AirPurifier': return describePurifier(a);
    case 'Television': return describeTv(a);
    case 'SecuritySystem': return alarmWords[Number(v.SecuritySystemCurrentState ?? -1)] ?? NO_READING;
    case 'GarageDoorOpener': return doorWords[doorState(a)] ?? 'Unknown';
    case 'LockMechanism': return v.LockCurrentState === 1 ? 'Locked' : v.LockCurrentState === 0 ? 'Unlocked' : 'Jammed';
    case 'MotionSensor': return v.MotionDetected ? 'Motion' : 'Clear';
    case 'OccupancySensor': return v.OccupancyDetected ? 'Occupied' : 'Clear';
    case 'ContactSensor': return v.ContactSensorState ? 'Open' : 'Closed';
    case 'TemperatureSensor': {
      const h = humidityOf(a);
      return `${formatTemp(v.CurrentTemperature)}${h === null ? '' : ` · ${Math.round(h)}%`}`;
    }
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
  if (isEchoShow(a)) return false;
  switch (a.type) {
    case 'GarageDoorOpener': return doorState(a) !== DoorState.CLOSED;
    case 'LockMechanism': return v.LockCurrentState === 1;
    case 'MotionSensor': return !!v.MotionDetected;
    case 'SecuritySystem': return [0, 1, 2].includes(Number(v.SecuritySystemCurrentState ?? -1));
    case 'ContactSensor': return v.ContactSensorState === 1;
    case 'WindowCovering': case 'Window': case 'Door': return Number(v.CurrentPosition ?? 0) > 0;
    case 'Thermostat': return Number(v.CurrentHeatingCoolingState ?? 0) > 0;
    default: return v.On === true || v.On === 1 || v.Active === 1;
  }
}

/** The change a tap makes, or null if the accessory cannot be switched from a tile. */
export function tapAction(a: Accessory): { characteristic: string; value: unknown } | null {
  const w = a.writable;
  if (hasRemote(a)) return null; // opens the remote instead: turning some TVs "on" interrupts what is playing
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
  return degrees(n);
}

export function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
