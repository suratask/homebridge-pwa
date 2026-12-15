import { useEffect, useState } from 'preact/hooks';
import { DoorState, type Accessory } from '../api';
import { doorState, doorWarning, describe } from '../accessory';
import { Icon } from './Icon';

interface Props {
  door: Accessory;
  light?: Accessory;
  set: (a: Accessory, characteristic: string, value: unknown) => void;
}

const fill = { [DoorState.OPEN]: 6, [DoorState.CLOSED]: 100, [DoorState.OPENING]: 6, [DoorState.CLOSING]: 100, [DoorState.STOPPED]: 50 };

/** Remembers when the door last changed between open and closed, across app launches. */
function useSince(id: string, state: number) {
  const key = `hb.since.${id}`;
  const [since, setSince] = useState<number>(() => Number(JSON.parse(localStorage.getItem(key) ?? '{}').at ?? Date.now()));
  useEffect(() => {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (saved.state !== state) {
      const at = Date.now();
      localStorage.setItem(key, JSON.stringify({ state, at }));
      setSince(at);
    }
  }, [key, state]);
  return since;
}

export function GarageCard({ door, light, set }: Props) {
  const state = doorState(door);
  const since = useSince(door.id, state);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, []);

  const closed = state === DoorState.CLOSED;
  const moving = state === DoorState.OPENING || state === DoorState.CLOSING;
  const minutes = Math.floor((Date.now() - since) / 60000);
  const sub = moving ? 'Moving…'
    : state === DoorState.STOPPED ? 'Partly open'
    : closed ? `Since ${new Date(since).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
    : minutes < 1 ? 'Just opened' : `Open for ${minutes} min`;

  // HomeKit has no "stop": sending the opposite target while moving reverses the door.
  const openNext = closed || state === DoorState.CLOSING || state === DoorState.STOPPED;
  const obstructed = door.values.ObstructionDetected === true;
  const warning = doorWarning(door);
  const canLock = door.writable.includes('LockTargetState');
  const locked = door.values.LockCurrentState === 1;
  const lightOn = light?.values.On === true;

  return (
    <section class="card garage" aria-label={door.name}>
      <div class="garage-head">
        <span class={`garage-badge ${closed ? 'ok' : 'warn'}`}><Icon name="garage" size={22} /></span>
        <div class="grow">
          <h2 class="garage-name">{door.name}</h2>
          <div class="muted small">{door.room}{light ? ` · Light ${lightOn ? 'on' : 'off'}` : ''}{canLock && locked ? ' · Remotes locked' : ''}</div>
        </div>
      </div>

      <div class="garage-body">
        <div class="door-frame" aria-hidden="true">
          <div class={`door-panel${moving ? ' moving' : ''}`} style={{ height: `${fill[state as keyof typeof fill] ?? 100}%` }} />
        </div>
        <div>
          <div class={`garage-state ${closed ? 'ok' : 'warn'}`} aria-live="polite">{describe(door)}</div>
          <div class="muted">{sub}</div>
          <div class={`small ${obstructed ? 'danger' : 'muted'} obstruction`}>
            <Icon name={obstructed ? 'warn' : 'check'} size={14} />
            {obstructed ? 'Obstruction detected' : 'No obstruction'}
          </div>
        </div>
      </div>
      {warning && <p class="danger small" role="alert">{warning}</p>}

      <div class="garage-actions">
        <button class="btn primary grow" disabled={obstructed && !openNext}
          onClick={() => set(door, 'TargetDoorState', openNext ? DoorState.OPEN : DoorState.CLOSED)}>
          {openNext ? 'Open' : 'Close'}
        </button>
        {light && (
          <button class={`btn square${lightOn ? ' light-on' : ''}`} aria-pressed={lightOn}
            aria-label={`Turn ${light.name} ${lightOn ? 'off' : 'on'}`} onClick={() => set(light, 'On', !lightOn)}>
            <Icon name="bulb" size={22} />
          </button>
        )}
        {canLock && (
          <button class="btn square" aria-pressed={locked} aria-label={locked ? 'Unlock remotes' : 'Lock remotes'}
            onClick={() => set(door, 'LockTargetState', locked ? 0 : 1)}>
            <Icon name={locked ? 'lock' : 'unlock'} size={20} />
          </button>
        )}
      </div>
    </section>
  );
}
