// Types and small helpers for the platform administrator's screens.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { bt } from '../../time';
import { useUiStore } from '../../../store/ui';

export interface Claim {
  id: string; businessId: string; createdAt: string; decidedAt?: string; business: string; isDemo?: boolean | 0 | 1; plan: string;
  bank: string; reference: string; amount: number; status: 'Pending' | 'Approved' | 'Rejected';
}
export interface HistoryRow { id: string; at: string; event: string; amount?: number; byName?: string }
export interface Business {
  id: string; name: string; type: string; typeLabel: string; isDemo?: boolean | 0 | 1;
  ownerName: string; email?: string; phone?: string; address?: string;
  branches: number; users: number; invoices: number; sales: number;
  createdAt: string; history: HistoryRow[];
  subscription: { plan: string; status: string; expiresAt?: string; modules?: string[] };
}
export interface Plan { name: string; price: number; modules?: string[] }
export interface LogRow { id: string; at: string; byName: string; detail: string; businessId?: string; business?: string }
export interface PlatformData {
  me: string; businesses: Business[]; claims: Claim[]; plans: Plan[];
  modules: Array<[string, string]>;
  activity?: LogRow[]; // missing when the server hasn't been restarted since the update
}
export interface ScreenProps {
  d: PlatformData;
  demo: boolean;
  setDemo: (v: boolean) => void;
  go: (tab: string, more?: Record<string, string>) => void;
}

export const platformKey = ['platform'] as const;
export const ENDING_DAYS = 7;

/** Calendar days (Bhutan) until the end date: 0 is today, negative is past, null means no end date. */
export function daysLeft(b: Business, now = Date.now()): number | null {
  const end = b.subscription.expiresAt ? Date.parse(b.subscription.expiresAt) : NaN;
  if (Number.isNaN(end)) return null;
  const day = (ms: number) => Date.parse(bt(ms).slice(0, 10));
  return (day(end) - day(now)) / 864e5;
}
export function endText(n: number, ended = n < 0): string {
  if (n === 0) return ended ? 'Ended today' : 'Ends today';
  if (n > 0) return `Ends in ${n} day${n === 1 ? '' : 's'}`;
  return `Ended ${-n} day${n === -1 ? '' : 's'} ago`;
}
export const isRunning = (b: Business) => ['Active', 'Trial'].includes(b.subscription.status);
export const endingSoon = (b: Business, now?: number) => {
  const n = daysLeft(b, now);
  return isRunning(b) && n !== null && n >= 0 && n <= ENDING_DAYS;
};
/** Ended by itself in the last month: still worth a call. Suspended and cancelled ones are left out. */
export const justEnded = (b: Business, now?: number) => {
  const n = daysLeft(b, now);
  return b.subscription.status === 'Expired' && n !== null && n <= 0 && n >= -30;
};

export const real = (list: Business[], demo: boolean) => (demo ? list : list.filter((b) => !b.isDemo));

/** Money received from subscriptions, by month (YYYY-MM, Bhutan time). */
export function moneyByMonth(list: Business[]): Record<string, number> {
  const o: Record<string, number> = {};
  list.forEach((b) => b.history.forEach((h) => {
    if (!h.amount) return;
    const k = bt(Date.parse(h.at)).slice(0, 7);
    o[k] = Math.round(((o[k] || 0) + h.amount) * 100) / 100;
  }));
  return o;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
export function lastMonths(n: number, today = bt()): Array<{ key: string; label: string }> {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)) - 1;
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - (n - 1 - i), 1));
    return { key: d.toISOString().slice(0, 7), label: `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}` };
  });
}

export function whenShort(iso: string): string {
  if (!iso) return '';
  const d = bt(Date.parse(iso));
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`;
}

/** Saves, reports the result, and stays "pending" until the fresh data has arrived so a second click can't undo the first. */
export function usePlatformSave() {
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);
  return useMutation({
    mutationFn: (v: { method?: 'PUT' | 'POST'; url: string; body: unknown; done?: string }) => api(v.method || 'PUT', v.url, v.body),
    onSuccess: async (_r, v) => { toast(v.done || 'Saved.'); await qc.invalidateQueries({ queryKey: platformKey }); },
    onError: async (e: Error) => { toast(e.message); await qc.invalidateQueries({ queryKey: platformKey }); },
  });
}
