import { useEffect, useState } from 'preact/hooks';
import type { Plugin } from '../api';
import { useApp } from '../context';
import { usePoll } from '../hooks';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { stripAnsi } from '../ansi';

const tints = ['#B35C00', '#8E44C9', '#2E8B57', '#5856D6', '#0A6BD6', '#C0392B'];
const tintFor = (name: string) => tints[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % tints.length];
const letterFor = (p: Plugin) => p.displayName.replace(/^homebridge[- ]?/i, '').charAt(0).toUpperCase() || 'H';

export function Plugins() {
  const { api, fail, toast } = useApp();
  const installed = usePoll(() => api.plugins(), 60000, fail);
  const [tab, setTab] = useState<'installed' | 'discover'>('installed');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Plugin[] | undefined>(undefined);
  const [job, setJob] = useState<{ names: string[]; output: string; done: boolean; failed?: string } | null>(null);

  useEffect(() => {
    if (tab !== 'discover') return;
    const t = setTimeout(() => {
      api.searchPlugins(query.trim() || 'homebridge').then(setResults, fail);
    }, 350);
    return () => clearTimeout(t);
  }, [tab, query, api, fail]);

  const pending = installed.data?.filter((p) => p.updateAvailable) ?? [];

  const update = async (names: string[]) => {
    setJob({ names, output: '', done: false });
    try {
      for (const name of names) {
        await api.updatePlugin(name, (text) => setJob((j) => j && { ...j, output: j.output + stripAnsi(text) }));
      }
      setJob((j) => j && { ...j, done: true });
    } catch (e) {
      setJob((j) => j && { ...j, done: true, failed: e instanceof Error ? e.message : String(e) });
    }
    installed.reload();
  };

  const restart = async () => {
    setJob(null);
    try { await api.restart(); toast('Homebridge is restarting…'); } catch (e) { fail(e); }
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
                <div class="banner-title">{pending.length ? `${pending.length} update${pending.length === 1 ? '' : 's'} available` : 'Everything is up to date'}</div>
                <div class="muted small">{pending.length ? 'Restart Homebridge afterwards' : `${installed.data.length} plugins installed`}</div>
              </div>
              {pending.length > 0 && <button class="btn pill primary" onClick={() => update(pending.map((p) => p.name))}>Update all</button>}
            </section>
          )}
          <div class="list-label">Installed{installed.data ? ` · ${installed.data.length}` : ''}</div>
          <ul class="card list">
            {installed.data === undefined && [0, 1, 2].map((i) => <li key={i} class="row skeleton-row" />)}
            {installed.data?.map((p) => (
              <li key={p.name} class="row">
                <span class="plugin-mark" style={{ background: tintFor(p.name) }} aria-hidden="true">{letterFor(p)}</span>
                <div class="grow min0">
                  <div class="row-title">{p.name}</div>
                  <div class="row-sub">
                    <span class="dot ok" aria-hidden="true" />
                    {p.updateAvailable ? `v${p.installedVersion} → v${p.latestVersion}` : `v${p.installedVersion ?? '?'}`}
                  </div>
                </div>
                {p.updateAvailable && <button class="btn pill" onClick={() => update([p.name])}>Update</button>}
              </li>
            ))}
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

      {job && (
        <Sheet title={job.done ? (job.failed ? 'Update failed' : 'Update finished') : 'Updating…'} locked={!job.done} onClose={() => setJob(null)}>
          <div class="muted small">{job.names.join(', ')}</div>
          <pre class="terminal">{job.output || 'Starting…'}</pre>
          {job.failed && <p class="error">{job.failed}</p>}
          {job.done && !job.failed && <button class="btn primary" onClick={restart}>Restart Homebridge</button>}
          {job.done && <button class="btn" onClick={() => setJob(null)}>{job.failed ? 'Close' : 'Later'}</button>}
        </Sheet>
      )}
    </>
  );
}
