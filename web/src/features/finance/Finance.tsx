// Ports js/reports.js:SCREENS.finance (45-51) — P&L + cash flow.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { Kpi } from '../../components/Kpi';
import { Panel } from '../../components/Panel';
import { Icon } from '../../components/Icon';
import { ColumnChart } from '../../components/ColumnChart';
import { RangeBar, initialRange, useRangeKey } from '../../components/RangeBar';
import type { Range } from '../../components/RangeBar';
import { api } from '../../lib/api';
import { money } from '../../lib/currency';
import { toCsv, downloadBlob } from '../../lib/csv';
import { can } from '../../lib/permissions';
import type { BootstrapPayload } from '../../lib/tenant';

interface Pl {
  revenue: number; cogs: number; grossProfit: number;
  stockLoss: number; points: number; expenses: number; netProfit: number;
  byCategory: Array<{ category: string; total: number }>;
}
interface Flow { direction: 'in' | 'out'; kind: string; total: number }
interface FinanceResp {
  pl: Pl; flow: Flow[];
  cashIn: number; cashOut: number; purchases: number; creditNotes: number;
  months: Array<{ month: string; revenue: number; cogs: number; expenses: number }>;
  branches: Array<{ name: string; revenue: number; grossProfit: number; expenses: number; netProfit: number }>;
  receivable: Array<{ name: string; phone: string; balance: number }>;
  payable: Array<{ name: string; contact: string; balance: number }>;
}

function round2(n: number) { return Math.round(Number((Number(n) * 100).toPrecision(12))) / 100; }

function PlLine({ label, value, total }: { label: string; value: number; total?: boolean }) {
  return (
    <div className={total ? 'total' : ''}>
      <dt>{label}</dt>
      <dd className="mono">{money(value)}</dd>
    </div>
  );
}

export function Finance() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const [range, setRange] = useState<Range>(() => initialRange('month'));
  const key = useRangeKey(range);

  const q = useQuery({
    queryKey: ['reports/finance', key],
    queryFn: () => api<FinanceResp>('GET',
      `/reports/finance?from=${range.from}&to=${range.to}${range.scope ? '&scope=' + range.scope : ''}`),
    staleTime: 30_000,
  });

  function exportCsv() {
    const d = q.data; if (!d) return;
    const p = d.pl;
    const rows: Array<Array<unknown>> = [
      ['Sales before GST', p.revenue],
      ['Cost of goods sold', -p.cogs],
      ['Gross profit', p.grossProfit],
      ['Stock lost, expired or used', -p.stockLoss],
      ['Loyalty points used', -p.points],
      ...p.byCategory.map((c) => [`Expense: ${c.category}`, -c.total]),
      ['Net profit', p.netProfit],
      [],
      ...d.flow.map((f) => [`Money ${f.direction}: ${f.kind}`, f.direction === 'in' ? f.total : -f.total]),
    ];
    downloadBlob(toCsv(['Item', 'Amount'], rows), `profit-${range.from}-to-${range.to}.csv`);
  }

  return (
    <>
      <RangeBar kinds={['today', 'week', 'month', 'lastmonth', 'year', 'lastyear']}
        branches value={range} onChange={setRange} branchesLabel={tenant.branch?.name} />
      {!q.data ? (
        <div className="loading-state" role="status"><span className="spin" />Loading…</div>
      ) : (() => {
        const d = q.data;
        const p = d.pl;
        const side = (k: 'in' | 'out') => d.flow.filter((f) => f.direction === k);
        return (
          <div className="stack">
            <div className="grid cols-4">
              <Kpi label="Sales before GST" value={money(p.revenue)} icon="cash" />
              <Kpi label="Gross profit" value={money(p.grossProfit)} icon="finance" />
              <Kpi label="Expenses" value={money(p.expenses)} icon="expenses" />
              <Kpi label="Net profit" value={money(p.netProfit)} icon="reports"
                tone={p.netProfit < 0 ? 'warn' : 'good'} />
            </div>

            <div className="split even">
              <Panel title="Profit and loss" action={can(tenant, 'export')
                ? <button className="btn sm outline" onClick={exportCsv}><Icon name="download" size={16} />CSV</button>
                : null}>
                <dl className="statlist">
                  <PlLine label="Sales before GST, after refunds" value={p.revenue} />
                  <PlLine label="Cost of goods sold" value={-p.cogs} />
                  <PlLine label="Gross profit" value={p.grossProfit} total />
                  <PlLine label="Stock lost, expired or used" value={-p.stockLoss} />
                  {p.points ? <PlLine label="Loyalty points used" value={-p.points} /> : null}
                  {p.byCategory.map((c) => <PlLine key={c.category} label={c.category} value={-c.total} />)}
                  <PlLine label="Net profit" value={p.netProfit} total />
                </dl>
              </Panel>
              <Panel title="Cash flow">
                <dl className="statlist">
                  {side('in').map((f) => <PlLine key={'in-' + f.kind} label={f.kind} value={f.total} />)}
                  <PlLine label="Money in" value={d.cashIn} total />
                  {side('out').map((f) => <PlLine key={'out-' + f.kind} label={f.kind} value={-f.total} />)}
                  <PlLine label="Money out" value={-d.cashOut} total />
                  <PlLine label="Change" value={round2(d.cashIn - d.cashOut)} total />
                </dl>
                <p className="hint">Money that really moved, by any method. Stock bought from suppliers in this period: {money(d.purchases)} before GST.</p>
              </Panel>
            </div>

            {d.months.length > 1 ? (
              <Panel title="Profit by month, before stock losses">
                <ColumnChart items={d.months.map((m) => ({
                  label: new Date(m.month + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }),
                  value: round2(m.revenue - m.cogs - m.expenses),
                }))} />
              </Panel>
            ) : null}

            {d.branches.length ? (
              <Panel title="Branches">
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Branch</th><th className="num">#Sales before GST</th><th className="num">Gross profit</th><th className="num">Expenses</th><th className="num">Net profit</th></tr></thead>
                    <tbody>
                      {d.branches.map((b, k) => (
                        <tr key={k}>
                          <td className="strong">{b.name}</td>
                          <td className="num mono">{money(b.revenue)}</td>
                          <td className="num mono">{money(b.grossProfit)}</td>
                          <td className="num mono">{money(b.expenses)}</td>
                          <td className="num mono strong">{money(b.netProfit)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            ) : null}

            <div className="split even">
              <Panel title="Customers owe you"
                figure={<b className="mono">{money(d.receivable.reduce((s, c) => s + c.balance, 0))}</b>}>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Customer</th><th>Phone</th><th className="num">Amount</th></tr></thead>
                    <tbody>
                      {d.receivable.length ? d.receivable.map((c, k) => (
                        <tr key={k}>
                          <td className="strong">{c.name}</td>
                          <td>{c.phone}</td>
                          <td className="num mono strong">{money(c.balance)}</td>
                        </tr>
                      )) : <tr><td colSpan={3} className="empty-state">Nobody owes you money.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </Panel>
              <Panel title="You owe suppliers"
                figure={<b className="mono">{money(d.payable.reduce((s, c) => s + c.balance, 0))}</b>}>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Supplier</th><th>Contact</th><th className="num">Amount</th></tr></thead>
                    <tbody>
                      {d.payable.length ? d.payable.map((c, k) => (
                        <tr key={k}>
                          <td className="strong">{c.name}</td>
                          <td>{c.contact}</td>
                          <td className="num mono strong">{money(c.balance)}</td>
                        </tr>
                      )) : <tr><td colSpan={3} className="empty-state">You owe suppliers nothing.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>

            {d.creditNotes ? <p className="hint">Unused credit notes: {money(d.creditNotes)}.</p> : null}
          </div>
        );
      })()}
    </>
  );
}
