import { useMemo, useState } from 'preact/hooks';
import type { Accessory } from '../api';
import { useStored } from '../hooks';
import { useAccessories } from '../useAccessories';
import { Tile } from '../components/Tile';
import { Icon } from '../components/Icon';

export function Accessories() {
  const { list, error, tap, reload } = useAccessories();
  const [room, setRoom] = useState('All');
  const [query, setQuery] = useState('');
  const [favorites, setFavorites] = useStored<string[]>('hb.favorites', []);

  const rooms = useMemo(() => ['All', ...new Set((list ?? []).map((a) => a.room))], [list]);
  const q = query.trim().toLowerCase();
  const shown = (list ?? []).filter((a) =>
    (room === 'All' || a.room === room) && (!q || a.name.toLowerCase().includes(q) || a.room.toLowerCase().includes(q)));

  const star = (a: Accessory) =>
    setFavorites(favorites.includes(a.id) ? favorites.filter((id) => id !== a.id) : [...favorites, a.id]);

  return (
    <>
      <header class="header">
        <h1>Accessories</h1>
      </header>

      <label class="search">
        <Icon name="search" size={16} />
        <span class="sr-only">Search accessories</span>
        <input type="search" placeholder={list ? `Search ${list.length} accessories` : 'Search'} value={query}
          onInput={(e) => setQuery(e.currentTarget.value)} />
      </label>

      <div class="chips" role="group" aria-label="Rooms">
        {rooms.map((r) => (
          <button key={r} class={`chip${r === room ? ' selected' : ''}`} aria-pressed={r === room} onClick={() => setRoom(r)}>{r}</button>
        ))}
      </div>

      {error && !list && (
        <section class="card empty">
          <p><strong>Couldn't load accessories.</strong> {error}</p>
          <p class="muted small">Homebridge must run in insecure mode (-I) for accessory control. Turn it on in the Homebridge UI under Settings.</p>
          <button class="btn" onClick={reload}>Try again</button>
        </section>
      )}
      {list === undefined && !error && <div class="grid two">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} class="tile skeleton" />)}</div>}
      {list && shown.length === 0 && <p class="muted center">No accessories match.</p>}

      <div class="grid two">
        {shown.map((a) => <Tile key={a.id} a={a} onTap={tap} starred={favorites.includes(a.id)} onStar={star} />)}
      </div>
    </>
  );
}
