// Ports js/services.js:SCREENS.rooms (118-120) + openRoom + roomState.

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { FormModal } from '../../components/FormModal';
import { Field } from '../../components/Field';
import { api } from '../../lib/api';
import { money } from '../../lib/currency';
import { fmtDate } from '../../lib/format';
import { todayISO } from '../../lib/time';
import { isAdmin } from '../../lib/permissions';
import { useSessionStore } from '../../store/session';
import { useUiStore } from '../../store/ui';
import type { BootstrapPayload } from '../../lib/tenant';

interface Room {
  id: string; number: string; type: string; rate: number;
  capacity: number; state: 'Ready' | 'Dirty' | 'Maintenance'; taxId?: string;
}
interface Reservation {
  id: string; no: string; status: string; roomId: string;
  guest: string; checkIn: string; checkOut: string;
}
interface Hotel { rooms: Room[]; reservations: Reservation[] }
interface TaxRate { id: string; name: string; rate: number; active: boolean }

export function Rooms() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);
  const employee = useSessionStore((s) => s.employee);
  const [editing, setEditing] = useState<Room | 'new' | null>(null);

  const q = useQuery({
    queryKey: ['hotel'],
    queryFn: () => api<Hotel>('GET', '/hotel'),
    staleTime: 15_000,
  });

  const state = useMutation({
    mutationFn: (v: { id: string; state: string }) =>
      api('POST', `/rooms/${v.id}/state`, { state: v.state }),
    onSuccess: (_d, v) => { toast(`Room marked ${v.state.toLowerCase()}.`);
      qc.invalidateQueries({ queryKey: ['hotel'] }); },
    onError: (e: Error) => toast(e.message),
  });

  const save = useMutation({
    mutationFn: ({ id, body, remove }: { id?: string; body?: Record<string, unknown>; remove?: boolean }) =>
      remove && id
        ? api('DELETE', '/rooms/' + id)
        : api(id ? 'PUT' : 'POST', '/rooms' + (id ? '/' + id : ''), body),
    onSuccess: () => { toast('Room saved.'); setEditing(null);
      qc.invalidateQueries({ queryKey: ['hotel'] }); },
    onError: (e: Error) => toast(e.message),
  });

  const mayRooms = isAdmin(employee) || employee?.role === 'Manager';
  const taxrates = ((tenant.taxrates as TaxRate[]) || []).filter((r) => r.active);
  const t = todayISO();
  const rooms = q.data?.rooms || [];
  const reservations = q.data?.reservations || [];

  if (!q.data) {
    return <div className="loading-state" role="status"><span className="spin" />Loading…</div>;
  }

  if (!rooms.length) {
    return (
      <>
        <div className="panel empty-state">
          <Icon name="rooms" size={28} />
          <p>No rooms yet.</p>
          {mayRooms ? (
            <button className="btn primary" onClick={() => setEditing('new')}>Add room</button>
          ) : null}
        </div>
        {editing ? <RoomModal room={editing === 'new' ? null : editing} taxrates={taxrates}
          onClose={() => setEditing(null)} onSave={(v) => save.mutateAsync(v)} /> : null}
      </>
    );
  }

  return (
    <>
      <div className="toolbar">
        <span className="spacer" />
        {mayRooms ? (
          <button className="btn primary" onClick={() => setEditing('new')}>
            <Icon name="plus" />Add room
          </button>
        ) : null}
      </div>
      <div className="unit-grid">
        {rooms.map((r) => {
          const s = reservations.find((x) => x.roomId === r.id && x.status === 'Checked in');
          const n = reservations.find((x) =>
            x.roomId === r.id && x.status === 'Booked' && x.checkOut > t);
          const klass = s ? 'busy' : r.state === 'Ready' ? 'free' : 'dirty';
          return (
            <article key={r.id} className={`unit ${klass}`}>
              <header>
                <b>{r.number}</b>
                <small>{r.type}, {r.capacity} guests</small>
                {mayRooms ? (
                  <button className="icon-btn sm" aria-label={`Edit room ${r.number}`}
                    onClick={() => setEditing(r)}>
                    <Icon name="edit" size={16} />
                  </button>
                ) : null}
              </header>
              <div className="unit-line">
                {s ? <><b>{s.guest}</b><small>until {fmtDate(s.checkOut)}</small></>
                  : r.state === 'Ready' ? <span className="goodc">Ready</span>
                    : <span className="warnc">{r.state}</span>}
              </div>
              {n ? <div className="unit-line"><small>Next: {n.guest}, {fmtDate(n.checkIn)}</small></div> : null}
              <div className="unit-total mono">{money(r.rate)}<small> a night</small></div>
              <div className="actions">
                {r.state === 'Ready' ? (s ? null : (
                  <button className="btn sm outline"
                    onClick={() => state.mutate({ id: r.id, state: 'Maintenance' })}>
                    Close for repairs
                  </button>
                )) : (
                  <button className="btn sm primary"
                    onClick={() => state.mutate({ id: r.id, state: 'Ready' })}>
                    Mark ready
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {editing ? <RoomModal room={editing === 'new' ? null : editing} taxrates={taxrates}
        onClose={() => setEditing(null)} onSave={(v) => save.mutateAsync(v)} /> : null}
    </>
  );
}

function RoomModal({ room, taxrates, onClose, onSave }: {
  room: Room | null; taxrates: TaxRate[];
  onClose: () => void;
  onSave: (v: { id?: string; body?: Record<string, unknown>; remove?: boolean }) => Promise<unknown>;
}) {
  return (
    <FormModal title={room ? `Room ${room.number}` : 'Add room'} wide onClose={onClose}
      onSubmit={async (fd) => {
        if (room && fd.get('remove') === 'on') {
          await onSave({ id: room.id, remove: true });
          return;
        }
        await onSave({
          id: room?.id,
          body: {
            number: String(fd.get('number') || ''),
            type: String(fd.get('type') || ''),
            rate: Number(fd.get('rate') || 0),
            capacity: Number(fd.get('capacity') || 2),
            taxId: String(fd.get('taxId') || ''),
          },
        });
      }}>
      <Field label="Room number" htmlFor="r-num">
        <input id="r-num" name="number" required defaultValue={room?.number || ''} />
      </Field>
      <Field label="Type" htmlFor="r-t">
        <input id="r-t" name="type" placeholder="Standard, Deluxe, Suite" defaultValue={room?.type || ''} />
      </Field>
      <Field label="Rate per night" htmlFor="r-r">
        <input id="r-r" name="rate" type="number" step="0.01" required defaultValue={room?.rate || ''} />
      </Field>
      <Field label="Most guests" htmlFor="r-c">
        <input id="r-c" name="capacity" type="number" min="1" step="1" required defaultValue={room?.capacity || 2} />
      </Field>
      <Field label="GST" htmlFor="r-x">
        <select id="r-x" name="taxId" defaultValue={room?.taxId || ''}>
          <option value="">Default rate</option>
          {taxrates.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.rate}%)</option>)}
        </select>
      </Field>
      {room ? (
        <Field label="Remove this room" htmlFor="r-rm" row>
          <input id="r-rm" name="remove" type="checkbox" />
        </Field>
      ) : null}
    </FormModal>
  );
}
