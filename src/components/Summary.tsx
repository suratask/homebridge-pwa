import type { Summary } from '../organizer';

/** The row of status chips ("3 lights on", "Front Door unlocked"). Tapping one filters to it. */
export function SummaryChips({ items, active, onPick }: { items: Summary[]; active?: string | null; onPick?: (s: Summary) => void }) {
  if (!items.length) return null;
  return (
    <div class="summary" role="group" aria-label="Status">
      {items.map((s) => (
        onPick ? (
          <button key={s.key} class={`summary-chip ${s.tone}${active === s.key ? ' selected' : ''}`} aria-pressed={active === s.key} onClick={() => onPick(s)}>
            {s.label}
          </button>
        ) : (
          <span key={s.key} class={`summary-chip ${s.tone}`}>{s.label}</span>
        )
      ))}
    </div>
  );
}
