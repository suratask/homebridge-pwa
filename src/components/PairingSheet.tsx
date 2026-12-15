import { useState } from 'preact/hooks';
import { AuthError } from '../api';
import { useApp } from '../context';
import { usePoll } from '../hooks';
import { isEmpty, type Pairing } from '../pairing';
import { Icon } from './Icon';
import { QrCode } from './QrCode';
import { Sheet } from './Sheet';

/** iPhones and iPads open setup links in the Home app. iPads call themselves Macs but have a touch screen. */
const opensHomeApp = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const describe = (p: Pairing) =>
  !p.bridge ? 'Added on its own'
    : p.accessories === undefined ? 'Bridge'
      : p.accessories === 0 ? 'No accessories'
        : `${p.accessories} accessor${p.accessories === 1 ? 'y' : 'ies'}`;

export function PairingSheet({ onClose }: { onClose: () => void }) {
  const { api, fail } = useApp();
  // Checked often, so a device moves to "In Apple Home" soon after it is added.
  const { data, error } = usePoll(() => api.pairings(), 5000, (e) => { if (e instanceof AuthError) fail(e); });
  const [openId, setOpenId] = useState<string | null>(null);
  const [copied, setCopied] = useState<'yes' | 'blocked' | null>(null);
  const open = data?.find((p) => p.id === openId);

  if (open) {
    const copy = () => navigator.clipboard.writeText(open.code).then(() => setCopied('yes'), () => setCopied('blocked'));
    return (
      <Sheet key="code" title={open.name} onClose={onClose}>
        {open.paired ? (
          <p class="pair-done"><Icon name="check" size={22} /> Added to Apple Home</p>
        ) : (
          <>
            <QrCode text={open.setupUri} label={`Apple Home QR code for ${open.name}`} />
            <div class="pair-code">{open.code}</div>
            {opensHomeApp && <a class="btn primary" href={open.setupUri}><Icon name="home" /> Open in the Home app</a>}
            <p class="muted small">
              {opensHomeApp
                ? 'Or scan this code with another iPhone or iPad.'
                : 'Scan this code with the Camera app on your iPhone.'}
              {' '}Your iPhone needs to be on your home Wi-Fi. If Apple says it isn't certified, choose Add Anyway.
            </p>
            {navigator.clipboard && <button class="btn" onClick={copy}>
                {copied === 'yes' ? <><Icon name="check" /> Copied</> : copied ? "Couldn't copy. Type the code instead." : 'Copy code'}
              </button>}
          </>
        )}
        <button class="btn" onClick={() => setOpenId(null)}>Back to the list</button>
      </Sheet>
    );
  }

  const ready = data?.filter((p) => !p.paired && !isEmpty(p)) ?? [];
  const added = data?.filter((p) => p.paired) ?? [];
  const empty = data?.filter((p) => !p.paired && isEmpty(p)) ?? [];

  return (
    <Sheet key="list" title="Add to Apple Home" onClose={onClose}>
      {!data && (error ? <p class="error">{error}</p> : <div class="card skeleton" style={{ height: '128px' }} />)}
      {data && ready.length === 0 && <p class="muted">Everything is already in Apple Home.</p>}
      {ready.length > 0 && (
        <>
          <div class="list-label">Ready to add · {ready.length}</div>
          <ul class="pair-list">
            {ready.map((p) => (
              <li key={p.id}>
                <button class="pair-row" onClick={() => { setCopied(null); setOpenId(p.id); }}>
                  <span class="grow min0"><span class="row-title">{p.name}</span><span class="row-sub">{describe(p)}</span></span>
                  <Icon name="qr" size={22} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {added.length > 0 && (
        <>
          <div class="list-label">In Apple Home · {added.length}</div>
          <ul class="pair-list">
            {added.map((p) => (
              <li key={p.id} class="pair-row">
                <span class="grow min0"><span class="row-title">{p.name}</span><span class="row-sub">{describe(p)}</span></span>
                <span class="verified"><Icon name="check" size={20} /></span>
              </li>
            ))}
          </ul>
        </>
      )}
      {empty.length > 0 && (
        <p class="muted small">Nothing to add yet in {empty.map((p) => p.name).join(', ')}: no accessories.</p>
      )}
      <button class="btn" onClick={onClose}>Close</button>
    </Sheet>
  );
}
