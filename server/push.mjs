// Web Push: message encryption (RFC 8291, aes128gcm) and server identification (RFC 8292, VAPID).
import crypto from 'node:crypto';

const b64 = (b) => Buffer.from(b).toString('base64url');
const raw = (s) => Buffer.from(s, 'base64url');

// Only the push services of browser makers, so a subscription can't point this server somewhere else.
const SERVICES = [/^([\w-]+\.)*push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^([\w-]+\.)*push\.services\.mozilla\.com$/, /^([\w-]+\.)*notify\.windows\.com$/];

export function validSubscription(s) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === 'https:' && !u.port && !u.username && s.endpoint.length < 1000 && SERVICES.some((r) => r.test(u.hostname))
      && raw(s.keys.p256dh).length === 65 && raw(s.keys.auth).length === 16;
  } catch { return false; }
}

export function createKeys() {
  const e = crypto.createECDH('prime256v1');
  e.generateKeys();
  // Private keys can come out shorter than 32 bytes; the format needs all 32.
  const d = e.getPrivateKey();
  return { publicKey: b64(e.getPublicKey()), privateKey: b64(Buffer.concat([Buffer.alloc(32 - d.length), d])) };
}

const hkdf = (ikm, salt, info, length) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length));

/** `test` fixes the random parts, to compare with the example in RFC 8291. */
export function encrypt(keys, message, test = {}) {
  const theirs = raw(keys.p256dh);
  const ecdh = crypto.createECDH('prime256v1');
  if (test.privateKey) ecdh.setPrivateKey(raw(test.privateKey)); else ecdh.generateKeys();
  const ours = ecdh.getPublicKey();
  const salt = test.salt ? raw(test.salt) : crypto.randomBytes(16);
  const ikm = hkdf(ecdh.computeSecret(theirs), raw(keys.auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]), 32);
  const key = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', key, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(message), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const head = Buffer.alloc(21);
  salt.copy(head);
  head.writeUInt32BE(4096, 16);
  head[20] = ours.length;
  return Buffer.concat([head, ours, body]);
}

export function vapidHeader(endpoint, vapid, subject, now = Date.now()) {
  const pub = raw(vapid.publicKey);
  const key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: vapid.privateKey, x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } });
  const part = (o) => b64(JSON.stringify(o));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const signature = crypto.sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${unsigned}.${b64(signature)}, k=${vapid.publicKey}`;
}

/** Returns 'ok', 'gone' if the phone no longer accepts messages, or 'failed'. */
export async function send(subscription, payload, vapid, subject, post = fetch) {
  try {
    const res = await post(subscription.endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: vapidHeader(subscription.endpoint, vapid, subject),
        'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high'
      },
      body: encrypt(subscription.keys, JSON.stringify(payload))
    });
    if (res.status === 404 || res.status === 410) return 'gone';
    if (!res.ok) console.error(`Push service answered ${res.status}`);
    return res.ok ? 'ok' : 'failed';
  } catch (e) {
    console.error(`Couldn't reach the push service (${e.name})`);
    return 'failed';
  }
}
