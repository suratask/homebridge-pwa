// Rules from the app's own code.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const memory = new Map();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: (k) => memory.delete(k) } });
let vite, acc, gar, dev, pair, org, sync, chart, log, pur;
before(async () => {
  vite = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
  const load = (f) => vite.ssrLoadModule(`/src/${f}.ts`);
  acc = await load('accessory'); gar = await load('garage'); dev = await load('devices'); pair = await load('pairing'); org = await load('organizer'); sync = await load('sync'); chart = await load('chart'); log = await load('changelog'); pur = await load('purifier');
});
after(() => vite.close());

const a = (id, type, o = {}) => ({ id, name: id, type, room: 'R', values: {}, writable: [], ...o });

test('sirens, unlocking, opening and the alarm ask first; the opposite does not', () => {
  const q = (x, c, v) => !!acc.confirmation(x, c, v);
  const siren = a('Patio Siren', 'Switch');
  assert.ok(q(siren, 'On', true)); assert.ok(!q(siren, 'On', false));
  assert.ok(q({ ...a('Noise', 'Switch'), originalName: 'Patio Siren' }, 'On', true), 'also after renaming it');
  assert.ok(!q(a('Lamp', 'Lightbulb'), 'On', true));
  const lock = a('Front', 'LockMechanism');
  assert.ok(q(lock, 'LockTargetState', 0)); assert.ok(!q(lock, 'LockTargetState', 1));
  const garage = a('Garage', 'GarageDoorOpener');
  assert.ok(q(garage, 'TargetDoorState', 0)); assert.ok(!q(garage, 'TargetDoorState', 1));
  for (const mode of [0, 1, 2, 3]) assert.ok(q(a('Alarm', 'SecuritySystem'), 'SecuritySystemTargetState', mode));
});

test('a garage with only a door sensor counts as open', () => {
  assert.ok(acc.isOpenGarage(a('Garage Door', 'ContactSensor', { values: { ContactSensorState: 1 } })));
  assert.ok(!acc.isOpenGarage(a('Garage Door', 'ContactSensor', { values: { ContactSensorState: 0 } })));
  assert.ok(!acc.isOpenGarage(a('Back Door', 'ContactSensor', { values: { ContactSensorState: 1 } })));
});

test('an opener and the sensor on the same door are one tile, open if either says so', () => {
  const opener = (id, state, o) => a(id, 'GarageDoorOpener', { writable: ['TargetDoorState'], values: { CurrentDoorState: state }, ...o });
  const sensor = (id, open, o) => a(id, 'ContactSensor', { values: { ContactSensorState: open }, battery: { level: 80, low: false, charging: false }, ...o });
  const join = (s, o, t = 0) => gar.joinGarages([sensor('Garage Door', s), a('Lamp', 'Lightbulb'), opener('Garage Door Opener', o)], t);
  const [lamp, door] = join(0, 1);
  assert.equal(lamp.id, 'Lamp'); assert.equal(door.id, 'Garage Door Opener'); assert.equal(door.name, 'Garage Door'); assert.equal(door.battery.level, 80); assert.equal(acc.describe(door), 'Closed');
  for (const [s, o, word] of [[1, 1, 'Open'], [0, 0, 'Open'], [1, 0, 'Open'], [0, 2, 'Opening'], [1, 3, 'Closing']]) assert.equal(acc.describe(join(s, o)[1]), word, `${s} ${o}`);
  const open = join(1, 1)[1]; assert.ok(acc.isOn(open)); assert.deepEqual(acc.tapAction(open), { characteristic: 'TargetDoorState', value: 1 }, 'a tap never opens it further');
  assert.ok(acc.isOpenGarage(open));
  join(0, 1); assert.equal(acc.doorWarning(join(1, 1, 1000)[1]), null); assert.equal(acc.doorWarning(join(1, 1, 60_000)[1]), null);
  assert.match(acc.doorWarning(join(1, 1, 200_000)[1]), /sensor says open/); assert.equal(acc.doorWarning(join(0, 1, 210_000)[1]), null);

  const two = gar.joinGarages([opener('Left Garage Door', 1), opener('Right Garage Door', 1), sensor('Garage Left Sensor', 1), sensor('Garage Side Door', 0)]);
  assert.deepEqual(two.map((x) => [x.name, x.doorSensor?.open]), [['Left Garage Door', true], ['Right Garage Door', undefined], ['Garage Side Door', undefined]]);
  assert.equal(gar.joinGarages([opener('Garage', 1), opener('Garage Door', 1), sensor('Garage Door Sensor', 0)]).length, 3, 'unclear matches stay apart');

  const layout = { names: {}, rooms: { 'Garage Door': 'Garage' }, renamedRooms: {}, roomOrder: [], order: [], hidden: [], favorites: [], collapsed: [] };
  assert.equal(org.arrange(join(0, 1), layout).find((x) => x.doorSensor).room, 'Garage', 'keeps the room chosen for the sensor');
  assert.ok(org.summarize(org.arrange(join(1, 1), layout)).some((x) => x.label === 'Garage Door open'));
});

test('an air purifier and its parts are one tile', () => {
  const unit = (d, o = {}) => [a(`${d}p`, 'AirPurifier', { name: `${d} Purifier`, device: d, writable: ['Active'], values: { Active: 1, RotationSpeed: 91, TargetAirPurifierState: 0, ...o } }),
    a(`${d}f`, 'FilterMaintenance', { name: `${d} Purifier`, device: d, values: { FilterLifeLevel: 82, FilterChangeIndication: 0 } }), a(`${d}q`, 'AirQualitySensor', { name: `${d} Purifier Air Quality`, device: d }),
    a(`${d}l`, 'Lightbulb', { name: `${d} Purifier Led`, device: d, writable: ['On'], values: { On: true } }), a(`${d}n`, 'Switch', { name: `${d} Purifier Night Mode`, device: d, writable: ['On'] })];
  const list = pur.joinPurifiers([...unit('Kitchen'), a('Lamp', 'Lightbulb'), ...unit('Living')]);
  assert.deepEqual(list.map((x) => x.id), ['Kitchenp', 'Lamp', 'Livingp']);
  assert.deepEqual(list[0].parts.map((p) => [p.id, p.name]), [['Kitchenf', 'Kitchen Purifier'], ['Kitchenq', 'Air Quality'], ['Kitchenl', 'Display light'], ['Kitchenn', 'Night Mode']]);
  assert.equal(acc.describe(list[0]), 'On · 91%'); assert.equal(pur.filterLife(list[0]), 82);
  assert.deepEqual(acc.tapAction(list[0]), { characteristic: 'Active', value: 0 });
  assert.equal(acc.describe(pur.joinPurifiers(unit('A', { TargetAirPurifierState: 1 }))[0]), 'On · Auto');
  const due = unit('B', { Active: 0 }); due[1].values.FilterChangeIndication = 1; assert.equal(acc.describe(pur.joinPurifiers(due)[0]), 'Off · Change filter');
  const layout = { names: {}, rooms: { Kitchenn: 'Den' }, renamedRooms: {}, roomOrder: [], order: [], hidden: [], favorites: [], collapsed: [] };
  const shown = org.arrange(list, layout); assert.equal(shown.find((x) => x.id === 'Kitchenp').room, 'Den');
  assert.ok(!org.summarize(shown).some((s) => s.key === 'lights'), 'the display light is not a room light');
  assert.equal(pur.joinPurifiers(unit('C').map(({ device, ...x }) => x)).length, 5, 'never joins things that may not belong together');
  assert.equal(pur.joinPurifiers([...unit('D'), a('second', 'AirPurifier', { device: 'D' })]).length, 6);
});

test('the app and the server join garage doors the same way', async () => {
  const server = await import('../server/garage.mjs');
  for (const n of ['Garage Door', 'Left Garage Door Opener', 'GARAGE door (big)', 'Garage 2 Contact Sensor', 'Garagentor', 'Garage Side Doors']) assert.equal(gar.doorKey(n), server.doorKey(n));
});

test('each TV is one tile that opens a remote and knows its volume buttons', () => {
  const tv = (d) => [a(`${d}tv`, 'Television', { device: d, writable: ['Active', 'RemoteKey'] }), a(`${d}sp`, 'TelevisionSpeaker', { device: d, writable: ['VolumeSelector'] }), a(`${d}in`, 'InputSource', { device: d })];
  const list = dev.foldDevices([...tv('A'), ...tv('B')]);
  assert.deepEqual(list.map((x) => [x.id, x.volumeId]), [['Atv', 'Asp'], ['Btv', 'Bsp']]);
  const real = dev.foldDevices(tv('C').map((x) => (x.type === 'TelevisionSpeaker' ? { ...x, type: 'Speaker' } : x)));
  assert.deepEqual(real.map((x) => [x.id, x.volumeId]), [['Ctv', 'Csp']], 'the name Homebridge really uses');
  assert.equal(acc.tapAction(list[0]), null);
  assert.equal(dev.foldDevices([a('i', 'InputSource', { device: 'C' })]).length, 1);
});

test('setup codes: paired, empty and stale entries', () => {
  const r = (id, o = {}) => ({ _id: id, _username: id, displayName: id, pincode: '111-22-333', _setupCode: 'X-HM://0023ABCDEWXYZ', _category: 'bridge', ...o });
  const raw = [r('AA', { name: 'Dreo' }), r('BB', { name: 'Echo Show', _isPaired: true }), r('CC', { name: 'SwitchBot' }), r('DD', { _category: 'television', displayName: 'Office Echo 395F', _isExternal: true }),
    r('EE', { _category: 'ip_camera', displayName: 'Old cam', _isExternal: true }), r('FF', { _couldBeStale: true }), r('GG', { pincode: undefined })];
  const p = pair.toPairings(raw, new Map([['AA', 2], ['DD', 1]]));
  assert.deepEqual(p.map((x) => x.name), ['Dreo', 'Echo Show', 'Office Echo 395F', 'SwitchBot']);
  assert.deepEqual(p.filter(pair.isEmpty).map((x) => x.name), ['Echo Show', 'SwitchBot']);
});

const L = (o = {}) => ({ names: {}, rooms: {}, renamedRooms: {}, roomOrder: [], order: [], hidden: [], favorites: [], ...o });

test('changes made on two devices at once are combined', () => {
  const base = L({ names: { a: 'A', b: 'B' }, hidden: ['x'], favorites: ['p', 'q'] });
  const mine = L({ names: { a: 'Mine', b: 'B' }, hidden: ['x', 'y'], favorites: ['q'] });
  const theirs = L({ names: { a: 'A', c: 'C' }, hidden: ['x', 'z'], favorites: ['p', 'q', 'r'] });
  const m = sync.merge(base, mine, theirs);
  assert.deepEqual(m.names, { a: 'Mine', c: 'C' });
  assert.deepEqual(m.hidden.sort(), ['x', 'y', 'z']);
  assert.deepEqual(m.favorites, ['q', 'r']);
});

test('syncing: upload, download, combine, and ask when two devices already differ', async () => {
  globalThis.document ??= { hidden: false, addEventListener() {}, removeEventListener() {} };
  let saved = { rev: 0 };
  const api = { app: async (m, p, b) => {
    if (m === 'GET') return structuredClone(saved);
    if (b.rev !== saved.rev) throw new Error('409 Conflict');
    return structuredClone(saved = { rev: saved.rev + 1, layout: structuredClone(b.layout) });
  } };
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  let state;
  const start = async () => { const s = sync.startSync(api, 'ann', (x) => { state = x; }); await settle(); return s; };

  // Nothing arranged yet: nothing is uploaded.
  let s = await start();
  assert.equal(saved.rev, 0);
  org.updateLayout(() => ({ names: { a: 'Lamp' } }));
  await settle(1000);
  assert.deepEqual(saved.layout.names, { a: 'Lamp' });
  // Another device changed something.
  saved = { rev: saved.rev + 1, layout: { ...saved.layout, hidden: ['z'] } };
  org.updateLayout(() => ({ favorites: ['f'] }));
  await settle(1000);
  assert.deepEqual([org.getLayout().hidden, saved.layout.favorites, saved.layout.hidden], [['z'], ['f'], ['z']]);
  s.stop();

  // A device with its own arrangement joins.
  for (const [pick, names] of [['theirs', { a: 'Lamp' }], ['mine', { a: 'Other' }]]) {
    memory.delete('hb.sync');
    org.updateLayout(() => ({ names: { a: 'Other' } }));
    s = await start();
    assert.equal(state.status, 'choose');
    assert.deepEqual(saved.layout.names, { a: 'Lamp' });
    s.choose(pick, state.theirs);
    await settle();
    assert.deepEqual([org.getLayout().names, saved.layout.names], [names, names]);
    s.stop();
  }
});

test('chart scales, gaps and time marks', () => {
  assert.deepEqual(chart.niceTicks(66.2, 71.8), [66, 68, 70, 72]);
  assert.deepEqual(chart.niceTicks(0, 10), [0, 5, 10]);
  assert.deepEqual(chart.widen(20, 20, 4), [18, 22]);
  assert.deepEqual(chart.widen(1, 2, 10, 0), [0, 10]);
  for (const [lo, hi] of [[-3.3, 4], [0, 0.4], [18.2, 18.3], [400, 2100]]) {
    const t = chart.niceTicks(lo, hi);
    assert.ok(t[0] <= lo && t.at(-1) >= hi && t.length <= 6, String(t));
  }
  assert.deepEqual(chart.segments([[0, 1], [10, 1], [60, 1]], 10).map((s) => s.length), [2, 1]);
  const to = new Date(2026, 2, 10, 15).getTime(); // a week that loses an hour in the US
  const days = chart.timeTicks(to - 7 * 86_400_000, to, 'week');
  assert.ok(days.length >= 6 && days.every((d) => new Date(d).getHours() === 0));
});

test("What's new matches the version being built", async () => {
  const { version } = JSON.parse(await (await import('node:fs/promises')).readFile('package.json', 'utf8'));
  assert.equal(log.releases[0].version, version);
});

test("a TV's inputs and mute end up on its remote", () => {
  const v = (id, type, writable, values) => a(id, type, { device: 'E', writable, values });
  const [echo, ...rest] = dev.foldDevices([
    { ...v('e', 'Television', ['Active', 'RemoteKey', 'ActiveIdentifier'], { Active: 1 }), model: 'Echo Show with Fire TV' },
    v('i1', 'InputSource', [], { Identifier: 1, ConfiguredName: 'Fire TV' }), v('i2', 'InputSource', [], { Identifier: 77, ConfiguredName: 'Netflix' }),
    v('s', 'Speaker', ['Mute', 'VolumeSelector'], { Mute: 1 })
  ]);
  assert.equal(rest.length, 0);
  assert.deepEqual(echo.inputs, [{ id: 1, name: 'Fire TV' }, { id: 77, name: 'Netflix' }]);
  assert.equal(echo.muted, true);
  assert.equal(acc.describe(echo), 'Remote');
  for (const Active of [0, null]) assert.equal(acc.describe({ ...echo, values: { Active } }), 'Not responding');
  assert.equal(acc.isOn(echo), false, 'an Echo that is simply there is not "on"');
});

test('the inside temperature leaves out sensors outdoors and in the garage', () => {
  const t = (id, c, room = 'R', o = {}) => ({ ...a(id, 'TemperatureSensor', { room, values: { CurrentTemperature: c } }), originalName: id, hidden: false, category: 'climate', ...o });
  const inside = (list) => org.summarize(list).find((s) => s.key === 'climate')?.label;
  const rooms = [t('Hall', 20), t('Bedroom', 22)];
  const outside = [t('Outdoor Temperature', 1), t('Garage Temperature', 5), t('Meter', 2, 'Patio'), t('Front', 3, 'R', { originalName: 'Outside Meter' })];
  assert.ok(inside(rooms)); assert.equal(inside([...rooms, ...outside]), inside(rooms));
  assert.equal(inside(outside), undefined, 'no inside sensor, no inside temperature');
});
