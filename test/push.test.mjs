import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createKeys, encrypt, send, validSubscription, vapidHeader } from '../server/push.mjs';

// The worked example in RFC 8291, appendix A.
const keys = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };

test('encryption matches the example in RFC 8291', () => {
  const body = encrypt(keys, 'When I grow up, I want to be a watermelon', { privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' });
  assert.equal(body.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('the server signature can be checked with its public key', () => {
  const vapid = createKeys();
  const [, t, k] = /^vapid t=(.+), k=(.+)$/.exec(vapidHeader('https://web.push.apple.com/abc', vapid, 'https://example.com'));
  assert.equal(k, vapid.publicKey);
  const [h, p, s] = t.split('.');
  const claims = JSON.parse(Buffer.from(p, 'base64url'));
  assert.equal(claims.aud, 'https://web.push.apple.com');
  assert.ok(claims.exp * 1000 < Date.now() + 24 * 3600_000);
  const pub = Buffer.from(k, 'base64url');
  const key = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
});

test('only real push services are accepted', () => {
  const ok = (endpoint) => validSubscription({ endpoint, keys });
  assert.ok(ok('https://web.push.apple.com/x'));
  assert.ok(ok('https://fcm.googleapis.com/fcm/send/x'));
  for (const bad of ['http://web.push.apple.com/x', 'https://127.0.0.1/x', 'https://evilpush.apple.com.example.com/', 'https://notpush.apple.com/', 'https://web.push.apple.com:8443/', 'nonsense']) assert.ok(!ok(bad), bad);
  assert.ok(!validSubscription({ endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'AA', auth: 'AA' } }));
  assert.ok(!validSubscription(undefined));
});

test('answers from the push service are understood', async () => {
  const s = { endpoint: 'https://web.push.apple.com/x', keys };
  const go = (status) => send(s, { title: 'x' }, createKeys(), 'https://example.com', async () => new Response(null, { status }));
  assert.equal(await go(201), 'ok');
  assert.equal(await go(410), 'gone');
  assert.equal(await go(500), 'failed');
  assert.equal(await send(s, {}, createKeys(), 'https://example.com', async () => { throw new Error('offline'); }), 'failed');
});
