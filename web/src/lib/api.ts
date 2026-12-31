// Fetch wrapper. Same cookie session (pos_session, HttpOnly, SameSite=Strict,
// credentials: 'same-origin') as the vanilla app. 401 fires the signed-out
// path via the session store; everything else throws ApiFail.
import { useSessionStore } from '../store/session';

export class ApiFail extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiFail';
    this.status = status;
    this.data = data || {};
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

export async function api<T = unknown>(method: Method, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api/v1' + url, {
      method,
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body || {}),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiFail("Can't reach the server. Check the connection, then try again.", 0);
  }

  let data: Record<string, unknown> | null = null;
  try { data = await res.json(); } catch { /* no body */ }

  if (res.ok) return (data as T);

  if (res.status === 401 && useSessionStore.getState().isSignedIn()) {
    useSessionStore.getState().signOut('You have been signed out. Please sign in again.');
  }
  const message = (data && (data.error as string)) || `The server gave an error (${res.status}).`;
  throw new ApiFail(message, res.status, data || undefined);
}

export const newKey = (): string =>
  crypto.randomUUID
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
