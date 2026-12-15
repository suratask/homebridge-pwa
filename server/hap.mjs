// Reads sensors straight from Homebridge on this machine. Needs Homebridge's insecure mode, like the
// Homebridge UI's own accessory page, and no account. It only ever reads.
import fs from 'node:fs';
import net from 'node:net';

/** The main bridge and every plugin that runs on its own bridge. Accessories published on their own use random ports and are left out. */
export function bridgesIn(config) {
  const list = [];
  if (config.bridge?.port) list.push({ id: 'main', name: 'Homebridge', port: config.bridge.port, username: String(config.bridge.username ?? '').toUpperCase(), main: true });
  for (const p of [...(config.platforms ?? []), ...(config.accessories ?? [])]) {
    const b = p?._bridge;
    if (b?.port && b.username && p.disabled !== true) list.push({ id: b.username.toUpperCase(), name: b.name || p.name || p.platform || p.accessory, port: b.port, username: b.username.toUpperCase() });
  }
  return list;
}

export const loadBridges = (file) => bridgesIn(JSON.parse(fs.readFileSync(file, 'utf8')));

const short = (t) => String(t).toUpperCase().replace(/-0000-1000-8000-0026BB765291$/, '').replace(/^0+/, '');

// service type → [characteristic type, kind]
const WATCHED = {
  80: ['6A', 'contact'], 85: ['22', 'motion'], 86: ['71', 'occupancy'], 41: ['E', 'garage'], 45: ['1D', 'lock'],
  '7E': ['66', 'alarm'], 87: ['76', 'smoke'], '7F': ['69', 'co'], 83: ['70', 'leak']
};

// Readings kept for the trend charts: service type → [characteristic type, kind, service name]
const MEASURED = {
  '8A': ['11', 'temperature', 'TemperatureSensor'], '4A': ['11', 'temperature', 'Thermostat'], BC: ['11', 'temperature', 'HeaterCooler'],
  82: ['10', 'humidity', 'HumiditySensor'], '8D': ['C6', 'dust', 'AirQualitySensor'], 97: ['93', 'co2', 'CarbonDioxideSensor']
};

/** Finds the values worth watching in a bridge's accessory list. */
export function sensorsIn(bridge, accessories) {
  const out = [];
  for (const a of accessories ?? []) {
    const value = (s, type) => s?.characteristics.find((c) => short(c.type) === type)?.value;
    const device = String(value(a.services.find((s) => short(s.type) === '3E'), '23') ?? 'Accessory').trim();
    let battery = false;
    for (const s of a.services) {
      const add = (type, kind, name, extra) => {
        const c = s.characteristics.find((x) => short(x.type) === type);
        if (c) out.push({ key: `${bridge.id}/${a.aid}/${kind}/${c.iid}`, query: `${a.aid}.${c.iid}`, kind, name, value: c.value, ...extra });
        return !!c;
      };
      const w = WATCHED[short(s.type)];
      if (w) {
        const name = String(value(s, '23') || device).trim();
        add(w[0], w[1] === 'contact' && /garage/i.test(`${name} ${device}`) ? 'garageSensor' : w[1], name);
      }
      const m = MEASURED[short(s.type)];
      if (m) add(m[0], m[1], String(value(s, '23') || device).trim(), { type: m[2], device: `${bridge.username}/${a.aid}`, trend: true });
      if (!battery) battery = add('79', 'battery', device); // once per device
    }
  }
  return out;
}

async function getJson(port, path) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok && res.status !== 207) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export const readSensors = async (bridge) => sensorsIn(bridge, (await getJson(bridge.port, '/accessories')).accessories);

/** Current values by query ("aid.iid"). Sensors that can't be read are left out. */
export async function readValues(bridge, sensors) {
  const out = new Map();
  for (let i = 0; i < sensors.length; i += 40) {
    const ids = sensors.slice(i, i + 40).map((s) => s.query).join(',');
    for (const c of (await getJson(bridge.port, `/characteristics?id=${ids}`)).characteristics ?? []) {
      if (!c.status && c.value !== undefined && c.value !== null) out.set(`${c.aid}.${c.iid}`, c.value);
    }
  }
  return out;
}

// What "open", "unlocked" and "on" mean, by characteristic type.
const ATTENTION = {
  E: (v) => (v !== 1 ? 'open' : null), '6A': (v) => (v === 1 ? 'open' : null), '6D': (v) => (v > 0 ? 'open' : null),
  '1D': (v) => (v !== 1 ? 'unlocked' : null), 25: (v) => (v ? 'on' : null), B0: (v) => (v ? 'on' : null)
};

/** "bridge/accessory/service" → "open", "unlocked", "on", or null if it needs no attention. */
export function statesIn(bridge, accessories) {
  const out = new Map();
  for (const a of accessories ?? []) {
    for (const s of a.services) {
      const c = s.characteristics.find((x) => Object.hasOwn(ATTENTION, short(x.type)) && x.value !== undefined && x.value !== null);
      if (c) out.set(`${bridge.username}/${a.aid}/${s.iid}`, ATTENTION[short(c.type)](Number(c.value)));
    }
  }
  return out;
}

/** The same for every bridge in Homebridge's settings. Bridges that don't answer are left out. */
export async function readStates(file) {
  const maps = await Promise.all(loadBridges(file).map(async (b) => {
    try { return statesIn(b, (await getJson(b.port, '/accessories')).accessories); } catch { return new Map(); }
  }));
  return new Map(maps.flatMap((m) => [...m]));
}

export const isListening = (port) => new Promise((resolve) => {
  const s = net.connect({ port, host: '127.0.0.1' });
  const done = (ok) => { s.destroy(); resolve(ok); };
  s.setTimeout(4000, () => done(false)).once('connect', () => done(true)).once('error', () => done(false));
});
