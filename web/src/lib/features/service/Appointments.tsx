// Ports js/services.js:SCREENS.appointments (47-66) + helpers. Day view with
// one lane per worker plus Book / Walk-in / Working hours modals.

import { useMemo, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../../../components/Avatar';
import { Icon } from '../../../components/Icon';
import { StatusPill } from '../../../components/StatusPill';
import { FormModal } from '../../../components/FormModal';
import { Field } from '../../../components/Field';
import { api } from '../../api';
import { money } from '../../currency';
import { dayFrom, nowTime, todayISO } from '../../time';
import { isAdmin, can, sees } from '../../permissions';
import { useSessionStore } from '../../../store/session';
import { useUiStore } from '../../../store/ui';
import type { BootstrapPayload } from '../../tenant';

interface Staff { id: string; name: string; role: string }
interface Customer { id: string; name: string; phone?: string; active?: boolean }
interface Service { id: string; name: string; kind?: string; sellPrice: number; durationMin?: number; active: boolean }
interface Hour { userId: string; weekday: number; start: string; end: string }
interface Appt {
  id: string; customerId: string; customer: string; phone?: string;
  staffId: string; staff?: string;
  serviceId: string; service: string; price: number;
  date: string; start: string; end: string; durationMin?: number;
  status: 'Booked' | 'Confirmed' | 'Arrived' | 'In progress' | 'Completed' | 'Cancelled' | 'No-show';
  notes?: string; saleId?: string;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const APPT_NEXT: Partial<Record<Appt['status'], [Appt['status'], string]>> = {
  Booked: ['Arrived', 'Arrived'],
  Confirmed: ['Arrived', 'Arrived'],
  Arrived: ['In progress', 'Start'],
  'In progress': ['Completed', 'Finish'],
};

const weekdayOf = (iso: string) => new Date(iso + 'T00:00:00Z').getUTCDay();

function workersOf(staff: Staff[]): Staff[] {
  const l = staff.filter((s) => ['Doctor', 'Stylist', 'Technician'].includes(s.role));
  return l.length ? l : staff;
}

export function Appointments() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);
  const employee = useSessionStore((s) => s.employee);

  const [day, setDay] = useState(() => todayISO());
  const [booking, setBooking] = useState<Appt | 'new' | 'walk-in' | null>(null);
  const [hoursOpen, setHoursOpen] = useState(false);

  const q = useQuery({
    queryKey: ['appointments', day],
    queryFn: () => api<{ appointments: Appt[]; hours: Hour[] }>('GET',
      `/appointments?from=${day}&to=${day}`),
    staleTime: 15_000,
  });

  const setStatus = useMutation({
    mutationFn: (v: { id: string; status: Appt['status'] }) =>
      api('POST', `/appointments/${v.id}/status`, { status: v.status }),
    onSuccess: (_d, v) => { toast(`${v.status}.`); qc.invalidateQueries({ queryKey: ['appointments', day] }); },
    onError: (e: Error) => toast(e.message),
  });

  const manage = isAdmin(employee) || employee?.role === 'Manager';
  const only = ['Doctor', 'Stylist'].includes(employee?.role || '');
  const staff = useMemo(() => (tenant.staff as Staff[]) || [], [tenant.staff]);
  const workers = workersOf(staff);

  const appts = q.data?.appointments || [];
  const hours = q.data?.hours || [];
  const laneIds = Array.from(new Set([
    ...(only && employee ? [employee.id!] : workers.map((s) => s.id)),
    ...appts.map((a) => a.staffId),
  ])).filter(Boolean) as string[];

  function apptActions(a: Appt) {
    if (a.saleId) {
      return (
        <button className="btn sm outline" onClick={() => navigate(`/invoices/${a.saleId}`)}>Receipt</button>
      );
    }
    if (['Cancelled', 'No-show'].includes(a.status)) return null;
    const next = APPT_NEXT[a.status];
    const set = (s: Appt['status'], label: string, cls = 'outline') => (
      <button className={`btn sm ${cls}`} onClick={() => setStatus.mutate({ id: a.id, status: s })}>{label}</button>
    );
    return (
      <>
        {next ? set(next[0], next[1], 'primary') : null}
        {sees(tenant, employee, 'pos') && ['Arrived', 'In progress', 'Completed'].includes(a.status) ? (
          <button className="btn sm outline" onClick={() =>
            navigate(`/pos?appointment=${a.id}`)}>Bill</button>
        ) : null}
        {sees(tenant, employee, 'patients') ? (
          <button className="btn sm outline" onClick={() =>
            navigate(`/patients/${a.customerId}?appt=${a.id}`)}>Record</button>
        ) : null}
        {a.status === 'Booked' ? set('Confirmed', 'Confirm') : null}
        {['Booked', 'Confirmed'].includes(a.status) ? (
          <>
            <button className="btn sm ghost" onClick={() => setBooking(a)}>Change</button>
            {set('No-show', 'No-show', 'ghost')}
            {set('Cancelled', 'Cancel', 'ghost danger')}
          </>
        ) : null}
      </>
    );
  }

  return (
    <>
      <div className="toolbar">
        <button className="btn outline" aria-label="Day before" onClick={() => setDay((d) => dayFrom(d, -1))}>‹</button>
        <input id="ap-day" type="date" aria-label="Day" value={day}
          onChange={(e) => { if (e.target.value) setDay(e.target.value); }} />
        <button className="btn outline" aria-label="Day after" onClick={() => setDay((d) => dayFrom(d, 1))}>›</button>
        {day !== todayISO() ? (
          <button className="btn ghost" onClick={() => setDay(todayISO())}>Today</button>
        ) : null}
        <b>{WEEKDAYS[weekdayOf(day)]}</b>
        <span className="spacer" />
        {manage ? (
          <button className="btn outline" onClick={() => setHoursOpen(true)}>
            <Icon name="clock" />Working hours
          </button>
        ) : null}
        <button className="btn outline" onClick={() => setBooking('walk-in')}>Walk-in</button>
        <button className="btn primary" onClick={() => setBooking('new')}>
          <Icon name="plus" />Book
        </button>
      </div>

      {!q.data ? (
        <div className="loading-state" role="status"><span className="spin" />Loading…</div>
      ) : (
        <div className="day-grid">
          {laneIds.map((id) => {
            const w = staff.find((s) => s.id === id)
              || { name: (appts.find((a) => a.staffId === id)?.staff || ''), role: '' };
            const hs = hours.filter((h) => h.userId === id);
            const h = hs.find((h) => h.weekday === weekdayOf(day));
            const l = appts.filter((a) => a.staffId === id);
            return (
              <section key={id} className="lane">
                <header>
                  <Avatar name={w.name} />
                  <span className="grow">
                    <b>{w.name}</b>
                    <small>{hs.length ? (h ? `${h.start} to ${h.end}` : 'Not working') : 'Any time'}</small>
                  </span>
                  <span className="count">{l.filter((a) => !['Cancelled', 'No-show'].includes(a.status)).length}</span>
                </header>
                {l.length ? l.map((a) => (
                  <article key={a.id} className={`ticket ${['Cancelled', 'No-show'].includes(a.status) ? 'off' : ''}`}>
                    <div className="row between">
                      <b className="mono">{a.start} to {a.end}</b>
                      <StatusPill status={a.status} />
                    </div>
                    <div className="strong">{a.customer}</div>
                    <small>{a.phone || ''}</small>
                    <div className="ticket-type">{a.service} · {money(a.price)}</div>
                    {a.notes ? <div className="ticket-note">{a.notes}</div> : null}
                    <div className="ticket-actions">{apptActions(a)}</div>
                  </article>
                )) : <div className="lane-empty">Free</div>}
              </section>
            );
          })}
        </div>
      )}

      {booking ? (
        <ApptModal appt={typeof booking === 'string' ? null : booking}
          walkIn={booking === 'walk-in'}
          defaultDay={day}
          tenant={tenant}
          onlyMe={only}
          selfId={employee?.id || ''}
          onClose={() => setBooking(null)}
          onSaved={(d) => { setDay(d); setBooking(null);
            qc.invalidateQueries({ queryKey: ['appointments', d] }); }} />
      ) : null}

      {hoursOpen ? <HoursModal workers={workers} initial={hours} onClose={() => setHoursOpen(false)}
        onSaved={() => { setHoursOpen(false); qc.invalidateQueries({ queryKey: ['appointments', day] }); }} /> : null}
    </>
  );
}

function ApptModal({ appt, walkIn, defaultDay, tenant, onlyMe, selfId, onClose, onSaved }: {
  appt: Appt | null; walkIn: boolean; defaultDay: string; tenant: BootstrapPayload;
  onlyMe: boolean; selfId: string; onClose: () => void; onSaved: (date: string) => void;
}) {
  const customers = (tenant.customers as Customer[]).filter((c) => c.active !== false);
  const services = (tenant.products as Service[]).filter((p) => p.active && p.kind === 'service');
  const staff = (tenant.staff as Staff[]) || [];
  const workers = workersOf(staff);
  const list = onlyMe ? workers.filter((s) => s.id === selfId) : workers;
  const toast = useUiStore((s) => s.showToast);

  const t = nowTime();
  const defStart = walkIn ? t : `${String(Math.min(23, Number(t.slice(0, 2)) + 1)).padStart(2, '0')}:00`;
  const initDate = appt?.date || (defaultDay >= todayISO() ? defaultDay : todayISO());

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<Appt>(appt ? 'PUT' : 'POST', '/appointments' + (appt ? '/' + appt.id : ''), { ...body, walkIn }),
    onSuccess: (r) => {
      toast(appt ? 'Appointment changed.' : walkIn ? 'Added for now.' : 'Appointment booked.');
      onSaved(r.date);
    },
    onError: (e: Error) => toast(e.message),
  });

  return (
    <FormModal title={appt ? 'Change appointment' : walkIn ? 'Walk-in' : 'Book appointment'}
      wide button={appt ? 'Save' : 'Book'} onClose={onClose}
      onSubmit={async (fd) => {
        const customerId = String(fd.get('customerId') || '');
        if (!customerId) { toast('Choose a customer.'); throw new Error('Choose a customer.'); }
        await save.mutateAsync({
          customerId,
          serviceId: String(fd.get('serviceId') || ''),
          staffId: String(fd.get('staffId') || ''),
          date: String(fd.get('date') || initDate),
          start: String(fd.get('start') || defStart),
          durationMin: fd.get('durationMin') ? Number(fd.get('durationMin')) : undefined,
          notes: String(fd.get('notes') || ''),
        });
      }}>
      <Field label={tenant.modules.includes('patients') ? 'Patient or customer' : 'Customer'} htmlFor="ap-c">
        <select id="ap-c" name="customerId" defaultValue={appt?.customerId || ''} required>
          <option value="">Choose…</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ''}</option>
          ))}
        </select>
      </Field>
      <Field label="Service" htmlFor="ap-s">
        <select id="ap-s" name="serviceId" defaultValue={appt?.serviceId || ''} required>
          {services.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}, {money(p.sellPrice)}{p.durationMin ? `, ${p.durationMin} min` : ''}
            </option>
          ))}
        </select>
      </Field>
      <Field label="With" htmlFor="ap-w">
        <select id="ap-w" name="staffId" defaultValue={appt?.staffId || ''} required>
          {list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>
      <Field label="Date" htmlFor="ap-d">
        <input id="ap-d" name="date" type="date" required defaultValue={initDate} />
      </Field>
      <Field label="Start" htmlFor="ap-t">
        <input id="ap-t" name="start" type="time" required defaultValue={appt?.start || defStart} />
      </Field>
      <Field label="Minutes (blank uses the service’s time)" htmlFor="ap-m" optional>
        <input id="ap-m" name="durationMin" type="number" step="5" defaultValue={appt?.durationMin || ''} />
      </Field>
      <Field label="Notes" htmlFor="ap-n" optional full>
        <textarea id="ap-n" name="notes" defaultValue={appt?.notes || ''} />
      </Field>
    </FormModal>
  );
}
void can;

function HoursModal({ workers, initial, onClose, onSaved }: {
  workers: Staff[]; initial: Hour[]; onClose: () => void; onSaved: () => void;
}) {
  const [who, setWho] = useState(workers[0]?.id || '');
  const [rows, setRows] = useState(() => mkRows(initial, who));

  function mkRows(all: Hour[], id: string) {
    const hs = all.filter((h) => h.userId === id);
    return WEEKDAYS.map((_n, i) => {
      const h = hs.find((h) => h.weekday === i);
      return {
        on: hs.length ? !!h : false,
        start: h ? h.start : '09:00',
        end: h ? h.end : '17:00',
      };
    });
  }

  const toast = useUiStore((s) => s.showToast);
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('PUT', `/staff/${who}/hours`, body),
    onSuccess: () => { toast('Working hours saved.'); onSaved(); },
    onError: (e: Error) => toast(e.message),
  });

  return (
    <FormModal title="Working hours" onClose={onClose}
      onSubmit={async () => {
        await save.mutateAsync({
          hours: rows.map((r, i) => ({ ...r, weekday: i })).filter((r) => r.on),
        });
      }}>
      <Field label="Employee" htmlFor="wh-s">
        <select id="wh-s" value={who} onChange={(e) => {
          setWho(e.target.value); setRows(mkRows(initial, e.target.value));
        }}>
          {workers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>
      {[1, 2, 3, 4, 5, 6, 0].map((i) => {
        const r = rows[i];
        return (
          <div key={i} className="line-row">
            <label className="check grow">
              <input type="checkbox" checked={r.on}
                onChange={(e) => setRows(rs => rs.map((x, k) => k === i ? { ...x, on: e.target.checked } : x))} />
              {' '}{WEEKDAYS[i]}
            </label>
            {r.on ? (
              <>
                <input type="time" aria-label="From" value={r.start}
                  onChange={(e) => setRows(rs => rs.map((x, k) => k === i ? { ...x, start: e.target.value } : x))} />
                <input type="time" aria-label="To" value={r.end}
                  onChange={(e) => setRows(rs => rs.map((x, k) => k === i ? { ...x, end: e.target.value } : x))} />
              </>
            ) : <span className="dim">Not working</span>}
          </div>
        );
      })}
      <p className="hint">If no day is ticked, this person can be booked at any time.</p>
    </FormModal>
  );
}
