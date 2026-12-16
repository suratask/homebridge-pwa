// Notifications for the iPhone app, sent through Apple's push service (APNs).
// They need a key from the developer account that signed the app. It is kept in the data folder and never sent back.
import crypto from 'node:crypto';
import http2 from 'node:http2';

const HOSTS = { production: 'https://api.push.apple.com', sandbox: 'https://api.sandbox.push.apple.com' };
const KEY_FILE = 'apple-key.json';
const TOKEN_FOR = 45 * 60_000; // Apple wants a new one at most every 20 minutes and at least every hour
const IDLE = 60_000;

const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const isToken = (t) => typeof t === 'string' && /^[0-9a-f]{32,512}$/.test(t);

/** What an app says about itself, or null if it isn't right. */
export function cleanApp(a) {
  if (!isToken(a?.token) || !/^[A-Z0-9]{10}$/.test(a.team ?? '') || !/^[A-Za-z0-9.-]{3,150}$/.test(a.topic ?? '')) return null;
  return { token: a.token, team: a.team, topic: a.topic, sandbox: a.sandbox === true, ...(isToken(a.startToken) && { startToken: a.startToken }) };
}

/** A Lock Screen activity that is showing, or null. */
export function cleanActivity(a, now = Date.now()) {
  if (!isToken(a?.token)) return null;
  const since = Number.isFinite(a.since) && a.since > 0 && a.since <= now ? a.since : now;
  return { token: a.token, since, at: now };
}

/** Apple's own format: an EC key on the P-256 curve. */
function parseKey(id, key) {
  if (!/^[A-Z0-9]{10}$/.test(id ?? '') || typeof key !== 'string' || key.length > 2000) return null;
  try {
    const k = crypto.createPrivateKey(key);
    return k.asymmetricKeyType === 'ec' && k.asymmetricKeyDetails.namedCurve === 'prime256v1' ? k : null;
  } catch { return null; }
}

export class Apns {
  /** `hosts` is only replaced in tests. */
  constructor({ store, hosts = HOSTS, now = Date.now }) {
    Object.assign(this, { store, hosts, now });
    this.sessions = new Map();
    this.tokens = new Map(); // team → { text, at }
    this.load();
  }

  load() {
    const saved = this.store.read(KEY_FILE, null);
    this.key = saved && parseKey(saved.id, saved.key);
    this.keyId = this.key ? saved.id : null;
    this.tokens.clear();
  }

  get ready() { return !!this.key; }

  saveKey(id, key) {
    if (!parseKey(id, key)) return false;
    this.store.write(KEY_FILE, { id, key });
    this.load();
    return true;
  }

  removeKey() { this.store.write(KEY_FILE, null); this.load(); }

  token(team) {
    const known = this.tokens.get(team);
    if (known && this.now() - known.at < TOKEN_FOR) return known.text;
    const unsigned = `${part({ alg: 'ES256', kid: this.keyId })}.${part({ iss: team, iat: Math.floor(this.now() / 1000) })}`;
    const text = `${unsigned}.${crypto.sign('sha256', Buffer.from(unsigned), { key: this.key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
    this.tokens.set(team, { text, at: this.now() });
    return text;
  }

  session(origin) {
    const known = this.sessions.get(origin);
    if (known && !known.closed && !known.destroyed) return known;
    const s = http2.connect(origin);
    const drop = () => { if (this.sessions.get(origin) === s) this.sessions.delete(origin); };
    s.on('error', drop).on('close', drop).on('goaway', () => { drop(); s.close(); });
    s.setTimeout(IDLE, () => s.close());
    this.sessions.set(origin, s);
    return s;
  }

  close() { for (const s of this.sessions.values()) s.close(); this.sessions.clear(); }

  request(origin, headers, body) {
    return new Promise((resolve, reject) => {
      const session = this.session(origin);
      const fail = (e) => { clearTimeout(timer); reject(e); };
      const r = session.request(headers);
      const timer = setTimeout(() => { r.close(); session.destroy(); reject(new Error('timeout')); }, 15_000);
      let status = 0, text = '';
      r.on('response', (h) => { status = h[':status']; }).on('error', fail);
      r.setEncoding('utf8').on('data', (d) => { text += d; });
      r.on('close', () => { clearTimeout(timer); if (status) resolve({ status, text }); else reject(new Error('closed')); });
      r.end(body);
    });
  }

  /** Returns { result: 'ok' | 'gone' | 'failed', reason }. 'gone' means this address will never work again. */
  async post(app, token, { type, topic = app.topic, priority = 10, keep = 0, collapse }, payload) {
    if (!this.key) return { result: 'failed', reason: 'NoKey' };
    try {
      const { status, text } = await this.request(app.sandbox ? this.hosts.sandbox : this.hosts.production, {
        ':method': 'POST', ':path': `/3/device/${token}`, authorization: `bearer ${this.token(app.team)}`,
        'apns-topic': topic, 'apns-push-type': type, 'apns-priority': String(priority),
        'apns-expiration': String(keep ? Math.floor(this.now() / 1000) + keep : 0),
        ...(collapse && { 'apns-collapse-id': collapse.slice(0, 64) })
      }, JSON.stringify(payload));
      if (status === 200) return { result: 'ok' };
      let reason = '';
      try { reason = JSON.parse(text).reason ?? ''; } catch { /* no reason given */ }
      if (reason === 'ExpiredProviderToken') this.tokens.clear();
      console.error(`Apple's push service answered ${status} ${reason}`);
      return { result: status === 410 || ['BadDeviceToken', 'DeviceTokenNotForTopic'].includes(reason) ? 'gone' : 'failed', reason };
    } catch (e) {
      console.error(`Couldn't reach Apple's push service (${e.message})`);
      return { result: 'failed', reason: 'Offline' };
    }
  }

  alert(app, { title, body, tag, url }) {
    return this.post(app, app.token, { type: 'alert', keep: tag === 'garage' ? 3600 : 86_400, collapse: tag }, {
      aps: { alert: { title, body }, sound: 'default', 'thread-id': tag, ...(tag === 'garage' && { category: 'garage' }) }, url
    });
  }

  live(app, token, aps, priority = 10) {
    return this.post(app, token, { type: 'liveactivity', topic: `${app.topic}.push-type.liveactivity`, priority, keep: 600 }, { aps: { timestamp: Math.floor(this.now() / 1000), ...aps } });
  }
}

/** Why a test didn't arrive, in plain words. */
export const explain = (reason) => ({
  NoKey: 'Add the Apple key first.',
  Offline: "The server can't reach Apple right now.",
  InvalidProviderToken: "Apple didn't accept the key. It must come from the same developer account as the app.",
  TopicDisallowed: "This key isn't allowed to send to this app.",
  BadEnvironmentKeyInToken: 'This key is for the other Apple environment. Make one for Sandbox & Production.',
  BadDeviceToken: "Apple doesn't know this device. Turn notifications off and on again."
}[reason] ?? `Apple didn't accept the notification${reason ? ` (${reason})` : ''}.`);
