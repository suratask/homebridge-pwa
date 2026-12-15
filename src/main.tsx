import { render } from 'preact';
import { App } from './app';
import { watchForUpdates } from './update';
import { startVersion } from './changelog';
import { startAppearance } from './theme';
import './styles.css';

// After a Cloudflare Access sign-in the browser lands on /reauth: tidy the address.
if (location.pathname.startsWith('/reauth')) history.replaceState(null, '', '/');

startAppearance();
startVersion();
watchForUpdates();
render(<App />, document.getElementById('app')!);
