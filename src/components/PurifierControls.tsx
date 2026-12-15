import type { Accessory } from '../api';
import { airWords } from '../details';
import { airOf, filterDue, filterLife } from '../purifier';
import { Slider } from './Slider';

interface Props { a: Accessory; set: (a: never, characteristic: string, value: unknown) => void }

export function Toggle({ id, label, on, onChange }: { id: string; label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div class="org-row">
      <span id={id}>{label}</span>
      <button role="switch" aria-checked={on} aria-labelledby={id} class="switch" onClick={() => onChange(!on)} />
    </div>
  );
}

/** Everything else the purifier can do, under its power button and speed. */
export function PurifierControls({ a, set }: Props) {
  const send = (to: Accessory, characteristic: string, value: unknown) => set(to as never, characteristic, value);
  const switches = (a.parts ?? []).filter((p) => p.writable.includes('On'));
  const lights = switches.filter((p) => p.type === 'Lightbulb' && p.values.On && p.writable.includes('Brightness') && typeof p.values.Brightness === 'number');
  const life = filterLife(a);
  const air = airOf(a);
  return (
    <>
      <div class="card list org-list">
        {a.writable.includes('TargetAirPurifierState') && 'TargetAirPurifierState' in a.values && (
          <Toggle id={`auto-${a.id}`} label="Auto" on={a.values.TargetAirPurifierState === 1} onChange={(on) => send(a, 'TargetAirPurifierState', on ? 1 : 0)} />
        )}
        {switches.map((p) => <Toggle key={p.id} id={`part-${p.id}`} label={p.name} on={!!p.values.On} onChange={(on) => send(p, 'On', on)} />)}
        {a.writable.includes('LockPhysicalControls') && 'LockPhysicalControls' in a.values && (
          <Toggle id={`lock-${a.id}`} label="Child lock" on={a.values.LockPhysicalControls === 1} onChange={(on) => send(a, 'LockPhysicalControls', on ? 1 : 0)} />
        )}
        {air && <div class="org-row"><span>Air quality</span><span class="muted">{airWords[Number(air.values.AirQuality ?? 0)] ?? 'Unknown'}</span></div>}
        {life !== null && <div class="org-row"><span>Filter life left</span><span class={filterDue(a) ? 'danger' : 'muted'}>{Math.round(life)}%{filterDue(a) ? ' · Change filter' : ''}</span></div>}
      </div>
      {lights.map((p) => <Slider key={p.id} label={`${p.name} brightness`} value={p.values.Brightness as number} min={1} onCommit={(v) => send(p, 'Brightness', v)} />)}
    </>
  );
}
