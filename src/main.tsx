import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app';
import './styles.css';

// After a Cloudflare Access sign-in the browser lands on /reauth: tidy the address.
if (location.pathname.startsWith('/reauth')) history.replaceState(null, '', '/');

registerSW({ immediate: true });
render(<App />, document.getElementById('app')!);
