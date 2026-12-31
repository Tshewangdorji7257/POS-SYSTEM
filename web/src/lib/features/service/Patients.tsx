// Ports js/services.js:SCREENS.patients (69-82). Two routes: the patient list
// and the per-patient record. Private — gated by the `patients` module on the
// route wrapper; every open writes to the audit log on the server.

import { useMemo, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Icon } from '../../../components/Icon';
import { Panel } from '../../../components/Panel';
import { SearchBox } from '../../../components/SearchBox';
import { StatusPill } from '../../../components/StatusPill';
import { FormModal } from '../../../components/FormModal';
import { Field } from '../../../components/Field';
import { api } from '../../api';
import { fmtDate } from '../../format';
import { todayISO } from '../../time';
import { isAdmin } from '../../permissions';
import { useSessionStore } from '../../../store/session';
import { useUiStore } from '../../../store/ui';
import type { BootstrapPayload } from '../../tenant';

interface PatientRow {
  id: string; patientNo: string; name: string; phone: string;
  gender: string; dob?: string; lastVisit?: string;
}

interface Patient {
  id: string; patientNo: string; name: string; phone?: string; address?: string;
  dob?: string; gender?: string; bloodGroup?: string;
  emergencyContact?: string; allergies?: string; conditions?: string;
}
interface Consultation {
  id: string; date: string; doctor: string; doctorId: string;
  complaint?: string; vitals?: string; diagnosis?: string; treatment?: string; followUp?: string;
}
interface RxItem { medicine: string; dose?: string; duration?: string }
interface Prescription {
  id: string; no: string; date: string; items: RxItem[];
  patientName: string; doctorName: string; doctorReg?: string; notes?: string;
  timesUsed?: number;
}
interface ApptMini { date: string; start: string; service: string; status: string }
interface PatientRecord {
  patient: Patient;
  consultations: Consultation[];
  prescriptions: Prescription[];
  appointments: ApptMini[];
}

function age(dob?: string) {
  if (!dob) return '';
  const t = todayISO();
  return Number(t.slice(0, 4)) - Number(dob.slice(0, 4))
    - (t.slice(5) < dob.slice(5) ? 1 : 0);
}

export function Patients() {
  const navigate = useNavigate();
  const toast = useUiStore((s) => s.showToast);
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);

  const q = useQuery({
    queryKey: ['patients'],
    queryFn: () => api<PatientRow[]>('GET', '/patients'),
    staleTime: 30_000,
  });

  const reg = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<{ id: string }>('POST', '/patients', body),
    onSuccess: (r) => { toast('Patient registered.'); setAdding(false);
      qc.invalidateQueries({ queryKey: ['patients'] }); navigate(`/patients/${r.id}`); },
    onError: (e: Error) => toast(e.message),
  });

  const needle = search.trim().toLowerCase();
  const rows = (q.data || []).filter((p) => !needle
    || [p.name, p.phone, p.patientNo].join(' ').toLowerCase().includes(needle));

  return (
    <>
      <p className="lead">Private. Only staff with the Patient records permission can open this, and every record opened is written to the audit log.</p>
      <div className="toolbar">
        <SearchBox placeholder="Name, phone or patient number" ariaLabel="Search patients"
          value={search} onChange={setSearch} />
        <span className="spacer" />
        <button className="btn primary" onClick={() => setAdding(true)}>
          <Icon name="plus" />Register patient
        </button>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Number</th><th>Patient</th><th>Phone</th><th>Gender</th>
              <th className="num">Age</th><th>Last visit</th><th /></tr>
          </thead>
          <tbody>
            {!q.data ? <tr><td colSpan={7} className="empty-state">Loading…</td></tr>
              : rows.length ? rows.map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.patientNo}</td>
                  <td className="strong">{p.name}</td>
                  <td className="mono">{p.phone}</td>
                  <td>{p.gender}</td>
                  <td className="num">{age(p.dob)}</td>
                  <td>{p.lastVisit ? fmtDate(p.lastVisit) : ''}</td>
                  <td><Link to={`/patients/${p.id}`} className="btn sm outline">Open record</Link></td>
                </tr>
              )) : <tr><td colSpan={7} className="empty-state">{needle ? 'No match.' : 'No patients yet.'}</td></tr>}
          </tbody>
        </table>
      </div>

      {adding ? (
        <PatientForm onClose={() => setAdding(false)}
          onSave={(v) => reg.mutateAsync(v)} />
      ) : null}
    </>
  );
}

export function PatientRecord() {
  const { pid = '' } = useParams();
  const [sp] = useSearchParams();
  const appt = sp.get('appt') || '';
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);
  const employee = useSessionStore((s) => s.employee);

  const [editDetails, setEditDetails] = useState(false);
  const [consult, setConsult] = useState<Consultation | 'new' | null>(null);
  const [rxOpen, setRxOpen] = useState(false);
  const [printing, setPrinting] = useState<Prescription | null>(null);
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();

  const q = useQuery({
    queryKey: ['patients', pid],
    queryFn: () => api<PatientRecord>('GET', `/patients/${pid}`),
    retry: false,
  });

  const register = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<{ id: string }>('POST', '/patients', { ...body, customerId: pid }),
    onSuccess: () => { toast('Patient registered.'); qc.invalidateQueries({ queryKey: ['patients', pid] }); },
    onError: (e: Error) => toast(e.message),
  });

  const edit = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('PUT', `/patients/${pid}`, body),
    onSuccess: () => { toast('Changes saved.'); setEditDetails(false);
      qc.invalidateQueries({ queryKey: ['patients', pid] }); },
    onError: (e: Error) => toast(e.message),
  });

  const saveConsult = useMutation({
    mutationFn: (v: { id?: string; body: Record<string, unknown> }) =>
      api(v.id ? 'PUT' : 'POST', '/consultations' + (v.id ? '/' + v.id : ''),
        { ...v.body, customerId: pid, appointmentId: appt || undefined }),
    onSuccess: () => { toast('Consultation saved.'); setConsult(null);
      qc.invalidateQueries({ queryKey: ['patients', pid] }); },
    onError: (e: Error) => toast(e.message),
  });

  // Patient-not-found path: offer to register the customer as a patient.
  if (q.isError) {
    return (
      <div className="panel empty-state">
        <p>This customer isn’t registered as a patient yet.</p>
        <div className="actions">
          <button className="btn primary" onClick={() => register.mutate({ name: '' })}>Register as a patient</button>
          <Link to="/patients" className="btn outline">All patients</Link>
        </div>
      </div>
    );
  }

  if (!q.data) {
    return <div className="loading-state" role="status"><span className="spin" />Loading…</div>;
  }

  const d = q.data;
  const p = d.patient;
  const docs = ((tenant.staff as Array<{ id: string; name: string; role: string }>) || [])
    .filter((s) => s.role === 'Doctor');

  return (
    <div className="stack">
      <div className="toolbar">
        <Link to="/patients" className="btn outline">‹ All patients</Link>
        <span className="spacer" />
        <button className="btn outline" onClick={() => setEditDetails(true)}>Edit details</button>
        <button className="btn outline" onClick={() => setRxOpen(true)}>
          <Icon name="prescriptions" />Prescribe
        </button>
        <button className="btn primary" onClick={() => setConsult('new')}>
          <Icon name="plus" />Add consultation
        </button>
      </div>

      <div className="split">
        <Panel title={p.name}>
          <dl className="statlist">
            <div><dt>Patient number</dt><dd className="mono">{p.patientNo}</dd></div>
            <div><dt>Born</dt><dd>{p.dob ? `${fmtDate(p.dob)} (${age(p.dob)})` : ''}</dd></div>
            <div><dt>Gender</dt><dd>{p.gender || ''}</dd></div>
            <div><dt>Blood group</dt><dd>{p.bloodGroup || ''}</dd></div>
            <div><dt>Phone</dt><dd>{p.phone || ''}</dd></div>
            <div><dt>Emergency contact</dt><dd>{p.emergencyContact || ''}</dd></div>
          </dl>
        </Panel>
        <Panel title="Allergies and conditions">
          <div className="panel-pad">
            <div className={`pt-note ${p.allergies ? 'warn' : ''}`}>
              <b>Allergies</b><p>{p.allergies || 'None recorded'}</p>
            </div>
            <div className="pt-note">
              <b>Long-term conditions</b><p>{p.conditions || 'None recorded'}</p>
            </div>
          </div>
        </Panel>
      </div>

      <Panel title="Consultations">
        {d.consultations.length ? d.consultations.map((c) => (
          <article key={c.id} className="visit">
            <header>
              <b>{fmtDate(c.date)}</b> <span className="dim">{c.doctor}</span>
              {c.doctorId === employee?.id || isAdmin(employee) ? (
                <button className="btn sm ghost" onClick={() => setConsult(c)}>Edit</button>
              ) : null}
            </header>
            {[
              ['Complaint', c.complaint],
              ['Vitals', c.vitals],
              ['Diagnosis', c.diagnosis],
              ['Treatment', c.treatment],
              ['Follow-up', c.followUp ? fmtDate(c.followUp) : ''],
            ].filter(([, v]) => v).map(([l, v], k) => (
              <p key={k}><b>{l}</b> {v}</p>
            ))}
          </article>
        )) : <div className="empty-state">No consultations yet.</div>}
      </Panel>

      <div className="split even">
        <Panel title="Prescriptions">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Number</th><th>Date</th><th>Medicines</th><th /></tr></thead>
              <tbody>
                {d.prescriptions.length ? d.prescriptions.map((x) => (
                  <tr key={x.id}>
                    <td className="mono">{x.no}</td>
                    <td>{fmtDate(x.date)}</td>
                    <td>{x.items.map((i) => i.medicine).join(', ')}</td>
                    <td><button className="btn sm outline" onClick={() => setPrinting(x)}>Print</button></td>
                  </tr>
                )) : <tr><td colSpan={4} className="empty-state">None yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Appointments">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Service</th><th>Status</th></tr></thead>
              <tbody>
                {d.appointments.length ? d.appointments.map((a, k) => (
                  <tr key={k}>
                    <td>{fmtDate(a.date)} {a.start}</td>
                    <td>{a.service}</td>
                    <td><StatusPill status={a.status} /></td>
                  </tr>
                )) : <tr><td colSpan={3} className="empty-state">None yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      {editDetails ? (
        <PatientForm patient={p} onClose={() => setEditDetails(false)}
          onSave={(v) => edit.mutateAsync(v)} />
      ) : null}

      {consult ? (
        <ConsultationModal consult={consult === 'new' ? null : consult}
          doctors={docs} selfId={employee?.id || ''} patientName={p.name}
          onClose={() => setConsult(null)}
          onSave={(id, body) => saveConsult.mutateAsync({ id, body })} />
      ) : null}

      {rxOpen ? (
        <PrescribeModal patientName={p.name} doctorName={employee?.name || ''}
          customerId={pid} products={(tenant.products as Array<{ name: string; kind?: string; active: boolean }>) || []}
          onClose={() => setRxOpen(false)}
          onSaved={() => { setRxOpen(false); qc.invalidateQueries({ queryKey: ['patients', pid] }); }} />
      ) : null}

      {printing ? <RxPrintModal rx={printing} businessName={tenant.business.name}
        businessAddress={(tenant.business as unknown as { address?: string }).address || ''}
        businessPhone={(tenant.business as unknown as { phone?: string }).phone || ''}
        onClose={() => setPrinting(null)} /> : null}
      {void navigate}
    </div>
  );
}

function PatientForm({ patient, onClose, onSave }: {
  patient?: Patient; onClose: () => void;
  onSave: (v: Record<string, unknown>) => Promise<unknown>;
}) {
  const edit = !!patient;
  return (
    <FormModal title={edit ? 'Edit patient' : 'Register patient'} wide onClose={onClose}
      onSubmit={async (fd) => {
        await onSave({
          name: String(fd.get('name') || ''),
          phone: String(fd.get('phone') || ''),
          address: String(fd.get('address') || ''),
          dob: String(fd.get('dob') || ''),
          gender: String(fd.get('gender') || ''),
          bloodGroup: String(fd.get('bloodGroup') || ''),
          emergencyContact: String(fd.get('emergencyContact') || ''),
          allergies: String(fd.get('allergies') || ''),
          conditions: String(fd.get('conditions') || ''),
        });
      }}>
      <Field label="Name" htmlFor="p-n"><input id="p-n" name="name" required defaultValue={patient?.name || ''} /></Field>
      <Field label="Phone" htmlFor="p-p" optional><input id="p-p" name="phone" defaultValue={patient?.phone || ''} /></Field>
      <Field label="Address" htmlFor="p-a" optional><input id="p-a" name="address" defaultValue={patient?.address || ''} /></Field>
      <Field label="Date of birth" htmlFor="p-d" optional>
        <input id="p-d" name="dob" type="date" defaultValue={patient?.dob || ''} />
      </Field>
      <Field label="Gender" htmlFor="p-g">
        <select id="p-g" name="gender" defaultValue={patient?.gender || ''}>
          <option value="">Not given</option>
          <option>Female</option><option>Male</option><option>Other</option>
        </select>
      </Field>
      <Field label="Blood group" htmlFor="p-b">
        <select id="p-b" name="bloodGroup" defaultValue={patient?.bloodGroup || ''}>
          <option value="">Not known</option>
          {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((g) => <option key={g}>{g}</option>)}
        </select>
      </Field>
      <Field label="Emergency contact" htmlFor="p-e" optional>
        <input id="p-e" name="emergencyContact" defaultValue={patient?.emergencyContact || ''} />
      </Field>
      <Field label="Allergies" htmlFor="p-al" optional full>
        <textarea id="p-al" name="allergies" rows={2} defaultValue={patient?.allergies || ''} />
      </Field>
      <Field label="Long-term conditions" htmlFor="p-co" optional full>
        <textarea id="p-co" name="conditions" rows={2} defaultValue={patient?.conditions || ''} />
      </Field>
    </FormModal>
  );
}

function ConsultationModal({ consult, doctors, selfId, patientName, onClose, onSave }: {
  consult: Consultation | null; doctors: Array<{ id: string; name: string }>; selfId: string;
  patientName: string; onClose: () => void;
  onSave: (id: string | undefined, body: Record<string, unknown>) => Promise<unknown>;
}) {
  return (
    <FormModal title={consult ? 'Edit consultation' : `Consultation: ${patientName}`} wide onClose={onClose}
      onSubmit={async (fd) => {
        await onSave(consult?.id, {
          doctorId: String(fd.get('doctorId') || ''),
          complaint: String(fd.get('complaint') || ''),
          vitals: String(fd.get('vitals') || ''),
          followUp: String(fd.get('followUp') || ''),
          diagnosis: String(fd.get('diagnosis') || ''),
          treatment: String(fd.get('treatment') || ''),
        });
      }}>
      {!consult && doctors.length ? (
        <Field label="Doctor" htmlFor="c-d">
          <select id="c-d" name="doctorId" defaultValue={selfId}>
            {doctors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
      ) : null}
      <Field label="Complaint" htmlFor="c-c" full>
        <textarea id="c-c" name="complaint" rows={2} defaultValue={consult?.complaint || ''} />
      </Field>
      <Field label="Vitals" htmlFor="c-v" optional>
        <input id="c-v" name="vitals" placeholder="BP 120/80, temp 37" defaultValue={consult?.vitals || ''} />
      </Field>
      <Field label="Follow-up on" htmlFor="c-f" optional>
        <input id="c-f" name="followUp" type="date" defaultValue={consult?.followUp || ''} />
      </Field>
      <Field label="Diagnosis" htmlFor="c-di" optional full>
        <textarea id="c-di" name="diagnosis" rows={2} defaultValue={consult?.diagnosis || ''} />
      </Field>
      <Field label="Treatment and advice" htmlFor="c-tr" optional full>
        <textarea id="c-tr" name="treatment" rows={3} defaultValue={consult?.treatment || ''} />
      </Field>
    </FormModal>
  );
}

export function Prescriptions() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [printing, setPrinting] = useState<Prescription | null>(null);
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: ['prescriptions'],
    queryFn: () => api<Prescription[]>('GET', '/prescriptions'),
    staleTime: 30_000,
  });

  const products = useMemo(
    () => ((tenant.products as Array<{ name: string; kind?: string; active: boolean }>) || [])
      .filter((p) => p.active && p.kind !== 'service'),
    [tenant.products],
  );
  const employeeName = useSessionStore((s) => s.employee?.name || '');

  const needle = search.trim().toLowerCase();
  const rows = (q.data || []).filter((x) => !needle
    || [x.no, x.patientName, ...x.items.map((i) => i.medicine)].join(' ').toLowerCase().includes(needle));

  return (
    <>
      <div className="toolbar">
        <SearchBox placeholder="Number, patient or medicine" ariaLabel="Search prescriptions"
          value={search} onChange={setSearch} />
        <span className="spacer" />
        <button className="btn primary" onClick={() => setAdding(true)}>
          <Icon name="plus" />Record prescription
        </button>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Number</th><th>Date</th><th>Patient</th><th>Doctor</th>
              <th>Medicines</th><th className="num">Times sold</th><th /></tr>
          </thead>
          <tbody>
            {!q.data ? <tr><td colSpan={7} className="empty-state">Loading…</td></tr>
              : rows.length ? rows.map((x) => (
                <tr key={x.id}>
                  <td className="mono strong">{x.no}</td>
                  <td>{fmtDate(x.date)}</td>
                  <td>{x.patientName}</td>
                  <td>{x.doctorName}
                    {x.doctorReg ? <small className="mono dim" style={{ display: 'block' }}>{x.doctorReg}</small> : null}
                  </td>
                  <td>{x.items.map((i, k) => (
                    <div key={k}>
                      {i.medicine}{i.dose ? `, ${i.dose}` : ''}{i.duration ? `, ${i.duration}` : ''}
                    </div>
                  ))}</td>
                  <td className="num">{x.timesUsed || 0}</td>
                  <td><button className="btn sm outline" onClick={() => setPrinting(x)}>Print</button></td>
                </tr>
              )) : <tr><td colSpan={7} className="empty-state">
                {needle ? 'No match.' : 'No prescriptions yet.'}
              </td></tr>}
          </tbody>
        </table>
      </div>
      <p className="hint">Latest 300. Check the rules for keeping and reporting prescriptions with the Bhutan Food and Drug Authority.</p>

      {adding ? <PrescribeModal patientName="" doctorName={employeeName} customerId=""
        products={products} onClose={() => setAdding(false)}
        onSaved={() => { setAdding(false); qc.invalidateQueries({ queryKey: ['prescriptions'] }); }} /> : null}

      {printing ? <RxPrintModal rx={printing} businessName={tenant.business.name}
        businessAddress={(tenant.business as unknown as { address?: string }).address || ''}
        businessPhone={(tenant.business as unknown as { phone?: string }).phone || ''}
        onClose={() => setPrinting(null)} /> : null}
    </>
  );
}

function PrescribeModal({ patientName, doctorName, customerId, products, onClose, onSaved }: {
  patientName: string; doctorName: string; customerId: string;
  products: Array<{ name: string }>;
  onClose: () => void; onSaved: (r: Prescription) => void;
}) {
  const [rows, setRows] = useState<RxItem[]>([{ medicine: '', dose: '', duration: '' }]);
  const toast = useUiStore((s) => s.showToast);
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Prescription>('POST', '/prescriptions', body),
    onSuccess: (r) => { toast(`${r.no} saved.`); onSaved(r); },
    onError: (e: Error) => toast(e.message),
  });

  return (
    <FormModal title="Prescription" wide onClose={onClose}
      onSubmit={async (fd) => {
        const items = rows.filter((r) => r.medicine.trim());
        if (!items.length) { toast('Add at least one medicine.'); throw new Error('Add at least one medicine.'); }
        await save.mutateAsync({
          patientName: String(fd.get('patientName') || ''),
          doctorName: String(fd.get('doctorName') || ''),
          doctorReg: String(fd.get('doctorReg') || ''),
          date: String(fd.get('date') || todayISO()),
          notes: String(fd.get('notes') || ''),
          items,
          customerId: customerId || undefined,
        });
      }}>
      <div className="grid cols-2">
        <Field label="Patient" htmlFor="px-pn">
          <input id="px-pn" name="patientName" required defaultValue={patientName} />
        </Field>
        <Field label="Doctor" htmlFor="px-dn">
          <input id="px-dn" name="doctorName" required defaultValue={doctorName} />
        </Field>
        <Field label="Doctor’s registration number" htmlFor="px-dr" optional>
          <input id="px-dr" name="doctorReg" />
        </Field>
        <Field label="Date on the prescription" htmlFor="px-d">
          <input id="px-d" name="date" type="date" required defaultValue={todayISO()} />
        </Field>
      </div>
      <datalist id="px-l">
        {products.slice(0, 2000).map((p, k) => <option key={k} value={p.name} />)}
      </datalist>
      {rows.map((r, i) => (
        <div key={i} className="line-row">
          <input className="grow" list="px-l" placeholder="Medicine" aria-label="Medicine"
            value={r.medicine}
            onChange={(e) => setRows(rs => rs.map((x, k) => k === i ? { ...x, medicine: e.target.value } : x))} />
          <input placeholder="Dose, e.g. 1 tablet twice a day" aria-label="Dose"
            value={r.dose || ''}
            onChange={(e) => setRows(rs => rs.map((x, k) => k === i ? { ...x, dose: e.target.value } : x))} />
          <input placeholder="For how long" aria-label="Duration"
            value={r.duration || ''}
            onChange={(e) => setRows(rs => rs.map((x, k) => k === i ? { ...x, duration: e.target.value } : x))} />
          <button type="button" className="icon-btn sm danger" aria-label="Remove row"
            onClick={() => setRows(rs => rs.filter((_, k) => k !== i))}>
            <Icon name="trash" size={16} />
          </button>
        </div>
      ))}
      <button type="button" className="btn sm outline"
        onClick={() => setRows((rs) => [...rs, { medicine: '', dose: '', duration: '' }])}>
        <Icon name="plus" size={16} />Add medicine
      </button>
      <Field label="Notes" htmlFor="px-n" optional>
        <input id="px-n" name="notes" />
      </Field>
    </FormModal>
  );
}

function RxPrintModal({ rx, businessName, businessAddress, businessPhone, onClose }: {
  rx: Prescription; businessName: string; businessAddress: string; businessPhone: string;
  onClose: () => void;
}) {
  return (
    <FormModal title={rx.no} button="Close" onClose={onClose} onSubmit={() => onClose()}>
      <div id="print-area">
        <div className="doc">
          <h2>{businessName}</h2>
          <p>{businessAddress}<br />{businessPhone}</p>
          <p><b>{rx.no}</b>, {fmtDate(rx.date)}<br />Patient: <b>{rx.patientName}</b></p>
          <table>
            <thead><tr><th>Medicine</th><th>Dose</th><th>For</th></tr></thead>
            <tbody>
              {rx.items.map((i, k) => (
                <tr key={k}>
                  <td><b>{i.medicine}</b></td>
                  <td>{i.dose || ''}</td>
                  <td>{i.duration || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rx.notes ? <p>{rx.notes}</p> : null}
          <p style={{ marginTop: 40 }}>
            {rx.doctorName}
            {rx.doctorReg ? <><br />Reg. {rx.doctorReg}</> : null}
          </p>
        </div>
      </div>
      <button type="button" className="btn primary" onClick={() => window.print()}>
        <Icon name="print" />Print
      </button>
    </FormModal>
  );
}
