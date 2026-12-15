import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { AuthError, HomebridgeApi, tokenStore, type Backend } from './api';
import { DemoApi } from './demo';
import { Ctx, type AppContext, type Question } from './context';
import { MessageCtx } from './message';
import { disablePush } from './push';
import { startSync, type SyncState } from './sync';
import { roomFromHash } from './room';
import { resume } from './updateJob';
import { useUpdateReady } from './update';
import { Login } from './screens/Login';
import { Home } from './screens/Home';
import { Accessories } from './screens/Accessories';
import { Activity } from './screens/Activity';
import { Plugins } from './screens/Plugins';
import { Logs } from './screens/Logs';
import { Icon } from './components/Icon';
import { Sheet } from './components/Sheet';
import { TabBar, type Tab } from './components/TabBar';

const DEMO_KEY = 'hb.demo';
const tabs: Tab[] = ['home', 'accessories', 'activity', 'plugins', 'logs'];

function initialBackend(): Backend | null {
  if (localStorage.getItem(DEMO_KEY) === '1') return new DemoApi();
  const token = tokenStore.get();
  return token ? new HomebridgeApi(token) : null;
}

function tabFromHash(): Tab {
  const t = location.hash.split('/')[1] as Tab;
  return tabs.includes(t) ? t : 'home';
}

export function App() {
  const [api, setApi] = useState<Backend | null>(initialBackend);
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [room, setRoom] = useState(() => roomFromHash(location.hash));
  const [message, setMessage] = useState<string | null>(null);
  const [question, setQuestion] = useState<(Question & { answer: (yes: boolean) => void }) | null>(null);
  const [sync, setSync] = useState<SyncState>({ status: 'off' });
  const syncer = useRef<ReturnType<typeof startSync> | null>(null);
  const updateReady = useUpdateReady();

  useEffect(() => {
    const onHash = () => { setTab(tabFromHash()); setRoom(roomFromHash(location.hash)); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => { document.title = api ? `${room ?? `${tab[0].toUpperCase()}${tab.slice(1)}`} · Homebridge` : 'Homebridge'; }, [api, tab, room]);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 3500);
    return () => clearTimeout(t);
  }, [message]);

  useEffect(() => {
    if (!api || api.demo) return;
    const s = syncer.current = startSync(api, api.user, setSync);
    return () => { s.stop(); syncer.current = null; setSync({ status: 'off' }); };
  }, [api]);

  // The app may have been closed while an update was being checked.
  useEffect(() => { if (api) resume(api); }, [api]);

  const signOut = useCallback(() => {
    tokenStore.clear();
    localStorage.removeItem(DEMO_KEY);
    navigator.clearAppBadge?.();
    setApi(null);
  }, []);

  const ask = useCallback((q: Question) => new Promise<boolean>((resolve) => {
    setQuestion({ ...q, answer: (yes) => { setQuestion(null); resolve(yes); } });
  }), []);

  const synced = sync.status === 'on';
  const ctx = useMemo<AppContext | null>(() => api && {
    api,
    toast: setMessage,
    ask,
    synced,
    // Signing out yourself also stops this device's notifications; an expired session does not.
    signOut: () => { if (!api.demo) disablePush(api).catch(() => {}); signOut(); },
    fail: (e: unknown) => {
      if (e instanceof AuthError) { signOut(); setMessage(e.message); return; }
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }, [api, ask, signOut, synced]);

  const update = updateReady && (
    <button class="btn primary update-ready" onClick={() => location.reload()}><Icon name="restart" size={18} /> Update ready. Reload</button>
  );

  if (!api || !ctx) {
    return (
      <>
        <Login
          onToken={(token) => { tokenStore.set(token); setApi(new HomebridgeApi(token)); }}
          onDemo={() => { localStorage.setItem(DEMO_KEY, '1'); setApi(new DemoApi()); }}
        />
        {update}
        {message && <div class="toast login-toast" role="status">{message}</div>}
      </>
    );
  }

  return (
    <Ctx.Provider value={ctx}>
      <MessageCtx.Provider value={message}>
        <main class="screen">
          {update}
          {tab === 'home' && <Home />}
          {tab === 'accessories' && <Accessories room={room} />}
          {tab === 'activity' && <Activity />}
          {tab === 'plugins' && <Plugins />}
          {tab === 'logs' && <Logs />}
        </main>
        <TabBar active={tab} />
        {message && <div class="toast" role="status">{message}</div>}
        {sync.status === 'choose' && (
          <Sheet title="Which arrangement do you want?" onClose={() => setSync({ status: 'off' })}>
            <p class="muted">Names, rooms, order, favorites and hidden accessories are now the same on all your devices. This device and your others are arranged differently.</p>
            <button class="btn primary" onClick={() => syncer.current?.choose('theirs', sync.theirs)}>Use my other devices' arrangement</button>
            <button class="btn" onClick={() => syncer.current?.choose('mine', sync.theirs)}>Use this device's everywhere</button>
          </Sheet>
        )}
        {question && (
          <Sheet title={question.title} onClose={() => question.answer(false)}>
            {question.detail && <p class="muted">{question.detail}</p>}
            <button class="btn danger" onClick={() => question.answer(true)}>{question.action}</button>
            <button class="btn" onClick={() => question.answer(false)}>Cancel</button>
          </Sheet>
        )}
      </MessageCtx.Provider>
    </Ctx.Provider>
  );
}
