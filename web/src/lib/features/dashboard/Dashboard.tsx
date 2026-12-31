import { useQuery } from '@tanstack/react-query';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { Panel } from '../../../components/Panel';
import { Kpi } from '../../../components/Kpi';
import { StatusPill } from '../../../components/StatusPill';
import { Thumb } from '../../../components/Thumb';
import { ColumnChart } from '../../../components/ColumnChart';
import { BarList } from '../../../components/BarList';
import { QuickActions, type QuickAction } from '../../../components/QuickActions';
import { api } from '../../api';
import { makeMoney } from '../../money';
import { isHardware, productsLabel } from '../../nav';
import { HardwareDashboard } from './HardwareDashboard';
import { sees, can, isAdmin } from '../../permissions';
import { todayISO, dayFrom } from '../../time';
import { fmtDate } from '../../format';
import { useSessionStore } from '../../../store/session';
import type { BootstrapPayload } from '../../tenant';
import type { DashCustomer, DashPayment, DashProduct, DashSale } from './types';
import { isLow, keepsStock, netOf, shortDay, sumOf } from './helpers';
import { DashboardExtras } from './DashboardExtras';

interface FinanceResponse {
  pl: { netProfit: number; tax: number };
  receivable: Array<{ balance: number }>;
  payable: Array<{ balance: number }>;
}

function customerNameOf(id: string | null, customers: DashCustomer[]): string {
  if (!id) return 'Walk-in';
  return customers.find((c) => c.id === id)?.name || 'Walk-in';
}

// Hardware stores have their own dashboard. Staff who may not see the money get the general one.
export function Dashboard() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const own = isHardware(tenant) && (sees(tenant, employee, 'reports') || sees(tenant, employee, 'finance'));
  return own ? <HardwareDashboard /> : <GeneralDashboard />;
}

// Ported from js/ui.js:SCREENS.dashboard (119-133) + setupSteps (135-138).
function GeneralDashboard() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const nav = useNavigate();
  const money = makeMoney(tenant);

  const transactions = (tenant.transactions as unknown as DashSale[]) || [];
  const products = (tenant.products as unknown as DashProduct[]) || [];
  const customers = (tenant.customers as unknown as DashCustomer[]) || [];
  const payments = (tenant.payments as unknown as DashPayment[]) || [];

  const today = todayISO();
  const money$ = sees(tenant, employee, 'reports') || sees(tenant, employee, 'finance');
  const done = transactions.filter((t) => t.status !== 'Voided');
  const tx = done.filter((t) => t.date === today);
  const yx = done.filter((t) => t.date === dayFrom(today, -1));
  const stockView = sees(tenant, employee, 'inventory') || sees(tenant, employee, 'products');
  const low = stockView ? products.filter(isLow) : [];
  const active = products.filter((p) => p.active && !p.parentId);

  // Quick actions (ported from js/ui.js:115-118)
  const qa: QuickAction[] = [];
  if (sees(tenant, employee, 'pos')) qa.push({ icon: 'pos', label: 'New sale', onClick: () => nav('/pos'), variant: 'primary' });
  if (sees(tenant, employee, 'tables')) qa.push({ icon: 'tables', label: 'Tables', onClick: () => nav('/tables') });
  if (sees(tenant, employee, 'orders')) qa.push({ icon: 'orders', label: 'Kitchen orders', onClick: () => nav('/orders') });
  if (sees(tenant, employee, 'appointments')) qa.push({ icon: 'appointments', label: 'Book appointment', onClick: () => nav('/appointments') });
  if (sees(tenant, employee, 'reservations')) qa.push({ icon: 'reservations', label: 'New reservation', onClick: () => nav('/reservations') });
  if (sees(tenant, employee, 'jobs')) qa.push({ icon: 'jobs', label: 'New repair job', onClick: () => nav('/jobs') });
  if (sees(tenant, employee, 'products') && can(tenant, 'editProducts')) qa.push({ icon: 'plus', label: 'Add product', onClick: () => nav('/products') });
  if (sees(tenant, employee, 'inventory') && can(tenant, 'adjustStock')) qa.push({ icon: 'inventory', label: 'Stock in', onClick: () => nav('/inventory') });
  if (sees(tenant, employee, 'expenses')) qa.push({ icon: 'expenses', label: 'Record expense', onClick: () => nav('/expenses') });
  if (sees(tenant, employee, 'reports')) qa.push({ icon: 'reports', label: 'View reports', onClick: () => nav('/reports') });
  const quickActions = qa.slice(0, 7);

  const cards: React.ReactNode[] = [];
  if (money$ || sees(tenant, employee, 'invoices')) {
    const label = money$ || sees(tenant, employee, 'payments') ? "Today's sales" : 'My sales today';
    cards.push(
      <Kpi key="sales" label={label} value={money(sumOf(tx, netOf))} icon="cash" sub={money$ ? `Yesterday ${money(sumOf(yx, netOf))}` : ''} />,
      <Kpi key="txn" label="Transactions today" value={tx.length} icon="invoices" sub={money$ ? `Yesterday ${yx.length}` : ''} />,
    );
  }
  if (stockView) {
    const out = active.filter((p) => keepsStock(p) && p.stock <= 0).length;
    cards.push(
      <Kpi key="products" label={productsLabel(tenant.business.type)} value={active.length} icon="products" sub={`${out} out of stock`} />,
      <Kpi key="low" label="Low stock" value={low.length} icon="alert" tone={low.length ? 'warn' : 'good'} sub={low.length ? 'At or below minimum' : 'All above minimum'} />,
    );
  } else if (sees(tenant, employee, 'customers')) {
    cards.push(<Kpi key="customers" label="Customers" value={customers.filter((c) => c.active !== false).length} icon="customers" />);
  }

  // Top sellers last 35 days — inferred from done transactions (no date cap in vanilla either)
  const units: Record<string, number> = {};
  done.forEach((t) => t.items.forEach((i) => { units[i.name] = Math.round(((units[i.name] || 0) + i.qty - i.returnedQty) * 1000) / 1000; }));
  const top = Object.entries(units).filter((x) => x[1]! > 0).sort((a, b) => b[1]! - a[1]!).slice(0, 5);

  // Recent transactions table (vanilla takes last 7 after reverse())
  const recentRows = [...transactions].reverse().slice(0, 7);
  const recent = sees(tenant, employee, 'invoices') || sees(tenant, employee, 'pos') ? (
    <Panel
      title="Recent transactions"
      action={sees(tenant, employee, 'invoices') ? <button className="link-btn" onClick={() => nav('/invoices')}>View all</button> : undefined}
    >
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Status</th><th className="num">Total</th></tr>
          </thead>
          <tbody>
            {recentRows.length ? recentRows.map((t) => (
              <tr key={t.id} className="clickable" onClick={() => nav(`/invoices/${t.id}`)}>
                <td className="mono strong">{t.invoiceNo}</td>
                <td className="nowrap">{fmtDate(t.date)} {t.time}</td>
                <td>{customerNameOf(t.customerId, customers)}</td>
                <td><StatusPill status={t.status} /></td>
                <td className="mono num strong">{money(t.total)}</td>
              </tr>
            )) : (
              <tr><td colSpan={5} className="empty-state">No transactions yet. Start a new sale to record the first one.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </Panel>
  ) : null;

  const lowPanel = stockView ? (
    <Panel
      title="Low stock"
      action={sees(tenant, employee, 'inventory') ? <button className="link-btn" onClick={() => nav('/inventory')}>Open inventory</button> : undefined}
    >
      {low.length ? (
        <div className="mini-list">
          {[...low].sort((a, b) => a.stock - b.stock).slice(0, 7).map((p) => (
            <div key={p.id} className="mini-row">
              <Thumb name={p.name} image={p.image} cls="sm" />
              <span className="grow">
                <b>{p.name}</b>
                <small>{p.category || 'Uncategorized'} · minimum {p.minStock || 0}</small>
              </span>
              <span className={`mono strong ${p.stock <= 0 ? 'bad' : 'warnc'}`}>{p.stock} {p.unit || ''}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty-state">Everything is above its minimum level.</div>
      )}
    </Panel>
  ) : null;

  // 7-day chart + payment methods today
  let charts: React.ReactNode = null;
  if (money$) {
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = dayFrom(today, i - 6);
      return { date: d, value: sumOf(done.filter((t) => t.date === d), netOf) };
    });
    const totalWeek = sumOf(days, (x) => x.value);
    const by: Record<string, number> = {};
    payments
      .filter((p) => p.date === today && p.direction === 'in' && p.status === 'Completed' && p.method !== 'Deposit')
      .forEach((p) => { by[p.method] = Math.round(((by[p.method] || 0) + p.amount) * 100) / 100; });
    const pays = Object.entries(by).sort((a, b) => b[1] - a[1]);
    charts = (
      <div className="split">
        <Panel title="Sales, last 7 days" figure={money(totalWeek)}>
          {totalWeek ? (
            <ColumnChart items={days.map((d) => ({ label: shortDay(d.date), value: d.value }))} />
          ) : (
            <div className="empty-state">No sales in the last 7 days.</div>
          )}
        </Panel>
        <Panel title="Payment methods today">
          {pays.length ? (
            <BarList rows={pays.map(([m, v]) => ({ label: m, value: v, display: money(v) }))} />
          ) : (
            <div className="empty-state">No payments taken today.</div>
          )}
        </Panel>
      </div>
    );
  }

  // Finance strip (today only)
  const finQ = useQuery({
    queryKey: ['finance', today, today],
    queryFn: () => api<FinanceResponse>('GET', `/reports/finance?from=${today}&to=${today}`),
    enabled: sees(tenant, employee, 'finance'),
    staleTime: 60_000,
    refetchInterval: 90_000,
  });
  const fin = sees(tenant, employee, 'finance') ? (finQ.data ? (
    <div className="grid cols-4">
      <Kpi label="Today's net profit" value={money(finQ.data.pl.netProfit)} small tone={finQ.data.pl.netProfit < 0 ? 'badt' : ''} />
      <Kpi label="GST collected today" value={money(finQ.data.pl.tax)} small />
      <Kpi label="Customers owe you" value={money(sumOf(finQ.data.receivable, 'balance'))} small />
      <Kpi label="You owe suppliers" value={money(sumOf(finQ.data.payable, 'balance'))} small />
    </div>
  ) : (
    <div className="panel loading-state" role="status"><span className="spin" />Loading…</div>
  )) : null;

  // Setup steps for brand-new businesses (no transactions)
  const setupSteps = (() => {
    if (!isAdmin(employee) || transactions.length) return null;
    const checks: Array<[string, boolean, () => void]> = [
      ['Add your first product or service', !!products.length, () => nav('/products')],
      ['Check your GST rates and registration', !!(tenant as unknown as { settings: { gstRegistered?: boolean } }).settings && (tenant.taxrates || []).length > 0, () => nav('/settings')],
      ['Add your employees', ((tenant.users as unknown[]) || []).length > 1, () => nav('/users')],
      ['Make a first sale', false, () => nav('/pos')],
    ];
    return (
      <Panel title="Getting started">
        <div className="mini-list">
          {checks.map(([label, done, go], i) => (
            <div key={i} className="mini-row">
              <span className={`kpi-ic ${done ? 'good' : ''}`.trim()}>
                {/* intentional: tick vs chevron */}
                <svg className="ic" width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  {done ? <path d="m5 12.5 4.5 4.5L19 7.5" /> : <path d="m7 10 5 5 5-5" />}
                </svg>
              </span>
              <span className="grow"><b>{label}</b></span>
              {done ? <span className="pill status-Completed">Done</span> : <button className="btn sm outline" onClick={go}>Open</button>}
            </div>
          ))}
        </div>
      </Panel>
    );
  })();

  const helloDate = new Date(today + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="stack">
      <div className="dash-head">
        <div className="hello">{helloDate}</div>
        <QuickActions actions={quickActions} />
      </div>
      {setupSteps}
      {cards.length ? (
        <div className={`grid cols-${Math.max(2, Math.min(4, cards.length))}`}>{cards}</div>
      ) : null}
      <DashboardExtras tenant={tenant} />
      {charts}
      {recent && lowPanel ? (
        <div className="split">{recent}{lowPanel}</div>
      ) : (recent || lowPanel)}
      {fin}
      {money$ && top.length ? (
        <Panel title="Top sellers, last 35 days">
          <BarList rows={top.map(([name, qty]) => ({ label: name, value: qty!, display: `${qty} sold` }))} />
        </Panel>
      ) : null}
    </div>
  );
}
