// Ports js/stock.js:openPo (133-137), openGoods (139-142), openSupplierReturn
// (144-147), printPo (149). Shared row machinery matches the vanilla
// productCell / rowNum / dropRow / addRow / rowsTotal helpers (127-131).

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '../../../components/Modal';
import { Field } from '../../../components/Field';
import { Icon } from '../../../components/Icon';
import { api, ApiFail, newKey } from '../../api';
import { fmtDate } from '../../format';
import { money } from '../../currency';
import { Catalog } from '../../shared';
import { useInvalidateTenant } from '../../tenant';
import { useUiStore } from '../../../store/ui';
import { isLow, type StockProduct } from './helpers';
import type { BootstrapPayload } from '../../tenant';

interface Supplier { id: string; name: string; contact?: string; active?: boolean | 0 | 1 }
interface PoItem { unitFactor?: number; id: string; productId: string; name: string; qty: number; received: number; cost: number; unit?: string }
interface PoOrder { id: string; no: string; supplierId: string; items: PoItem[]; expected?: string; createdAt: string; status: string; total: number; notes?: string }
interface Batch { id: string; batchNo: string; expiry?: string; qty: number }

function round2(n: number) { return Math.round(Number((Number(n) * 100).toPrecision(12))) / 100; }

const pickLabel = (p: StockProduct) => p.name + (p.barcode ? ' · ' + p.barcode : '');

const buyable = (p: StockProduct): boolean =>
  p.kind !== 'service'
  && ((p.tracking || 'qty') !== 'none' || !!p.packProductId)
  && !(p.recipe || []).length;

function findPick(text: string, pool: StockProduct[]): StockProduct | null {
  const q = text.trim().toLowerCase();
  if (!q) return null;
  const exact = pool.find((p) => pickLabel(p).toLowerCase() === q
    || String(p.barcode || '').toLowerCase() === q
    || String(p.sku || '').toLowerCase() === q);
  if (exact) return exact;
  const named = pool.find((p) => p.name.toLowerCase() === q);
  if (named) return named;
  const partial = pool.filter((p) => pickLabel(p).toLowerCase().includes(q));
  return partial.length === 1 ? partial[0] : null;
}

/* ------------------------ shared row cells ------------------------ */
interface Row {
  productId: string;
  unitId?: string;
  unitLabel?: string; // the ordered unit, when receiving against an order
  qty: number | string;
  cost: number | string;
  sellPrice?: number | string;
  batchNo?: string;
  expiry?: string;
  batchId?: string;
  serials?: string;
  poItemId?: string;
}

// The unit goods are bought in. Changing it converts the cost that is already filled in.
function UnitPick({ p, row, onPick }: { p?: StockProduct; row: Row; onPick: (unitId: string, cost: number | string) => void }) {
  if (row.unitLabel) return <span className="nowrap">{Catalog.unitName(row.unitLabel)}</span>;
  if (!p) return null;
  if (!(p.units || []).length || p.tracking === 'serial') return <span className="nowrap">{Catalog.unitName(p.unit || '')}</span>;
  const factor = (id?: string) => p.units!.find((u) => u.id === id)?.factor || 1;
  return (
    <select className="unit-pick" aria-label="Unit" value={row.unitId || ''} onChange={(e) => onPick(e.target.value, row.cost === '' ? '' : round2(Number(row.cost) / factor(row.unitId) * factor(e.target.value)))}>
      <option value="">{Catalog.unitName(p.unit || '')}</option>
      {p.units!.map((u) => <option key={u.id} value={u.id}>{Catalog.unitName(u.unit)}</option>)}
    </select>
  );
}
const repick = (r: Row, p: StockProduct): Row => (r.productId === p.id ? r : { ...r, productId: p.id, unitId: '', cost: r.productId ? p.purchasePrice || 0 : r.cost || p.purchasePrice || 0 });

function rowsTotal(rows: Row[]): number {
  return round2(rows.reduce((s, r) => s + round2((Number(r.qty) || 0) * (Number(r.cost) || 0)), 0));
}

function SupplierPick({ suppliers, value, onChange, locked }: { suppliers: Supplier[]; value: string; onChange: (v: string) => void; locked?: boolean }) {
  if (locked) {
    const name = suppliers.find((s) => s.id === value)?.name || '';
    return <Field label="Supplier"><input disabled value={name} /></Field>;
  }
  return (
    <Field label="Supplier" htmlFor="pu-s">
      <select id="pu-s" required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>Choose…</option>
        {suppliers.filter((s) => s.active !== false).map((s) => (
          <option key={s.id} value={s.id}>{s.name}</option>
        ))}
      </select>
    </Field>
  );
}

function ProductPicker({ pool, row, idx, locked, allProducts, onPick }: {
  pool: StockProduct[]; row: Row; idx: number; locked?: boolean; allProducts: StockProduct[];
  onPick: (idx: number, p: StockProduct | null) => void;
}) {
  const [text, setText] = useState<string>(() => {
    const p = allProducts.find((x) => x.id === row.productId);
    return p ? pickLabel(p) : '';
  });
  useEffect(() => {
    if (!row.productId) { setText(''); return; }
    const p = allProducts.find((x) => x.id === row.productId);
    if (p) setText(pickLabel(p));
  }, [row.productId, allProducts]);
  if (locked) {
    const name = allProducts.find((x) => x.id === row.productId)?.name || '';
    return <b>{name}</b>;
  }
  return (
    <>
      <input
        id={`rp${idx}`} list={`buy-dl`} aria-label="Item" placeholder="Name or barcode"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => onPick(idx, findPick(e.target.value, pool))}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.currentTarget as HTMLInputElement).blur(); } }}
      />
    </>
  );
}

function BuyableDataList({ id, pool }: { id: string; pool: StockProduct[] }) {
  return (
    <datalist id={id}>
      {pool.slice(0, 2000).map((p) => <option key={p.id} value={pickLabel(p)} />)}
    </datalist>
  );
}

/* ============================================================ */
/*                      Purchase order modal                    */
/* ============================================================ */
export interface PoModalProps {
  tenant: BootstrapPayload;
  order: PoOrder | null;
  onClose: () => void;
}
export function PoModal({ tenant, order, onClose }: PoModalProps) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const suppliers = (tenant.suppliers as unknown as Supplier[]) || [];
  const products = (tenant.products as unknown as StockProduct[]) || [];
  const pool = useMemo(() => products.filter((p) => p.active && !p.hasVariants && buyable(p)), [products]);

  const [supplierId, setSupplierId] = useState(order?.supplierId || '');
  const [expected, setExpected] = useState(order?.expected || '');
  const [notes, setNotes] = useState(order?.notes || '');
  const [send, setSend] = useState(!order);
  const [rows, setRows] = useState<Row[]>(order
    ? order.items.map((i) => ({ productId: i.productId, qty: i.qty, cost: i.cost, unitId: products.find((p) => p.id === i.productId)?.units?.find((u) => u.unit === i.unit)?.id || '' }))
    : [{ productId: '', qty: 1, cost: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const lowList = useMemo(() => products.filter(isLow).filter(buyable), [products]);
  const inRows = new Set(rows.map((r) => r.productId));
  const lowMissing = lowList.filter((p) => !inRows.has(p.id));

  function patch(i: number, k: keyof Row, v: string | number) {
    setRows((xs) => xs.map((r, j) => j === i ? { ...r, [k]: v } : r));
  }
  function pickAt(i: number, p: StockProduct | null) {
    setRows((xs) => xs.map((r, j) => {
      if (j !== i) return r;
      if (!p) return { ...r, productId: '' };
      return repick(r, p);
    }));
    setError('');
  }
  function removeRow(i: number) { setRows((xs) => xs.filter((_, j) => j !== i)); }
  function addRow() { setRows((xs) => [...xs, { productId: '', qty: 1, cost: '' }]); }
  function fillLow() {
    setRows((xs) => [
      ...xs.filter((r) => r.productId),
      ...lowMissing.map((p) => ({
        productId: p.id,
        qty: Math.max(1, round2(Number(p.minStock || 0) * 2 - (p.stock || 0))),
        cost: p.purchasePrice || 0,
      })),
    ]);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const items = rows.filter((r) => r.productId);
    if (!items.length) { setError('Add at least one item.'); return; }
    setBusy(true);
    setError('');
    try {
      await api(order ? 'PUT' : 'POST', order ? `/purchase-orders/${order.id}` : '/purchase-orders', {
        supplierId, expected, notes, send, items,
      });
      invalidate();
      toast('Purchase order saved.');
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
      <button type="submit" className="btn primary" form="po-form" disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </>
  );

  return (
    <Modal title={order ? `Edit ${order.no}` : 'New purchase order'} wide onClose={onClose} footer={footer} error={error}>
      <form id="po-form" onSubmit={submit} autoComplete="off">
        <div className="grid cols-2">
          <SupplierPick suppliers={suppliers} value={supplierId} onChange={setSupplierId} />
          <Field label="Expected on" htmlFor="po-e" optional>
            <input id="po-e" type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
          </Field>
        </div>
        <BuyableDataList id="buy-dl" pool={pool} />
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Item</th><th className="num">Quantity</th><th className="num">Cost each</th><th className="num">Total</th><th /></tr>
            </thead>
            <tbody>
              {rows.length ? rows.map((r, i) => (
                <tr key={i}>
                  <td><ProductPicker pool={pool} row={r} idx={i} allProducts={products} onPick={pickAt} /></td>
                  <td className="num">
                    <span className="adj end"><input type="number" min={0} step="any" className="num-in" aria-label="Quantity"
                      value={r.qty ?? ''} onChange={(e) => patch(i, 'qty', e.target.value)} />
                    <UnitPick p={products.find((x) => x.id === r.productId)} row={r} onPick={(u, cost) => setRows((xs) => xs.map((y, j) => (j === i ? { ...y, unitId: u, cost } : y)))} /></span>
                  </td>
                  <td className="num">
                    <input type="number" min={0} step="any" className="num-in" aria-label="Cost each"
                      value={r.cost ?? ''} onChange={(e) => patch(i, 'cost', e.target.value)} />
                  </td>
                  <td className="num mono">{money(round2(Number(r.qty) * Number(r.cost) || 0))}</td>
                  <td>
                    <button type="button" className="icon-btn sm" aria-label="Remove row" onClick={() => removeRow(i)}>
                      <Icon name="x" size={16} />
                    </button>
                  </td>
                </tr>
              )) : <tr><td colSpan={5} className="empty-state">Add an item.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="row between">
          <span>
            <button type="button" className="btn sm outline" onClick={addRow}>
              <Icon name="plus" size={16} />Add item
            </button>
            {lowMissing.length ? (
              <button type="button" className="btn sm outline" onClick={fillLow} style={{ marginLeft: 8 }}>
                Add low-stock items ({lowMissing.length})
              </button>
            ) : null}
          </span>
          <b className="mono">{money(rowsTotal(rows))}</b>
        </div>
        <Field label="Notes" htmlFor="po-n" optional>
          <input id="po-n" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <label className="check">
          <input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} />{' '}
          Ordered from the supplier (leave off to keep a draft)
        </label>
        <p className="hint">The system doesn’t send the order. Print it or tell the supplier yourself.</p>
      </form>
    </Modal>
  );
}

/* ============================================================ */
/*                        Receive goods modal                   */
/* ============================================================ */
const WALLETS = Catalog.PAYMENTS.wallets;
const METHODS = ['Cash', 'Bank', ...WALLETS];

export interface GoodsModalProps {
  tenant: BootstrapPayload;
  order: PoOrder | null; // if present, receive against this PO
  onClose: () => void;
}
export function GoodsModal({ tenant, order, onClose }: GoodsModalProps) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const suppliers = (tenant.suppliers as unknown as Supplier[]) || [];
  const products = (tenant.products as unknown as StockProduct[]) || [];
  const pool = useMemo(() => products.filter((p) => p.active && !p.hasVariants && buyable(p)), [products]);

  const [supplierId, setSupplierId] = useState(order?.supplierId || '');
  const key = useRef(newKey()); // sending the same delivery twice records it once
  const [invoiceNo, setInvoiceNo] = useState('');
  const [tax, setTax] = useState<string>('');
  const [paid, setPaid] = useState<string>('');
  const [method, setMethod] = useState('Cash');
  const [journalNo, setJournalNo] = useState('');
  const [rows, setRows] = useState<Row[]>(order
    ? order.items.filter((i) => i.qty > i.received).map((i) => ({
        poItemId: i.id, unitLabel: i.unit, productId: i.productId, qty: round2(i.qty - i.received), cost: i.cost,
      }))
    : [{ productId: '', qty: 1, cost: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const total = round2(rowsTotal(rows) + (Number(tax) || 0));

  function patch(i: number, k: keyof Row, v: string | number) {
    setRows((xs) => xs.map((r, j) => j === i ? { ...r, [k]: v } : r));
  }
  function pickAt(i: number, p: StockProduct | null) {
    setRows((xs) => xs.map((r, j) => {
      if (j !== i) return r;
      if (!p) return { ...r, productId: '' };
      return repick(r, p);
    }));
    setError('');
  }
  function removeRow(i: number) { setRows((xs) => xs.filter((_, j) => j !== i)); }
  function addRow() { setRows((xs) => [...xs, { productId: '', qty: 1, cost: '' }]); }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const items = rows.filter((r) => r.productId && Number(r.qty) > 0).map((r) => ({
      ...r,
      serials: r.serials ? r.serials.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : undefined,
    }));
    if (!items.length) { setError('Add at least one item.'); return; }
    setBusy(true);
    setError('');
    try {
      const r = await api<{ no: string }>('POST', '/goods-receipts', {
        key: key.current, poId: order?.id, supplierId, invoiceNo, tax, paid, method, journalNo, items,
      });
      invalidate();
      toast(`${r.no}: stock updated.`);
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
      <button type="submit" className="btn primary" form="gr-form" disabled={busy}>
        {busy ? 'Saving…' : 'Receive into stock'}
      </button>
    </>
  );

  return (
    <Modal title={order ? `Receive goods for ${order.no}` : 'Receive goods'} wide onClose={onClose} footer={footer} error={error}>
      <form id="gr-form" onSubmit={submit} autoComplete="off">
        <div className="grid cols-2">
          <SupplierPick suppliers={suppliers} value={supplierId} onChange={setSupplierId} locked={!!order} />
          <Field label="Supplier’s invoice number" htmlFor="gr-i" optional>
            <input id="gr-i" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />
          </Field>
        </div>
        <BuyableDataList id="buy-dl" pool={pool} />
        {rows.map((r, i) => {
          const p = products.find((x) => x.id === r.productId);
          const tracking = p?.tracking || 'qty';
          return (
            <div className="goods-row" key={i}>
              <div className="line-row">
                <span className="grow"><ProductPicker pool={pool} row={r} idx={i} allProducts={products} onPick={pickAt} locked={!!order} /></span>
                <label>Qty <input type="number" min={0} step="any" className="num-in" aria-label="Quantity"
                  value={r.qty ?? ''} onChange={(e) => patch(i, 'qty', e.target.value)} /></label>
                <UnitPick p={products.find((x) => x.id === r.productId)} row={r} onPick={(u, cost) => setRows((xs) => xs.map((y, j) => (j === i ? { ...y, unitId: u, cost } : y)))} />
                <label>Cost <input type="number" min={0} step="any" className="num-in" aria-label="Cost each"
                  value={r.cost ?? ''} onChange={(e) => patch(i, 'cost', e.target.value)} /></label>
                <label>Sell at <input type="number" min={0} step="0.01" className="num-in" aria-label="Sell price"
                  placeholder={String(p?.sellPrice ?? '')} value={r.sellPrice ?? ''} onChange={(e) => patch(i, 'sellPrice', e.target.value)} /></label>
                <button type="button" className="icon-btn sm" aria-label="Remove row" onClick={() => removeRow(i)}>
                  <Icon name="x" size={16} />
                </button>
              </div>
              {tracking === 'batch' ? (
                <div className="line-row">
                  <label className="grow">Batch <input required value={r.batchNo || ''} onChange={(e) => patch(i, 'batchNo', e.target.value)} /></label>
                  <label>Expires <input type="date" value={r.expiry || ''} onChange={(e) => patch(i, 'expiry', e.target.value)} /></label>
                </div>
              ) : null}
              {tracking === 'serial' ? (
                <label>Serial numbers / IMEI, one per line
                  <textarea rows={3} required value={r.serials || ''} onChange={(e) => patch(i, 'serials', e.target.value)} />
                </label>
              ) : null}
            </div>
          );
        })}
        {!order ? (
          <button type="button" className="btn sm outline" onClick={addRow}>
            <Icon name="plus" size={16} />Add item
          </button>
        ) : null}
        <div className="grid cols-2" style={{ marginTop: 12 }}>
          <Field label="GST on the invoice" htmlFor="gr-t" optional>
            <input id="gr-t" type="number" min={0} step="0.01" value={tax} onChange={(e) => setTax(e.target.value)} />
          </Field>
          <Field label="Invoice total">
            <input disabled className="mono" value={money(total)} />
          </Field>
          <Field label="Paid now" htmlFor="gr-p" hint={<>The rest is added to what you owe this supplier. <button type="button" className="link-btn" onClick={() => setPaid(String(total))}>Paid in full</button></>} optional>
            <input id="gr-p" type="number" min={0} step="0.01" value={paid} onChange={(e) => setPaid(e.target.value)} />
          </Field>
          <Field label="Paid by" htmlFor="gr-m">
            <select id="gr-m" value={method} onChange={(e) => setMethod(e.target.value)}>
              {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <input style={{ marginTop: 6 }} aria-label="Payment reference" placeholder="Reference (bank or wallet)"
              value={journalNo} onChange={(e) => setJournalNo(e.target.value)} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

/* ============================================================ */
/*                     Supplier return modal                    */
/* ============================================================ */
export interface SupplierReturnModalProps {
  tenant: BootstrapPayload;
  onClose: () => void;
}
export function SupplierReturnModal({ tenant, onClose }: SupplierReturnModalProps) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const suppliers = (tenant.suppliers as unknown as Supplier[]) || [];
  const products = (tenant.products as unknown as StockProduct[]) || [];
  const pool = useMemo(() => products.filter((p) => p.active && !p.hasVariants && buyable(p)), [products]);

  const [supplierId, setSupplierId] = useState('');
  const [reason, setReason] = useState('');
  const [rows, setRows] = useState<Row[]>([{ productId: '', qty: 1, cost: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function patch(i: number, k: keyof Row, v: string | number) {
    setRows((xs) => xs.map((r, j) => j === i ? { ...r, [k]: v } : r));
  }
  function pickAt(i: number, p: StockProduct | null) {
    setRows((xs) => xs.map((r, j) => {
      if (j !== i) return r;
      if (!p) return { ...r, productId: '' };
      return repick(r, p);
    }));
    setError('');
  }
  function removeRow(i: number) { setRows((xs) => xs.filter((_, j) => j !== i)); }
  function addRow() { setRows((xs) => [...xs, { productId: '', qty: 1, cost: '' }]); }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const items = rows.filter((r) => r.productId).map((r) => ({
      productId: r.productId,
      unitId: r.unitId,
      qty: r.qty,
      cost: r.cost,
      batchId: r.batchId,
      serials: r.serials ? r.serials.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : undefined,
    }));
    if (!items.length) { setError('Add at least one item.'); return; }
    setBusy(true);
    setError('');
    try {
      const r = await api<{ no: string; amount: number }>('POST', '/supplier-returns', {
        supplierId, reason, items,
      });
      invalidate();
      toast(`${r.no}: ${money(r.amount)} returned.`);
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
      <button type="submit" className="btn primary" form="sr-form" disabled={busy}>
        {busy ? 'Saving…' : 'Return goods'}
      </button>
    </>
  );

  return (
    <Modal title="Return goods to a supplier" wide onClose={onClose} footer={footer} error={error}>
      <form id="sr-form" onSubmit={submit} autoComplete="off">
        <div className="grid cols-2">
          <SupplierPick suppliers={suppliers} value={supplierId} onChange={setSupplierId} />
          <Field label="Reason" htmlFor="sr-r">
            <input id="sr-r" required value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
        <BuyableDataList id="buy-dl" pool={pool} />
        {rows.map((r, i) => (
          <SupplierReturnRow key={i}
            products={products} pool={pool} row={r} idx={i}
            onPatch={patch} onPick={pickAt} onRemove={removeRow}
          />
        ))}
        <button type="button" className="btn sm outline" onClick={addRow}>
          <Icon name="plus" size={16} />Add item
        </button>
        <div className="grand">
          <span>Value</span>
          <span className="mono">{money(rowsTotal(rows))}</span>
        </div>
        <p className="hint">This is taken off what you owe the supplier.</p>
      </form>
    </Modal>
  );
}

function SupplierReturnRow({ products, pool, row, idx, onPatch, onPick, onRemove }: {
  products: StockProduct[]; pool: StockProduct[]; row: Row; idx: number;
  onPatch: (i: number, k: keyof Row, v: string | number) => void;
  onPick: (i: number, p: StockProduct | null) => void;
  onRemove: (i: number) => void;
}) {
  const p = products.find((x) => x.id === row.productId);
  const tracking = p?.tracking || 'qty';
  const lots = useQuery({
    enabled: !!p && tracking === 'batch',
    queryKey: ['batches', row.productId],
    queryFn: () => api<Batch[]>('GET', `/batches?productId=${row.productId}`),
  });
  return (
    <div className="goods-row">
      <div className="line-row">
        <span className="grow"><ProductPicker pool={pool} row={row} idx={idx} allProducts={products} onPick={onPick} /></span>
        <label>Qty <input type="number" min={0} step="any" className="num-in" aria-label="Quantity"
          value={row.qty ?? ''} onChange={(e) => onPatch(idx, 'qty', e.target.value)} /></label>
        <UnitPick p={p} row={row} onPick={(u, cost) => { onPatch(idx, 'unitId', u); onPatch(idx, 'cost', cost); }} />
        <label>Cost <input type="number" min={0} step="any" className="num-in" aria-label="Cost each"
          value={row.cost ?? ''} onChange={(e) => onPatch(idx, 'cost', e.target.value)} /></label>
        <button type="button" className="icon-btn sm" aria-label="Remove row" onClick={() => onRemove(idx)}>
          <Icon name="x" size={16} />
        </button>
      </div>
      {tracking === 'batch' ? (
        <label>Batch <select value={row.batchId || ''} onChange={(e) => onPatch(idx, 'batchId', e.target.value)}>
          <option value="">Earliest expiry first</option>
          {(lots.data || []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.batchNo}, {b.expiry ? `expires ${fmtDate(b.expiry)}` : 'no expiry'}, {b.qty} left
            </option>
          ))}
        </select></label>
      ) : null}
      {tracking === 'serial' ? (
        <label>Serial numbers, one per line
          <textarea rows={2} required value={row.serials || ''} onChange={(e) => onPatch(idx, 'serials', e.target.value)} />
        </label>
      ) : null}
    </div>
  );
}

/* ============================================================ */
/*                        Print PO modal                        */
/* ============================================================ */
export interface PrintPoModalProps {
  tenant: BootstrapPayload;
  order: PoOrder;
  onClose: () => void;
}
export function PrintPoModal({ tenant, order, onClose }: PrintPoModalProps) {
  const s = ((tenant.suppliers as unknown as Supplier[]) || []).find((x) => x.id === order.supplierId) || { id: '', name: '' } as Supplier;
  const b = tenant.business;
  const total = order.total;
  const footer = (
    <>
      <button type="button" className="btn outline" onClick={onClose}>Close</button>
      <button type="button" className="btn primary" onClick={() => window.print()}>
        <Icon name="print" />Print
      </button>
    </>
  );
  return (
    <Modal title={order.no} wide onClose={onClose} footer={footer}>
      <div id="print-area">
        <div className="doc">
          <h2>Purchase order {order.no}</h2>
          <p>
            <b>{b.name}</b><br />
            {b.address}<br />
            {b.phone}
          </p>
          <p>
            To: <b>{s.name}</b> {s.contact || ''}<br />
            Date: {fmtDate(order.createdAt)}
            {order.expected ? <><br />Needed by: {fmtDate(order.expected)}</> : null}
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Item</th><th className="num">Quantity</th><th className="num">Cost each</th><th className="num">Total</th></tr>
              </thead>
              <tbody>
                {order.items.map((i) => (
                  <tr key={i.id}>
                    <td>{i.name}</td>
                    <td className="num">{i.qty} {Catalog.unitName(i.unit || '')}</td>
                    <td className="num">{money(i.cost)}</td>
                    <td className="num">{money(i.qty * i.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p style={{ textAlign: 'right' }}><b>Total {money(total)}</b></p>
          {order.notes ? <p>{order.notes}</p> : null}
        </div>
      </div>
    </Modal>
  );
}

export type { PoOrder };
