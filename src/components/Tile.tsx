import type { Accessory } from '../api';
import { describe, iconFor, isOn, tapAction } from '../accessory';
import { Icon } from './Icon';

interface Props {
  a: Accessory;
  onTap: (a: Accessory) => void;
  compact?: boolean;
  starred?: boolean;
  onStar?: (a: Accessory) => void;
}

export function Tile({ a, onTap, compact, starred, onStar }: Props) {
  const on = isOn(a);
  const action = tapAction(a);
  const warm = a.type === 'GarageDoorOpener';
  const body = (
    <>
      <span class={`tile-icon${on ? (warm ? ' warm' : ' lit') : ''}`}><Icon name={iconFor(a)} size={18} /></span>
      <span class="tile-text">
        <span class="tile-name">{a.name}</span>
        <span class="tile-status">{describe(a)}</span>
      </span>
    </>
  );
  return (
    <div class={`tile${on ? ' on' : ''}${compact ? ' compact' : ''}`}>
      {action
        ? <button class="tile-main" onClick={() => onTap(a)} aria-label={`${a.name}, ${describe(a)}`} aria-pressed={on}>{body}</button>
        : <div class="tile-main">{body}</div>}
      {!compact && <span class="tile-room">{a.room}</span>}
      {onStar && (
        <button class={`tile-star${starred ? ' starred' : ''}`} onClick={() => onStar(a)}
          aria-label={starred ? `Remove ${a.name} from favorites` : `Add ${a.name} to favorites`} aria-pressed={starred}>
          <Icon name="star" size={14} filled={starred} />
        </button>
      )}
    </div>
  );
}
