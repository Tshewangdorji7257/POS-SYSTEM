import { FormEvent, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiFail } from '../lib/api';
import { brandLogo } from '../lib/shared';
import { TYPE_ICONS } from '../lib/nav';
import { setPref } from '../lib/prefs';
import { useSessionStore } from '../store/session';
import { CurrencyPicker } from '../components/CurrencyPicker';
import { Icon } from '../components/Icon';

interface PublicSetup {
  types: Array<[string, string]>;
  plans: Array<{ name: string; price: number }>;
  demo: boolean;
}

// DOM ported from js/auth.js:register (PUBLIC_SCREENS.register). Pixel-diffed
// against the Phase 0 baseline at :4000 in web/tests/phase2.spec.ts.
// The Leaflet map is NOT loaded here — the vanilla also only shows "Loading map…"
// until a user interacts; stabilize CSS hides the map pane in diffs.
export function Register() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const signedIn = useSessionStore((s) => s.signedIn);
  const [setup, setSetup] = useState<PublicSetup | null>(null);
  const [setupErr, setSetupErr] = useState('');
  const [error, setError] = useState('');
  const [type, setType] = useState('');
  const [busy, setBusy] = useState(false);
  const [baseCurrency, setBaseCurrency] = useState('BTN');

  useEffect(() => {
    api<PublicSetup>('GET', '/public/setup')
      .then(setSetup)
      .catch((e) => setSetupErr((e as Error).message));
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const password = String(fd.get('password') || '');
    const password2 = String(fd.get('password2') || '');
    if (password !== password2) { setError('The two passwords are different.'); return; }
    const body = Object.fromEntries(fd.entries()) as Record<string, string>;
    setBusy(true);
    setError('');
    try {
      const r = await api<{ businessId: string }>('POST', '/auth/register', body);
      setPref('last-login:login', body.email || '');
      setPref('last-login:username', '');
      qc.clear(); // never show the previous account's cached records
      signedIn('business');
      nav('/dashboard', { replace: true });
      void r;
    } catch (x) {
      setError(x instanceof ApiFail ? x.message : 'Could not register.');
      setBusy(false);
    }
  }

  if (!setup) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <div className="auth-logo"><img src={brandLogo()} alt="Yuevaan Consultancy logo" /></div>
          <div className="auth-brand">Register your business</div>
          <div className="auth-sub">{setupErr || 'Loading…'}</div>
          {setupErr ? (
            <button className="btn outline" onClick={() => { setSetupErr(''); setSetup(null); api<PublicSetup>('GET', '/public/setup').then(setSetup).catch((e) => setSetupErr((e as Error).message)); }}>Try again</button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card wide">
        <div className="auth-logo"><img src={brandLogo()} alt="Yuevaan Consultancy logo" /></div>
        <div className="auth-brand">Register your business</div>
        <div className="auth-sub">30 days free. No payment details needed.</div>
        <form onSubmit={submit}>
          <div className="grid cols-2">
            <div className="field">
              <label htmlFor="r-name">Business name</label>
              <input id="r-name" required name="name" maxLength={120} placeholder="e.g. Thimphu Grill House" />
            </div>
            <div className="field">
              <label htmlFor="r-type">Business type</label>
              <div className="type-pick">
              {TYPE_ICONS[type] ? <span className="kpi-ic"><Icon name={TYPE_ICONS[type]!} /></span> : null}
              <select id="r-type" name="type" required value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">Choose a type</option>
                {setup.types.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              </div>
              <div className="hint">This decides which screens you get. You can switch extra ones on later.</div>
            </div>
            <div className="field">
              <label htmlFor="r-owner">Owner's name</label>
              <input id="r-owner" required name="ownerName" maxLength={120} autoComplete="name" />
            </div>
            <div className="field">
              <label htmlFor="r-phone">Phone</label>
              <input id="r-phone" required name="phone" type="tel" autoComplete="tel" placeholder="17 12 34 56" />
            </div>
            <div className="field">
              <label htmlFor="r-email">Business email</label>
              <input id="r-email" required type="email" name="email" autoComplete="email" />
              <div className="hint">You will sign in with this.</div>
            </div>
            <div className="field">
              <label htmlFor="r-gst">GST registration number <i>if registered</i></label>
              <input id="r-gst" name="gstNo" maxLength={40} />
              <div className="hint">Leave blank if you are not registered. GST is then not charged.</div>
            </div>
            <div className="field">
              <label htmlFor="r-pw">Password (at least 8 characters)</label>
              <div className="password-wrap">
                <input id="r-pw" type="password" name="password" autoComplete="new-password" required minLength={8} />
              </div>
            </div>
            <div className="field">
              <label htmlFor="r-pw2">Repeat the password</label>
              <div className="password-wrap">
                <input id="r-pw2" type="password" name="password2" autoComplete="new-password" required minLength={8} />
              </div>
            </div>
            <div className="field">
              <label htmlFor="r-plan">Plan after the trial</label>
              <select id="r-plan" name="plan" defaultValue="Professional">
                {setup.plans.map((p) => (
                  <option key={p.name} value={p.name}>{p.name}, Nu. {p.price.toLocaleString('en-IN')} a month</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Currency you price in</label>
              <CurrencyPicker id="reg" value={baseCurrency} onChange={setBaseCurrency} name="baseCurrency" />
            </div>
            <div className="field" style={{ gridColumn: '1/-1' }}>
              <label htmlFor="reg-address">Business location</label>
              <input name="address" id="reg-address" placeholder="Building, street, town, dzongkhag" autoComplete="street-address" />
              <input type="hidden" name="lat" id="reg-lat" />
              <input type="hidden" name="lng" id="reg-lng" />
              <div className="map-tools">
                <input id="reg-map-q" type="search" aria-label="Search the map" placeholder="Search a place, e.g. Norzin Lam, Thimphu" />
                <button type="button" className="btn outline sm">Search</button>
                <button type="button" className="btn outline sm"><Icon name="pin" size={16} />Use my location</button>
              </div>
              <div id="reg-map" className="reg-map"><div className="reg-map-msg">Loading map…</div></div>
              <div id="reg-map-hint" className="map-hint">Optional. Tap the map to mark your business; the address fills in automatically.</div>
            </div>
          </div>
          <div id="login-error" className="form-error" role="alert">{error}</div>
          <button className="btn primary block" type="submit" disabled={busy}>
            {busy ? 'Creating…' : 'Create my business'}
          </button>
        </form>
        <div className="auth-links">
          <button className="link-btn" onClick={() => nav('/login')}>Already registered? Sign in</button>
        </div>
      </div>
    </div>
  );
}
