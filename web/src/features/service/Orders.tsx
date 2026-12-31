// Ports js/services.js:SCREENS.orders (8-11) + helpers. Kitchen board with a
// lane per status, auto-refresh every 15s. Print opens a KOT modal.

import { useEffect } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { api } from '../../lib/api';
import { Catalog } from '../../lib/shared';
import { sees } from '../../lib/permissions';
import { useSessionStore } from '../../store/session';
import { useUiStore } from '../../store/ui';
import { useInvalidateTenant } from '../../lib/tenant';
import type { BootstrapPayload } from '../../lib/tenant';

interface OrderItem {
  qty: number; name: string; modifiers?: Array<{ option: string }>; note?: string;
}
interface Order {
  id: string; orderNo: string; orderType: string; table?: string;
  status: string; billed?: boolean; createdAt: string; updatedAt: string;
  createdBy: string; items: OrderItem[]; note?: string; address?: string;
}

const NEXT_STEP: Record<string, [string, string]> = {
  New: ['Accepted', 'Accept'],
  Accepted: ['Preparing', 'Start cooking'],
  Preparing: ['Ready', 'Ready'],
  Ready: ['Served', 'Served'],
};

function waited(iso: string): string {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
function when(iso: string): string {
  if (!iso) return '';
  const d = new Date(Date.parse(iso) + 6 * 3600e3).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`;
}

function done(o: Order) { return o.status === 'Served' || o.status === 'Cancelled'; }

export function Orders() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const employee = useSessionStore((s) => s.employee);
  const [printing, setPrinting] = useState<Order | null>(null);

  const orders = (tenant.orders as Order[]) || [];
  const now = Date.now();
  const show = (o: Order) => !(
    done(o) && (o.billed || o.status === 'Cancelled') && now - Date.parse(o.updatedAt) > 12 * 3600e3
  );
  const live = orders.filter(show);

  // Auto-refresh every 15s when the tab is visible and no input is focused.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.hidden) return;
      const ae = document.activeElement;
      if (ae && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName)) return;
      invalidate();
    }, 15_000);
    return () => clearInterval(id);
  }, [invalidate]);
  void qc;

  const setStatus = useMutation({
    mutationFn: (v: { id: string; status: string }) =>
      api('POST', `/orders/${v.id}/status`, { status: v.status }),
    onSuccess: (_d, v) => { toast(`Order ${v.status.toLowerCase()}.`); invalidate(); },
    onError: (e: Error) => toast(e.message),
  });

  function cancel(o: Order) {
    if (confirm(`Cancel ${o.orderNo}?`)) setStatus.mutate({ id: o.id, status: 'Cancelled' });
  }

  return (
    <>
      <div className="toolbar">
        <span className="hint">Updates by itself every 15 seconds.</span>
        <span className="spacer" />
        {sees(tenant, employee, 'pos') ? (
          <button className="btn primary" onClick={() => navigate('/pos')}><Icon name="plus" />New order</button>
        ) : null}
      </div>
      <div className="board">
        {Catalog.ORDER_STATUSES.map((st) => {
          const x = live
            .filter((o) => o.status === st)
            .sort((a, b) => done(a)
              ? b.updatedAt.localeCompare(a.updatedAt)
              : a.createdAt.localeCompare(b.createdAt));
          return (
            <section key={st} className="lane">
              <header>
                <span className={`lane-dot s-${st}`} />
                {st}
                <span className="count">{x.length}</span>
              </header>
              {x.length ? x.map((o) => (
                <article key={o.id} className="ticket">
                  <div className="row between">
                    <b className="mono">{o.orderNo}</b>
                    <small>{done(o) ? when(o.updatedAt) : waited(o.createdAt)}</small>
                  </div>
                  <div className="ticket-type">
                    {o.orderType}
                    {o.table ? ` · Table ${o.table}` : ''}
                    {o.billed ? <> · <span className="goodc">Paid</span></> : null}
                  </div>
                  <ul>
                    {o.items.map((i, k) => (
                      <li key={k}>
                        <b className="mono">{i.qty}×</b> {i.name}
                        {(i.modifiers?.length || i.note) ? (
                          <small>{[...(i.modifiers || []).map((m) => m.option), i.note].filter(Boolean).join(', ')}</small>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  {o.note ? <div className="ticket-note">{o.note}</div> : null}
                  {o.address ? <div className="ticket-note">Deliver to: {o.address}</div> : null}
                  <div className="ticket-actions">
                    {NEXT_STEP[o.status] ? (
                      <button className="btn sm primary"
                        onClick={() => setStatus.mutate({ id: o.id, status: NEXT_STEP[o.status][0] })}>
                        {NEXT_STEP[o.status][1]}
                      </button>
                    ) : null}
                    {!o.billed && o.status !== 'Cancelled' && sees(tenant, employee, 'pos') ? (
                      <button className="btn sm outline" onClick={() => navigate(`/pos?order=${o.id}`)}>Bill</button>
                    ) : null}
                    <button className="btn sm ghost" onClick={() => setPrinting(o)}>Print</button>
                    {['New', 'Accepted'].includes(o.status) && !o.billed ? (
                      <button className="btn sm ghost danger" onClick={() => cancel(o)}>Cancel</button>
                    ) : null}
                  </div>
                </article>
              )) : <div className="lane-empty">No orders</div>}
            </section>
          );
        })}
      </div>

      {printing ? (
        <Modal title={printing.orderNo} onClose={() => setPrinting(null)}
          footer={<button type="button" className="btn primary" onClick={() => window.print()}>
            <Icon name="print" />Print
          </button>}>
          <div id="print-area">
            <div className="receipt kot-print">
              <h3>{printing.orderNo}</h3>
              <div className="center">
                <b>{printing.orderType}{printing.table ? `, table ${printing.table}` : ''}</b>
              </div>
              <div className="center">{when(printing.createdAt)} · {printing.createdBy}</div>
              <hr />
              <ul>
                {printing.items.map((i, k) => (
                  <li key={k}>
                    <b className="mono">{i.qty}×</b> {i.name}
                    {(i.modifiers?.length || i.note) ? (
                      <small>{[...(i.modifiers || []).map((m) => m.option), i.note].filter(Boolean).join(', ')}</small>
                    ) : null}
                  </li>
                ))}
              </ul>
              {printing.note ? <><hr /><b>{printing.note}</b></> : null}
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
