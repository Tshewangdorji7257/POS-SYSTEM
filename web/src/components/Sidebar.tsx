import { NavLink, useLocation } from 'react-router-dom';
import { NAV_GROUPS, TYPE_ICONS, labelOf } from '../lib/nav';
import { sees } from '../lib/permissions';
import { Icon } from './Icon';
import { brandLogo, Catalog } from '../lib/shared';
import type { BootstrapPayload } from '../lib/tenant';
import { useSessionStore } from '../store/session';

export interface SidebarProps {
  tenant: BootstrapPayload;
}

// `menu` is the restaurant-specific label for `products`; the sidebar uses the
// same screen key but a different label.
const SCREEN_ALIAS: Record<string, string> = {}; // reserved for future aliases

// `active === 'invoices'` when on `/receipt` (vanilla: js/ui.js:98). Captured here
// for the active-item highlight.
function screenFromPath(pathname: string): string {
  const seg = pathname.split('/').filter(Boolean)[0] || 'dashboard';
  if (seg === 'receipt') return 'invoices';
  if (seg === 'menu') return 'products';
  return SCREEN_ALIAS[seg] || seg;
}

export function Sidebar({ tenant }: SidebarProps) {
  const { pathname } = useLocation();
  const employee = useSessionStore((s) => s.employee);
  const active = screenFromPath(pathname);
  const biz = tenant.business;
  const isBranch = !tenant.branch.isHead;
  const typeLabel = Catalog.TYPES[biz.type]?.label || '';

  return (
    <aside className="sidebar">
      <div className="brand">
        <img src={biz.logo || brandLogo()} alt="" />
        <div className="brand-text">
          <div className="mark">{biz.name}</div>
          <div className="sub">{TYPE_ICONS[biz.type] ? <Icon name={TYPE_ICONS[biz.type]!} size={13} /> : null} {isBranch ? tenant.branch.name : typeLabel}</div>
        </div>
      </div>
      <nav className="nav-list" data-keep="nav" aria-label="Main">
        {NAV_GROUPS.map(([groupLabel, keys], gi) => {
          const visible = keys.filter((s) => sees(tenant, employee, s));
          if (!visible.length) return null;
          return (
            <div className="nav-group" key={gi}>
              {groupLabel ? <div className="nav-section-label">{groupLabel}</div> : null}
              {visible.map((s) => {
                const label = labelOf(s, tenant);
                return (
                  <NavLink
                    key={s}
                    to={`/${s}`}
                    className={() => `nav-item${active === s ? ' active' : ''}`}
                    aria-current={active === s ? 'page' : undefined}
                    title={label}
                    style={{ textDecoration: 'none' }}
                  >
                    <Icon name={s} />
                    <span className="lbl">{label}</span>
                  </NavLink>
                );
              })}
            </div>
          );
        })}
      </nav>
      <div className="sidebar-foot">
        <span className="mono">{biz.id}</span>
        <span>POS SYSTEM</span>
      </div>
    </aside>
  );
}
