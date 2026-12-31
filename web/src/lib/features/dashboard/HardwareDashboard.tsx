// Dashboard of a hardware / building materials store. Every figure comes from the database.
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { Kpi } from '../../../components/Kpi';
import { Panel } from '../../../components/Panel';
import { Icon } from '../../../components/Icon';
import { StatusPill } from '../../../components/StatusPill';
import { ColumnChart } from '../../../components/ColumnChart';
import { BarList } from '../../../components/BarList';
import { QuickActions, type QuickAction } from '../../../components/QuickActions';
import { api } from '../../api';
import { makeMoney } from '../../money';
import { fmtDate } from '../../format';
import { Catalog } from '../../shared';
import { can, sees } from '../../permissions';
import { todayISO } from '../../time';
import { useSessionStore } from '../../../store/session';
import type { BootstrapPayload } from '../../tenant';
import type { DashCustomer, DashProduct, DashSale } from './types';
import { isLow } from './helpers';

interface Overview {
  today: number; todayCount: number; yesterday: number; revenue: number; transactions: number; products: number; stockValue?: number;
  credit: number; creditCustomers: number; best: Array<{ id: string; name: string; unit: string; qty: number; total: number }>; months: Array<{ month: string; sales: number }>;
}

export function HardwareDashboard() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const nav = useNavigate();
  const money = makeMoney(tenant);
  const q = useQuery({ queryKey: ['overview'], queryFn: () => api<Overview>('GET', '/overview'), refetchInterval: 90_000 });
  const may = (s: string) => sees(tenant, employee, s);
  const low = (tenant.products as unknown as DashProduct[]).filter(isLow).sort((a, b) => a.stock - b.stock);
  const customers = tenant.customers as unknown as DashCustomer[];
  const recent = [...(tenant.transactions as unknown as DashSale[])].reverse().slice(0, 8);
  const icon = (p: DashProduct) => tenant.categories.find((c) => c.name.toLowerCase() === (p.category || '').toLowerCase())?.icon || 'products';
  const actions = ([
    ['pos', { icon: 'pos', label: 'New sale', onClick: () => nav('/pos'), variant: 'primary' }], ['quotations', { icon: 'quotations', label: 'Quotations', onClick: () => nav('/quotations') }],
    ['products', { icon: 'products', label: 'Products', onClick: () => nav('/products') }], ['purchases', { icon: 'purchases', label: 'Purchases', onClick: () => nav('/purchases') }],
    ['inventory', { icon: 'inventory', label: 'Stock', onClick: () => nav('/inventory') }], ['customers', { icon: 'customers', label: 'Customers', onClick: () => nav('/customers') }], ['reports', { icon: 'reports', label: 'Reports', onClick: () => nav('/reports') }],
  ] as Array<[string, QuickAction]>).filter(([s]) => may(s)).map(([, a]) => a);
  const d = q.data;
  const link = (s: string, label: string) => (may(s) ? <button className="link-btn" onClick={() => nav('/' + s)}>{label}</button> : undefined);
  return (
    <div className="stack">
      <div className="dash-head">
        <div className="hello">{new Date(todayISO() + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <QuickActions actions={actions} />
      </div>
      {q.isError ? <div className="panel empty-state">{(q.error as Error).message}</div> : !d ? <div className="panel loading-state" role="status"><span className="spin" />Loading…</div> : (
        <>
          <div className="grid cols-4">
            <Kpi label="Today's sales" value={money(d.today)} icon="cash" sub={`${d.todayCount} sales. Yesterday ${money(d.yesterday)}`} />
            <Kpi label="Total revenue" value={money(d.revenue)} icon="finance" sub="All sales after refunds" />
            <Kpi label="Total transactions" value={d.transactions} icon="invoices" />
            <Kpi label="Customers owe you" value={money(d.credit)} icon="customers" tone={d.credit ? 'warn' : ''} sub={`${d.creditCustomers} customer${d.creditCustomers === 1 ? '' : 's'}`} />
            <Kpi label="Products" value={d.products} icon="products" />
            {d.stockValue === undefined ? null : <Kpi label="Stock value (at cost)" value={money(d.stockValue)} icon="inventory" />}
            <Kpi label="Low stock" value={low.length} icon="alert" tone={low.length ? 'warn' : 'good'} sub={low.length ? 'At or below minimum' : 'All above minimum'} />
          </div>
          <div className="split">
            <Panel title="Sales by month" figure="Last 12 months">
              {d.months.some((m) => m.sales) ? <ColumnChart items={d.months.map((m) => ({ label: new Date(m.month + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }), value: m.sales }))} /> : <div className="empty-state">No sales yet.</div>}
            </Panel>
            <Panel title="Best sellers" figure="Last 90 days">
              {d.best.length ? <BarList rows={d.best.map((b) => ({ label: b.name, value: b.total, display: `${b.qty} ${Catalog.unitName(b.unit)} · ${money(b.total)}` }))} /> : <div className="empty-state">No sales yet.</div>}
            </Panel>
          </div>
        </>
      )}
      <div className="split">
        <Panel title="Recent transactions" action={link('invoices', 'View all')}>
          <div className="table-wrap"><table>
            <thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Status</th><th className="num">Total</th></tr></thead>
            <tbody>{recent.length ? recent.map((t) => (
              <tr key={t.id} className="clickable" onClick={() => nav(`/invoices/${t.id}`)}>
                <td className="mono strong">{t.invoiceNo}</td><td className="nowrap">{fmtDate(t.date)} {t.time}</td><td>{customers.find((c) => c.id === t.customerId)?.name || 'Walk-in'}</td>
                <td><StatusPill status={t.status} /></td><td className="mono num strong">{money(t.total)}</td>
              </tr>
            )) : <tr><td colSpan={5} className="empty-state">No transactions yet.</td></tr>}</tbody>
          </table></div>
        </Panel>
        <Panel title="Low stock" action={link('inventory', 'Open inventory')}>
          {low.length ? <div className="mini-list">{low.slice(0, 8).map((p) => (
            <div key={p.id} className="mini-row">
              <span className="kpi-ic"><Icon name={icon(p)} size={16} /></span>
              <span className="grow"><b>{p.name}</b><small>{p.category || 'Uncategorized'} · minimum {p.minStock || 0}</small></span>
              <span className={`mono strong ${p.stock <= 0 ? 'bad' : 'warnc'}`}>{p.stock} {Catalog.unitName(p.unit || '')}</span>
            </div>
          ))}</div> : <div className="empty-state">{d?.products ? 'Everything is above its minimum level.' : <>No products yet.{may('products') && can(tenant, 'editProducts') ? <> <button className="link-btn" onClick={() => nav('/products')}>Add the first one</button></> : null}</>}</div>}
        </Panel>
      </div>
    </div>
  );
}
