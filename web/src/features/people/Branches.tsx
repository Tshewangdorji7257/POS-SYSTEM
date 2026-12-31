// Ports js/people.js:SCREENS.branches (57-61) + openBranchModal (61).

import { FormEvent, useState } from 'react';
import { useOutletContext, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Kpi } from '../../components/Kpi';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { Field } from '../../components/Field';
import { api, ApiFail } from '../../lib/api';
import { money } from '../../lib/currency';
import { Catalog } from '../../lib/shared';
import { useInvalidateTenant } from '../../lib/tenant';
import { useUiStore } from '../../store/ui';
import { useSessionStore } from '../../store/session';
import type { BootstrapPayload } from '../../lib/tenant';

interface BranchSummary {
  id: string; code: string; name: string; isHead: boolean; active: boolean;
  address?: string; phone?: string; manager?: string;
  today: number; month: number; invoices: number; expenses: number;
  value: number; low: number;
}

export function Branches() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const qc = useQueryClient();
  const nav = useNavigate();

  const isAdmin = !!employee && Catalog.full(employee.role);
  const cur = tenant.branch.id;
  const [modal, setModal] = useState<{ kind: 'add' } | { kind: 'edit'; id: string } | null>(null);

  const q = useQuery({
    queryKey: ['branches-summary'],
    queryFn: () => api<BranchSummary[]>('GET', '/branches/summary'),
    staleTime: 30_000,
    enabled: isAdmin,
  });

  const toggle = useMutation({
    mutationFn: (id: string) => api('POST', `/branches/${id}/toggle`, {}),
    onSuccess: () => { toast('Branch updated.'); qc.invalidateQueries({ queryKey: ['branches-summary'] }); },
    onError: (e: Error) => toast(e.message),
  });

  const switchTo = useMutation({
    mutationFn: (id: string) => api('POST', '/auth/branch', { branchId: id }),
    onSuccess: () => {
      invalidate();
      qc.invalidateQueries({ queryKey: ['bootstrap'] });
      nav('/dashboard');
    },
    onError: (e: Error) => toast(e.message),
  });

  if (!isAdmin) {
    return (
      <>
        <h2 className="section-title">Stock transfers</h2>
        <p className="hint">Only owners and admins see per-branch sales. Open Inventory → Branch transfers for the transfer log.</p>
      </>
    );
  }

  const list = q.data || [];
  const on = list.filter((b) => b.active);
  const sum = (key: keyof Pick<BranchSummary, 'today' | 'month' | 'value' | 'low'>) =>
    on.reduce((s, b) => s + (Number(b[key]) || 0), 0);

  return (
    <>
      <div className="toolbar">
        <span className="hint">Products, customers, suppliers and prices are shared by every branch. Stock, sales, tills, expenses and tables are kept separately.</span>
        <span className="spacer" />
        <button className="btn outline" onClick={() => toast('Open Inventory → Transfer to move stock between branches.')}>
          <Icon name="transfer" />Transfer stock
        </button>
        <button className="btn primary" onClick={() => setModal({ kind: 'add' })}>
          <Icon name="plus" />Add branch
        </button>
      </div>
      {!q.data ? <div className="loading-state" role="status"><span className="spin" />Loading…</div> : (
        <div className="stack">
          <div className="grid cols-4">
            <Kpi label="All branches today" value={money(sum('today'))} icon="cash" />
            <Kpi label="All branches this month" value={money(sum('month'))} icon="reports" />
            <Kpi label="Stock value (at cost)" value={money(sum('value'))} icon="inventory" />
            <Kpi label="Low-stock items" value={sum('low')} icon="alert" tone={sum('low') ? 'warn' : 'good'} />
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Branch</th><th>Code</th>
                  <th className="num">Today</th><th className="num">This month</th>
                  <th className="num">Invoices</th><th className="num">Expenses</th>
                  <th className="num">Stock value</th><th className="num">Low stock</th><th />
                </tr>
              </thead>
              <tbody>
                {list.map((b) => (
                  <tr key={b.id} className={b.active ? '' : 'off'}>
                    <td>
                      <b>{b.isHead ? 'Head Office' : b.name}</b>
                      {b.id === cur ? ' ' : null}{b.id === cur ? <span className="pill">Open now</span> : null}
                      {b.active ? null : <> <span className="pill">Inactive</span></>}
                      <small style={{ display: 'block' }} className="dim">
                        {[b.address, b.phone, b.manager].filter(Boolean).join(' · ')}
                      </small>
                    </td>
                    <td className="mono">{b.code}</td>
                    <td className="num mono">{money(b.today)}</td>
                    <td className="num mono strong">{money(b.month)}</td>
                    <td className="num mono">{b.invoices}</td>
                    <td className="num mono">{money(b.expenses)}</td>
                    <td className="num mono">{money(b.value)}</td>
                    <td className={`num mono ${b.low ? 'bad' : ''}`}>{b.low}</td>
                    <td>
                      <span className="actions">
                        {b.active && b.id !== cur ? (
                          <button className="btn sm primary" onClick={() => switchTo.mutate(b.id)}>Open</button>
                        ) : null}
                        <button className="btn sm outline" onClick={() => setModal({ kind: 'edit', id: b.id })}>Edit</button>
                        {b.isHead ? null : (
                          <button className="btn sm ghost" onClick={() => toggle.mutate(b.id)}>
                            {b.active ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {modal ? (
        <BranchModal
          branch={modal.kind === 'edit' ? list.find((b) => b.id === modal.id) || null : null}
          onClose={() => { setModal(null); qc.invalidateQueries({ queryKey: ['branches-summary'] }); }}
        />
      ) : null}
    </>
  );
}

function BranchModal({ branch, onClose }: { branch: BranchSummary | null; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const old = branch;

  const [name, setName] = useState(old?.name || '');
  const [manager, setManager] = useState(old?.manager || '');
  const [phone, setPhone] = useState(old?.phone || '');
  const [address, setAddress] = useState(old?.address || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api(old ? 'PUT' : 'POST', old ? `/branches/${old.id}` : '/branches', { name, manager, phone, address });
      invalidate();
      toast(old ? 'Changes saved.' : `${name} added.`);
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
      <button type="submit" className="btn primary" form="branch-form" disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </>
  );

  return (
    <Modal title={old ? `Edit ${old.name}` : 'Add branch'} onClose={onClose} footer={footer} error={error}>
      <form id="branch-form" onSubmit={submit} autoComplete="off">
        <Field label="Branch name" htmlFor="b-name">
          <input id="b-name" required placeholder="e.g. Paro" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Manager" htmlFor="b-manager" optional>
          <input id="b-manager" value={manager} onChange={(e) => setManager(e.target.value)} />
        </Field>
        <Field label="Phone" htmlFor="b-phone" optional>
          <input id="b-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="Address" htmlFor="b-addr" optional>
          <input id="b-addr" value={address} onChange={(e) => setAddress(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}
