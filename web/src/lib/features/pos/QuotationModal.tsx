// Write or change a quotation. Prices come from the product list the same way as at the till,
// and the server works them out again before it saves.
import { FormEvent, useMemo, useState } from 'react';
import { Modal } from '../../../components/Modal';
import { Field } from '../../../components/Field';
import { Icon } from '../../../components/Icon';
import { api, ApiFail } from '../../api';
import { money } from '../../currency';
import { Catalog } from '../../shared';
import { can } from '../../permissions';
import { dayFrom, todayISO } from '../../time';
import { useInvalidateTenant, type BootstrapPayload } from '../../tenant';
import { useUiStore } from '../../../store/ui';
import { billOf, priced, unitsOf, worldOf, type BillDiscount, type CartLine, type PriceLevel, type Product } from './pricing';
import type { Quotation } from './Quotations';

interface Line { text: string; productId: string; unitId: string; qty: string; discount: string }
const blank = (): Line => ({ text: '', productId: '', unitId: '', qty: '1', discount: '' });
const label = (p: Product) => p.name + (p.sku ? ' · ' + p.sku : '');

export function QuotationModal({ tenant, old, onClose, onSaved }: {
  tenant: BootstrapPayload; old: Quotation | null; onClose: () => void; onSaved: (id: string) => void;
}) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const world = useMemo(() => worldOf(tenant), [tenant]);
  const pool = useMemo(() => world.products.filter((p) => p.active && !p.hasVariants && p.sellable !== false), [world]);
  const discOk = can(tenant, 'discount');
  const [customerId, setCustomerId] = useState(old?.customerId || '');
  const [customerName, setCustomerName] = useState(old && !old.customerId ? old.customerName : '');
  const [project, setProject] = useState(old?.project || '');
  const [validUntil, setValidUntil] = useState(old && old.validUntil >= todayISO() ? old.validUntil : dayFrom(todayISO(), 15));
  const [level, setLevel] = useState<PriceLevel>(old?.priceLevel || 'retail');
  const [bd, setBd] = useState<BillDiscount>(old?.billDiscount || { type: 'percent', value: 0 });
  const [charges, setCharges] = useState(old?.charges ? String(old.charges) : '');
  const [notes, setNotes] = useState(old?.notes || '');
  const [lines, setLines] = useState<Line[]>(() => old?.items?.length ? old.items.map((i) => {
    const p = world.products.find((x) => x.id === i.productId);
    return { text: p ? label(p) : i.name, productId: i.productId, unitId: i.unitId || '', qty: String(i.qty), discount: i.manual ? String(i.manual) : '' };
  }) : [blank()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (n: number, more: Partial<Line>) => setLines((l) => l.map((x, j) => (j === n ? { ...x, ...more } : x)));
  const find = (text: string) => { const q = text.trim().toLowerCase(); return q ? pool.find((p) => [label(p), p.name, p.barcode, p.sku].some((x) => String(x || '').toLowerCase() === q)) : undefined; };
  const cart: CartLine[] = lines.filter((l) => l.productId).map((l) => ({ productId: l.productId, unitId: l.unitId || undefined, qty: Number(l.qty) || 0, discount: Number(l.discount) || 0 }));
  const bill = billOf({ cart, customerId, billDiscount: bd, charges: Number(charges) || 0, priceLevel: level }, world);

  async function submit(e: FormEvent) {
    e.preventDefault(); if (busy) return;
    if (lines.some((l) => l.text.trim() && !l.productId)) { setError('Choose each item from the list, or remove the row.'); return; }
    if (!cart.length) { setError('Add at least one item.'); return; }
    setBusy(true); setError('');
    try {
      const q = await api<{ id: string; no: string }>(old ? 'PUT' : 'POST', old ? `/quotations/${old.id}` : '/quotations', {
        customerId: customerId || null, customerName, project, validUntil, priceLevel: level, billDiscount: bd.value > 0 ? bd : null, charges: Number(charges) || 0, notes, items: cart, expectedTotal: bill.total,
      });
      invalidate(); toast(`${q.no} saved.`); onSaved(q.id);
    } catch (x) {
      if (x instanceof ApiFail && x.data.code === 'PRICE') invalidate();
      setError(x instanceof ApiFail ? x.message : 'Could not save.'); setBusy(false);
    }
  }

  return (
    <Modal title={old ? `Edit ${old.no}` : 'New quotation'} wide onClose={onClose} error={error}
      footer={<><button className="btn outline" onClick={onClose}>Cancel</button>
        <button type="submit" form="quote-form" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save quotation'}</button></>}>
      <form id="quote-form" onSubmit={submit} autoComplete="off">
        <div className="grid cols-2">
          <Field label="Customer" htmlFor="qt-c">
            <select id="qt-c" value={customerId} onChange={(e) => {
              setCustomerId(e.target.value); const c = world.customers.find((x) => x.id === e.target.value); setLevel(c?.type === 'Wholesale Customer' ? 'wholesale' : 'retail');
            }}>
              <option value="">Someone not in the customer list</option>
              {world.customers.filter((c) => c.active !== false).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          {customerId ? null : <Field label="Name" htmlFor="qt-n"><input id="qt-n" required maxLength={160} value={customerName} onChange={(e) => setCustomerName(e.target.value)} /></Field>}
          <Field label="Project or site" htmlFor="qt-p" optional><input id="qt-p" maxLength={160} value={project} onChange={(e) => setProject(e.target.value)} /></Field>
          <Field label="Valid until" htmlFor="qt-v"><input id="qt-v" type="date" required min={todayISO()} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} /></Field>
          <Field label="Prices" htmlFor="qt-l"><select id="qt-l" value={level} onChange={(e) => setLevel(e.target.value as PriceLevel)}><option value="retail">Retail</option><option value="wholesale">Wholesale</option></select></Field>
        </div>
        <datalist id="qt-items">{pool.slice(0, 2000).map((p) => <option key={p.id} value={label(p)} />)}</datalist>
        {lines.map((l, n) => {
          const p = world.products.find((x) => x.id === l.productId), x = p ? priced({ productId: p.id, unitId: l.unitId || undefined, qty: Number(l.qty) || 0, discount: Number(l.discount) || 0 }, world, level) : null;
          return (
            <div className="goods-row" key={n}><div className="line-row">
              <input className="grow" list="qt-items" aria-label="Item" placeholder="Name, SKU or barcode" value={l.text}
                onChange={(e) => { const hit = find(e.target.value); set(n, { text: e.target.value, productId: hit?.id || '', ...(hit?.id === l.productId ? {} : { unitId: '' }) }); }} />
              <label>Qty <input className="num-in" type="number" min={0} step={x && Catalog.isDecimalUnit(x.unit) ? 'any' : 1} required aria-label="Quantity" value={l.qty} onChange={(e) => set(n, { qty: e.target.value })} /></label>
              <select aria-label="Unit" value={l.unitId} disabled={!p || !(p.units || []).length} onChange={(e) => set(n, { unitId: e.target.value })}>
                {(p ? unitsOf(p) : [{ id: '', unit: '' }]).map((u) => <option key={u.id} value={u.id}>{Catalog.unitName(u.unit)}</option>)}
              </select>
              <label>Discount <input className="num-in" type="number" min={0} step="0.01" disabled={!discOk} aria-label="Line discount" value={l.discount} onChange={(e) => set(n, { discount: e.target.value })} /></label>
              <button type="button" className="icon-btn sm" aria-label="Remove row" onClick={() => setLines((a) => a.filter((_, j) => j !== n))}><Icon name="x" size={16} /></button>
              {x ? <small className="dim">{money(x.price)} per {Catalog.unitName(x.unit)} · {money(Math.round((x.price * x.qty - x.discount) * 100) / 100)}{x.promo ? ` · ${x.promo.name}` : ''}</small> : null}
            </div></div>
          );
        })}
        <button type="button" className="btn sm outline" onClick={() => setLines((l) => [...l, blank()])}><Icon name="plus" size={16} />Add item</button>
        <div className="grid cols-2" style={{ marginTop: 12 }}>
          <Field label="Discount on the total" htmlFor="qt-d" optional>
            <span className="adj">
              <input id="qt-d" type="number" min={0} step="0.01" disabled={!discOk} value={bd.value || ''} onChange={(e) => setBd({ ...bd, value: Math.max(0, Number(e.target.value) || 0) })} />
              <select aria-label="Discount type" disabled={!discOk} value={bd.type} onChange={(e) => setBd({ ...bd, type: e.target.value as BillDiscount['type'] })}><option value="percent">%</option><option value="value">Nu.</option></select>
            </span>
          </Field>
          <Field label="Delivery or other charges" htmlFor="qt-x" optional><input id="qt-x" type="number" min={0} step="0.01" value={charges} onChange={(e) => setCharges(e.target.value)} /></Field>
          <Field label="Notes and terms" htmlFor="qt-t" full optional><textarea id="qt-t" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>
        <div className="sumrows">
          <div><span>Subtotal</span><span className="mono">{money(bill.subtotal)}</span></div>
          {bill.discount > 0 ? <div><span>Discount</span><span className="mono">− {money(bill.discount)}</span></div> : null}
          <div><span>GST <small>on {money(bill.taxable)}</small></span><span className="mono">{money(bill.tax)}</span></div>
        </div>
        <div className="grand"><span>Total</span><span className="mono" id="qt-total">{money(bill.total)}</span></div>
      </form>
    </Modal>
  );
}
