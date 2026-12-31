import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// The UMD globals that lib/shared.ts expects. In Phase 1 these are loaded by
// <script> tags in index.html; under JSDOM they aren't there, so stub minimally.
// Keep the surface tight: a snapshot test that doesn't need these shouldn't be
// paying the cost of the real file either.
(globalThis as any).window = (globalThis as any).window || {};
const w = (globalThis as any).window;
// jsdom under Vitest ships a stub localStorage with no methods — give it a
// real in-memory store so Zustand's persist middleware (used by Pos's store)
// can read/write across test cases.
if (!w.localStorage || typeof w.localStorage.setItem !== 'function') {
  const m = new Map<string, string>();
  w.localStorage = {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => Array.from(m.keys())[i] ?? null,
    removeItem: (k: string) => { m.delete(k); },
    setItem: (k: string, v: string) => { m.set(k, v); },
  };
}
w.LOGO_DATA_URI = 'data:image/png;base64,';
w.Pricing = {
  round2: (n: number) => Math.round(n * 100) / 100,
  lineTax: () => ({ taxable: 0, tax: 0, total: 0 }),
  computeBill: () => ({ lines: [], subtotal: 0, discount: 0, taxable: 0, tax: 0, charges: 0, total: 0, adjust: { base: 0, tierPct: 0, tierAmt: 0, manualType: 'percent', manualValue: 0, manualAmt: 0, extra: 0 } }),
  promotionFor: () => null,
  lineDiscount: () => 0,
  taxFor: () => ({ rate: 0, inclusive: false }),
};
w.Catalog = {
  TYPES: { Grocery: { label: 'Grocery / Supermarket', modules: [] }, Restaurant: { label: 'Restaurant / Café', modules: ['orders', 'tables', 'recipes'] } },
  MODULES: { pos: ['Point of sale', 1] },
  OPTIONAL: [],
  ACTIONS: { discount: 'Give discounts at the till' },
  ROLES: { Owner: null, Cashier: { screens: ['pos'], actions: [] } },
  PAYMENTS: { wallets: ['mBoB', 'mPay'], banks: ['Bank of Bhutan'], methods: ['Cash', 'Card', 'mBoB', 'mPay', 'Bank', 'Credit'] },
  JOB_STATUSES: [],
  ORDER_STATUSES: [],
  full: (r: string) => r === 'Owner' || r === 'Admin',
  modulesFor: () => ['pos'],
  permsOf: (u: { role: string; perms?: unknown }) => (u.perms as any) || { screens: [], actions: [] },
};

afterEach(() => cleanup());
