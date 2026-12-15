import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { niceTicks, segments, timeTicks, widen } from '../chart';

export type Range = 'day' | 'week' | 'month';
interface Props {
  label: string;
  points: [number, number][];
  from: number;
  to: number;
  bucket: number;
  range: Range;
  /** The smallest span the side scale may show, and the lowest value that makes sense. */
  least: number;
  floor?: number;
  format: (v: number) => string;
}

const H = 150;
const TOP = 8;
const BOTTOM = 24;

const when = (t: number, range: Range) => new Date(t).toLocaleString([], range === 'day'
  ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', month: range === 'month' ? 'short' : undefined, day: range === 'month' ? 'numeric' : undefined, hour: 'numeric' });
const tickText = (t: number, range: Range) => new Date(t).toLocaleString([], range === 'day'
  ? { hour: 'numeric' } : range === 'week' ? { weekday: 'short' } : { month: 'short', day: 'numeric' });

export function TrendChart({ label, points, from, to, bucket, range, least, floor, format }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const values = points.map((p) => p[1]);
  const ticks = niceTicks(...widen(Math.min(...values), Math.max(...values), least, floor));
  const [lo, hi] = [ticks[0], ticks[ticks.length - 1]];
  const left = Math.max(...ticks.map((t) => format(t).length)) * 8 + 8;
  const right = width - 8;
  const x = (t: number) => left + ((t - from) / (to - from)) * (right - left);
  const y = (v: number) => TOP + (1 - (v - lo) / (hi - lo)) * (H - TOP - BOTTOM);
  const lines = segments(points, bucket);
  const last = points[points.length - 1];
  const i = picked === null ? null : Math.min(picked, points.length - 1);
  const at = i === null ? null : points[i];

  const nearest = (clientX: number) => {
    const px = clientX - box.current!.getBoundingClientRect().left;
    let best = 0;
    points.forEach((p, n) => { if (Math.abs(x(p[0]) - px) < Math.abs(x(points[best][0]) - px)) best = n; });
    setPicked(best);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const cur = i ?? points.length - 1;
    const next = { ArrowLeft: cur - 1, ArrowRight: cur + 1, Home: 0, End: points.length - 1 }[e.key];
    if (e.key === 'Escape') setPicked(null);
    if (next === undefined) return;
    e.preventDefault();
    setPicked(Math.max(0, Math.min(points.length - 1, next)));
  };

  // Labels along the bottom are dropped when they would touch or run off the edge.
  let edge = -Infinity;
  const bottom = timeTicks(from, to, range).flatMap((t) => {
    const text = tickText(t, range);
    const half = text.length * 3.8;
    const px = x(t);
    if (px - half < edge + 8 || px + half > width || px < left) return [];
    edge = px + half;
    return [{ px, text }];
  });

  return (
    <div class="chart" ref={box} tabIndex={0} role="slider" aria-label={`${label} chart. Use the arrow keys to read values.`}
      aria-valuemin={0} aria-valuemax={points.length - 1} aria-valuenow={i ?? points.length - 1}
      aria-valuetext={(([t, v]) => `${format(v)}, ${when(t, range)}`)(at ?? last)}
      onKeyDown={onKeyDown} onBlur={() => setPicked(null)}
      onPointerMove={(e) => nearest(e.clientX)} onPointerDown={(e) => nearest(e.clientX)} onPointerLeave={() => setPicked(null)}>
      {width > 0 && (
        <svg width={width} height={H} aria-hidden="true">
          {ticks.map((t) => (
            <g key={t}>
              <line class="chart-grid" x1={left} x2={right} y1={y(t)} y2={y(t)} />
              <text class="chart-text" x={left - 8} y={y(t)} dy="0.35em" text-anchor="end">{format(t)}</text>
            </g>
          ))}
          {bottom.map((b) => <text key={b.px} class="chart-text" x={b.px} y={H - 4} text-anchor="middle">{b.text}</text>)}
          {at && <line class="chart-cross" x1={x(at[0])} x2={x(at[0])} y1={TOP} y2={H - BOTTOM} />}
          {lines.map((s) => (s.length > 1
            ? <path key={s[0][0]} class="chart-line" d={s.map((p, n) => `${n ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join('')} />
            : <circle key={s[0][0]} class="chart-dot" cx={x(s[0][0])} cy={y(s[0][1])} r={2} />))}
          {(([t, v]) => <circle class="chart-dot ring" cx={x(t)} cy={y(v)} r={5} />)(at ?? last)}
        </svg>
      )}
      {at && (
        <div class="chart-tip" style={{ left: `${Math.min(Math.max(x(at[0]), 60), width - 60)}px` }}>
          <strong>{format(at[1])}</strong><span>{when(at[0], range)}</span>
        </div>
      )}
    </div>
  );
}
