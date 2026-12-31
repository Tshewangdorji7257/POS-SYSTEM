// Ports js/reports.js:SCREENS.reports (35-42) — Overview / Products /
// People / Stock tabs. Rooms tab is left for Phase 8 (verticals).

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { Tabs } from '../../../components/Tabs';
import { Kpi } from '../../../components/Kpi';
import { Panel } from '../../../components/Panel';
import { Icon } from '../../../components/Icon';
import { BarList } from '../../../components/BarList';
import { ColumnChart } from '../../../components/ColumnChart';
import { StatList } from '../../../components/StatList';
import { RangeBar, initialRange, useRangeKey } from '../../../components/RangeBar';
import type { Range } from '../../../components/RangeBar';
import { api } from '../../api';
import { money } from '../../currency';
import { fmtDate } from '../../format';
import { toCsv, downloadBlob } from '../../csv';
import { can, sees } from '../../permissions';
import { Catalog } from '../../shared';
import { useSessionStore } from '../../../store/session';
import { CreditTab, CsvButton, PurchasesTab } from './HardwareReports';
import type { BootstrapPayload } from '../../tenant';

type RepTab = 'sales' | 'items' | 'people' | 'stock' | 'purchases' | 'credit';

interface Totals {
  net: number; invoices: number; average: number; grossProfit?: number;
  tax: number; subtotal: number; discount: number; returns: number;
  returnCount: number; voided: number; voidedAmount: number; credit: number;
}
interface SalesResp {
  totals: Totals;
  days: Array<{ date: string; sales: number; returns: number }>;
  categories: Array<{ category: string; total: number }>;
  methods: Array<{ method: string; count: number; received: number; refunded: number; unchecked: number }>;
  items: Array<{ unit?: string; name: string; category: string; qty: number; total: number; profit: number }>;
  slow: Array<{ name: string; sold: number; stock: number; unit: string; value: number }>;
  staff: Array<{ name: string; invoices: number; total: number; discount: number; refunded: number }>;
  customers: Array<{ name: string; invoices: number; total: number }>;
  branches: Array<{ name: string; invoices: number; net: number; grossProfit: number }>;
}
interface StockResp {
  rows: Array<{ name: string; category?: string; unit: string; qty: number; cost?: number; value?: number }>;
  value: number; sellValue: number;
  low: Array<{ name: string; qty: number; unit: string; minStock: number }>;
  expiring: Array<{ name: string; batchNo: string; expiry: string; qty: number; unit: string; expired: boolean }>;
}

function round2(n: number) { return Math.round(Number((Number(n) * 100).toPrecision(12))) / 100; }

// Long periods are grouped so the chart stays readable — script.js:323 chartDays.
function chartDays(days: SalesResp['days']) {
  if (days.length <= 31) {
    return days.map((d) => ({
      label: new Date(d.date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
      value: round2(d.sales - d.returns),
    }));
  }
  const by: Record<string, number> = {};
  days.forEach((d) => {
    const k = d.date.slice(0, 7);
    by[k] = round2((by[k] || 0) + d.sales - d.returns);
  });
  return Object.entries(by).map(([k, v]) => ({
    label: new Date(k + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }),
    value: v,
  }));
}

export function Reports() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const buys = sees(tenant, employee, 'finance') || sees(tenant, employee, 'purchases');
  const exports = can(tenant, 'export');
  const [tab, setTab] = useState<RepTab>('sales');
  const [range, setRange] = useState<Range>(() => initialRange('month'));
  const key = useRangeKey(range);

  const salesQ = useQuery({
    queryKey: ['reports/sales', key],
    queryFn: () => api<SalesResp>('GET',
      `/reports/sales?from=${range.from}&to=${range.to}${range.scope ? '&scope=' + range.scope : ''}`),
    enabled: ['sales', 'items', 'people'].includes(tab),
    staleTime: 30_000,
  });
  const stockQ = useQuery({
    queryKey: ['reports/stock', range.scope],
    queryFn: () => api<StockResp>('GET', `/reports/stock?days=90${range.scope ? '&scope=all' : ''}`),
    enabled: tab === 'stock',
    staleTime: 30_000,
  });

  const tabs = useMemo(() => [
    { key: 'sales' as RepTab, label: 'Overview' },
    { key: 'items' as RepTab, label: 'Products' },
    { key: 'people' as RepTab, label: 'People & branches' },
    { key: 'stock' as RepTab, label: 'Stock' },
    ...(buys ? [{ key: 'purchases' as RepTab, label: 'Purchases' }] : []),
    { key: 'credit' as RepTab, label: 'Customer credit' },
  ], [buys]);

  function csvBtn(k: 'days' | 'methods' | 'items' | 'staff') {
    if (!can(tenant, 'export')) return null;
    return (
      <button className="btn sm outline" onClick={() => {
        const d = salesQ.data; if (!d) return;
        const l = d[k === 'staff' ? 'staff' : k === 'items' ? 'items' : k === 'methods' ? 'methods' : 'days'];
        if (!l.length) return;
        const keys = Object.keys(l[0] as Record<string, unknown>).filter((x) => x !== 'id');
        downloadBlob(
          toCsv(keys, l.map((r) => keys.map((x) => (r as Record<string, unknown>)[x]))),
          `${k}-${range.from}-to-${range.to}.csv`,
        );
      }}><Icon name="download" size={16} />CSV</button>
    );
  }

  return (
    <>
      <div className="tabbar">
        <Tabs<RepTab> tabs={tabs} active={tab} onChange={setTab} />
        <span className="spacer" />
        <button className="btn outline" onClick={() => window.print()}>
          <Icon name="print" />Print
        </button>
      </div>
      {tab === 'stock' || tab === 'credit' ? null : (
        <RangeBar kinds={['today', 'yesterday', 'week', 'month', 'lastmonth', 'year', 'lastyear']}
          branches value={range} onChange={setRange} branchesLabel={tenant.branch?.name} />
      )}

      {tab === 'stock' ? <StockTab q={stockQ} exports={exports} /> :
        tab === 'purchases' ? <PurchasesTab range={range} exports={exports} /> :
        tab === 'credit' ? <CreditTab exports={exports} /> :
        !salesQ.data ? <div className="loading-state" role="status"><span className="spin" />Loading…</div> :
        tab === 'items' ? <ItemsTab d={salesQ.data} csv={csvBtn('items')} /> :
        tab === 'people' ? <PeopleTab d={salesQ.data} csv={csvBtn('staff')} multiBranch={(tenant.branches?.length || 0) > 1} /> :
        <OverviewTab d={salesQ.data} exports={exports} csvDays={csvBtn('days')} csvMethods={csvBtn('methods')} />}
    </>
  );
}

function OverviewTab({ d, csvDays, csvMethods, exports }: { exports: boolean; d: SalesResp; csvDays: React.ReactNode; csvMethods: React.ReactNode }) {
  const t = d.totals;
  const cost = t.grossProfit !== undefined;
  const none = <div className="empty-state">No sales in this period.</div>;
  return (
    <div className="stack">
      <div className="grid cols-4">
        <Kpi label="Sales after refunds" value={money(t.net)} icon="cash" />
        <Kpi label="Transactions" value={t.invoices} icon="invoices" />
        <Kpi label="Average sale" value={money(t.average)} icon="reports" />
        {cost
          ? <Kpi label="Gross profit" value={money(t.grossProfit || 0)} icon="finance" sub="Before expenses" />
          : <Kpi label="GST" value={money(t.tax)} icon="gst" />}
      </div>
      <Panel title={d.days.length > 31 ? 'Sales by month' : 'Sales by day'} action={csvDays}>
        {d.days.length ? <ColumnChart items={chartDays(d.days)} /> : none}
      </Panel>
      <div className="split even">
        <Panel title="Sales by category" action={<CsvButton show={exports} name="sales-by-category" heads={['Category', 'Sales']} rows={d.categories.map((c) => [c.category, c.total])} />}>
          {d.categories.length
            ? <BarList rows={d.categories.slice(0, 8).map((c) => ({
                label: c.category, value: Math.max(0, c.total), display: money(c.total),
              }))} />
            : none}
        </Panel>
        <StatList title="Details" rows={[
          ['Before discounts', money(t.subtotal)],
          ['Discounts', money(t.discount)],
          ['GST', money(t.tax)],
          ['Refunds', `${t.returnCount}, ${money(t.returns)}`],
          ['Voided', `${t.voided}, ${money(t.voidedAmount)}`],
          ['Sold on credit', money(t.credit)],
        ]} />
      </div>
      <Panel title="Payment methods" action={csvMethods}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Method</th><th className="num">#Payments</th><th className="num">Received</th><th className="num">Refunded</th><th className="num">Not checked yet</th></tr></thead>
            <tbody>
              {d.methods.length ? d.methods.map((m) => (
                <tr key={m.method}>
                  <td className="strong">{m.method}</td>
                  <td className="num mono">{m.count}</td>
                  <td className="num mono strong">{money(m.received)}</td>
                  <td className="num mono">{money(m.refunded)}</td>
                  <td className={`num mono ${m.unchecked ? 'warnc' : ''}`}>{money(m.unchecked)}</td>
                </tr>
              )) : <tr><td colSpan={5} className="empty-state">No payments in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function ItemsTab({ d, csv }: { d: SalesResp; csv: React.ReactNode }) {
  const cost = d.totals.grossProfit !== undefined;
  const none = <div className="empty-state">No sales in this period.</div>;
  return (
    <div className="stack">
      <Panel title="Best sellers">
        {d.items.length ? <BarList rows={d.items.slice(0, 10).map((i) => ({
          label: i.name, value: i.qty, display: `${i.qty} ${i.unit && i.unit !== 'pc' ? Catalog.unitName(i.unit) + ' ' : ''}sold`,
        }))} /> : none}
      </Panel>
      <Panel title="All products sold" action={csv}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Product</th><th>Category</th><th className="num">Sold</th><th className="num">Sales</th>{cost ? <th className="num">Profit</th> : null}</tr></thead>
            <tbody>
              {d.items.length ? d.items.map((i, k) => (
                <tr key={k}>
                  <td className="strong">{i.name}</td>
                  <td>{i.category}</td>
                  <td className="num mono">{i.qty} {Catalog.unitName(i.unit || '')}</td>
                  <td className="num mono strong">{money(i.total)}</td>
                  {cost ? <td className={`num mono ${i.profit < 0 ? 'bad' : ''}`}>{money(i.profit)}</td> : null}
                </tr>
              )) : <tr><td colSpan={cost ? 5 : 4} className="empty-state">No sales in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Slow sellers" figure={<>In stock now, least sold</>}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Product</th><th className="num">Sold in this period</th><th className="num">In stock</th>{cost ? <th className="num">Stock value</th> : null}</tr></thead>
            <tbody>
              {d.slow.length ? d.slow.map((i, k) => (
                <tr key={k}>
                  <td className="strong">{i.name}</td>
                  <td className="num mono">{i.sold}</td>
                  <td className="num mono">{i.stock} {i.unit}</td>
                  {cost ? <td className="num mono">{money(i.value)}</td> : null}
                </tr>
              )) : <tr><td colSpan={cost ? 4 : 3} className="empty-state">No counted stock.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function PeopleTab({ d, csv, multiBranch }: { d: SalesResp; csv: React.ReactNode; multiBranch: boolean }) {
  const cost = d.totals.grossProfit !== undefined;
  return (
    <div className="stack">
      <Panel title="Employees" action={csv}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Employee</th><th className="num">#Sales</th><th className="num">Total</th><th className="num">Discounts given</th><th className="num">Refunded later</th></tr></thead>
            <tbody>
              {d.staff.length ? d.staff.map((s, k) => (
                <tr key={k}>
                  <td className="strong">{s.name}</td>
                  <td className="num mono">{s.invoices}</td>
                  <td className="num mono strong">{money(s.total)}</td>
                  <td className="num mono">{money(s.discount)}</td>
                  <td className="num mono">{money(s.refunded)}</td>
                </tr>
              )) : <tr><td colSpan={5} className="empty-state">No sales in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Top customers">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Customer</th><th className="num">#Sales</th><th className="num">Total</th></tr></thead>
            <tbody>
              {d.customers.length ? d.customers.map((s, k) => (
                <tr key={k}>
                  <td className="strong">{s.name}</td>
                  <td className="num mono">{s.invoices}</td>
                  <td className="num mono strong">{money(s.total)}</td>
                </tr>
              )) : <tr><td colSpan={3} className="empty-state">No sales to named customers.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
      {d.branches.length ? (
        <Panel title="Branches">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Branch</th><th className="num">#Sales</th><th className="num">Total</th>{cost ? <th className="num">Gross profit</th> : null}</tr></thead>
              <tbody>
                {d.branches.map((b, k) => (
                  <tr key={k}>
                    <td className="strong">{b.name}</td>
                    <td className="num mono">{b.invoices}</td>
                    <td className="num mono strong">{money(b.net)}</td>
                    {cost ? <td className="num mono">{money(b.grossProfit)}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : multiBranch ? (
        <p className="hint">Choose “All branches” above to compare branches.</p>
      ) : null}
    </div>
  );
}

function StockTab({ q, exports }: { exports: boolean; q: ReturnType<typeof useQuery<StockResp>> }) {
  if (!q.data) return <div className="loading-state" role="status"><span className="spin" />Loading…</div>;
  const d = q.data;
  const hasCost = d.rows.some((r) => r.value !== undefined);
  return (
    <div className="stack">
      <div className="grid cols-4">
        {hasCost ? <Kpi label="Stock value (at cost)" value={money(d.value)} icon="inventory" /> : null}
        <Kpi label="Value at selling price" value={money(d.sellValue)} icon="cash" />
        <Kpi label="Low stock" value={d.low.length} icon="alert" tone={d.low.length ? 'warn' : ''} />
        <Kpi label="Expiring within 90 days" value={d.expiring.length} icon="clock" tone={d.expiring.length ? 'warn' : ''} />
      </div>
      <Panel title="Stock valuation" action={<CsvButton show={exports} name="stock-valuation" heads={['Product', 'Category', 'In stock', 'Unit', ...(hasCost ? ['Average cost', 'Value'] : [])]} rows={d.rows.map((r) => [r.name, r.category, r.qty, Catalog.unitName(r.unit), ...(hasCost ? [r.cost, r.value] : [])])} />}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Product</th><th>Category</th><th className="num">In stock</th>{hasCost ? <><th className="num">Average cost</th><th className="num">Value</th></> : null}</tr></thead>
            <tbody>
              {d.rows.length ? d.rows.map((r, k) => (
                <tr key={k}>
                  <td className="strong">{r.name}</td>
                  <td>{r.category || ''}</td>
                  <td className="num mono">{r.qty} {Catalog.unitName(r.unit)}</td>
                  {hasCost ? <><td className="num mono">{money(r.cost || 0)}</td><td className="num mono strong">{money(r.value || 0)}</td></> : null}
                </tr>
              )) : <tr><td colSpan={5} className="empty-state">No counted stock.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Expired or expiring">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Product</th><th>Batch</th><th>Expires</th><th className="num">Left</th></tr></thead>
            <tbody>
              {d.expiring.length ? d.expiring.map((b, k) => (
                <tr key={k}>
                  <td className="strong">{b.name}</td>
                  <td className="mono">{b.batchNo}</td>
                  <td className={b.expired ? 'bad' : ''}>{fmtDate(b.expiry)}{b.expired ? ' (expired)' : ''}</td>
                  <td className="num mono">{b.qty} {b.unit}</td>
                </tr>
              )) : <tr><td colSpan={4} className="empty-state">Nothing expires in the next 90 days.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Low stock" action={<CsvButton show={exports} name="low-stock" heads={['Product', 'In stock', 'Unit', 'Minimum']} rows={d.low.map((r) => [r.name, r.qty, Catalog.unitName(r.unit), r.minStock])} />}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Product</th><th className="num">In stock</th><th className="num">Minimum</th></tr></thead>
            <tbody>
              {d.low.length ? d.low.map((b, k) => (
                <tr key={k}>
                  <td className="strong">{b.name}</td>
                  <td className="num mono bad">{b.qty} {b.unit}</td>
                  <td className="num mono">{b.minStock}</td>
                </tr>
              )) : <tr><td colSpan={3} className="empty-state">Everything is above its minimum.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
