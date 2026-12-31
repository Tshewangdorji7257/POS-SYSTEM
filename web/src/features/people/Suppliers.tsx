// Ports js/people.js:SCREENS.suppliers (30-34) + openSupplierModal (35) +
// openPaySupplier (36) + viewSupplier (37).

import { FormEvent, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Kpi } from '../../components/Kpi';
import { Icon } from '../../components/Icon';
import { SearchBox } from '../../components/SearchBox';
import { Modal } from '../../components/Modal';
import { Field } from '../../components/Field';
import { Avatar } from '../../components/Avatar';
import { api, ApiFail } from '../../lib/api';
import { money } from '../../lib/currency';
import { fmtDate } from '../../lib/format';
import { Catalog } from '../../lib/shared';
import { useInvalidateTenant } from '../../lib/tenant';
import { useUiStore } from '../../store/ui';
import type { BootstrapPayload } from '../../lib/tenant';
import type { StockProduct } from '../stock/helpers';

interface Supplier {
  id: string; name: string; contact?: string; email?: string;
  address?: string; gstNo?: string;
  amountPaid: number; amountOutstanding: number;
  active?: boolean | 0 | 1;
}
interface SupplierHistory {
  supplier: { name: string };
  receipts: Array<{ no: string; date: string; invoiceNo: string; total: number; paid: number }>;
  payments: Array<{ date: string; refNo?: string; method: string; journalNo?: string; amount: number }>;
  returns: Array<{ no: string; date: string; reason: string; amount: number }>;
}

const PAY_METHODS = ['Cash', 'Bank', ...Catalog.PAYMENTS.wallets];

export function Suppliers() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const suppliers = (tenant.suppliers as unknown as Supplier[]) || [];
  const products = (tenant.products as unknown as StockProduct[]) || [];

  const [q, setQ] = useState('');
  const [modal, setModal] = useState<{ kind: 'add' } | { kind: 'edit'; id: string } | null>(null);
  const [payFor, setPayFor] = useState<string | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);

  const owe = suppliers.reduce((s, x) => s + x.amountOutstanding, 0);
  const rows = suppliers.filter((s) => !q || s.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="stack">
      <div className="grid cols-3">
        <Kpi label="Suppliers" value={suppliers.length} icon="suppliers" />
        <Kpi label="Paid to date" value={money(suppliers.reduce((s, x) => s + x.amountPaid, 0))} icon="cash" />
        <Kpi label="You owe" value={money(owe)} icon="clock" tone={owe > 0 ? 'warn' : ''} />
      </div>
      <div>
        <div className="toolbar">
          <SearchBox placeholder="Search suppliers" ariaLabel="Search suppliers" value={q} onChange={setQ} />
          <span className="spacer" />
          <button className="btn primary" onClick={() => setModal({ kind: 'add' })}>
            <Icon name="plus" />Add supplier
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Supplier</th><th>Contact</th><th>GST / TPN</th>
                <th className="num">Products</th><th className="num">Paid</th><th className="num">You owe</th><th />
              </tr>
            </thead>
            <tbody>
              {rows.length ? rows.map((s) => {
                const productCount = products.filter((p) => p.supplierId === s.id && p.active && !p.parentId).length;
                return (
                  <tr key={s.id}>
                    <td>
                      <div className="cell-main"><Avatar name={s.name} /><b>{s.name}</b></div>
                    </td>
                    <td>{s.contact || ''}</td>
                    <td className="mono">{s.gstNo || ''}</td>
                    <td className="mono num">{productCount}</td>
                    <td className="mono num">{money(s.amountPaid)}</td>
                    <td className={`mono num strong ${s.amountOutstanding > 0 ? 'bad' : ''}`}>
                      {s.amountOutstanding < 0 ? 'In credit ' : ''}{money(Math.abs(s.amountOutstanding))}
                    </td>
                    <td>
                      <span className="actions">
                        {s.amountOutstanding > 0 ? (
                          <button className="btn sm primary" onClick={() => setPayFor(s.id)}>Pay</button>
                        ) : null}
                        <button className="btn sm outline" onClick={() => setHistoryFor(s.id)}>History</button>
                        <button className="btn sm outline" onClick={() => setModal({ kind: 'edit', id: s.id })}>Edit</button>
                      </span>
                    </td>
                  </tr>
                );
              }) : <tr><td colSpan={7} className="empty-state">No suppliers yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {modal ? (
        <SupplierModal
          supplier={modal.kind === 'edit' ? suppliers.find((s) => s.id === modal.id) || null : null}
          onClose={() => setModal(null)}
        />
      ) : null}
      {payFor ? (() => {
        const s = suppliers.find((x) => x.id === payFor);
        return s ? <PayModal supplier={s} onClose={() => setPayFor(null)} /> : null;
      })() : null}
      {historyFor ? (() => {
        const s = suppliers.find((x) => x.id === historyFor);
        return s ? <SupplierHistoryModal supplier={s} onClose={() => setHistoryFor(null)} /> : null;
      })() : null}
    </div>
  );
}

function SupplierModal({ supplier, onClose }: { supplier: Supplier | null; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const old = supplier;

  const [name, setName] = useState(old?.name || '');
  const [contact, setContact] = useState(old?.contact || '');
  const [email, setEmail] = useState(old?.email || '');
  const [address, setAddress] = useState(old?.address || '');
  const [gstNo, setGstNo] = useState(old?.gstNo || '');
  const [amountOutstanding, setAmountOutstanding] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const body: Record<string, unknown> = { name, contact, email, address, gstNo };
    if (!old && amountOutstanding !== '') body.amountOutstanding = Number(amountOutstanding);
    try {
      await api(old ? 'PUT' : 'POST', old ? `/suppliers/${old.id}` : '/suppliers', body);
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
      <button type="submit" className="btn primary" form="sup-form" disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </>
  );

  return (
    <Modal title={old ? `Edit ${old.name}` : 'Add supplier'} wide onClose={onClose} footer={footer} error={error}>
      <form id="sup-form" onSubmit={submit} autoComplete="off">
        <div className="grid cols-2">
          <Field label="Name" htmlFor="s-name">
            <input id="s-name" required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Phone or contact person" htmlFor="s-contact" optional>
            <input id="s-contact" value={contact} onChange={(e) => setContact(e.target.value)} />
          </Field>
          <Field label="Email" htmlFor="s-email" optional>
            <input id="s-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Address" htmlFor="s-addr" optional>
            <input id="s-addr" value={address} onChange={(e) => setAddress(e.target.value)} />
          </Field>
          <Field label="GST / TPN number" htmlFor="s-gst" optional>
            <input id="s-gst" value={gstNo} onChange={(e) => setGstNo(e.target.value)} />
          </Field>
          {!old ? (
            <Field label="You already owe them" htmlFor="s-owe" optional>
              <input id="s-owe" type="number" step="0.01" value={amountOutstanding} onChange={(e) => setAmountOutstanding(e.target.value)} />
            </Field>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}

function PayModal({ supplier, onClose }: { supplier: Supplier; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const [amount, setAmount] = useState<string>(String(supplier.amountOutstanding || ''));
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
      await api('POST', `/suppliers/${supplier.id}/payments`, {
        amount: Number(amount) || 0, method, journalNo, remarks,
      });
      invalidate();
      toast(`Payment to ${supplier.name} recorded.`);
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
      <button type="submit" className="btn primary" form="sup-pay-form" disabled={busy}>
        {busy ? 'Saving…' : 'Record payment'}
      </button>
    </>
  );

  return (
    <Modal title={`Pay ${supplier.name}`} wide onClose={onClose} footer={footer} error={error}>
      <form id="sup-pay-form" onSubmit={submit} autoComplete="off">
        <div className="grid cols-2">
          <Field label={`Amount (${money(supplier.amountOutstanding)} owed)`} htmlFor="sp-a">
            <input id="sp-a" type="number" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Payment method" htmlFor="sp-m">
            <select id="sp-m" value={method} onChange={(e) => setMethod(e.target.value)}>
              {PAY_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Journal no. / transaction ID (bank and wallets)" htmlFor="sp-j" optional>
            <input id="sp-j" value={journalNo} onChange={(e) => setJournalNo(e.target.value)} />
          </Field>
          <Field label="Remarks" htmlFor="sp-r" optional>
            <input id="sp-r" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

function SupplierHistoryModal({ supplier, onClose }: { supplier: Supplier; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const q = useQuery({
    queryKey: ['supplier-history', supplier.id],
    queryFn: () => api<SupplierHistory>('GET', `/suppliers/${supplier.id}/history`),
  });
  if (q.error) {
    toast(q.error instanceof ApiFail ? q.error.message : 'Could not load history.');
    onClose();
    return null;
  }
  const footer = <button type="button" className="btn outline" onClick={onClose}>Close</button>;
  return (
    <Modal title={supplier.name} wide onClose={onClose} footer={footer}>
      {!q.data ? <div className="loading-state" role="status"><span className="spin" />Loading…</div> : (
        <>
          <h3 className="sub-h">Goods received</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Number</th><th>Date</th><th>Their invoice</th><th className="num">Total</th><th className="num">Paid then</th></tr></thead>
              <tbody>
                {q.data.receipts.length ? q.data.receipts.map((r) => (
                  <tr key={r.no}><td className="mono strong">{r.no}</td><td>{fmtDate(r.date)}</td>
                    <td className="mono">{r.invoiceNo}</td><td className="num mono">{money(r.total)}</td>
                    <td className="num mono">{money(r.paid)}</td></tr>
                )) : <tr><td colSpan={5} className="empty-state">None yet.</td></tr>}
              </tbody>
            </table>
          </div>
          <h3 className="sub-h">Payments</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>For</th><th>Method</th><th>Reference</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {q.data.payments.length ? q.data.payments.map((p, i) => (
                  <tr key={i}><td>{fmtDate(p.date)}</td><td className="mono">{p.refNo || ''}</td>
                    <td>{p.method}</td><td className="mono">{p.journalNo || ''}</td>
                    <td className="num mono">{money(p.amount)}</td></tr>
                )) : <tr><td colSpan={5} className="empty-state">None yet.</td></tr>}
              </tbody>
            </table>
          </div>
          <h3 className="sub-h">Returns</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Number</th><th>Date</th><th>Reason</th><th className="num">Value</th></tr></thead>
              <tbody>
                {q.data.returns.length ? q.data.returns.map((r) => (
                  <tr key={r.no}><td className="mono">{r.no}</td><td>{fmtDate(r.date)}</td>
                    <td>{r.reason}</td><td className="num mono">{money(r.amount)}</td></tr>
                )) : <tr><td colSpan={4} className="empty-state">None yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}
