// Dialogs around one sale: split payment, refund and void.
import { FormEvent, useRef, useState } from 'react';
import { Modal } from '../../../components/Modal';
import { Field } from '../../../components/Field';
import { Icon } from '../../../components/Icon';
import { api, ApiFail, newKey } from '../../api';
import { money } from '../../currency';
import { Catalog } from '../../shared';
import { useInvalidateTenant } from '../../tenant';
import { useUiStore } from '../../../store/ui';
import type { PaymentLine } from './pricing';
import type { Sale } from './Receipt';

const r2 = (n: number) => Math.round(Number((Number(n) * 100).toPrecision(12))) / 100;
export const PAY_METHODS = ['Cash', 'Card', ...Catalog.PAYMENTS.wallets, 'Bank', 'Credit'];
const failText = (x: unknown) => (x instanceof ApiFail ? x.message : 'Could not save.');

export const emptyPay = (method: string, amount: number): PaymentLine =>
  ({ method, amount, cashReceived: '', bankName: '', journalNo: '', remarks: '' });

// The rows of a payment made in several parts. Used by the split dialog and when a quotation is sold.
export function PaymentRows({ rows, total, hasCustomer, onChange, methods = PAY_METHODS }: {
  rows: PaymentLine[]; total: number; hasCustomer: boolean; onChange: (rows: PaymentLine[]) => void; methods?: string[];
}) {
  const left = r2(total - rows.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const set = (i: number, more: Partial<PaymentLine>) => onChange(rows.map((p, j) => (j === i ? { ...p, ...more, auto: false } : p)));
  return (
    <>
      {rows.map((p, i) => (
        <div className="goods-row" key={i}>
          <div className="line-row">
            <select aria-label="Payment method" value={p.method} onChange={(e) => set(i, { method: e.target.value, cashReceived: '' })}>
              {methods.map((m) => <option key={m} value={m} disabled={m === 'Credit' && !hasCustomer}>{m}</option>)}
            </select>
            <label>Amount <input className="num-in" type="number" min={0} step="0.01" aria-label="Amount" value={p.amount || ''}
              onChange={(e) => set(i, { amount: r2(Math.max(0, Number(e.target.value) || 0)) })} /></label>
            <button type="button" className="icon-btn sm" aria-label="Remove payment" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Icon name="x" size={16} /></button>
          </div>
          {p.method === 'Credit' ? null : p.method === 'Cash' ? (
            <div className="line-row"><label>Cash received <input className="num-in" type="number" min={0} step="0.01" value={p.cashReceived ?? ''}
              onChange={(e) => set(i, { cashReceived: e.target.value })} /></label>
              {Number(p.cashReceived) > p.amount ? <span>Change <b className="mono">{money(r2(Number(p.cashReceived) - p.amount))}</b></span> : null}</div>
          ) : (
            <div className="line-row">
              {p.method === 'Bank' ? (
                <select aria-label="Bank" value={p.bankName || ''} onChange={(e) => set(i, { bankName: e.target.value })}>
                  <option value="">Which bank?</option>{Catalog.PAYMENTS.banks.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              ) : null}
              <input aria-label="Reference" maxLength={80} placeholder={p.method === 'Credit note' ? 'Credit note number' : p.method === 'Bank' ? 'Journal no.' : 'Transaction ID'}
                value={p.journalNo || ''} onChange={(e) => set(i, { journalNo: e.target.value })} />
              <input aria-label="Remarks" maxLength={200} placeholder="Remarks" value={p.remarks || ''} onChange={(e) => set(i, { remarks: e.target.value })} />
            </div>
          )}
        </div>
      ))}
      <button type="button" className="btn sm outline" disabled={left <= 0} onClick={() => onChange([...rows, emptyPay(rows.length && hasCustomer ? 'Credit' : 'Cash', left)])}>
        <Icon name="plus" size={16} />Add payment
      </button>
      <div className="grand"><span>{left < 0 ? 'Too much by' : 'Still to pay'}</span><span className={`mono ${left ? 'bad' : ''}`}>{money(Math.abs(left))}</span></div>
      {hasCustomer ? null : <p className="hint">Choose a customer to sell on credit.</p>}
    </>
  );
}

export function SplitModal({ lines, total, hasCustomer, onSave, onClose }: {
  lines: PaymentLine[]; total: number; hasCustomer: boolean; onSave: (l: PaymentLine[]) => void; onClose: () => void;
}) {
  const [rows, setRows] = useState<PaymentLine[]>(lines.length ? lines : [emptyPay('Cash', total)]);
  return (
    <Modal title={`Payment of ${money(total)}`} wide onClose={onClose}
      footer={<><button className="btn outline" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={() => {
          onSave(rows.filter((p) => p.amount > 0).map((p) => ({ ...p, changeGiven: p.method === 'Cash' ? r2(Math.max(0, (Number(p.cashReceived) || 0) - p.amount)) : 0 })));
          onClose();
        }}>Use these payments</button></>}>
      <PaymentRows rows={rows} total={total} hasCustomer={hasCustomer} onChange={setRows} methods={[...PAY_METHODS, 'Credit note']} />
    </Modal>
  );
}

export function VoidModal({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault(); if (busy) return; setBusy(true);
    try { await api('POST', `/sales/${sale.id}/void`, { reason }); invalidate(); toast('Sale voided.'); onClose(); }
    catch (x) { setError(failText(x)); setBusy(false); }
  }
  return (
    <Modal title={`Void ${sale.invoiceNo}`} onClose={onClose} error={error}
      footer={<><button className="btn outline" onClick={onClose}>Cancel</button>
        <button type="submit" form="void-form" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Void sale'}</button></>}>
      <form id="void-form" onSubmit={submit}>
        <Field label="Reason" htmlFor="void-r" hint="Stock goes back and the payments are cancelled in the records. Give the money back to the customer yourself.">
          <input id="void-r" required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

export function RefundModal({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const key = useRef(newKey());
  const [rows, setRows] = useState(() => sale.items.map((i) => ({ i, left: Math.round((i.qty - (i.returnedQty || 0)) * 1000) / 1000, qty: '', restock: true, serials: '' })));
  const [method, setMethod] = useState('Cash');
  const [journalNo, setJournalNo] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (n: number, more: Partial<(typeof rows)[number]>) => setRows((l) => l.map((r, j) => (j === n ? { ...r, ...more } : r)));
  const value = r2(rows.reduce((s, r) => {
    const done = r.i.returnedQty || 0, q = Math.min(r.left, Number(r.qty) || 0);
    return s + r2(r.i.total * (done + q) / r.i.qty) - r2(r.i.total * done / r.i.qty);
  }, 0));

  async function submit(e: FormEvent) {
    e.preventDefault(); if (busy) return;
    const items = rows.filter((r) => Number(r.qty) > 0).map((r) => ({ itemId: r.i.id, qty: Number(r.qty), restock: r.restock, serials: r.serials.split(/[\s,]+/).filter(Boolean) }));
    if (!items.length) { setError('Enter how many are coming back.'); return; }
    setBusy(true); setError('');
    try {
      const r = await api<{ ret: { no: string; amount: number; creditReduced: number; creditNote?: string } }>('POST', `/sales/${sale.id}/refund`, { key: key.current, method, reason, journalNo, items });
      invalidate();
      toast(r.ret.creditNote ? `Credit note ${r.ret.creditNote} for ${money(r2(r.ret.amount - r.ret.creditReduced))}.` : `${r.ret.no}: ${money(r.ret.amount)} refunded.`);
      onClose();
    } catch (x) { setError(failText(x)); setBusy(false); }
  }
  return (
    <Modal title={`Refund ${sale.invoiceNo}`} wide onClose={onClose} error={error}
      footer={<><button className="btn outline" onClick={onClose}>Cancel</button>
        <button type="submit" form="refund-form" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Refund'}</button></>}>
      <form id="refund-form" onSubmit={submit} autoComplete="off">
        <div className="table-wrap"><table>
          <thead><tr><th>Item</th><th className="num">Can return</th><th>Return</th><th>Back into stock</th></tr></thead>
          <tbody>{rows.map((r, n) => (
            <tr key={r.i.id}>
              <td>{r.i.name}</td><td className="num nowrap">{r.left} {Catalog.unitName(r.i.unit || '')}</td>
              <td><input className="num-in" type="number" min={0} max={r.left} step="any" placeholder="0" aria-label={`Return ${r.i.name}`} disabled={!r.left} value={r.qty} onChange={(e) => set(n, { qty: e.target.value })} />
                {(r.i.serials || []).length && Number(r.qty) ? <input aria-label="Serial numbers returned" placeholder="Serial numbers returned" value={r.serials} onChange={(e) => set(n, { serials: e.target.value })} /> : null}</td>
              <td><input type="checkbox" aria-label={`${r.i.name} back into stock`} checked={r.restock} onChange={(e) => set(n, { restock: e.target.checked })} /></td>
            </tr>
          ))}</tbody>
        </table></div>
        <button type="button" className="link-btn" onClick={() => setRows((l) => l.map((r) => ({ ...r, qty: r.left ? String(r.left) : '' })))}>Return everything</button>
        <div className="grid cols-2">
          <Field label="Pay back by" htmlFor="rf-m">
            <select id="rf-m" value={method} onChange={(e) => setMethod(e.target.value)}>
              {['Cash', 'Credit note', 'Card', 'Bank', ...Catalog.PAYMENTS.wallets].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          {['Cash', 'Credit note'].includes(method) ? null : (
            <Field label="Reference" htmlFor="rf-j" optional><input id="rf-j" maxLength={80} value={journalNo} onChange={(e) => setJournalNo(e.target.value)} /></Field>
          )}
          <Field label="Reason" htmlFor="rf-r" full><input id="rf-r" required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
        <div className="grand"><span>Refund</span><span className="mono">{money(value)}</span></div>
        {sale.credit ? <p className="hint">Part of this sale was on credit. What the customer still owes is reduced first.</p> : null}
        {['Cash', 'Credit note'].includes(method) ? null : <p className="hint">Send the money yourself in your bank or wallet app. This only records it.</p>}
        <p className="hint">Untick “Back into stock” for damaged goods. They are refunded but not counted as stock again.</p>
      </form>
    </Modal>
  );
}
