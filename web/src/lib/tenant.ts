// useTenant(): one TanStack Query for the /bootstrap payload. Replaces the
// hand-rolled remote() / withRemote() cache in js/api.js. Everything the shell
// needs (business, modules, perms, taxrates, promotions, etc.) comes from here.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export interface BootstrapMe {
  id: string;
  name: string;
  username: string;
  role: string;
  branchId?: string | null;
  perms?: { screens: string[]; actions: string[] } | null;
}

export interface BootstrapBusiness {
  id: string;
  name: string;
  type: string;
  ownerName: string;
  phone: string;
  email: string;
  address: string;
  gstNo: string;
  logo: string;
  baseCurrency: string;
  displayCurrency: string;
  settings: Record<string, unknown>;
  pricing: Record<string, unknown>;
  isDemo: boolean;
}

export interface BootstrapBranch {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  manager: string;
  isHead: boolean;
  active: boolean;
}

export interface BootstrapCategory { id: string; groupName: string; name: string; icon: string; sort: number }

export interface BootstrapPayload {
  me: BootstrapMe;
  business: BootstrapBusiness;
  branch: BootstrapBranch;
  branches: BootstrapBranch[];
  settings: Record<string, unknown>;
  pricing: Record<string, number>;
  categories: BootstrapCategory[];
  modules: string[];
  perms: { screens: string[]; actions: string[] };
  subscription: { plan: string; status: string; startedAt: string; expiresAt?: string; allowed: boolean; planModules?: string[] };
  plans: unknown[];
  taxrates: unknown[];
  promotions: unknown[];
  modifierGroups: unknown[];
  staff: unknown[];
  products: unknown[];
  customers: unknown[];
  suppliers: unknown[];
  expenses: unknown[];
  users: unknown[];
  transactions: unknown[];
  payments: unknown[];
  inventory: unknown[];
  orders: unknown[];
  tables: unknown[];
  heldOrders: unknown[];
  auditLogs: unknown[];
  shift: unknown;
}

type Row = Record<string, unknown>;
const each = (list: unknown[] | undefined, f: (x: Row) => Row): Row[] => ((list || []) as Row[]).map((x) => ({ ...x, ...f(x) }));

// Turns the server's answer into the shapes the screens read (js/api.js adapt()).
// The server's own field names stay on every record.
export function adapt(b: BootstrapPayload): BootstrapPayload {
  return {
    ...b,
    settings: b.business.settings || {},
    pricing: (b.business.pricing || {}) as Record<string, number>,
    categories: b.categories || [],
    // available is null when stock isn't counted, and is worked out for packs and recipes
    products: each(b.products, (p) => ({ ownStock: p.stock, stock: p.available ?? 0, untracked: p.available === null })),
    customers: each(b.customers, (c) => ({ totalSpent: Number(c.spent) || 0, outstandingBalance: Number(c.balance) || 0 })),
    suppliers: each(b.suppliers, (s) => ({ amountPaid: Number(s.paid) || 0, amountOutstanding: Number(s.balance) || 0 })),
    expenses: each(b.expenses, (e) => ({ paymentMethod: e.method })),
    payments: each(b.payments, (p) => ({ invoiceId: p.refNo, txnId: p.saleId })),
    orders: each(b.orders, (o) => ({ table: o.tableName || '' })),
    heldOrders: each(b.heldOrders, (h) => { const d = (h.data || {}) as Row; return { ...d, id: h.id, label: h.label, cart: d.cart || [] }; }),
    auditLogs: each(b.auditLogs, (l) => ({ by: l.byName })),
  };
}

export const bootstrapKey = ['bootstrap'] as const;

export function useTenant(enabled: boolean = true) {
  return useQuery({
    queryKey: bootstrapKey,
    queryFn: () => api<BootstrapPayload>('GET', '/bootstrap').then(adapt),
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}

// After a change every cached answer may be out of date: stock, balances, reports and histories.
export function useInvalidateTenant() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}
