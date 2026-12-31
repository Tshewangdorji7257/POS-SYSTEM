// Ports js/people.js:SCREENS.customers (6-10) + openCustomerModal (14-19) +
// openReceivePaymentModal (27) + viewCustomerHistory (20-25).

import { FormEvent, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Kpi } from '../../../components/Kpi';
import { Icon } from '../../../components/Icon';
import { SearchBox } from '../../../components/SearchBox';
import { Modal } from '../../../components/Modal';
import { Field } from '../../../components/Field';
import { StatusPill } from '../../../components/StatusPill';
import { Avatar } from '../../../components/Avatar';
import { api, ApiFail } from '../../api';
import { money } from '../../currency';
import { fmtDate } from '../../format';
import { toCsv, downloadBlob } from '../../csv';
import { can } from '../../permissions';
import { Catalog } from '../../shared';
import { useInvalidateTenant } from '../../tenant';
import { StatementModal, type Owing } from './Statement';
import { useUiStore } from '../../../store/ui';
import type { BootstrapPayload } from '../../tenant';
import type { StockProduct } from '../stock/helpers';

interface Customer {
  id: string; name: string; type?: string; phone?: string; email?: string;
  address?: string; gstId?: string; creditLimit?: number | null;
  outstandingBalance: number; totalSpent: number; points: number;
  notes?: string; active: boolean | 0 | 1;
}

interface CustomerHistory {
  sales: Array<{ id: string; invoiceNo: string; date: string; branch: string; status: string; credit?: number; total: number }>;
  payments: Array<{ date: string; kind: string; method: string; journalNo?: string; refNo?: string; amount: number; direction?: 'in' | 'out' }>;
  notes: Array<{ code: string; remaining: number }>;
  top: Array<{ name: string; qty: number }>;
}

const CUSTOMER_TYPES = [
  'Walk-in', 'Regular Customer', 'VIP Customer', 'Corporate Customer',
  'Wholesale Customer', 'Retail Customer', 'Credit Customer',
  'Government/Institutional Customer', 'Online Customer', 'Delivery Customer',
];

const MONEY_IN = ['Cash', 'Card', ...Catalog.PAYMENTS.wallets, 'Bank'];

function customerTypesFor(tenant: BootstrapPayload, customers: Customer[]): string[] {
  const pricing = Object.keys((tenant.business.pricing || {}));
  const extra: string[] = [];
  if (tenant.modules.includes('patients')) extra.push('Patient');
  if (tenant.modules.includes('rooms')) extra.push('Tourist', 'Tour Operator');
  return [...new Set([
    ...CUSTOMER_TYPES, ...extra, ...pricing,
    ...customers.map((c) => c.type || '').filter(Boolean),
  ])];
}

export function Customers() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const customers = (tenant.customers as unknown as Customer[]) || [];
  const loyal = !!(tenant.business.settings.loyalty as { on?: boolean } | undefined)?.on;
  const canExport = can(tenant, 'export');

  const [q, setQ] = useState('');
  const [modal, setModal] = useState<{ kind: 'add' } | { kind: 'edit'; id: string } | null>(null);
  const [payFor, setPayFor] = useState<string | null>(null);
  const [statementFor, setStatementFor] = useState<string | null>(null);
  const [onlyOwing, setOnlyOwing] = useState(false);
  const credit = useQuery({ queryKey: ['credit'], queryFn: () => api<Owing[]>('GET', '/credit') });
  const dues = new Map((credit.data || []).map((o) => [o.id, o]));
  const overdue = (credit.data || []).reduce((s, o) => s + o.overdue, 0);
  const [historyFor, setHistoryFor] = useState<string | null>(null);

  const owing = customers.filter((c) => c.outstandingBalance > 0);
  const rows = customers.filter((c) => {
    if (onlyOwing && !(c.outstandingBalance > 0)) return false;
    if (!q) return true;
    const hay = `${c.name} ${c.type || ''} ${c.phone || ''}`.toLowerCase();
    return hay.includes(q.toLowerCase());
  });

  function exportCsv() {
    const heads = ['Name', 'Type', 'Phone', 'Email', 'Address', 'GST/TPN', 'Total spent', 'Credit limit', 'Owes', 'Points'];
    downloadBlob(toCsv(heads, customers.map((c) => [
      c.name, c.type || '', c.phone || '', c.email || '', c.address || '',
      c.gstId || '', c.totalSpent, c.creditLimit ?? '', c.outstandingBalance, c.points,
    ])), 'customers.csv');
  }

  const toggle = useMutation({
    mutationFn: (id: string) => api('POST', `/customers/${id}/toggle`, {}),
    onSuccess: () => { toast('Customer updated.'); invalidate(); qc.invalidateQueries({ queryKey: ['bootstrap'] }); },
    onError: (e: Error) => toast(e.message),
  });

  return (
    <div className="stack">
      <div className="grid cols-3">
        <Kpi label="Customers" value={customers.filter((c) => c.active).length} icon="customers" />
        <Kpi label="Credit outstanding" value={money(owing.reduce((s, c) => s + c.outstandingBalance, 0))} icon="payments" tone={owing.length ? 'warn' : ''} />
        <Kpi label="Customers with a balance" value={owing.length} icon="clock" tone={overdue ? 'badt' : ''} sub={overdue ? `${money(overdue)} overdue` : 'Nothing overdue'} />
      </div>
      <div>
        <div className="toolbar">
          <SearchBox placeholder="Search name, type or phone" ariaLabel="Search customers" value={q} onChange={setQ} />
          <label className="check"><input type="checkbox" checked={onlyOwing} onChange={(e) => setOnlyOwing(e.target.checked)} /> Unpaid only</label>
          <span className="spacer" />
          {canExport ? <button className="btn outline" onClick={exportCsv}><Icon name="download" />CSV</button> : null}
          <button className="btn primary" onClick={() => setModal({ kind: 'add' })}>
            <Icon name="plus" />Add customer
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Customer</th><th>Type</th><th>Phone</th><th className="num">Total spent</th>
                {loyal ? <th className="num">Points</th> : null}
                <th className="num">Credit limit</th><th className="num">Owes</th><th />
              </tr>
            </thead>
            <tbody>
              {rows.length ? rows.map((c) => (
                <tr key={c.id} className={c.active ? '' : 'off'}>
                  <td>
                    <div className="cell-main">
                      <Avatar name={c.name} />
                      <b>{c.name}</b>
                      {c.active ? null : <span className="pill">Inactive</span>}
                    </div>
                  </td>
                  <td>{c.type || 'Walk-in'}</td>
                  <td className="mono nowrap">{c.phone || ''}</td>
                  <td className="mono num">{money(c.totalSpent)}</td>
                  {loyal ? <td className="mono num">{c.points}</td> : null}
                  <td className="mono num dim">{c.creditLimit ? money(c.creditLimit) : 'No limit'}</td>
                  <td className={`mono num strong ${c.outstandingBalance > 0 ? 'bad' : ''}`}>{money(c.outstandingBalance)}
                    {dues.get(c.id)?.nextDue ? <small className={dues.get(c.id)!.overdue ? 'bad' : 'dim'} style={{ display: 'block' }}>{dues.get(c.id)!.overdue ? `${dues.get(c.id)!.daysLate} days late` : `due ${fmtDate(dues.get(c.id)!.nextDue!)}`}</small> : null}</td>
                  <td>
                    <span className="actions">
                      {c.outstandingBalance > 0 ? (
                        <button className="btn sm primary" onClick={() => setPayFor(c.id)}>Receive payment</button>
                      ) : null}
                      <button className="btn sm outline" onClick={() => setStatementFor(c.id)}>Statement</button>
                      <button className="btn sm outline" onClick={() => setHistoryFor(c.id)}>History</button>
                      <button className="btn sm outline" onClick={() => setModal({ kind: 'edit', id: c.id })}>Edit</button>
                    </span>
                  </td>
                </tr>
              )) : <tr><td colSpan={loyal ? 8 : 7} className="empty-state">No customers yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {modal ? (
        <CustomerModal
          tenant={tenant}
          customer={modal.kind === 'edit' ? customers.find((c) => c.id === modal.id) || null : null}
          onClose={() => setModal(null)}
        />
      ) : null}
      {statementFor ? (() => {
        const c = customers.find((x) => x.id === statementFor);
        return c ? <StatementModal tenant={tenant} customer={c} onClose={() => setStatementFor(null)} /> : null;
      })() : null}
      {payFor ? (() => {
        const c = customers.find((x) => x.id === payFor);
        return c ? <ReceivePaymentModal customer={c} onClose={() => setPayFor(null)} /> : null;
      })() : null}
      {historyFor ? (() => {
        const c = customers.find((x) => x.id === historyFor);
        return c ? <HistoryModal customer={c} onClose={() => setHistoryFor(null)} onToggle={() => { toggle.mutate(c.id); setHistoryFor(null); }} /> : null;
      })() : null}
    </div>
  );
}

export function CustomerModal({ tenant, customer, onClose, onSaved }: {
  tenant: BootstrapPayload; customer: Customer | null; onClose: () => void; onSaved?: (id: string, type: string) => void;
}) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const existing = (tenant.customers as unknown as Customer[]) || [];
  const types = useMemo(() => customerTypesFor(tenant, existing), [tenant, existing]);
  const old = customer;

  const [name, setName] = useState(old?.name || '');
  const [type, setType] = useState(old?.type || 'Walk-in');
  const [phone, setPhone] = useState(old?.phone || '');
  const [email, setEmail] = useState(old?.email || '');
  const [address, setAddress] = useState(old?.address || '');
  const [gstId, setGstId] = useState(old?.gstId || '');
  const [creditLimit, setCreditLimit] = useState<string>(old?.creditLimit ? String(old.creditLimit) : '');
  const [notes, setNotes] = useState(old?.notes || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const saved = await api<{ id?: string } | null>(old ? 'PUT' : 'POST', old ? `/customers/${old.id}` : '/customers', {
        name, type, phone, email, address, gstId,
        creditLimit: creditLimit === '' ? null : Number(creditLimit),
        notes,
      });
      invalidate();
      toast(old ? 'Changes saved.' : `${name} added.`);
      if (saved?.id) onSaved?.(saved.id, type);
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
      <button type="submit" className="btn primary" form="customer-form" disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </>
  );

  return (
    <Modal title={old ? `Edit ${old.name}` : 'Add customer'} wide onClose={onClose} footer={footer} error={error}>
      <form id="customer-form" onSubmit={submit} autoComplete="off">
        <div className="grid cols-2">
          <Field label="Name" htmlFor="c-name">
            <input id="c-name" required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Customer type" htmlFor="c-type">
            <select id="c-type" value={type} onChange={(e) => setType(e.target.value)}>
              {types.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Phone" htmlFor="c-phone" optional>
            <input id="c-phone" type="tel" placeholder="17 12 34 56" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Email" htmlFor="c-email" optional>
            <input id="c-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Address" htmlFor="c-addr" full optional>
            <input id="c-addr" placeholder="Building, street, town, dzongkhag" value={address} onChange={(e) => setAddress(e.target.value)} />
          </Field>
          <Field label="GST / TPN number" htmlFor="c-gst" optional>
            <input id="c-gst" value={gstId} onChange={(e) => setGstId(e.target.value)} />
          </Field>
          <Field label="Credit limit" htmlFor="c-cl" hint="Leave blank for no limit" optional>
            <input id="c-cl" type="number" step="0.01" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} />
          </Field>
          <Field label="Notes" htmlFor="c-notes" full optional>
            <textarea id="c-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

function ReceivePaymentModal({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const [amount, setAmount] = useState<string>(String(customer.outstandingBalance || ''));
  const [method, setMethod] = useState('Cash');
  const [journalNo, setJournalNo] = useState('');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await api<{ balance: number }>('POST', `/customers/${customer.id}/payments`, {
        amount: Number(amount) || 0, method, journalNo, remarks,
      });
      invalidate();
      toast(`${money(Number(amount) || 0)} received. ${customer.name} now owes ${money(r.balance)}.`);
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
      <button type="submit" className="btn primary" form="pay-form" disabled={busy}>
        {busy ? 'Saving…' : 'Record payment'}
      </button>
    </>
  );

  return (
    <Modal title={`Receive payment from ${customer.name}`} wide onClose={onClose} footer={footer} error={error}>
      <form id="pay-form" onSubmit={submit} autoComplete="off">
        <div className="grid cols-2">
          <Field label={`Amount (${money(customer.outstandingBalance)} owed)`} htmlFor="pay-a">
            <input id="pay-a" type="number" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Payment method" htmlFor="pay-m">
            <select id="pay-m" value={method} onChange={(e) => setMethod(e.target.value)}>
              {MONEY_IN.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Journal no. / transaction ID (bank and wallets)" htmlFor="pay-j" optional>
            <input id="pay-j" value={journalNo} onChange={(e) => setJournalNo(e.target.value)} />
          </Field>
          <Field label="Remarks" htmlFor="pay-r" optional>
            <input id="pay-r" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

function HistoryModal({ customer, onClose, onToggle }: {
  customer: Customer; onClose: () => void; onToggle: () => void;
}) {
  const toast = useUiStore((s) => s.showToast);
  const q = useQuery({
    queryKey: ['customer-history', customer.id],
    queryFn: () => api<CustomerHistory>('GET', `/customers/${customer.id}/history`),
  });
  if (q.error) {
    toast(q.error instanceof ApiFail ? q.error.message : 'Could not load history.');
    onClose();
    return null;
  }
  const footer = (
    <>
      <button type="button" className="btn ghost" onClick={onToggle}>
        {customer.active ? 'Make inactive' : 'Make active'}
      </button>
      <button type="button" className="btn outline" onClick={onClose}>Close</button>
    </>
  );
  return (
    <Modal title={customer.name} wide onClose={onClose} footer={footer}>
      {!q.data ? <div className="loading-state" role="status"><span className="spin" />Loading…</div> : (
        <>
          <div className="grid cols-3">
            <Kpi label="Total spent" value={money(customer.totalSpent)} small />
            <Kpi label="Owes" value={money(customer.outstandingBalance)} small tone={customer.outstandingBalance > 0 ? 'warn' : ''} />
            <Kpi label="Loyalty points" value={customer.points || 0} small />
          </div>
          {q.data.notes.length ? (
            <p>Open credit notes: {q.data.notes.map((n, i) => (
              <span key={n.code}>{i ? ', ' : ''}<b className="mono">{n.code}</b> {money(n.remaining)}</span>
            ))}</p>
          ) : null}
          {q.data.top.length ? (
            <p className="hint">Buys most: {q.data.top.slice(0, 5).map((t) => `${t.name} (${t.qty})`).join(', ')}</p>
          ) : null}
          <h3 className="sub-h">Purchases</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Invoice</th><th>Date</th><th>Branch</th><th>Status</th><th className="num">On credit</th><th className="num">Total</th></tr>
              </thead>
              <tbody>
                {q.data.sales.length ? q.data.sales.map((s) => (
                  <tr key={s.id}>
                    <td className="mono strong">{s.invoiceNo}</td>
                    <td>{fmtDate(s.date)}</td>
                    <td>{s.branch}</td>
                    <td><StatusPill status={s.status} /></td>
                    <td className="num mono">{s.credit ? money(s.credit) : ''}</td>
                    <td className="num mono strong">{money(s.total)}</td>
                  </tr>
                )) : <tr><td colSpan={6} className="empty-state">No purchases yet.</td></tr>}
              </tbody>
            </table>
          </div>
          <h3 className="sub-h">Other payments</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Date</th><th>What</th><th>Method</th><th>Reference</th><th className="num">Amount</th></tr>
              </thead>
              <tbody>
                {q.data.payments.length ? q.data.payments.map((p, i) => (
                  <tr key={i}>
                    <td>{fmtDate(p.date)}</td>
                    <td>{p.kind}</td>
                    <td>{p.method}</td>
                    <td className="mono">{p.journalNo || p.refNo || ''}</td>
                    <td className="num mono">{p.direction === 'out' ? '− ' : ''}{money(p.amount)}</td>
                  </tr>
                )) : <tr><td colSpan={5} className="empty-state">None.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}

// Needed because customerTypesFor references tenant.products indirectly through pricing.
// Keep the type alias to document intent.
export type { StockProduct };
