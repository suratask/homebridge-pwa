import { useState } from 'preact/hooks';
import type { Accessory } from '../api';
import { formatUptime, tapAction } from '../accessory';
import { useApp } from '../context';
import { usePoll, useStored } from '../hooks';
import { useAccessories } from '../useAccessories';
import { GarageCard } from '../components/GarageCard';
import { Tile } from '../components/Tile';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';

/** Finds the light that belongs to a garage door: same room, with "light" or "garage" in its name. */
function lightFor(door: Accessory, list: Accessory[]) {
  return list.find((a) => a.type === 'Lightbulb' && a.room === door.room && /light|garage/i.test(a.name));
}

export function Home() {
  const { api, fail, toast, signOut } = useApp();
  const status = usePoll(() => api.status(), 10000, fail);
  const { list, set, tap } = useAccessories();
  const [favorites] = useStored<string[]>('hb.favorites', []);
  const [menu, setMenu] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);

  const s = status.data;
  const doors = list?.filter((a) => a.type === 'GarageDoorOpener') ?? [];
  const favs = favorites.length
    ? (list ?? []).filter((a) => favorites.includes(a.id))
    : (list ?? []).filter((a) => a.type !== 'GarageDoorOpener' && tapAction(a)).slice(0, 3);

  const restart = async () => {
    setMenu(false);
    setConfirmRestart(false);
    try {
      await api.restart();
      toast('Homebridge is restarting…');
    } catch (e) { fail(e); }
  };

  const stateText = !s ? 'Connecting…' : s.state === 'up' ? 'Running' : s.state === 'pending' ? 'Starting' : s.state === 'down' ? 'Stopped' : 'Unknown';

  return (
    <>
      <header class="header">
        <div>
          <div class="server-line">
            <span class={`dot ${s?.state === 'up' ? 'ok' : s ? 'warn' : ''}`} aria-hidden="true" />
            {api.host} · {stateText}
          </div>
          <h1>Home</h1>
        </div>
        <button class="btn round" aria-label="Server options" onClick={() => setMenu(true)}><Icon name="more" size={22} /></button>
      </header>

      {list === undefined && <div class="card skeleton" style={{ height: '276px' }} />}
      {list && doors.length === 0 && (
        <section class="card empty">
          <Icon name="garage" size={28} />
          <p><strong>No garage door found.</strong> Add one with a plugin such as homebridge-ratgdo, then it shows up here.</p>
        </section>
      )}
      {doors.map((d) => <GarageCard key={d.id} door={d} light={lightFor(d, list!)} set={set} />)}

      <div class="stats">
        <div class="card stat">
          <div class="stat-label">CPU</div>
          <div class="stat-value">{s ? `${s.cpu}%` : '–'}</div>
          <div class="meter"><div style={{ width: `${s?.cpu ?? 0}%`, background: 'var(--green)' }} /></div>
        </div>
        <div class="card stat">
          <div class="stat-label">Memory</div>
          <div class="stat-value">{s ? `${s.ram}%` : '–'}</div>
          <div class="meter"><div style={{ width: `${s?.ram ?? 0}%`, background: 'var(--blue)' }} /></div>
        </div>
        <div class="card stat">
          <div class="stat-label">Uptime</div>
          <div class="stat-value">{s ? formatUptime(s.uptimeSec) : '–'}</div>
          <div class="stat-foot">{s?.homebridgeVersion ? `v${s.homebridgeVersion}` : ''}{s?.nodeVersion ? ` · Node ${s.nodeVersion.split('.')[0]}` : ''}</div>
        </div>
      </div>

      {favs.length > 0 && (
        <section>
          <div class="section-head">
            <h2>Favorites</h2>
            <a href="#/accessories">See all</a>
          </div>
          <div class="grid three">
            {favs.map((a) => <Tile key={a.id} a={a} onTap={tap} compact />)}
          </div>
        </section>
      )}

      {menu && (
        <Sheet title="Server" onClose={() => { setMenu(false); setConfirmRestart(false); }}>
          <div class="sheet-info muted">
            {api.host}{s?.homebridgeVersion ? ` · Homebridge ${s.homebridgeVersion}` : ''}{api.demo ? ' · Demo data' : ''}
          </div>
          {confirmRestart ? (
            <div class="stack">
              <p>Restart Homebridge now? Accessories stop responding for about a minute.</p>
              <button class="btn danger" onClick={restart}>Restart</button>
              <button class="btn" onClick={() => setConfirmRestart(false)}>Cancel</button>
            </div>
          ) : (
            <div class="stack">
              <button class="btn" onClick={() => setConfirmRestart(true)}><Icon name="restart" /> Restart Homebridge</button>
              <button class="btn" onClick={signOut}><Icon name="power" /> {api.demo ? 'Leave demo' : 'Sign out'}</button>
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}
