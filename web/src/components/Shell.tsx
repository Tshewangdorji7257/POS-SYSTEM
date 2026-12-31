import { useEffect, useState } from 'react';
import { Outlet, useLocation, Navigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { useTenant } from '../lib/tenant';
import { useSessionStore } from '../store/session';
import { useUiStore } from '../store/ui';

// Shell wraps every signed-in route. Fetches the bootstrap payload once,
// hands it to Sidebar + Topbar + the current screen.
export function Shell() {
  const kind = useSessionStore((s) => s.kind);
  const booted = useSessionStore((s) => s.booted);
  const signedIn = useSessionStore((s) => s.signedIn);
  const navMini = useUiStore((s) => s.navMini);
  const setNavMini = useUiStore((s) => s.setNavMini);
  const { pathname } = useLocation();
  const qc = useQueryClient();
  const [navOpen, setNavOpen] = useState(false);
  const tenantQuery = useTenant(kind === 'business');
  const me = tenantQuery.data?.me;

  // Populate the session employee from the bootstrap me field so permissions
  // and the topbar can read it without passing tenant everywhere.
  useEffect(() => { if (me) signedIn('business', me); }, [me, signedIn]);

  useEffect(() => setNavOpen(false), [pathname]); // the phone menu closes once a screen is chosen

  if (!booted) return null;
  if (kind === null) return <Navigate to="/login" replace />;
  if (kind === 'platform') return <Navigate to="/saas-admin" replace />;

  // Bootstrap failed (likely 401 — session invalidated). The api() 401 path
  // will have signed the session out already; we fall through to the redirect
  // on next render. For other errors, show a minimal message.
  if (tenantQuery.isError) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <div className="auth-brand">Could not load your business</div>
          <div className="auth-sub">{(tenantQuery.error as Error).message}</div>
          <button className="btn outline" onClick={() => qc.invalidateQueries()}>Try again</button>
        </div>
      </div>
    );
  }
  if (!tenantQuery.data) return null;

  const tenant = tenantQuery.data;
  const screen = pathname.split('/').filter(Boolean)[0] || 'dashboard';
  const posMode = screen === 'pos' ? ' pos-mode' : '';
  const miniClass = navMini ? ' nav-mini' : '';
  const openClass = navOpen ? ' nav-open' : '';
  const allowed = tenant.subscription.allowed;

  return (
    <div id="app-shell" className={`${miniClass}${posMode}${openClass}`.trim()}>
      <div className="nav-scrim" onClick={() => setNavOpen(false)} />
      <Sidebar tenant={tenant} />
      <div className="main">
        <Topbar tenant={tenant} onToggleNav={() => (window.innerWidth <= 900 ? setNavOpen((v) => !v) : setNavMini(!navMini))} />
        {!allowed ? (
          <div className="pw-banner">
            <span>
              <b>Your subscription is {tenant.subscription.status.toLowerCase()}.</b>{' '}
              You can look at your records, but nothing new can be saved.
            </span>
          </div>
        ) : null}
        {tenant.business.isDemo ? (
          <div className="pw-banner">
            <span><b>Demonstration business.</b> The records here are examples.</span>
          </div>
        ) : null}
        <main className="content">
          <Outlet context={{ tenant }} />
        </main>
      </div>
    </div>
  );
}
