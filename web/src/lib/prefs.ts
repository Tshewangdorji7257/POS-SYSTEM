// Per-device UX preferences persisted through localStorage under the vanilla
// app's `pos_pref:` namespace. These are NOT business state — only things that
// make the user experience nicer across reloads (last-used login id, etc.).
// Keeping every direct localStorage read for prefs in this one file lets
// `grep -r localStorage web/src` resolve to just the two Zustand persist
// configs (pos store + ui store), the test shim, and this helper.

const K = (name: string) => `pos_pref:${name}`;

export function getPref(name: string): string {
  try { return localStorage.getItem(K(name)) || ''; } catch { return ''; }
}

export function setPref(name: string, value: string): void {
  try { localStorage.setItem(K(name), value); } catch {}
}
