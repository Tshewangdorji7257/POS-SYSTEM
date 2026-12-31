// A customer's account: what is open and when it is due, and every charge and payment in a period.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '../../../components/Modal';
import { Icon } from '../../../components/Icon';
import { RangeBar, initialRange, type Range } from '../../../components/RangeBar';
import { api } from '../../api';
import { money } from '../../currency';
import { fmtDate } from '../../format';
import { toCsv, downloadBlob } from '../../csv';
import { can } from '../../permissions';
import type { BootstrapPayload } from '../../tenant';
import { useUiStore } from '../../../store/ui';
import { PaperView, paperPdf, type Paper } from '../pos/paper';

export interface OpenInvoice { saleId: string; invoiceNo: string; date: string; dueDate: string | null; total: number; open: number; overdue: boolean; daysLate: number }
export interface Owing { id: string; name: string; phone?: string; balance: number; creditLimit: number; overdue: number; nextDue: string | null; daysLate: number; invoices: OpenInvoice[] }
interface StatementData {
  customer: { name: string; phone?: string; address?: string; gstId?: string };
  from: string; to: string; opening: number; charged: number; paid: number; closing: number; open: OpenInvoice[];
  entries: Array<{ date: string; what: string; ref?: string; dueDate?: string | null; charged: number; paid: number; balance: number }>;
}

export function StatementModal({ tenant, customer, onClose }: { tenant: BootstrapPayload; customer: { id: string; name: string }; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const [range, setRange] = useState<Range>(() => initialRange('month'));
  const url = `/customers/${customer.id}/statement?from=${range.from}&to=${range.to}`;
  const q = useQuery({ queryKey: ['statement', url], queryFn: () => api<StatementData>('GET', url) });
  const d = q.data;
  const paper: Paper | null = d ? {
    title: 'STATEMENT', no: `${fmtDate(d.from)} to ${fmtDate(d.to)}`,
    to: [d.customer.name, d.customer.address || '', d.customer.phone || '', d.customer.gstId ? `GST / TPN No: ${d.customer.gstId}` : ''],
    meta: [['Owed before', money(d.opening)], ['Owed at the end', money(d.closing)]],
    columns: [{ label: 'Date', w: 13 }, { label: 'What', w: 25 }, { label: 'Reference', w: 20 }, { label: 'Due', w: 12 }, { label: 'Charged', w: 15, num: true }, { label: 'Paid', w: 15, num: true }, { label: 'Balance', w: 16, num: true }],
    rows: d.entries.map((e) => [fmtDate(e.date), e.what, e.ref || '', e.dueDate ? fmtDate(e.dueDate) : '', e.charged ? money(e.charged) : '', e.paid ? money(e.paid) : '', money(e.balance)]),
    totals: [['Owed before', money(d.opening)], ['Charged', money(d.charged)], ['Paid or returned', `- ${money(d.paid)}`], ['Balance', money(d.closing), true]],
    notes: d.open.length ? `Unpaid now: ${d.open.map((i) => `${i.invoiceNo} ${money(i.open)}${i.dueDate ? ` due ${fmtDate(i.dueDate)}${i.overdue ? ' (overdue)' : ''}` : ''}`).join('; ')}.` : '',
  } : null;
  return (
    <Modal title={`Statement: ${customer.name}`} wide onClose={onClose}
      footer={<>
        <button className="btn outline" onClick={onClose}>Close</button>
        {d && can(tenant, 'export') ? <button className="btn outline" onClick={() => downloadBlob(toCsv(['Date', 'What', 'Reference', 'Due', 'Charged', 'Paid', 'Balance'], d.entries.map((e) => [e.date, e.what, e.ref, e.dueDate, e.charged, e.paid, e.balance])), `statement-${range.from}-to-${range.to}.csv`)}><Icon name="download" />CSV</button> : null}
        <button className="btn outline" disabled={!paper} onClick={() => { paperPdf({ ...paper!, no: `statement ${customer.name}` }, tenant).catch(() => toast('Could not make the PDF. Use Print instead.')); }}><Icon name="download" />PDF</button>
        <button className="btn primary" disabled={!paper} onClick={() => window.print()}><Icon name="print" />Print</button>
      </>}>
      <RangeBar kinds={['month', 'lastmonth', 'year']} value={range} onChange={setRange} />
      {q.isError ? <div className="empty-state">{(q.error as Error).message}</div> : paper ? <PaperView paper={paper} tenant={tenant} /> : <div className="loading-state" role="status"><span className="spin" />Loading…</div>}
    </Modal>
  );
}
