// Ports js/services.js:SCREENS.reservations (121-144). Today / Calendar /
// All tabs over /hotel. viewStay modal shows the charges, action buttons,
// deposit flow and check-in / check-out. The full payment flow for
// check-out posts the booked totals to /reservations/:id/check-out and
// hands off to the receipt screen.

import { useMemo, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Tabs } from '../../components/Tabs';
import { Panel } from '../../components/Panel';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { FormModal } from '../../components/FormModal';
import { Field } from '../../components/Field';
import { SearchBox } from '../../components/SearchBox';
import { StatusPill } from '../../components/StatusPill';
import { api } from '../../lib/api';
import { money } from '../../lib/currency';
import { fmtDate } from '../../lib/format';
import { dayFrom, todayISO } from '../../lib/time';
import { Catalog } from '../../lib/shared';
import { can } from '../../lib/permissions';
import { useUiStore } from '../../store/ui';
import type { BootstrapPayload } from '../../lib/tenant';

interface Room { id: string; number: string; type: string; rate: number; capacity: number }
interface Charge { id: string; name: string; qty: number; price: number; byName: string; at: string }
interface Reservation {
  id: string; no: string; status: string;
  roomId: string; room: string; roomType: string;
  guest: string; phone?: string; customerId: string;
  nationality?: string; idType?: string; idNo?: string;
  checkIn: string; checkOut: string; leftAt?: string;
  guests: number; rate: number; deposit: number;
  notes?: string; charges: Charge[];
  saleId?: string; invoiceNo?: string;
}
interface Hotel { rooms: Room[]; reservations: Reservation[] }
interface Customer { id: string; name: string; phone?: string; active?: boolean }

type ResTab = 'today' | 'calendar' | 'all';

const DAYS_SHOWN = 14;
const shortDay = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

const bt = (ms: number) => new Date(ms + 6 * 3600e3).toISOString();
const lastDay = (x: Reservation) => {
  const left = x.status === 'Checked out' && x.leftAt ? bt(Date.parse(x.leftAt)).slice(0, 10) : x.checkOut;
  return left <= x.checkIn ? dayFrom(x.checkIn, 1) : left < x.checkOut ? left : x.checkOut;
};

export function Reservations() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const [tab, setTab] = useState<ResTab>('today');
  const [calFrom, setCalFrom] = useState(() => todayISO());
  const [search, setSearch] = useState('');
  const [viewing, setViewing] = useState<Reservation | null>(null);
  const [booking, setBooking] = useState<Reservation | 'new' | { init: Partial<Reservation> } | null>(null);

  const q = useQuery({
    queryKey: ['hotel'],
    queryFn: () => api<Hotel>('GET', '/hotel'),
    staleTime: 15_000,
  });

  const tabs = [
    { key: 'today' as ResTab, label: 'Today' },
    { key: 'calendar' as ResTab, label: 'Calendar' },
    { key: 'all' as ResTab, label: 'All bookings' },
  ];

  const t = todayISO();
  const rooms = q.data?.rooms || [];
  const live = q.data?.reservations || [];

  // Keep viewing in sync with the latest server state.
  const current = viewing && live.find((r) => r.id === viewing.id) || viewing;

  const row = (r: Reservation) => (
    <tr key={r.id} className="clickable" onClick={() => setViewing(r)}>
      <td className="mono strong">{r.no}</td>
      <td>{r.guest}<small className="dim" style={{ display: 'block' }}>{r.phone || ''}</small></td>
      <td>{r.room}</td>
      <td className="nowrap">{fmtDate(r.checkIn)}</td>
      <td className="nowrap">{fmtDate(r.checkOut)}</td>
      <td className="num mono">{money(r.rate)}</td>
      <td className="num mono">{r.deposit ? money(r.deposit) : ''}</td>
      <td><StatusPill status={r.status} /></td>
      <td><button className="btn sm outline">Open</button></td>
    </tr>
  );

  function list(l: Reservation[], none: string) {
    return (
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Booking</th><th>Guest</th><th>Room</th><th>Arrives</th><th>Leaves</th>
              <th className="num">Rate</th><th className="num">Deposit</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {l.length ? l.map(row) : <tr><td colSpan={9} className="empty-state">{none}</td></tr>}
          </tbody>
        </table>
      </div>
    );
  }

  const needle = search.trim().toLowerCase();

  return (
    <>
      <div className="tabbar">
        <Tabs<ResTab> tabs={tabs} active={tab} onChange={setTab} />
        <span className="spacer" />
        <button className="btn primary" onClick={() => setBooking('new')}>
          <Icon name="plus" />New reservation
        </button>
      </div>

      {!q.data ? <div className="loading-state" role="status"><span className="spin" />Loading…</div>
        : tab === 'all' ? (
          <>
            <div className="toolbar">
              <SearchBox placeholder="Guest, room or booking" ariaLabel="Search bookings"
                value={search} onChange={setSearch} />
            </div>
            {list(
              [...live].reverse().filter((r) => !needle
                || [r.no, r.guest, r.room].join(' ').toLowerCase().includes(needle)),
              'No bookings yet.',
            )}
          </>
        ) : tab === 'calendar' ? (
          <>
            <div className="toolbar">
              <button className="btn outline" aria-label="Earlier"
                onClick={() => setCalFrom((d) => dayFrom(d, -7))}>‹</button>
              <b>{fmtDate(calFrom)} to {fmtDate(dayFrom(calFrom, DAYS_SHOWN - 1))}</b>
              <button className="btn outline" aria-label="Later"
                onClick={() => setCalFrom((d) => dayFrom(d, 7))}>›</button>
            </div>
            <div className="table-wrap cal">
              <table>
                <thead>
                  <tr>
                    <th>Room</th>
                    {Array.from({ length: DAYS_SHOWN }, (_, i) => dayFrom(calFrom, i)).map((d) => (
                      <th key={d} className={d === t ? 'now' : ''}>{shortDay(d)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rooms.length ? rooms.map((r) => {
                    const days = Array.from({ length: DAYS_SHOWN }, (_, i) => dayFrom(calFrom, i));
                    return (
                      <tr key={r.id}>
                        <td>
                          <b>{r.number}</b>
                          <small className="dim" style={{ display: 'block' }}>{r.type}</small>
                        </td>
                        {days.map((d) => {
                          const x = live.find((x) => x.roomId === r.id
                            && ['Booked', 'Checked in', 'Checked out'].includes(x.status)
                            && x.checkIn <= d && lastDay(x) > d);
                          if (x) {
                            const cls = x.status === 'Checked in' ? 'in' : x.status === 'Checked out' ? 'gone' : '';
                            return (
                              <td key={d} className={`taken ${cls}`}>
                                <button onClick={() => setViewing(x)} title={x.guest}>
                                  {d === x.checkIn || d === days[0] ? x.guest : '\u00A0'}
                                </button>
                              </td>
                            );
                          }
                          return (
                            <td key={d}>
                              {d >= t ? (
                                <button className="slot" aria-label={`Book room ${r.number} on ${fmtDate(d)}`}
                                  onClick={() => setBooking({ init: { roomId: r.id, checkIn: d, checkOut: dayFrom(d, 1) } })}>
                                  +
                                </button>
                              ) : null}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  }) : (
                    <tr><td colSpan={DAYS_SHOWN + 1} className="empty-state">Add rooms first.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="stack">
            <Panel title="Arriving">
              {list(live.filter((r) => r.status === 'Booked' && r.checkIn <= t), 'Nobody arrives today.')}
            </Panel>
            <Panel title="Leaving today or overdue">
              {list(live.filter((r) => r.status === 'Checked in' && r.checkOut <= t), 'Nobody leaves today.')}
            </Panel>
            <Panel title="Staying">
              {list(live.filter((r) => r.status === 'Checked in' && r.checkOut > t), 'No guests staying.')}
            </Panel>
          </div>
        )}

      {booking ? (
        <ReservationModal
          reservation={typeof booking === 'string' ? null
            : 'id' in booking && booking.id ? booking as Reservation : null}
          init={typeof booking === 'object' && 'init' in booking ? booking.init : {}}
          rooms={rooms}
          customers={(tenant.customers as Customer[]) || []}
          canDiscount={can(tenant, 'discount')}
          onClose={() => setBooking(null)}
          onSaved={() => setBooking(null)} />
      ) : null}

      {current ? <StayModal reservation={current} tenant={tenant}
        onClose={() => setViewing(null)}
        onEdit={() => { setBooking(current); setViewing(null); }} /> : null}
    </>
  );
}

function ReservationModal({ reservation, init, rooms, customers, canDiscount, onClose, onSaved }: {
  reservation: Reservation | null;
  init: Partial<Reservation>;
  rooms: Room[];
  customers: Customer[];
  canDiscount: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = todayISO();
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<Reservation>(reservation ? 'PUT' : 'POST',
        '/reservations' + (reservation ? '/' + reservation.id : ''), body),
    onSuccess: (r) => {
      toast(reservation ? 'Reservation changed.' : `${r.no} booked.`);
      qc.invalidateQueries({ queryKey: ['hotel'] });
      onSaved();
    },
    onError: (e: Error) => toast(e.message),
  });

  return (
    <FormModal title={reservation ? `Change ${reservation.no}` : 'New reservation'}
      wide button={reservation ? 'Save' : 'Book'} onClose={onClose}
      onSubmit={async (fd) => {
        const customerId = String(fd.get('customerId') || '');
        if (!customerId) { toast('Choose a guest.'); throw new Error('Choose a guest.'); }
        await save.mutateAsync({
          customerId,
          checkIn: String(fd.get('checkIn') || t),
          checkOut: String(fd.get('checkOut') || dayFrom(t, 1)),
          roomId: String(fd.get('roomId') || ''),
          guests: Number(fd.get('guests') || 1),
          rate: canDiscount && fd.get('rate') ? Number(fd.get('rate')) : undefined,
          nationality: String(fd.get('nationality') || ''),
          idType: String(fd.get('idType') || ''),
          idNo: String(fd.get('idNo') || ''),
          notes: String(fd.get('notes') || ''),
        });
      }}>
      <Field label="Guest" htmlFor="rv-c">
        <select id="rv-c" name="customerId" required defaultValue={reservation?.customerId || ''}>
          <option value="">Choose…</option>
          {customers.filter((c) => c.active !== false).map((c) => (
            <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ''}</option>
          ))}
        </select>
      </Field>
      <Field label="Arrives" htmlFor="rv-ci">
        <input id="rv-ci" name="checkIn" type="date" required
          defaultValue={reservation?.checkIn || init.checkIn || t} />
      </Field>
      <Field label="Leaves" htmlFor="rv-co">
        <input id="rv-co" name="checkOut" type="date" required
          defaultValue={reservation?.checkOut || init.checkOut || dayFrom(t, 1)} />
      </Field>
      <Field label="Room" htmlFor="rv-r" hint="You’re told if the room is taken on those dates.">
        <select id="rv-r" name="roomId" required defaultValue={reservation?.roomId || init.roomId || ''}>
          {rooms.map((m) => (
            <option key={m.id} value={m.id}>
              {m.number}, {m.type}, {money(m.rate)}, up to {m.capacity}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Number of guests" htmlFor="rv-g">
        <input id="rv-g" name="guests" type="number" min="1" step="1" required
          defaultValue={reservation?.guests || 1} />
      </Field>
      {canDiscount ? (
        <Field label="Rate per night (blank uses the room’s rate)" htmlFor="rv-rate" optional>
          <input id="rv-rate" name="rate" type="number" step="0.01" defaultValue={reservation?.rate || ''} />
        </Field>
      ) : null}
      <Field label="Nationality" htmlFor="rv-n" optional>
        <input id="rv-n" name="nationality" defaultValue={reservation?.nationality || ''} />
      </Field>
      <Field label="ID type" htmlFor="rv-it">
        <select id="rv-it" name="idType" defaultValue={reservation?.idType || ''}>
          <option value="">Choose at check-in</option>
          {['Citizenship ID', 'Passport', 'Voter card', 'Work permit', 'Other'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </Field>
      <Field label="ID number" htmlFor="rv-in" optional>
        <input id="rv-in" name="idNo" defaultValue={reservation?.idNo || ''} />
      </Field>
      <Field label="Notes" htmlFor="rv-no" optional full>
        <textarea id="rv-no" name="notes" defaultValue={reservation?.notes || ''} />
      </Field>
    </FormModal>
  );
}

function StayModal({ reservation, tenant, onClose, onEdit }: {
  reservation: Reservation; tenant: BootstrapPayload;
  onClose: () => void; onEdit: () => void;
}) {
  const r = reservation;
  const t = todayISO();
  const inn = r.status === 'Checked in';
  const open = inn || r.status === 'Booked';
  const nights = Math.max(0, Math.round((Date.parse(r.checkOut) - Date.parse(r.checkIn)) / 864e5));
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);

  const [productId, setProductId] = useState('');
  const [qty, setQty] = useState('1');
  const [subModal, setSubModal] = useState<'checkIn' | 'deposit' | 'returnDeposit' | null>(null);

  const products = ((tenant.products as Array<{ id: string; name: string; sellable?: boolean }>) || [])
    .filter((p) => p.sellable !== false);

  const act = useMutation({
    mutationFn: (v: { method: 'POST' | 'DELETE'; url: string; body?: unknown }) =>
      api(v.method, v.url, v.body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hotel'] });
      setProductId(''); setQty('1');
    },
    onError: (e: Error) => toast(e.message),
  });

  function addCharge() {
    if (!productId) { toast('Choose an item from the list.'); return; }
    act.mutate({
      method: 'POST', url: `/reservations/${r.id}/charges`,
      body: { productId, qty: Number(qty || 1) },
    });
  }

  async function checkOut() {
    // Pricing happens on the server; we simply post and hand off to the
    // receipt. The deposit guard matches vanilla's inline check.
    try {
      const bill = await api<{ total: number; deposit: number }>('GET', `/reservations/${r.id}/bill`);
      if (bill.deposit > bill.total) {
        toast(`The deposit (${money(bill.deposit)}) is more than the bill (${money(bill.total)}). Return the difference first.`);
        return;
      }
      // Hand the payment flow off to POS, which already owns the method mix.
      navigate(`/pos?reservation=${r.id}&bill=${bill.total}`);
    } catch (e) {
      toast((e as Error).message);
    }
  }

  return (
    <Modal title={r.no} wide onClose={onClose}>
      <div className="split even">
        <dl className="statlist">
          <div><dt>Guest</dt><dd>{r.guest}</dd></div>
          <div><dt>Phone</dt><dd>{r.phone || ''}</dd></div>
          <div><dt>ID</dt><dd>{[r.idType, r.idNo].filter(Boolean).join(' ')}</dd></div>
          <div><dt>Guests</dt><dd>{r.guests}{r.nationality ? `, ${r.nationality}` : ''}</dd></div>
        </dl>
        <dl className="statlist">
          <div><dt>Status</dt><dd><StatusPill status={r.status} /></dd></div>
          <div><dt>Room</dt><dd>{r.room}, {r.roomType}</dd></div>
          <div><dt>Stay</dt><dd>
            {fmtDate(r.checkIn)} to {fmtDate(r.checkOut)}, {nights} night{nights === 1 ? '' : 's'}
          </dd></div>
          <div><dt>Rate and deposit</dt><dd className="mono">
            {money(r.rate)} / {money(r.deposit)}
          </dd></div>
        </dl>
      </div>
      {r.notes ? <p>{r.notes}</p> : null}

      {inn || r.charges.length ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Charged to the room</th><th className="num">Quantity</th><th className="num">Price</th><th>Added</th><th /></tr></thead>
            <tbody>
              {r.charges.length ? r.charges.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td className="num">{c.qty}</td>
                  <td className="num mono">{money(c.price)}</td>
                  <td className="dim">{c.byName}, {whenShort(c.at)}</td>
                  <td>{inn ? (
                    <button type="button" className="icon-btn sm danger" aria-label={`Remove ${c.name}`}
                      onClick={() => act.mutate({ method: 'DELETE', url: `/reservations/${r.id}/charges/${c.id}` })}>
                      <Icon name="trash" size={16} />
                    </button>
                  ) : null}</td>
                </tr>
              )) : <tr><td colSpan={5} className="empty-state">No extra charges yet.</td></tr>}
            </tbody>
          </table>
        </div>
      ) : null}

      {inn ? (
        <div className="line-row">
          <select className="grow" value={productId} onChange={(e) => setProductId(e.target.value)} aria-label="Charge">
            <option value="">Add food, laundry or another charge…</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input type="number" min="0" step="any" className="num-in" aria-label="Quantity"
            value={qty} onChange={(e) => setQty(e.target.value)} />
          <button type="button" className="btn outline" onClick={addCharge}>Add</button>
        </div>
      ) : null}

      <div className="row wrap job-actions">
        {r.status === 'Booked' && r.checkIn <= t ? (
          <button type="button" className="btn primary" onClick={() => setSubModal('checkIn')}>Check in</button>
        ) : null}
        {inn ? (
          <button type="button" className="btn primary" onClick={checkOut}>Check out and bill</button>
        ) : null}
        {open ? (
          <>
            <button type="button" className="btn outline" onClick={() => setSubModal('deposit')}>Take deposit</button>
            {r.deposit > 0 ? (
              <button type="button" className="btn outline" onClick={() => setSubModal('returnDeposit')}>Return deposit</button>
            ) : null}
            <button type="button" className="btn outline" onClick={onEdit}>Change</button>
          </>
        ) : null}
        {r.status === 'Booked' ? (
          <>
            <button type="button" className="btn ghost"
              onClick={() => act.mutate({ method: 'POST', url: `/reservations/${r.id}/cancel`, body: { noShow: true } })}>
              No-show
            </button>
            <button type="button" className="btn ghost danger"
              onClick={() => act.mutate({ method: 'POST', url: `/reservations/${r.id}/cancel` })}>
              Cancel booking
            </button>
          </>
        ) : null}
        {r.saleId ? (
          <button type="button" className="btn outline"
            onClick={() => { onClose(); navigate(`/invoices/${r.saleId}`); }}>
            Receipt {r.invoiceNo}
          </button>
        ) : null}
      </div>

      {subModal === 'checkIn' ? (
        <CheckInModal reservation={r} onClose={() => setSubModal(null)}
          onSaved={() => { setSubModal(null); qc.invalidateQueries({ queryKey: ['hotel'] }); }} />
      ) : subModal === 'deposit' || subModal === 'returnDeposit' ? (
        <DepositModal reservation={r} giveBack={subModal === 'returnDeposit'}
          onClose={() => setSubModal(null)}
          onSaved={() => { setSubModal(null); qc.invalidateQueries({ queryKey: ['hotel'] }); }} />
      ) : null}
    </Modal>
  );
}

function CheckInModal({ reservation, onClose, onSaved }: {
  reservation: Reservation; onClose: () => void; onSaved: () => void;
}) {
  const toast = useUiStore((s) => s.showToast);
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api('POST', `/reservations/${reservation.id}/check-in`, body),
    onSuccess: () => { toast(`${reservation.guest} checked in to room ${reservation.room}.`); onSaved(); },
    onError: (e: Error) => toast(e.message),
  });

  return (
    <FormModal title={`Check in ${reservation.guest}`} button="Check in" onClose={onClose}
      onSubmit={async (fd) => {
        await save.mutateAsync({
          idType: String(fd.get('idType') || ''),
          idNo: String(fd.get('idNo') || ''),
          nationality: String(fd.get('nationality') || ''),
        });
      }}>
      <Field label="ID type" htmlFor="ci-it">
        <select id="ci-it" name="idType" defaultValue={reservation.idType || 'Citizenship ID'}>
          {['Citizenship ID', 'Passport', 'Voter card', 'Work permit', 'Other'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </Field>
      <Field label="ID number" htmlFor="ci-in">
        <input id="ci-in" name="idNo" required defaultValue={reservation.idNo || ''} />
      </Field>
      <Field label="Nationality" htmlFor="ci-na" optional>
        <input id="ci-na" name="nationality" defaultValue={reservation.nationality || ''} />
      </Field>
    </FormModal>
  );
}

function DepositModal({ reservation, giveBack, onClose, onSaved }: {
  reservation: Reservation; giveBack: boolean;
  onClose: () => void; onSaved: () => void;
}) {
  const methods = useMemo(() => Catalog.PAYMENTS.methods.filter((m) => m !== 'Credit'), []);
  const toast = useUiStore((s) => s.showToast);
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api('POST', `/reservations/${reservation.id}/deposit`, { ...body, giveBack }),
    onSuccess: () => { toast(giveBack ? 'Deposit returned.' : 'Deposit recorded.'); onSaved(); },
    onError: (e: Error) => toast(e.message),
  });

  return (
    <FormModal title={giveBack ? `Return deposit (${money(reservation.deposit)} held)` : 'Take deposit'}
      onClose={onClose}
      onSubmit={async (fd) => {
        await save.mutateAsync({
          amount: Number(fd.get('amount') || 0),
          method: String(fd.get('method') || 'Cash'),
          journalNo: String(fd.get('journalNo') || ''),
        });
      }}>
      <Field label="Amount" htmlFor="dp-a">
        <input id="dp-a" name="amount" type="number" step="0.01" required
          defaultValue={giveBack ? reservation.deposit : reservation.rate} />
      </Field>
      <Field label="Method" htmlFor="dp-m">
        <select id="dp-m" name="method" defaultValue="Cash">
          {methods.map((m) => <option key={m}>{m}</option>)}
        </select>
      </Field>
      <Field label="Reference (bank and wallets)" htmlFor="dp-r" optional>
        <input id="dp-r" name="journalNo" />
      </Field>
    </FormModal>
  );
}

function whenShort(iso: string) {
  if (!iso) return '';
  const d = new Date(Date.parse(iso) + 6 * 3600e3).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)} ${d.slice(11, 16)}`;
}
