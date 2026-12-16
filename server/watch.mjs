// Watches doors, motion and alarms for the activity list, and decides when to send a notification.
import fs from 'node:fs';
import path from 'node:path';
import { Trends } from './trends.mjs';
import { doorsIn } from './garage.mjs';
import { isListening, loadBridges, readSensors, readValues } from './hap.mjs';

const EVERY = 15_000;
const REFRESH = 10 * 60_000; // look for new devices
const DOWN_AFTER = 3 * 60_000; // longer than a normal restart
const KEEP_DAYS = 30;
const KEEP_EVENTS = 5000;

const isOpen = (kind, v) => (kind === 'garage' ? Number(v) !== 1 : Number(v) === 1);
const DISAGREE_AFTER = 3 * 60_000; // an opener that is asked once a minute may be behind its door sensor
const garageWords = ['Open', 'Closed', 'Opening', 'Closing', 'Stopped'];
const alarmWords = ['Armed · Home', 'Armed · Away', 'Armed · Night', 'Off', 'Alarm triggered'];

/** What to write in the activity list, or null for changes that aren't worth a line. */
export function wording(kind, v) {
  const on = Number(v) === 1;
  switch (kind) {
    case 'contact': case 'garageSensor': return on ? 'Opened' : 'Closed';
    case 'garage': return garageWords[Number(v)] ?? null;
    case 'motion': return on ? 'Motion' : null;
    case 'occupancy': return on ? 'Occupied' : 'Empty';
    case 'lock': return Number(v) === 1 ? 'Locked' : Number(v) === 0 ? 'Unlocked' : 'Jammed';
    case 'alarm': return alarmWords[Number(v)] ?? null;
    case 'smoke': return on ? 'Smoke detected' : 'Smoke cleared';
    case 'co': return on ? 'CO detected' : 'CO cleared';
    case 'leak': return on ? 'Leak detected' : 'Leak cleared';
    case 'battery': return on ? 'Battery low' : 'Battery OK';
    default: return null;
  }
}

export class Watcher {
  constructor({ configFile, store, notify, hap = { loadBridges, readSensors, readValues, isListening }, now = Date.now }) {
    Object.assign(this, { configFile, store, notify, hap, now });
    this.bridges = new Map(); // id → { sensors, values, refreshed, downSince, reported }
    this.garages = new Map(); // key → { name, since, told: Set of subscription ids }
    this.doors = new Map(); // doors with an opener and a sensor: key → { open, differs, reported }
    this.doorStates = new Map(); // key → { name, open, since, at: when it was last read }
    this.problem = 'Starting…';
    this.events = this.loadEvents();
    this.trends = new Trends(store, now);
    this.readings = [];
    this.also = []; // other checks that run along: { tick() }
  }

  loadEvents() {
    let text = '';
    try { text = fs.readFileSync(this.store.file('activity.jsonl'), 'utf8'); } catch { /* none yet */ }
    const oldest = this.now() - KEEP_DAYS * 86_400_000;
    const events = text.split('\n').flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } })
      .filter((e) => e.t > oldest).slice(-KEEP_EVENTS);
    this.store.writeText('activity.jsonl', events.map((e) => JSON.stringify(e) + '\n').join(''));
    return events;
  }

  start() {
    const loop = async () => {
      try { await this.tick(); } catch (e) { console.error(`Activity check failed: ${e.message}`); }
      for (const x of this.also) { try { await x.tick(); } catch (e) { console.error(`A check failed: ${e.message}`); } }
      this.timer = setTimeout(loop, EVERY);
    };
    loop();
  }

  stop() { clearTimeout(this.timer); }

  record(kind, name, text) {
    const e = { t: this.now(), kind, name, text };
    this.events.push(e);
    fs.appendFileSync(this.store.file('activity.jsonl'), JSON.stringify(e) + '\n', { mode: 0o600 });
    if (this.events.length > KEEP_EVENTS * 1.2 || this.events[0].t < this.now() - (KEEP_DAYS + 1) * 86_400_000) this.events = this.loadEvents();
  }

  clear() { this.events = []; this.store.writeText('activity.jsonl', ''); }

  async tick() {
    let list;
    try { list = this.hap.loadBridges(this.configFile); } catch { this.problem = "Can't read Homebridge's settings."; return; }
    for (const id of this.bridges.keys()) if (!list.some((b) => b.id === id)) this.bridges.delete(id);
    this.readings = [];
    this.doorReadings = new Map();
    const results = await Promise.all(list.map((b) => this.check(b)));
    this.trends.add(this.readings);
    this.updateDoors();
    this.reportDown(list);
    this.checkEchos();
    const readable = results.filter((r) => r === 'ok').length;
    this.problem = readable || !results.length ? null
      : results.includes('refused') ? 'Homebridge needs insecure mode for this.' : "Homebridge isn't answering.";
    this.checkGarages();
  }

  async check(bridge) {
    const b = this.bridges.get(bridge.id) ?? { sensors: [], values: new Map(), refreshed: 0, downSince: 0, reported: false };
    this.bridges.set(bridge.id, b);
    if (!(await this.hap.isListening(bridge.port))) {
      b.downSince ||= this.now();
      b.refreshed = 0;
      return 'down';
    }
    b.downSince = 0;
    try {
      let values;
      if (this.now() - b.refreshed > REFRESH) {
        b.sensors = await this.hap.readSensors(bridge);
        b.refreshed = this.now();
        values = new Map(b.sensors.filter((s) => s.value !== undefined && s.value !== null).map((s) => [s.query, s.value]));
      } else {
        values = b.sensors.length ? await this.hap.readValues(bridge, b.sensors) : new Map();
        // Nothing readable means the devices changed, for example after a plugin restarted.
        if (b.sensors.length && !values.size) b.refreshed = 0;
      }
      for (const s of b.sensors) {
        if (!values.has(s.query)) continue;
        if (s.trend) this.readings.push({ ...s, value: Number(values.get(s.query)) });
        else if (s.kind === 'garage' || s.kind === 'garageSensor') this.doorReadings.set(s, Number(values.get(s.query)));
        else this.update(b.values, s, Number(values.get(s.query)));
      }
      return 'ok';
    } catch (e) {
      b.refreshed = 0;
      return /HTTP 4/.test(e.message) ? 'refused' : 'error';
    }
  }

  /** An opener and a sensor on the same door count as one door, open as long as either says so. */
  updateDoors() {
    const bridges = [...this.bridges.values()];
    for (const { key, name, parts } of doorsIn(bridges.flatMap((b) => b.sensors))) {
      const read = parts.filter((s) => this.doorReadings.has(s));
      if (!read.length) continue;
      const states = read.map((s) => isOpen(s.kind, this.doorReadings.get(s)));
      const open = states.includes(true);
      // The sensor may have been alone until its opener was found.
      for (const s of parts) if (s.key !== key && this.garages.has(s.key)) { if (!this.garages.has(key)) this.garages.set(key, { ...this.garages.get(s.key), name }); this.garages.delete(s.key); }
      if (!open) this.garages.delete(key);
      else if (!this.garages.has(key)) this.garages.set(key, { name, since: this.now(), told: new Set() });
      for (const s of parts) if (s.key !== key) this.doorStates.delete(s.key);
      this.doorStates.set(key, { name, open, since: this.garages.get(key)?.since ?? 0, at: this.now() });
      if (parts.length === 1) { this.update(bridges.find((b) => b.sensors.includes(parts[0])).values, parts[0], this.doorReadings.get(parts[0])); continue; }

      const d = this.doors.get(key) ?? { open };
      this.doors.set(key, d);
      if (d.open !== open) this.record('garage', name, open ? 'Opened' : 'Closed');
      d.open = open;
      if (read.length < 2) continue;
      if (states[0] === states[1]) { d.differs = 0; d.reported = false; continue; }
      d.differs ||= this.now();
      if (d.reported || this.now() - d.differs < DISAGREE_AFTER) continue;
      d.reported = true;
      const [opener, sensor] = states.map((x) => (x ? 'open' : 'closed'));
      this.record('garage', name, `Sensor says ${sensor}, opener says ${opener}`);
      this.notify((p) => p.garage, { title: `Check ${name}`, body: `Its sensor says ${sensor}, but the opener says ${opener}.`, tag: `differs-${key}`, url: '/#/home' });
    }
  }

  update(values, s, value) {
    const before = values.get(s.key);
    values.set(s.key, value);
    // The first reading only shows how things are; it isn't a change.
    if (before === undefined || before === value) return;
    const text = wording(s.kind, value);
    if (text) this.record(s.kind, s.name, text);
    if (s.kind === 'battery' && value === 1) {
      this.notify((p) => p.battery, { title: 'Battery low', body: `${s.name} needs a new battery or a charge.`, tag: `battery-${s.key}`, url: '/#/accessories' });
    }
  }

  /** The Echo Show plugin writes down when its Amazon sign-in has ended. Told once each time that happens. */
  checkEchos() {
    let s;
    try { s = JSON.parse(fs.readFileSync(path.join(path.dirname(this.configFile), 'echo-show-status.json'), 'utf8')); } catch { return; } // no such plugin
    if (s?.state !== 'signin' && s?.state !== 'ok') return;
    const told = this.store.read('echo-signin.json', null);
    if (s.state === 'ok') {
      if (told !== null) { this.store.write('echo-signin.json', null); this.record('plugin', 'Echo Shows', 'Signed in to Amazon again'); }
      return;
    }
    if (told === s.since) return;
    this.store.write('echo-signin.json', s.since);
    this.record('plugin', 'Echo Shows', 'Amazon sign-in ended');
    this.notify((p) => p.plugins, { title: 'Echo Shows need a new sign-in', body: 'The Amazon sign-in has ended. Add a new one in the Echo Show plugin settings.', tag: 'echo-signin', url: '/#/plugins' });
  }

  reportDown(list) {
    const main = this.bridges.get('main');
    const tell = (b, name) => {
      const down = !!b.downSince && this.now() - b.downSince >= DOWN_AFTER;
      if (down && !b.reported) {
        b.reported = true;
        this.record('plugin', name, 'Stopped');
        this.notify((p) => p.plugins, { title: `${name} stopped`, body: "It hasn't answered for 3 minutes.", tag: `down-${name}`, url: '/#/plugins' });
      } else if (b.reported && !b.downSince) {
        b.reported = false;
        this.record('plugin', name, 'Running again');
      }
    };
    if (main) tell(main, 'Homebridge');
    if (main?.downSince) {
      // One message when everything is down, not one per plugin. Their own wait starts once Homebridge is back.
      for (const x of list) { const b = this.bridges.get(x.id); if (!x.main && b.downSince) b.downSince = this.now(); }
      return;
    }
    for (const x of list) if (!x.main) tell(this.bridges.get(x.id), x.name);
  }

  checkGarages() {
    for (const g of this.garages.values()) {
      const minutes = Math.floor((this.now() - g.since) / 60_000);
      this.notify((p, id) => {
        if (!p.garage || minutes < p.garageMinutes || g.told.has(id)) return false;
        g.told.add(id);
        return true;
      }, { title: `${g.name} is still open`, body: `It has been open for ${minutes} minutes or more.`, tag: 'garage', url: '/#/home' });
    }
  }
}
