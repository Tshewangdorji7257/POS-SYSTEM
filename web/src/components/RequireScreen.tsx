import { useEffect } from 'react';
import { Outlet, useNavigate, useOutletContext } from 'react-router-dom';
import type { BootstrapPayload } from '../lib/tenant';
import { useSessionStore } from '../store/session';
import { useUiStore } from '../store/ui';
import { sees } from '../lib/permissions';

export interface RequireScreenProps {
  name: string;
}

// The one place permission is checked on the client. Sidebar visibility and
// URL access can never disagree because both read sees() with the same inputs.
export function RequireScreen({ name }: RequireScreenProps) {
  const ctx = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const toast = useUiStore((s) => s.showToast);
  const nav = useNavigate();
  const ready = !!employee;
  const allowed = ready && sees(ctx.tenant, employee, name);

  useEffect(() => {
    if (!ready || allowed) return;
    toast('You do not have access to that screen. Ask your administrator.');
    nav('/dashboard', { replace: true });
  }, [ready, allowed, nav, toast]);

  if (!ready || !allowed) return null;
  return <Outlet context={ctx} />;
}
