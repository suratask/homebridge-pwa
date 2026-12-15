import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bridgesIn, sensorsIn } from '../server/hap.mjs';
import { Store } from '../server/store.mjs';
import { Watcher } from '../server/watch.mjs';

const MIN = 60_000;
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hbpwa-'));

function setup() {
  const w = { now: 1_800_000_000_000, up: { main: true, ring: true }, values: { '2.9': 0, '2.12': 0 }, sent: [], phones: [{ id: 'a', prefs: { garage: true, garageMinutes: 10, battery: true, plugins: true } }] };
  const list = [{ id: 'main', name: 'Homebridge', port: 1, main: true }, { id: 'ring', name: 'Ring', port: 2 }];
  const sensors = [{ key: 'g', query: '2.9', kind: 'garageSensor', name: 'Garage Door' }, { key: 'b', query: '2.12', kind: 'battery', name: 'Back Door' }];
  const store = new Store(dir());
  w.watcher = new Watcher({
    configFile: '', store, now: () => w.now,
    notify: (wants, p) => { for (const x of w.phones) if (wants(x.prefs, x.id)) w.sent.push(`${x.id}: ${p.title}`); },
    hap: {
      loadBridges: () => list,
      isListening: async (port) => w.up[port === 1 ? 'main' : 'ring'],
      readSensors: async (b) => (b.id === 'ring' ? sensors.map((s) => ({ ...s, value: w.values[s.query] })) : []),
      readValues: async () => new Map(Object.entries(w.values))
    }
  });
  w.after = async (ms) => { w.now += ms; await w.watcher.tick(); };
  w.store = store;
  return w;
}

test('a garage left open is reported once per phone, at the time each one chose', async () => {
  const w = setup();
  w.phones.push({ id: 'b', prefs: { garage: true, garageMinutes: 30 } }, { id: 'c', prefs: { garage: false, garageMinutes: 5 } });
  await w.after(0);
  w.values['2.9'] = 1;
  await w.after(15_000);
  await w.after(9 * MIN);
  assert.deepEqual(w.sent, []);
  await w.after(2 * MIN);
  await w.after(2 * MIN);
  assert.deepEqual(w.sent, ['a: Garage Door is still open']);
  await w.after(20 * MIN);
  assert.deepEqual(w.sent, ['a: Garage Door is still open', 'b: Garage Door is still open']);
  w.values['2.9'] = 0;
  await w.after(15_000);
  w.values['2.9'] = 1;
  await w.after(15_000);
  await w.after(11 * MIN);
  assert.equal(w.sent.length, 3);
  assert.deepEqual(w.watcher.events.map((e) => e.text), ['Opened', 'Closed', 'Opened']);
});

/** A garage with an opener and a sensor, each on its own bridge. */
function pair() {
  const w = { now: 1_800_000_000_000, opener: 1, sensor: 0, down: false, sent: [] };
  const all = { a: { key: 'a/o', query: '1', kind: 'garage', name: 'Garage Door Opener' }, b: { key: 'b/s', query: '1', kind: 'garageSensor', name: 'Garage Door' } };
  const value = (id) => (id === 'a' ? w.opener : w.sensor);
  w.watcher = new Watcher({ configFile: '', store: new Store(dir()), now: () => w.now, notify: (wants, p) => { if (wants({ garage: true, garageMinutes: 10 }, 'a')) w.sent.push(`${p.title}. ${p.body}`); },
    hap: { loadBridges: () => [{ id: 'main', name: 'H', port: 0, main: true }, { id: 'a', name: 'A', port: 1 }, { id: 'b', name: 'B', port: 2 }], isListening: async (p) => !(p === 1 && w.down),
      readSensors: async (b) => (all[b.id] ? [{ ...all[b.id], value: value(b.id) }] : []), readValues: async (b) => new Map(value(b.id) === null ? [] : [['1', value(b.id)]]) } });
  w.after = async (ms) => { w.now += ms; await w.watcher.tick(); };
  w.said = () => w.watcher.events.map((e) => `${e.name}: ${e.text}`);
  return w;
}

test('a garage with an opener and a sensor gives one alert and one line per change', async () => {
  const w = pair(); await w.after(0);
  w.sensor = 1; await w.after(15_000); w.opener = 2; await w.after(15_000); w.opener = 0; await w.after(15_000);
  await w.after(10 * MIN); await w.after(10 * MIN);
  assert.equal(w.sent.length, 1); assert.match(w.sent[0], /^Garage Door is still open/);
  w.opener = 3; await w.after(15_000); w.sensor = 0; await w.after(15_000); w.opener = 1; await w.after(15_000); await w.after(11 * MIN);
  assert.equal(w.sent.length, 1); assert.deepEqual(w.said(), ['Garage Door: Opened', 'Garage Door: Closed']);
});

test('an opener and a sensor that keep disagreeing are reported once', async () => {
  const w = pair(); await w.after(0); w.sensor = 1; await w.after(15_000); await w.after(2 * MIN); assert.deepEqual(w.sent, []);
  await w.after(MIN); await w.after(MIN); assert.deepEqual(w.sent, ['Check Garage Door. Its sensor says open, but the opener says closed.']);
  w.sensor = 0; await w.after(15_000); w.opener = 0; await w.after(15_000); await w.after(3 * MIN); assert.equal(w.sent.length, 2); assert.match(w.sent[1], /sensor says closed, but the opener says open/);
});

test('the sensor still counts when the opener is missing, also before it was ever found', async () => {
  const w = pair(); w.down = true; w.sensor = 1; await w.after(0); await w.after(9 * MIN);
  w.down = false; w.opener = 0; await w.after(15_000); await w.after(MIN);
  assert.equal(w.sent.filter((x) => /still open/.test(x)).length, 1, 'joining does not start the time again'); await w.after(11 * MIN);
  assert.equal(w.sent.filter((x) => /still open/.test(x)).length, 1);
  w.opener = null; w.down = true; w.sensor = 0; await w.after(15_000); assert.equal(w.watcher.garages.size, 0);
});

test('a low battery is reported when it happens, not at every start', async () => {
  const w = setup();
  w.values['2.12'] = 1;
  await w.after(0);
  assert.deepEqual(w.sent, []);
  w.values['2.12'] = 0;
  await w.after(15_000);
  w.values['2.12'] = 1;
  await w.after(15_000);
  await w.after(15_000);
  assert.deepEqual(w.sent, ['a: Battery low']);
});

test('a stopped plugin is reported after 3 minutes, a short restart is not', async () => {
  const w = setup();
  await w.after(0);
  w.up.ring = false;
  await w.after(15_000);
  await w.after(MIN);
  w.up.ring = true;
  await w.after(15_000);
  assert.deepEqual(w.sent, []);
  w.up.ring = false;
  await w.after(15_000);
  await w.after(3 * MIN);
  await w.after(MIN);
  assert.deepEqual(w.sent, ['a: Ring stopped']);
  w.up.ring = true;
  await w.after(15_000);
  assert.deepEqual(w.watcher.events.map((e) => e.text), ['Stopped', 'Running again']);
});

test('when Homebridge itself is down there is one message, not one per plugin', async () => {
  const w = setup();
  await w.after(0);
  w.up.main = w.up.ring = false;
  await w.after(15_000);
  await w.after(4 * MIN);
  await w.after(MIN);
  w.up.main = w.up.ring = true;
  await w.after(15_000);
  assert.deepEqual(w.sent, ['a: Homebridge stopped']);
});

test('activity survives a restart, and old entries are dropped', async () => {
  const w = setup();
  const old = { t: w.now - 40 * 24 * 60 * MIN, kind: 'motion', name: 'x', text: 'Motion' };
  const recent = { t: w.now - MIN, kind: 'motion', name: 'x', text: 'Motion' };
  w.store.writeText('activity.jsonl', `${JSON.stringify(old)}\nhalf a li\n${JSON.stringify(recent)}\n`);
  const again = new Watcher({ configFile: '', store: w.store, notify() {}, now: () => w.now });
  assert.deepEqual(again.events, [recent]);
});

test('bridges and sensors are found in real-looking data', () => {
  assert.deepEqual(bridgesIn({ bridge: { port: 5, username: '0e:99' }, platforms: [{ platform: 'Ring', _bridge: { port: 6, username: '0e:aa' } }, { platform: 'config' }, { platform: 'Off', disabled: true, _bridge: { port: 7, username: 'x' } }] }),
    [{ id: 'main', name: 'Homebridge', port: 5, username: '0E:99', main: true }, { id: '0E:AA', name: 'Ring', port: 6, username: '0E:AA' }]);
  const s = sensorsIn({ id: 'R' }, [{ aid: 2, services: [
    { type: '3E', characteristics: [{ type: '23', iid: 2, value: 'Garage Door ' }] },
    { type: '00000080-0000-1000-8000-0026BB765291', characteristics: [{ type: '23', iid: 8, value: 'Garage Door' }, { type: '6A', iid: 9, value: 1 }, { type: '79', iid: 10, value: 0 }] },
    { type: '96', characteristics: [{ type: '79', iid: 12, value: 0 }] }
  ] }]);
  assert.deepEqual(s.map((x) => [x.kind, x.name, x.query]), [['garageSensor', 'Garage Door', '2.9'], ['battery', 'Garage Door', '2.10']]);
});

test('an ended Amazon sign-in is told once, also over a restart', async () => {
  const w = setup();
  const d = dir(), file = path.join(d, 'echo-show-status.json');
  const put = (state, since) => fs.writeFileSync(file, JSON.stringify({ state, since }));
  w.watcher.configFile = path.join(d, 'config.json');
  await w.after(0); put('ok', 1); await w.after(15_000); put('unreachable', 2); await w.after(15_000);
  assert.deepEqual(w.sent, []);
  put('signin', 3); await w.after(15_000); await w.after(15_000);
  assert.deepEqual(w.sent, ['a: Echo Shows need a new sign-in']);
  const again = new Watcher({ configFile: w.watcher.configFile, store: w.store, notify: () => w.sent.push('again'), now: () => w.now, hap: w.watcher.hap });
  await again.tick();
  assert.equal(w.sent.length, 1);
  put('ok', 4); await w.after(15_000); put('signin', 5); await w.after(15_000);
  assert.equal(w.sent.length, 2);
  fs.writeFileSync(file, 'broken'); await w.after(15_000);
  assert.deepEqual(w.watcher.events.map((e) => e.text), ['Amazon sign-in ended', 'Signed in to Amazon again', 'Amazon sign-in ended']);
});
