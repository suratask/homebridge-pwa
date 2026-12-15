import { useEffect, useState } from 'preact/hooks';

/** A slider that only sends its value when the person lets go. */
export function Slider({ label, value, min = 0, max = 100, step = 1, unit = '%', onCommit }: {
  label: string; value: number; min?: number; max?: number; step?: number; unit?: string; onCommit: (v: number) => void;
}) {
  const [v, setV] = useState(value);
  const [dragging, setDragging] = useState(false);
  useEffect(() => { if (!dragging) setV(value); }, [value, dragging]);
  return (
    <label class="slider">
      <span class="slider-head"><span>{label}</span><span class="slider-value">{Math.round(v)}{unit}</span></span>
      <input type="range" min={min} max={max} step={step} value={v}
        style={{ '--at': `${((v - min) / (max - min)) * 100}%` }}
        onPointerDown={() => setDragging(true)}
        onInput={(e) => setV(Number(e.currentTarget.value))}
        onChange={(e) => { setDragging(false); onCommit(Number(e.currentTarget.value)); }} />
    </label>
  );
}
