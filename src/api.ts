// Talks to the Homebridge Config UI X API (the web UI that ships with Homebridge).
// The app is served from the same origin as that API (see server/server.mjs),
// so every request is a relative /api/... path and needs no CORS.

import { joinClimate } from './climate';
import { joinEchos } from './echo';
import { foldDevices } from './devices';
import { joinGarages } from './garage';
import { joinPurifiers } from './purifier';
import { joinTvs } from './tv';
import type { Device } from './inventory';
import { toPairings, type Pairing, type RawPairing } from './pairing';
import { io, type Socket } from 'socket.io-client';

export type ServerState = 'up' | 'down' | 'pending' | 'unknown';

// Config UI X reports a running Homebridge as "ok"; older versions said "up".
function serverState(status: string | undefined): ServerState {
  if (status === 'ok' || status === 'up') return 'up';
  return status === 'down' || status === 'pending' ? status : 'unknown';
}

export interface ServerStatus {
  state: ServerState;
  cpu: number; // percent 0-100
  ram: number; // percent 0-100
  uptimeSec: number;
  homebridgeVersion?: string;
  nodeVersion?: string;
}

export interface Accessory {
  id: string; // Config UI X uniqueId
  name: string;
  type: string; // HAP service type, e.g. GarageDoorOpener, Lightbulb
  room: string;
  values: Record<string, unknown>;
  writable: string[]; // characteristic types that can be set
  at?: string; // where the server finds it: bridge/accessory/service
  camera?: string; // the camera this belongs to, if it can give a picture
  device?: string; // shared by every service of one physical device
  battery?: Battery;
  model?: string;
  volumeId?: string; // a TV's speaker, which takes the volume buttons
  muted?: boolean; // only for TVs that can be muted
  inputs?: { id: number; name: string }[]; // a TV's inputs, or an Echo's shortcuts
  doorSensor?: { id: string; at?: string; open: boolean; disagrees: boolean }; // the separate sensor on the same garage door
  parts?: Accessory[]; // other entries shown in the same tile: a purifier's light and filter, a thermometer's humidity, an Echo's Do Not Disturb, a TV's volume slider
}

export interface Battery { level?: number; low: boolean; charging: boolean }

export interface Plugin {
  name: string;
  displayName: string;
  description: string;
  installedVersion?: string;
  latestVersion?: string;
  updateAvailable: boolean;
  verified: boolean;
  core?: boolean; // Homebridge itself
}

/** A plugin that runs on its own bridge, so it can be restarted by itself. */
export interface Bridge { id: string; name: string; plugin: string; state: 'up' | 'down' | 'pending' }

export interface Backend {
  readonly host: string;
  readonly demo: boolean;
  /** The name of the signed-in person. */
  readonly user: string;
  readonly admin: boolean;
  status(): Promise<ServerStatus>;
  accessories(): Promise<Accessory[]>;
  setValue(id: string, characteristic: string, value: unknown): Promise<void>;
  plugins(): Promise<Plugin[]>;
  searchPlugins(query: string): Promise<Plugin[]>;
  /** Saves a backup on the Homebridge machine and returns when it was made. */
  saveBackup(): Promise<number>;
  /** Every device Homebridge lists now. */
  devices(): Promise<Device[]>;
  updatePlugin(name: string, onOutput: (text: string) => void): Promise<void>;
  /** Setup codes for Apple Home. Homebridge only gives them to administrators. */
  pairings(): Promise<Pairing[]>;
  restart(): Promise<void>;
  bridges(): Promise<Bridge[]>;
  restartBridge(id: string): Promise<void>;
  /** Everything needed to rebuild Homebridge, passwords included. */
  backup(): Promise<File>;
  /** Calls back when any accessory changes. `onLive` tells whether the connection is up. */
  watchAccessories(onChange: () => void, onLive: (live: boolean) => void): () => void;
  /** The app's own server features, under /app/. */
  app<T>(method: 'GET' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T>;
  /** A recent still picture from a camera. */
  picture(camera: string): Promise<Blob>;
  tailLog(onData: (text: string) => void): () => void;
}

export class AuthError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
export class OtpRequiredError extends Error {}

const TOKEN_KEY = 'hb.token';

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY)
};

/**
 * When the app sits behind Cloudflare Access and its sign-in has expired, Access answers API calls
 * with a redirect to its own sign-in page, which fetch reports as a network error. Check for that,
 * and if so open /reauth: the service worker never caches that path, so the request reaches
 * Cloudflare, which signs the person in and sends them back to the app.
 */
async function accessExpired(): Promise<boolean> {
  if (!navigator.onLine) return false;
  try {
    const probe = await fetch('/reauth', { redirect: 'manual', cache: 'no-store', credentials: 'include' });
    return probe.type === 'opaqueredirect';
  } catch {
    return false;
  }
}

export class ReauthError extends Error {}

async function requestRaw(path: string, init: RequestInit = {}, token?: string | null): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers, credentials: 'include' });
  } catch (e) {
    // Only try once a minute, so a misconfigured proxy can never cause a redirect loop.
    const last = Number(sessionStorage.getItem('hb.reauthAt') ?? 0);
    if (Date.now() - last > 60_000 && await accessExpired()) {
      sessionStorage.setItem('hb.reauthAt', String(Date.now()));
      location.assign('/reauth');
      throw new ReauthError('Signing you in to Cloudflare again…');
    }
    throw e;
  }
  if (res.status === 401 || res.status === 403) throw new AuthError('Your session has ended. Sign in again.', res.status);
  if (res.status === 412) throw new OtpRequiredError('Enter your two-factor code.');
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.message) message = Array.isArray(body.message) ? body.message.join(', ') : String(body.message);
    } catch { /* body was not JSON */ }
    throw new Error(message);
  }
  return res;
}

async function request<T>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
  const res = await requestRaw(path, init, token);
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Signs in and returns a token. Uses the no-auth endpoint if the server has sign-in turned off. */
export async function signIn(username: string, password: string, otp?: string): Promise<string> {
  const settings = await request<{ formAuth?: boolean }>('/api/auth/settings').catch(() => ({ formAuth: true }));
  try {
    const res = settings.formAuth === false
      ? await request<{ access_token: string }>('/api/auth/noauth', { method: 'POST', body: '{}' })
      : await request<{ access_token: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify(otp ? { username, password, otp } : { username, password })
        });
    return res.access_token;
  } catch (e) {
    if (e instanceof AuthError) throw new Error(otp ? 'Wrong username, password or code.' : 'Wrong username or password.');
    throw e;
  }
}

/** Signed in, but not as an administrator: say so instead of signing out. */
const adminOnly = <T,>(p: Promise<T>, what: string): Promise<T> =>
  p.catch((e) => { throw e instanceof AuthError && e.status === 403 ? new Error(`Only a Homebridge administrator can ${what}.`) : e; });

/** Uses a fallback if one status call fails, but still signs out if the session has ended. */
const soft = <T,>(p: Promise<T>, fallback: T): Promise<T> =>
  p.catch((e) => { if (e instanceof AuthError) throw e; return fallback; });

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

interface RawService {
  uniqueId: string;
  type: string;
  iid?: number;
  aid?: number; // 0 for every Matter accessory
  instance?: { username?: string };
  serviceName?: string;
  values?: Record<string, unknown>;
  serviceCharacteristics?: { type: string; canWrite?: boolean; value?: unknown }[];
  accessoryInformation?: Record<string, string>;
}

/** What the sign-in says about the person. Only used to show or hide things: the server does the real checks. */
function claims(token: string): { username?: unknown; admin?: unknown } {
  try {
    const part = atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(part, (c) => c.charCodeAt(0)))) ?? {};
  } catch { return {}; }
}

const CONNECT_MS = 15_000;
const UPDATE_QUIET_MS = 5 * 60_000;

export class HomebridgeApi implements Backend {
  readonly demo = false;
  readonly host = location.host;
  private sockets = new Map<string, Socket>();

  readonly user: string;
  readonly admin: boolean;

  constructor(private token: string) {
    const me = claims(token);
    this.user = String(me.username ?? '');
    this.admin = me.admin === true;
  }

  private get<T>(path: string) {
    return request<T>(path, {}, this.token);
  }

  private socket(namespace: string): Socket {
    let s = this.sockets.get(namespace);
    if (!s) {
      s = io(namespace, { path: '/socket.io', query: { token: this.token }, transports: ['websocket'] });
      this.sockets.set(namespace, s);
    }
    return s;
  }

  async status(): Promise<ServerStatus> {
    const [hb, cpu, ram, up, ver, node] = await Promise.all([
      soft(this.get<{ status?: string }>('/api/status/homebridge'), { status: undefined }),
      soft(this.get<{ currentLoad?: number }>('/api/status/cpu'), { currentLoad: 0 }),
      soft(this.get<{ mem?: { total?: number; available?: number } }>('/api/status/ram'), { mem: undefined }),
      soft(this.get<{ processUptime?: number }>('/api/status/uptime'), { processUptime: 0 }),
      soft(this.get<{ installedVersion?: string }>('/api/status/homebridge-version'), { installedVersion: undefined }),
      soft(this.get<{ currentVersion?: string }>('/api/status/nodejs'), { currentVersion: undefined })
    ]);
    const total = num(ram.mem?.total, 1);
    return {
      state: serverState(hb.status),
      cpu: Math.round(num(cpu.currentLoad)),
      ram: Math.round(((total - num(ram.mem?.available, total)) / total) * 100),
      uptimeSec: num(up.processUptime),
      homebridgeVersion: ver.installedVersion,
      nodeVersion: node.currentVersion?.replace(/^v/, '')
    };
  }

  async accessories(): Promise<Accessory[]> {
    // /api/accessories needs Homebridge running in insecure mode (-I), which Config UI X turns on by default.
    const [services, layout] = await Promise.all([
      this.get<RawService[]>('/api/accessories'),
      this.get<{ name: string; services: { uniqueId: string }[] }[]>('/api/accessories/layout').catch(() => [])
    ]);
    const roomOf = new Map<string, string>();
    for (const room of layout) for (const s of room.services ?? []) roomOf.set(s.uniqueId, room.name);
    return joinEchos(joinClimate(joinPurifiers(joinTvs(joinGarages(foldDevices(services
      .filter((s) => s.type !== 'AccessoryInformation' && s.type !== 'ProtocolInformation')
      .map((s) => ({
        id: s.uniqueId,
        name: s.serviceName || s.accessoryInformation?.Name || s.type,
        type: s.type,
        room: roomOf.get(s.uniqueId) ?? 'Default Room',
        values: s.values ?? {},
        model: s.accessoryInformation?.Model,
        writable: (s.serviceCharacteristics ?? []).filter((c) => c.canWrite).map((c) => c.type),
        at: s.aid && s.iid && s.instance?.username ? `${s.instance.username.toUpperCase()}/${s.aid}/${s.iid}` : undefined,
        device: s.aid && s.instance?.username ? `${s.instance.username}/${s.aid}` : undefined
      }))))))));
  }

  async setValue(id: string, characteristic: string, value: unknown) {
    await request(`/api/accessories/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ characteristicType: characteristic, value })
    }, this.token);
  }

  async plugins(): Promise<Plugin[]> {
    const [list, core] = await Promise.all([
      this.get<RawPlugin[]>('/api/plugins'),
      soft(this.get<RawPlugin | undefined>('/api/status/homebridge-version'), undefined)
    ]);
    const plugins = list.filter((p) => p.name !== 'homebridge').map(toPlugin);
    return core?.installedVersion ? [{ ...toPlugin({ ...core, name: 'homebridge', displayName: 'Homebridge' }), core: true }, ...plugins] : plugins;
  }

  async saveBackup() {
    const newest = async () => Math.max(0, ...(await this.get<{ timestamp: string }[]>('/api/backup/scheduled-backups')).map((b) => new Date(b.timestamp).getTime()).filter(Number.isFinite));
    const before = await adminOnly(newest(), 'install updates');
    await adminOnly(request('/api/backup', { method: 'POST' }, this.token), 'install updates');
    const at = await newest();
    if (at <= before) throw new Error("Homebridge didn't save a backup.");
    return at;
  }

  async devices() {
    const found = new Map<string, Device>();
    for (const s of await this.get<RawService[]>('/api/accessories')) {
      const bridge = s.instance?.username;
      if (!bridge) continue;
      const name = s.accessoryInformation?.Name || s.serviceName || s.type;
      found.set(`${bridge}/${s.aid || s.uniqueId}`, { bridge, name });
    }
    return [...found.values()];
  }

  async searchPlugins(query: string): Promise<Plugin[]> {
    return (await this.get<RawPlugin[]>(`/api/plugins/search/${encodeURIComponent(query)}`)).map(toPlugin);
  }

  updatePlugin(name: string, onOutput: (text: string) => void): Promise<void> {
    const s = this.socket('/plugins');
    return new Promise<void>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>;
      const stop = () => { clearTimeout(timer); s.off('stdout', output); s.off('connect', connected); s.off('disconnect', lost); };
      const giveUp = (message: string) => {
        stop();
        // A fresh connection next time, so an update that was never sent can't start later on its own.
        s.disconnect();
        this.sockets.delete('/plugins');
        reject(new Error(message));
      };
      const wait = (ms: number, message: string) => { clearTimeout(timer); timer = setTimeout(() => giveUp(message), ms); };
      const quiet = () => wait(UPDATE_QUIET_MS, 'Nothing heard for 5 minutes. Check the logs to see if the update finished.');
      const output = (text: string) => { quiet(); onOutput(text); };
      const connected = () => quiet();
      const lost = () => giveUp('The connection was lost. The update may still be running: check the logs before trying again.');
      s.on('stdout', output);
      s.on('disconnect', lost);
      if (s.connected) quiet();
      else { s.once('connect', connected); wait(CONNECT_MS, "Couldn't connect to Homebridge. Nothing was updated."); }
      const size = { version: 'latest', termCols: 80, termRows: 24 };
      const [action, what] = name === 'homebridge' ? ['homebridge-update', size] : ['update', { name, ...size }];
      s.emit(action, what, (res: unknown) => {
        stop();
        const err = (res as { error?: unknown } | undefined)?.error;
        if (err) reject(new Error(typeof err === 'string' ? err : 'Update failed. Check the logs.'));
        else resolve();
      });
    });
  }

  async pairings(): Promise<Pairing[]> {
    const [raw, services] = await Promise.all([
      adminOnly(this.get<RawPairing[]>('/api/server/pairings'), 'see setup codes'),
      soft(this.get<RawService[] | undefined>('/api/accessories'), undefined)
    ]);
    if (!services) return toPairings(raw);
    const aids = new Map<string, Set<number>>();
    for (const s of services) {
      const address = s.instance?.username?.toUpperCase();
      if (!address || s.aid === undefined || s.type === 'AccessoryInformation' || s.type === 'ProtocolInformation') continue;
      aids.set(address, (aids.get(address) ?? new Set()).add(s.aid));
    }
    return toPairings(raw, new Map([...aids].map(([address, ids]) => [address, ids.size])));
  }

  async restart() {
    await adminOnly(request('/api/server/restart', { method: 'PUT' }, this.token), 'restart Homebridge');
  }

  async bridges(): Promise<Bridge[]> {
    const raw = await this.get<{ username: string; name?: string; plugin?: string; status?: string }[]>('/api/status/homebridge/child-bridges');
    return raw.map((b) => {
      const s = serverState(b.status);
      return { id: b.username.replace(/:/g, ''), name: b.name || b.plugin || b.username, plugin: b.plugin ?? '', state: s === 'unknown' ? 'pending' : s };
    });
  }

  async restartBridge(id: string) {
    await adminOnly(request(`/api/server/restart/${encodeURIComponent(id)}`, { method: 'PUT' }, this.token), 'restart plugins');
  }

  async backup() {
    const res = await adminOnly(requestRaw('/api/backup/download', {}, this.token), 'make backups');
    const blob = await res.blob();
    // Every backup is a gzip file. Anything else must not be mistaken for one.
    const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (head[0] !== 0x1f || head[1] !== 0x8b) throw new Error("Homebridge didn't send a valid backup.");
    const d = new Date();
    const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    return new File([blob], `homebridge-backup-${day}.tar.gz`, { type: 'application/gzip' });
  }

  watchAccessories(onChange: () => void, onLive: (live: boolean) => void) {
    const s = this.socket('/accessories');
    const start = () => { onLive(true); s.emit('get-accessories'); };
    const down = () => onLive(false);
    s.on('connect', start);
    s.on('disconnect', down);
    s.on('accessories-data', onChange);
    if (s.connected) start();
    return () => {
      s.off('connect', start);
      s.off('disconnect', down);
      s.off('accessories-data', onChange);
      s.disconnect(); // so Homebridge stops watching on our behalf
      this.sockets.delete('/accessories');
    };
  }

  async app<T>(method: 'GET' | 'PUT' | 'DELETE', path: string, body?: unknown) {
    const res = await adminOnly(requestRaw(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }, this.token), 'do this');
    // Servers from before this feature answer with the app's own page.
    if (!res.headers.get('Content-Type')?.includes('json')) throw new Error('Update the app on your Homebridge machine to use this.');
    return await res.json() as T;
  }

  async picture(camera: string) {
    const blob = await (await requestRaw(`/app/camera?id=${encodeURIComponent(camera)}`, {}, this.token)).blob();
    if (!blob.type.startsWith('image/')) throw new Error('Update the app on your Homebridge machine to use this.');
    return blob;
  }

  tailLog(onData: (text: string) => void) {
    const s = this.socket('/log');
    const start = () => s.emit('tail-log', { cols: 120, rows: 40 });
    s.on('stdout', onData);
    s.on('connect', start);
    if (s.connected) start();
    return () => {
      s.off('stdout', onData);
      s.off('connect', start);
    };
  }
}

interface RawPlugin {
  name: string;
  displayName?: string;
  description?: string;
  installedVersion?: string;
  latestVersion?: string;
  updateAvailable?: boolean;
  verifiedPlugin?: boolean;
}

const toPlugin = (p: RawPlugin): Plugin => ({
  name: p.name,
  displayName: p.displayName || p.name,
  description: p.description ?? '',
  installedVersion: p.installedVersion,
  latestVersion: p.latestVersion,
  updateAvailable: !!p.updateAvailable,
  verified: !!p.verifiedPlugin
});

// HAP door states, shared by the real and demo back ends.
export const DoorState = { OPEN: 0, CLOSED: 1, OPENING: 2, CLOSING: 3, STOPPED: 4 } as const;
