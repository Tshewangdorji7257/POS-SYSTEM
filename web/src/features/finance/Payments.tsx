// Ports js/reports.js:SCREENS.payments (2-10) + checkPay (11) + exportPayments.

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { Tabs } from '../../components/Tabs';
import { Kpi } from '../../components/Kpi';
import { Panel } from '../../components/Panel';
import { Icon } from '../../components/Icon';
import { RangeBar, initialRange, useRangeKey } from '../../components/RangeBar';
import type { Range } from '../../components/RangeBar';
import { api } from '../../lib/api';
import { money } from '../../lib/currency';
import { fmtDate } from '../../lib/format';
import { dayFrom, todayISO } from '../../lib/time';
import { toCsv, downloadBlob } from '../../lib/csv';
import { can } from '../../lib/permissions';
import { useUiStore } from '../../store/ui';
import type { BootstrapPayload } from '../../lib/tenant';

interface Payment {
  id: string; date: string; time: string; direction: 'in' | 'out';
  kind: string; refNo: string; method: string;
  bankName?: string; journalNo?: string; remarks?: string;
  verification: 'Not needed' | 'Unchecked' | 'Checked' | 'Not received';
  createdBy: string; amount: number; status: 'Completed' | 'Voided';
}

type PayTab = 'all' | 'check';

function round2(n: number) { return Math.round(Number((Number(n) * 100).toPrecision(12))) / 100; }

export function Payments() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);
  const check = can(tenant, 'verifyPayments');

  const [tab, setTab] = useState<PayTab>('all');
  const [range, setRange] = useState<Range>(() => initialRange('today'));
  const [method, setMethod] = useState('');

  // Switching to "check" default to the last 30 days.
  function flipTab(t: PayTab) {
    setTab(t);
    if (t === 'check') setRange({ from: dayFrom(todayISO(), -30), to: todayISO(), kind: '', scope: '' });
    else if (!range.kind) setRange(initialRange('today'));
  }

  const key = useRangeKey(range);
  const q = useQuery({
    queryKey: ['payments', key],
    queryFn: () => api<Payment[]>('GET', `/payments?from=${range.from}&to=${range.to}`),
    staleTime: 30_000,
  });

  const checkPay = useMutation({
    mutationFn: (v: { id: string; result: 'Checked' | 'Not received' }) =>
      api('POST', `/payments/${v.id}/check`, { result: v.result }),
    onSuccess: (_d, v) => {
      toast(v.result === 'Checked' ? 'Marked as checked.' : 'Marked as not received.');
      qc.invalidateQueries({ queryKey: ['payments', key] });
    },
    onError: (e: Error) => toast(e.message),
  });

  const data = q.data || [];
  const good = data.filter((p) => p.status === 'Completed');
  const un = good.filter((p) => p.verification === 'Unchecked');
  const rows = tab === 'check'
    ? good.filter((p) => p.verification !== 'Not needed' && p.verification !== 'Checked')
    : data.filter((p) => !method || p.method === method);

  const by: Record<string, { amount: number; count: number }> = {};
  good.filter((p) => p.direction === 'in').forEach((p) => {
    const m = by[p.method] = by[p.method] || { amount: 0, count: 0 };
    m.amount = round2(m.amount + p.amount);
    m.count += 1;
  });

  const inn = good
    .filter((p) => p.direction === 'in' && !['Credit', 'Credit note', 'Points', 'Deposit'].includes(p.method))
    .reduce((s, p) => s + p.amount, 0);
  const out = good.filter((p) => p.direction === 'out').reduce((s, p) => s + p.amount, 0);

  const methodNames = useMemo(() => [...new Set(data.map((p) => p.method))].sort(), [data]);

  function exportCsv() {
    const heads = ['Date', 'Time', 'Direction', 'For', 'Reference', 'Method', 'Bank', 'Transaction', 'Amount', 'Status', 'Check', 'By', 'Remarks'];
    downloadBlob(toCsv(heads, data.map((p) => [
      p.date, p.time, p.direction, p.kind, p.refNo, p.method,
      p.bankName || '', p.journalNo || '', p.amount, p.status, p.verification, p.createdBy, p.remarks || '',
    ])), `payments-${range.from}-to-${range.to}.csv`);
  }

  const tabs = [
    { key: 'all' as PayTab, label: 'All payments' },
    { key: 'check' as PayTab, label: 'To check' },
  ];

  return (
    <>
      <div className="tabbar">
        <Tabs<PayTab> tabs={tabs} active={tab} onChange={flipTab} />
      </div>
      <RangeBar kinds={['today', 'yesterday', 'week', 'month', 'lastmonth']}
        value={range} onChange={setRange} />
      {!q.data ? <div className="loading-state" role="status"><span className="spin" />Loading…</div> : (
        <div className="stack">
          <div className="grid auto">
            <Kpi label="Money in" value={money(inn)} small />
            <Kpi label="Money out" value={money(out)} small />
            <Kpi label="Not checked yet" value={money(un.reduce((s, p) => s + p.amount, 0))} small
              tone={un.length ? 'warn' : ''} sub={`${un.length} payment${un.length === 1 ? '' : 's'}`} />
            {tab === 'check' ? null : Object.entries(by)
              .sort((a, b) => b[1].amount - a[1].amount)
              .map(([m, x]) => (
                <Kpi key={m} label={m} value={money(x.amount)} small
                  sub={`${x.count} payment${x.count === 1 ? '' : 's'}`} />
              ))}
          </div>
          {tab === 'check' ? (
            <p className="hint">Look for each reference on your bank statement or in your wallet app. “Checked” means a person in your business saw the money. The bank hasn’t confirmed it to this system.</p>
          ) : (
            <div className="toolbar">
              <select aria-label="Method" value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="">All methods</option>
                {methodNames.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          )}
          <Panel title="Payment records" action={can(tenant, 'export')
            ? <button className="btn sm outline" onClick={exportCsv}><Icon name="download" size={16} />CSV</button>
            : null}>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th><th>For</th><th>Reference</th><th>Method</th>
                    <th>Bank / transaction</th><th>Check</th><th>By</th><th className="num">Amount</th>
                    {tab === 'check' && check ? <th /> : null}
                  </tr>
                </thead>
                <tbody>
                  {rows.length ? rows.map((p) => {
                    const vcls = p.verification === 'Checked' ? 'status-Completed'
                      : p.verification === 'Not received' ? 'status-Refunded'
                      : p.verification === 'Unchecked' ? 'status-Partially' : '';
                    return (
                      <tr key={p.id} className={p.status === 'Voided' ? 'off' : ''}>
                        <td className="nowrap">{fmtDate(p.date)} {p.time}</td>
                        <td>{p.kind}{p.status === 'Voided' ? ' (voided)' : ''}</td>
                        <td className="mono strong">{p.refNo}</td>
                        <td>{p.method}</td>
                        <td className="dim">{[p.bankName, p.journalNo, p.remarks].filter(Boolean).join(' · ')}</td>
                        <td>{p.verification === 'Not needed' ? ''
                          : <span className={`pill ${vcls}`}>{p.verification}</span>}</td>
                        <td>{p.createdBy}</td>
                        <td className="mono num strong">{p.direction === 'out' ? '− ' : ''}{money(p.amount)}</td>
                        {tab === 'check' && check ? (
                          <td>
                            <span className="actions">
                              <button className="btn sm primary"
                                onClick={() => checkPay.mutate({ id: p.id, result: 'Checked' })}>Money seen</button>
                              {p.verification === 'Not received' ? null : (
                                <button className="btn sm outline"
                                  onClick={() => checkPay.mutate({ id: p.id, result: 'Not received' })}>Not received</button>
                              )}
                            </span>
                          </td>
                        ) : null}
                      </tr>
                    );
                  }) : (
                    <tr><td colSpan={tab === 'check' && check ? 9 : 8} className="empty-state">
                      {tab === 'check' ? 'Nothing to check in this period.' : 'No payments in this period.'}
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}
