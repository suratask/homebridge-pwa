// A pretend Homebridge server, so the app can be tried without one.

import { joinClimate } from './climate';
import { joinEchos } from './echo';
import { foldDevices } from './devices';
import { joinPurifiers } from './purifier';
import { joinTvs } from './tv';
import type { Device } from './inventory';
import type { Pairing } from './pairing';
import { DoorState, type Accessory, type Backend, type Bridge, type Plugin, type ServerStatus } from './api';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t = () => new Date().toLocaleTimeString([], { hour12: false });
const C = { reset: '\x1b[0m', yellow: '\x1b[33m', red: '\x1b[31m', cyan: '\x1b[36m', green: '\x1b[32m', magenta: '\x1b[35m' };

export class DemoApi implements Backend {
  readonly demo = true;
  readonly host = 'Demo server';
  readonly user = 'demo';
  readonly admin = true;
  private started = Date.now() - 535_000_000;
  private listeners = new Set<(s: string) => void>();
  private doorTimer?: ReturnType<typeof setTimeout>;

  private hueRestarted = 0;
  private events = ([[4, 'motion', 'Driveway', 'Motion'], [31, 'garage', 'Garage Door', 'Closed'], [38, 'garage', 'Garage Door', 'Open'], [95, 'lock', 'Front Door', 'Locked'],
    [1500, 'contact', 'Back Door', 'Opened'], [1620, 'battery', 'Back Door', 'Battery low'], [2900, 'plugin', 'TP-Link', 'Stopped']] as const)
    .map(([min, kind, name, text]) => ({ t: Date.now() - min * 60_000, kind, name, text }));

  private items: Accessory[] = [
    { id: 'garage', name: 'Garage Door', type: 'GarageDoorOpener', room: 'Garage', writable: ['TargetDoorState', 'LockTargetState'],
      values: { CurrentDoorState: DoorState.CLOSED, TargetDoorState: 1, ObstructionDetected: false, LockCurrentState: 0, LockTargetState: 0 } },
    { id: 'glight', name: 'Garage Light', type: 'Lightbulb', room: 'Garage', writable: ['On'], values: { On: false } },
    { id: 'porch', name: 'Porch Light', type: 'Lightbulb', room: 'Outside', writable: ['On', 'Brightness'], values: { On: true, Brightness: 80 } },
    { id: 'door', name: 'Front Door', type: 'LockMechanism', room: 'Outside', writable: ['LockTargetState'], values: { LockCurrentState: 1, LockTargetState: 1 } },
    { id: 'drive-c', name: 'Driveway', type: 'CameraRTPStreamManagement', room: 'Outside', device: 'CAM/1', writable: [], values: {} },
    { id: 'drive', name: 'Driveway', type: 'MotionSensor', room: 'Outside', device: 'CAM/1', writable: [], values: { MotionDetected: false } },
    { id: 'lamp', name: 'Floor Lamp', type: 'Lightbulb', room: 'Living Room', writable: ['On', 'Brightness'], values: { On: true, Brightness: 45 } },
    { id: 'tv', name: 'TV', type: 'Television', room: 'Living Room', device: 'tv', writable: ['Active', 'RemoteKey'], values: { Active: 0 } },
    { id: 'tv-s', name: 'TV Speaker', type: 'TelevisionSpeaker', room: 'Living Room', device: 'tv', writable: ['VolumeSelector'], values: {} },
    { id: 'mon', name: 'Monitor', type: 'Television', room: 'Living Room', device: 'mon', writable: ['Active', 'RemoteKey'], values: { Active: 1 } },
    { id: 'mon-s', name: 'Monitor Volume', type: 'TelevisionSpeaker', room: 'Living Room', device: 'mon', writable: ['VolumeSelector', 'Mute'], values: { Mute: false } },
    { id: 'mon-v', name: 'Monitor Volume', type: 'Lightbulb', room: 'Living Room', device: 'mon', writable: ['On', 'Brightness'], values: { On: true, Brightness: 57 } },
    { id: 'echo', name: 'Kitchen Echo Show', type: 'Television', room: 'Kitchen', device: 'echo', model: 'Echo Show with Fire TV', writable: ['Active', 'RemoteKey', 'ActiveIdentifier'], values: { Active: 1, ActiveIdentifier: 0 } },
    { id: 'echo-i1', name: 'Fire TV', type: 'InputSource', room: 'Kitchen', device: 'echo', writable: [], values: { Identifier: 1 } },
    { id: 'echo-i2', name: 'Netflix', type: 'InputSource', room: 'Kitchen', device: 'echo', writable: [], values: { Identifier: 2 } },
    { id: 'echo-i3', name: 'Show the front door', type: 'InputSource', room: 'Kitchen', device: 'echo', writable: [], values: { Identifier: 3 } },
    { id: 'echo-d', name: 'Kitchen Echo Show Do Not Disturb', type: 'Switch', room: 'Kitchen', device: 'echo-d', model: 'Echo Do Not Disturb', writable: ['On'], values: { On: false } },
    { id: 'echo-s', name: 'Kitchen Echo Speaker', type: 'TelevisionSpeaker', room: 'Kitchen', device: 'echo', writable: ['VolumeSelector', 'Mute'], values: { Mute: false } },
    { id: 'siren', name: 'Patio Siren', type: 'Switch', room: 'Outside', writable: ['On'], values: { On: false } },
    { id: 'thermo', name: 'Thermostat', type: 'Thermostat', room: 'Living Room', writable: ['TargetTemperature'],
      values: { CurrentTemperature: 20.5, TargetTemperature: 21, CurrentHeatingCoolingState: 1 } },
    { id: 'fan', name: 'Ceiling Fan', type: 'Fan', room: 'Bedroom', writable: ['On', 'RotationSpeed'], values: { On: false, RotationSpeed: 40 } },
    { id: 'bedlamp', name: 'Bedside Lamp', type: 'Lightbulb', room: 'Bedroom', writable: ['On', 'Brightness'], values: { On: false, Brightness: 30 } },
    { id: 'blinds', name: 'Blinds', type: 'WindowCovering', room: 'Living Room', writable: ['TargetPosition'],
      values: { CurrentPosition: 100, TargetPosition: 100, PositionState: 2 } },
    { id: 'backdoor', name: 'Back Door', type: 'ContactSensor', room: 'Kitchen', writable: [], device: 'backdoor', values: { ContactSensorState: 0, StatusLowBattery: 0 } },
    { id: 'backdoor-b', name: 'Back Door', type: 'Battery', room: 'Kitchen', writable: [], device: 'backdoor', values: { BatteryLevel: 12, StatusLowBattery: 1 } },
    { id: 'smoke', name: 'Smoke Alarm', type: 'SmokeSensor', room: 'Kitchen', writable: [], values: { SmokeDetected: 0, StatusFault: 0 } },
    { id: 'air', name: 'Air Quality', type: 'AirQualitySensor', room: 'Living Room', writable: [], values: { AirQuality: 2 } },
    { id: 'pur', name: 'Kitchen Air Purifier', type: 'AirPurifier', room: 'Kitchen', device: 'pur', writable: ['Active', 'RotationSpeed', 'TargetAirPurifierState', 'LockPhysicalControls'],
      values: { Active: 1, CurrentAirPurifierState: 2, TargetAirPurifierState: 0, RotationSpeed: 60, LockPhysicalControls: 0 } },
    { id: 'pur-f', name: 'Kitchen Air Purifier', type: 'FilterMaintenance', room: 'Kitchen', device: 'pur', writable: [], values: { FilterChangeIndication: 0, FilterLifeLevel: 82 } },
    { id: 'pur-a', name: 'Kitchen Air Purifier Air Quality', type: 'AirQualitySensor', room: 'Kitchen', device: 'pur', writable: [], values: { AirQuality: 1, PM2_5Density: 4 } },
    { id: 'pur-l', name: 'Kitchen Air Purifier Led', type: 'Lightbulb', room: 'Kitchen', device: 'pur', writable: ['On', 'Brightness'], values: { On: true, Brightness: 100 } },
    { id: 'pur-n', name: 'Kitchen Air Purifier Night Mode', type: 'Switch', room: 'Kitchen', device: 'pur', writable: ['On'], values: { On: false } },
    { id: 'alarm', name: 'Alarm', type: 'SecuritySystem', room: 'Outside', writable: ['SecuritySystemTargetState'], values: { SecuritySystemCurrentState: 0, SecuritySystemTargetState: 0 } },
    { id: 'attic-t', name: 'Bedroom Meter', type: 'TemperatureSensor', room: 'Bedroom', device: 'meter', writable: [], values: { CurrentTemperature: 22.5 } },
    { id: 'attic-h', name: 'Bedroom Meter', type: 'HumiditySensor', room: 'Bedroom', device: 'meter', writable: [], values: { CurrentRelativeHumidity: 45 } },
    { id: 'humid', name: 'Humidity', type: 'HumiditySensor', room: 'Bedroom', writable: [], values: { CurrentRelativeHumidity: 44 } },
    { id: 'pendant', name: 'Pendant Lights', type: 'Lightbulb', room: 'Kitchen', writable: ['On', 'Brightness'], values: { On: true, Brightness: 100 } },
    { id: 'kettle', name: 'Kettle', type: 'Outlet', room: 'Kitchen', writable: ['On'], values: { On: false } }
  ];

  private pluginList: Plugin[] = [
    { name: 'homebridge', displayName: 'Homebridge', description: '', installedVersion: '1.8.4', latestVersion: '1.8.4', updateAvailable: false, verified: true, core: true },
    { name: 'homebridge-ratgdo', displayName: 'Homebridge ratgdo', description: 'Local control of Security+ garage openers', installedVersion: '2.1.0', latestVersion: '2.2.0', updateAvailable: true, verified: true },
    { name: 'homebridge-hue', displayName: 'Homebridge Hue', description: 'Philips Hue bridges', installedVersion: '0.13.4', latestVersion: '0.13.5', updateAvailable: true, verified: true },
    { name: 'homebridge-tplink-smarthome', displayName: 'TP-Link Smart Home', description: 'Plugs and switches', installedVersion: '8.0.1', latestVersion: '8.0.1', updateAvailable: false, verified: true },
    { name: 'homebridge-camera-ffmpeg', displayName: 'Camera FFmpeg', description: 'IP cameras', installedVersion: '3.1.4', latestVersion: '3.1.4', updateAvailable: false, verified: true }
  ];

  async status(): Promise<ServerStatus> {
    await wait(150);
    return {
      state: 'up',
      cpu: 8 + Math.round(Math.random() * 8),
      ram: 37 + Math.round(Math.random() * 3),
      uptimeSec: (Date.now() - this.started) / 1000,
      homebridgeVersion: '1.8.4',
      nodeVersion: '22.11.0'
    };
  }

  async accessories() {
    await wait(150);
    return joinEchos(joinClimate(joinPurifiers(joinTvs(foldDevices(this.items.map((a) => ({ ...a, values: { ...a.values } })))))));
  }

  async setValue(id: string, characteristic: string, value: unknown) {
    await wait(200);
    const a = this.items.find((x) => x.id === id);
    if (!a) throw new Error('Accessory not found');
    a.values[characteristic] = value;
    if (a.type === 'LockMechanism' || characteristic === 'LockTargetState') a.values.LockCurrentState = value;
    if (characteristic === 'SecuritySystemTargetState') a.values.SecuritySystemCurrentState = value;
    if (characteristic === 'TargetPosition') a.values.CurrentPosition = value;
    if (characteristic === 'Brightness' || characteristic === 'RotationSpeed') a.values.On = true;
    if (characteristic === 'TargetDoorState') this.moveDoor(a, value as number);
    this.log('ratgdo', 'info', `${a.name}: ${characteristic} → ${String(value)}`);
  }

  private moveDoor(a: Accessory, target: number) {
    clearTimeout(this.doorTimer);
    const opening = target === DoorState.OPEN;
    a.values.CurrentDoorState = opening ? DoorState.OPENING : DoorState.CLOSING;
    this.log('ratgdo', 'info', `${a.name}: ${opening ? 'opening' : 'closing'}`);
    this.doorTimer = setTimeout(() => {
      a.values.CurrentDoorState = opening ? DoorState.OPEN : DoorState.CLOSED;
      this.log('ratgdo', 'info', `${a.name}: ${opening ? 'open' : 'closed'}`);
    }, 8000);
  }

  async plugins() {
    await wait(200);
    return this.pluginList.map((p) => ({ ...p }));
  }

  async searchPlugins(query: string) {
    await wait(300);
    const all: Plugin[] = [
      { name: 'homebridge-ring', displayName: 'Ring', description: 'Doorbells, cameras and alarm', updateAvailable: false, verified: true },
      { name: 'homebridge-tuya', displayName: 'Tuya', description: 'Smart plugs, bulbs and switches', updateAvailable: false, verified: true },
      { name: 'homebridge-ecobee', displayName: 'ecobee', description: 'Thermostats and room sensors', updateAvailable: false, verified: false },
      { name: 'homebridge-roomba', displayName: 'Roomba', description: 'Robot vacuums', updateAvailable: false, verified: true }
    ];
    const q = query.toLowerCase();
    return all.filter((p) => !q || p.name.includes(q) || p.description.toLowerCase().includes(q));
  }

  async updatePlugin(name: string, onOutput: (s: string) => void) {
    const p = this.pluginList.find((x) => x.name === name);
    for (const line of [`npm install ${name}@latest`, 'added 1 package in 3s', 'Done.']) {
      await wait(500);
      onOutput(line + '\r\n');
    }
    if (p) { p.installedVersion = p.latestVersion; p.updateAvailable = false; }
  }

  async pairings(): Promise<Pairing[]> {
    await wait(200);
    // Made-up codes: they look right but belong to nothing.
    return [
      { id: 'hue', name: 'Hue Bridge', code: '031-45-154', setupUri: 'X-HM://0023DEM01DEMO', paired: false, bridge: true, accessories: 6 },
      { id: 'tv', name: 'Living Room TV 4F2A', code: '031-45-154', setupUri: 'X-HM://00UVDEM02DEMO', paired: false, bridge: false, accessories: 1 },
      { id: 'main', name: 'Homebridge', code: '031-45-154', setupUri: 'X-HM://0023DEM03DEMO', paired: true, bridge: true, accessories: 12 },
      { id: 'empty', name: 'TP-Link', code: '031-45-154', setupUri: 'X-HM://0023DEM04DEMO', paired: false, bridge: true, accessories: 0 }
    ];
  }

  async restart() {
    await wait(400);
    this.started = Date.now();
    this.log('Homebridge', 'info', 'Restarting Homebridge…');
  }

  async bridges(): Promise<Bridge[]> {
    await wait(150);
    return [
      { id: 'A1', name: 'Hue Bridge', plugin: 'homebridge-hue', state: Date.now() - this.hueRestarted < 6000 ? 'pending' : 'up' },
      { id: 'A2', name: 'TP-Link', plugin: 'homebridge-tplink-smarthome', state: 'down' }
    ];
  }

  async restartBridge() {
    await wait(300);
    this.hueRestarted = Date.now();
  }

  async saveBackup() { await wait(900); return Date.now(); }

  async devices(): Promise<Device[]> {
    await wait(150);
    return this.items.map((a) => ({ bridge: 'demo', name: a.name }));
  }

  /** A drawn driveway, so the demo shows nobody's real home. */
  async picture() {
    await wait(400);
    const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="#8fb8d8"/><path d="M0 330l260-120 300 110 320-160 400 150v60H0z" fill="#5f7f6a"/><path d="M0 360h1280v360H0z" fill="#6f8f5f"/><path d="M520 360h240l300 360H220z" fill="#8a8a8e"/><path d="M860 250h300v170H860z" fill="#d9cdb8"/><path d="M840 250l170-100 170 100z" fill="#7a4f3a"/><path d="M930 310h160v110H930z" fill="#f2f2f2"/><text x="32" y="690" font-family="sans-serif" font-size="30" fill="#fff">Demo picture · ${time}</text></svg>`], { type: 'image/svg+xml' });
  }

  private hue = { poll: 10, sensors: true, scenes: [{ name: 'Movie night', phrase: 'dim the living room' }], level: 'normal' };

  async backup() {
    await wait(800);
    return new File(['Sample file from the demo, not a real backup.'], 'demo-backup.txt', { type: 'text/plain' });
  }

  watchAccessories() { return () => {}; }

  async app<T>(method: string, path: string, body?: unknown): Promise<T> {
    await wait(150);
    if (path.startsWith('/app/settings')) {
      if (method === 'PUT') { Object.assign(this.hue, (body as { changes: object }).changes); return {} as T; }
      if (!path.includes('homebridge-hue')) return { state: 'elsewhere', fields: [], elsewhere: [] } as T;
      const base = { description: '' };
      return { state: 'ok', elsewhere: ['Bridge password'], fields: [
        { ...base, key: 'sensors', title: 'Show sensors', type: 'switch', value: this.hue.sensors },
        { ...base, key: 'poll', title: 'Check every (seconds)', type: 'number', whole: true, min: 5, max: 60, value: this.hue.poll },
        { ...base, key: 'level', title: 'Messages in the log', type: 'choice', options: [{ value: 'normal', label: 'Normal' }, { value: 'all', label: 'Everything' }], value: this.hue.level },
        { key: 'scenes', title: 'Scenes', description: 'Each one becomes a switch.', type: 'rows', value: this.hue.scenes, columns: [{ key: 'name', title: 'Name', max: 60 }, { key: 'phrase', title: 'What it does', max: 200 }] }
      ] } as T;
    }
    if (path === '/app/activity') {
      if (method === 'DELETE') this.events = [];
      return { events: this.events, problem: null } as T;
    }
    if (path.startsWith('/app/trends')) {
      const range = path.split('=')[1] as 'day' | 'week' | 'month';
      const [days, bucket] = { day: [1, 600_000], week: [7, 3_600_000], month: [30, 14_400_000] }[range];
      const to = Date.now();
      const from = to - days * 86_400_000;
      const make = (key: string, name: string, kind: string, f: (hour: number, t: number) => number) => {
        const points: [number, number][] = [];
        for (let t = from; t <= to; t += bucket) {
          if (key === 'b' && t > to - 9 * 3_600_000 && t < to - 7 * 3_600_000) continue; // a sensor that was off for a while
          points.push([t, f(new Date(t).getHours() + new Date(t).getMinutes() / 60, t)]);
        }
        const v = points.map((p) => p[1]);
        return { key, name, kind, device: '', type: '', latest: v.at(-1), low: Math.min(...v), high: Math.max(...v), points };
      };
      return { from, to, bucket, problem: null, series: [
        make('a', 'Living Room', 'temperature', (h, t) => 20.5 + 1.4 * Math.sin((h - 9) / 24 * 2 * Math.PI) + 0.15 * Math.sin(t / 2_500_000)),
        make('b', 'Bedroom', 'temperature', (h, t) => 18.2 + 0.9 * Math.sin((h - 11) / 24 * 2 * Math.PI) + 0.1 * Math.sin(t / 1_900_000)),
        make('c', 'Air Purifier', 'dust', (h, t) => Math.max(1, 6 + (h > 17 && h < 20 ? 22 : 0) + 3 * Math.sin(t / 2_100_000)))
      ] } as T;
    }
    throw new Error("The demo can't do this.");
  }

  tailLog(onData: (s: string) => void) {
    this.listeners.add(onData);
    const history: [string, string, string][] = [
      ['Homebridge', 'info', 'Loaded 4 plugins, 10 accessories'],
      ['Homebridge', 'info', 'Homebridge v1.8.4 is running on port 51826'],
      ['hue', 'warn', 'Bridge firmware update available'],
      ['tplink', 'error', 'Kettle (192.168.1.48) did not respond, retrying in 30s'],
      ['hue', 'info', 'Porch Light set to 80%'],
      ['camera', 'warn', 'Driveway: stream took 4.2s to start, check bitrate']
    ];
    for (const h of history) onData(this.format(...h));
    const timer = setInterval(() => {
      const drive = this.items.find((x) => x.id === 'drive')!;
      drive.values.MotionDetected = !drive.values.MotionDetected;
      if (drive.values.MotionDetected) this.log('ratgdo', 'info', 'Motion detected near opener');
    }, 15000);
    return () => { this.listeners.delete(onData); clearInterval(timer); };
  }

  private format(plugin: string, level: string, msg: string) {
    const color = level === 'error' ? C.red : level === 'warn' ? C.yellow : '';
    return `${C.reset}[${t()}] ${C.cyan}[${plugin}]${C.reset} ${color}${msg}${C.reset}\r\n`;
  }

  private log(plugin: string, level: string, msg: string) {
    const line = this.format(plugin, level, msg);
    this.listeners.forEach((l) => l(line));
  }
}
