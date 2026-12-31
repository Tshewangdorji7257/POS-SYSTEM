// Ports js/reports.js:SCREENS.gst (26-30) + exportGst.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { Kpi } from '../../components/Kpi';
import { Panel } from '../../components/Panel';
import { Icon } from '../../components/Icon';
import { RangeBar, initialRange, useRangeKey } from '../../components/RangeBar';
import type { Range } from '../../components/RangeBar';
import { api } from '../../lib/api';
import { money } from '../../lib/currency';
import { fmtDate } from '../../lib/format';
import { toCsv, downloadBlob } from '../../lib/csv';
import { can } from '../../lib/permissions';
import type { BootstrapPayload } from '../../lib/tenant';

interface Rate { rate: number; taxable: number; tax: number; returnedTax: number }
interface Invoice { date: string; invoiceNo: string; customer?: string; gstId?: string; taxable: number; tax: number; total: number }
interface Credit { date: string; no: string; invoiceNo: string; tax: number; amount: number }
interface GstResp {
  registered: boolean; output: number; input: number; net: number;
  rates: Rate[]; invoices: Invoice[]; credits: Credit[];
}

function round2(n: number) { return Math.round(Number((Number(n) * 100).toPrecision(12))) / 100; }

export function Gst() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const [range, setRange] = useState<Range>(() => initialRange('month'));
  const key = useRangeKey(range);

  const q = useQuery({
    queryKey: ['reports/gst', key],
    queryFn: () => api<GstResp>('GET',
      `/reports/gst?from=${range.from}&to=${range.to}${range.scope ? '&scope=' + range.scope : ''}`),
    staleTime: 30_000,
  });

  function exportCsv() {
    const d = q.data; if (!d) return;
    const rows: Array<Array<unknown>> = [
      ...d.invoices.map((i) => [i.date, i.invoiceNo, i.customer || 'Walk-in', i.gstId || '', i.taxable, i.tax, i.total]),
      ...d.credits.map((c) => [c.date, `${c.no} (${c.invoiceNo})`, 'Refund', '',
        -round2(c.amount - c.tax), -c.tax, -c.amount]),
    ];
    downloadBlob(toCsv(['Date', 'Number', 'Customer', 'GST/TPN', 'Taxable', 'GST', 'Total'], rows),
      `gst-${range.from}-to-${range.to}.csv`);
  }

  return (
    <>
      <RangeBar kinds={['today', 'week', 'month', 'lastmonth', 'year']} branches
        value={range} onChange={setRange} branchesLabel={tenant.branch?.name} />
      {!q.data ? (
        <div className="loading-state" role="status"><span className="spin" />Loading…</div>
      ) : (
        <div className="stack">
          {q.data.registered ? null : (
            <div className="alert-banner">
              <span className="grow">Your business is marked as not registered for GST, so no GST is added to sales.</span>
            </div>
          )}
          <div className="grid cols-3">
            <Kpi label="GST on sales" value={money(q.data.output)} icon="gst" sub="After refunds" />
            <Kpi label="GST on purchases" value={money(q.data.input)} icon="purchases" sub="As entered on supplier invoices" />
            <Kpi label="Difference" value={money(q.data.net)} icon="bank" />
          </div>
          <p className="hint">A summary of what was recorded, not a tax return. Whether purchase GST can be claimed depends on the rules. Goods returned to suppliers aren’t taken off the purchase GST.</p>

          <Panel title="By rate" action={can(tenant, 'export')
            ? <button className="btn sm outline" onClick={exportCsv}><Icon name="download" size={16} />CSV</button>
            : null}>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Rate</th><th className="num">Taxable sales</th><th className="num">GST</th><th className="num">GST refunded (already taken off)</th></tr></thead>
                <tbody>
                  {q.data.rates.length ? q.data.rates.map((r) => (
                    <tr key={r.rate}>
                      <td className="strong">{r.rate}%</td>
                      <td className="num mono">{money(r.taxable)}</td>
                      <td className="num mono strong">{money(r.tax)}</td>
                      <td className="num mono dim">{money(r.returnedTax)}</td>
                    </tr>
                  )) : <tr><td colSpan={4} className="empty-state">No sales in this period.</td></tr>}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel title="Invoices" figure={q.data.invoices.length > 300
            ? <>First 300 of {q.data.invoices.length}. The CSV has them all.</> : null}>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Date</th><th>Invoice</th><th>Customer</th><th>GST / TPN</th><th className="num">Taxable</th><th className="num">GST</th><th className="num">Total</th></tr></thead>
                <tbody>
                  {q.data.invoices.length ? q.data.invoices.slice(0, 300).map((i, k) => (
                    <tr key={k}>
                      <td>{fmtDate(i.date)}</td>
                      <td className="mono strong">{i.invoiceNo}</td>
                      <td>{i.customer || 'Walk-in'}</td>
                      <td className="mono">{i.gstId || ''}</td>
                      <td className="num mono">{money(i.taxable)}</td>
                      <td className="num mono">{money(i.tax)}</td>
                      <td className="num mono strong">{money(i.total)}</td>
                    </tr>
                  )) : <tr><td colSpan={7} className="empty-state">No invoices in this period.</td></tr>}
                </tbody>
              </table>
            </div>
          </Panel>

          {q.data.credits.length ? (
            <Panel title="Refunds">
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Return</th><th>Invoice</th><th className="num">GST</th><th className="num">Amount</th></tr></thead>
                  <tbody>
                    {q.data.credits.map((c, k) => (
                      <tr key={k}>
                        <td>{fmtDate(c.date)}</td>
                        <td className="mono">{c.no}</td>
                        <td className="mono">{c.invoiceNo}</td>
                        <td className="num mono">− {money(c.tax)}</td>
                        <td className="num mono">− {money(c.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}
        </div>
      )}
    </>
  );
}
