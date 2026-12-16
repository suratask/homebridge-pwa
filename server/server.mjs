#!/usr/bin/env node
// Serves the built app and forwards /api and /socket.io to the Homebridge UI,
// so the browser sees one origin (no CORS, no mixed content). No dependencies.
//
//   HOMEBRIDGE_URL  Homebridge UI address           default http://localhost:8581
//   PORT            port this server listens on     default 8582
//   HOST            address to listen on            default 0.0.0.0
//   DATA_DIR        where layouts, activity and notification settings are kept   default ./data
//   HB_STORAGE      folder with Homebridge's config.json; without it there is no activity or notifications
//   TLS_CERT, TLS_KEY  paths to a certificate and key, to serve over HTTPS,
//   or TLS_PFX (and TLS_PASSPHRASE) for a .pfx/.p12 bundle.
//                   iPhones only install the app with offline support over HTTPS.

import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppApi } from './app-api.mjs';
import { Store } from './store.mjs';
import { Watcher } from './watch.mjs';
import { Night } from './night.mjs';
import { Updates } from './updates.mjs';
import { Apns } from './apns.mjs';
import { Live } from './live.mjs';
import { readStates } from './hap.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const target = new URL(process.env.HOMEBRIDGE_URL ?? 'http://localhost:8581');
const port = Number(process.env.PORT ?? 8582);
const host = process.env.HOST ?? '0.0.0.0';
const secureTarget = target.protocol === 'https:';
const targetPort = Number(target.port || (secureTarget ? 443 : 80));

if (!fs.existsSync(path.join(root, 'index.html'))) {
  console.error('No build found. Run "npm run build" first.');
  process.exit(1);
}

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'
};

const isProxied = (url) => url.startsWith('/api/') || url === '/api' || url.startsWith('/socket.io/');

function proxy(req, res) {
  const upstream = (secureTarget ? https : http).request({
    hostname: target.hostname,
    port: targetPort,
    method: req.method,
    path: req.url,
    headers: { ...req.headers, host: target.host },
    // Homebridge UI often uses a self-signed certificate on the local network.
    rejectUnauthorized: false
  }, (up) => {
    res.writeHead(up.statusCode ?? 502, up.headers);
    up.pipe(res);
  });
  upstream.on('error', (err) => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: `Can't reach Homebridge at ${target.origin} (${err.code ?? err.message})` }));
  });
  req.pipe(upstream);
}

function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.resolve(root, '.' + urlPath);
  if (!file.startsWith(root + path.sep) && file !== root) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html'); // app routes
  const ext = path.extname(file);
  const name = path.basename(file);
  const cache = name === 'sw.js' || name === 'push-sw.js' || name === 'index.html' || ext === '.webmanifest'
    ? 'no-cache'
    : file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';
  res.writeHead(200, {
    'Content-Type': types[ext] ?? 'application/octet-stream',
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff'
  });
  if (req.method === 'HEAD') res.end();
  else fs.createReadStream(file).pipe(res);
}

/** Asks the Homebridge UI something as the signed-in person. */
const askUi = (authorization, method, uiPath, data) => new Promise((resolve, reject) => {
  const body = data === undefined ? null : JSON.stringify(data);
  const q = (secureTarget ? https : http).request({
    hostname: target.hostname, port: targetPort, path: uiPath, method, rejectUnauthorized: false, timeout: 15_000,
    headers: { host: target.host, authorization, ...(body && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }) }
  }, (r) => {
    const parts = [];
    r.on('data', (d) => parts.push(d));
    r.on('error', reject);
    r.on('end', () => {
      let json = null;
      try { json = JSON.parse(Buffer.concat(parts).toString()); } catch { /* not every answer has a body */ }
      resolve({ status: r.statusCode, json });
    });
  });
  q.on('timeout', () => q.destroy(new Error('timeout'))).on('error', reject);
  q.end(body);
});

/** Whether a sign-in is still valid. */
const verify = async (token) => {
  const { status } = await askUi(`Bearer ${token}`, 'GET', '/api/auth/check');
  if (status === 200) return true;
  if (status === 401 || status === 403) return false;
  throw new Error(`HTTP ${status}`);
};
const ui = async (...args) => {
  const { status, json } = await askUi(...args).catch(() => { throw Object.assign(new Error("Can't reach Homebridge."), { status: 502 }); });
  if (status >= 200 && status < 300) return json;
  throw Object.assign(new Error(status === 403 ? "Homebridge didn't allow this." : `Homebridge couldn't do this (${status}).`), { status: status === 403 ? 403 : 502 });
};

const store = new Store(process.env.DATA_DIR ?? path.resolve(root, '..', 'data'));
const storage = process.env.HB_STORAGE;
// APNS_TEST_URL is only for trying this out without Apple.
const test = process.env.APNS_TEST_URL;
const apns = new Apns({ store, ...(test && { hosts: { production: test, sandbox: test } }) });
const appApi = new AppApi({ store, verify, ui, storage, apns });
if (storage) {
  const configFile = path.join(storage, 'config.json');
  const notify = (wants, payload) => { appApi.notify(wants, payload).catch((e) => console.error(`Notification failed: ${e.message}`)); };
  const watcher = appApi.watcher = new Watcher({ configFile, store, notify });
  appApi.night = new Night({ store, notify, phones: () => appApi.phones, readStates: () => readStates(configFile) });
  watcher.also = [appApi.night, new Updates({ storage, store, notify, record: (...e) => watcher.record(...e) }), new Live({ store, api: appApi, apns, watcher })];
  watcher.start();
}

const handler = (req, res) => {
  if (isProxied(req.url)) proxy(req, res);
  else if (req.url.startsWith('/app/')) appApi.handle(req, res);
  else serveStatic(req, res);
};

const tlsOptions = process.env.TLS_PFX
  ? { pfx: fs.readFileSync(process.env.TLS_PFX), passphrase: process.env.TLS_PASSPHRASE || undefined }
  : process.env.TLS_CERT && process.env.TLS_KEY
    ? { cert: fs.readFileSync(process.env.TLS_CERT), key: fs.readFileSync(process.env.TLS_KEY) }
    : null;
const useTls = !!tlsOptions;
const server = tlsOptions ? https.createServer(tlsOptions, handler) : http.createServer(handler);

// Live logs and plugin updates use WebSockets: pass the raw connection through.
server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/socket.io/')) {
    socket.destroy();
    return;
  }
  const connect = secureTarget
    ? () => tls.connect({ host: target.hostname, port: targetPort, servername: target.hostname, rejectUnauthorized: false })
    : () => net.connect(targetPort, target.hostname);
  const up = connect();
  up.on(secureTarget ? 'secureConnect' : 'connect', () => {
    const headers = { ...req.headers, host: target.host };
    const lines = [`${req.method} ${req.url} HTTP/1.1`, ...Object.entries(headers).flatMap(([k, v]) =>
      (Array.isArray(v) ? v : [v]).map((x) => `${k}: ${x}`))];
    up.write(lines.join('\r\n') + '\r\n\r\n');
    if (head?.length) up.write(head);
    up.pipe(socket).pipe(up);
  });
  const close = () => { up.destroy(); socket.destroy(); };
  up.on('error', close);
  socket.on('error', close);
});

server.listen(port, host, () => {
  console.log(`Homebridge app: ${useTls ? 'https' : 'http'}://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
  console.log(`Forwarding API calls to ${target.origin}`);
});
