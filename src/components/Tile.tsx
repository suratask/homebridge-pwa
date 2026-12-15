import { useRef } from 'preact/hooks';
import { describe, iconFor, isAlert, isOn, tapAction } from '../accessory';
import type { Arranged } from '../organizer';
import { Icon } from './Icon';

interface Props {
  a: Arranged;
  onTap: (a: Arranged) => void;
  /** Opens the details sheet: long-press or right-click, or any tap while editing. */
  onOpen?: (a: Arranged) => void;
  compact?: boolean;
  showRoom?: boolean;
  editing?: boolean;
  dragging?: boolean;
  onHandleDown?: (e: PointerEvent, a: Arranged) => void;
  /** Arrow keys on the handle move the tile earlier (-1) or later (1). */
  onMove?: (a: Arranged, dir: -1 | 1) => void;
}

const LONG_PRESS_MS = 450;

export function Tile({ a, onTap, onOpen, compact, showRoom = true, editing, dragging, onHandleDown, onMove }: Props) {
  const on = isOn(a);
  const action = tapAction(a);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const fired = useRef(false);
  const origin = useRef({ x: 0, y: 0 });

  const cancel = () => clearTimeout(timer.current);
  const press = {
    onPointerDown: (e: PointerEvent) => {
      if (!onOpen || editing) return;
      fired.current = false;
      origin.current = { x: e.clientX, y: e.clientY };
      timer.current = setTimeout(() => { fired.current = true; onOpen(a); }, LONG_PRESS_MS);
    },
    onPointerMove: (e: PointerEvent) => {
      if (Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) > 10) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    // Android and desktop send contextmenu for a long-press or right-click; the click after it is ignored.
    onContextMenu: (e: Event) => {
      if (!onOpen) return;
      e.preventDefault();
      cancel();
      if (!fired.current) { fired.current = true; onOpen(a); }
    },
    onClick: (e: Event) => {
      if (fired.current) { e.preventDefault(); fired.current = false; return; }
      if (editing && onOpen) onOpen(a);
      else if (action) onTap(a);
      else onOpen?.(a);
    }
  };

  const status = `${describe(a)}${a.battery?.low ? ' · Low battery' : ''}`;
  return (
    <div class={`tile${on ? ' on' : ''}${isAlert(a) ? ' alert' : ''}${compact ? ' compact' : ''}${editing ? ' editing' : ''}${dragging ? ' dragging' : ''}${a.hidden ? ' is-hidden' : ''}`} data-id={a.id}>
      <button class="tile-main" {...press}
        aria-label={`${a.name}, ${status}${editing ? ', edit' : ''}`}
        aria-pressed={!editing && action ? on : undefined}
        aria-haspopup={editing || !action ? 'dialog' : undefined}>
        <span class={`tile-icon${on ? (a.type === 'GarageDoorOpener' ? ' warm' : ' lit') : ''}`}><Icon name={iconFor(a)} size={compact ? 16 : 18} /></span>
        <span class="tile-text">
          <span class="tile-name">{a.name}</span>
          <span class="tile-status">{a.hidden ? 'Hidden' : status}</span>
        </span>
      </button>
      {!compact && showRoom && !editing && <span class="tile-room">{a.room}</span>}
      {a.favorite && !compact && !editing && <span class="tile-fav" aria-label="Favorite"><Icon name="star" size={12} filled /></span>}
      {editing && onHandleDown && (
        <button class="tile-handle" aria-label={`Drag to reorder ${a.name}`}
          onPointerDown={(e) => onHandleDown(e, a)} onClick={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            const dir = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : 0;
            if (dir && onMove) { e.preventDefault(); onMove(a, dir); }
          }}>
          <Icon name="grip" size={18} />
        </button>
      )}
    </div>
  );
}
