import type { Accessory } from '../api';
import { doNotDisturb } from '../echo';
import { volumeOf } from '../tv';
import { Icon } from './Icon';
import { Toggle } from './PurifierControls';
import { Slider } from './Slider';

const KEY = { UP: 4, DOWN: 5, LEFT: 6, RIGHT: 7, SELECT: 8, BACK: 9, PLAY_PAUSE: 11 };

interface Props {
  a: Accessory;
  /** Echo Shows only know play/pause, home and volume. */
  simple: boolean;
  set: (a: never, characteristic: string, value: unknown) => void;
}

export function Remote({ a, simple, set }: Props) {
  const send = (to: Accessory, characteristic: string, value: unknown) => set(to as never, characteristic, value);
  const press = (key: number) => () => send(a, 'RemoteKey', key);
  // 0 is up and 1 is down.
  const volume = (dir: 0 | 1) => () => send({ ...a, id: a.volumeId! }, 'VolumeSelector', dir);
  const on = a.values.Active === 1;
  // An Echo's "Fire TV" input does the same as the Home button.
  const inputs = (a.inputs ?? []).filter((i) => !simple || i.id !== 1);
  const quiet = doNotDisturb(a);
  const level = volumeOf(a);
  return (
    <div class="remote" role="group" aria-label="Remote">
      {!simple && a.writable.includes('Active') && (
        <button class={`btn big-toggle${on ? ' on' : ''}`} onClick={() => send(a, 'Active', on ? 0 : 1)}><Icon name="power" size={22} /> {on ? 'Turn Off' : 'Turn On'}</button>
      )}
      {level && (
        <>
          <Slider label="Volume" value={level.level} onCommit={(v) => send(level.part, 'Brightness', v)} />
          <div class="card list org-list"><Toggle id={`mute-${a.id}`} label="Mute" on={level.muted} onChange={(muted) => send(level.part, 'On', !muted)} /></div>
        </>
      )}
      {!simple && (
        <div class="remote-pad">
          <button class="btn up" aria-label="Up" onClick={press(KEY.UP)}><Icon name="chevron" /></button>
          <button class="btn left" aria-label="Left" onClick={press(KEY.LEFT)}><Icon name="chevron" /></button>
          <button class="btn ok" onClick={press(KEY.SELECT)}>OK</button>
          <button class="btn right" aria-label="Right" onClick={press(KEY.RIGHT)}><Icon name="chevron" /></button>
          <button class="btn down" aria-label="Down" onClick={press(KEY.DOWN)}><Icon name="chevron" /></button>
        </div>
      )}
      <div class="remote-row">
        <button class="btn" onClick={press(KEY.BACK)}><Icon name={simple ? 'home' : 'back'} size={22} /> {simple ? 'Home' : 'Back'}</button>
        <button class="btn" onClick={press(KEY.PLAY_PAUSE)}><Icon name="play" size={22} /> Play / Pause</button>
      </div>
      {a.volumeId && !level && (
        <div class="remote-row">
          <button class="btn" aria-label="Volume down" onClick={volume(1)}>Volume −</button>
          {a.muted !== undefined && <button class={`btn${a.muted ? ' on' : ''}`} aria-pressed={a.muted} onClick={() => send({ ...a, id: a.volumeId! }, 'Mute', !a.muted)}>Mute</button>}
          <button class="btn" aria-label="Volume up" onClick={volume(0)}>Volume +</button>
        </div>
      )}
      {inputs.length > 0 && (
        <div class="remote-inputs" role="group" aria-label={simple ? 'Shortcuts' : 'Inputs'}>
          {inputs.map((i) => {
            const chosen = !simple && a.values.ActiveIdentifier === i.id;
            return <button key={i.id} class={`btn${chosen ? ' on' : ''}`} aria-pressed={simple ? undefined : chosen} onClick={() => send(a, 'ActiveIdentifier', i.id)}>{i.name}</button>;
          })}
        </div>
      )}
      {quiet && (
        <div class="card list org-list">
          <Toggle id={`dnd-${a.id}`} label="Do Not Disturb" on={!!quiet.values.On} onChange={(on) => send(quiet, 'On', on)} />
        </div>
      )}
      {simple && <p class="muted small">Home opens the Fire TV home screen. If Play / Pause does nothing the first time, press it again.</p>}
    </div>
  );
}
