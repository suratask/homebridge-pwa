import { useEffect, useState } from 'preact/hooks';
import { describe, iconFor } from '../accessory';
import { useApp } from '../context';
import { useStored } from '../hooks';
import { candidates, needsAttention, nightItems, nightSummary, settle } from '../night';
import { toggle, useLayout, type Arranged } from '../organizer';
import { defaultPrefs, isSubscribed, type Prefs } from '../push';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

const SENT = 'hb.nightSent';

/** Tells the server what to check at bedtime, whenever that changes. */
export function useNightItems(all: Arranged[], loaded: boolean) {
  const { api, synced } = useApp();
  const { nightSkip } = useLayout();
  const items = loaded && synced && !api.demo ? JSON.stringify(nightItems(all, nightSkip)) : null;
  useEffect(() => {
    if (!items || items === '[]' || localStorage.getItem(SENT) === `${api.user}${items}`) return;
    const t = setTimeout(() => {
      api.app('PUT', '/app/night', { items: JSON.parse(items) })
        .then(() => localStorage.setItem(SENT, `${api.user}${items}`)).catch(() => { /* sent again next time */ });
    }, 2000);
    return () => clearTimeout(t);
  }, [api, items]);
}

/** One line on Home. */
export function NightCard({ all, onOpen }: { all: Arranged[]; onOpen: () => void }) {
  const { nightSkip } = useLayout();
  const found = needsAttention(all, nightSkip);
  if (!candidates(all).length) return null;
  return (
    <button class="card banner night-card" onClick={onOpen}>
      <span class={`banner-icon ${found.length ? 'warn' : 'ok'}`}><Icon name={found.length ? 'moon' : 'check'} size={22} /></span>
      <span class="grow min0">
        <span class="banner-title">Night check</span>
        <span class="muted small">{nightSummary(found)}</span>
      </span>
      <Icon name="chevron" size={16} />
    </button>
  );
}

interface Props { all: Arranged[]; set: (a: Arranged, characteristic: string, value: unknown) => void; onNotifications: () => void; onClose: () => void }

export function NightSheet({ all, set, onNotifications, onClose }: Props) {
  const { api } = useApp();
  const { nightSkip } = useLayout();
  const [prefs] = useStored<Prefs>('hb.push', defaultPrefs);
  const [reminder, setReminder] = useState(false);
  const [unseen, setUnseen] = useState<string[]>([]);
  useEffect(() => {
    isSubscribed().then((on) => {
      setReminder(on && !!prefs.night);
      if (on && prefs.night) api.app<{ unseen: string[] }>('GET', '/app/night').then((r) => setUnseen(r.unseen)).catch(() => {});
    });
  }, [api]);
  const found = needsAttention(all, nightSkip);
  const time = new Date(`2000-01-01T${prefs.nightTime || defaultPrefs.nightTime}`).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  return (
    <Sheet title="Night check" onClose={onClose}>
      {found.length === 0 && <p class="all-good"><Icon name="check" size={20} /> Nothing open or left on.</p>}
      {found.length > 0 && (
        <div class="card list org-list">
          {found.map((a) => {
            const fix = settle(a);
            return (
              <div key={a.id} class="org-row night-row">
                <Icon name={iconFor(a)} size={20} />
                <div class="grow min0">
                  <div class="row-title">{a.name}</div>
                  <div class="row-sub">{a.room} · {describe(a)}</div>
                </div>
                {fix && <button class="btn pill" aria-label={`${fix.label} ${a.name}`} onClick={() => set(a, fix.characteristic, fix.value)}>{fix.label}</button>}
              </div>
            );
          })}
        </div>
      )}
      <button class="btn" onClick={onNotifications}><Icon name="bell" /> <span class="grow left">Bedtime reminder</span> <span class="muted small">{reminder ? time : 'Off'}</span></button>
      {unseen.length > 0 && <p class="muted small">The reminder can't check {unseen.join(', ')}. This list can.</p>}
      <details class="readings">
        <summary>What to check</summary>
        {candidates(all).map((a) => (
          <div key={a.id} class="org-row">
            <span id={`night-${a.id}`} class="min0">{a.name}<span class="muted small"> · {a.room}</span></span>
            <button role="switch" aria-checked={!nightSkip.includes(a.id)} aria-labelledby={`night-${a.id}`} class="switch" onClick={() => toggle('nightSkip', a.id)} />
          </div>
        ))}
        <p class="muted small">Turn off the ones that may stay on. Purifiers, fans and blinds are never checked.</p>
      </details>
      <button class="btn" onClick={onClose}>Close</button>
    </Sheet>
  );
}
