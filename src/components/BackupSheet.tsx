import { useState } from 'preact/hooks';
import { AuthError } from '../api';
import { useApp } from '../context';
import { saveFile } from '../save';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

export function BackupSheet({ onClose }: { onClose: () => void }) {
  const { api, fail } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const make = async () => {
    setBusy(true);
    setError(null);
    try { setFile(await api.backup()); } catch (e) {
      if (e instanceof AuthError) fail(e); else setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  return (
    <Sheet title="Back up Homebridge" onClose={onClose}>
      <p class="muted">Saves your settings, accessories and plugin list in one file. Restore it from the Homebridge UI under Backup.</p>
      <p class="note"><Icon name="lock" size={18} /> The file contains the passwords your plugins use. Keep it somewhere private.</p>
      {error && <p class="error" role="alert">{error}</p>}
      {file ? (
        <>
          {/* Saving is its own tap: iPhones only open the share sheet straight after one. */}
          <button class="btn primary" onClick={() => saveFile(file).catch((e) => setError(String(e?.message ?? e)))}><Icon name="download" /> Save {(file.size / 1e6).toFixed(1)} MB file</button>
          <p class="muted small center">{file.name}</p>
        </>
      ) : <button class="btn primary" disabled={busy} onClick={make}>{busy ? 'Making the backup…' : 'Make a backup'}</button>}
      <button class="btn" onClick={onClose}>Close</button>
    </Sheet>
  );
}
