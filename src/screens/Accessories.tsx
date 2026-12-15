import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { arrange, roomsOf, sections, summarize, toggle, updateLayout, useLayout, type Arranged } from '../organizer';
import { useAccessories } from '../useAccessories';
import { isOn } from '../accessory';
import { roomLink } from '../room';
import { Tile } from '../components/Tile';
import { Icon } from '../components/Icon';
import { SummaryChips } from '../components/Summary';
import { AccessorySheet } from '../components/AccessorySheet';
import { RoomPage } from '../components/RoomPage';
import { RoomsSheet } from '../components/RoomsSheet';
import { PairingSheet } from '../components/PairingSheet';

interface Drag { section: string; id: string; order: string[] }

/** Saves a section's new order. Only order within a section matters. */
const saveOrder = (ids: string[]) => updateLayout((l) => ({ order: [...ids, ...l.order.filter((x) => !ids.includes(x))] }));

export function Accessories({ room }: { room: string | null }) {
  const { list, error, tap, set, reload } = useAccessories();
  const layout = useLayout();
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);

  // Coming back from a room returns to the same place in the list.
  const scroll = useRef(0);
  useLayoutEffect(() => { setOpenId(null); if (room === null && scroll.current) window.scrollTo(0, scroll.current); }, [room]);

  const all = useMemo(() => arrange(list ?? [], layout), [list, layout]);
  const summary = useMemo(() => summarize(all), [all]);
  const rooms = useMemo(() => roomsOf(all, layout), [all, layout]);
  const active = summary.find((s) => s.key === chip);

  const q = query.trim().toLowerCase();
  const hiddenCount = all.filter((a) => a.hidden).length;
  const visible = all.filter((a) =>
    (editing || showHidden || !a.hidden)
    && (!active || active.filter(a))
    && (!q || `${a.name} ${a.room} ${a.originalName} ${a.type}`.toLowerCase().includes(q)));
  const groups = sections(visible, layout);
  const open = all.find((a) => a.id === openId);

  // ---- Drag to reorder (grip handle in Edit mode) ----
  const onHandleDown = (sectionKey: string, ids: string[]) => (e: PointerEvent, a: Arranged) => {
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    dragRef.current = { section: sectionKey, id: a.id, order: ids };
    setDrag(dragRef.current);

    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (ev.clientY < 90) window.scrollBy(0, -12);
      else if (ev.clientY > window.innerHeight - 120) window.scrollBy(0, 12);
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-id]');
      const overId = over?.dataset.id;
      if (!overId || overId === d.id || over.closest<HTMLElement>('[data-section]')?.dataset.section !== d.section) return;
      const from = d.order.indexOf(d.id);
      const to = d.order.indexOf(overId);
      const order = d.order.filter((x) => x !== d.id);
      order.splice(to, 0, d.id);
      if (from === to) return;
      dragRef.current = { ...d, order };
      setDrag(dragRef.current);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      if (dragRef.current) saveOrder(dragRef.current.order);
      dragRef.current = null;
      setDrag(null);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  const moveBy = (ids: string[]) => (a: Arranged, dir: -1 | 1) => {
    const i = ids.indexOf(a.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    const next = [...ids];
    [next[i], next[j]] = [next[j], next[i]];
    saveOrder(next);
    // Keep focus on the handle that moved.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-id="${CSS.escape(a.id)}"] .tile-handle`)?.focus());
  };

  const details = open && <AccessorySheet a={open} rooms={rooms} set={set} onClose={() => setOpenId(null)} />;

  if (room !== null) {
    return (
      <>
        <RoomPage room={room} items={all.filter((a) => a.room === room)} loaded={list !== undefined} set={set} onTap={tap} onOpen={(x) => setOpenId(x.id)} />
        {details}
      </>
    );
  }

  return (
    <>
      <header class="header">
        <h1>Accessories</h1>
        <div class="row-gap">
          {editing && (
            <button class="btn round" aria-label="Edit rooms" onClick={() => setRoomsOpen(true)}><Icon name="sliders" size={20} /></button>
          )}
          {!editing && (
            <button class="btn pill" aria-label="Add to Apple Home" title="Add to Apple Home" onClick={() => setPairing(true)}><Icon name="qr" size={18} /></button>
          )}
          <button class={`btn pill${editing ? ' primary' : ''}`} onClick={() => setEditing(!editing)} aria-pressed={editing}>
            {editing ? 'Done' : 'Edit'}
          </button>
        </div>
      </header>

      <div class="toolbar">
      <label class="search">
        <Icon name="search" size={16} />
        <span class="sr-only">Search accessories</span>
        <input type="search" placeholder={list ? `Search ${all.length} accessories` : 'Search'} value={query}
          onInput={(e) => setQuery(e.currentTarget.value)} />
      </label>

      <div class="segmented" role="tablist" aria-label="Group by">
        <button role="tab" aria-selected={layout.view === 'rooms'} onClick={() => updateLayout(() => ({ view: 'rooms' }))}>Rooms</button>
        <button role="tab" aria-selected={layout.view === 'types'} onClick={() => updateLayout(() => ({ view: 'types' }))}>Types</button>
      </div>
      </div>

      {!editing && <SummaryChips items={summary} active={chip} onPick={(s) => setChip(chip === s.key ? null : s.key)} />}
      {editing && (
        <p class="edit-hint">
          Tap an accessory to rename it, move it to another room or hide it. Drag <Icon name="grip" size={14} /> to reorder.
        </p>
      )}

      {error && !list && (
        <section class="card empty">
          <p><strong>Couldn't load accessories.</strong> {error}</p>
          <p class="muted small">Accessory control needs insecure mode. Turn it on in the Homebridge UI under Settings → Homebridge Settings.</p>
          <button class="btn" onClick={reload}>Try again</button>
        </section>
      )}
      {list === undefined && !error && <div class="grid two">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} class="tile skeleton" />)}</div>}
      {list && groups.length === 0 && (
        <p class="muted center empty-note">{q || active ? 'No accessories match.' : 'No accessories yet.'}</p>
      )}

      <div class="acc-sections">
      {groups.map((g) => {
        const collapsed = layout.collapsed.includes(g.key) && !editing && !q && !active;
        const items = drag?.section === g.key
          ? drag.order.map((id) => g.items.find((a) => a.id === id)!).filter(Boolean)
          : g.items;
        const ids = g.items.map((a) => a.id);
        const onCount = g.items.filter((a) => !a.hidden && (a.category === 'lights' || a.category === 'power') && isOn(a)).length;
        return (
          <section key={g.key} class={`acc-section${g.items.length <= 3 ? ` span-${g.items.length}` : ''}`} data-section={g.key}>
            <div class="section-bar">
              {layout.view === 'rooms' && !editing ? (
                <a class="room-link" href={roomLink(g.title)} onClick={() => { scroll.current = window.scrollY; }}>
                  <h2>{g.title}</h2><Icon name="chevron" size={16} />
                </a>
              ) : <h2>{g.title}</h2>}
              <span class="muted small">{g.items.length}{onCount ? ` · ${onCount} on` : ''}</span>
              {!editing && (
                <button class="section-toggle" aria-expanded={!collapsed} aria-label={`${collapsed ? 'Show' : 'Hide'} ${g.title}`} onClick={() => toggle('collapsed', g.key)}>
                  <span class={`chev${collapsed ? '' : ' open'}`}><Icon name="chevron" size={16} /></span>
                </button>
              )}
            </div>
            {!collapsed && (
              <div class="grid two">
                {items.map((a) => (
                  <Tile key={a.id} a={a} onTap={tap} onOpen={(x) => setOpenId(x.id)}
                    showRoom={layout.view === 'types'} editing={editing} dragging={drag?.id === a.id}
                    onHandleDown={onHandleDown(g.key, ids)} onMove={moveBy(ids)} />
                ))}
              </div>
            )}
          </section>
        );
      })}
      </div>

      {!editing && hiddenCount > 0 && (
        <button class="btn plain hidden-toggle" onClick={() => setShowHidden(!showHidden)}>
          <Icon name="eyeOff" size={16} /> {showHidden ? 'Hide' : 'Show'} {hiddenCount} hidden accessor{hiddenCount === 1 ? 'y' : 'ies'}
        </button>
      )}

      {details}
      {pairing && <PairingSheet onClose={() => setPairing(false)} />}
      {roomsOpen && <RoomsSheet rooms={rooms} list={all} onClose={() => setRoomsOpen(false)} />}
    </>
  );
}
