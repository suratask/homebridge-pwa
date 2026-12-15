import { useState } from 'preact/hooks';
import { useApp } from '../context';
import { check, restartAndCheck, showJob, type Job } from '../updateJob';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

const steps = [['backup', 'Save a backup'], ['install', 'Install'], ['restart', 'Restart'], ['check', 'Check that everything is back']] as const;
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function UpdateSheet({ job }: { job: Job }) {
  const { api, fail } = useApp();
  const [busy, setBusy] = useState(false);
  const r = job.result;
  const good = !!r && !r.missing.length && !r.stopped.length && !r.old.length;
  const at = job.step === 'done' ? steps.length : steps.findIndex(([s]) => s === job.step);
  const title = job.failed ? 'Update not finished' : job.step === 'done' ? (good ? 'Update finished' : 'Please check') : job.step === 'restart' ? 'Installed' : 'Updating…';
  const restart = async () => { setBusy(true); try { await restartAndCheck(api); } catch (e) { fail(e); } setBusy(false); };

  return (
    <Sheet title={title} onClose={() => showJob(false)}>
      <div class="muted small">{job.titles.join(', ')}</div>
      <ol class="steps">
        {steps.map(([s, label], i) => {
          const state = i < at ? 'finished' : i > at ? 'later' : job.failed ? 'failed' : s === 'restart' ? 'later' : 'now';
          return <li key={s} class={state} aria-current={state === 'now' ? 'step' : undefined}>
            <span class="step-mark">{state === 'finished' ? <Icon name="check" size={14} /> : state === 'failed' ? <Icon name="x" size={14} /> : ''}</span>
            {label}{s === 'backup' && job.backupAt ? <span class="muted small"> · {clock(job.backupAt)}</span> : null}
          </li>;
        })}
      </ol>
      {job.output && (job.step === 'install' || job.failed) && <pre class="terminal">{job.output}</pre>}
      {job.failed && <p class="error" role="alert">{job.failed}</p>}
      {job.step === 'check' && <p class="muted">Homebridge is starting again. This can take a few minutes.</p>}
      {good && <p class="all-good" role="status"><Icon name="check" size={20} /> All {r.total} devices are back.</p>}
      {r && !good && (
        <div class="stack" role="alert">
          {r.missing.length > 0 && <p><strong>Not back yet:</strong> {r.missing.slice(0, 12).join(', ')}{r.missing.length > 12 ? ` and ${r.missing.length - 12} more` : ''}</p>}
          {r.stopped.length > 0 && <p><strong>Not running:</strong> {r.stopped.join(', ')}</p>}
          {r.old.length > 0 && <p><strong>Still the old version:</strong> {r.old.join(', ')}</p>}
          <p class="muted small">Some devices take longer, so check again in a few minutes. If they stay away, you can go back to the backup from {job.backupAt ? clock(job.backupAt) : 'before the update'}: on the Homebridge website, open Settings, then Backup.</p>
        </div>
      )}
      {job.step === 'restart' && !job.failed && <button class="btn primary" disabled={busy} onClick={restart}>Restart and check</button>}
      {job.step === 'done' && !good && <button class="btn primary" onClick={() => check(api, true)}>Check again</button>}
      <button class="btn" onClick={() => showJob(false)}>{job.failed || job.step === 'done' ? 'Close' : job.step === 'restart' ? 'Later' : 'Hide and keep going'}</button>
    </Sheet>
  );
}
