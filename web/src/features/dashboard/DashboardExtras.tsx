// Ported from js/ui.js:dashboardExtras(). One panel per per-business-type signal:
//   - sees('orders')         → Restaurant floor statList (from bootstrap orders + tables)
//   - sees('appointments')   → Appointments today panel (fetches /appointments?from=today&to=today)
//   - sees('reservations')   → Rooms today statList (fetches /hotel)
//   - sees('jobs')           → Repair jobs statList (fetches /jobs)
//   - fallback (inventory + finance, nothing else) → Stock statList
import { useQuery } from '@tanstack/react-query';
import { StatList } from '../../components/StatList';
import { Panel } from '../../components/Panel';
import { StatusPill } from '../../components/StatusPill';
import { useSessionStore } from '../../store/session';
import { sees } from '../../lib/permissions';
import { todayISO, dayFrom } from '../../lib/time';
import { api } from '../../lib/api';
import { makeMoney } from '../../lib/money';
import { useNavigate } from 'react-router-dom';
import type { BootstrapPayload } from '../../lib/tenant';
import type { DashOrder, DashTable, DashProduct } from './types';
import { keepsStock, isLow } from './helpers';

export interface ExtrasProps {
  tenant: BootstrapPayload;
}

interface Appointment { start: string; customer: string; service: string; staff: string; status: string }
interface AppointmentsResponse { appointments: Appointment[] }
interface HotelRoom { id: string; state: string }
interface HotelReservation { roomId: string; status: string; checkIn: string; checkOut: string }
interface HotelResponse { rooms: HotelRoom[]; reservations: HotelReservation[] }
interface Job { status: string; due?: string | null }

function RestaurantPanel({ tenant }: ExtrasProps) {
  const orders = (tenant.orders as unknown as DashOrder[]) || [];
  const tables = (tenant.tables as unknown as DashTable[]) || [];
  const active = orders.filter((o) => !['Served', 'Cancelled'].includes(o.status));
  const rows: Array<[string, string | number]> = [
    ['Tables in use', `${new Set(orders.filter((o) => o.tableId && !o.billed && o.status !== 'Cancelled').map((o) => o.tableId)).size} of ${tables.filter((t) => t.active).length}`],
    ['Waiting for the kitchen', active.filter((o) => ['New', 'Accepted', 'Preparing'].includes(o.status)).length],
    ['Ready to serve', active.filter((o) => o.status === 'Ready').length],
    ['Served, not paid', orders.filter((o) => o.status === 'Served' && !o.billed).length],
  ];
  return <StatList title="Restaurant floor" rows={rows} />;
}

function AppointmentsPanel() {
  const today = todayISO();
  const nav = useNavigate();
  const q = useQuery({
    queryKey: ['appointments', today, today],
    queryFn: () => api<AppointmentsResponse>('GET', `/appointments?from=${today}&to=${today}`),
    staleTime: 60_000,
  });
  const action = <button className="link-btn" onClick={() => nav('/appointments')}>Open</button>;
  if (!q.data) return <Panel title="Appointments today" action={action}><div className="loading-state" role="status"><span className="spin" />Loading…</div></Panel>;
  const list = q.data.appointments.filter((a) => a.status !== 'Cancelled').slice(0, 6);
  return (
    <Panel title="Appointments today" action={action}>
      <div className="mini-list">
        {list.length ? list.map((a, i) => (
          <div key={i} className="mini-row">
            <b className="mono">{a.start}</b>
            <span className="grow"><b>{a.customer}</b><small>{a.service} · {a.staff}</small></span>
            <StatusPill status={a.status} />
          </div>
        )) : <div className="empty-state">No appointments today.</div>}
      </div>
    </Panel>
  );
}

function HotelPanel() {
  const today = todayISO();
  const q = useQuery({
    queryKey: ['hotel'],
    queryFn: () => api<HotelResponse>('GET', '/hotel'),
    staleTime: 60_000,
  });
  if (!q.data) {
    return <Panel title="Rooms today"><div className="loading-state" role="status"><span className="spin" />Loading…</div></Panel>;
  }
  const h = q.data;
  const live = h.reservations.filter((r) => r.status === 'Checked in');
  const rows: Array<[string, string | number]> = [
    ['Occupied', `${new Set(live.map((r) => r.roomId)).size} of ${h.rooms.length}`],
    ['Arriving today', h.reservations.filter((r) => r.status === 'Booked' && r.checkIn <= today).length],
    ['Leaving today', live.filter((r) => r.checkOut <= today).length],
    ['Rooms to clean', h.rooms.filter((r) => r.state === 'Cleaning').length],
  ];
  return <StatList title="Rooms today" rows={rows} />;
}

function JobsPanel() {
  const today = todayISO();
  const q = useQuery({
    queryKey: ['jobs'],
    queryFn: () => api<Job[]>('GET', '/jobs'),
    staleTime: 60_000,
  });
  if (!q.data) {
    return <Panel title="Repair jobs"><div className="loading-state" role="status"><span className="spin" />Loading…</div></Panel>;
  }
  const open = q.data.filter((x) => !['Delivered', 'Cancelled'].includes(x.status));
  const rows: Array<[string, number]> = [
    ['Open jobs', open.length],
    ['Ready to collect', open.filter((x) => x.status === 'Ready').length],
    ['Waiting for parts', open.filter((x) => x.status === 'Waiting for parts').length],
    ['Past the promised date', open.filter((x) => x.due && x.due < today && x.status !== 'Ready').length],
  ];
  return <StatList title="Repair jobs" rows={rows} />;
}

function StockFallback({ tenant }: ExtrasProps) {
  const products = (tenant.products as unknown as DashProduct[]) || [];
  const money = makeMoney(tenant);
  const today = todayISO();
  const soon = dayFrom(today, 30);
  const stockValue = products.filter(keepsStock).reduce((s, p) => s + (p.avgCost || 0) * p.stock, 0);
  const expiring = products.filter((p) => p.expiryDate && p.expiryDate <= soon && p.stock > 0).length;
  const low = products.filter(isLow).length;
  const rows: Array<[string, string | number]> = [
    ['Stock value (at cost)', money(stockValue)],
    ['Expiring within 30 days', expiring],
    ['Low-stock items', low],
  ];
  return <StatList title="Stock" rows={rows} />;
}

export function DashboardExtras({ tenant }: ExtrasProps) {
  const employee = useSessionStore((s) => s.employee);
  const extras: Array<React.ReactNode> = [];
  if (sees(tenant, employee, 'orders')) extras.push(<RestaurantPanel tenant={tenant} key="restaurant" />);
  if (sees(tenant, employee, 'appointments')) extras.push(<AppointmentsPanel key="appt" />);
  if (sees(tenant, employee, 'reservations')) extras.push(<HotelPanel key="hotel" />);
  if (sees(tenant, employee, 'jobs')) extras.push(<JobsPanel key="jobs" />);
  if (!extras.length && sees(tenant, employee, 'inventory') && sees(tenant, employee, 'finance')) {
    extras.push(<StockFallback tenant={tenant} key="stock" />);
  }
  const list = extras.slice(0, 2);
  if (!list.length) return null;
  if (list.length === 2) return <div className="split even">{list}</div>;
  return <>{list}</>;
}
