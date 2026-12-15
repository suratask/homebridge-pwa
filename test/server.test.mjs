// Runs the real server against a pretend Homebridge.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const jwt = (username) => `h.${Buffer.from(JSON.stringify({ username, admin: username === 'ann' })).toString('base64url')}.sig`;
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const valid = new Set([jwt('ann'), jwt('bob')]);
let hb, app, base, data;

const call = async (method, url, { user = 'ann', body } = {}) => {
  const res = await fetch(base + url, { method, headers: user ? { authorization: `Bearer ${jwt(user)}` } : {}, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

before(async () => {
  hb = http.createServer((q, s) => {
    if (q.url === '/api/auth/check') s.writeHead(valid.has(q.headers.authorization?.slice(7)) ? 200 : 401).end('{}');
    else s.writeHead(200, { 'content-type': 'application/json' }).end('{}');
  });
  const hbPort = await listen(hb);
  const probe = http.createServer();
  const port = await listen(probe);
  await new Promise((r) => probe.close(r));
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'hbpwa-'));
  fs.writeFileSync(path.join(data, 'config.json'), '{}');
  base = `http://127.0.0.1:${port}`;
  app = spawn(process.execPath, ['server/server.mjs'], { env: { ...process.env, PORT: port, HOST: '127.0.0.1', HOMEBRIDGE_URL: `http://127.0.0.1:${hbPort}`, DATA_DIR: path.join(data, 'app'), HB_STORAGE: data }, stdio: 'inherit' });
  for (let i = 0; i < 50; i++) { try { await fetch(base); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
});
after(() => { app.kill(); hb.close(); });

test('nothing is available without a valid sign-in', async () => {
  for (const [m, u] of [['GET', '/app/layout'], ['GET', '/app/activity'], ['GET', '/app/push'], ['GET', '/app/trends'], ['DELETE', '/app/activity']]) {
    assert.equal((await call(m, u, { user: null })).status, 401);
    assert.equal((await call(m, u, { user: 'mallory' })).status, 401);
  }
});

test('layouts are per person, cleaned, and never overwritten by an old copy', async () => {
  assert.deepEqual((await call('GET', '/app/layout')).body, { rev: 0 });
  const saved = await call('PUT', '/app/layout', { body: { rev: 0, layout: { names: { a: 'Lamp', b: 5 }, hidden: ['x', 3], junk: 1 } } });
  assert.equal(saved.body.rev, 1);
  assert.deepEqual(saved.body.layout, { names: { a: 'Lamp' }, rooms: {}, renamedRooms: {}, roomOrder: [], order: [], hidden: ['x'], favorites: [] });
  const stale = await call('PUT', '/app/layout', { body: { rev: 0, layout: {} } });
  assert.equal(stale.status, 409);
  assert.deepEqual((await call('GET', '/app/layout')).body, saved.body);
  assert.deepEqual((await call('GET', '/app/layout', { user: 'bob' })).body, { rev: 0 });
});

test('only administrators can clear activity', async () => {
  assert.equal((await call('DELETE', '/app/activity', { user: 'bob' })).status, 403);
  assert.equal((await call('GET', '/app/activity', { user: 'bob' })).status, 200);
  assert.equal((await call('DELETE', '/app/activity')).status, 200);
});

test('trends answer for the known ranges only', async () => {
  for (const r of ['day', 'week', 'month']) assert.deepEqual((await call('GET', `/app/trends?range=${r}`)).body.series, []);
  for (const r of ['year', 'constructor', '']) assert.equal((await call('GET', `/app/trends?range=${r}`)).status, 400);
});

test('bad requests are refused', async () => {
  assert.equal((await call('PUT', '/app/push', { body: { subscription: { endpoint: 'https://127.0.0.1/', keys: {} } } })).status, 400);
  assert.equal((await call('GET', '/app/nothing')).status, 404);
  const res = await fetch(`${base}/app/layout`, { method: 'PUT', headers: { authorization: `Bearer ${jwt('ann')}` }, body: '{oops' });
  assert.equal(res.status, 400);
});

test('data files are private to the user running the app', () => {
  assert.equal(fs.statSync(path.join(data, 'app')).mode & 0o777, 0o700);
  for (const f of fs.readdirSync(path.join(data, 'app'))) assert.equal(fs.statSync(path.join(data, 'app', f)).mode & 0o777, 0o600, f);
});

test('the app and its API are still served', async () => {
  assert.match(await (await fetch(base)).text(), /<div id="app">/);
  assert.equal((await fetch(`${base}/push-sw.js`)).headers.get('cache-control'), 'no-cache');
  assert.equal((await fetch(`${base}/api/anything`)).status, 200);
});
