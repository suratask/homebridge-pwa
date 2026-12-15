import { useState } from 'preact/hooks';
import { formatUptime, tapAction } from '../accessory';
import { useApp } from '../context';
import { usePoll } from '../hooks';
import { arrange, favoritesOf, roomsOf, summarize, useLayout, type Arranged } from '../organizer';
import { useAccessories } from '../useAccessories';
import { GarageCard } from '../components/GarageCard';
import { CameraPicture } from '../components/CameraPicture';
import { NightCard, NightSheet, useNightItems } from '../components/NightCheck';
import { Tile } from '../components/Tile';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { SummaryChips } from '../components/Summary';
import { AccessorySheet } from '../components/AccessorySheet';
import { PairingSheet } from '../components/PairingSheet';
import { BackupSheet } from '../components/BackupSheet';
import { NotificationsSheet } from '../components/NotificationsSheet';
import { WhatsNewSheet } from '../components/WhatsNewSheet';
import { isUnseen, markSeen, version } from '../changelog';
import { getTheme, setTheme, type Theme } from '../theme';
import { getUnit, setUnit, type Unit } from '../units';

/** Finds the light that belongs to a garage door: same room, with "light" or "garage" in its name. */
function lightFor(door: Arranged, list: Arranged[]) {
  return list.find((a) => a.type === 'Lightbulb' && a.room === door.room && /light|garage/i.test(a.name));
}

const cameraName = (a: Arranged) => (/camera/i.test(a.name) ? a.name : `${a.name} camera`);

export function Home() {
  const { api, fail, toast, signOut } = useApp();
  const status = usePoll(() => api.status(), 10000, fail);
  const { list, set, tap } = useAccessories();
  const layout = useLayout();
  const [openId, setOpenId] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [sheet, setSheet] = useState<'pairing' | 'backup' | 'notifications' | 'new' | 'night' | null>(null);
  const [theme, pickTheme] = useState(getTheme);
  const [unseen, setUnseen] = useState(isUnseen);
  const showNew = () => { setMenu(false); setSheet('new'); markSeen(); setUnseen(false); };
  const [unit, pickUnit] = useState(getUnit);

  const s = status.data;
  const all = arrange(list ?? [], layout);
  useNightItems(all, list !== undefined);
  // One picture per camera, under the name of its first tile.
  const cameras = [...new Map(all.filter((a) => a.camera && !a.hidden).map((a) => [a.camera!, a] as const).reverse()).values()].reverse();
  const doors = all.filter((a) => a.type === 'GarageDoorOpener' && !a.hidden);
  // Favorites in the order they were starred; until there are any, suggest a few switchable ones
  // (narrow screens show the first three, see .suggested).
  const favs = layout.favorites.length
    ? favoritesOf(all, layout)
    : all.filter((a) => a.type !== 'GarageDoorOpener' && !a.hidden && tapAction(a)).slice(0, 8);
  const open = all.find((a) => a.id === openId);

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

      {unseen && (
        <section class="card banner">
          <span class="banner-icon"><Icon name="star" size={22} /></span>
          <div class="grow"><div class="banner-title">Updated to version {version}</div></div>
          <button class="btn pill" onClick={showNew}>What's new</button>
        </section>
      )}
      {list === undefined && <div class="card skeleton" style={{ height: '120px' }} />}
      <SummaryChips items={summarize(all)} />
      {list && <NightCard all={all} onOpen={() => setSheet('night')} />}
      <div class="home-top">
      {doors.map((d) => <GarageCard key={d.id} door={d} light={lightFor(d, all)} set={set} />)}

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
      </div>

      {favs.length > 0 && (
        <section>
          <div class="section-head">
            <h2>{layout.favorites.length ? 'Favorites' : 'Suggested'}</h2>
            <a href="#/accessories">See all</a>
          </div>
          <div class={`grid three${layout.favorites.length ? '' : ' suggested'}`}>
            {favs.map((a) => <Tile key={a.id} a={a} onTap={tap} onOpen={(x) => setOpenId(x.id)} compact />)}
          </div>
        </section>
      )}

      {cameras.map((c) => (
        <section key={c.camera}>
          <div class="section-head"><h2>{cameraName(c)}</h2></div>
          <CameraPicture camera={c.camera!} name={cameraName(c)} />
        </section>
      ))}

      {open && <AccessorySheet a={open} rooms={roomsOf(all, layout)} set={set} onClose={() => setOpenId(null)} />}

      {sheet === 'pairing' && <PairingSheet onClose={() => setSheet(null)} />}
      {sheet === 'night' && <NightSheet all={all} set={set} onNotifications={() => setSheet('notifications')} onClose={() => setSheet(null)} />}
      {sheet === 'new' && <WhatsNewSheet onClose={() => setSheet(null)} />}
      {sheet === 'backup' && <BackupSheet onClose={() => setSheet(null)} />}
      {sheet === 'notifications' && <NotificationsSheet onClose={() => setSheet(null)} />}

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
              <button class="btn" onClick={() => { setMenu(false); setSheet('notifications'); }}><Icon name="bell" /> Notifications</button>
              <button class="btn" onClick={() => { setMenu(false); setSheet('pairing'); }}><Icon name="qr" /> Add to Apple Home</button>
              <button class="btn" onClick={() => { setMenu(false); setSheet('backup'); }}><Icon name="download" /> Back up Homebridge</button>
              <div class="units" role="group" aria-label="Temperature">
                <Icon name="temp" /> <span class="grow">Temperature</span>
                {([['auto', 'Auto'], ['F', '°F'], ['C', '°C']] as [Unit, string][]).map(([u, label]) => (
                  <button key={u} class={`chip${unit === u ? ' selected' : ''}`} aria-pressed={unit === u} onClick={() => { setUnit(u); pickUnit(u); }}>{label}</button>
                ))}
              </div>
              <div class="units" role="group" aria-label="Appearance">
                <Icon name="contrast" /> <span class="grow">Appearance</span>
                {([['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']] as [Theme, string][]).map(([t, label]) => (
                  <button key={t} class={`chip${theme === t ? ' selected' : ''}`} aria-pressed={theme === t} onClick={() => { setTheme(t); pickTheme(t); }}>{label}</button>
                ))}
              </div>
              <button class="btn" onClick={showNew}><Icon name="star" /> What's new <span class="muted small">{version}</span></button>
              <button class="btn" onClick={() => setConfirmRestart(true)}><Icon name="restart" /> Restart Homebridge</button>
              <button class="btn" onClick={signOut}><Icon name="power" /> {api.demo ? 'Leave demo' : 'Sign out'}</button>
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}
