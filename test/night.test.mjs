// The bedtime check and the update notices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanPrefs } from '../server/app-api.mjs';
import { statesIn } from '../server/hap.mjs';
import { Night, cleanNight, minutesSince, sentence } from '../server/night.mjs';
import { Store } from '../server/store.mjs';
import { Updates, installedIn, newer } from '../server/updates.mjs';

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hbpwa-'));
const MIN = 60_000, B = 'AA:BB:CC:DD:EE:FF';

test('states are read from the right characteristic', () => {
  const s = (iid, type, value) => ({ iid, type: '43', characteristics: [{ type: '23', value: 'x' }, { type, value }] });
  const states = statesIn({ username: B }, [{ aid: 2, services: [s(1, '25', true), s(2, '25', 0), s(3, 'E', 0), s(4, 'E', 1), s(5, '6A', 1), s(6, '1D', 0), s(7, '1D', 1), s(8, 'B0', 1), s(9, '11', 20), s(10, '25', null)] }]);
  assert.deepEqual([...states].map(([k, v]) => [k.split('/')[2], v]), [['1', 'on'], ['2', null], ['3', 'open'], ['4', null], ['5', 'open'], ['6', 'unlocked'], ['7', null], ['8', 'on']]);
});

test('bedtime is in the time zone of the phone', () => {
  const now = Date.UTC(2026, 11, 16, 3, 40); // 22:40 the day before in New York
  assert.equal(minutesSince('22:30', 'America/New_York', now), 10);
  assert.equal(minutesSince('22:50', 'America/New_York', now), 1430);
  assert.equal(minutesSince('03:40', 'UTC', now), 0);
});

test('the bedtime message is sent once a night, only if something needs attention', async () => {
  const w = { now: Date.UTC(2026, 11, 15, 22, 0), states: new Map([[`${B}/1/1`, 'on'], [`${B}/1/2`, null]]), sent: [] };
  const prefs = (o) => cleanPrefs({ night: true, nightTime: '22:30', timeZone: 'UTC', ...o });
  const phones = [{ id: 'a', user: 'ann', prefs: prefs() }, { id: 'b', user: 'bob', prefs: prefs() }, { id: 'c', user: 'ann', prefs: prefs({ night: false }) }];
  const night = new Night({ store: new Store(dir()), phones: () => phones, now: () => w.now, readStates: async () => w.states, notify: (wants, p) => phones.forEach((x) => { if (wants(x.prefs, x.id)) w.sent.push(`${x.id}: ${p.body}`); }) });
  night.save('ann', [{ name: 'Lamp', at: [`${B}/1/1`] }, { name: 'Door', at: [`${B}/1/2`] }, { name: 'Patio', at: [`${B}/9/9`] }]);
  night.save('bob', [{ name: 'Door', at: [`${B}/1/2`] }]);
  assert.deepEqual(await night.unseen('ann'), ['Patio']);
  await night.tick();
  assert.deepEqual(w.sent, []);
  for (const t of [31, 1, 10, 60]) { w.now += t * MIN; await night.tick(); }
  assert.deepEqual(w.sent, ['a: Lamp is on.'], 'bob has nothing open, c turned it off');
  w.now += 24 * 60 * MIN - 71 * MIN;
  w.states = new Map();
  await night.tick();
  assert.equal(w.sent.length, 3);
  assert.match(w.sent[1], /isn't answering/);
});

test('only well-formed lists and times are kept', () => {
  assert.deepEqual(cleanNight([{ name: 'A', at: [`${B}/1/2`, '../x', 5] }, { name: 'B', at: [] }, { at: [`${B}/1/2`] }, null]), [{ name: 'A', at: [`${B}/1/2`] }]);
  assert.deepEqual(cleanNight('x'), []);
  const p = cleanPrefs({ night: true, nightTime: '25:00', timeZone: 'Nowhere/City' });
  assert.deepEqual([p.night, p.nightTime, p.timeZone, p.updates], [false, '22:30', 'UTC', true]);
  assert.equal(sentence(['a', 'b', 'c', 'd', 'e'].map((name) => ({ name, word: 'on' }))), 'a is on. b is on. c is on. And 2 more.');
});

test('a new version is announced once, in the daytime, and private plugins never are', async () => {
  const s = dir();
  const add = (name, version, spec = '^1.0.0') => {
    const deps = JSON.parse(fs.existsSync(`${s}/package.json`) ? fs.readFileSync(`${s}/package.json`) : '{}').dependencies ?? {};
    fs.writeFileSync(`${s}/package.json`, JSON.stringify({ dependencies: { ...deps, [name]: spec } }));
    fs.mkdirSync(`${s}/node_modules/${name}`, { recursive: true });
    fs.writeFileSync(`${s}/node_modules/${name}/package.json`, JSON.stringify({ version, displayName: name === 'homebridge-a' ? 'Plugin A' : undefined }));
  };
  add('homebridge', '2.5.1'); add('homebridge-a', '1.0.0'); add('@x/homebridge-b', '1.0.0'); add('homebridge-mine', '0.1.0', 'file:local/x.tgz'); add('homebridge-quiet', '1.0.0'); add('left-pad', '1.0.0');
  fs.writeFileSync(`${s}/config.json`, JSON.stringify({ platforms: [{ platform: 'config', plugins: { hideUpdatesFor: ['homebridge-quiet'] } }] }));
  assert.deepEqual(installedIn(s).map((p) => p.name), ['homebridge', 'homebridge-a', '@x/homebridge-b']);
  const w = { now: new Date(2026, 11, 15, 3).getTime(), sent: [], latest: { homebridge: '2.5.1', 'homebridge-a': '1.1.0', '@x/homebridge-b': '1.0.1-beta.1' } };
  const u = new Updates({ storage: s, store: new Store(dir()), now: () => w.now, latest: async (n) => w.latest[n], notify: (_, p) => w.sent.push(`${p.title}: ${p.body}`) });
  await u.tick();
  assert.deepEqual(w.sent, [], 'not at night');
  for (const h of [7, 7, 13]) { w.now += h * 3_600_000; await u.tick(); }
  assert.deepEqual(w.sent, ['Update available: Plugin A 1.1.0']);
  w.latest.homebridge = '2.6.0';
  w.now += 7 * 3_600_000; await u.tick();
  assert.deepEqual(w.sent.slice(1), ['Update available: Homebridge 2.6.0']);
});

test('versions are compared as numbers', () => {
  for (const [a, b, yes] of [['1.10.0', '1.9.0', true], ['1.9.0', '1.10.0', false], ['1.0.0', '1.0.0', false], ['2.0.0-beta.1', '1.0.0', false], ['2.0.0', '2.0.0-beta.1', true], [undefined, '1.0.0', false]]) assert.equal(newer(a, b), yes, `${a} ${b}`);
});
