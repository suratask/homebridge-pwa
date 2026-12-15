import { useLayoutEffect } from 'preact/hooks';
import { useApp } from '../context';
import { tapAction } from '../accessory';
import type { Arranged } from '../organizer';
import { onInRoom, roomClimate } from '../room';
import { Icon } from './Icon';
import { Tile } from './Tile';

interface Props {
  room: string;
  items: Arranged[];
  loaded: boolean;
  set: (a: Arranged, characteristic: string, value: unknown) => void;
  onTap: (a: Arranged) => void;
  onOpen: (a: Arranged) => void;
}

/** One room on its own, with a button that turns everything in it off. */
export function RoomPage({ room, items, loaded, set, onTap, onOpen }: Props) {
  const { ask } = useApp();
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [room]);
  const shown = items.filter((a) => !a.hidden);
  const on = onInRoom(items);
  const about = [roomClimate(items), on.length ? `${on.length} on` : ''].filter(Boolean).join(' · ');

  const allOff = async () => {
    const yes = await ask({ title: on.length === 1 ? `Turn off ${on[0].name}?` : `Turn off ${on.length} accessories in ${room}?`, detail: on.length === 1 ? undefined : on.map((a) => a.name).join(', '), action: 'Turn off' });
    if (yes) for (const a of on) { const off = tapAction(a); if (off) set(a, off.characteristic, off.value); }
  };

  return (
    <>
      <header class="header">
        <div class="min0">
          <a class="back-link" href="#/accessories"><Icon name="chevron" size={16} /> Accessories</a>
          <h1 class="room-title">{room}</h1>
          {about && <div class="muted">{about}</div>}
        </div>
        {on.length > 0 && <button class="btn pill" onClick={allOff}><Icon name="power" size={18} /> All off</button>}
      </header>
      {loaded && !shown.length && <p class="muted center empty-note">Nothing to show in this room.</p>}
      <div class="grid two">{shown.map((a) => <Tile key={a.id} a={a} onTap={onTap} onOpen={onOpen} showRoom={false} />)}</div>
    </>
  );
}
