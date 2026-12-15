import { useEffect, useState } from 'preact/hooks';
import type { Bridge, Plugin } from '../api';
import { useApp } from '../context';
import { usePoll } from '../hooks';
import { Icon } from '../components/Icon';
import { PluginSettingsSheet } from '../components/PluginSettingsSheet';
import { UpdateSheet } from '../components/UpdateSheet';
import { isBusy, showJob, startUpdate, useJob } from '../updateJob';

const tints = ['#B35C00', '#8E44C9', '#2E8B57', '#5856D6', '#0A6BD6', '#C0392B'];
const tintFor = (name: string) => tints[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % tints.length];
const letterFor = (p: Plugin) => p.displayName.replace(/^homebridge[- ]?/i, '').charAt(0).toUpperCase() || 'H';

export function Plugins() {
  const { api, fail, toast, ask } = useApp();
  const installed = usePoll(() => api.plugins(), 60000, fail);
  const bridges = usePoll(() => api.bridges(), 5000);
  const job = useJob();
  const [tab, setTab] = useState<'installed' | 'discover'>('installed');
  const [settings, setSettings] = useState<Plugin | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Plugin[] | undefined>(undefined);

  useEffect(() => {
    if (tab !== 'discover') return;
    const t = setTimeout(() => {
      api.searchPlugins(query.trim() || 'homebridge').then(setResults, fail);
    }, 350);
    return () => clearTimeout(t);
  }, [tab, query, api, fail]);

  const pending = installed.data?.filter((p) => p.updateAvailable) ?? [];

  const updating = isBusy(job);
  const waiting = job?.step === 'restart' && !job.failed;
  const update = (list: Plugin[]) => startUpdate(api, list.map((p) => ({ name: p.name, title: p.displayName, version: p.latestVersion })), () => installed.reload());
  const ownOf = (p: Plugin) => bridges.data?.filter((b) => b.plugin === p.name) ?? [];

  const restartBridges = async (p: Plugin, own: Bridge[]) => {
    if (!(await ask({ title: `Restart ${p.displayName}?`, action: 'Restart', detail: 'Its accessories stop responding for a moment. Everything else keeps running.' }))) return;
    try {
      for (const b of own) await api.restartBridge(b.id);
      toast(`${p.displayName} is restarting…`);
    } catch (e) { fail(e); }
    bridges.reload();
  };

  return (
    <>
      <header class="header"><h1>Plugins</h1></header>

      <div class="segmented" role="tablist" aria-label="Plugin lists">
        <button role="tab" aria-selected={tab === 'installed'} onClick={() => setTab('installed')}>Installed</button>
        <button role="tab" aria-selected={tab === 'discover'} onClick={() => setTab('discover')}>Discover</button>
      </div>

      {tab === 'installed' && (
        <>
          {installed.data && (
            <section class="card banner">
              <span class="banner-icon"><Icon name="download" size={22} /></span>
              <div class="grow">
                <div class="banner-title">{waiting ? 'Restart to finish the update' : pending.length ? `${pending.length} update${pending.length === 1 ? '' : 's'} available` : 'Everything is up to date'}</div>
                <div class="muted small">{waiting ? job.titles.join(', ') : pending.length ? 'A backup is saved first' : `${installed.data.filter((p) => !p.core).length} plugins installed`}</div>
              </div>
              {updating || waiting ? <button class="btn pill primary" onClick={() => showJob(true)}>{waiting ? 'Continue' : 'Updating…'}</button>
                : pending.length > 0 && <button class="btn pill primary" onClick={() => update(pending)}>Update all</button>}
            </section>
          )}
          <div class="list-label">Installed{installed.data ? ` · ${installed.data.filter((p) => !p.core).length}` : ''}</div>
          <ul class="card list">
            {installed.data === undefined && [0, 1, 2].map((i) => <li key={i} class="row skeleton-row" />)}
            {installed.data?.map((p) => {
              const own = ownOf(p);
              const state = own.some((b) => b.state === 'down') ? 'down' : own.some((b) => b.state === 'pending') ? 'pending' : 'up';
              return (
              <li key={p.name} class="row">
                <span class="plugin-mark" style={{ background: tintFor(p.name) }} aria-hidden="true">{letterFor(p)}</span>
                <div class="grow min0">
                  <div class="row-title">{p.core ? 'Homebridge' : p.name}</div>
                  <div class="row-sub">
                    {own.length > 0 && <><span class={`dot ${state === 'up' ? 'ok' : 'warn'}`} aria-hidden="true" />{{ up: 'Running', pending: 'Starting', down: 'Stopped' }[state]} · </>}
                    {p.updateAvailable ? `v${p.installedVersion} → v${p.latestVersion}` : `v${p.installedVersion ?? '?'}`}
                  </div>
                </div>
                {p.updateAvailable && <button class="btn pill" disabled={updating || waiting} onClick={() => update([p])}>Update</button>}
                {api.admin && !p.core && p.name !== 'homebridge-config-ui-x' && <button class="btn icon-btn" aria-label={`Settings of ${p.displayName}`} onClick={() => setSettings(p)}><Icon name="gear" size={18} /></button>}
                {own.length > 0 && !p.updateAvailable && <button class="btn icon-btn" aria-label={`Restart ${p.displayName}`} onClick={() => restartBridges(p, own)}><Icon name="restart" size={18} /></button>}
              </li>
              );
            })}
          </ul>
        </>
      )}

      {tab === 'discover' && (
        <>
          <label class="search">
            <Icon name="search" size={16} />
            <span class="sr-only">Search plugins</span>
            <input type="search" placeholder="Search plugins" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
          </label>
          <ul class="card list">
            {results === undefined && [0, 1, 2].map((i) => <li key={i} class="row skeleton-row" />)}
            {results?.length === 0 && <li class="row muted">No plugins found.</li>}
            {results?.map((p) => (
              <li key={p.name} class="row">
                <span class="plugin-mark" style={{ background: tintFor(p.name) }} aria-hidden="true">{letterFor(p)}</span>
                <div class="grow min0">
                  <div class="row-title">{p.name}{p.verified && <span class="verified" title="Verified by Homebridge"><Icon name="check" size={12} /></span>}</div>
                  <div class="row-sub clamp">{p.description}</div>
                </div>
                <a class="btn pill" href={`https://www.npmjs.com/package/${encodeURIComponent(p.name)}`} target="_blank" rel="noopener noreferrer">Details</a>
              </li>
            ))}
          </ul>
          <p class="muted small center">Install new plugins from the Homebridge UI.</p>
        </>
      )}

      {job?.shown && <UpdateSheet job={job} />}
      {settings && <PluginSettingsSheet plugin={settings} own={ownOf(settings)} onClose={() => setSettings(null)} />}
    </>
  );
}
