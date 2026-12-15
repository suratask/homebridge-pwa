import { releases, version } from '../changelog';
import { Sheet } from './Sheet';

export function WhatsNewSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="What's new" onClose={onClose}>
      <p class="muted small">You're using version {version}.</p>
      {releases.map((r) => (
        <section key={r.version} class="release">
          <h3>{r.version} <span class="muted small">{new Date(`${r.date}T12:00`).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })}</span></h3>
          <ul>{r.items.map((i) => <li key={i}>{i}</li>)}</ul>
        </section>
      ))}
      <button class="btn" onClick={onClose}>Close</button>
    </Sheet>
  );
}
