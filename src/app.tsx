import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { AuthError, HomebridgeApi, tokenStore, type Backend } from './api';
import { DemoApi } from './demo';
import { Ctx, type AppContext } from './context';
import { Login } from './screens/Login';
import { Home } from './screens/Home';
import { Accessories } from './screens/Accessories';
import { Plugins } from './screens/Plugins';
import { Logs } from './screens/Logs';
import { TabBar, type Tab } from './components/TabBar';

const DEMO_KEY = 'hb.demo';
const tabs: Tab[] = ['home', 'accessories', 'plugins', 'logs'];

function initialBackend(): Backend | null {
  if (localStorage.getItem(DEMO_KEY) === '1') return new DemoApi();
  const token = tokenStore.get();
  return token ? new HomebridgeApi(token) : null;
}

function tabFromHash(): Tab {
  const t = location.hash.replace('#/', '') as Tab;
  return tabs.includes(t) ? t : 'home';
}

export function App() {
  const [api, setApi] = useState<Backend | null>(initialBackend);
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 3500);
    return () => clearTimeout(t);
  }, [message]);

  const signOut = useCallback(() => {
    tokenStore.clear();
    localStorage.removeItem(DEMO_KEY);
    navigator.clearAppBadge?.();
    setApi(null);
  }, []);

  const ctx = useMemo<AppContext | null>(() => api && {
    api,
    toast: setMessage,
    signOut,
    fail: (e: unknown) => {
      if (e instanceof AuthError) { signOut(); setMessage(e.message); return; }
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }, [api, signOut]);

  if (!api || !ctx) {
    return (
      <>
        <Login
          onToken={(token) => { tokenStore.set(token); setApi(new HomebridgeApi(token)); }}
          onDemo={() => { localStorage.setItem(DEMO_KEY, '1'); setApi(new DemoApi()); }}
        />
        {message && <div class="toast login-toast" role="status">{message}</div>}
      </>
    );
  }

  return (
    <Ctx.Provider value={ctx}>
      <main class="screen">
        {tab === 'home' && <Home />}
        {tab === 'accessories' && <Accessories />}
        {tab === 'plugins' && <Plugins />}
        {tab === 'logs' && <Logs />}
      </main>
      <TabBar active={tab} />
      {message && <div class="toast" role="status">{message}</div>}
    </Ctx.Provider>
  );
}
