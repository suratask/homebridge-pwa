import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sensorsIn } from '../server/hap.mjs';
import { Store } from '../server/store.mjs';
import { Trends } from '../server/trends.mjs';
import { Watcher } from '../server/watch.mjs';

const MIN = 60_000;
const store = () => new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'hbpwa-')));
const reading = (value, o = {}) => ({ key: 'k', name: 'Office', kind: 'temperature', device: 'X/2', type: 'TemperatureSensor', value, ...o });

test('one reading every 5 minutes, averaged per point, kept over a restart', () => {
  let now = 1_800_000_000_000;
  const st = store();
  const t = new Trends(st, () => now);
  for (let i = 0; i < 80; i++) { t.add([reading(20 + i / 100)]); now += 15_000; } // 20 minutes
  assert.equal(t.rows.length, 4);
  const again = new Trends(st, () => now).series('day');
  assert.equal(again.series.length, 1);
  assert.equal(again.series[0].points.length, 2);
  assert.equal(again.series[0].low, 20);
  assert.equal(again.series[0].high, 20.6);
  assert.equal(again.series[0].latest, 20.6);
  now += 20 * MIN;
  assert.equal(t.series('day').series[0].latest, null, 'an old reading is not "now"');
});

test('bad readings are skipped and old ones dropped', () => {
  let now = 1_800_000_000_000;
  const st = store();
  st.writeText('trends.jsonl', `${JSON.stringify({ t: now - 40 * 24 * 60 * MIN, v: { k: 1 } })}\nbroken\nnull\n`);
  const t = new Trends(st, () => now);
  assert.equal(t.rows.length, 0);
  t.add([reading(NaN)]);
  assert.equal(t.rows.length, 0);
  t.add([reading(NaN), reading(5, { key: 'j' })]);
  assert.deepEqual(t.rows[0].v, { j: 5 });
});

test('a month of readings stays quick and small', () => {
  let now = 1_800_000_000_000;
  const st = store();
  const rows = [];
  for (let i = 8640; i > 0; i--) rows.push(JSON.stringify({ t: now - i * 5 * MIN, v: { k: 20 + Math.sin(i / 50) } }));
  st.writeText('trends.jsonl', rows.join('\n') + '\n');
  st.write('trend-sensors.json', { k: { name: 'Office', kind: 'temperature' } });
  const t = new Trends(st, () => now);
  const started = performance.now();
  const m = t.series('month').series[0];
  assert.ok(performance.now() - started < 200);
  assert.ok(m.points.length <= 181, String(m.points.length));
});

test('measuring sensors feed trends, never the activity list', async () => {
  let now = 1_800_000_000_000;
  const a = (value) => [{ aid: 2, services: [
    { type: '3E', characteristics: [{ type: '23', iid: 2, value: 'Heater' }] },
    { type: 'BC', characteristics: [{ type: '11', iid: 9, value }] },
    { type: '8D', characteristics: [{ type: '95', iid: 12, value: 1 }, { type: 'C6', iid: 13, value: 9 }] }
  ] }];
  let temp = 18.3;
  const bridge = { id: 'D', name: 'Dreo', port: 1, username: 'AA:BB' };
  const w = new Watcher({ configFile: '', store: store(), notify() {}, now: () => now, hap: {
    loadBridges: () => [bridge], isListening: async () => true, readSensors: async () => sensorsIn(bridge, a(temp)), readValues: async () => new Map([['2.9', temp], ['2.13', 9]])
  } });
  await w.tick();
  temp = 19; now += 5 * MIN;
  await w.tick();
  assert.deepEqual(w.events, []);
  assert.deepEqual(w.trends.series('day').series.map((s) => [s.kind, s.device, s.type, s.latest]).sort(), [['dust', 'AA:BB/2', 'AirQualitySensor', 9], ['temperature', 'AA:BB/2', 'HeaterCooler', 19]]);
});
