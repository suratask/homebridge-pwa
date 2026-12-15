import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../context';
import { usePoll } from '../hooks';
import { Trends } from './Trends';
import { Icon, type IconName } from '../components/Icon';

export interface ActivityEvent { t: number; kind: string; name: string; text: string }
type Filter = 'all' | 'doors' | 'motion' | 'other';
const filters: [Filter, string][] = [['all', 'All'], ['doors', 'Doors & Locks'], ['motion', 'Motion'], ['other', 'Other']];

const groupOf = (kind: string): Filter => (['contact', 'garage', 'garageSensor', 'lock', 'alarm'].includes(kind) ? 'doors'
  : kind === 'motion' || kind === 'occupancy' ? 'motion' : 'other');
const icons: Record<string, IconName> = {
  contact: 'door', garage: 'garage', garageSensor: 'garage', lock: 'lock', alarm: 'shield', motion: 'motion', occupancy: 'motion',
  smoke: 'warn', co: 'warn', leak: 'drop', battery: 'battery', plugin: 'box'
};

function dayOf(t: number) {
  const d = new Date(t);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (t >= start.getTime()) return 'Today';
  start.setDate(start.getDate() - 1); // not minus 24 hours: days can be 23 or 25 hours long
  if (t >= start.getTime()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}

export function Activity() {
  const [view, setView] = useState<'events' | 'trends'>('events');
  return (
    <>
      <header class="header"><h1>Activity</h1></header>
      <div class="segmented" role="group" aria-label="Show">
        <button aria-pressed={view === 'events'} onClick={() => setView('events')}>Events</button>
        <button aria-pressed={view === 'trends'} onClick={() => setView('trends')}>Trends</button>
      </div>
      {view === 'events' ? <Events /> : <Trends />}
    </>
  );
}

function Events() {
  const { api, ask, fail } = useApp();
  const { data, error, reload } = usePoll(() => api.app<{ events: ActivityEvent[]; problem: string | null }>('GET', '/app/activity'), 15000);
  const [filter, setFilter] = useState<Filter>('all');

  const days = useMemo(() => {
    const out: [string, ActivityEvent[]][] = [];
    for (const e of data?.events ?? []) {
      if (filter !== 'all' && groupOf(e.kind) !== filter) continue;
      const day = dayOf(e.t);
      if (out.at(-1)?.[0] !== day) out.push([day, []]);
      out.at(-1)![1].push(e);
    }
    return out;
  }, [data, filter]);

  const clear = async () => {
    if (!(await ask({ title: 'Clear all activity?', action: 'Clear', detail: 'This clears it for everyone who uses this app.' }))) return;
    try { await api.app('DELETE', '/app/activity'); } catch (e) { fail(e); }
    reload();
  };

  return (
    <>
      <div class="chips" role="group" aria-label="Filter">
        {filters.map(([id, label]) => (
          <button key={id} class={`chip${filter === id ? ' selected' : ''}`} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      {(data?.problem || (!data && error)) && <p class="note"><Icon name="warn" size={18} /> {data?.problem ?? error}</p>}
      {!data && !error && <div class="card skeleton" style={{ height: '128px' }} />}
      {data && days.length === 0 && <p class="muted center empty-note">{data.events.length ? 'Nothing of this kind yet.' : 'Doors, motion and alarms will show up here as they happen.'}</p>}
      {days.map(([day, events]) => (
        <section key={day} class="stack">
          <h2 class="list-label">{day}</h2>
          <ul class="card events">
            {events.map((e, i) => (
              <li key={`${e.t}-${i}`} class="event">
                <Icon name={icons[e.kind] ?? 'sensor'} size={18} />
                <span class="grow min0"><span class="event-name">{e.name}</span> <span class="muted">{e.text}</span></span>
                <time class="muted small" dateTime={new Date(e.t).toISOString()}>{new Date(e.t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!!data?.events.length && <p class="muted small center">Checked every 15 seconds, so very short events can be missed. Kept for up to 30 days.</p>}
      {!!data?.events.length && api.admin && <button class="btn plain" onClick={clear}><Icon name="trash" size={18} /> Clear activity</button>}
    </>
  );
}
