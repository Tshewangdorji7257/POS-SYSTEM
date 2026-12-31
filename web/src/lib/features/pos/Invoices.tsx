// Sales history. Ports js/pos.js:SCREENS.invoices and exportSales.
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { Icon } from '../../../components/Icon';
import { SearchBox } from '../../../components/SearchBox';
import { StatusPill } from '../../../components/StatusPill';
import { RangeBar, type Range } from '../../../components/RangeBar';
import { api } from '../../api';
import { money } from '../../currency';
import { fmtDate } from '../../format';
import { dayFrom, todayISO } from '../../time';
import { toCsv, downloadBlob } from '../../csv';
import { can, sees } from '../../permissions';
import { useSessionStore } from '../../../store/session';
import type { BootstrapPayload } from '../../tenant';

interface Row { id: string; invoiceNo: string; date: string; time: string; customer?: string | null; cashier: string; orderType?: string; status: string; discount: number; taxable: number; tax: number; total: number; refunded: number; credit: number }

export function Invoices() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [find, setFind] = useState('');
  const [st, setSt] = useState('');
  const [range, setRange] = useState<Range>(() => ({ from: dayFrom(todayISO(), -30), to: todayISO(), kind: '', scope: '' }));
  useEffect(() => { const t = setTimeout(() => setFind(q.trim()), 350); return () => clearTimeout(t); }, [q]);

  const url = `/sales?from=${range.from}&to=${range.to}${find ? '&q=' + encodeURIComponent(find) : ''}`;
  const res = useQuery({ queryKey: ['sales', url], queryFn: () => api<Row[]>('GET', url) });
  const list = res.data || [], rows = list.filter((t) => !st || t.status === st);
  const net = rows.filter((t) => t.status !== 'Voided').reduce((s, t) => s + t.total - (t.refunded || 0), 0);

  return (
    <>
      <div className="toolbar">
        <SearchBox id="inv-search" placeholder="Invoice or customer" ariaLabel="Search sales" value={q} onChange={setQ}
          onKeyDown={(e) => { if (e.key !== 'Enter') return; const hit = list.find((t) => t.invoiceNo.toLowerCase() === q.trim().toLowerCase()); if (hit) nav(`/invoices/${hit.id}`); }} />
        <select aria-label="Status" value={st} onChange={(e) => setSt(e.target.value)}>
          <option value="">All statuses</option>
          {['Completed', 'Partially Refunded', 'Refunded', 'Voided'].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <span className="spacer" />
        {can(tenant, 'export') ? (
          <button className="btn outline" disabled={!rows.length} onClick={() => downloadBlob(toCsv(
            ['Invoice', 'Date', 'Time', 'Customer', 'Cashier', 'Type', 'Status', 'Discount', 'Taxable', 'GST', 'Total', 'Refunded', 'On credit'],
            rows.map((t) => [t.invoiceNo, t.date, t.time, t.customer || 'Walk-in', t.cashier, t.orderType, t.status, t.discount, t.taxable, t.tax, t.total, t.refunded, t.credit]),
          ), `sales-${range.from}-to-${range.to}.csv`)}><Icon name="download" />CSV</button>
        ) : null}
        {sees(tenant, employee, 'pos') ? <button className="btn primary" onClick={() => nav('/pos')}><Icon name="plus" />New sale</button> : null}
      </div>
      <RangeBar kinds={['today', 'yesterday', 'week', 'month', 'lastmonth']} value={range} onChange={setRange} />
      {res.isError ? <div className="panel empty-state">{(res.error as Error).message}</div>
        : !res.data ? <div className="loading-state" role="status"><span className="spin" />Loading…</div> : (
        <>
          <div className="list-count">{rows.length}{list.length === 500 ? '+ (latest 500 shown)' : ''} sale{rows.length === 1 ? '' : 's'} · {money(net)} after refunds</div>
          <div className="table-wrap"><table>
            <thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Cashier</th><th>Type</th><th>Status</th><th className="num">On credit</th><th className="num">GST</th><th className="num">Total</th></tr></thead>
            <tbody>
              {rows.length ? rows.map((t) => (
                <tr key={t.id} className="clickable" tabIndex={0} onClick={() => nav(`/invoices/${t.id}`)} onKeyDown={(e) => { if (e.key === 'Enter') nav(`/invoices/${t.id}`); }}>
                  <td className="mono strong">{t.invoiceNo}</td><td className="nowrap">{fmtDate(t.date)} {t.time}</td><td>{t.customer || 'Walk-in'}</td>
                  <td>{t.cashier}</td><td>{t.orderType || ''}</td><td><StatusPill status={t.status} /></td>
                  <td className="mono num">{t.credit ? money(t.credit) : ''}</td><td className="mono num">{money(t.tax)}</td>
                  <td className="mono num strong">{money(t.total)}{t.refunded ? <small className="bad" style={{ display: 'block' }}>− {money(t.refunded)}</small> : null}</td>
                </tr>
              )) : <tr><td colSpan={9} className="empty-state">No sales in this period.</td></tr>}
            </tbody>
          </table></div>
        </>
      )}
    </>
  );
}
