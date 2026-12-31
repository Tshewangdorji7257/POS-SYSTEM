// Ports js/stock.js:openTransferModal (111-115). Moves stock from the current
// branch to another branch on the same business. Posts /transfers.

import { FormEvent, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '../../components/Modal';
import { Field } from '../../components/Field';
import { api, ApiFail } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { useInvalidateTenant } from '../../lib/tenant';
import { useUiStore } from '../../store/ui';
import type { BootstrapPayload, BootstrapBranch } from '../../lib/tenant';
import { keepsStock, stockText, type StockProduct } from './helpers';

interface Batch { id: string; batchNo: string; expiry?: string; qty: number }
interface TransferResponse { no: string }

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

export interface TransferModalProps {
  tenant: BootstrapPayload;
  onClose: () => void;
}

export function TransferModal({ tenant, onClose }: TransferModalProps) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();

  const branches = (tenant.branches || []).filter((b) => b.active) as BootstrapBranch[];
  const here = tenant.branch;
  const others = branches.filter((b) => b.id !== here.id);
  const products = (tenant.products as unknown as StockProduct[]) || [];
  const pool = useMemo(() => products.filter((p) => p.active && !p.hasVariants && keepsStock(p)), [products]);

  const [to, setTo] = useState<string>(others[0]?.id || '');
  const [productId, setProductId] = useState('');
  const [picker, setPicker] = useState('');
  const [pickError, setPickError] = useState('');
  const [qty, setQty] = useState('');
  const [serials, setSerials] = useState('');
  const [batchId, setBatchId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const p = products.find((x) => x.id === productId) || null;
  const tracking = p?.tracking || 'qty';

  const batches = useQuery({
    enabled: !!p && tracking === 'batch',
    queryKey: ['batches', productId],
    queryFn: () => api<Batch[]>('GET', `/batches?productId=${productId}`),
  });

  function commitPick(v: string) {
    setPicker(v);
    const hit = findPick(v, pool);
    setProductId(hit ? hit.id : '');
    setBatchId('');
    setPickError(v && !hit ? `No product matches "${v}".` : '');
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (!p) { setError('Choose an item.'); return; }
    setBusy(true);
    setError('');
    const list = tracking === 'serial'
      ? serials.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      : undefined;
    const body: Record<string, unknown> = {
      from: here.id, to,
      productId: p.id,
      qty: list ? list.length : Number(qty) || 0,
      serials: list,
      batchId, note,
    };
    try {
      const r = await api<TransferResponse>('POST', '/transfers', body);
      invalidate();
      toast(`${r.no}: stock transferred.`);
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
      <button type="submit" className="btn primary" form="transfer-form" disabled={busy}>
        {busy ? 'Saving…' : 'Transfer'}
      </button>
    </>
  );

  return (
    <Modal title="Transfer stock" onClose={onClose} footer={footer} error={error || pickError}>
      <form id="transfer-form" onSubmit={submit} autoComplete="off">
        <div className="grid cols-2">
          <Field label="From">
            <input disabled value={here.name} />
          </Field>
          <Field label="To" htmlFor="tr-to">
            <select id="tr-to" required value={to} onChange={(e) => setTo(e.target.value)}>
              {others.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
          <Field label="Item" htmlFor="tr-p" hint={p ? `In stock here: ${stockText(p)}` : ''}>
            <input
              id="tr-p" list="tr-l" required
              value={picker}
              onChange={(e) => commitPick(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.currentTarget as HTMLInputElement).blur(); } }}
            />
            <datalist id="tr-l">
              {pool.slice(0, 2000).map((x) => <option key={x.id} value={pickLabel(x)} />)}
            </datalist>
          </Field>
          {p && tracking === 'serial' ? (
            <Field label="Serial numbers, one per line" htmlFor="tr-s" full>
              <textarea id="tr-s" rows={3} required value={serials} onChange={(e) => setSerials(e.target.value)} />
            </Field>
          ) : (
            <Field label="Quantity" htmlFor="tr-q">
              <input id="tr-q" type="number" min={0} step="any" required value={qty} onChange={(e) => setQty(e.target.value)} />
            </Field>
          )}
          {p && tracking === 'batch' ? (
            <Field label="Batch" htmlFor="tr-b">
              <select id="tr-b" value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                <option value="">Earliest expiry first</option>
                {(batches.data || []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchNo}, {b.expiry ? `expires ${fmtDate(b.expiry)}` : 'no expiry'}, {b.qty} left
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          <Field label="Note" htmlFor="tr-n" optional>
            <input id="tr-n" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        <p className="hint">To send stock from another branch, switch to that branch first.</p>
      </form>
    </Modal>
  );
}
