// Toast + nav-mini preference. Modals and the POS draft land later alongside
// their screens. Nav-mini is persisted under the SAME localStorage key the
// vanilla app uses (`pos_pref:pref:navMini`), so current users don't lose it.
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

interface UiState {
  toast: string | null;
  showToast: (message: string | null) => void;
  navMini: boolean;
  setNavMini: (v: boolean) => void;
}

// Wrapper that targets localStorage with the vanilla app's `pos_pref:` prefix,
// but keyed per-entry. See js/api.js:3-6 — the vanilla `db.get/set` stored each
// preference as its own `pos_pref:<name>` key. We mimic that via a custom
// storage adapter so a single Zustand persist config can reach existing keys.
const prefStorage = createJSONStorage<UiState>(() => ({
  getItem: (_name) => {
    const navMini = localStorage.getItem('pos_pref:pref:navMini');
    return JSON.stringify({ state: { navMini: navMini === 'true' || navMini === '1' } });
  },
  setItem: (_name, value) => {
    try {
      const parsed = JSON.parse(value) as { state: Pick<UiState, 'navMini'> };
      localStorage.setItem('pos_pref:pref:navMini', String(!!parsed.state.navMini));
    } catch {
      /* private browsing */
    }
  },
  removeItem: () => localStorage.removeItem('pos_pref:pref:navMini'),
}));

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      toast: null,
      showToast: (message) => set({ toast: message }),
      navMini: false,
      setNavMini: (v) => set({ navMini: v }),
    }),
    {
      name: 'ui',
      version: 1,
      storage: prefStorage,
      partialize: (s) => ({ navMini: s.navMini }) as unknown as UiState, // only navMini persists
    },
  ),
);
