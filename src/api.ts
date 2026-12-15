// Talks to the Homebridge Config UI X API (the web UI that ships with Homebridge).
// The app is served from the same origin as that API (see server/server.mjs),
// so every request is a relative /api/... path and needs no CORS.

import { foldDevices } from './devices';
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
  device?: string; // shared by every service of one physical device
  battery?: Battery;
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
}

export interface Backend {
  readonly host: string;
  readonly demo: boolean;
  status(): Promise<ServerStatus>;
  accessories(): Promise<Accessory[]>;
  setValue(id: string, characteristic: string, value: unknown): Promise<void>;
  plugins(): Promise<Plugin[]>;
  searchPlugins(query: string): Promise<Plugin[]>;
  updatePlugin(name: string, onOutput: (text: string) => void): Promise<void>;
  /** Setup codes for Apple Home. Homebridge only gives them to administrators. */
  pairings(): Promise<Pairing[]>;
  restart(): Promise<void>;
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

async function request<T>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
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

/** Uses a fallback if one status call fails, but still signs out if the session has ended. */
const soft = <T,>(p: Promise<T>, fallback: T): Promise<T> =>
  p.catch((e) => { if (e instanceof AuthError) throw e; return fallback; });

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

interface RawService {
  uniqueId: string;
  type: string;
  aid?: number; // 0 for every Matter accessory
  instance?: { username?: string };
  serviceName?: string;
  values?: Record<string, unknown>;
  serviceCharacteristics?: { type: string; canWrite?: boolean; value?: unknown }[];
  accessoryInformation?: Record<string, string>;
}

export class HomebridgeApi implements Backend {
  readonly demo = false;
  readonly host = location.host;
  private sockets = new Map<string, Socket>();

  constructor(private token: string) {}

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
    return foldDevices(services
      .filter((s) => s.type !== 'AccessoryInformation' && s.type !== 'ProtocolInformation')
      .map((s) => ({
        id: s.uniqueId,
        name: s.serviceName || s.accessoryInformation?.Name || s.type,
        type: s.type,
        room: roomOf.get(s.uniqueId) ?? 'Default Room',
        values: s.values ?? {},
        writable: (s.serviceCharacteristics ?? []).filter((c) => c.canWrite).map((c) => c.type),
        device: s.aid && s.instance?.username ? `${s.instance.username}/${s.aid}` : undefined
      })));
  }

  async setValue(id: string, characteristic: string, value: unknown) {
    await request(`/api/accessories/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ characteristicType: characteristic, value })
    }, this.token);
  }

  async plugins(): Promise<Plugin[]> {
    return (await this.get<RawPlugin[]>('/api/plugins')).map(toPlugin);
  }

  async searchPlugins(query: string): Promise<Plugin[]> {
    return (await this.get<RawPlugin[]>(`/api/plugins/search/${encodeURIComponent(query)}`)).map(toPlugin);
  }

  updatePlugin(name: string, onOutput: (text: string) => void): Promise<void> {
    const s = this.socket('/plugins');
    s.on('stdout', onOutput);
    return new Promise<void>((resolve, reject) => {
      s.emit('update', { name, version: 'latest', termCols: 80, termRows: 24 }, (res: unknown) => {
        s.off('stdout', onOutput);
        const err = (res as { error?: unknown } | undefined)?.error;
        if (err) reject(new Error(typeof err === 'string' ? err : 'Update failed. Check the logs.'));
        else resolve();
      });
    });
  }

  async pairings(): Promise<Pairing[]> {
    const [raw, services] = await Promise.all([
      this.get<RawPairing[]>('/api/server/pairings').catch((e) => {
        // Signed in, but not as an administrator: say so instead of signing out.
        if (e instanceof AuthError && e.status === 403) throw new Error('Only a Homebridge administrator can see setup codes.');
        throw e;
      }),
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
    await request('/api/server/restart', { method: 'PUT' }, this.token);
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
