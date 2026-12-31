// The platform administrator's app: one route, with the open screen in the address (?tab=, ?id=) so Back works.
// Everything reads /platform/overview; the screens are in lib/features/platform.
import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../components/Avatar';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { Icon } from '../components/Icon';
import { api } from '../lib/api';
import { brandLogo } from '../lib/shared';
import { Activity } from '../lib/features/platform/Activity';
import { Businesses } from '../lib/features/platform/Businesses';
import { Overview } from '../lib/features/platform/Overview';
import { Payments } from '../lib/features/platform/Payments';
import { Plans } from '../lib/features/platform/Plans';
import { Reports } from '../lib/features/platform/Reports';
import { platformKey, type PlatformData } from '../lib/features/platform/shared';
import { useSessionStore } from '../store/session';
import { useUiStore } from '../store/ui';

const TABS = [
  ['overview', 'Overview', 'dashboard'], ['claims', 'Payments to check', 'payments'], ['businesses', 'Businesses', 'branches'],
  ['plans', 'Plans & access', 'subscription'], ['reports', 'Reports', 'reports'], ['activity', 'Activity', 'audit'],
] as const;

export function Platform() {
  const nav = useNavigate(), qc = useQueryClient();
  const kind = useSessionStore((s) => s.kind), booted = useSessionStore((s) => s.booted), signOut = useSessionStore((s) => s.signOut);
  const { showToast: toast, navMini, setNavMini } = useUiStore();
  const [params, setParams] = useSearchParams();
  const [demo, setDemo] = useState(false), [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: platformKey, queryFn: () => api<PlatformData>('GET', '/platform/overview'), enabled: kind === 'platform', retry: false });

  if (!booted) return null;
  if (kind !== 'platform') return <Navigate to="/saas-admin-login" replace />;

  const [tab, title] = TABS.find((t) => t[0] === params.get('tab')) || TABS[0];
  const go = (t: string, more: Record<string, string> = {}) => { setParams({ tab: t, ...more }); setOpen(false); window.scrollTo(0, 0); };
  async function logout() {
    try { await api('POST', '/auth/logout'); } catch (e) { toast((e as Error).message); return; }
    qc.clear();
    signOut();
    nav('/saas-admin-login', { replace: true });
  }

  const waiting = q.data?.claims.filter((c) => c.status === 'Pending').length || 0;
  const p = q.data ? { d: q.data, demo, setDemo, go } : null;
  return (
    <div id="app-shell" className={`${navMini ? 'nav-mini' : ''}${open ? ' nav-open' : ''}`.trim()}>
      <div className="nav-scrim" onClick={() => setOpen(false)} />
      <aside className="sidebar">
        <div className="brand"><img src={brandLogo()} alt="" /><div className="brand-text"><div className="mark">POS SYSTEM</div><div className="sub">Platform administration</div></div></div>
        <nav className="nav-list" aria-label="Main">
          {TABS.map(([k, l, icon]) => (
            <button key={k} className={`nav-item${tab === k ? ' active' : ''}`} aria-current={tab === k ? 'page' : undefined} title={l} onClick={() => go(k)}>
              <Icon name={icon} /><span className="lbl">{l}</span>{k === 'claims' && waiting ? <span className="nav-badge">{waiting}</span> : null}
            </button>
          ))}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="icon-btn" aria-label="Toggle menu" onClick={() => (window.innerWidth <= 900 ? setOpen(!open) : setNavMini(!navMini))}><Icon name="sidebar" /></button>
          <h1>{title}</h1>
          <div className="topbar-right">
            {q.data?.me ? <><Avatar name={q.data.me} /><span className="user-text"><b>{q.data.me}</b><small>Administrator</small></span></> : null}
            <button className="btn sm outline" onClick={logout}><Icon name="logout" size={16} />Log out</button>
          </div>
        </header>
        {q.data && !q.data.activity ? <div className="pw-banner"><span><b>Restart the server to finish the update.</b> It is still running the old version, so Activity and password resets don’t work yet.</span></div> : null}
        <main className="content">
          <ErrorBoundary key={tab}>
          {!p ? (q.isError
            ? <div className="card empty-state">{(q.error as Error).message}<br /><button className="btn outline" onClick={() => q.refetch()}>Try again</button></div>
            : <div className="card loading-state"><span className="spin" />Loading…</div>)
            : tab === 'overview' ? <Overview {...p} />
              : tab === 'claims' ? <Payments {...p} />
                : tab === 'businesses' ? <Businesses {...p} id={params.get('id') || ''} />
                  : tab === 'plans' ? <Plans {...p} />
                    : tab === 'reports' ? <Reports {...p} />
                      : <Activity {...p} />}
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
