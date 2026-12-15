// Puts what Homebridge reports about an accessory into plain words, for the Details list.

import type { Accessory } from './api';
import { fahrenheit } from './units';

export const airWords = ['Unknown', 'Excellent', 'Good', 'Fair', 'Inferior', 'Poor'];
export const alarmWords = ['Armed · Home', 'Armed · Away', 'Armed · Night', 'Off', 'Alarm triggered'];
export const doorWords = ['Open', 'Closed', 'Opening', 'Closing', 'Stopped'];

export const showTemp = (c: number) => (fahrenheit() ? `${Math.round(c * 9 / 5 + 32)}°F` : `${c.toFixed(1)}°C`);
const words = (s: string) => {
  const t = s.replace(/_/g, '.').replace(/([a-z])([A-Z])/g, '$1 $2');
  return t[0] + t.slice(1).replace(/\b[A-Z](?=[a-z])/g, (c) => c.toLowerCase());
};

type Show = (n: number) => string;
const pick = (...list: string[]): Show => (n) => list[n] ?? 'Unknown';
const percent: Show = (n) => `${Math.round(n)}%`;
const unit = (u: string): Show => (n) => `${Math.round(n * 10) / 10} ${u}`;
const yesNo = pick('No', 'Yes');
const onOff = pick('Off', 'On');

const known: Record<string, [label: string, show: Show]> = {
  Active: ['Power', onOff], On: ['Power', onOff], InUse: ['In use', yesNo], OutletInUse: ['In use', yesNo],
  Brightness: ['Brightness', percent], Hue: ['Color', (n) => `${Math.round(n)}°`], Saturation: ['Color strength', percent],
  ColorTemperature: ['White tone', (n) => (n > 0 ? `${Math.round(1e6 / n / 100) * 100} K` : 'Unknown')],
  RotationSpeed: ['Speed', percent], RotationDirection: ['Direction', pick('Clockwise', 'Counterclockwise')], SwingMode: ['Swing', onOff],
  CurrentFanState: ['Now', pick('Off', 'Idle', 'Running')], TargetFanState: ['Mode', pick('Manual', 'Auto')],
  CurrentAirPurifierState: ['Now', pick('Off', 'Idle', 'Purifying')], TargetAirPurifierState: ['Mode', pick('Manual', 'Auto')],
  CurrentHeaterCoolerState: ['Now', pick('Off', 'Idle', 'Heating', 'Cooling')], TargetHeaterCoolerState: ['Mode', pick('Auto', 'Heat', 'Cool')],
  CurrentHeatingCoolingState: ['Now', pick('Off', 'Heating', 'Cooling')], TargetHeatingCoolingState: ['Mode', pick('Off', 'Heat', 'Cool', 'Auto')],
  CurrentTemperature: ['Temperature', showTemp], TargetTemperature: ['Set to', showTemp],
  HeatingThresholdTemperature: ['Heat to', showTemp], CoolingThresholdTemperature: ['Cool to', showTemp],
  CurrentRelativeHumidity: ['Humidity', percent], TargetRelativeHumidity: ['Humidity set to', percent],
  LockPhysicalControls: ['Child lock', onOff], WaterLevel: ['Water left', percent],
  FilterLifeLevel: ['Filter life left', percent], FilterChangeIndication: ['Filter', pick('OK', 'Needs changing')],
  AirQuality: ['Air quality', pick(...airWords)], PM2_5Density: ['Fine dust (PM2.5)', unit('µg/m³')], PM10Density: ['Dust (PM10)', unit('µg/m³')],
  VOCDensity: ['Chemical vapors (VOC)', unit('µg/m³')], OzoneDensity: ['Ozone', unit('µg/m³')], NitrogenDioxideDensity: ['Nitrogen dioxide', unit('µg/m³')],
  CarbonMonoxideLevel: ['Carbon monoxide level', unit('ppm')], CarbonMonoxidePeakLevel: ['Highest carbon monoxide', unit('ppm')],
  CarbonDioxideLevel: ['Carbon dioxide level', unit('ppm')], CarbonDioxidePeakLevel: ['Highest carbon dioxide', unit('ppm')],
  SmokeDetected: ['Smoke', pick('None', 'Detected')], CarbonMonoxideDetected: ['Carbon monoxide', pick('Normal', 'Too high')],
  CarbonDioxideDetected: ['Carbon dioxide', pick('Normal', 'Too high')], LeakDetected: ['Water leak', pick('None', 'Detected')],
  MotionDetected: ['Motion', yesNo], OccupancyDetected: ['Someone there', yesNo], ContactSensorState: ['Now', pick('Closed', 'Open')],
  CurrentAmbientLightLevel: ['Light level', unit('lux')],
  StatusActive: ['Working', yesNo], StatusFault: ['Problem reported', yesNo], StatusTampered: ['Tampered with', yesNo], ObstructionDetected: ['Something in the way', yesNo],
  CurrentDoorState: ['Now', pick(...doorWords)], TargetDoorState: ['Set to', pick('Open', 'Closed')],
  LockCurrentState: ['Now', pick('Unlocked', 'Locked', 'Jammed', 'Unknown')], LockTargetState: ['Set to', pick('Unlocked', 'Locked')],
  CurrentPosition: ['Position', (n) => (n <= 0 ? 'Closed' : `${Math.round(n)}% open`)], TargetPosition: ['Set to', (n) => (n <= 0 ? 'Closed' : `${Math.round(n)}% open`)],
  PositionState: ['Movement', pick('Closing', 'Opening', 'Stopped')],
  SecuritySystemCurrentState: ['Now', pick(...alarmWords)], SecuritySystemTargetState: ['Set to', pick(...alarmWords)],
  BatteryLevel: ['Battery', percent], ChargingState: ['Charging', pick('No', 'Yes', 'Not rechargeable')],
  Mute: ['Muted', yesNo], Volume: ['Volume', percent], HomeKitCameraActive: ['Camera', onOff], NightVision: ['Night vision', onOff]
};

/** Settings HomeKit needs but that say nothing to a person, or are shown elsewhere. */
const HIDDEN = new Set(['StatusLowBattery', 'ConfiguredName', 'Name', 'Version', 'Identifier', 'ActiveIdentifier', 'TemperatureDisplayUnits', 'SleepDiscoveryMode',
  'CurrentVisibilityState', 'TargetVisibilityState', 'IsConfigured', 'InputSourceType', 'InputDeviceType', 'VolumeControlType', 'CurrentMediaState', 'TargetMediaState',
  'ClosedCaptions', 'DisplayOrder', 'ServiceLabelIndex', 'ServiceLabelNamespace', 'ProgrammableSwitchEvent']);

const types: Record<string, string> = {
  Fanv2: 'Fan', HeaterCooler: 'Heater or cooler', GarageDoorOpener: 'Garage door', LockMechanism: 'Lock', Television: 'TV', Lightbulb: 'Light',
  ContactSensor: 'Open/close sensor', OccupancySensor: 'Presence sensor', TemperatureSensor: 'Thermometer', SmokeSensor: 'Smoke alarm',
  CarbonMonoxideSensor: 'Carbon monoxide alarm', CarbonDioxideSensor: 'Carbon dioxide sensor', SecuritySystem: 'Alarm system', WindowCovering: 'Blinds',
  HumidifierDehumidifier: 'Humidifier', CameraOperatingMode: 'Camera', BatteryService: 'Battery'
};

const typeWord = (a: Accessory) => (a.type === 'TemperatureSensor' && a.parts?.length ? 'Thermometer with humidity' : types[a.type] ?? words(a.type));

/** Some plugins report exactly 0 for these on devices that cannot measure them at all. */
const ZERO_IS_MISSING = new Set(['PM10Density', 'VOCDensity']);

function row(key: string, v: unknown): [string, string] | null {
  if (v === 0 && ZERO_IS_MISSING.has(key)) return null;
  if (HIDDEN.has(key) || v === null || v === undefined || typeof v === 'object') return null;
  const [label, show] = known[key] ?? [words(key)];
  if (show && (typeof v === 'number' || typeof v === 'boolean')) return [label, show(Number(v))];
  if (typeof v === 'boolean') return [label, yesNo(Number(v))];
  if (typeof v === 'string' && v.length > 40) return null; // encoded settings
  return [label, String(v)];
}

/** Rows for the Details list. `skip` holds what the sheet already shows as a control. */
export function detailRows(a: Accessory, skip: (characteristic: string) => boolean): [label: string, value: string][] {
  const values = { ...a.values };
  for (const p of a.parts ?? []) for (const [k, v] of Object.entries(p.values)) if (/Density$|Humidity$|^Status(Active|Fault|Tampered)$/.test(k)) values[k] ??= v;
  if (a.type === 'AirPurifier') { delete values.FilterLifeLevel; delete values.FilterChangeIndication; } // shown above
  const rows = Object.entries(values).filter(([k]) => !skip(k)).flatMap(([k, v]) => { const r = row(k, v); return r ? [r] : []; });
  // A garage door's own "Now" is the door; its lock is for the remotes.
  if (a.type === 'GarageDoorOpener') rows.forEach((r, i) => { if (/locked$/i.test(r[1])) rows[i] = [r[0] === 'Now' ? 'Remotes' : 'Remotes set to', r[1]]; });
  if (a.doorSensor) rows.push(['Door sensor', a.doorSensor.open ? 'Open' : 'Closed']);
  return [...rows, ['Type', typeWord(a)]];
}
