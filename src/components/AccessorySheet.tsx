import { useEffect, useState } from 'preact/hooks';
import { airWords, alarmWords, batteryText, describe, doorWarning, hasRemote, iconFor, isAlert, isEchoShow, isOn, tapAction } from '../accessory';
import { fahrenheit } from '../units';
import { useApp } from '../context';
import { toggle, updateLayout, type Arranged } from '../organizer';
import { Icon } from './Icon';
import { Remote } from './Remote';
import { Sheet } from './Sheet';

interface Props {
  a: Arranged;
  rooms: string[];
  set: (a: Arranged, characteristic: string, value: unknown) => void;
  onClose: () => void;
}

const actionLabel = (a: Arranged) => {
  const on = isOn(a);
  switch (a.type) {
    case 'GarageDoorOpener': return on ? 'Close' : 'Open';
    case 'LockMechanism': return a.values.LockCurrentState === 1 ? 'Unlock' : 'Lock';
    default: return on ? 'Turn Off' : 'Turn On';
  }
};

const showTemp = (c: number) => (fahrenheit() ? `${Math.round(c * 9 / 5 + 32)}°F` : `${c.toFixed(1)}°C`);
const words = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2');

function formatValue(key: string, v: unknown): string {
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number' && /Temperature/.test(key)) return showTemp(v);
  if (typeof v === 'number' && /Humidity|Brightness|Battery|Position|RotationSpeed|Saturation/.test(key)) return `${Math.round(v)}%`;
  if (v === null || v === undefined) return '–';
  if (/Detected$|^Status(Fault|Tampered)$/.test(key)) return Number(v) ? 'Yes' : 'No';
  if (key === 'AirQuality') return airWords[Number(v)] ?? String(v);
  if (/^SecuritySystem(Current|Target)State$/.test(key)) return alarmWords[Number(v)] ?? String(v);
  return String(v);
}

/** A slider that only sends its value when the person lets go. */
function Slider({ label, value, min = 0, max = 100, step = 1, unit = '%', onCommit }: {
  label: string; value: number; min?: number; max?: number; step?: number; unit?: string; onCommit: (v: number) => void;
}) {
  const [v, setV] = useState(value);
  const [dragging, setDragging] = useState(false);
  useEffect(() => { if (!dragging) setV(value); }, [value, dragging]);
  return (
    <label class="slider">
      <span class="slider-head"><span>{label}</span><span class="slider-value">{Math.round(v)}{unit}</span></span>
      <input type="range" min={min} max={max} step={step} value={v}
        style={{ '--at': `${((v - min) / (max - min)) * 100}%` }}
        onPointerDown={() => setDragging(true)}
        onInput={(e) => setV(Number(e.currentTarget.value))}
        onChange={(e) => { setDragging(false); onCommit(Number(e.currentTarget.value)); }} />
    </label>
  );
}

export function AccessorySheet({ a, rooms, set, onClose }: Props) {
  const { synced } = useApp();
  const [name, setName] = useState(a.name);
  const [newRoom, setNewRoom] = useState<string | null>(null);
  const w = a.writable;
  const action = tapAction(a);
  const shownControls = new Set(['On', 'Active', 'Brightness', 'RotationSpeed', 'TargetPosition', 'TargetTemperature', 'TargetDoorState', 'LockTargetState', 'RemoteKey', 'SecuritySystemTargetState', 'ActiveIdentifier', 'ConfiguredName']);
  const readings = Object.entries(a.values).filter(([k]) => (!shownControls.has(k) || !w.includes(k)) && k !== 'StatusLowBattery');

  const saveName = () => {
    const n = name.trim();
    updateLayout((l) => {
      const names = { ...l.names };
      if (!n || n === a.originalName) delete names[a.id];
      else names[a.id] = n;
      return { names };
    });
    if (!n) setName(a.originalName);
  };

  const moveTo = (room: string) => {
    const r = room.trim();
    if (!r) return;
    updateLayout((l) => {
      const roomsMap = { ...l.rooms };
      if (r === (l.renamedRooms[a.originalRoom] || a.originalRoom)) delete roomsMap[a.id];
      else roomsMap[a.id] = r;
      return { rooms: roomsMap, roomOrder: l.roomOrder.includes(r) ? l.roomOrder : [...l.roomOrder, r] };
    });
    setNewRoom(null);
  };

  const temp = typeof a.values.TargetTemperature === 'number' ? a.values.TargetTemperature : null;
  // Steps of 1°F or 0.5°C, sent to HomeKit in Celsius.
  const stepTemp = (dir: 1 | -1) => {
    if (temp === null) return;
    const next = fahrenheit()
      ? (Math.round(temp * 9 / 5 + 32) + dir - 32) * 5 / 9
      : Math.round((temp + dir * 0.5) * 2) / 2;
    set(a, 'TargetTemperature', Math.round(Math.min(38, Math.max(10, next)) * 10) / 10);
  };

  return (
    <Sheet title={a.name} onClose={onClose}>
      <div class="acc-head">
        <span class={`acc-icon${isAlert(a) ? ' alert' : isOn(a) ? (a.type === 'GarageDoorOpener' ? ' warm' : ' lit') : ''}`}><Icon name={iconFor(a)} size={26} /></span>
        <div class="grow min0">
          <div class="muted small">{a.room}</div>
          <div class="acc-status" aria-live="polite">{describe(a)}</div>
          {a.battery && <div class={a.battery.low ? 'low small' : 'muted small'}>{batteryText(a)}</div>}
        </div>
      </div>

      {doorWarning(a) && <p class="danger small" role="alert">{doorWarning(a)}</p>}

      {action && (
        <button class={`btn big-toggle${isOn(a) ? ' on' : ''}`} onClick={() => set(a, action.characteristic, action.value)}>
          <Icon name={a.type === 'LockMechanism' ? (a.values.LockCurrentState === 1 ? 'unlock' : 'lock') : 'power'} size={22} />
          {actionLabel(a)}
        </button>
      )}

      {hasRemote(a) && <Remote a={a} simple={isEchoShow(a)} set={set} />}

      {a.type === 'SecuritySystem' && w.includes('SecuritySystemTargetState') && (
        <div class="alarm-modes" role="group" aria-label="Alarm">
          {([[3, 'Off'], [0, 'Home'], [1, 'Away'], [2, 'Night']] as const).map(([mode, label]) => {
            const active = Number(a.values.SecuritySystemTargetState) === mode;
            return <button key={mode} class={`btn${active ? ' on' : ''}`} aria-pressed={active} onClick={() => { if (!active || isAlert(a)) set(a, 'SecuritySystemTargetState', mode); }}>{label}</button>;
          })}
        </div>
      )}

      {w.includes('Brightness') && typeof a.values.Brightness === 'number' && (
        <Slider label="Brightness" value={a.values.Brightness} min={1} onCommit={(v) => set(a, 'Brightness', v)} />
      )}
      {w.includes('RotationSpeed') && typeof a.values.RotationSpeed === 'number' && (
        <Slider label="Speed" value={a.values.RotationSpeed} onCommit={(v) => set(a, 'RotationSpeed', v)} />
      )}
      {w.includes('TargetPosition') && typeof a.values.TargetPosition === 'number' && (
        <Slider label="Position" value={a.values.TargetPosition} onCommit={(v) => set(a, 'TargetPosition', v)} />
      )}
      {w.includes('TargetTemperature') && temp !== null && (
        <div class="stepper" role="group" aria-label="Target temperature">
          <button class="btn round" aria-label="Lower temperature" onClick={() => stepTemp(-1)}>−</button>
          <div class="stepper-value">
            <div class="stepper-temp">{showTemp(temp)}</div>
            <div class="muted small">Target</div>
          </div>
          <button class="btn round" aria-label="Raise temperature" onClick={() => stepTemp(1)}>+</button>
        </div>
      )}

      {readings.length > 0 && (
        <details class="readings">
          <summary>Details</summary>
          <dl>
            {readings.map(([k, v]) => (
              <div key={k} class="reading"><dt>{words(k)}</dt><dd>{formatValue(k, v)}</dd></div>
            ))}
            {a.doorSensor && <div class="reading"><dt>Door sensor</dt><dd>{a.doorSensor.open ? 'Open' : 'Closed'}</dd></div>}
            <div class="reading"><dt>Type</dt><dd>{words(a.type)}</dd></div>
          </dl>
        </details>
      )}

      <div class="org">
        <div class="list-label">Organize</div>
        <div class="card list org-list">
          <label class="org-row">
            <span>Name</span>
            <input value={name} placeholder={a.originalName} onInput={(e) => setName(e.currentTarget.value)}
              onBlur={saveName} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          </label>
          <label class="org-row">
            <span>Room</span>
            {newRoom === null ? (
              <>
              <select value={a.room} onChange={(e) => {
                const v = e.currentTarget.value;
                if (v === '__new') setNewRoom(''); else moveTo(v);
              }}>
                {[...new Set([...rooms, a.room])].map((r) => <option key={r} value={r}>{r}</option>)}
                <option value="__new">New room…</option>
              </select>
              <Icon name="chevron" size={14} />
              </>
            ) : (
              <input autoFocus value={newRoom} placeholder="Room name" onInput={(e) => setNewRoom(e.currentTarget.value)}
                onBlur={() => (newRoom.trim() ? moveTo(newRoom) : setNewRoom(null))}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setNewRoom(null); }} />
            )}
          </label>
          <div class="org-row">
            <span id={`fav-${a.id}`}>Show in Favorites</span>
            <button role="switch" aria-checked={a.favorite} aria-labelledby={`fav-${a.id}`} class="switch" onClick={() => toggle('favorites', a.id)} />
          </div>
          <div class="org-row">
            <span id={`hide-${a.id}`}>Hide accessory</span>
            <button role="switch" aria-checked={a.hidden} aria-labelledby={`hide-${a.id}`} class="switch" onClick={() => toggle('hidden', a.id)} />
          </div>
        </div>
        <p class="muted small">{synced ? 'Names, rooms and order are shared with your other devices.' : 'Names, rooms and order are saved on this device.'}</p>
      </div>
    </Sheet>
  );
}
