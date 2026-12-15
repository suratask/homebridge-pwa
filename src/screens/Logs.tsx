import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useApp } from '../context';
import { levelOf, parseLine, type Level } from '../ansi';
import { Icon } from '../components/Icon';

interface Line { id: number; time?: string; tag?: string; message: string; level: Level }

const MAX_LINES = 1000;
type Filter = 'all' | 'garage' | 'warn' | 'error';
const filters: [Filter, string][] = [['all', 'All'], ['garage', 'Garage'], ['warn', 'Warnings'], ['error', 'Errors']];

// Homebridge lines look like: [12/15/2026, 6:42:07 PM] [ratgdo] Garage Door: closed
const SHAPE = /^\[([^\]]+)\]\s+\[([^\]]+)\]\s?(.*)$/;

/** Gives each plugin its own steady colour. */
function tagStyle(tag: string) {
  const hue = [...tag].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7);
  return { color: `hsl(${hue} 85% 74%)`, background: `hsl(${hue} 45% 17%)` };
}

let nextId = 0;
function toLine(raw: string): Line {
  const segments = parseLine(raw);
  const text = segments.map((s) => s.text).join('');
  const m = SHAPE.exec(text);
  const level = levelOf(segments);
  if (!m) return { id: nextId++, message: text, level };
  const time = m[1].includes(', ') ? m[1].split(', ')[1] : m[1];
  return { id: nextId++, time, tag: m[2], message: m[3], level };
}

export function Logs() {
  const { api } = useApp();
  const [lines, setLines] = useState<Line[]>([]);
  const [live, setLive] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const buffer = useRef<Line[]>([]);
  const carry = useRef('');
  const liveRef = useRef(live);
  liveRef.current = live;
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    buffer.current = [];
    carry.current = '';
    return api.tailLog((chunk) => {
      const parts = (carry.current + chunk).split('\n');
      carry.current = parts.pop() ?? '';
      const fresh = parts.map((p) => p.replace(/\r/g, '')).filter((p) => p.trim()).map(toLine);
      if (!fresh.length) return;
      buffer.current = [...buffer.current, ...fresh].slice(-MAX_LINES);
      if (liveRef.current) setLines(buffer.current);
    });
  }, [api]);

  // Catch up on anything that arrived while paused.
  useEffect(() => { if (live) setLines(buffer.current); }, [live]);

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => lines.filter((l) =>
    (filter === 'all'
      || (filter === 'garage' && /ratgdo|garage/i.test(`${l.tag} ${l.message}`))
      || (filter === 'warn' && l.level === 'warn')
      || (filter === 'error' && l.level === 'error'))
    && (!q || `${l.tag ?? ''} ${l.message}`.toLowerCase().includes(q))), [lines, filter, q]);

  // Keep the newest line in view unless the person has scrolled up to read.
  useLayoutEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [shown]);

  const share = async () => {
    const text = buffer.current.map((l) => `${l.time ? `[${l.time}] ` : ''}${l.tag ? `[${l.tag}] ` : ''}${l.message}`).join('\n');
    if (navigator.share) {
      try { await navigator.share({ title: 'Homebridge log', text }); } catch { /* the person cancelled */ }
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'homebridge.log' });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div class="logs-screen">
      <header class="header">
        <h1>Logs</h1>
        <div class="row-gap">
          <button class={`btn pill live${live ? ' on' : ''}`} aria-pressed={live} onClick={() => setLive(!live)}>
            <span class="dot" aria-hidden="true" />{live ? 'Live' : 'Paused'}
          </button>
          <button class="btn round" aria-label="Share log" onClick={share}><Icon name="share" size={19} /></button>
        </div>
      </header>

      <div class="toolbar">
      <label class="search">
        <Icon name="search" size={16} />
        <span class="sr-only">Search logs</span>
        <input type="search" placeholder="Search logs or plugin" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
      </label>

      <div class="chips" role="group" aria-label="Filter">
        {filters.map(([id, label]) => (
          <button key={id} class={`chip${filter === id ? ' selected' : ''}`} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      </div>

      <div class="log-box" ref={box} role="log" aria-live={live ? 'polite' : 'off'}
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
        {shown.length === 0 && <div class="log-empty muted">{lines.length ? 'No lines match.' : 'Waiting for log output…'}</div>}
        {shown.map((l) => (
          <div key={l.id} class={`log-line ${l.level}`}>
            {(l.time || l.tag) && (
              <div class="log-meta">
                {l.time && <span class="log-time">{l.time}</span>}
                {l.tag && <span class="log-tag" style={tagStyle(l.tag)}>{l.tag}</span>}
              </div>
            )}
            <div class="log-msg">{l.message}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
