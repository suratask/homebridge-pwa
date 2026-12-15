import { useEffect, useState } from 'preact/hooks';
import type { Bridge, Plugin } from '../api';
import { useApp } from '../context';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

type Row = string | Record<string, string>;
export interface Field {
  key: string; title: string; description: string; required?: boolean; value: unknown;
  type: 'switch' | 'number' | 'text' | 'choice' | 'choices' | 'rows';
  whole?: boolean; min?: number; max?: number; placeholder?: string;
  options?: { value: unknown; label: string }[];
  columns?: { key: string; title: string; placeholder?: string; max: number }[];
}
interface Loaded { state: 'ok' | 'unset' | 'elsewhere'; fields: Field[]; elsewhere: string[] }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function Rows({ f, value, onChange }: { f: Field; value: Row[]; onChange: (v: Row[]) => void }) {
  const cols = f.columns!;
  const cell = (r: Row, k: string) => (typeof r === 'string' ? r : r[k] ?? '');
  const put = (i: number, k: string, v: string) => onChange(value.map((r, n) => (n !== i ? r : typeof r === 'string' ? v : { ...r, [k]: v })));
  const blank = (): Row => (cols[0].key === '' ? '' : Object.fromEntries(cols.map((c) => [c.key, ''])));
  return (
    <div class="setting-rows">
      {value.map((r, i) => (
        <div key={i} class="setting-row">
          <div class="grow min0">
            {cols.map((c) => (
              <input key={c.key} value={cell(r, c.key)} maxLength={c.max} placeholder={c.placeholder || c.title} aria-label={`${c.title} ${i + 1}`}
                onInput={(e) => put(i, c.key, e.currentTarget.value)} />
            ))}
          </div>
          <button class="btn icon-btn" aria-label={`Remove ${cell(r, cols[0].key) || `entry ${i + 1}`}`} onClick={() => onChange(value.filter((_, n) => n !== i))}><Icon name="trash" size={18} /></button>
        </div>
      ))}
      <button class="btn" onClick={() => onChange([...value, blank()])}>+ Add</button>
    </div>
  );
}

function Control({ f, value, onChange }: { f: Field; value: unknown; onChange: (v: unknown) => void }) {
  const id = `set-${f.key}`;
  switch (f.type) {
    case 'switch': return <div class="org-row"><span id={id}>{f.title}</span><button role="switch" aria-checked={value === true} aria-labelledby={id} class="switch" onClick={() => onChange(value !== true)} /></div>;
    case 'choice': return (
      <label class="org-row"><span>{f.title}</span>
        <select value={String(f.options!.findIndex((o) => o.value === value))} onChange={(e) => onChange(f.options![Number(e.currentTarget.value)]?.value)}>
          {!f.options!.some((o) => o.value === value) && <option value="-1">Not set</option>}
          {f.options!.map((o, i) => <option key={i} value={String(i)}>{o.label}</option>)}
        </select><Icon name="chevron" size={14} />
      </label>
    );
    case 'number': return (
      <label class="org-row"><span>{f.title}</span>
        <input type="number" inputMode={f.whole && (f.min ?? -1) >= 0 ? 'numeric' : 'text'} step={f.whole ? 1 : 'any'} min={f.min} max={f.max} value={value === null || value === undefined ? '' : String(value)}
          onInput={(e) => onChange(e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} />
      </label>
    );
    case 'text': return <label class="org-row"><span>{f.title}</span><input value={String(value ?? '')} maxLength={f.max} placeholder={f.placeholder || 'Not set'} onInput={(e) => onChange(e.currentTarget.value)} /></label>;
    case 'choices': {
      const on = Array.isArray(value) ? value : [];
      return <>{f.options!.map((o, i) => (
        <div key={i} class="org-row"><span id={`${id}-${i}`}>{o.label}</span>
          <button role="switch" aria-checked={on.includes(o.value)} aria-labelledby={`${id}-${i}`} class="switch" onClick={() => onChange(on.includes(o.value) ? on.filter((x) => x !== o.value) : [...on, o.value])} /></div>
      ))}</>;
    }
    case 'rows': return <Rows f={f} value={Array.isArray(value) ? value as Row[] : []} onChange={onChange} />;
  }
}

/** The simple settings of a plugin. Sign-in details stay on the server and are changed on the Homebridge website. */
export function PluginSettingsSheet({ plugin, own, onClose }: { plugin: Plugin; own: Bridge[]; onClose: () => void }) {
  const { api, toast, ask } = useApp();
  const [data, setData] = useState<Loaded | null>(null);
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = () => api.app<Loaded>('GET', `/app/settings?plugin=${encodeURIComponent(plugin.name)}`).then(setData);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [api, plugin.name]);

  const changed = data ? data.fields.filter((f) => f.key in edits && !same(edits[f.key], f.value)) : [];
  const save = async () => {
    setBusy(true); setError(null);
    try {
      await api.app('PUT', '/app/settings', { plugin: plugin.name, changes: Object.fromEntries(changed.map((f) => [f.key, edits[f.key]])) });
      await load();
      setEdits({}); setSaved(true);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const restart = async () => {
    setBusy(true);
    try {
      if (own.length) for (const b of own) await api.restartBridge(b.id); else await api.restart();
      toast(`${own.length ? plugin.displayName : 'Homebridge'} is restarting…`);
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); }
  };
  const close = async () => {
    if (changed.length && !(await ask({ title: 'Close without saving?', detail: `Changed: ${changed.map((f) => f.title).join(', ')}`, action: "Don't save" }))) return;
    onClose();
  };

  return (
    <Sheet title={plugin.displayName} onClose={close}>
      {!data && !error && <p class="muted">Loading the settings…</p>}
      {data?.state === 'unset' && <p class="muted">This plugin isn't set up yet. Do that on the Homebridge website first.</p>}
      {(data?.state === 'elsewhere' || (data?.state === 'ok' && !data.fields.length)) && <p class="muted">This plugin's settings can only be changed on the Homebridge website.</p>}
      {data?.fields.map((f) => (
        <div key={f.key} class="setting">
          {(f.type === 'rows' || f.type === 'choices') && <div class="list-label">{f.title}</div>}
          <div class="card org-list"><Control f={f} value={f.key in edits ? edits[f.key] : f.value} onChange={(v) => { setSaved(false); setEdits({ ...edits, [f.key]: v }); }} /></div>
          {f.description && <p class="muted small">{f.description}</p>}
        </div>
      ))}
      {data?.state === 'ok' && data.fields.length > 0 && data.elsewhere.length > 0 && <p class="muted small">On the Homebridge website: {data.elsewhere.join(', ')}.</p>}
      {error && <p class="error" role="alert">{error}</p>}
      {saved && !changed.length ? (
        <>
          <p class="all-good" role="status"><Icon name="check" size={20} /> Saved. {own.length ? 'Restart the plugin' : 'Restart Homebridge'} to use the new settings.</p>
          <button class="btn primary" disabled={busy} onClick={restart}>{own.length ? 'Restart plugin' : 'Restart Homebridge'}</button>
        </>
      ) : changed.length > 0 && <button class="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>}
      <button class="btn" onClick={close}>{saved && !changed.length ? 'Later' : 'Close'}</button>
    </Sheet>
  );
}
