import { createContext } from 'preact';
/** The short message being shown. Sheets show it too, as an open sheet covers everything behind it. */
export const MessageCtx = createContext<string | null>(null);
