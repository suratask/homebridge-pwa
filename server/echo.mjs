// Alexa timers and alarms, what the Echos are playing, and announcements, from the Echo Show plugin.
// The plugin opens a small door on this computer and writes its port and key next to the Homebridge settings.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const TIMEOUT = 25_000;

const fail = (status, message) => Object.assign(new Error(message), { status });

/** The plugin's door, or null when the plugin isn't installed or the feature is off. */
export function door(storage) {
  if (!storage) return null;
  try {
    const d = JSON.parse(fs.readFileSync(path.join(storage, 'echo-show-local.json'), 'utf8'));
    return Number.isInteger(d.port) && typeof d.key === 'string' ? d : null;
  } catch { return null; }
}

/** Asks the plugin. Its own messages (Amazon didn't answer, the sign-in ended) are passed on as they are. */
export function ask(storage, method, route, body) {
  const d = door(storage);
  if (!d) return Promise.reject(fail(404, 'Turn on "Timers, music and announcements" in the Echo Show plugin settings.'));
  const data = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: d.port, path: route, method, timeout: TIMEOUT,
      headers: { authorization: `Bearer ${d.key}`, ...(data && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }) } }, (res) => {
      const parts = [];
      res.on('data', (x) => parts.push(x));
      res.on('end', () => {
        let json = {};
        try { json = JSON.parse(Buffer.concat(parts).toString() || '{}'); } catch { /* keep empty */ }
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(json);
        else reject(fail(res.statusCode === 401 ? 502 : res.statusCode, json.message ?? 'The Echo plugin could not do this.'));
      });
    });
    req.on('timeout', () => req.destroy(fail(504, 'Amazon did not answer. Try again in a moment.')));
    req.on('error', (e) => reject(e.status ? e : fail(502, 'The Echo plugin is not running. Restart its bridge in Homebridge.')));
    req.end(data);
  });
}

/** The routes under /app/echo/, answered with the plugin's reply. */
export async function echoRoute(storage, route, body) {
  switch (route) {
    case 'GET /app/echo/echos': return ask(storage, 'GET', '/echos');
    case 'GET /app/echo/alerts': return ask(storage, 'GET', '/alerts');
    case 'POST /app/echo/alerts/cancel': return ask(storage, 'POST', '/alerts/cancel', { id: String(body?.id ?? '') });
    case 'POST /app/echo/alerts/timer': return ask(storage, 'POST', '/alerts/timer', { echo: body?.echo, minutes: body?.minutes, label: body?.label });
    case 'GET /app/echo/alarms': return ask(storage, 'GET', '/alarms');
    case 'POST /app/echo/alarms/change': return ask(storage, 'POST', '/alarms/change', { id: String(body?.id ?? ''), on: body?.on, time: body?.time });
    case 'POST /app/echo/alerts/add': return ask(storage, 'POST', '/alerts/add', { id: String(body?.id ?? ''), minutes: body?.minutes });
    case 'GET /app/echo/shopping': return ask(storage, 'GET', '/lists/shopping');
    case 'POST /app/echo/shopping/add': return ask(storage, 'POST', '/lists/shopping/add', { value: body?.value });
    case 'POST /app/echo/shopping/check': return ask(storage, 'POST', '/lists/shopping/check', { id: body?.id, done: body?.done });
    case 'GET /app/echo/reminders': return ask(storage, 'GET', '/reminders');
    case 'POST /app/echo/reminders/add': return ask(storage, 'POST', '/reminders/add', { echo: body?.echo, label: body?.label, at: body?.at });
    case 'POST /app/echo/reminders/done': return ask(storage, 'POST', '/reminders/done', { id: String(body?.id ?? '') });
    case 'GET /app/echo/playing': return ask(storage, 'GET', '/playing');
    case 'POST /app/echo/playing': return ask(storage, 'POST', '/playing', { echo: body?.echo, command: body?.command });
    case 'POST /app/echo/announce': return ask(storage, 'POST', '/announce', { message: body?.message, echos: body?.echos });
    default: return undefined;
  }
}
