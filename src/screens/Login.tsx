import { useState } from 'preact/hooks';
import { OtpRequiredError, signIn } from '../api';
import { Icon } from '../components/Icon';

export function Login({ onToken, onDemo }: { onToken: (t: string) => void; onDemo: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [needOtp, setNeedOtp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onToken(await signIn(username, password, needOtp ? otp : undefined));
    } catch (err) {
      if (err instanceof OtpRequiredError) setNeedOtp(true);
      else setError(err instanceof TypeError
        ? "Can't reach Homebridge. Check that this app is served by the Homebridge machine."
        : err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="login">
      <div class="login-mark" aria-hidden="true"><Icon name="garage" size={36} /></div>
      <h1>Homebridge</h1>
      <p class="muted">Sign in with your Homebridge UI account.</p>

      <form onSubmit={submit} class="login-form">
        <label class="field">
          <span>Username</span>
          <input autocomplete="username" autocapitalize="none" required value={username}
            onInput={(e) => setUsername(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>Password</span>
          <input type="password" autocomplete="current-password" required value={password}
            onInput={(e) => setPassword(e.currentTarget.value)} />
        </label>
        {needOtp && (
          <label class="field">
            <span>Two-factor code</span>
            <input inputMode="numeric" autocomplete="one-time-code" required value={otp}
              onInput={(e) => setOtp(e.currentTarget.value)} />
          </label>
        )}
        {error && <p class="error" role="alert">{error}</p>}
        <button class="btn primary" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>

      <button class="btn plain" type="button" onClick={onDemo}>Try the demo</button>
    </div>
  );
}
