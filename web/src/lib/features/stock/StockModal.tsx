// Ports js/stock.js:openStockModal (99-110). "Change stock" from the inventory
// toolbar / products row / batch expiry write-off. Posts /stock/adjust.
//
// Entry shapes that call this:
//   openStockModal()                          — from the Change stock button
//   openStockModal(productId)                 — from a product row / variant
//   openStockModal(productId, { type:'Expired', batchId, qty })
//                                             — from the batch "Write off" row

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '../../../components/Modal';
import { Field } from '../../../components/Field';
import { api, ApiFail } from '../../api';
import { fmtDate } from '../../format';
import { useInvalidateTenant } from '../../tenant';
import { useUiStore } from '../../../store/ui';
import { sees, can, type SessionEmployee } from '../../permissions';
import type { BootstrapPayload } from '../../tenant';
import { Catalog } from '../../shared';
import { keepsStock, stockText, type StockProduct } from './helpers';

type AdjustType = 'Stock In' | 'Stock Out' | 'Count' | 'Damaged' | 'Expired' | 'Own use';

interface Batch { id: string; batchNo: string; expiry?: string; qty: number }
interface Serial { id: string; serial: string }
interface AdjustResponse { change?: number }

export interface StockModalProps {
  tenant: BootstrapPayload;
  employee: SessionEmployee | null;
  initialProductId?: string;
  initial?: { type?: AdjustType; batchId?: string; qty?: number | string };
  onClose: () => void;
}

const LABEL: Record<string, string> = {
  'Stock In': 'Stock came in', 'Stock Out': 'Stock went out',
  Count: 'I counted the stock', 'Own use': 'Used in the business',
  Damaged: 'Damaged', Expired: 'Expired',
};

const pickLabel = (p: StockProduct): string => p.name + (p.barcode ? ' · ' + p.barcode : '');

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

export function StockModal({ tenant, employee, initialProductId = '', initial, onClose }: StockModalProps) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();

  const all = (tenant.products as unknown as StockProduct[]) || [];
  const pool = useMemo(() => all.filter((p) => p.active && !p.hasVariants && keepsStock(p)), [all]);

  const [productId, setProductId] = useState<string>(initialProductId);
  const [picker, setPicker] = useState<string>(() => {
    const p = all.find((x) => x.id === initialProductId);
    return p ? pickLabel(p) : '';
  });
  const [pickError, setPickError] = useState('');
  const [type, setType] = useState<AdjustType>(initial?.type || 'Stock In');
  const [qty, setQty] = useState<string>(initial?.qty != null ? String(initial.qty) : '');
  const [unitId, setUnitId] = useState('');
  const [serials, setSerials] = useState('');
  const [note, setNote] = useState('');
  const [batchNo, setBatchNo] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [batchId, setBatchId] = useState<string>(initial?.batchId || '');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellPrice, setSellPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const p = all.find((x) => x.id === productId) || null;
  const inn = type === 'Stock In';
  const tracking = p?.tracking || 'qty';

  // Lot loads — batches or free serials for the selected product.
  const batches = useQuery({
    enabled: !!p && tracking === 'batch' && !inn,
    queryKey: ['batches', productId],
    queryFn: () => api<Batch[]>('GET', `/batches?productId=${productId}`),
  });
  const freeSerials = useQuery({
    enabled: !!p && tracking === 'serial' && !inn,
    queryKey: ['serials-free', productId],
    queryFn: () => api<Serial[]>('GET', `/serials?productId=${productId}`),
  });

  useEffect(() => {
    // Count makes sense only for qty products. Match stockPick behaviour.
    if (p && tracking !== 'qty' && type === 'Count') setType('Stock In');
  }, [p, tracking, type]);

  const types: AdjustType[] = ['Stock In', 'Stock Out',
    ...(!p || tracking === 'qty' ? (['Count'] as const) : []),
    'Damaged', 'Expired', 'Own use'];

  function commitPick(v: string) {
    setPicker(v);
    const hit = findPick(v, pool);
    setProductId(hit ? hit.id : '');
    setBatchId('');
    setUnitId('');
    setPickError(v && !hit ? `No product matches "${v}".` : '');
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (!p) { setError('Choose an item.'); return; }
    setBusy(true);
    setError('');
    const body: Record<string, unknown> = {
      productId: p.id, type, note, unitId,
      qty: qty === '' ? 0 : Number(qty),
      batchNo, expiryDate,
      batchId: type === 'Stock In' ? '' : batchId,
      purchasePrice: purchasePrice === '' ? undefined : Number(purchasePrice),
      sellPrice: sellPrice === '' ? undefined : Number(sellPrice),
    };
    if (tracking === 'serial') {
      const list = serials.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      body.serials = list;
      body.qty = list.length;
      if (!list.length) { setError('Enter the serial numbers.'); setBusy(false); return; }
    }
    try {
      const r = await api<AdjustResponse>('POST', '/stock/adjust', body);
      invalidate();
      toast(r.change ? `${p.name}: ${r.change > 0 ? '+' : ''}${r.change}.` : 'The count matches. Nothing changed.');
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
      <button type="submit" className="btn primary" form="stock-form" disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </>
  );

  const inStockHint = p ? `In stock now: ${stockText(p)}` : '';
  const freeHint = (!inn && freeSerials.data && freeSerials.data.length)
    ? `In stock: ${freeSerials.data.slice(0, 12).map((s) => s.serial).join(', ')}${freeSerials.data.length > 12 ? '…' : ''}`
    : '';

  return (
    <Modal title="Change stock" onClose={onClose} footer={footer} error={error || pickError}>
      <form id="stock-form" onSubmit={submit} autoComplete="off">
        <div className="grid cols-2">
          <Field label="Item" htmlFor="st-p" hint={inStockHint}>
            <input
              id="st-p" list="st-l" required
              placeholder="Type a name or scan a barcode"
              value={picker}
              onChange={(e) => commitPick(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.currentTarget as HTMLInputElement).blur(); } }}
            />
            <datalist id="st-l">
              {pool.slice(0, 2000).map((x) => <option key={x.id} value={pickLabel(x)} />)}
            </datalist>
          </Field>
          <Field label="What happened" htmlFor="st-t">
            <select id="st-t" value={type} onChange={(e) => setType(e.target.value as AdjustType)}>
              {types.map((t) => <option key={t} value={t}>{LABEL[t] || t}</option>)}
            </select>
          </Field>

          {p && tracking === 'serial' ? (
            <Field label="Serial numbers, one per line" htmlFor="st-s" full hint={freeHint}>
              <textarea id="st-s" rows={4} required value={serials} onChange={(e) => setSerials(e.target.value)} />
            </Field>
          ) : (
            <Field label={type === 'Count' ? 'Quantity you counted' : 'Quantity'} htmlFor="st-q">
              <input id="st-q" type="number" min={0} step="any" required value={qty} onChange={(e) => setQty(e.target.value)} />
              {p && (p.units || []).length ? (
                <select style={{ marginTop: 6 }} aria-label="Unit" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
                  <option value="">{Catalog.unitName(p.unit || '')}</option>
                  {p.units!.map((u) => <option key={u.id} value={u.id}>{Catalog.unitName(u.unit)} ({u.factor} {Catalog.unitName(p.unit || '')})</option>)}
                </select>
              ) : null}
            </Field>
          )}

          {p && tracking === 'batch' ? (
            inn ? (
              <>
                <Field label="Batch number" htmlFor="st-b">
                  <input id="st-b" required value={batchNo} onChange={(e) => setBatchNo(e.target.value)} />
                </Field>
                <Field label="Expiry date" htmlFor="st-e">
                  <input id="st-e" type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
                </Field>
              </>
            ) : (
              <Field label="Batch" htmlFor="st-b">
                <select id="st-b" value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                  <option value="">Earliest expiry first</option>
                  {(batches.data || []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.batchNo}, {b.expiry ? `expires ${fmtDate(b.expiry)}` : 'no expiry'}, {b.qty} left
                    </option>
                  ))}
                </select>
              </Field>
            )
          ) : null}

          {inn ? (
            <>
              <Field label={`New purchase price${(p?.units || []).length ? ` per ${Catalog.unitName(p!.unit || '')}` : ''}`} optional htmlFor="st-c">
                <input id="st-c" type="number" min={0} step="0.01" placeholder={String(p?.purchasePrice ?? 0)} value={purchasePrice} onChange={(e) => setPurchasePrice(e.target.value)} />
              </Field>
              {can(tenant, 'editProducts') ? (
                <Field label="New selling price" optional htmlFor="st-x">
                  <input id="st-x" type="number" min={0} step="0.01" placeholder={String(p?.sellPrice ?? 0)} value={sellPrice} onChange={(e) => setSellPrice(e.target.value)} />
                </Field>
              ) : null}
            </>
          ) : null}

          <Field label="Note" htmlFor="st-n" full optional>
            <input id="st-n" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        {inn && sees(tenant, employee, 'purchases') ? (
          <p className="hint">Buying from a supplier? Use Purchases, so the supplier’s bill is recorded too.</p>
        ) : null}
      </form>
    </Modal>
  );
}
