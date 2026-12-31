// Who is signed in. Replaces S.session in the vanilla app. The tenant payload
// (S.cur) lives in TanStack Query under ['bootstrap'] — this store holds only
// the "signed in or not" flag, so a 401 can flip it synchronously.
import { create } from 'zustand';
import type { SessionEmployee } from '../lib/permissions';

export type SessionKind = 'business' | 'platform' | null;

interface SessionState {
  kind: SessionKind;
  employee: SessionEmployee | null;
  signedOutMessage: string | null;
  // False until Boot's /auth/me probe finishes. Shell waits for this before
  // bouncing kind === null to /login; otherwise a deep link to /pos reloaded
  // in a fresh tab would redirect to /login before the probe reports the
  // cookie is still good.
  booted: boolean;
  isSignedIn: () => boolean;
  signedIn: (kind: SessionKind, employee?: SessionEmployee | null) => void;
  signOut: (message?: string) => void;
  markBooted: () => void;
}

export const useSessionStore = create<SessionState>((set, get) => ({
  kind: null,
  employee: null,
  signedOutMessage: null,
  booted: false,
  isSignedIn: () => get().kind !== null,
  signedIn: (kind, employee = null) => set({ kind, employee, signedOutMessage: null, booted: true }),
  signOut: (message) => set({ kind: null, employee: null, signedOutMessage: message || null, booted: true }),
  markBooted: () => set({ booted: true }),
}));
