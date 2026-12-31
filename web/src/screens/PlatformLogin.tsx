// Ports js/auth.js:38-39 PUBLIC_SCREENS['saas-admin-login'] + platformSignIn.
// The platform login is a separate screen because platform sessions use the
// same cookie but a different kind on /auth/me (`platform`).

import { FormEvent, useState } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiFail } from '../lib/api';
import { brandLogo } from '../lib/shared';
import { useSessionStore } from '../store/session';

export function PlatformLogin() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const kind = useSessionStore((s) => s.kind);
  const signedIn = useSessionStore((s) => s.signedIn);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  if (kind === 'platform') return <Navigate to="/saas-admin" replace />;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      await api('POST', '/auth/platform', { username, password });
      qc.clear(); // never show the previous account's cached records
      signedIn('platform');
      nav('/saas-admin', { replace: true });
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
        <div className="auth-brand">Platform administration</div>
        <div className="auth-sub">For the people who run this system. Not a business account.</div>
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="pf-user">Username</label>
            <input id="pf-user" required name="username" autoComplete="username"
              value={username} onChange={(e) => setUsername(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="pf-pw">Password</label>
            <div className="password-wrap">
              <input id="pf-pw" type={showPw ? 'text' : 'password'}
                name="password" autoComplete="current-password" required
                value={password} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" className="password-toggle" onClick={() => setShowPw((v) => !v)}>
                {showPw ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
          <div id="login-error" className="form-error" role="alert">{error}</div>
          <button className="btn primary block" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <div className="auth-links">
          <button className="link-btn" onClick={() => nav('/login')}>Back to business sign-in</button>
        </div>
      </div>
    </div>
  );
}
