// Ports js/stock.js:SCREENS.promotions (155) + openPromotion (156-157).

import { FormEvent, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { Field } from '../../components/Field';
import { api, ApiFail } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { todayISO, dayFrom } from '../../lib/time';
import { can } from '../../lib/permissions';
import { useUiStore } from '../../store/ui';
import { useInvalidateTenant } from '../../lib/tenant';
import type { BootstrapPayload } from '../../lib/tenant';
import type { StockProduct } from './helpers';

interface Promotion {
  id: string; name: string; percent: number; scope: 'all' | 'category' | 'product';
  target?: string | null; starts: string; ends: string; active: boolean | 0 | 1;
}

function stateOf(p: Promotion, today: string): [string, string] {
  if (!p.active) return ['Stopped', ''];
  if (p.ends < today) return ['Finished', ''];
  if (p.starts > today) return ['Planned', 'status-New'];
  return ['Running', 'status-Completed'];
}

export function Promotions() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const toast = useUiStore((s) => s.showToast);
  const qc = useQueryClient();
  const invalidate = useInvalidateTenant();

  const promotions = (tenant.promotions as unknown as Promotion[]) || [];
  const products = (tenant.products as unknown as StockProduct[]) || [];
  const t = todayISO();
  const edit = can(tenant, 'editProducts');
  const [addOpen, setAddOpen] = useState(false);

  const toggle = useMutation({
    mutationFn: (id: string) => api('POST', `/promotions/${id}/toggle`, {}),
    onSuccess: () => {
      toast('Promotion updated.');
      invalidate();
      qc.invalidateQueries({ queryKey: ['bootstrap'] });
    },
    onError: (e: Error) => toast(e.message),
  });

  const on = (p: Promotion): string => {
    if (p.scope === 'all') return 'Everything';
    if (p.scope === 'category') return `Category: ${p.target || ''}`;
    return products.find((x) => x.id === p.target)?.name || '—';
  };

  return (
    <>
      <p className="lead">Discounts that apply by themselves between two dates. If several fit a product, the largest is used.</p>
      <div className="toolbar">
        <span className="spacer" />
        {edit ? (
          <button className="btn primary" onClick={() => setAddOpen(true)}>
            <Icon name="plus" />Add promotion
          </button>
        ) : null}
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Name</th><th>Applies to</th><th className="num">Discount</th><th>From</th><th>To</th><th>State</th><th /></tr>
          </thead>
          <tbody>
            {promotions.length ? promotions.map((p) => {
              const [lbl, cls] = stateOf(p, t);
              const still = edit && p.ends >= t;
              return (
                <tr key={p.id}>
                  <td className="strong">{p.name}</td>
                  <td>{on(p)}</td>
                  <td className="num mono">{p.percent}%</td>
                  <td>{fmtDate(p.starts)}</td>
                  <td>{fmtDate(p.ends)}</td>
                  <td><span className={`pill ${cls}`}>{lbl}</span></td>
                  <td>{still ? (
                    <button className="btn sm outline" onClick={() => toggle.mutate(p.id)}>
                      {p.active ? 'Stop' : 'Start'}
                    </button>
                  ) : null}</td>
                </tr>
              );
            }) : <tr><td colSpan={7} className="empty-state">No promotions yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {addOpen ? <AddPromotionModal products={products} onClose={() => setAddOpen(false)} /> : null}
    </>
  );
}

function AddPromotionModal({ products, onClose }: { products: StockProduct[]; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const qc = useQueryClient();

  const cats = useMemo(() => [...new Set(products.filter((p) => p.active).map((p) => p.category).filter(Boolean))].sort() as string[], [products]);
  const sellable = useMemo(() => products.filter((p) => p.active && !p.parentId), [products]);

  const [name, setName] = useState('');
  const [percent, setPercent] = useState<string>('');
  const [scope, setScope] = useState<'all' | 'category' | 'product'>('all');
  const [target, setTarget] = useState('');
  const [starts, setStarts] = useState(todayISO());
  const [ends, setEnds] = useState(dayFrom(todayISO(), 7));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api('POST', '/promotions', {
        name, percent: Number(percent) || 0, scope,
        target: scope === 'all' ? null : target,
        starts, ends,
      });
      toast('Promotion added.');
      invalidate();
      qc.invalidateQueries({ queryKey: ['bootstrap'] });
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
      <button type="submit" className="btn primary" form="promo-form" disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </>
  );

  return (
    <Modal title="Add promotion" onClose={onClose} footer={footer} error={error}>
      <form id="promo-form" onSubmit={submit} autoComplete="off">
        <Field label="Name" htmlFor="pr-name">
          <input id="pr-name" required placeholder="Losar sale" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Discount %" htmlFor="pr-pct">
          <input id="pr-pct" type="number" step="0.5" min={0.5} required value={percent} onChange={(e) => setPercent(e.target.value)} />
        </Field>
        <Field label="Applies to" htmlFor="pr-scope">
          <select id="pr-scope" value={scope} onChange={(e) => { setScope(e.target.value as typeof scope); setTarget(''); }}>
            <option value="all">Everything</option>
            {cats.length ? <option value="category">One category</option> : null}
            <option value="product">One product</option>
          </select>
        </Field>
        {scope === 'category' ? (
          <Field label="Category" htmlFor="pr-cat">
            <select id="pr-cat" required value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="" disabled>Choose…</option>
              {cats.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
        ) : scope === 'product' ? (
          <Field label="Product" htmlFor="pr-prod">
            <select id="pr-prod" required value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="" disabled>Choose…</option>
              {sellable.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        ) : null}
        <Field label="From" htmlFor="pr-from">
          <input id="pr-from" type="date" required value={starts} onChange={(e) => setStarts(e.target.value)} />
        </Field>
        <Field label="To" htmlFor="pr-to">
          <input id="pr-to" type="date" required value={ends} onChange={(e) => setEnds(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}
