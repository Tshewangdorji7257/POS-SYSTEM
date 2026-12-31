// Products / menu list. Ports js/stock.js:SCREENS.products (10). Modals
// (openProductModal, openVariants, openStockModal, openLabels, deleteProduct,
// handleImportFile, downloadTemplate, exportProducts) and their CRUD POST / PUT
// / DELETE calls land in follow-up commits; the list + filter + stats view and
// its icon-button actions are the shape style.css lays out.

import { useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Icon } from '../../../components/Icon';
import { SearchBox } from '../../../components/SearchBox';
import { Thumb } from '../../../components/Thumb';
import { money } from '../../currency';
import { can, sees } from '../../permissions';
import { api } from '../../api';
import { Catalog } from '../../shared';
import { toCsv, downloadBlob, parseCsv } from '../../csv';
import { useSessionStore } from '../../../store/session';
import { useUiStore } from '../../../store/ui';
import { useInvalidateTenant } from '../../tenant';
import type { BootstrapPayload } from '../../tenant';
import { catOf, isLow, keepsStock, marginOf, nounOf, stockText, unitText, type StockProduct } from './helpers';
import { CategoriesModal } from './CategoriesModal';
import { isHardware } from '../../nav';
import { ProductModal } from './ProductModal';
import { StockModal } from './StockModal';
import { VariantsModal, LabelsModal } from './VariantsModal';

interface Supplier { id: string; name: string }

type StatusFilter = '' | 'ok' | 'low' | 'out' | 'archived';

function stockPill(p: StockProduct) {
  if (!p.active) return <span className="pill">Archived</span>;
  if (p.untracked) return <span className="pill">{p.kind === 'service' ? 'Service' : 'Not counted'}</span>;
  if ((p.stock ?? 0) <= 0) return <span className="pill status-Refunded">Out of stock</span>;
  if (isLow(p)) return <span className="pill status-Partially">Low</span>;
  return <span className="pill status-Completed">In stock</span>;
}

function MarginCell({ p }: { p: StockProduct }) {
  const g = marginOf(p.sellPrice, p.purchasePrice);
  return (
    <>
      <span style={{ color: g.m < 0 ? 'var(--red)' : 'var(--teal)', fontWeight: 600 }}>{money(g.m)}</span>
      {' '}
      <span className="hint">({g.pct}%)</span>
    </>
  );
}

export function Products() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();

  const products = ((tenant.products as unknown as StockProduct[]) || []);
  const suppliers = ((tenant.suppliers as unknown as Supplier[]) || []);
  const edit = can(tenant, 'editProducts');
  const costVisible = edit || ['inventory', 'purchases', 'finance'].some((s) => sees(tenant, employee, s));
  const adj = sees(tenant, employee, 'inventory') && can(tenant, 'adjustStock');
  const type = (tenant.business as unknown as { type: string }).type;

  const hardware = isHardware(tenant);
  const [catsOpen, setCatsOpen] = useState(false);
  const iconOf = (p: StockProduct) => (hardware ? tenant.categories.find((c) => c.name.toLowerCase() === (p.category || '').toLowerCase())?.icon || 'products' : undefined);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [st, setSt] = useState<StatusFilter>('');
  const [view, setView] = useState<'table' | 'grid'>('table');
  const [ioOpen, setIoOpen] = useState(false);
  const [modal, setModal] = useState<{ kind: 'add' } | { kind: 'edit'; id: string } | null>(null);
  const [stockId, setStockId] = useState<string | null>(null);
  const [variantsOf, setVariantsOf] = useState<string | null>(null);
  const [labelsOf, setLabelsOf] = useState<string | null>(null);
  const [importNote, setImportNote] = useState<string>('');

  const destroy = useMutation({
    mutationFn: (id: string) => api<{ archived?: boolean }>('DELETE', `/products/${id}`),
    onSuccess: (r, id) => {
      const p = products.find((x) => x.id === id);
      toast(r.archived ? `${p?.name} archived.` : `${p?.name} deleted.`);
      invalidate();
    },
    onError: (e: Error) => toast(e.message),
  });

  const restore = useMutation({
    mutationFn: (id: string) => api('POST', `/products/${id}/restore`, {}),
    onSuccess: () => { toast('Restored.'); invalidate(); },
    onError: (e: Error) => toast(e.message),
  });

  function exportProducts() {
    const heads = ['name', 'barcode', 'sku', 'category',
      ...(costVisible ? ['purchase price'] : []),
      'selling price', 'unit', 'stock', 'min stock', 'supplier', ...(hardware ? ['brand', 'wholesale price', 'other units', 'description'] : [])];
    const rows = products.filter((p) => p.active && !p.hasVariants).map((p) => [
      p.name, p.barcode || '', p.sku || '', p.category || '',
      ...(costVisible ? [p.purchasePrice ?? ''] : []),
      p.sellPrice ?? '', p.unit || '', p.untracked ? '' : (p.stock ?? 0), p.minStock ?? '',
      suppliers.find((s) => s.id === p.supplierId)?.name || '',
      ...(hardware ? [p.brand || '', p.wholesalePrice ?? '', unitText(p), p.description || ''] : []),
    ]);
    downloadBlob(toCsv(heads, rows), 'products.csv');
  }

  function downloadTemplate() {
    downloadBlob(toCsv(
      ['name', 'barcode', 'category', 'purchase price', 'selling price', 'gst rate', 'unit', 'stock', 'min stock', 'supplier'],
      [['Example item', '', hardware ? 'Hammers' : 'Snacks', '80', '100', '', 'pc', '20', '5', '']],
    ), 'product-import-template.csv');
  }

  // Header normalization matches js/stock.js:70 CSV_HEADS. Keep these exact.
  const CSV_HEADS: Record<string, string> = {
    name: 'name', productname: 'name', itemname: 'name',
    barcode: 'barcode', category: 'category',
    purchaseprice: 'purchasePrice', cost: 'purchasePrice',
    sellprice: 'sellPrice', sellingprice: 'sellPrice', price: 'sellPrice',
    gstrate: 'gstRate', gst: 'gstRate', tax: 'gstRate', taxrate: 'gstRate',
    unit: 'unit', stock: 'stock', quantity: 'stock', openingstock: 'stock',
    minstock: 'minStock', minimumstock: 'minStock', supplier: 'supplier',
  };

  async function onImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.currentTarget.value = ''; // let the same file be picked again later
    if (!f) return;
    const text = await f.text();
    const rows = parseCsv(text);
    const headRow = rows.shift() || [];
    const heads = headRow.map((h) => CSV_HEADS[h.toLowerCase().replace(/[^a-z]/g, '').replace(/nu$|btn$/, '')]);
    if (!heads.includes('name') || !heads.includes('sellPrice')) {
      toast('The first row needs the headings "name" and "selling price". Download the template to see an example.');
      return;
    }
    if (!rows.length) { toast('That file has no rows.'); return; }
    toast(`Importing ${rows.length} rows…`);
    const list = rows.map((r) => Object.fromEntries(heads.map((h, i) => [h, (r[i] || '').trim()]).filter((x) => x[0])));
    const prepared = list.map((r) => ({ ...r, unit: (r as Record<string, string>).unit || 'pc' }));
    try {
      const res = await api<{ created: number; updated: number; errors: string[] }>('POST', '/products/import', { rows: prepared });
      invalidate();
      const bits = [`${res.created} added`, `${res.updated} updated`];
      if (res.errors.length) bits.push(`${res.errors.length} skipped`);
      const note = `${bits.join(', ')}.${res.updated ? ' Stock of existing products is not changed by an import.' : ''}${res.errors.length ? '\n' + res.errors.slice(0, 20).join('\n') : ''}`;
      setImportNote(note);
    } catch (x) {
      toast(x instanceof Error ? x.message : 'Could not import.');
    }
  }

  const cats = useMemo(() => [...new Set(products.map(catOf))].sort((a, b) => a.localeCompare(b)), [products]);

  const query = q.trim().toLowerCase();
  const hay = (p: StockProduct) => [p.name, p.barcode, p.sku, p.brand, p.genericName].join(' ').toLowerCase();
  const childrenOf = (id: string) => products.filter((p) => p.parentId === id);
  const hit = (p: StockProduct) =>
    !query || hay(p).includes(query) || (p.hasVariants && childrenOf(p.id).some((c) => hay(c).includes(query)));

  const rows = products
    .filter((p) => !p.parentId)
    .filter((p) => (st === 'archived' ? !p.active : p.active))
    .filter(hit)
    .filter((p) => !cat || catOf(p) === cat)
    .filter((p) => st !== 'low' || (p.hasVariants ? childrenOf(p.id).some(isLow) : isLow(p)))
    .filter((p) => st !== 'out' || (!p.untracked && (p.stock ?? 0) <= 0))
    .filter((p) => st !== 'ok' || p.untracked || (p.stock ?? 0) > Number(p.minStock || 0))
    .sort((a, b) => catOf(a).localeCompare(catOf(b)) || a.name.localeCompare(b.name));

  const shown = rows.slice(0, 500);

  function actions(p: StockProduct) {
    const iconBtn = (name: string, label: string, onClick: () => void, cls = '') => (
      <button key={label} className={`icon-btn sm ${cls}`.trim()} title={label} aria-label={label}
        onClick={(e) => { e.stopPropagation(); onClick(); }}>
        <Icon name={name} size={16} />
      </button>
    );
    const buttons: React.ReactNode[] = [];
    if (p.hasVariants) buttons.push(iconBtn('list', 'Sizes and colours', () => setVariantsOf(p.id)));
    else if (adj && p.active && keepsStock(p)) buttons.push(iconBtn('inventory', 'Change stock', () => setStockId(p.id)));
    if (p.active && !p.hasVariants && p.kind !== 'service') buttons.push(iconBtn('serials', 'Print labels', () => setLabelsOf(p.id)));
    if (!edit) return <span className="actions">{buttons}</span>;
    if (p.active) {
      buttons.push(iconBtn('edit', 'Edit', () => setModal({ kind: 'edit', id: p.id })));
      buttons.push(iconBtn('trash', 'Delete', () => {
        if (!window.confirm(`Delete ${p.name}? If it has been sold or stocked before, it is archived instead, so old invoices stay complete.`)) return;
        destroy.mutate(p.id);
      }, 'danger'));
    } else {
      buttons.push(iconBtn('restore', 'Restore', () => restore.mutate(p.id)));
    }
    return <span className="actions">{buttons}</span>;
  }

  return (
    <>
      <div className="toolbar">
        <SearchBox id="product-search" placeholder="Name, barcode, SKU or brand"
          ariaLabel="Search products" value={q} onChange={setQ} />
        <select id="p-cat" aria-label="Filter" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>
          {hardware ? [...new Set(tenant.categories.map((c) => c.groupName)), ''].map((g) => {
            const mine = cats.filter((c) => (tenant.categories.find((x) => x.name.toLowerCase() === c.toLowerCase())?.groupName || '') === g);
            return mine.length ? <optgroup key={g} label={g || 'Other'}>{mine.map((c) => <option key={c} value={c}>{c}</option>)}</optgroup> : null;
          }) : cats.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select id="p-status" aria-label="Filter" value={st} onChange={(e) => setSt(e.target.value as StatusFilter)}>
          <option value="">All stock levels</option>
          <option value="ok">In stock</option>
          <option value="low">Low stock</option>
          <option value="out">Out of stock</option>
          <option value="archived">Archived</option>
        </select>
        <div className="segmented icons">
          <button className={view === 'table' ? 'on' : ''} aria-label="Table view"
            onClick={() => view !== 'table' && setView('table')}>
            <Icon name="list" />
          </button>
          <button className={view === 'grid' ? 'on' : ''} aria-label="Grid view"
            onClick={() => view !== 'grid' && setView('grid')}>
            <Icon name="grid" />
          </button>
        </div>
        <span className="spacer" />
        {hardware && edit ? <button className="btn outline" onClick={() => setCatsOpen(true)}><Icon name="list" />Categories</button> : null}
        {can(tenant, 'export') ? (
          <div className={`menu${ioOpen ? ' open' : ''}`} id="menu-io">
            <button className="btn outline" onClick={() => setIoOpen((o) => !o)}>
              Import / export<Icon name="chevron" size={16} />
            </button>
            {ioOpen ? (
              <div className="menu-pop">
                {edit ? <>
                  <label className="menu-item">
                    <Icon name="upload" />Import from Excel (CSV)
                    <input type="file" accept=".csv" hidden onChange={(e) => { setIoOpen(false); onImportFile(e); }} />
                  </label>
                  <button className="menu-item" onClick={() => { setIoOpen(false); downloadTemplate(); }}>
                    <Icon name="invoices" />Download import template
                  </button>
                </> : null}
                <button className="menu-item" onClick={() => { setIoOpen(false); exportProducts(); }}>
                  <Icon name="download" />Export to Excel (CSV)
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
        {edit ? (
          <button className="btn primary" onClick={() => setModal({ kind: 'add' })}>
            <Icon name="plus" />Add {nounOf(type)}
          </button>
        ) : null}
      </div>

      {importNote ? (
        <div className="panel" role="status">
          <b>Import result</b>
          <pre style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{importNote}</pre>
          <button type="button" className="btn sm outline" style={{ marginTop: 6 }} onClick={() => setImportNote('')}>Dismiss</button>
        </div>
      ) : null}
      {rows.length === 0 ? (
        <div className="panel empty-state">
          {q || cat || st ? 'Nothing matches these filters.' : `No ${nounOf(type)}s yet. Add one or import a list.`}
        </div>
      ) : (
        <>
          <div className="list-count">
            {rows.length} {rows.length === 1 ? 'item' : 'items'}{rows.length > 500 ? ', first 500 shown' : ''}
          </div>
          {view === 'grid' ? (
            <div className="tile-grid">
              {shown.map((p) => (
                <div key={p.id} className={`item-tile ${edit ? '' : 'static'}`.trim()} onClick={edit ? () => setModal({ kind: 'edit', id: p.id }) : undefined}>
                  <div className="thumb">
                    {p.image ? <img src={p.image} alt="" /> : <Thumb name={p.name} icon={iconOf(p)} />}
                  </div>
                  <div className="tile-body">
                    <small>{catOf(p)}</small>
                    <div className="nm">{p.name}</div>
                    <div className="row between"><span className="pr mono">{money(p.sellPrice || 0)}</span>{stockPill(p)}</div>
                    <div className="tile-foot"><span>{stockText(p)}</span>{actions(p)}</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>SKU / barcode</th>
                    <th>Category</th>
                    {costVisible ? <th className="num">Cost</th> : null}
                    <th className="num">Price</th>
                    {hardware ? <th className="num">Wholesale</th> : null}
                    {costVisible ? <th className="num">Margin</th> : null}
                    <th className="num">Stock</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((p) => {
                    const details = [
                      p.brand,
                      p.genericName,
                      unitText(p),
                      p.hasVariants && `${childrenOf(p.id).length} variants`,
                      p.restricted && 'Prescription only',
                      p.sellable === false && 'Ingredient, not sold',
                      (p.recipe || []).length && 'Made from a recipe',
                    ].filter(Boolean) as string[];
                    return (
                      <tr key={p.id}>
                        <td>
                          <div className="cell-main">
                            <Thumb name={p.name} image={p.image} icon={iconOf(p)} />
                            <span>
                              <b>{p.name}</b>
                              {details.map((d, i) => <small key={i}>{d}</small>)}
                            </span>
                          </div>
                        </td>
                        <td className="mono dim">{p.sku || ''}<br />{p.barcode || ''}</td>
                        <td>{catOf(p)}</td>
                        {costVisible ? <td className="mono num dim">{money(p.purchasePrice || 0)}</td> : null}
                        <td className="mono num strong">{money(p.sellPrice || 0)}{hardware ? <small className="dim" style={{ display: 'block' }}>per {Catalog.unitName(p.unit || '')}</small> : null}</td>
                        {hardware ? <td className="mono num">{p.wholesalePrice != null ? money(p.wholesalePrice) : ''}</td> : null}
                        {costVisible ? <td className="mono num"><MarginCell p={p} /></td> : null}
                        <td className="mono num nowrap">{stockText(p)}</td>
                        <td>{stockPill(p)}</td>
                        <td>{actions(p)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {catsOpen ? <CategoriesModal tenant={tenant} onClose={() => setCatsOpen(false)} /> : null}
      {modal ? (
        <ProductModal
          product={modal.kind === 'edit' ? products.find((p) => p.id === modal.id) || null : null}
          tenant={tenant}
          employee={employee}
          onClose={() => setModal(null)}
          onOpenVariants={(id) => setVariantsOf(id)}
        />
      ) : null}
      {stockId ? (
        <StockModal
          tenant={tenant}
          employee={employee}
          initialProductId={stockId}
          onClose={() => setStockId(null)}
        />
      ) : null}
      {variantsOf ? (() => {
        const parent = products.find((p) => p.id === variantsOf);
        if (!parent) return null;
        return (
          <VariantsModal
            tenant={tenant}
            employee={employee}
            parent={parent}
            onClose={() => setVariantsOf(null)}
            onEditVariant={(id) => setModal({ kind: 'edit', id })}
            onChangeStock={(id) => setStockId(id)}
            onLabels={(id) => setLabelsOf(id)}
          />
        );
      })() : null}
      {labelsOf ? (() => {
        const p = products.find((x) => x.id === labelsOf);
        if (!p) return null;
        return <LabelsModal product={p} onClose={() => setLabelsOf(null)} />;
      })() : null}
    </>
  );
}
