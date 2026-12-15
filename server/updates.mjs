// Looks for new versions of Homebridge and its plugins, and says so once for each new version.
import fs from 'node:fs';
import path from 'node:path';

const EVERY = 6 * 3_600_000;
const PLUGIN = /^(@[\w.-]+\/)?homebridge(-[\w.-]+)?$/;
const read = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

/** Whether `a` is a newer release than `b`. Test versions ("2.0.0-beta.1") never count as news. */
export function newer(a, b) {
  const parse = (v) => /^(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(v ?? '');
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y || x[4]) return false;
  for (let i = 1; i < 4; i++) if (x[i] !== y[i]) return Number(x[i]) > Number(y[i]);
  return !!y[4];
}

/** Homebridge packages in its storage folder, without ones installed from a file and ones whose updates are hidden in the Homebridge UI. */
export function installedIn(storage) {
  const specs = read(path.join(storage, 'package.json'))?.dependencies ?? {};
  const hidden = new Set((read(path.join(storage, 'config.json'))?.platforms ?? []).find((p) => p?.platform === 'config')?.plugins?.hideUpdatesFor ?? []);
  return Object.keys(specs).filter((n) => PLUGIN.test(n) && !/^(file|link|git|http|https|github)\b/.test(String(specs[n])) && !hidden.has(n)).flatMap((name) => {
    const p = read(path.join(storage, 'node_modules', name, 'package.json'));
    return p?.version ? [{ name, title: name === 'homebridge' ? 'Homebridge' : String(p.displayName || name), version: p.version }] : [];
  });
}

async function latestOf(name) {
  const res = await fetch(`https://registry.npmjs.org/-/package/${name.replace('/', '%2f')}/dist-tags`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).latest;
}

export class Updates {
  constructor({ storage, store, notify, record = () => {}, latest = latestOf, now = Date.now }) {
    Object.assign(this, { storage, store, notify, record, latest, now, checked: 0 });
  }

  async tick() {
    const hour = new Date(this.now()).getHours();
    // Nobody wants to hear about this at night.
    if (this.now() - this.checked < EVERY || hour < 9 || hour >= 21) return;
    this.checked = this.now();
    const told = this.store.read('updates-told.json', {});
    const news = [];
    for (const p of installedIn(this.storage)) {
      try {
        const version = await this.latest(p.name);
        if (newer(version, p.version) && told[p.name] !== version) news.push({ ...p, version });
      } catch { /* offline, or not on npm: tried again later */ }
    }
    if (!news.length) return;
    for (const p of news) { told[p.name] = p.version; this.record('plugin', p.title, `Version ${p.version} is available`); }
    this.store.write('updates-told.json', told);
    const names = news.slice(0, 3).map((p) => `${p.title} ${p.version}`).join(', ');
    this.notify((p) => p.updates !== false, {
      title: news.length === 1 ? 'Update available' : `${news.length} updates available`,
      body: names + (news.length > 3 ? ` and ${news.length - 3} more` : ''), tag: 'updates', url: '/#/plugins'
    });
  }
}
