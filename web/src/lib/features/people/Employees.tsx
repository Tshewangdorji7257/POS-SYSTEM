// Ports js/people.js:SCREENS.users (43-45) + openUserModal (48-53) +
// toggleUser (47). Permission matrix: one checkbox per grantable module and
// per action, saved into perms.{screens,actions} on the user.

import { FormEvent, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Icon } from '../../../components/Icon';
import { SearchBox } from '../../../components/SearchBox';
import { Modal } from '../../../components/Modal';
import { Field } from '../../../components/Field';
import { Avatar } from '../../../components/Avatar';
import { api, ApiFail } from '../../api';
import { Catalog } from '../../shared';
import { useInvalidateTenant } from '../../tenant';
import { useUiStore } from '../../../store/ui';
import { useSessionStore } from '../../../store/session';
import type { BootstrapPayload, BootstrapBranch } from '../../tenant';
import type { CatalogRole } from '../../shared';

interface Employee {
  id: string; name: string; username: string; role: string;
  branchId?: string | null; active: boolean | 0 | 1;
  perms?: CatalogRole | null; commissionPct?: number | null;
}

function grantableFor(tenant: BootstrapPayload): Array<[string, string]> {
  return Object.entries(Catalog.MODULES)
    .filter(([k]) => tenant.modules.includes(k))
    .map(([k, m]) => [k, m[0]]);
}

function roleNamesFor(tenant: BootstrapPayload, meRole: string): string[] {
  const type = tenant.business.type;
  const only: Record<string, string[]> = {
    Pharmacist: ['prescriptions'], Doctor: ['patients'],
    Stylist: ['appointments'], Technician: ['jobs'],
    Waiter: ['orders'], 'Kitchen Staff': ['orders'],
  };
  return Object.keys(Catalog.ROLES).filter((r) => (
    (r !== 'Owner' || meRole === 'Owner')
    && (!only[r] || only[r].some((m) => tenant.modules.includes(m)))
    && !(r === 'Doctor' && type === 'Salon')
  ));
}

export function Employees() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const me = useSessionStore((s) => s.employee);
  const toast = useUiStore((s) => s.showToast);
  const qc = useQueryClient();
  const invalidate = useInvalidateTenant();
  const users = (tenant.users as unknown as Employee[]) || [];
  const branches = (tenant.branches || []) as BootstrapBranch[];
  const grantable = grantableFor(tenant);

  const [q, setQ] = useState('');
  const [modal, setModal] = useState<{ kind: 'add' } | { kind: 'edit'; id: string } | null>(null);
  const rows = users.filter((u) => !q || `${u.name} ${u.username} ${u.role}`.toLowerCase().includes(q.toLowerCase()));

  const toggle = useMutation({
    mutationFn: (id: string) => api('POST', `/users/${id}/toggle`, {}),
    onSuccess: (_d, id) => {
      const u = users.find((x) => x.id === id);
      toast(`${u?.name} ${u?.active ? 'disabled' : 'enabled'}.`);
      invalidate();
      qc.invalidateQueries({ queryKey: ['bootstrap'] });
    },
    onError: (e: Error) => toast(e.message),
  });

  const branchName = (id: string | null | undefined) => branches.find((b) => b.id === id)?.name || '';

  function accessLabel(u: Employee) {
    if (Catalog.full(u.role)) return <span className="pill status-Completed">Full access</span>;
    const p = u.perms || Catalog.ROLES[u.role] || { screens: [], actions: [] };
    const names = grantable.filter(([k]) => p.screens.includes(k)).map(([, label]) => label);
    const head = names.length
      ? `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3} more` : ''}`
      : 'Dashboard only';
    return (
      <>
        {head}
        <small className="dim" style={{ display: 'block' }}>
          {p.actions.length} of {Object.keys(Catalog.ACTIONS).length} actions allowed
        </small>
      </>
    );
  }

  return (
    <>
      <p className="lead">Choose what each employee can open and do. The server checks this on every request.</p>
      <div className="toolbar">
        <SearchBox placeholder="Search employees" ariaLabel="Search employees" value={q} onChange={setQ} />
        <span className="spacer" />
        <button className="btn primary" onClick={() => setModal({ kind: 'add' })}>
          <Icon name="plus" />Add employee
        </button>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Employee</th><th>Role</th><th>Branch</th><th>Access</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {rows.length ? rows.map((u) => (
              <tr key={u.id}>
                <td>
                  <div className="cell-main">
                    <Avatar name={u.name} />
                    <span>
                      <b>{u.name}</b>
                      <small className="mono">{u.username}{u.id === me?.id ? ' · you' : ''}</small>
                    </span>
                  </div>
                </td>
                <td>{u.role}</td>
                <td>{u.branchId ? branchName(u.branchId) : 'All branches'}</td>
                <td>{accessLabel(u)}</td>
                <td>{u.active
                  ? <span className="pill status-Completed">Active</span>
                  : <span className="pill status-Refunded">Disabled</span>}
                </td>
                <td>
                  <span className="actions">
                    <button className="btn sm outline" onClick={() => setModal({ kind: 'edit', id: u.id })}>Edit</button>
                    {u.id === me?.id ? null : (
                      <button className={`btn sm ghost ${u.active ? 'danger' : ''}`} onClick={() => {
                        if (u.active && !window.confirm(`Disable ${u.name}? They are signed out straight away and can’t sign in again.`)) return;
                        toggle.mutate(u.id);
                      }}>{u.active ? 'Disable' : 'Enable'}</button>
                    )}
                  </span>
                </td>
              </tr>
            )) : <tr><td colSpan={6} className="empty-state">No employees.</td></tr>}
          </tbody>
        </table>
      </div>

      {modal ? (
        <EmployeeModal
          tenant={tenant}
          meId={me?.id || ''}
          meRole={me?.role || 'Cashier'}
          user={modal.kind === 'edit' ? users.find((u) => u.id === modal.id) || null : null}
          onClose={() => setModal(null)}
        />
      ) : null}
    </>
  );
}

function EmployeeModal({ tenant, meId, meRole, user, onClose }: {
  tenant: BootstrapPayload; meId: string; meRole: string;
  user: Employee | null; onClose: () => void;
}) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const branches = tenant.branches || [];
  const old = user;
  const self = !!(old && old.id === meId);
  const roles = useMemo(() => roleNamesFor(tenant, meRole), [tenant, meRole]);
  const grantable = useMemo(() => grantableFor(tenant), [tenant]);
  const hasCommissions = tenant.modules.includes('commissions');

  const [name, setName] = useState(old?.name || '');
  const [username, setUsername] = useState(old?.username || '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<string>(old?.role || 'Cashier');
  const [branchId, setBranchId] = useState<string>(old?.branchId || '');
  const [commissionPct, setCommissionPct] = useState<string>(old?.commissionPct != null ? String(old.commissionPct) : '');

  const tpl = (r: string, perms?: CatalogRole | null): { screens: Set<string>; actions: Set<string> } => {
    const p = perms || Catalog.ROLES[r] || { screens: [], actions: [] };
    return { screens: new Set(p.screens), actions: new Set(p.actions) };
  };
  const [grid, setGrid] = useState(() => tpl(role, old?.perms));
  // When the role flips and the admin hasn't hand-edited, reset to that role's template.
  function flipRole(r: string) {
    setRole(r);
    setGrid(tpl(r));
  }
  function toggleScreen(k: string, on: boolean) {
    setGrid((g) => {
      const s = new Set(g.screens); on ? s.add(k) : s.delete(k);
      return { ...g, screens: s };
    });
  }
  function toggleAction(k: string, on: boolean) {
    setGrid((g) => {
      const a = new Set(g.actions); on ? a.add(k) : a.delete(k);
      return { ...g, actions: a };
    });
  }

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isFull = Catalog.full(role);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const body: Record<string, unknown> = {
      name, role,
      branchId: branchId || '',
      perms: { screens: [...grid.screens], actions: [...grid.actions] },
    };
    if (!old) body.username = username;
    if (!self) body.password = password;
    if (hasCommissions || commissionPct) body.commissionPct = commissionPct === '' ? null : Number(commissionPct);
    try {
      await api(old ? 'PUT' : 'POST', old ? `/users/${old.id}` : '/users', body);
      invalidate();
      toast(old ? 'Changes saved.'
        : `${name} can now sign in with your business email, the username ${username} and that password.`);
      onClose();
    } catch (x) {
      setError(x instanceof ApiFail ? x.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  const footer = (
    <>
      <button type="button" className="btn outline" onClick={onClose}>Cancel</button>
      <button type="submit" className="btn primary" form="user-form" disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </>
  );

  return (
    <Modal title={old ? `Edit ${old.name}` : 'Add employee'} wide onClose={onClose} footer={footer} error={error}>
      <form id="user-form" onSubmit={submit} autoComplete="off">
        <div className="grid cols-2">
          <Field label="Full name" htmlFor="u-name">
            <input id="u-name" required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          {!old ? (
            <Field label="Username" htmlFor="u-user" hint="Letters, numbers, dots and dashes">
              <input id="u-user" required value={username} onChange={(e) => setUsername(e.target.value)} />
            </Field>
          ) : null}
          {!self ? (
            <>
              <Field label={old ? 'New password (blank keeps the current one)' : 'Starting password (at least 8 characters)'} htmlFor="u-pw" optional={!!old}>
                <input id="u-pw" type="password" required={!old} value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
              <Field label="Role" htmlFor="u-role">
                <select id="u-role" value={role} onChange={(e) => flipRole(e.target.value)}>
                  {roles.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </Field>
            </>
          ) : null}
          {!isFull && branches.length > 1 ? (
            <Field label="Works in" htmlFor="u-br">
              <select id="u-br" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
          ) : null}
          {hasCommissions || old?.commissionPct ? (
            <Field label="Commission %" htmlFor="u-com" optional>
              <input id="u-com" type="number" step="0.5" value={commissionPct} onChange={(e) => setCommissionPct(e.target.value)} />
            </Field>
          ) : null}
        </div>

        {isFull ? (
          <>
            <div className="section-title">Full access</div>
            <p className="hint">This role can open and do everything.</p>
          </>
        ) : (
          <>
            <div className="section-title">Screens they can open</div>
            {grantable.map(([k, label]) => (
              <label key={k} className="check" style={{ display: 'block', marginBottom: 4 }}>
                <input type="checkbox" checked={grid.screens.has(k)} onChange={(e) => toggleScreen(k, e.target.checked)} />{' '}
                {label}
              </label>
            ))}
            <div className="section-title">Things they can do</div>
            {Object.entries(Catalog.ACTIONS).map(([k, label]) => (
              <label key={k} className="check" style={{ display: 'block', marginBottom: 4 }}>
                <input type="checkbox" checked={grid.actions.has(k)} onChange={(e) => toggleAction(k, e.target.checked)} />{' '}
                {label}
              </label>
            ))}
          </>
        )}
      </form>
    </Modal>
  );
}
