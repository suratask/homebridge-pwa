import { useState } from 'preact/hooks';
import { renameRoom, resetLayout, updateLayout, type Arranged } from '../organizer';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

export function RoomsSheet({ rooms, list, onClose }: { rooms: string[]; list: Arranged[]; onClose: () => void }) {
  const [confirmReset, setConfirmReset] = useState(false);

  const move = (i: number, dir: -1 | 1) => {
    const next = [...rooms];
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    updateLayout(() => ({ roomOrder: next }));
  };

  return (
    <Sheet title="Rooms" onClose={onClose}>
      <p class="muted small">Rename rooms or change their order. Move an accessory to another room from its details.</p>
      <ul class="card list">
        {rooms.map((r, i) => (
          <li key={r} class="row room-row">
            <input class="room-name" defaultValue={r} aria-label={`Rename ${r}`}
              onBlur={(e) => renameRoom(r, e.currentTarget.value)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
            <span class="muted small">{list.filter((a) => a.room === r).length}</span>
            <button class="btn icon-btn" aria-label={`Move ${r} up`} disabled={i === 0} onClick={() => move(i, -1)}>
              <span style={{ transform: 'rotate(-90deg)', display: 'inline-flex' }}><Icon name="chevron" size={18} /></span>
            </button>
            <button class="btn icon-btn" aria-label={`Move ${r} down`} disabled={i === rooms.length - 1} onClick={() => move(i, 1)}>
              <span style={{ transform: 'rotate(90deg)', display: 'inline-flex' }}><Icon name="chevron" size={18} /></span>
            </button>
          </li>
        ))}
      </ul>
      {confirmReset ? (
        <div class="stack">
          <p>Undo all renaming, moving, ordering and hiding on this device?</p>
          <button class="btn danger" onClick={() => { resetLayout(); setConfirmReset(false); onClose(); }}>Reset</button>
          <button class="btn" onClick={() => setConfirmReset(false)}>Cancel</button>
        </div>
      ) : (
        <button class="btn" onClick={() => setConfirmReset(true)}><Icon name="restart" /> Reset organizing</button>
      )}
    </Sheet>
  );
}
