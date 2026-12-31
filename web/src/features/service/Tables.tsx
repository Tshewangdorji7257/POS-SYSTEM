// Ports js/services.js:SCREENS.tables (17-20) + openTable + moveOrder.
// The waiter ordering flow (waiterOrder, 23-31) belongs with the POS screen
// and is deferred.

import { useMemo, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Icon } from '../../components/Icon';
import { FormModal } from '../../components/FormModal';
import { Field } from '../../components/Field';
import { StatusPill } from '../../components/StatusPill';
import { api } from '../../lib/api';
import { money } from '../../lib/currency';
import { isAdmin, sees } from '../../lib/permissions';
import { useSessionStore } from '../../store/session';
import { useUiStore } from '../../store/ui';
import { useInvalidateTenant } from '../../lib/tenant';
import type { BootstrapPayload } from '../../lib/tenant';

interface Table {
  id: string; name: string; area?: string; seats: number; active: boolean;
}
interface OrderMod { groupId: string; option: string }
interface OrderLine { productId: string; qty: number; billedQty?: number; modifiers?: OrderMod[] }
interface Order {
  id: string; orderNo: string; status: string; billed?: boolean;
  tableId?: string; table?: string; items: OrderLine[];
}
interface Product { id: string; sellPrice: number }
interface ModifierGroup { id: string; options: Array<{ name: string; price: number }> }

function round2(n: number) { return Math.round(Number((Number(n) * 100).toPrecision(12))) / 100; }

function waited(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function Tables() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const navigate = useNavigate();
  const employee = useSessionStore((s) => s.employee);
  const invalidate = useInvalidateTenant();
  const toast = useUiStore((s) => s.showToast);

  const [editing, setEditing] = useState<Table | 'new' | null>(null);
  const [moving, setMoving] = useState<Order | null>(null);

  const tables = useMemo(
    () => ((tenant.tables as Table[]) || []).filter((t) => t.active),
    [tenant.tables],
  );
  const orders = (tenant.orders as Order[]) || [];
  const products = (tenant.products as Product[]) || [];
  const groups = (tenant.modifierGroups as ModifierGroup[]) || [];
  const unbilled = orders.filter((o) => !o.billed && o.status !== 'Cancelled');

  const manage = isAdmin(employee) || employee?.role === 'Manager';
  const areas = Array.from(new Set(tables.map((t) => t.area || '')));
  const prod = (id: string) => products.find((p) => p.id === id);
  const optionPrice = (mods?: OrderMod[]) => round2((mods || []).reduce((s, m) => {
    const g = groups.find((g) => g.id === m.groupId);
    const o = g && g.options.find((o) => o.name === m.option);
    return s + (o ? o.price : 0);
  }, 0));

  const save = useMutation({
    mutationFn: ({ id, body, remove }: { id?: string; body?: Record<string, unknown>; remove?: boolean }) =>
      remove && id
        ? api('DELETE', '/tables/' + id)
        : api(id ? 'PUT' : 'POST', '/tables' + (id ? '/' + id : ''), body),
    onSuccess: () => { toast('Table saved.'); setEditing(null); invalidate(); },
    onError: (e: Error) => toast(e.message),
  });

  const move = useMutation({
    mutationFn: (v: { id: string; tableId: string; share: boolean }) =>
      api('POST', `/orders/${v.id}/table`, { tableId: v.tableId, share: v.share }),
    onSuccess: () => { toast('Order moved.'); setMoving(null); invalidate(); },
    onError: (e: Error) => toast(e.message),
  });

  if (!tables.length) {
    return (
      <>
        <div className="panel empty-state">
          <Icon name="tables" size={28} />
          <p>No tables yet.</p>
          {manage ? <button className="btn primary" onClick={() => setEditing('new')}>Add table</button> : null}
        </div>
        {editing ? <TableModal table={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSave={(v) => save.mutateAsync(v)} /> : null}
      </>
    );
  }

  const inUseCount = tables.filter((t) => unbilled.some((o) => o.tableId === t.id)).length;

  return (
    <>
      <div className="toolbar">
        <span className="hint">{inUseCount} of {tables.length} tables in use</span>
        <span className="spacer" />
        {manage ? (
          <button className="btn primary" onClick={() => setEditing('new')}>
            <Icon name="plus" />Add table
          </button>
        ) : null}
      </div>
      {areas.map((a) => (
        <div key={a}>
          {a ? <h2 className="section-title">{a}</h2> : null}
          <div className="unit-grid">
            {tables.filter((t) => (t.area || '') === a).map((t) => {
              const os = unbilled.filter((o) => o.tableId === t.id);
              const total = os.reduce((s, o) =>
                s + o.items.reduce((ss, i) => {
                  const p = prod(i.productId);
                  if (!p) return ss;
                  return ss + (i.qty - (i.billedQty || 0)) * round2(p.sellPrice + optionPrice(i.modifiers));
                }, 0), 0);
              const klass = os.length ? (os.some((o) => o.status === 'Ready') ? 'ready' : 'busy') : 'free';
              return (
                <article key={t.id} className={`unit ${klass}`}>
                  <header>
                    <b>{t.name}</b>
                    <small>{t.seats} seats</small>
                    {manage ? (
                      <button className="icon-btn sm" aria-label={`Edit table ${t.name}`}
                        onClick={() => setEditing(t)}>
                        <Icon name="edit" size={16} />
                      </button>
                    ) : null}
                  </header>
                  {os.length ? (
                    <>
                      {os.map((o) => (
                        <div key={o.id} className="unit-line">
                          <span className="mono">{o.orderNo}</span>
                          <StatusPill status={o.status} />
                          <small>{waited((o as Order & { createdAt?: string }).createdAt || '')}</small>
                        </div>
                      ))}
                      <div className="unit-total mono">{money(total)}<small> before GST</small></div>
                      <div className="actions">
                        {sees(tenant, employee, 'pos') ? (
                          <button className="btn sm primary" onClick={() => navigate(`/pos?order=${os[0].id}`)}>Bill / add</button>
                        ) : null}
                        <button className="btn sm outline" onClick={() => setMoving(os[0])}>Move</button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="unit-line goodc">Free</div>
                      <div className="actions">
                        {sees(tenant, employee, 'pos') ? (
                          <button className="btn sm outline"
                            onClick={() => navigate(`/pos?orderType=Dine-in&tableId=${t.id}`)}>Take order</button>
                        ) : null}
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      ))}

      {editing ? <TableModal table={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
        onSave={(v) => save.mutateAsync(v)} /> : null}

      {moving ? <MoveModal order={moving} tables={tables} busy={new Set(unbilled.map((o) => o.tableId))}
        onClose={() => setMoving(null)} onSave={(v) => move.mutateAsync(v)} /> : null}
    </>
  );
}

function TableModal({ table, onClose, onSave }: {
  table: Table | null; onClose: () => void;
  onSave: (v: { id?: string; body?: Record<string, unknown>; remove?: boolean }) => Promise<unknown>;
}) {
  return (
    <FormModal title={table ? `Table ${table.name}` : 'Add table'} onClose={onClose}
      onSubmit={async (fd) => {
        if (table && fd.get('remove') === 'on') {
          await onSave({ id: table.id, remove: true });
          return;
        }
        await onSave({
          id: table?.id,
          body: {
            name: String(fd.get('name') || ''),
            area: String(fd.get('area') || ''),
            seats: Number(fd.get('seats') || 4),
          },
        });
      }}>
      <Field label="Name or number" htmlFor="tb-name">
        <input id="tb-name" name="name" required defaultValue={table?.name || ''} />
      </Field>
      <Field label="Area" htmlFor="tb-area" optional>
        <input id="tb-area" name="area" placeholder="e.g. Terrace" defaultValue={table?.area || ''} />
      </Field>
      <Field label="Seats" htmlFor="tb-seats">
        <input id="tb-seats" name="seats" type="number" min="1" step="1" required defaultValue={table?.seats || 4} />
      </Field>
      {table ? (
        <Field label="Remove this table" htmlFor="tb-rm" row>
          <input id="tb-rm" name="remove" type="checkbox" />
        </Field>
      ) : null}
    </FormModal>
  );
}

function MoveModal({ order, tables, busy, onClose, onSave }: {
  order: Order; tables: Table[]; busy: Set<string | undefined>;
  onClose: () => void;
  onSave: (v: { id: string; tableId: string; share: boolean }) => Promise<unknown>;
}) {
  const others = tables.filter((t) => t.active && t.id !== order.tableId);
  return (
    <FormModal title={`Move ${order.orderNo} from ${order.table || ''}`} button="Move" onClose={onClose}
      onSubmit={async (fd) => {
        await onSave({
          id: order.id,
          tableId: String(fd.get('tableId') || ''),
          share: fd.get('share') === 'on',
        });
      }}>
      <Field label="To table" htmlFor="mv-to">
        <select id="mv-to" name="tableId" required>
          {others.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}{busy.has(t.id) ? ' (in use)' : ''}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Share the table if it already has an order" htmlFor="mv-share" row>
        <input id="mv-share" name="share" type="checkbox" />
      </Field>
    </FormModal>
  );
}
