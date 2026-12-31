// Ports js/reports.js:SCREENS.cash (18-23) + openTill / openCashMove /
// openCloseTill / viewShift / shiftSummary (14-23).

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { Panel } from '../../../components/Panel';
import { StatList, type StatRow } from '../../../components/StatList';
import { Icon } from '../../../components/Icon';
import { Modal } from '../../../components/Modal';
import { FormModal } from '../../../components/FormModal';
import { Field } from '../../../components/Field';
import { api } from '../../api';
import { money } from '../../currency';
import { fmtDate } from '../../format';
import { can } from '../../permissions';
import { useSessionStore } from '../../../store/session';
import { useUiStore } from '../../../store/ui';
import type { BootstrapPayload } from '../../tenant';

interface Methods { [method: string]: { in: number; out: number } }

interface ShiftLive {
  opening: number; cashIn: number; cashOut: number; moves: number;
  expenses: number; expected: number;
  salesCount: number; salesTotal: number; gst: number; voided: number;
  methods: Methods;
}

interface ShiftSummary extends ShiftLive {}

interface CashMove { at: string; reason: string; amount: number; type: 'in' | 'out' }

interface Shift {
  id: string; userId: string; user: string;
  openedAt: string; closedAt?: string;
  cashMoves: CashMove[];
  live: ShiftLive;
  summary: ShiftSummary;
  counted: number; difference: number; notes: string;
}

function when(iso: string): string {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}T/.test(iso)) return `${fmtDate(iso.slice(0, 10))} ${iso.slice(11, 16)}`;
  return fmtDate(iso);
}

function round2(n: number) { return Math.round(Number((Number(n) * 100).toPrecision(12))) / 100; }

function SummarySplit({ live, closed }: { live: ShiftLive; closed?: Shift }) {
  const rows: StatRow[] = [
    ['Opening cash', money(live.opening)],
    ['Cash received', money(live.cashIn)],
    ['Cash paid out', money(-live.cashOut)],
    ['Cash put in or taken out', money(live.moves)],
    ['Expenses paid from the till', money(-live.expenses)],
    ['Expected in the drawer', money(live.expected)],
  ];
  if (closed && closed.closedAt) {
    rows.push(['Counted', money(closed.counted)]);
    rows.push(['Difference', money(closed.difference),
      closed.difference < 0 ? 'bad' : closed.difference > 0 ? 'warnc' : 'goodc']);
  }
  const details: StatRow[] = [
    ['Sales', `${live.salesCount}, ${money(live.salesTotal)}`],
    ['GST in those sales', money(live.gst)],
    ['Voided', String(live.voided)],
    ...Object.entries(live.methods).map(
      ([m, x]) => [m, `${money(x.in)}${x.out ? ` (− ${money(x.out)})` : ''}`] as StatRow,
    ),
  ];
  return (
    <div className="split even">
      <StatList title="Cash" rows={rows} />
      <StatList title="Everything taken" rows={details} />
    </div>
  );
}

export function Cash() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);
  const employeeId = useSessionStore((s) => s.employee?.id);
  const businessName = tenant.business.name;

  const [openTillOpen, setOpenTillOpen] = useState(false);
  const [closing, setClosing] = useState<Shift | null>(null);
  const [viewing, setViewing] = useState<Shift | null>(null);
  const [cashMove, setCashMove] = useState<{ shift: Shift; kind: 'in' | 'out' } | null>(null);

  const q = useQuery({
    queryKey: ['shifts'],
    queryFn: () => api<Shift[]>('GET', '/shifts'),
    staleTime: 15_000,
  });

  const openTill = useMutation({
    mutationFn: (v: { opening: number }) => api('POST', '/shifts', v),
    onSuccess: () => { toast('Till opened.'); setOpenTillOpen(false); qc.invalidateQueries({ queryKey: ['shifts'] }); },
    onError: (e: Error) => toast(e.message),
  });
  const moveCash = useMutation({
    mutationFn: (v: { id: string; amount: number; reason: string; type: 'in' | 'out' }) =>
      api('POST', `/shifts/${v.id}/cash`, { amount: v.amount, reason: v.reason, type: v.type }),
    onSuccess: () => { toast('Saved.'); setCashMove(null); qc.invalidateQueries({ queryKey: ['shifts'] }); },
    onError: (e: Error) => toast(e.message),
  });
  const closeTill = useMutation({
    mutationFn: (v: { id: string; counted: number; notes: string }) =>
      api<Shift>('POST', `/shifts/${v.id}/close`, { counted: v.counted, notes: v.notes }),
    onSuccess: (r, v) => {
      toast('Till closed.');
      qc.invalidateQueries({ queryKey: ['shifts'] });
      setClosing(null);
      const shift = (q.data || []).find((s) => s.id === v.id);
      if (shift) setViewing({ ...shift, ...r });
    },
    onError: (e: Error) => toast(e.message),
  });

  const list = q.data || [];
  const mine = list.find((s) => !s.closedAt && s.userId === employeeId);
  const others = list.filter((s) => !s.closedAt && s !== mine);
  const done = list.filter((s) => s.closedAt);

  return (
    <div className="stack">
      {mine ? (
        <>
          <div className="toolbar">
            <b>Your till has been open since {when(mine.openedAt)}</b>
            <span className="spacer" />
            <button className="btn outline" onClick={() => setCashMove({ shift: mine, kind: 'in' })}>Put cash in</button>
            <button className="btn outline" onClick={() => setCashMove({ shift: mine, kind: 'out' })}>Take cash out</button>
            <button className="btn primary" onClick={() => setClosing(mine)}>Close till</button>
          </div>
          <SummarySplit live={mine.live} />
          {mine.cashMoves.length ? (
            <Panel title="Cash put in or taken out">
              <div className="table-wrap">
                <table>
                  <thead><tr><th>When</th><th>Reason</th><th className="num">Amount</th></tr></thead>
                  <tbody>
                    {mine.cashMoves.map((m, i) => (
                      <tr key={i}><td>{when(m.at)}</td><td>{m.reason}</td><td className="num mono">{money(m.amount)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}
        </>
      ) : (
        <div className="panel empty-state">
          <Icon name="cash" size={28} />
          <p><b>Your till is closed.</b><br />Count the cash in the drawer, then open the till.</p>
          <button className="btn primary" onClick={() => setOpenTillOpen(true)}>Open till</button>
        </div>
      )}

      {others.length ? (
        <Panel title="Other open tills">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Employee</th><th>Open since</th><th className="num">Expected cash</th><th /></tr></thead>
              <tbody>
                {others.map((s) => (
                  <tr key={s.id}>
                    <td className="strong">{s.user}</td>
                    <td>{when(s.openedAt)}</td>
                    <td className="num mono">{money(s.live.expected)}</td>
                    <td>{can(tenant, 'closeOthers') ? (
                      <button className="btn sm outline" onClick={() => setClosing(s)}>Close</button>
                    ) : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}

      <Panel title="Closed tills">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Employee</th><th>Opened</th><th>Closed</th><th className="num">Expected</th><th className="num">Counted</th><th className="num">Difference</th><th>Notes</th><th /></tr></thead>
            <tbody>
              {done.length ? done.map((s) => (
                <tr key={s.id}>
                  <td className="strong">{s.user}</td>
                  <td>{when(s.openedAt)}</td>
                  <td>{when(s.closedAt || '')}</td>
                  <td className="num mono">{money(s.live.expected)}</td>
                  <td className="num mono">{money(s.counted)}</td>
                  <td className={`num mono strong ${s.difference < 0 ? 'bad' : ''}`}>{money(s.difference)}</td>
                  <td className="dim">{s.notes}</td>
                  <td><button className="btn sm outline" onClick={() => setViewing(s)}>Report</button></td>
                </tr>
              )) : (
                <tr><td colSpan={8} className="empty-state">No closed tills yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {openTillOpen ? (
        <FormModal title="Open your till" button="Open till" onClose={() => setOpenTillOpen(false)}
          onSubmit={async (fd) => {
            const opening = Number(fd.get('opening') || 0);
            await openTill.mutateAsync({ opening });
          }}>
          <Field label="Cash in the drawer now" htmlFor="opening">
            <input id="opening" name="opening" type="number" step="0.01" defaultValue="0" required />
          </Field>
        </FormModal>
      ) : null}

      {cashMove ? (
        <FormModal
          title={cashMove.kind === 'in' ? 'Put cash in' : 'Take cash out'}
          onClose={() => setCashMove(null)}
          onSubmit={async (fd) => {
            await moveCash.mutateAsync({
              id: cashMove.shift.id,
              amount: Number(fd.get('amount') || 0),
              reason: String(fd.get('reason') || ''),
              type: cashMove.kind,
            });
          }}>
          <Field label="Amount" htmlFor="amount">
            <input id="amount" name="amount" type="number" step="0.01" required />
          </Field>
          <Field label="Reason" htmlFor="reason">
            <input id="reason" name="reason"
              placeholder={cashMove.kind === 'in' ? 'More change' : 'Taken to the bank'} />
          </Field>
        </FormModal>
      ) : null}

      {closing ? <CloseTillModal shift={closing} onClose={() => setClosing(null)}
        onSave={(v) => closeTill.mutateAsync(v)} /> : null}

      {viewing ? <ShiftReportModal shift={viewing} onClose={() => setViewing(null)}
        businessName={businessName} /> : null}
    </div>
  );
}

function CloseTillModal({ shift, onClose, onSave }: {
  shift: Shift; onClose: () => void;
  onSave: (v: { id: string; counted: number; notes: string }) => Promise<unknown>;
}) {
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const diff = counted === '' ? null : round2(Number(counted) - shift.live.expected);
  return (
    <FormModal title="Close till" button="Close till" onClose={onClose}
      onSubmit={async () => { await onSave({ id: shift.id, counted: Number(counted), notes }); }}>
      <SummarySplit live={shift.live} />
      <div className="grid cols-2" style={{ marginTop: 14 }}>
        <Field label="Cash you counted" htmlFor="cl-c"
          hint={diff === null ? '' : diff === 0 ? 'Matches.' : diff < 0 ? `Short by ${money(-diff)}` : `Over by ${money(diff)}`}>
          <input id="cl-c" type="number" min="0" step="0.01" required
            value={counted} onChange={(e) => setCounted(e.target.value)} />
        </Field>
        <Field label="Notes" htmlFor="cl-n" optional>
          <input id="cl-n" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
    </FormModal>
  );
}

function ShiftReportModal({ shift, businessName, onClose }: {
  shift: Shift; businessName: string; onClose: () => void;
}) {
  return (
    <Modal title="Till report" onClose={onClose} footer={
      <button type="button" className="btn outline" onClick={() => window.print()}>
        <Icon name="print" />Print
      </button>
    }>
      <div id="print-area">
        <div className="doc">
          <h2>{businessName}</h2>
          <p>{shift.user}<br />{when(shift.openedAt)} to {when(shift.closedAt || '')}</p>
          <SummarySplit live={shift.summary} closed={shift} />
          {shift.notes ? <p>{shift.notes}</p> : null}
        </div>
      </div>
    </Modal>
  );
}
