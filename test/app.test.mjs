// Rules from the app's own code.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const memory = new Map();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: (k) => memory.delete(k) } });
let vite, acc, gar, dev, pair, org, sync, chart, log, pur, cli, det, room, echo, night, inv, tvs;
before(async () => {
  vite = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
  const load = (f) => vite.ssrLoadModule(`/src/${f}.ts`);
  acc = await load('accessory'); gar = await load('garage'); dev = await load('devices'); pair = await load('pairing'); org = await load('organizer'); sync = await load('sync'); chart = await load('chart'); log = await load('changelog'); pur = await load('purifier'); cli = await load('climate'); echo = await load('echo'); det = await load('details'); room = await load('room'); night = await load('night'); inv = await load('inventory'); tvs = await load('tv');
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

const blank = { names: {}, rooms: {}, renamedRooms: {}, roomOrder: [], order: [], hidden: [], favorites: [], collapsed: [] };
const meter = (d, t, h) => [a(`${d}t`, 'TemperatureSensor', { name: d, device: d, values: { CurrentTemperature: t } }), a(`${d}h`, 'HumiditySensor', { name: d, device: d, values: { CurrentRelativeHumidity: h } })];

test('temperature and humidity of one device are one tile', () => {
  memory.set('hb.units', 'C');
  const list = cli.joinClimate([...meter('Foyer', 22.5, 45.4), ...meter('Garage', 3.4, 75), a('Alone', 'HumiditySensor', { values: { CurrentRelativeHumidity: 50 } })]);
  assert.deepEqual(list.map((x) => [x.id, acc.describe(x)]), [['Foyert', '22.5° · 45%'], ['Garaget', '3.4° · 75%'], ['Alone', '50%']]);
  assert.equal(cli.joinClimate([a('x', 'TemperatureSensor'), a('y', 'HumiditySensor')]).length, 2, 'not without knowing it is one device');
  assert.equal(org.summarize(org.arrange(list, blank)).find((s) => s.key === 'climate').label, 'Inside 22.5°', 'still counted, garage still left out');
  memory.delete('hb.units');
});

test("a purifier's air sensor listed as a device of its own joins it, others do not", () => {
  const p = a('p', 'AirPurifier', { name: 'Air Purifier ', device: 'B/5', model: 'M' });
  const s = (o) => a('s', 'AirQualitySensor', { name: 'Air Purifier  Sensor', device: 'B/4', model: 'M', values: { AirQuality: 2 }, ...o });
  const [one, ...rest] = pur.joinPurifiers([s(), p]);
  assert.equal(rest.length, 0); assert.equal(one.id, 'p'); assert.equal(pur.airOf(one).values.AirQuality, 2);
  for (const o of [{ device: 'C/4' }, { model: 'N' }, { name: 'Hall Sensor' }]) assert.equal(pur.joinPurifiers([s(o), p]).length, 2);
  assert.equal(pur.joinPurifiers([s(), p, { ...p, id: 'q', device: 'B/6' }]).length, 3, 'unclear which one it belongs to');
});

test('choices made for an entry still count after it joined another tile', () => {
  const door = { ...a('opener', 'GarageDoorOpener'), doorSensor: { id: 'sensor', open: false, disagrees: false } };
  const l = { ...blank, favorites: ['sensor', 'opener', 'gone'], rooms: { sensor: 'Garage' } };
  const all = org.arrange([door], l); assert.ok(all[0].favorite); assert.equal(all[0].room, 'Garage');
  assert.deepEqual(org.favoritesOf(all, l).map((x) => x.id), ['opener'], 'once, not twice');
  org.updateLayout(() => l); org.toggleFavorite(all[0]); assert.deepEqual(org.getLayout().favorites, ['gone']);
  org.updateLayout(() => blank);
});

test("an Echo's Do Not Disturb and shortcut switches belong to its tile", () => {
  const tv = (n) => a(n, 'Television', { device: n, model: 'Echo Show with Fire TV', writable: ['RemoteKey'] });
  const sw = (n, model) => a(n, 'Switch', { device: n, model, writable: ['On'], values: { On: true } });
  const D = 'Echo Do Not Disturb', S = 'Echo shortcut';
  const list = echo.joinEchos([tv('Bath Echo'), tv('Guest Bath Echo'), sw('Guest Bath Echo Do Not Disturb', D), sw('Bath Echo Netflix', S), sw('Den Echo Do Not Disturb', D), sw('Garage', 'Echo announcement'), sw('Bath Echo Do Not Disturb', 'Lamp')]);
  assert.deepEqual(list.map((x) => [x.id, (x.parts ?? []).map((p) => p.id)]), [['Bath Echo', ['Bath Echo Netflix']], ['Guest Bath Echo', ['Guest Bath Echo Do Not Disturb']],
    ['Den Echo Do Not Disturb', []], ['Garage', []], ['Bath Echo Do Not Disturb', []]]);
  assert.equal(echo.doNotDisturb(list[1]).values.On, true); assert.equal(echo.doNotDisturb(list[0]), undefined);
});

test("a monitor's volume slider belongs to its tile and is not a light", () => {
  const tv = (o) => a('m', 'Television', { name: 'Office Monitor', device: 'd', writable: ['Active', 'RemoteKey'], values: { Active: 1 }, ...o });
  const vol = (o) => a('v', 'Lightbulb', { name: 'Office Monitor Volume', device: 'd', writable: ['On', 'Brightness'], values: { On: true, Brightness: 34 }, ...o });
  const [one, ...rest] = tvs.joinTvs([vol(), tv()]);
  assert.equal(rest.length, 0); assert.equal(one.id, 'm'); assert.equal(acc.describe(one), 'On · 34%'); assert.equal(tvs.volumeOf(one).part.id, 'v');
  assert.equal(acc.describe(tvs.joinTvs([tv(), vol({ values: { On: false, Brightness: 34 } })])[0]), 'On · Muted');
  const off = tvs.joinTvs([tv({ values: { Active: 0 } }), vol({ values: { On: false, Brightness: 34 } })])[0];
  assert.equal(acc.describe(off), 'Off'); assert.equal(tvs.volumeOf(off), null);
  assert.deepEqual(room.onInRoom(org.arrange([one], blank)), [], 'All off does not mute it');
  assert.ok(org.arrange([one], { ...blank, favorites: ['v'] })[0].favorite, 'a starred slider keeps its tile in Favorites');
  for (const o of [{ device: 'e' }, { device: undefined }, { name: 'Shelf Light' }]) assert.equal(tvs.joinTvs([tv(), vol(o)]).length, 2);
  assert.equal(acc.describe(tv()), 'On', 'a TV without a slider stays as it was');
});

test('details are in plain words', () => {
  memory.set('hb.units', 'C');
  const rows = (x) => Object.fromEntries(det.detailRows(x, () => false));
  const p = pur.joinPurifiers([a('p', 'AirPurifier', { device: 'd', values: { CurrentAirPurifierState: 2, FilterLifeLevel: 80 } }), a('q', 'AirQualitySensor', { device: 'd', values: { PM2_5Density: 43 } })])[0];
  assert.deepEqual(rows(p), { Now: 'Purifying', 'Fine dust (PM2.5)': '43 µg/m³', Type: 'Air purifier' });
  assert.deepEqual(rows(a('z', 'AirQualitySensor', { values: { PM2_5Density: 0, PM10Density: 0, VOCDensity: 0 } })), { 'Fine dust (PM2.5)': '0 µg/m³', Type: 'Air quality sensor' }, 'a made-up 0 is left out, a measured one stays');
  assert.equal(rows(a('z', 'AirQualitySensor', { values: { PM10Density: 12 } }))['Dust (PM10)'], '12 µg/m³');
  assert.deepEqual(rows(cli.joinClimate(meter('F', 20, 45))[0]), { Temperature: '20.0°C', Humidity: '45%', Type: 'Thermometer with humidity' });
  assert.deepEqual(rows(a('c', 'CarbonMonoxideSensor', { values: { CarbonMonoxideDetected: 0, StatusActive: true, StatusLowBattery: 0 } })), { 'Carbon monoxide': 'Normal', Working: 'Yes', Type: 'Carbon monoxide alarm' });
  assert.deepEqual(rows(a('g', 'GarageDoorOpener', { values: { CurrentDoorState: 0, LockCurrentState: 1 } })), { Now: 'Open', Remotes: 'Locked', Type: 'Garage door' });
  assert.deepEqual(rows(a('x', 'NewThing', { values: { SomeNewValue: 3, Config: 'A'.repeat(50), Odd: { a: 1 }, SmokeDetected: null } })), { 'Some new value': '3', Type: 'New thing' });
  memory.delete('hb.units');
});

test('a room page: address, climate, and what All off may touch', () => {
  for (const n of ['Living Room', 'Casey / Attic', "Zoë's 100%"]) assert.equal(room.roomFromHash(room.roomLink(n)), n);
  assert.equal(room.roomFromHash('#/accessories'), null); assert.equal(room.roomFromHash('#/accessories/room/%E0%A4%A'), null);
  const on = { values: { On: true }, writable: ['On'] }, act = { values: { Active: 1 }, writable: ['Active'] };
  const list = org.arrange([a('Lamp', 'Lightbulb', on), a('Off lamp', 'Lightbulb', { values: { On: false }, writable: ['On'] }), a('Fan', 'Fanv2', act), a('Purifier', 'AirPurifier', act), a('Heater', 'HeaterCooler', act),
    a('TV', 'Television', act), a('Hidden', 'Switch', on), a('Lock', 'LockMechanism', { values: { LockCurrentState: 1 }, writable: ['LockTargetState'] }), a('Alarm', 'SecuritySystem', { values: { SecuritySystemCurrentState: 1 }, writable: ['SecuritySystemTargetState'] }),
    a('Door', 'GarageDoorOpener', { values: { CurrentDoorState: 0 }, writable: ['TargetDoorState'] }), a('Blinds', 'WindowCovering', { values: { CurrentPosition: 100 }, writable: ['TargetPosition'] }), a('Read only', 'Switch', { values: { On: true } })], { ...blank, hidden: ['Hidden'] });
  assert.deepEqual(room.onInRoom(list).map((x) => x.id), ['Fan', 'Heater', 'Lamp', 'Purifier']);
  for (const x of room.onInRoom(list)) assert.ok([0, false].includes(acc.tapAction(x).value));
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
  assert.equal(acc.describe({ ...echo, values: { Active: 0, SleepDiscoveryMode: 1 } }), 'Screen off');
  assert.equal(acc.describe({ ...echo, values: { Active: 0, SleepDiscoveryMode: 0 } }), 'Not responding');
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

test('the night check lists what is open, unlocked or on, but not what may stay on', () => {
  const t = (id, type, values, o = {}) => ({ ...a(id, type, { values, at: `A/1/${id}`, ...o }), hidden: false, originalName: id });
  const all = [t('Lamp', 'Lightbulb', { On: 1 }, { writable: ['On'] }), t('Plug', 'Outlet', { On: 0 }), t('Front', 'LockMechanism', { LockCurrentState: 0 }, { writable: ['LockTargetState'] }),
    t('Door', 'ContactSensor', { ContactSensorState: 1 }), t('Purifier', 'AirPurifier', { Active: 1 }), t('Fan', 'Fan', { On: 1 }),
    t('Echo', 'Television', { Active: 1 }, { model: 'Echo Show with Fire TV' }), { ...t('Attic', 'Lightbulb', { On: 1 }), hidden: true },
    t('Garage', 'GarageDoorOpener', { CurrentDoorState: 1 }, { writable: ['TargetDoorState'], doorSensor: { id: 's', at: 'B/2/3', open: true, disagrees: false } })];
  const names = (skip) => night.needsAttention(all, skip).map((x) => x.name);
  assert.deepEqual(names([]), ['Lamp', 'Front', 'Door', 'Garage']);
  assert.deepEqual(names(['Lamp']), ['Front', 'Door', 'Garage']);
  assert.equal(night.nightSummary(night.needsAttention(all, [])), '2 open · Front unlocked · Lamp on');
  assert.equal(night.nightSummary([]), 'Nothing open or left on');
  assert.deepEqual(night.nightItems(all, ['Lamp']).map((x) => x.name), ['Door', 'Front', 'Garage', 'Plug']);
  assert.deepEqual(night.nightItems(all, []).find((x) => x.name === 'Garage').at, ['A/1/Garage', 'B/2/3']);
  const fix = (id) => { const f = night.settle(all.find((x) => x.id === id)); return f && [f.characteristic, f.value]; };
  assert.deepEqual([fix('Lamp'), fix('Front'), fix('Garage'), fix('Door')], [['On', false], ['LockTargetState', 1], ['TargetDoorState', 1], null], 'never opens or unlocks');
});

test('after an update, devices that did not come back are named', () => {
  const d = (bridge, name) => ({ bridge, name });
  const before = [d('A', 'Lamp'), d('A', 'Lamp'), d('B', 'Fan')];
  assert.deepEqual(inv.missing(before, [...before, d('C', 'New')]), []);
  assert.deepEqual(inv.missing(before, [d('A', 'Lamp'), d('C', 'Fan')]), [d('A', 'Lamp'), d('B', 'Fan')]);
});

test('arrangements saved before the night check existed still merge', () => {
  const old = { names: {}, rooms: {}, renamedRooms: {}, roomOrder: [], order: [], hidden: ['h'], favorites: [] };
  const out = sync.merge(old, { ...old, nightSkip: ['x'] }, old);
  assert.deepEqual([out.hidden, out.nightSkip], [['h'], ['x']]);
});
