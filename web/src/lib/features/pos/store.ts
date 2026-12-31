// POS UI state. In vanilla this lives on S.ui + S.posDraft (in-memory, cleared
// on reload). Here we persist posDraft to localStorage so an accidental reload
// doesn't lose a half-built sale — but every path that "ends" the sale
// (checkout, clear, void) MUST rotate the idempotency key, so a draft whose
// key has already been sent can never cross into a new sale. See the stale-
// key test in store.test.ts, which locks the contract MIGRATION_PROMPT §3
// spells out.

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { newKey } from '../../api';
import type { BillDiscount, CartLine, PaymentLine, PriceLevel } from './pricing';

// Fallback so tests and SSR can import this file without crashing when the
// Window has no localStorage. The real app always uses window.localStorage.
function memStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => Array.from(m.keys())[i] ?? null,
    removeItem: (k) => { m.delete(k); },
    setItem: (k, v) => { m.set(k, v); },
  };
}

export interface PosUi {
  cart: CartLine[];
  payLines: PaymentLine[];
  key: string;
  customerId: string;
  orderType: string;
  billDiscount: BillDiscount;
  charges: number;
  priceLevel: PriceLevel;
  dueDate: string;
  busy: boolean;
  posQ: string;
  posCat: string;
  posView: 'grid' | 'table';
}

const emptyUi = (): PosUi => ({
  cart: [],
  payLines: [],
  key: newKey(),
  customerId: '',
  orderType: 'Walk-in',
  billDiscount: { type: 'percent', value: 0 },
  charges: 0,
  priceLevel: 'retail',
  dueDate: '',
  busy: false,
  posQ: '',
  posCat: '',
  posView: 'table',
});

interface PosState {
  ui: PosUi;
  draft: PosUi | null;
  set<K extends keyof PosUi>(key: K, value: PosUi[K]): void;
  patch(p: Partial<PosUi>): void;
  stashDraft(): void;
  restoreDraft(): void;
  reset(): void;
  rotateKey(): void;
}

export const usePosStore = create<PosState>()(
  persist(
    (set, get) => ({
      ui: emptyUi(),
      draft: null,
      set: (key, value) => set((s) => ({ ui: { ...s.ui, [key]: value } })),
      patch: (p) => set((s) => ({ ui: { ...s.ui, ...p } })),
      stashDraft: () => {
        const { ui } = get();
        if (ui.cart.length || ui.payLines.length) set({ draft: ui });
      },
      restoreDraft: () => {
        const d = get().draft;
        if (d) set({ ui: d, draft: null });
      },
      // reset() is called on successful checkout, on Clear, and on void. In
      // every case the old idempotency key has either been sent to the server
      // or is being abandoned, so emptyUi() rotates it — the next cart cannot
      // ride a stale key. Locked by the stale-key test.
      reset: () => set({ ui: emptyUi(), draft: null }),
      rotateKey: () => set((s) => ({ ui: { ...s.ui, key: newKey() } })),
    }),
    {
      name: 'pos',
      version: 1,
      storage: createJSONStorage(() => {
        if (typeof window === 'undefined') return memStorage();
        try {
          const t = '__pos_probe__';
          window.localStorage.setItem(t, '1');
          window.localStorage.removeItem(t);
          return window.localStorage;
        } catch {
          return memStorage();
        }
      }),
      // Only the draft is persisted — the live ui is rebuilt from the draft on
      // mount (Pos's useEffect calls restoreDraft()), and the key inside the
      // draft is left intact so a reload resumes the same sale, but reset()
      // then rotates it when the sale completes.
      partialize: (s) => ({ draft: s.draft }) as unknown as PosState,
    },
  ),
);
