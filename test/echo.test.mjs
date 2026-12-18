// Passing timers, music and announcements through to the Echo Show plugin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path';
import { echoRoute } from '../server/echo.mjs';

test('asks the plugin with its key, passes its answers and its refusals on', async () => {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'hb-echo-'));
  await assert.rejects(echoRoute(storage, 'GET /app/echo/alerts'), (e) => e.status === 404 && /Timers, music and announcements/.test(e.message));
  const seen = [];
  const plugin = http.createServer((req, res) => {
    const parts = []; req.on('data', (d) => parts.push(d));
    req.on('end', () => {
      seen.push([req.method, req.url, req.headers.authorization, Buffer.concat(parts).toString()]);
      if (req.url === '/announce') { res.writeHead(400); return res.end(JSON.stringify({ message: 'Choose at least one Echo.' })); }
      res.writeHead(200); res.end(JSON.stringify({ items: [{ id: 't1' }], now: 1 }));
    });
  });
  await new Promise((r) => plugin.listen(0, '127.0.0.1', r));
  try {
    fs.writeFileSync(path.join(storage, 'echo-show-local.json'), JSON.stringify({ port: plugin.address().port, key: 'k1' }));
    assert.deepEqual(await echoRoute(storage, 'GET /app/echo/alerts'), { items: [{ id: 't1' }], now: 1 });
    await echoRoute(storage, 'POST /app/echo/alerts/cancel', { id: 't1', extra: 'dropped' });
    await echoRoute(storage, 'POST /app/echo/alerts/timer', { echo: 'Kitchen Echo', minutes: 10, label: 'pasta', extra: 'dropped' });
    await echoRoute(storage, 'POST /app/echo/alerts/add', { id: 't1', minutes: 5 });
    await echoRoute(storage, 'POST /app/echo/shopping/check', { id: 'i1', done: true, extra: 'dropped' });
    await echoRoute(storage, 'GET /app/echo/reminders');
    await echoRoute(storage, 'POST /app/echo/reminders/done', { id: 'r1', extra: 'dropped' });
    await echoRoute(storage, 'POST /app/echo/reminders/add', { echo: 'Office Echo', label: 'bins', at: 5, extra: 'dropped' });
    await echoRoute(storage, 'GET /app/echo/alarms');
    await echoRoute(storage, 'POST /app/echo/alarms/change', { id: 'a1', on: false, extra: 'dropped' });
    await assert.rejects(echoRoute(storage, 'POST /app/echo/announce', { message: 'Hi', echos: [] }), (e) => e.status === 400 && e.message === 'Choose at least one Echo.');
    assert.equal(await echoRoute(storage, 'GET /app/echo/other'), undefined);
    assert.deepEqual(seen.map((s) => s.slice(0, 3)), [['GET', '/alerts', 'Bearer k1'], ['POST', '/alerts/cancel', 'Bearer k1'], ['POST', '/alerts/timer', 'Bearer k1'], ['POST', '/alerts/add', 'Bearer k1'], ['POST', '/lists/shopping/check', 'Bearer k1'], ['GET', '/reminders', 'Bearer k1'], ['POST', '/reminders/done', 'Bearer k1'], ['POST', '/reminders/add', 'Bearer k1'], ['GET', '/alarms', 'Bearer k1'], ['POST', '/alarms/change', 'Bearer k1'], ['POST', '/announce', 'Bearer k1']]);
    assert.equal(seen[9][3], JSON.stringify({ id: 'a1', on: false }));
    assert.equal(seen[1][3], JSON.stringify({ id: 't1' }));
    assert.equal(seen[2][3], JSON.stringify({ echo: 'Kitchen Echo', minutes: 10, label: 'pasta' }));
    assert.equal(seen[3][3], JSON.stringify({ id: 't1', minutes: 5 }));
    assert.equal(seen[6][3], JSON.stringify({ id: 'r1' }));
    assert.equal(seen[7][3], JSON.stringify({ echo: 'Office Echo', label: 'bins', at: 5 }));
    assert.equal(seen[4][3], JSON.stringify({ id: 'i1', done: true }));
  } finally { plugin.close(); }
  // The plugin has stopped: a plain message, not a crash.
  await assert.rejects(echoRoute(storage, 'GET /app/echo/playing'), (e) => e.status === 502 && /not running/.test(e.message));
});
