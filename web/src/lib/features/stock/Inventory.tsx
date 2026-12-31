// Ports js/stock.js:SCREENS.inventory (81-96). KPI row + five tabs:
// stock / moves / expiry / prices / transfers. Each tab is its own panel; the
// modals that back "Change stock" and "Transfer" land in 5c and currently toast.

import { useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Kpi } from '../../../components/Kpi';
import { Tabs } from '../../../components/Tabs';
import { Icon } from '../../../components/Icon';
import { SearchBox } from '../../../components/SearchBox';
import { api } from '../../api';
import { money } from '../../currency';
import { fmtDate } from '../../format';
import { todayISO, dayFrom } from '../../time';
import { can } from '../../permissions';
import { useSessionStore } from '../../../store/session';
import { useUiStore } from '../../../store/ui';
import { isLow, keepsStock, marginOf, stockText, type StockProduct } from './helpers';
import { toCsv, downloadBlob } from '../../csv';
import { Catalog } from '../../shared';
import { StockModal } from './StockModal';
import { TransferModal } from './TransferModal';
import type { BootstrapPayload, BootstrapBranch } from '../../tenant';

type InvTab = 'stock' | 'moves' | 'expiry' | 'prices' | 'transfers';

interface Move { id: string; at: string; product: string; type: string; branch: string; qty: number; balance: number; note: string; productId: string }
interface Batch { id: string; productId: string; name: string; batchNo: string; unit: string; expiry?: string; qty: number; cost: number }
interface Transfer { id: string; no: string; at: string; item: string; qty: number; fromName: string; toName: string; byName: string; note: string }
interface InventoryRec { productId: string; type: string; qty: number; cost?: number; at: string; sell?: number; oldCost?: number; oldSell?: number }

function round2(n: number) { return Math.round(Number((Number(n) * 100).toPrecision(12))) / 100; }

function when(iso: string): string {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}T/.test(iso)) return `${fmtDate(iso.slice(0, 10))} ${iso.slice(11, 16)}`;
  return fmtDate(iso);
}

// Replicates script.js:386 stockLots() over tenant.inventory for the Prices tab.
function stockLots(p: StockProduct, inv: InventoryRec[]): Array<{ qty: number; cost: number; sell?: number }> {
  const recs = inv
    .filter((m) => m.productId === p.id && ['Stock In', 'Purchase'].includes(m.type) && m.qty > 0 && m.cost != null)
    .sort((a, b) => a.at.localeCompare(b.at));
  let left = Math.max(0, Number(p.stock) || 0);
  const lots: Array<{ qty: number; cost: number; sell?: number }> = [];
  for (let i = recs.length - 1; i >= 0 && left > 0; i--) {
    const take = Math.min(left, recs[i].qty);
    lots.unshift({ qty: take, cost: recs[i].cost || 0, sell: recs[i].sell });
    left -= take;
  }
  if (left > 0) {
    lots.unshift({
      qty: left,
      cost: recs.length ? (recs[0].oldCost || 0) : Number(p.purchasePrice) || 0,
      sell: recs.length ? recs[0].oldSell : p.sellPrice,
    });
  }
  const out: Array<{ qty: number; cost: number; sell?: number }> = [];
  lots.forEach((l) => {
    const last = out[out.length - 1];
    if (last && last.cost === l.cost) last.qty += l.qty;
    else out.push({ ...l });
  });
  return out;
}

export function Inventory() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const toast = useUiStore((s) => s.showToast);

  const products = ((tenant.products as unknown as StockProduct[]) || []);
  const inventoryRecs = ((tenant.inventory as unknown as InventoryRec[]) || []);
  const branches = (tenant.branches || []) as BootstrapBranch[];
  const many = branches.length > 1;

  const [tab, setTab] = useState<InvTab>('stock');
  const [stockOpen, setStockOpen] = useState<null | { productId?: string; initial?: { type?: 'Expired' | 'Damaged' | 'Stock In' | 'Stock Out' | 'Count' | 'Own use'; batchId?: string; qty?: number } }>(null);
  const [movesOf, setMovesOf] = useState('');
  const [transferOpen, setTransferOpen] = useState(false);

  const kept = useMemo(() => products.filter(keepsStock), [products]);
  const low = useMemo(() => kept.filter(isLow), [kept]);
  const out = useMemo(() => kept.filter((p) => (p.stock ?? 0) <= 0), [kept]);
  const value = useMemo(() => kept.reduce((s, p) => s + (p.avgCost || 0) * (p.stock ?? 0), 0), [kept]);

  const tabs = [
    { key: 'stock' as InvTab, label: 'Current stock' },
    { key: 'moves' as InvTab, label: 'Movements' },
    { key: 'expiry' as InvTab, label: 'Batches & expiry' },
    { key: 'prices' as InvTab, label: 'Old vs new prices' },
    ...(many ? [{ key: 'transfers' as InvTab, label: 'Branch transfers' }] : []),
  ];

  const adj = can(tenant, 'adjustStock');

  return (
    <div className="stack">
      <div className="grid cols-4">
        <Kpi label="Stock value (at cost)" value={money(value)} icon="inventory" small />
        <Kpi label="Items counted" value={kept.length} icon="products" />
        <Kpi label="Low stock" value={low.length} icon="alert" tone={low.length ? 'warn' : ''} />
        <Kpi label="Out of stock" value={out.length} icon="alert" tone={out.length ? 'warn' : ''} />
      </div>
      <div>
        <div className="tabbar">
          <Tabs<InvTab> tabs={tabs} active={tab} onChange={setTab} />
          <span className="spacer" />
          {adj ? (
            <>
              {many ? (
                <button className="btn outline" onClick={() => {
                  if (branches.filter((b) => b.active).length < 2) { toast('Add another branch first.'); return; }
                  setTransferOpen(true);
                }}>
                  <Icon name="transfer" />Transfer
                </button>
              ) : null}
              <button className="btn primary" onClick={() => setStockOpen({})}>
                <Icon name="plus" />Change stock
              </button>
            </>
          ) : null}
        </div>
        {tab === 'stock' ? <InvStock products={kept} adj={adj} canExport={can(tenant, 'export')} onChange={(id) => setStockOpen({ productId: id })} onHistory={(id) => { setMovesOf(id); setTab('moves'); }} /> : null}
        {tab === 'moves' ? <InvMoves branchId={employee?.branchId || null} many={many} products={kept} productId={movesOf} onProduct={setMovesOf} canExport={can(tenant, 'export')} /> : null}
        {tab === 'expiry' ? <InvExpiry adj={adj} onWriteOff={(b) => setStockOpen({
          productId: b.productId,
          initial: { type: b.expiry && b.expiry < todayISO() ? 'Expired' : 'Damaged', batchId: b.id, qty: b.qty },
        })} /> : null}
        {tab === 'prices' ? <InvPrices products={products} inv={inventoryRecs} /> : null}
        {tab === 'transfers' && many ? <InvTransfers /> : null}
      </div>
      {stockOpen ? (
        <StockModal
          tenant={tenant}
          employee={employee}
          initialProductId={stockOpen.productId}
          initial={stockOpen.initial}
          onClose={() => setStockOpen(null)}
        />
      ) : null}
      {transferOpen ? (
        <TransferModal tenant={tenant} onClose={() => setTransferOpen(false)} />
      ) : null}
    </div>
  );
}

function InvStock({ products, adj, canExport, onChange, onHistory }: { onHistory: (id: string) => void; products: StockProduct[]; adj: boolean; canExport: boolean; onChange: (id: string) => void }) {
  const [st, setSt] = useState<'' | 'low' | 'out'>('');
  const [q, setQ] = useState('');
  const rows = products.filter((p) =>
    st === 'low' ? isLow(p) : st === 'out' ? (p.stock ?? 0) <= 0 : true,
  ).filter((p) => {
    if (!q) return true;
    const h = `${p.name} ${p.sku || ''}`.toLowerCase();
    return h.includes(q.toLowerCase());
  });
  return (
    <>
      <div className="toolbar">
        <SearchBox placeholder="Search stock" ariaLabel="Search stock" value={q} onChange={setQ} />
        <select aria-label="Stock level" value={st} onChange={(e) => setSt(e.target.value as 'low' | 'out' | '')}>
          <option value="">All levels</option>
          <option value="low">Low stock</option>
          <option value="out">Out of stock</option>
        </select>
        <span className="spacer" />
        {canExport ? (
          <button className="btn outline" disabled={!rows.length} onClick={() => downloadBlob(toCsv(
            ['Item', 'SKU', 'Category', 'Unit', 'Minimum', 'In stock', 'Average cost', 'Value', 'Selling price'],
            rows.map((p) => [p.name, p.sku, p.category, Catalog.unitName(p.unit || ''), p.minStock || 0, p.stock ?? 0, p.avgCost || 0, round2((p.avgCost || 0) * (p.stock ?? 0)), p.sellPrice]),
          ), `stock-${todayISO()}.csv`)}>
            <Icon name="download" />CSV
          </button>
        ) : null}
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item</th><th>SKU</th><th>Tracking</th>
              <th className="num">Minimum</th><th className="num">In stock</th>
              <th className="num">Average cost</th><th className="num">Value</th>
              <th>Status</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.length ? rows.map((p) => {
              const track = ({ qty: 'Quantity', batch: 'Batch', serial: 'Serial' } as Record<string, string>)[p.tracking || ''] || '';
              return (
                <tr key={p.id}>
                  <td className="strong">{p.name}</td>
                  <td className="mono dim">{p.sku || ''}</td>
                  <td>{track}</td>
                  <td className="num mono">{p.minStock || 0}</td>
                  <td className="num mono strong">{stockText(p)}</td>
                  <td className="num mono">{money(p.avgCost || 0)}</td>
                  <td className="num mono">{money((p.avgCost || 0) * (p.stock ?? 0))}</td>
                  <td>{stockPillOf(p)}</td>
                  <td>
                    <span className="actions">
                      <button className="btn sm outline" onClick={() => onHistory(p.id)}>History</button>
                      {adj ? <button className="btn sm outline" onClick={() => onChange(p.id)}>Change</button> : null}
                    </span>
                  </td>
                </tr>
              );
            }) : <tr><td colSpan={9} className="empty-state">No stock to show.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

function stockPillOf(p: StockProduct) {
  if ((p.stock ?? 0) <= 0) return <span className="pill status-Refunded">Out of stock</span>;
  if (isLow(p)) return <span className="pill status-Partially">Low</span>;
  return <span className="pill status-Completed">In stock</span>;
}

function InvMoves({ branchId, many, products, productId, onProduct, canExport }: { branchId: string | null; many: boolean; products: StockProduct[]; productId: string; onProduct: (id: string) => void; canExport: boolean }) {
  const [all, setAll] = useState(false);
  const [mvType, setMvType] = useState('');
  const q = useQuery({
    queryKey: ['stock-moves', all, productId],
    queryFn: () => api<Move[]>('GET', `/stock/moves?x=1${all ? '&all=1' : ''}${productId ? '&productId=' + productId : ''}`),
    staleTime: 30_000,
  });
  if (!q.data) return <div className="loading-state" role="status"><span className="spin" />Loading…</div>;
  const types = [...new Set(q.data.map((m) => m.type))].sort();
  const rows = q.data.filter((m) => !mvType || m.type === mvType);
  return (
    <>
      <div className="toolbar">
        <span className="pill">Latest 300 movements</span>
        <select aria-label="Product" value={productId} onChange={(e) => onProduct(e.target.value)}>
          <option value="">All products</option>
          {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select aria-label="Movement type" value={mvType} onChange={(e) => setMvType(e.target.value)}>
          <option value="">All movements</option>
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        {many && !branchId ? (
          <label className="check">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />{' '}All branches
          </label>
        ) : null}
        <span className="spacer" />
        {canExport ? <button className="btn outline" disabled={!rows.length} onClick={() => downloadBlob(toCsv(['When', 'Item', 'Movement', 'Branch', 'Change', 'Balance', 'Note'], rows.map((m) => [m.at, m.product, m.type, m.branch, m.qty, m.balance, m.note])), `stock-movements-${todayISO()}.csv`)}><Icon name="download" />CSV</button> : null}
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>When</th><th>Item</th><th>Movement</th>
              {all ? <th>Branch</th> : null}
              <th className="num">Change</th><th className="num">Balance</th><th>Note</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? rows.map((m) => (
              <tr key={m.id}>
                <td className="nowrap">{when(m.at)}</td>
                <td className="strong">{m.product}</td>
                <td>{m.type}</td>
                {all ? <td>{m.branch}</td> : null}
                <td className={`num mono strong ${m.qty < 0 ? 'bad' : 'goodc'}`}>{m.qty > 0 ? '+' : ''}{m.qty}</td>
                <td className="num mono">{m.balance}</td>
                <td className="dim">{m.note}</td>
              </tr>
            )) : <tr><td colSpan={all ? 7 : 6} className="empty-state">No movements yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="hint">Latest 300 movements.</p>
    </>
  );
}

function InvExpiry({ adj, onWriteOff }: { adj: boolean; onWriteOff: (b: Batch) => void }) {
  const q = useQuery({
    queryKey: ['batches'],
    queryFn: () => api<Batch[]>('GET', '/batches'),
    staleTime: 30_000,
  });
  if (!q.data) return <div className="loading-state" role="status"><span className="spin" />Loading…</div>;
  const t = todayISO();
  const soon = dayFrom(t, 90);
  const stateOf = (b: Batch): [string, string] => {
    if (!b.expiry) return ['No expiry', ''];
    if (b.expiry < t) return ['Expired', 'status-Refunded'];
    if (b.expiry <= dayFrom(t, 30)) return ['Within 30 days', 'status-Refunded'];
    if (b.expiry <= soon) return ['Within 90 days', 'status-Partially'];
    return ['Good', 'status-Completed'];
  };
  return (
    <>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Item</th><th>Batch</th><th>Expires</th><th className="num">Left</th><th className="num">Value</th><th>State</th><th /></tr>
          </thead>
          <tbody>
            {q.data.length ? q.data.map((b) => {
              const [lbl, cls] = stateOf(b);
              return (
                <tr key={b.id}>
                  <td className="strong">{b.name}</td>
                  <td className="mono">{b.batchNo}</td>
                  <td className="nowrap">{b.expiry ? fmtDate(b.expiry) : ''}</td>
                  <td className="num mono">{b.qty} {b.unit}</td>
                  <td className="num mono">{money(b.qty * b.cost)}</td>
                  <td><span className={`pill ${cls}`}>{lbl}</span></td>
                  <td>{adj ? <button className="btn sm outline" onClick={() => onWriteOff(b)}>Write off</button> : null}</td>
                </tr>
              );
            }) : <tr><td colSpan={7} className="empty-state">No batches in stock. Products tracked by batch and expiry date appear here.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="hint">Expired batches can’t be sold. Write them off to take them out of stock.</p>
    </>
  );
}

function InvPrices({ products, inv }: { products: StockProduct[]; inv: InventoryRec[] }) {
  const rows = products.map((p) => ({ p, t: stockLots(p, inv) })).filter((x) => x.t.length > 1);
  const q = (n: number, u?: string) => `${round2(n)} ${u || ''}`;
  return (
    <>
      <div className="section-title">Old stock vs new stock: purchase price comparison</div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Product</th><th>Old stock</th><th>Old purchase price</th>
              <th>New stock</th><th>New purchase price</th><th>Price difference</th>
              <th>Selling price now</th><th>Margin on old</th><th>Margin on new</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? rows.map(({ p, t }) => {
              const nw = t[t.length - 1];
              const olds = t.slice(0, -1);
              const oq = olds.reduce((s, x) => s + x.qty, 0);
              const oc = round2(olds.reduce((s, x) => s + x.cost * x.qty, 0) / (oq || 1));
              const d = round2(nw.cost - oc);
              const pct = oc ? round2((d / oc) * 100) : 0;
              const mo = marginOf(p.sellPrice, oc);
              const mn = marginOf(p.sellPrice, nw.cost);
              const sg = d > 0 ? '+' : '';
              const color = d > 0 ? 'var(--red)' : d < 0 ? 'var(--teal)' : 'inherit';
              return (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="mono">{q(oq, p.unit)}</td>
                  <td className="mono">{money(oc)}</td>
                  <td className="mono">{q(nw.qty, p.unit)}</td>
                  <td className="mono">{money(nw.cost)}</td>
                  <td className="mono" style={{ fontWeight: 600, color }}>{sg}{money(d)} ({sg}{pct}%)</td>
                  <td className="mono">{money(p.sellPrice || 0)}</td>
                  <td className="mono">{money(mo.m)} ({mo.pct}%)</td>
                  <td className="mono">{money(mn.m)} ({mn.pct}%)</td>
                </tr>
              );
            }) : <tr><td colSpan={9} className="empty-state">No product has stock bought at two different prices right now. Record a Stock In with a new purchase price and the old and new stock will show here.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="hint" style={{ margin: '6px 0 16px' }}>Margin = selling price minus purchase price. The oldest stock is assumed to be sold first.</p>
    </>
  );
}

function InvTransfers() {
  const q = useQuery({
    queryKey: ['transfers'],
    queryFn: () => api<Transfer[]>('GET', '/transfers'),
    staleTime: 30_000,
  });
  if (!q.data) return <div className="loading-state" role="status"><span className="spin" />Loading…</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Number</th><th>When</th><th>Item</th><th className="num">Quantity</th><th>From</th><th>To</th><th>By</th><th>Note</th></tr>
        </thead>
        <tbody>
          {q.data.length ? q.data.map((t) => (
            <tr key={t.id}>
              <td className="mono">{t.no}</td>
              <td className="nowrap">{when(t.at)}</td>
              <td className="strong">{t.item}</td>
              <td className="num mono">{t.qty}</td>
              <td>{t.fromName}</td>
              <td>{t.toName}</td>
              <td>{t.byName}</td>
              <td className="dim">{t.note}</td>
            </tr>
          )) : <tr><td colSpan={8} className="empty-state">No transfers yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
