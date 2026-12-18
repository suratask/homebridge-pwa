// The app's own features, under /app/: shared layout, activity and notifications.
// Every request must carry a Homebridge sign-in, which is checked with the Homebridge UI.
import crypto from 'node:crypto';
import { RANGES } from './trends.mjs';
import { createKeys, send, validSubscription } from './push.mjs';
import { validTime, validZone } from './night.mjs';
import { loadSettings, saveSettings, validPlugin } from './settings.mjs';
import { picture } from './camera.mjs';
import { cleanActivity, cleanApp, explain } from './apns.mjs';
import { echoRoute } from './echo.mjs';

const MAX_BODY = 256 * 1024;
const MAX_PHONES = 20;
const CHECK_AGAIN = 60_000;
const SUBJECT = 'https://github.com/suratask/homebridge-pwa';

const readBody = (req) => new Promise((resolve, reject) => {
  let size = 0;
  const parts = [];
  req.on('data', (d) => {
    size += d.length;
    if (size > MAX_BODY) { reject(Object.assign(new Error('Too large'), { status: 413 })); req.destroy(); } else parts.push(d);
  });
  req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString() || '{}')); } catch { reject(Object.assign(new Error('Not valid JSON'), { status: 400 })); } });
  req.on('error', reject);
});

const strings = (v, max = 2000) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, max) : []);
const map = (v) => Object.fromEntries(Object.entries(v && typeof v === 'object' && !Array.isArray(v) ? v : {}).filter(([, x]) => typeof x === 'string').slice(0, 2000));

/** Keeps only the known parts of a layout. */
export const cleanLayout = (l = {}) => ({
  names: map(l.names), rooms: map(l.rooms), renamedRooms: map(l.renamedRooms),
  roomOrder: strings(l.roomOrder), order: strings(l.order), hidden: strings(l.hidden), favorites: strings(l.favorites), nightSkip: strings(l.nightSkip)
});

export const cleanPrefs = (p = {}) => ({
  garage: p.garage !== false, battery: p.battery !== false, plugins: p.plugins !== false,
  garageMinutes: [5, 10, 15, 30, 60].includes(p.garageMinutes) ? p.garageMinutes : 10,
  updates: p.updates !== false, live: p.live !== false,
  night: p.night === true && validZone(p.timeZone), nightTime: validTime(p.nightTime) ? p.nightTime : '22:30', timeZone: validZone(p.timeZone) ? p.timeZone : 'UTC'
});

export class AppApi {
  constructor({ store, verify, post, ui, storage, apns }) {
    Object.assign(this, { store, verify, post, ui, storage, apns });
    this.sessions = new Map(); // hash of token → { user, admin, until }
    this.phones = store.read('phones.json', []);
    this.vapid = store.read('push-keys.json', null);
    if (!this.vapid) { this.vapid = createKeys(); store.write('push-keys.json', this.vapid); }
    this.watcher = null;
    this.night = null;
  }

  /** The signed-in person as { user, admin }, or null. */
  async person(req) {
    const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token) return null;
    const key = crypto.createHash('sha256').update(token).digest('hex');
    const known = this.sessions.get(key);
    if (known && known.until > Date.now()) return known;
    this.sessions.delete(key);
    if (!(await this.verify(token))) return null;
    // Homebridge has just confirmed the token, so what it says can be trusted.
    let user, admin;
    try { ({ username: user, admin } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())); } catch { return null; }
    if (typeof user !== 'string' || !user) return null;
    if (this.sessions.size > 200) this.sessions.clear();
    const session = { user, admin: admin === true, until: Date.now() + CHECK_AGAIN };
    this.sessions.set(key, session);
    return session;
  }

  /** Sends to every phone for which `wants(prefs, id)` is true. */
  async notify(wants, payload) {
    const to = this.phones.filter((p) => wants(p.prefs, p.id));
    await Promise.all(to.map(async (p) => {
      // The internet connection may be down for a moment, so try a few times.
      for (const wait of [0, 30_000, 120_000]) {
        if (wait) await new Promise((r) => setTimeout(r, wait));
        if (await this.sendTo(p, payload) !== 'failed') return;
      }
    }));
  }

  async sendTo(phone, payload) {
    const result = phone.app ? (await this.apns.alert(phone.app, payload)).result : await send(phone.subscription, payload, this.vapid, SUBJECT, this.post);
    if (result === 'gone') this.savePhones(this.phones.filter((p) => p.id !== phone.id));
    return result;
  }

  changePhone(id, change) { this.savePhones(this.phones.map((p) => (p.id === id ? { ...p, ...change } : p))); }

  savePhones(list) { this.phones = list; this.store.write('phones.json', list); }

  async handle(req, res) {
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(body));
    };
    try {
      let person;
      try { person = await this.person(req); } catch { return reply(502, { message: "Can't reach Homebridge." }); }
      if (!person) return reply(401, { message: 'Sign in first.' });
      const { user, admin } = person;
      const ui = (method, path, data) => this.ui(req.headers.authorization, method, path, data);
      const query = (name) => new URL(req.url, 'http://x').searchParams.get(name) ?? '';
      const route = `${req.method} ${req.url.split('?')[0]}`;
      const body = req.method === 'GET' ? null : await readBody(req);
      if (route.includes(' /app/echo/')) {
        const answer = await echoRoute(this.storage, route, body);
        return answer === undefined ? reply(404, { message: 'Not found' }) : reply(200, answer);
      }
      switch (route) {
        case 'GET /app/layout': return reply(200, this.store.read('layouts.json', {})[user] ?? { rev: 0 });
        case 'PUT /app/layout': {
          const all = this.store.read('layouts.json', {});
          const current = all[user] ?? { rev: 0 };
          // Someone else saved in the meantime: send theirs back instead of losing it.
          if (body.rev !== current.rev) return reply(409, current);
          // A device that still has an older version of the app doesn't know about the night check.
          const saved = { rev: current.rev + 1, layout: cleanLayout({ nightSkip: current.layout?.nightSkip, ...body.layout }) };
          Object.defineProperty(all, user, { value: saved, enumerable: true, configurable: true, writable: true });
          this.store.write('layouts.json', all);
          return reply(200, saved);
        }
        case 'GET /app/activity': return reply(200, { events: (this.watcher?.events ?? []).slice(-1000).reverse(), problem: this.watcher ? this.watcher.problem : 'Activity is turned off on this server.' });
        case 'GET /app/trends': {
          const range = new URL(req.url, 'http://x').searchParams.get('range') ?? 'day';
          if (!Object.hasOwn(RANGES, range)) return reply(400, { message: 'Unknown range.' });
          return reply(200, { ...(this.watcher?.trends.series(range) ?? { series: [] }), problem: this.watcher ? this.watcher.problem : 'Trends are turned off on this server.' });
        }
        case 'DELETE /app/activity':
          if (!admin) return reply(403, { message: 'Only a Homebridge administrator can clear activity.' });
          this.watcher?.clear(); return reply(200, {});
        case 'GET /app/night': return reply(200, { unseen: this.night ? await this.night.unseen(user) : [] });
        case 'PUT /app/night': this.night?.save(user, body.items); return reply(200, {});
        case 'GET /app/settings': case 'PUT /app/settings': {
          if (!admin) return reply(403, { message: 'Only a Homebridge administrator can change plugin settings.' });
          const plugin = body ? body.plugin : query('plugin');
          if (!validPlugin(plugin)) return reply(400, { message: 'Unknown plugin.' });
          if (body) { await saveSettings(ui, plugin, body.changes); return reply(200, {}); }
          const { state, fields = [], elsewhere = [] } = await loadSettings(ui, plugin);
          return reply(200, { state, fields, elsewhere });
        }
        case 'GET /app/camera': {
          if (!this.storage) return reply(404, { message: 'Camera pictures are turned off on this server.' });
          const image = await picture(this.storage, await ui('GET', '/api/accessories'), query('id'));
          res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': image.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
          return res.end(image);
        }
        case 'GET /app/push': return reply(200, { publicKey: this.vapid.publicKey, available: !!this.watcher, apple: { ready: !!this.apns?.ready, admin } });
        case 'PUT /app/push': {
          if (!validSubscription(body.subscription)) return reply(400, { message: "This browser's notification service isn't supported." });
          const { endpoint, keys: { p256dh, auth } } = body.subscription;
          const id = crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 16);
          const others = this.phones.filter((p) => p.id !== id);
          if (others.length >= MAX_PHONES) return reply(400, { message: 'Too many devices get notifications already.' });
          const phone = { id, user, subscription: { endpoint, keys: { p256dh, auth } }, prefs: cleanPrefs(body.prefs) };
          this.savePhones([...others, phone]);
          if (body.test) {
            const result = await this.sendTo(phone, { title: 'Notifications are on', body: 'This is a test from Homebridge.', tag: 'test', url: '/' });
            if (result !== 'ok') return reply(502, { message: "The test notification couldn't be sent." });
          }
          return reply(200, { prefs: phone.prefs });
        }
        case 'PUT /app/push/key': case 'DELETE /app/push/key': {
          if (!admin) return reply(403, { message: 'Only a Homebridge administrator can change the Apple key.' });
          if (req.method === 'DELETE') this.apns.removeKey();
          else if (!this.apns.saveKey(body.id, body.key)) return reply(400, { message: "That isn't an Apple key file. It is called AuthKey_ and ten letters and numbers." });
          return reply(200, { ready: this.apns.ready });
        }
        case 'PUT /app/push/apple': {
          const app = cleanApp(body);
          if (!app) return reply(400, { message: "The app's notification address isn't valid." });
          const id = crypto.createHash('sha256').update(app.token).digest('hex').slice(0, 16);
          const old = this.phones.find((p) => p.id === id);
          const others = this.phones.filter((p) => p.id !== id);
          if (others.length >= MAX_PHONES) return reply(400, { message: 'Too many devices get notifications already.' });
          const phone = { id, user, app, prefs: cleanPrefs(body.prefs), activity: old?.activity ?? null };
          this.savePhones([...others, phone]);
          if (body.test) {
            const { result, reason } = await this.apns.alert(app, { title: 'Notifications are on', body: 'This is a test from Homebridge.', tag: 'test', url: '/#/home' });
            if (result === 'gone') this.savePhones(this.phones.filter((p) => p.id !== id));
            if (result !== 'ok') return reply(502, { message: explain(reason) });
          }
          return reply(200, { prefs: phone.prefs });
        }
        case 'PUT /app/push/apple/live': {
          const phone = this.phones.find((p) => p.app && p.app.token === body.token && p.user === user);
          if (!phone) return reply(404, { message: "This device doesn't get notifications." });
          const activity = cleanActivity(body.activity);
          // The same one again, for example after the app restarted.
          if (activity?.token !== phone.activity?.token) this.changePhone(phone.id, { activity });
          return reply(200, {});
        }
        case 'DELETE /app/push/apple': this.savePhones(this.phones.filter((p) => !(p.app && p.app.token === body.token))); return reply(200, {});
        case 'DELETE /app/push':
          if (typeof body.endpoint !== 'string') return reply(400, { message: 'Which device?' });
          this.savePhones(this.phones.filter((p) => p.subscription?.endpoint !== body.endpoint)); return reply(200, {});
        default: return reply(404, { message: 'Not found' });
      }
    } catch (e) {
      if (!e.status) console.error(`App request failed: ${e.message}`);
      if (!res.headersSent) reply(e.status ?? 500, { message: e.status ? e.message : 'Something went wrong on the server.' });
    }
  }
}
