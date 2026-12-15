// The app's own features, under /app/: shared layout, activity and notifications.
// Every request must carry a Homebridge sign-in, which is checked with the Homebridge UI.
import crypto from 'node:crypto';
import { RANGES } from './trends.mjs';
import { createKeys, send, validSubscription } from './push.mjs';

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
  roomOrder: strings(l.roomOrder), order: strings(l.order), hidden: strings(l.hidden), favorites: strings(l.favorites)
});

export const cleanPrefs = (p = {}) => ({
  garage: p.garage !== false, battery: p.battery !== false, plugins: p.plugins !== false,
  garageMinutes: [5, 10, 15, 30, 60].includes(p.garageMinutes) ? p.garageMinutes : 10
});

export class AppApi {
  constructor({ store, verify, post }) {
    Object.assign(this, { store, verify, post });
    this.sessions = new Map(); // hash of token → { user, admin, until }
    this.phones = store.read('phones.json', []);
    this.vapid = store.read('push-keys.json', null);
    if (!this.vapid) { this.vapid = createKeys(); store.write('push-keys.json', this.vapid); }
    this.watcher = null;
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
    const result = await send(phone.subscription, payload, this.vapid, SUBJECT, this.post);
    if (result === 'gone') this.savePhones(this.phones.filter((p) => p.id !== phone.id));
    return result;
  }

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
      const route = `${req.method} ${req.url.split('?')[0]}`;
      const body = req.method === 'GET' ? null : await readBody(req);
      switch (route) {
        case 'GET /app/layout': return reply(200, this.store.read('layouts.json', {})[user] ?? { rev: 0 });
        case 'PUT /app/layout': {
          const all = this.store.read('layouts.json', {});
          const current = all[user] ?? { rev: 0 };
          // Someone else saved in the meantime: send theirs back instead of losing it.
          if (body.rev !== current.rev) return reply(409, current);
          const saved = { rev: current.rev + 1, layout: cleanLayout(body.layout) };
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
        case 'GET /app/push': return reply(200, { publicKey: this.vapid.publicKey, available: !!this.watcher });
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
        case 'DELETE /app/push': this.savePhones(this.phones.filter((p) => p.subscription.endpoint !== body.endpoint)); return reply(200, {});
        default: return reply(404, { message: 'Not found' });
      }
    } catch (e) {
      if (!e.status) console.error(`App request failed: ${e.message}`);
      if (!res.headersSent) reply(e.status ?? 500, { message: e.status ? e.message : 'Something went wrong on the server.' });
    }
  }
}
