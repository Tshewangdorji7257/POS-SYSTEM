// Receipt screen: fetched at /invoices/:id. DOM matches script.js:519 receiptHTML
// so style.css's `@media print` rules apply unchanged — only `#print-area`
// prints. The sale's math comes straight from the server, so this view never
// reprices; it just lays the numbers out.

import { useQuery } from '@tanstack/react-query';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { api } from '../../lib/api';
import { brandLogo } from '../../lib/shared';
import { money } from '../../lib/currency';
import { fmtDate } from '../../lib/format';
import { sees, can } from '../../lib/permissions';
import { useSessionStore } from '../../store/session';
import type { BootstrapPayload } from '../../lib/tenant';

interface SaleItem { name: string; qty: number; price: number; total: number; taxRate?: number; taxable?: number; tax?: number; note?: string; modifiers?: Array<{ option: string }>; serials?: string[] }
interface SalePayment { method: string; amount: number; bankName?: string; journalNo?: string; cashReceived?: number }
interface Sale {
  id: string;
  invoiceNo: string;
  date: string;
  time: string;
  cashier: string;
  customerId?: string;
  orderType?: string;
  tableNo?: string;
  items: SaleItem[];
  subtotal: number;
  discount: number;
  taxable: number;
  tax: number;
  charges?: number;
  total: number;
  status: string;
  payments: SalePayment[];
  credit?: number;
  billAdjust?: { custType?: string; tierPct?: number; tierAmt?: number; manualType?: string; manualValue?: number; manualAmt?: number };
}

interface GstRow { rate: number; taxable: number; tax: number }
function gstBreakdown(items: SaleItem[]): GstRow[] {
  const byRate = new Map<number, GstRow>();
  for (const i of items) {
    const rate = Number(i.taxRate || 0);
    const row = byRate.get(rate) || { rate, taxable: 0, tax: 0 };
    row.taxable += Number(i.taxable || 0);
    row.tax += Number(i.tax || 0);
    byRate.set(rate, row);
  }
  return [...byRate.values()].sort((a, b) => a.rate - b.rate).map((r) => ({
    rate: r.rate, taxable: Math.round(r.taxable * 100) / 100, tax: Math.round(r.tax * 100) / 100,
  }));
}

export function Receipt() {
  const { id = '' } = useParams<{ id: string }>();
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const nav = useNavigate();

  const q = useQuery({
    queryKey: ['sale', id],
    queryFn: () => api<Sale>('GET', `/sales/${encodeURIComponent(id)}`),
    enabled: !!id,
    staleTime: 30_000,
  });

  if (q.isLoading) return <div className="panel loading-state" role="status"><span className="spin" />Loading…</div>;
  if (q.isError) return <div className="empty-state">{(q.error as Error).message}</div>;
  if (!q.data) return null;

  const tx = q.data;
  const biz = tenant.business as unknown as { name: string; address?: string; phone?: string; email?: string; gstNo?: string; logo?: string };
  const customers = (tenant.customers as unknown as Array<{ id: string; name: string; phone?: string; gstId?: string }>) || [];
  const cust = customers.find((c) => c.id === tx.customerId);
  const settings = (tenant as unknown as { settings: { gstRegistered?: boolean; receiptNote?: string } }).settings;
  const payments: SalePayment[] = tx.payments && tx.payments.length ? tx.payments : [];
  const logo = biz.logo || brandLogo();
  const ba = tx.billAdjust || {};
  const itemDisc = Math.round(((tx.discount || 0) - (ba.tierAmt || 0) - (ba.manualAmt || 0)) * 100) / 100;
  const isTaxInvoice = tx.tax > 0 || settings.gstRegistered !== false;
  const customerName = cust ? cust.name : 'Walk-in customer';

  return (
    <>
      <div className="row wrap receipt-actions">
        <button className="btn outline" onClick={() => window.print()}>
          <Icon name="print" />Print
        </button>
        {sees(tenant, employee, 'invoices') ? (
          <button className="btn outline" onClick={() => nav('/invoices')}>Sales history</button>
        ) : null}
        {tx.status === 'Completed' && sees(tenant, employee, 'invoices') && can(tenant, 'void') ? (
          <button className="btn outline danger" onClick={() => alert('Void lands with Phase 7 (finance).')}>Void</button>
        ) : null}
        {sees(tenant, employee, 'pos') ? (
          <button className="btn primary" onClick={() => nav('/pos')}>New sale</button>
        ) : null}
      </div>

      <div id="print-area">
        <div className="receipt">
          {logo ? <img className="logo" src={logo} alt="logo" /> : null}
          <h3>{biz.name}</h3>
          <div className="center">{biz.address || ''}</div>
          <div className="center">{biz.phone || ''}{biz.email ? ' · ' + biz.email : ''}</div>
          <div className="center">GST / TPN No: <b>{biz.gstNo || '—'}</b></div>
          <div className="inv-title">{isTaxInvoice ? 'TAX INVOICE' : 'RECEIPT'}</div>
          {tx.status !== 'Completed' ? <div className="center"><b>{tx.status.toUpperCase()}</b></div> : null}
          <hr />
          <div>Invoice: <b>{tx.invoiceNo}</b></div>
          <div>Date: {fmtDate(tx.date)} {tx.time}</div>
          <div>Cashier: {tx.cashier}</div>
          <div>Customer: {customerName}{cust?.phone && cust.phone !== '—' ? ' · ' + cust.phone : ''}</div>
          {cust?.gstId ? <div>Customer GST/TPN: {cust.gstId}</div> : null}
          {tx.orderType ? <div>Order: {tx.orderType}{tx.tableNo ? ' — Table ' + tx.tableNo : ''}</div> : null}
          <hr />
          <table style={{ width: '100%' }}>
            <thead>
              <tr><th style={{ textAlign: 'left' }}>Item</th><th>Qty</th><th>Price</th><th>GST</th><th>Total</th></tr>
            </thead>
            <tbody>
              {tx.items.map((i, k) => {
                const extras = [
                  ...(i.modifiers || []).map((m) => m.option),
                  ...(i.serials || []),
                  i.note,
                ].filter(Boolean) as string[];
                return (
                  <tr key={k}>
                    <td>
                      {i.name}
                      {extras.length ? <><br /><small>{extras.join(', ')}</small></> : null}
                    </td>
                    <td style={{ textAlign: 'center' }}>{i.qty}</td>
                    <td style={{ textAlign: 'right' }}>{money(i.price)}</td>
                    <td style={{ textAlign: 'center' }}>{Number(i.taxRate || 0)}%</td>
                    <td style={{ textAlign: 'right' }}>{money(i.total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <hr />
          <div className="row between"><span>Subtotal</span><span>{money(tx.subtotal || 0)}</span></div>
          {itemDisc > 0 ? <div className="row between"><span>Item discounts</span><span>− {money(itemDisc)}</span></div> : null}
          {ba.tierAmt && ba.tierAmt > 0 ? (
            <div className="row between"><span>{ba.custType} pricing ({ba.tierPct}%)</span><span>− {money(ba.tierAmt)}</span></div>
          ) : null}
          {ba.manualAmt && ba.manualAmt > 0 ? (
            <div className="row between">
              <span>Discount{ba.manualType === 'percent' ? ' (' + ba.manualValue + '%)' : ''}</span>
              <span>− {money(ba.manualAmt)}</span>
            </div>
          ) : null}
          <div className="row between"><span>Taxable amount</span><span>{money(tx.taxable)}</span></div>
          {gstBreakdown(tx.items).map((g) => (
            <div key={g.rate} className="row between"><span>GST @ {g.rate}%</span><span>{money(g.tax)}</span></div>
          ))}
          {tx.charges ? <div className="row between"><span>Charges</span><span>{money(tx.charges)}</span></div> : null}
          <div className="row between" style={{ fontWeight: 700, fontSize: '13.5px' }}>
            <span>Grand total</span><span>{money(tx.total)}</span>
          </div>
          <hr />
          {payments.map((p, k) => (
            <div key={k}>
              <div className="row between">
                <span>{p.method}{p.bankName ? ' — ' + p.bankName : ''}</span>
                <span>{money(p.amount)}</span>
              </div>
              {p.journalNo ? (
                <div style={{ fontSize: '10.5px', color: '#888' }}>Ref: {p.journalNo}</div>
              ) : null}
              {p.cashReceived && Number(p.cashReceived) > p.amount ? (
                <>
                  <div className="row between" style={{ fontSize: '11px', color: '#888' }}>
                    <span>Cash received</span><span>{money(Number(p.cashReceived))}</span>
                  </div>
                  <div className="row between" style={{ fontSize: '11px', color: '#888' }}>
                    <span>Change</span><span>{money(Number(p.cashReceived) - p.amount)}</span>
                  </div>
                </>
              ) : null}
            </div>
          ))}
          {tx.credit ? (
            <div className="row between" style={{ fontWeight: 700, color: '#B3452C' }}>
              <span>Outstanding (credit)</span><span>{money(tx.credit)}</span>
            </div>
          ) : null}
          <hr />
          <div className="center" style={{ marginTop: 8 }}>
            {settings.receiptNote || 'Thank you. Please come again.'}
          </div>
          <div className="center" style={{ marginTop: 8, fontSize: 10, color: '#888' }}>
            Powered by Yuevaan Consultancy · Thimphu, Bhutan
          </div>
        </div>
      </div>
    </>
  );
}
