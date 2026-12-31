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

export interface BootstrapPayload {
  me: BootstrapMe;
  business: BootstrapBusiness;
  branch: BootstrapBranch;
  branches: BootstrapBranch[];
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

export const bootstrapKey = ['bootstrap'] as const;

export function useTenant(enabled: boolean = true) {
  return useQuery({
    queryKey: bootstrapKey,
    queryFn: () => api<BootstrapPayload>('GET', '/bootstrap'),
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}

export function useInvalidateTenant() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: bootstrapKey });
}
