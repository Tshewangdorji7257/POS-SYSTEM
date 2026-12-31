// Ports js/stock.js:openVariants + addVariantRow (65-68) and openLabels (69).
// Variants: table of a parent's children plus an "Add another" row that posts
//   POST /products/:id/variants. Labels: a print-ready grid of tag labels.

import { FormEvent, useEffect, useState } from 'react';
import { Modal } from '../../components/Modal';
import { Icon } from '../../components/Icon';
import { Barcode } from '../../components/Barcode';
import { api, ApiFail } from '../../lib/api';
import { money } from '../../lib/currency';
import { useInvalidateTenant } from '../../lib/tenant';
import { useUiStore } from '../../store/ui';
import { can, sees } from '../../lib/permissions';
import type { BootstrapPayload } from '../../lib/tenant';
import type { SessionEmployee } from '../../lib/permissions';
import { keepsStock, stockText, type StockProduct } from './helpers';

export interface VariantsModalProps {
  tenant: BootstrapPayload;
  employee: SessionEmployee | null;
  parent: StockProduct;
  onClose: () => void;
  onEditVariant: (childId: string) => void;
  onChangeStock: (childId: string) => void;
  onLabels: (childId: string) => void;
}

export function VariantsModal({
  tenant, employee, parent, onClose,
  onEditVariant, onChangeStock, onLabels,
}: VariantsModalProps) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const products = (tenant.products as unknown as StockProduct[]) || [];
  const children = products.filter((c) => c.parentId === parent.id);
  const keys = Object.keys(children[0]?.attrs || { Size: '' });

  const [fields, setFields] = useState<Record<string, string>>(() => Object.fromEntries(keys.map((k) => [k, ''])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const edit = can(tenant, 'editProducts');
  const adj = sees(tenant, employee, 'inventory') && can(tenant, 'adjustStock');

  useEffect(() => {
    // If the key set changes (first variant added), reset the inline form.
    setFields(Object.fromEntries(keys.map((k) => [k, ''])));
  }, [keys.join('|')]);

  async function addVariant(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const attrs = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.trim()]));
    if (!Object.values(attrs).some(Boolean)) { setError('Fill in at least one option.'); return; }
    setBusy(true);
    setError('');
    try {
      await api('POST', `/products/${parent.id}/variants`, { variants: [{ attrs }] });
      invalidate();
      toast('Option added.');
      setFields(Object.fromEntries(keys.map((k) => [k, ''])));
    } catch (x) {
      setError(x instanceof ApiFail ? x.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={parent.name} wide onClose={onClose} error={error}>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Option</th><th>SKU</th><th>Barcode</th>
              <th className="num">Price</th><th className="num">Stock</th><th />
            </tr>
          </thead>
          <tbody>
            {children.length ? children.map((c) => (
              <tr key={c.id} className={c.active ? '' : 'off'}>
                <td className="strong">{Object.values(c.attrs || {}).join(' / ')}</td>
                <td className="mono dim">{c.sku || ''}</td>
                <td className="mono dim">{c.barcode || ''}</td>
                <td className="num mono">{money(c.sellPrice || 0)}</td>
                <td className="num mono">{stockText(c)}</td>
                <td>
                  <span className="actions">
                    {c.active && adj && keepsStock(c) ? (
                      <button type="button" className="icon-btn sm" aria-label="Change stock" onClick={() => onChangeStock(c.id)}>
                        <Icon name="inventory" size={16} />
                      </button>
                    ) : null}
                    <button type="button" className="icon-btn sm" aria-label="Print labels" onClick={() => onLabels(c.id)}>
                      <Icon name="serials" size={16} />
                    </button>
                    {edit ? (
                      <button type="button" className="icon-btn sm" aria-label="Edit" onClick={() => onEditVariant(c.id)}>
                        <Icon name="edit" size={16} />
                      </button>
                    ) : null}
                  </span>
                </td>
              </tr>
            )) : <tr><td colSpan={6} className="empty-state">No options yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {edit ? (
        <>
          <div className="perm-head">Add another</div>
          <form className="line-row" onSubmit={addVariant}>
            {keys.map((k) => (
              <input key={k} placeholder={k} aria-label={k}
                value={fields[k] || ''}
                onChange={(e) => setFields((f) => ({ ...f, [k]: e.target.value }))}
              />
            ))}
            <button type="submit" className="btn outline" disabled={busy}>Add</button>
          </form>
        </>
      ) : null}
    </Modal>
  );
}

export interface LabelsModalProps {
  product: StockProduct;
  onClose: () => void;
}

export function LabelsModal({ product, onClose }: LabelsModalProps) {
  const [n, setN] = useState<number>(Math.min(24, Math.max(1, Math.round(product.stock || 1))));
  const footer = (
    <button type="button" className="btn outline" onClick={onClose}>Close</button>
  );
  return (
    <Modal title={`Labels: ${product.name}`} wide onClose={onClose} footer={footer}>
      <div className="line-row no-print">
        <label htmlFor="lb-n">How many</label>
        <input id="lb-n" type="number" min={1} max={200} value={n}
          onChange={(e) => setN(Math.min(200, Math.max(1, Math.round(Number(e.target.value)) || 1)))} />
        <button type="button" className="btn primary" onClick={() => window.print()}>
          <Icon name="print" />Print
        </button>
      </div>
      <div id="print-area">
        <div className="labels">
          {Array.from({ length: n }, (_, i) => (
            <div key={i} className="tag-label">
              <b>{product.name}</b>
              {product.barcode ? <Barcode code={product.barcode} /> : null}
              <span>{money(product.sellPrice || 0)}</span>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
