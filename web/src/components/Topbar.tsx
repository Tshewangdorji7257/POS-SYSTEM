import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Icon } from './Icon';
import { Avatar } from './Avatar';
import { ChangePassword } from './ChangePassword';
import { CurrencyPicker } from './CurrencyPicker';
import { labelOf } from '../lib/nav';
import { sees } from '../lib/permissions';
import { api } from '../lib/api';
import { useSessionStore } from '../store/session';
import { useUiStore } from '../store/ui';
import type { BootstrapPayload } from '../lib/tenant';
import { displayCurrency } from '../lib/money';

export interface TopbarProps {
  tenant: BootstrapPayload;
  onToggleNav: () => void;
}

function screenFromPath(pathname: string): string {
  const seg = pathname.split('/').filter(Boolean)[0] || 'dashboard';
  if (seg === 'receipt') return 'invoices';
  return seg;
}

// DOM ported from js/ui.js:104-108. Dropdowns are closed by default; opening
// them is state local to this component (matches vanilla's toggleMenu).
export function Topbar({ tenant, onToggleNav }: TopbarProps) {
  const { pathname } = useLocation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const employee = useSessionStore((s) => s.employee);
  const signOut = useSessionStore((s) => s.signOut);
  const toast = useUiStore((s) => s.showToast);
  const screen = screenFromPath(pathname);
  const title = labelOf(screen, tenant);
  const who = employee?.name || employee?.username || '';
  const role = employee?.role || '';
  const st = tenant.subscription.status;
  const dispCur = displayCurrency(tenant);

  const [openMenu, setOpenMenu] = useState<null | 'notif' | 'user'>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!openMenu) return;
    const onClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpenMenu(null);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [openMenu]);

  async function logout() {
    try { await api('POST', '/auth/logout'); } catch (e) { toast((e as Error).message); return; }
    qc.clear();
    signOut();
    nav('/login', { replace: true });
  }

  return (
    <header className="topbar">
      <button className="icon-btn" onClick={onToggleNav} aria-label="Toggle menu">
        <Icon name="sidebar" />
      </button>
      <h1>{title}</h1>
      <div className="topbar-right" ref={rootRef}>
        {st !== 'Active' ? <span className={`sub-badge ${st.toLowerCase()}`}>{st}</span> : null}

        <CurrencyPicker
          id="top"
          value={dispCur}
          onChange={(_c) => { /* display currency switching lands in a later phase */ }}
          compact
          right
        />

        <div className={`menu${openMenu === 'notif' ? ' open' : ''}`} id="menu-notif">
          <button
            className="icon-btn"
            onClick={(e) => { e.stopPropagation(); setOpenMenu(openMenu === 'notif' ? null : 'notif'); }}
            aria-label="Notifications (0)"
          >
            <Icon name="bell" />
          </button>
          <div className="menu-pop notif">
            <div className="menu-title">Notifications</div>
            <div className="empty-state">You're all caught up.</div>
          </div>
        </div>

        {sees(tenant, employee, 'settings') ? (
          <button
            className="icon-btn hide-sm"
            onClick={() => nav('/settings')}
            aria-label="Settings"
            title="Settings"
          >
            <Icon name="settings" />
          </button>
        ) : null}

        <div className={`menu${openMenu === 'user' ? ' open' : ''}`} id="menu-user">
          <button
            className="user-btn"
            onClick={(e) => { e.stopPropagation(); setOpenMenu(openMenu === 'user' ? null : 'user'); }}
            aria-label="Account menu"
          >
            <Avatar name={who} />
            <span className="user-text">
              <b>{who}</b>
              <small>{role}</small>
            </span>
            <Icon name="chevron" size={16} />
          </button>
          <div className="menu-pop">
            <div className="menu-title">
              {who}
              <small>{role} · {tenant.business.name}</small>
            </div>
            {sees(tenant, employee, 'settings') ? (
              <button className="menu-item" onClick={() => { setOpenMenu(null); nav('/settings'); }}>
                <Icon name="settings" />Settings
              </button>
            ) : null}
            <button className="menu-item" onClick={() => { setOpenMenu(null); setPwOpen(true); }}>
              <Icon name="key" />Change password
            </button>
            <button className="menu-item danger" onClick={logout}>
              <Icon name="logout" />Log out
            </button>
          </div>
        </div>
      </div>
      {pwOpen ? <ChangePassword onClose={() => setPwOpen(false)} /> : null}
    </header>
  );
}
