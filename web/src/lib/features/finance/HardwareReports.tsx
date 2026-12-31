// Purchases and customer credit, as tabs of the Reports screen.
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Kpi } from '../../../components/Kpi';
import { Panel } from '../../../components/Panel';
import { Icon } from '../../../components/Icon';
import type { Range } from '../../../components/RangeBar';
import { api } from '../../api';
import { money } from '../../currency';
import { fmtDate } from '../../format';
import { Catalog } from '../../shared';
import { toCsv, downloadBlob } from '../../csv';
import type { Owing } from '../people/Statement';

interface PurchaseReport {
  totals: { bought: number; tax: number; paid: number; returned: number; receipts: number; owed: number };
  suppliers: Array<{ name: string; receipts: number; bought: number; returned: number; paid: number; owed: number }>;
  items: Array<{ name: string; qty: number; unit: string; total: number }>;
  receipts: Array<{ date: string; no: string; supplier: string; invoiceNo: string; tax: number; total: number; paid: number }>;
  payments: Array<{ date: string; ref: string; supplier: string; method: string; journalNo: string; amount: number }>;
}
const wait = (e: unknown) => (e ? <div className="panel empty-state">{(e as Error).message}</div> : <div className="loading-state" role="status"><span className="spin" />Loading…</div>);
export function CsvButton({ show, name, heads, rows }: { show: boolean; name: string; heads: string[]; rows: unknown[][] }) {
  return show ? <button className="btn sm outline" disabled={!rows.length} onClick={() => downloadBlob(toCsv(heads, rows), `${name}.csv`)}><Icon name="download" size={16} />CSV</button> : null;
}
function Grid({ heads, rows, empty }: { heads: string[]; rows: Array<Array<string | number>>; empty: string }) { // a # marks a number column
  return (
    <div className="table-wrap"><table>
      <thead><tr>{heads.map((h) => <th key={h} className={h[0] === '#' ? 'num' : ''}>{h.replace('#', '')}</th>)}</tr></thead>
      <tbody>{rows.length ? rows.map((r, i) => <tr key={i}>{r.map((x, j) => <td key={j} className={heads[j]![0] === '#' ? 'num mono' : j ? '' : 'strong'}>{x}</td>)}</tr>) : <tr><td colSpan={heads.length} className="empty-state">{empty}</td></tr>}</tbody>
    </table></div>
  );
}

export function PurchasesTab({ range, exports }: { range: Range; exports: boolean }) {
  const url = `/reports/purchases?from=${range.from}&to=${range.to}${range.scope ? '&scope=' + range.scope : ''}`;
  const q = useQuery({ queryKey: ['reports', url], queryFn: () => api<PurchaseReport>('GET', url) });
  if (!q.data) return wait(q.error);
  const d = q.data, t = d.totals, name = (s: string) => `${s}-${range.from}-to-${range.to}`;
  return (
    <div className="stack">
      <div className="grid cols-4">
        <Kpi label="Goods bought" value={money(t.bought)} icon="purchases" sub={`${t.receipts} ${t.receipts === 1 ? "delivery" : "deliveries"}, GST ${money(t.tax)}`} />
        <Kpi label="Paid to suppliers" value={money(t.paid)} icon="cash" />
        <Kpi label="Returned to suppliers" value={money(t.returned)} icon="refund" />
        <Kpi label="You owe suppliers now" value={money(t.owed)} icon="suppliers" tone={t.owed ? 'warn' : ''} />
      </div>
      <Panel title="By supplier" action={<CsvButton show={exports} name={name('suppliers')} heads={['Supplier', 'Deliveries', 'Bought', 'Returned', 'Paid', 'Owed now']} rows={d.suppliers.map((s) => [s.name, s.receipts, s.bought, s.returned, s.paid, s.owed])} />}>
        <Grid heads={['Supplier', '#Deliveries', '#Bought', '#Returned', '#Paid', '#Owed now']} rows={d.suppliers.map((s) => [s.name, s.receipts, money(s.bought), money(s.returned), money(s.paid), money(s.owed)])} empty="No purchases in this period." />
      </Panel>
      <Panel title="By product" action={<CsvButton show={exports} name={name('bought')} heads={['Product', 'Quantity', 'Unit', 'Cost']} rows={d.items.map((i) => [i.name, i.qty, Catalog.unitName(i.unit), i.total])} />}>
        <Grid heads={['Product', '#Quantity', '#Cost']} rows={d.items.map((i) => [i.name, `${i.qty} ${Catalog.unitName(i.unit)}`, money(i.total)])} empty="No purchases in this period." />
      </Panel>
      <Panel title="Deliveries and supplier invoices" action={<CsvButton show={exports} name={name('purchases')} heads={['Date', 'Number', 'Supplier', 'Supplier invoice', 'GST', 'Total', 'Paid then']} rows={d.receipts.map((r) => [r.date, r.no, r.supplier, r.invoiceNo, r.tax, r.total, r.paid])} />}>
        <Grid heads={['Date', 'Number', 'Supplier', 'Supplier invoice', '#GST', '#Total', '#Paid then']} rows={d.receipts.map((r) => [fmtDate(r.date), r.no, r.supplier, r.invoiceNo, money(r.tax), money(r.total), money(r.paid)])} empty="No goods received in this period." />
      </Panel>
      <Panel title="Payments to suppliers" action={<CsvButton show={exports} name={name('supplier-payments')} heads={['Date', 'For', 'Supplier', 'Method', 'Reference', 'Amount']} rows={d.payments.map((p) => [p.date, p.ref, p.supplier, p.method, p.journalNo, p.amount])} />}>
        <Grid heads={['Date', 'For', 'Supplier', 'Method', 'Reference', '#Amount']} rows={d.payments.map((p) => [fmtDate(p.date), p.ref || '', p.supplier, p.method, p.journalNo || '', money(p.amount)])} empty="No payments in this period." />
      </Panel>
    </div>
  );
}

export function CreditTab({ exports }: { exports: boolean }) {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['credit'], queryFn: () => api<Owing[]>('GET', '/credit') });
  if (!q.data) return wait(q.error);
  const d = q.data, sum = (f: (o: Owing) => number) => d.reduce((s, o) => s + f(o), 0);
  const inv = d.flatMap((o) => o.invoices.map((i) => ({ ...i, name: o.name }))).sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
  return (
    <div className="stack">
      <div className="grid cols-3">
        <Kpi label="Customers owe you" value={money(sum((o) => o.balance))} icon="customers" sub={`${d.length} customers`} />
        <Kpi label="Overdue" value={money(sum((o) => o.overdue))} icon="clock" tone={sum((o) => o.overdue) ? 'badt' : ''} />
        <Kpi label="Unpaid invoices" value={inv.length} icon="invoices" />
      </div>
      <Panel title="By customer" action={<CsvButton show={exports} name="customer-credit" heads={['Customer', 'Phone', 'Owes', 'Overdue', 'Next due', 'Days late', 'Credit limit']} rows={d.map((o) => [o.name, o.phone, o.balance, o.overdue, o.nextDue, o.daysLate, o.creditLimit || ''])} />}>
        <Grid heads={['Customer', 'Phone', '#Owes', '#Overdue', 'Next due', '#Days late', '#Credit limit']} rows={d.map((o) => [o.name, o.phone || '', money(o.balance), o.overdue ? money(o.overdue) : '', o.nextDue ? fmtDate(o.nextDue) : '', o.daysLate || '', o.creditLimit ? money(o.creditLimit) : 'No limit'])} empty="Nobody owes you anything." />
      </Panel>
      <Panel title="Unpaid invoices" action={<CsvButton show={exports} name="unpaid-invoices" heads={['Invoice', 'Customer', 'Date', 'Due', 'Total', 'Unpaid']} rows={inv.map((i) => [i.invoiceNo, i.name, i.date, i.dueDate, i.total, i.open])} />}>
        <div className="table-wrap"><table>
          <thead><tr><th>Invoice</th><th>Customer</th><th>Date</th><th>Due</th><th className="num">Total</th><th className="num">Unpaid</th></tr></thead>
          <tbody>{inv.length ? inv.map((i) => (
            <tr key={i.saleId} className="clickable" onClick={() => nav(`/invoices/${i.saleId}`)}><td className="mono strong">{i.invoiceNo}</td><td>{i.name}</td><td>{fmtDate(i.date)}</td>
              <td className={i.overdue ? 'bad' : ''}>{i.dueDate ? fmtDate(i.dueDate) : 'No date'}{i.overdue ? ` (${i.daysLate} days late)` : ''}</td><td className="num mono">{money(i.total)}</td><td className="num mono strong">{money(i.open)}</td></tr>
          )) : <tr><td colSpan={6} className="empty-state">No unpaid invoices.</td></tr>}</tbody>
        </table></div>
        <p className="hint">Payments clear the oldest invoice first. Amounts owed from before this system was used are in the customer totals but have no invoice.</p>
      </Panel>
    </div>
  );
}
