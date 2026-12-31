// Ports js/stock.js:SCREENS.purchases (118-125). Three tabs: orders, receipts,
// returns. One /purchasing fetch feeds all three. The four modals that back
// New order / Edit / Receive / Supplier return / Print live in PurchaseModals.

import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Tabs } from '../../../components/Tabs';
import { Icon } from '../../../components/Icon';
import { StatusPill } from '../../../components/StatusPill';
import { api } from '../../api';
import { money } from '../../currency';
import { fmtDate } from '../../format';
import { Catalog } from '../../shared';
import { todayISO } from '../../time';
import { can, sees } from '../../permissions';
import { useSessionStore } from '../../../store/session';
import { useUiStore } from '../../../store/ui';
import { useNavigate } from 'react-router-dom';
import { PoModal, GoodsModal, SupplierReturnModal, PrintPoModal } from './PurchaseModals';
import type { PoOrder } from './PurchaseModals';
import type { BootstrapPayload } from '../../tenant';

const amount = (i: { qty: number; name: string; unit?: string }) => `${i.qty} ${i.unit && i.unit !== 'pc' ? Catalog.unitName(i.unit) + ' ' : ''}× ${i.name}`;
type PuTab = 'orders' | 'receipts' | 'returns';

interface Receipt { no: string; date: string; supplierId: string; invoiceNo: string; items: Array<{ qty: number; name: string; unit?: string }>; tax: number; total: number; paid: number }
interface Return { no: string; date: string; supplierId: string; items: Array<{ qty: number; name: string; unit?: string }>; reason: string; amount: number }
interface Supplier { id: string; name: string; active?: boolean | 0 | 1 }
interface PurchasingResponse { orders: PoOrder[]; receipts: Receipt[]; returns: Return[] }

export function Purchases() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const toast = useUiStore((s) => s.showToast);
  const nav = useNavigate();
  const qc = useQueryClient();
  const suppliers = (tenant.suppliers as unknown as Supplier[]) || [];
  const [tab, setTab] = useState<PuTab>('orders');
  const [poModal, setPoModal] = useState<{ order: PoOrder | null } | null>(null);
  const [goodsModal, setGoodsModal] = useState<{ order: PoOrder | null } | null>(null);
  const [returnOpen, setReturnOpen] = useState(false);
  const [printing, setPrinting] = useState<PoOrder | null>(null);

  function needSupplier(): boolean {
    if (suppliers.length) return true;
    toast('Add a supplier first.');
    if (sees(tenant, employee, 'suppliers')) nav('/suppliers');
    return false;
  }

  const q = useQuery({
    queryKey: ['purchasing'],
    queryFn: () => api<PurchasingResponse>('GET', '/purchasing'),
    staleTime: 30_000,
  });

  const statusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api('POST', `/purchase-orders/${id}/status`, { status }),
    onSuccess: (_d, v) => {
      toast(`${v.status} updated.`);
      qc.invalidateQueries({ queryKey: ['purchasing'] });
    },
    onError: (e: Error) => toast(e.message),
  });

  const supName = (id: string) => suppliers.find((s) => s.id === id)?.name || '';
  const edit = can(tenant, 'adjustStock');

  const tabs = [
    { key: 'orders' as PuTab, label: 'Purchase orders' },
    { key: 'receipts' as PuTab, label: 'Goods received' },
    { key: 'returns' as PuTab, label: 'Returns to suppliers' },
  ];

  return (
    <>
      <div className="tabbar">
        <Tabs<PuTab> tabs={tabs} active={tab} onChange={setTab} />
        <span className="spacer" />
        {edit ? (
          <button className="btn outline" onClick={() => { if (needSupplier()) setReturnOpen(true); }}>Return goods</button>
        ) : null}
        <button className="btn outline" onClick={() => { if (needSupplier()) setGoodsModal({ order: null }); }}>
          <Icon name="inventory" />Receive goods
        </button>
        <button className="btn primary" onClick={() => { if (needSupplier()) setPoModal({ order: null }); }}>
          <Icon name="plus" />New order
        </button>
      </div>

      {!q.data ? <div className="loading-state" role="status"><span className="spin" />Loading…</div> : (
        tab === 'orders' ? (
          <OrdersTable
            orders={q.data.orders}
            supName={supName}
            today={todayISO()}
            onStatus={(id, status) => statusMut.mutate({ id, status })}
            onPrint={(o) => setPrinting(o)}
            onEdit={(o) => setPoModal({ order: o })}
            onReceive={(o) => setGoodsModal({ order: o })}
          />
        ) : tab === 'receipts' ? (
          <ReceiptsTable receipts={q.data.receipts} supName={supName} />
        ) : (
          <ReturnsTable returns={q.data.returns} supName={supName} />
        )
      )}
      {poModal ? <PoModal tenant={tenant} order={poModal.order} onClose={() => { setPoModal(null); qc.invalidateQueries({ queryKey: ['purchasing'] }); }} /> : null}
      {goodsModal ? <GoodsModal tenant={tenant} order={goodsModal.order} onClose={() => { setGoodsModal(null); qc.invalidateQueries({ queryKey: ['purchasing'] }); }} /> : null}
      {returnOpen ? <SupplierReturnModal tenant={tenant} onClose={() => { setReturnOpen(false); qc.invalidateQueries({ queryKey: ['purchasing'] }); }} /> : null}
      {printing ? <PrintPoModal tenant={tenant} order={printing} onClose={() => setPrinting(null)} /> : null}
    </>
  );
}

function OrdersTable({
  orders, supName, today, onStatus, onPrint, onEdit, onReceive,
}: {
  orders: PoOrder[];
  supName: (id: string) => string;
  today: string;
  onStatus: (id: string, status: string) => void;
  onPrint: (o: PoOrder) => void;
  onEdit: (o: PoOrder) => void;
  onReceive: (o: PoOrder) => void;
}) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Number</th><th>Date</th><th>Supplier</th><th>Items</th><th>Expected</th><th>Status</th><th className="num">Total</th><th /></tr>
        </thead>
        <tbody>
          {orders.length ? orders.map((o) => {
            const late = o.expected && o.expected < today && ['Ordered', 'Part received'].includes(o.status);
            return (
              <tr key={o.id}>
                <td className="mono strong">{o.no}</td>
                <td className="nowrap">{fmtDate(o.createdAt)}</td>
                <td>{supName(o.supplierId)}</td>
                <td className="dim">{o.items.map((i) => `${i.received ? `${i.received}/` : ''}${amount(i)}`).join(', ')}</td>
                <td className={`nowrap ${late ? 'bad' : ''}`}>{o.expected ? fmtDate(o.expected) : ''}</td>
                <td><StatusPill status={o.status} /></td>
                <td className="num mono strong">{money(o.total)}</td>
                <td>
                  <span className="actions">
                    {o.status === 'Draft' ? (
                      <>
                        <button className="btn sm outline" onClick={() => onEdit(o)}>Edit</button>
                        <button className="btn sm primary" onClick={() => onStatus(o.id, 'Ordered')}>Mark ordered</button>
                        <button className="btn sm ghost danger" onClick={() => onStatus(o.id, 'Cancelled')}>Cancel</button>
                      </>
                    ) : null}
                    {['Ordered', 'Part received'].includes(o.status) ? (
                      <>
                        <button className="btn sm primary" onClick={() => onReceive(o)}>Receive</button>
                        <button className="btn sm outline" onClick={() => onPrint(o)}>Print</button>
                        {o.status === 'Ordered'
                          ? <button className="btn sm ghost danger" onClick={() => onStatus(o.id, 'Cancelled')}>Cancel</button>
                          : <button className="btn sm ghost" onClick={() => onStatus(o.id, 'Closed')}>Close</button>}
                      </>
                    ) : null}
                  </span>
                </td>
              </tr>
            );
          }) : <tr><td colSpan={8} className="empty-state">No purchase orders yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function ReceiptsTable({ receipts, supName }: { receipts: Receipt[]; supName: (id: string) => string }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Number</th><th>Date</th><th>Supplier</th><th>Supplier invoice</th><th>Goods</th><th className="num">GST</th><th className="num">Total</th><th className="num">Paid then</th></tr>
        </thead>
        <tbody>
          {receipts.length ? receipts.map((r) => (
            <tr key={r.no}>
              <td className="mono strong">{r.no}</td>
              <td className="nowrap">{fmtDate(r.date)}</td>
              <td>{supName(r.supplierId)}</td>
              <td className="mono">{r.invoiceNo}</td>
              <td className="dim">{r.items.map(amount).join(', ')}</td>
              <td className="num mono">{money(r.tax)}</td>
              <td className="num mono strong">{money(r.total)}</td>
              <td className="num mono">{money(r.paid)}</td>
            </tr>
          )) : <tr><td colSpan={8} className="empty-state">No goods received yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function ReturnsTable({ returns, supName }: { returns: Return[]; supName: (id: string) => string }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Number</th><th>Date</th><th>Supplier</th><th>Goods</th><th>Reason</th><th className="num">Value</th></tr>
        </thead>
        <tbody>
          {returns.length ? returns.map((r) => (
            <tr key={r.no}>
              <td className="mono strong">{r.no}</td>
              <td className="nowrap">{fmtDate(r.date)}</td>
              <td>{supName(r.supplierId)}</td>
              <td className="dim">{r.items.map(amount).join(', ')}</td>
              <td>{r.reason}</td>
              <td className="num mono strong">{money(r.amount)}</td>
            </tr>
          )) : <tr><td colSpan={6} className="empty-state">Nothing returned to suppliers yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
