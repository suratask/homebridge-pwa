// Plugin updates keep running while the person looks at other screens, so they are kept here.
import { useEffect, useState } from 'preact/hooks';
import type { Backend } from './api';
import { stripAnsi } from './ansi';

export interface Job { names: string[]; output: string; done: boolean; shown: boolean; failed?: string }

let job: Job | null = null;
const listeners = new Set<(j: Job | null) => void>();
const put = (j: Job | null) => { job = j; listeners.forEach((f) => f(j)); };
const change = (c: Partial<Job>) => { if (job) put({ ...job, ...c }); };

export async function startUpdate(api: Backend, names: string[], finished: () => void) {
  if (job && !job.done) { change({ shown: true }); return; }
  put({ names, output: '', done: false, shown: true });
  try {
    for (const name of names) await api.updatePlugin(name, (text) => change({ output: (job!.output + stripAnsi(text)).slice(-50_000) }));
    change({ done: true, shown: true });
  } catch (e) {
    change({ done: true, shown: true, failed: e instanceof Error ? e.message : String(e) });
  }
  finished();
}
export const showJob = (shown: boolean) => (job?.done && !shown ? put(null) : change({ shown }));

export function useJob() {
  const [j, setJ] = useState(job);
  useEffect(() => { listeners.add(setJ); setJ(job); return () => { listeners.delete(setJ); }; }, []);
  return j;
}
