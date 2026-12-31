import { FormEvent, useState } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiFail } from '../lib/api';
import { brandLogo } from '../lib/shared';
import { getPref, setPref } from '../lib/prefs';
import { useSessionStore } from '../store/session';

// DOM matches js/auth.js:11 verbatim: class names, ids, placeholders, autocomplete,
// autocapitalize, spellcheck. Pixel-diffed in web/tests/phase1.spec.ts.
// Deliberately NO autofocus — the vanilla screen doesn't autofocus either, so
// the baseline has no focus ring on the first input.
export function Login() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const kind = useSessionStore((s) => s.kind);
  const signedIn = useSessionStore((s) => s.signedIn);
  const signedOutMessage = useSessionStore((s) => s.signedOutMessage);
  const [error, setError] = useState<string>(signedOutMessage || '');
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [login, setLogin] = useState<string>(() => getPref('last-login:login'));
  const [username, setUsername] = useState<string>(() => getPref('last-login:username'));
  const [password, setPassword] = useState('');

  if (kind === 'business') return <Navigate to="/dashboard" replace />;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('POST', '/auth/login', { login, username, password });
      setPref('last-login:login', login);
      setPref('last-login:username', username);
      // /auth/me shape: { kind: 'business' } — but after login we know; grab the
      // employee from the bootstrap query the Shell will trigger.
      const me = await api<{ kind: 'business' | 'platform' | null }>('GET', '/auth/me');
      qc.clear(); // never show the previous account's cached records
      signedIn(me.kind);
      nav('/dashboard', { replace: true });
    } catch (x) {
      setError(x instanceof ApiFail ? x.message : 'Could not sign in.');
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-logo">
          <img src={brandLogo()} alt="Yuevaan Consultancy logo" />
        </div>
        <div className="auth-brand">Welcome back</div>
        <div className="auth-sub">Sign in to your business.</div>
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="login-id">Business email or Business ID</label>
            <input
              id="login-id"
              required
              name="login"
              autoComplete="organization"
              autoCapitalize="off"
              spellCheck={false}
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              placeholder="you@business.bt or BIZ-ABC123"
            />
          </div>
          <div className="field">
            <label htmlFor="login-user">
              Employee username <i>owners can leave this blank</i>
            </label>
            <input
              id="login-user"
              name="username"
              autoComplete="username"
              autoCapitalize="off"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="login-pw">Password</label>
            <div className="password-wrap">
              <input
                id="login-pw"
                type={showPw ? 'text' : 'password'}
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPw((v) => !v)}
              >
                {showPw ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
          <div id="login-error" className="form-error" role="alert">{error}</div>
          <button className="btn primary block" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <div className="auth-note">
          Forgotten your password? Your owner can set a new one in Employees. Owners: call the platform administrator.
        </div>
        <div className="auth-links">
          <button className="link-btn" onClick={() => nav('/register')}>Register a new business</button>
          <button className="link-btn" onClick={() => nav('/saas-admin-login')}>Platform administrator</button>
        </div>
      </div>
    </div>
  );
}
