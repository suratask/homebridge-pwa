import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../context';
import { usePoll } from '../hooks';
import { arrange, useLayout } from '../organizer';
import { degrees, fahrenheit } from '../units';
import { Icon } from '../components/Icon';
import { TrendChart, type Range } from '../components/TrendChart';

type Kind = 'temperature' | 'humidity' | 'dust' | 'co2';
interface Series { key: string; name: string; kind: Kind; device: string; type: string; latest: number | null; low: number; high: number; points: [number, number][] }
interface Answer { from: number; to: number; bucket: number; series: Series[]; problem: string | null }

const ranges: [Range, string][] = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']];
const kinds: Record<Kind, { label: string; least: number; floor?: number; show: (v: number) => string }> = {
  temperature: { label: 'Temperature', least: 4, show: (v) => `${Number.isInteger(v) ? v : v.toFixed(1)}°` },
  humidity: { label: 'Humidity', least: 10, floor: 0, show: (v) => `${Math.round(v)}%` },
  dust: { label: 'Fine dust (PM2.5), µg/m³', least: 10, floor: 0, show: (v) => String(Math.round(v)) },
  co2: { label: 'CO₂, ppm', least: 200, floor: 0, show: (v) => String(Math.round(v)) }
};
const order: Kind[] = ['temperature', 'humidity', 'dust', 'co2'];

export function Trends() {
  const { api } = useApp();
  const layout = useLayout();
  const [range, setRange] = useState<Range>('day');
  const { data, error, reload } = usePoll(async () => ({ range, answer: await api.app<Answer>('GET', `/app/trends?range=${range}`) }), 60_000);
  // Only for the names and rooms you gave them.
  const known = usePoll(() => api.accessories(), 5 * 60_000);
  useEffect(() => { reload(); }, [range, reload]);

  const mine = arrange(known.data ?? [], layout);
  const answer = data?.answer;
  const stale = !!data && data.range !== range;

  return (
    <>
      <div class="chips" role="group" aria-label="Time range">
        {ranges.map(([id, label]) => (
          <button key={id} class={`chip${range === id ? ' selected' : ''}`} aria-pressed={range === id} onClick={() => setRange(id)}>{label}</button>
        ))}
      </div>
      {(answer?.problem || (!answer && error)) && <p class="note"><Icon name="warn" size={18} /> {answer?.problem ?? error}</p>}
      {!answer && !error && <div class="card skeleton" style={{ height: '220px' }} />}
      {answer && answer.series.length === 0 && <p class="muted center empty-note">Temperature, humidity and air quality are recorded every 5 minutes. The first readings will show up here soon.</p>}
      {answer && data && (
        <div class={`trends${stale ? ' stale' : ''}`} aria-busy={stale}>
          {[...answer.series].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)).map((s) => {
            const k = kinds[s.kind];
            if (!k) return null;
            const own = mine.find((a) => a.type === s.type && a.device?.toUpperCase() === s.device);
            const name = own?.name ?? s.name;
            const f = s.kind === 'temperature' && fahrenheit();
            const conv = (v: number) => (f ? v * 9 / 5 + 32 : v);
            const text = (v: number) => (s.kind === 'temperature' ? degrees(v) : k.show(v));
            const points = s.points.map(([t, v]) => [t, conv(v)] as [number, number]);
            const step = Math.ceil(points.length / 24);
            return (
              <section key={s.key} class="card trend" aria-label={`${name}, ${k.label}`}>
                <div class="trend-head">
                  <div class="grow min0">
                    <h2 class="trend-name">{name}</h2>
                    <div class="muted small">{k.label}{own ? ` · ${own.room}` : ''}</div>
                  </div>
                  <div class="trend-now">
                    <div class="stat-value">{s.latest === null ? '–' : text(s.latest)}</div>
                    <div class="muted small">{s.latest === null ? 'No recent reading' : 'Now'}</div>
                  </div>
                </div>
                {points.length < 2
                  ? <p class="muted small">Collecting readings. A line appears after about 20 minutes.</p>
                  : <TrendChart label={`${name} ${k.label}`} points={points} from={answer.from} to={answer.to} bucket={answer.bucket} range={data.range}
                      least={f ? k.least * 2 : k.least} floor={k.floor} format={k.show} />}
                <div class="muted small">Low {text(s.low)} · High {text(s.high)}</div>
                {points.length > 1 && (
                  <details class="trend-table">
                    <summary>Show as a table</summary>
                    <table>
                      <thead><tr><th scope="col">Time</th><th scope="col">{k.label}</th></tr></thead>
                      <tbody>
                        {points.filter((_, i) => (points.length - 1 - i) % step === 0).reverse().map(([t, v]) => (
                          <tr key={t}><td>{new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td><td>{s.kind === 'temperature' && f ? `${Math.round(v)}°` : k.show(v)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                )}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
