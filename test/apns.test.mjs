import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';
import os from 'node:os';
import path from 'node:path';
import { Apns, cleanActivity, cleanApp } from '../server/apns.mjs';
import { AppApi, cleanPrefs } from '../server/app-api.mjs';
import { Live } from '../server/live.mjs';
import { Store } from '../server/store.mjs';

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'apns-'));
const pair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' });
const app = { token: 'ab'.repeat(32), team: 'TEAM123456', topic: 'com.example.App', sandbox: false, startToken: 'cd'.repeat(40) };

test('only an Apple key is accepted, and it is kept privately', () => {
  const store = new Store(dir()), a = new Apns({ store });
  assert.equal(a.ready, false);
  assert.equal(a.saveKey('KEY1234567', 'nonsense'), false);
  assert.equal(a.saveKey('short', pem), false);
  assert.equal(a.saveKey('KEY1234567', crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' })), false);
  assert.equal(a.saveKey('KEY1234567', pem), true);
  assert.equal(new Apns({ store }).ready, true);
  assert.equal(fs.statSync(store.file('apple-key.json')).mode & 0o777, 0o600);
  a.removeKey();
  assert.equal(a.ready, false);
});

test('messages reach Apple with a valid signature, and its answers are understood', async () => {
  const got = [];
  let answer = [200, {}];
  const server = http2.createServer();
  server.on('stream', (s, h) => { let b = ''; s.on('data', (d) => { b += d; }).on('end', () => { got.push({ h, b: JSON.parse(b) }); s.respond({ ':status': answer[0] }); s.end(JSON.stringify(answer[1])); }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const a = new Apns({ store: new Store(dir()), hosts: { production: url, sandbox: url } });
  const garage = { title: 'Garage is still open', body: 'x', tag: 'garage', url: '/#/home' };
  assert.deepEqual(await a.alert(app, garage), { result: 'failed', reason: 'NoKey' });
  a.saveKey('KEY1234567', pem);
  assert.equal((await a.alert(app, garage)).result, 'ok');
  const { h, b } = got[0];
  assert.equal(h[':path'], `/3/device/${app.token}`);
  assert.equal(h['apns-topic'], app.topic);
  assert.equal(h['apns-push-type'], 'alert');
  assert.equal(b.aps.category, 'garage');
  const [head, claims, sig] = h.authorization.replace('bearer ', '').split('.');
  assert.equal(JSON.parse(Buffer.from(head, 'base64url')).kid, 'KEY1234567');
  assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).iss, app.team);
  assert.ok(crypto.verify('sha256', Buffer.from(`${head}.${claims}`), { key: pair.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  answer = [410, { reason: 'Unregistered' }];
  assert.equal((await a.alert(app, garage)).result, 'gone');
  answer = [400, { reason: 'BadDeviceToken' }];
  assert.equal((await a.alert(app, garage)).result, 'gone');
  answer = [403, { reason: 'InvalidProviderToken' }];
  assert.deepEqual(await a.alert(app, garage), { result: 'failed', reason: 'InvalidProviderToken' });
  assert.equal(got[3].h.authorization, h.authorization, 'the signature is used again');
  a.close(); server.close();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(await a.alert(app, garage), { result: 'failed', reason: 'Offline' });
});

test('what an app sends is checked', () => {
  assert.deepEqual(cleanApp(app), app);
  for (const bad of [{ token: '../x' }, { team: 'x' }, { topic: 'a b' }]) assert.equal(cleanApp({ ...app, ...bad }), null);
  assert.equal(cleanActivity({ token: 'x' }), null);
  assert.equal(cleanActivity({ token: app.token, since: 1e15 }, 5000).since, 5000);
});

/** Calls the API as one person. */
async function call(api, method, url, body) {
  const req = { method, url, headers: {}, on(e, f) { if (e === 'data' && body) f(Buffer.from(JSON.stringify(body))); if (e === 'end') f(); return this; } };
  let status, text;
  await api.handle(req, { writeHead(s) { status = s; }, end(t) { text = t; } });
  return { status, body: JSON.parse(text) };
}

test('the key stays with administrators, and devices come and go', async () => {
  const sent = [];
  const store = new Store(dir()), apns = new Apns({ store });
  apns.alert = async (a, p) => { sent.push(p.title); return { result: 'ok' }; };
  const api = new AppApi({ store, apns, verify: async () => true });
  let person = { user: 'ann', admin: false };
  api.person = async () => person;
  assert.equal((await call(api, 'PUT', '/app/push/key', { id: 'KEY1234567', key: pem })).status, 403);
  person = { user: 'ann', admin: true };
  assert.equal((await call(api, 'PUT', '/app/push/key', { id: 'KEY1234567', key: 'x' })).status, 400);
  assert.equal((await call(api, 'PUT', '/app/push/key', { id: 'KEY1234567', key: pem })).status, 200);
  const state = await call(api, 'GET', '/app/push');
  assert.deepEqual(state.body.apple, { ready: true, admin: true });
  assert.ok(!JSON.stringify(state.body).includes('PRIVATE'));
  assert.equal((await call(api, 'PUT', '/app/push/apple', { ...app, prefs: { garageMinutes: 15 }, test: true })).body.prefs.garageMinutes, 15);
  await api.notify((p) => p.garage, { title: 'Open', tag: 'garage' });
  assert.deepEqual(sent, ['Notifications are on', 'Open']);
  assert.equal((await call(api, 'PUT', '/app/push/apple/live', { token: app.token, activity: { token: 'ef'.repeat(32), since: 5 } })).status, 200);
  await call(api, 'PUT', '/app/push/apple', { ...app, prefs: {} });
  assert.equal(api.phones[0].activity.since, 5, 'changing settings keeps the Lock Screen activity');
  person = { user: 'bob', admin: false };
  assert.equal((await call(api, 'PUT', '/app/push/apple/live', { token: app.token, activity: null })).status, 404);
  assert.equal((await call(api, 'DELETE', '/app/push', {})).status, 400);
  assert.equal(api.phones.length, 1);
  await call(api, 'DELETE', '/app/push/apple', { token: app.token });
  assert.equal(api.phones.length, 0);
});

function liveSetup() {
  const w = { now: 1_800_000_000_000, sent: [], result: 'ok' };
  w.store = new Store(dir());
  w.api = { phones: [{ id: 'a', app, prefs: cleanPrefs(), activity: null }], changePhone(id, c) { this.phones = this.phones.map((p) => (p.id === id ? { ...p, ...c } : p)); } };
  w.watcher = { doorStates: new Map() };
  w.make = () => new Live({ store: w.store, api: w.api, watcher: w.watcher, now: () => w.now, apns: { live: async (_, token, aps) => { w.sent.push(`${aps.event} ${token.slice(0, 2)}`); w.last = aps; return { result: w.result }; } } });
  w.live = w.make();
  w.step = async (open, s = 15) => { w.now += s * 1000; if (open !== null) w.watcher.doorStates.set('g', { name: 'Garage', open, since: w.now - 1000, at: w.now }); await w.live.tick(); };
  w.show = () => w.api.changePhone('a', { activity: cleanActivity({ token: 'ef'.repeat(32), since: w.now }, w.now) });
  return w;
}

test('an opening shows on the Lock Screen once, is refreshed, and ends when the door closes', async () => {
  const w = liveSetup();
  await w.step(false); await w.step(true);
  assert.deepEqual(w.sent, []);
  await w.step(true);
  assert.deepEqual(w.sent, ['start cd']);
  assert.equal(w.last.attributes.name, 'Garage');
  assert.equal(new Date((w.last['content-state'].checked + 978_307_200) * 1000).getTime(), w.now);
  w.show();
  await w.step(true); await w.step(true);
  assert.equal(w.sent.length, 1);
  await w.step(true, 601);
  assert.equal(w.sent[1], 'update ef');
  await w.step(false);
  assert.equal(w.sent[2], 'end ef');
  assert.equal(w.api.phones[0].activity, null);
});

test('a door opened from the phone is not shown twice or ended too early', async () => {
  const w = liveSetup();
  await w.step(false);
  w.show();
  await w.step(false); await w.step(true); await w.step(true);
  assert.deepEqual(w.sent, []);
  await w.step(false);
  assert.deepEqual(w.sent, ['end ef']);
});

test('a restart or an unreadable door is not news', async () => {
  const w = liveSetup();
  await w.step(false); await w.step(true); await w.step(true);
  w.show();
  w.live = w.make();
  w.watcher.doorStates.clear();
  await w.step(null); await w.step(true); await w.step(true);
  assert.deepEqual(w.sent, ['start cd']);
  await w.step(null, 3600);
  assert.equal(w.sent.length, 1);
  w.result = 'failed';
  await w.step(false);
  assert.ok(w.api.phones[0].activity, 'tried again if Apple could not be reached');
  w.result = 'gone';
  await w.step(false);
  assert.equal(w.api.phones[0].activity, null);
});

test('turned off means nothing is started', async () => {
  const w = liveSetup();
  w.api.phones[0].prefs = cleanPrefs({ live: false });
  await w.step(false); await w.step(true); await w.step(true);
  assert.deepEqual(w.sent, []);
});
