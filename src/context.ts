import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { Backend } from './api';

export interface Question { title: string; action: string; detail?: string }

export interface AppContext {
  api: Backend;
  /** Shows a short message at the bottom of the screen. */
  toast: (message: string) => void;
  /** Handles an error from the server; signs out if the session has ended. */
  fail: (e: unknown) => void;
  signOut: () => void;
  /** Asks for a yes or no before something that shouldn't happen by accident. */
  ask: (q: Question) => Promise<boolean>;
  /** Whether this person's layout is shared between their devices. */
  synced: boolean;
}

export const Ctx = createContext<AppContext | null>(null);

export function useApp(): AppContext {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp must be used inside the app');
  return c;
}
