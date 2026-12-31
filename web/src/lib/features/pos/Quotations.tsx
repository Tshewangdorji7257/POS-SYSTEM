// Quotations: the list, one quotation as a printable page, and turning it into a sale.
import { FormEvent, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { Kpi } from '../../../components/Kpi';
import { Icon } from '../../../components/Icon';
import { Modal } from '../../../components/Modal';
import { Field } from '../../../components/Field';
import { SearchBox } from '../../../components/SearchBox';
import { StatusPill } from '../../../components/StatusPill';
import { api, ApiFail, newKey } from '../../api';
import { money } from '../../currency';
import { fmtDate } from '../../format';
import { can, sees } from '../../permissions';
import { toCsv, downloadBlob } from '../../csv';
import { dayFrom, todayISO } from '../../time';
import { useInvalidateTenant, type BootstrapPayload } from '../../tenant';
import { useSessionStore } from '../../../store/session';
import { useUiStore } from '../../../store/ui';
import { QuotationModal } from './QuotationModal';
import { emptyPay, PaymentRows } from './saleModals';
import { billTotals, itemColumns, itemRows, PaperView, paperPdf, type Paper } from './paper';
import type { BillDiscount, PaymentLine, PriceLevel } from './pricing';

export interface QuotationItem { id: string; productId: string; name: string; unitId?: string | null; unit: string; unitFactor: number; qty: number; price: number; manual: number; discount: number; taxRate: number; total: number }
export interface Quotation {
  id: string; no: string; customerId?: string | null; customerName: string; custName?: string; custPhone?: string; custAddress?: string; custGst?: string; project: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Expired'; date: string; validUntil: string; priceLevel: PriceLevel; billDiscount?: BillDiscount | null;
  subtotal: number; discount: number; taxable: number; tax: number; charges: number; total: number; notes: string; saleId?: string | null; invoiceNo?: string | null; createdBy: string; items?: QuotationItem[];
}
const loading = <div className="loading-state" role="status"><span className="spin" />Loading…</div>;

export function Quotations() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [st, setSt] = useState('');
  const [open, setOpen] = useState(false);
  const res = useQuery({ queryKey: ['quotations'], queryFn: () => api<Quotation[]>('GET', '/quotations') });
  const list = res.data || [], find = q.trim().toLowerCase();
  const state = (x: Quotation) => (x.saleId ? 'Sold' : x.status);
  const rows = list.filter((x) => (!st || state(x) === st) && (!find || `${x.no} ${x.customerName} ${x.project}`.toLowerCase().includes(find)));
  const of = (s: string) => list.filter((x) => state(x) === s), sum = (l: Quotation[]) => money(l.reduce((a, x) => a + x.total, 0));
  return (
    <div className="stack">
      <div className="grid cols-3">
        <Kpi label="Waiting for an answer" value={of('Pending').length} icon="clock" sub={sum(of('Pending'))} />
        <Kpi label="Approved, not sold yet" value={of('Approved').length} icon="check" sub={sum(of('Approved'))} />
        <Kpi label="Turned into sales" value={of('Sold').length} icon="invoices" sub={sum(of('Sold'))} />
      </div>
      <div>
        <div className="toolbar">
          <SearchBox placeholder="Number, customer or project" ariaLabel="Search quotations" value={q} onChange={setQ} />
          <select aria-label="Status" value={st} onChange={(e) => setSt(e.target.value)}><option value="">All statuses</option>{['Pending', 'Approved', 'Sold', 'Rejected', 'Expired'].map((s) => <option key={s} value={s}>{s}</option>)}</select>
          <span className="spacer" />
          {can(tenant, 'export') ? <button className="btn outline" disabled={!rows.length} onClick={() => downloadBlob(toCsv(['Number', 'Date', 'Customer', 'Project', 'Valid until', 'Status', 'Invoice', 'GST', 'Total'],
            rows.map((x) => [x.no, x.date, x.customerName, x.project, x.validUntil, state(x), x.invoiceNo || '', x.tax, x.total])), 'quotations.csv')}><Icon name="download" />CSV</button> : null}
          <button className="btn primary" onClick={() => setOpen(true)}><Icon name="plus" />New quotation</button>
        </div>
        {res.isError ? <div className="panel empty-state">{(res.error as Error).message}</div> : !res.data ? loading : (
          <div className="table-wrap"><table>
            <thead><tr><th>Number</th><th>Date</th><th>Customer</th><th>Project</th><th>Valid until</th><th>Status</th><th>Invoice</th><th className="num">Total</th></tr></thead>
            <tbody>{rows.length ? rows.map((x) => (
              <tr key={x.id} className="clickable" tabIndex={0} onClick={() => nav(`/quotations/${x.id}`)} onKeyDown={(e) => { if (e.key === 'Enter') nav(`/quotations/${x.id}`); }}>
                <td className="mono strong">{x.no}</td><td className="nowrap">{fmtDate(x.date)}</td><td>{x.customerName}</td><td className="dim">{x.project}</td><td className="nowrap">{fmtDate(x.validUntil)}</td>
                <td><StatusPill status={x.status} /></td><td className="mono">{x.invoiceNo || ''}</td><td className="num mono strong">{money(x.total)}</td>
              </tr>
            )) : <tr><td colSpan={8} className="empty-state">{list.length ? 'No quotation matches.' : 'No quotations yet.'}</td></tr>}</tbody>
          </table></div>
        )}
      </div>
      {open ? <QuotationModal tenant={tenant} old={null} onClose={() => setOpen(false)} onSaved={(id) => nav(`/quotations/${id}`)} /> : null}
    </div>
  );
}

const paperOf = (q: Quotation): Paper => ({
  title: 'QUOTATION', no: q.no, status: q.status,
  to: [q.customerName, q.custAddress || '', q.custPhone || '', q.custGst ? `GST / TPN No: ${q.custGst}` : ''],
  meta: [['Date', fmtDate(q.date)], ['Valid until', fmtDate(q.validUntil)], ['Project', q.project], ['Prepared by', q.createdBy]],
  columns: itemColumns, rows: itemRows(q.items || []), totals: billTotals(q), notes: q.notes, sign: 'Accepted by the customer',
});

export function QuotationPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const nav = useNavigate();
  const [edit, setEdit] = useState(false);
  const [sell, setSell] = useState(false);
  const res = useQuery({ queryKey: ['quotation', id], queryFn: () => api<Quotation>('GET', `/quotations/${encodeURIComponent(id)}`) });
  const mark = useMutation({
    mutationFn: (status: string) => api('POST', `/quotations/${id}/status`, { status }),
    onSuccess: (_d, s) => { toast(`Quotation marked ${s.toLowerCase()}.`); invalidate(); },
    onError: (e: Error) => { toast(e.message); invalidate(); },
  });
  if (res.isError) return <div className="empty-state">{(res.error as Error).message}</div>;
  if (!res.data) return loading;
  const q = res.data, paper = paperOf(q), to = (s: string) => mark.mutate(s);
  return (
    <>
      <div className="row wrap receipt-actions">
        <button className="btn outline" onClick={() => nav('/quotations')}>All quotations</button>
        <button className="btn outline" onClick={() => window.print()}><Icon name="print" />Print</button>
        <button className="btn outline" onClick={() => { paperPdf(paper, tenant).catch(() => toast('Could not make the PDF. Use Print instead.')); }}><Icon name="download" />PDF</button>
        {q.saleId ? <button className="btn primary" onClick={() => nav(`/invoices/${q.saleId}`)}>Open {q.invoiceNo}</button> : (
          <>
            {q.status !== 'Approved' ? <button className="btn outline" onClick={() => setEdit(true)}><Icon name="edit" />Edit</button> : null}
            {q.status === 'Pending' ? <button className="btn outline danger" disabled={mark.isPending} onClick={() => to('Rejected')}>Reject</button> : null}
            {q.status === 'Pending' ? <button className="btn primary" disabled={mark.isPending} onClick={() => to('Approved')}>Approve</button> : null}
            {q.status === 'Approved' || q.status === 'Rejected' ? <button className="btn outline" disabled={mark.isPending} onClick={() => to('Pending')}>Back to pending</button> : null}
            {q.status === 'Approved' && sees(tenant, employee, 'pos') ? <button className="btn primary" onClick={() => setSell(true)}><Icon name="pos" />Turn into a sale</button> : null}
          </>
        )}
      </div>
      <PaperView paper={paper} tenant={tenant} />
      {edit ? <QuotationModal tenant={tenant} old={q} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} /> : null}
      {sell ? <SellModal q={q} onClose={() => setSell(false)} onDone={(sid) => nav(`/invoices/${sid}`)} /> : null}
    </>
  );
}

function SellModal({ q, onClose, onDone }: { q: Quotation; onClose: () => void; onDone: (saleId: string) => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const key = useRef(newKey());
  const [rows, setRows] = useState<PaymentLine[]>([emptyPay('Cash', q.total)]);
  const [due, setDue] = useState(dayFrom(todayISO(), 30));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const credit = rows.some((p) => p.method === 'Credit' && p.amount > 0);
  async function submit(e: FormEvent) {
    e.preventDefault(); if (busy) return; setBusy(true); setError('');
    try {
      const r = await api<{ sale: { id: string; invoiceNo: string }; warnings?: string[] }>('POST', `/quotations/${q.id}/convert`, { key: key.current, payments: rows.filter((p) => p.amount > 0), dueDate: credit ? due : null });
      invalidate(); toast(`${r.sale.invoiceNo} saved.${(r.warnings || []).length ? ' ' + r.warnings!.join(' ') : ''}`); onDone(r.sale.id);
    } catch (x) { setError(x instanceof ApiFail ? x.message : 'Could not save.'); setBusy(false); }
  }
  return (
    <Modal title={`Sell ${q.no}`} wide onClose={onClose} error={error}
      footer={<><button className="btn outline" onClick={onClose}>Cancel</button><button type="submit" form="qs-form" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save the sale'}</button></>}>
      <form id="qs-form" onSubmit={submit} autoComplete="off">
        <p>{q.customerName}: <b className="mono">{money(q.total)}</b>. The quoted prices are used, and the goods leave stock now.</p>
        <PaymentRows rows={rows} total={q.total} hasCustomer={!!q.customerId} onChange={setRows} />
        {credit ? <Field label="Credit due on" htmlFor="qs-due"><input id="qs-due" type="date" min={todayISO()} value={due} onChange={(e) => setDue(e.target.value)} /></Field> : null}
      </form>
    </Modal>
  );
}
