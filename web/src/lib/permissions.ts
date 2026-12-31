// sees() / can() / isAdmin(), built on shared/catalog.js and the session.
// Read these through the hook form in components; the bare functions take the
// same inputs the old app's helpers did and exist for utilities outside render.
import { Catalog } from './shared';
import type { CatalogRole } from './shared';

export interface SessionEmployee {
  id?: string;
  role: string;
  name?: string;
  username?: string;
  branchId?: string | null;
  perms?: CatalogRole | null;
}

// Narrow shape of what sees()/can() actually read on the tenant. Pass the whole
// BootstrapPayload — structural typing takes the fields it needs.
export interface Tenant {
  modules: string[];
  perms: CatalogRole;
}

// Keep the one-off mapping the vanilla app uses: "menu" is just "products"
// under a different label for restaurants.
const SCREEN_MODULE: Record<string, string> = { menu: 'products' };

export function isAdmin(employee: SessionEmployee | null): boolean {
  return !!employee && Catalog.full(employee.role);
}

export function sees(tenant: Tenant | null, employee: SessionEmployee | null, screen: string): boolean {
  if (!employee || !tenant) return false;
  if (screen === 'dashboard' || screen === 'receipt') return true;
  // Admin-only carve-out — preserved from js/api.js:52.
  if (['users', 'subscription', 'renew'].includes(screen)) return isAdmin(employee);
  const m = SCREEN_MODULE[screen] || screen;
  return tenant.modules.includes(m) && tenant.perms.screens.includes(m);
}

export function can(tenant: Tenant | null, action: string): boolean {
  return !!tenant && tenant.perms.actions.includes(action);
}
