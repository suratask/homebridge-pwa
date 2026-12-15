import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../context';
import { Icon } from './Icon';

/** The first answer can be a few minutes old; asking makes the camera's plugin fetch a newer one, which is there soon after. */
const NEWER_AFTER = 6000;

/** A still picture, loaded when it comes into view and when tapped. It is never saved. */
export function CameraPicture({ camera, name }: { camera: string; name: string }) {
  const { api } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'none'>('loading');
  const run = useRef(0);
  const shown = useRef<string | null>(null);

  const load = useCallback(async () => {
    const mine = ++run.current;
    setState('loading');
    let got = false;
    for (const wait of [0, NEWER_AFTER]) {
      await new Promise((r) => setTimeout(r, wait));
      if (mine !== run.current) return;
      try {
        const next = URL.createObjectURL(await api.picture(camera));
        if (mine !== run.current) { URL.revokeObjectURL(next); return; }
        got = true;
        if (shown.current) URL.revokeObjectURL(shown.current);
        shown.current = next;
        setUrl(next);
      } catch { /* none yet: the second try usually has it */ }
    }
    if (mine === run.current) setState(got ? 'ok' : 'none');
  }, [api, camera]);

  useEffect(() => { load(); return () => { run.current++; }; }, [load]);
  useEffect(() => () => { if (shown.current) URL.revokeObjectURL(shown.current); }, []);

  return (
    <div class="camera-picture">
      {url && <img src={url} alt={`Recent picture from ${name}`} />}
      {!url && <div class="camera-empty muted" role="status"><Icon name="camera" size={28} />{state === 'none' ? 'No recent picture' : 'Loading the picture…'}</div>}
      <button class="btn round camera-again" aria-label={`New picture from ${name}`} disabled={state === 'loading'} onClick={load}><Icon name="restart" size={18} /></button>
    </div>
  );
}
