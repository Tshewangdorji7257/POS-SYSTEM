// Ports js/services.js:SCREENS.jobs (93-112). Job list + create/edit + view
// with parts, status changes, and print-job-card. Billing navigates back to
// POS so the payment modal there handles the receipt.

import { useMemo, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Icon } from '../../../components/Icon';
import { Modal } from '../../../components/Modal';
import { FormModal } from '../../../components/FormModal';
import { Field } from '../../../components/Field';
import { SearchBox } from '../../../components/SearchBox';
import { StatusPill } from '../../../components/StatusPill';
import { Barcode } from '../../../components/Barcode';
import { api } from '../../api';
import { money } from '../../currency';
import { fmtDate } from '../../format';
import { todayISO } from '../../time';
import { Catalog } from '../../shared';
import { useSessionStore } from '../../../store/session';
import { useUiStore } from '../../../store/ui';
import type { BootstrapPayload } from '../../tenant';

interface JobPart { id: string; productId?: string; name: string; qty: number; price: number }
interface JobEvent { at: string; byName: string; text: string }
interface Job {
  id: string; no: string; status: string;
  customer: string; customerId: string; phone?: string;
  item: string; brand?: string; serial?: string; accessories?: string;
  fault: string; diagnosis?: string;
  technicianId?: string; technician?: string;
  due?: string; estimate?: number; labour: number;
  warrantyDays?: number; warrantyUntil?: string; underWarranty?: boolean;
  parts: JobPart[]; events: JobEvent[];
  saleId?: string; invoiceNo?: string;
  createdAt: string;
}
interface Product { id: string; name: string; tracking?: string; stock?: number; untracked?: boolean; sellable?: boolean }

function round2(n: number) { return Math.round(Number((Number(n) * 100).toPrecision(12))) / 100; }

const jobTotal = (j: Job) => round2(Number(j.labour || 0) + j.parts.reduce((s, p) => s + p.price * p.qty, 0));

export function Jobs() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>('open');
  const [mine, setMine] = useState(false);
  const [editing, setEditing] = useState<Job | 'new' | null>(null);
  const [viewing, setViewing] = useState<Job | null>(null);

  const q = useQuery({
    queryKey: ['jobs'],
    queryFn: () => api<Job[]>('GET', '/jobs'),
    staleTime: 15_000,
  });

  const t = todayISO();
  const needle = search.trim().toLowerCase();
  const rows = (q.data || []).filter((j) => {
    const open = status === 'open' ? !['Delivered', 'Cancelled'].includes(j.status)
      : !status || j.status === status;
    const hitsMine = !mine || j.technicianId === employee?.id;
    const hitsSearch = !needle || [j.no, j.customer, j.item, j.serial || ''].join(' ').toLowerCase().includes(needle);
    return open && hitsMine && hitsSearch;
  });

  const tech = employee?.role === 'Technician';

  // Keep "viewing" in sync when the underlying list refetches.
  const current = viewing && (q.data || []).find((j) => j.id === viewing.id) || viewing;

  return (
    <>
      <div className="toolbar">
        <SearchBox placeholder="Job, customer, device or serial" ariaLabel="Search jobs"
          value={search} onChange={setSearch} />
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="open">Open jobs</option>
          <option value="">All jobs</option>
          {Catalog.JOB_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        {tech ? (
          <label className="check">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only mine
          </label>
        ) : null}
        <span className="spacer" />
        <button className="btn primary" onClick={() => setEditing('new')}>
          <Icon name="plus" />New job
        </button>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Job</th><th>Customer</th><th>Device</th><th>Fault</th>
              <th>Technician</th><th>Promised</th><th>Status</th>
              <th className="num">Bill before GST</th><th />
            </tr>
          </thead>
          <tbody>
            {!q.data ? <tr><td colSpan={9} className="empty-state">Loading…</td></tr>
              : rows.length ? rows.map((j) => (
                <tr key={j.id} className="clickable" onClick={() => setViewing(j)}>
                  <td className="mono strong">{j.no}</td>
                  <td>{j.customer}<small className="dim" style={{ display: 'block' }}>{j.phone || ''}</small></td>
                  <td>{j.item}
                    <small className="dim" style={{ display: 'block' }}>
                      {[j.brand, j.serial].filter(Boolean).join(' · ')}
                    </small>
                    {j.underWarranty ? <span className="pill status-Completed">Warranty</span> : null}
                  </td>
                  <td className="dim">{j.fault}</td>
                  <td>{j.technician || 'Nobody yet'}</td>
                  <td className={`nowrap ${j.due && j.due < t && !['Ready', 'Delivered', 'Cancelled'].includes(j.status) ? 'bad' : ''}`}>
                    {j.due ? fmtDate(j.due) : ''}
                  </td>
                  <td><StatusPill status={j.status} /></td>
                  <td className="num mono">{money(jobTotal(j))}</td>
                  <td><button className="btn sm outline">Open</button></td>
                </tr>
              )) : <tr><td colSpan={9} className="empty-state">No jobs here.</td></tr>}
          </tbody>
        </table>
      </div>

      {editing ? (
        <JobFormModal job={editing === 'new' ? null : editing}
          customers={(tenant.customers as Array<{ id: string; name: string; phone?: string; active?: boolean }>) || []}
          technicians={((tenant.staff as Array<{ id: string; name: string; role: string }>) || [])
            .filter((s) => s.role === 'Technician')}
          onClose={() => setEditing(null)}
          onSaved={(j) => { setEditing(null); if (!editing || editing === 'new') setViewing(j); }} />
      ) : null}

      {current ? <JobDetailModal job={current} tenant={tenant}
        onClose={() => setViewing(null)}
        onEdit={() => { setEditing(current); setViewing(null); }} /> : null}
    </>
  );
}

function JobFormModal({ job, customers, technicians, onClose, onSaved }: {
  job: Job | null;
  customers: Array<{ id: string; name: string; phone?: string; active?: boolean }>;
  technicians: Array<{ id: string; name: string }>;
  onClose: () => void; onSaved: (job: Job) => void;
}) {
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<Job>(job ? 'PUT' : 'POST', '/jobs' + (job ? '/' + job.id : ''), body),
    onSuccess: (r) => {
      toast(`${r.no} saved.${!job && r.underWarranty ? ' This device is still under warranty.' : ''}`);
      qc.invalidateQueries({ queryKey: ['jobs'] });
      onSaved(r);
    },
    onError: (e: Error) => toast(e.message),
  });

  return (
    <FormModal title={job ? `Edit ${job.no}` : 'New repair job'} wide onClose={onClose}
      onSubmit={async (fd) => {
        const body: Record<string, unknown> = {
          item: String(fd.get('item') || ''),
          brand: String(fd.get('brand') || ''),
          serial: String(fd.get('serial') || ''),
          accessories: String(fd.get('accessories') || ''),
          fault: String(fd.get('fault') || ''),
          diagnosis: String(fd.get('diagnosis') || ''),
          technicianId: String(fd.get('technicianId') || ''),
          due: String(fd.get('due') || ''),
          estimate: fd.get('estimate') ? Number(fd.get('estimate')) : undefined,
          labour: fd.get('labour') ? Number(fd.get('labour')) : 0,
          warrantyDays: fd.get('warrantyDays') ? Number(fd.get('warrantyDays')) : undefined,
        };
        if (!job) {
          const customerId = String(fd.get('customerId') || '');
          if (!customerId) { toast('Choose a customer.'); throw new Error('Choose a customer.'); }
          body.customerId = customerId;
        }
        await save.mutateAsync(body);
      }}>
      {!job ? (
        <Field label="Customer" htmlFor="j-c">
          <select id="j-c" name="customerId" required>
            <option value="">Choose…</option>
            {customers.filter((c) => c.active !== false).map((c) => (
              <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ''}</option>
            ))}
          </select>
        </Field>
      ) : null}
      <Field label="Device or item" htmlFor="j-i">
        <input id="j-i" name="item" required placeholder="e.g. Phone" defaultValue={job?.item || ''} />
      </Field>
      <Field label="Brand and model" htmlFor="j-b" optional>
        <input id="j-b" name="brand" defaultValue={job?.brand || ''} />
      </Field>
      <Field label="Serial / IMEI" htmlFor="j-s" hint="Used to check the warranty" optional>
        <input id="j-s" name="serial" defaultValue={job?.serial || ''} />
      </Field>
      <Field label="Left with it" htmlFor="j-a" optional>
        <input id="j-a" name="accessories" placeholder="Charger, case" defaultValue={job?.accessories || ''} />
      </Field>
      <Field label="Fault" htmlFor="j-f" full>
        <textarea id="j-f" name="fault" rows={2} required defaultValue={job?.fault || ''} />
      </Field>
      <Field label="Diagnosis" htmlFor="j-d" optional full>
        <textarea id="j-d" name="diagnosis" rows={2} defaultValue={job?.diagnosis || ''} />
      </Field>
      <Field label="Technician" htmlFor="j-t">
        <select id="j-t" name="technicianId" defaultValue={job?.technicianId || ''}>
          <option value="">Nobody yet</option>
          {technicians.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>
      <Field label="Promised for" htmlFor="j-du" optional>
        <input id="j-du" name="due" type="date" defaultValue={job?.due || ''} />
      </Field>
      <Field label="Estimate given" htmlFor="j-es" optional>
        <input id="j-es" name="estimate" type="number" step="0.01" defaultValue={job?.estimate || ''} />
      </Field>
      <Field label="Labour charge" htmlFor="j-la" optional>
        <input id="j-la" name="labour" type="number" step="0.01" defaultValue={job?.labour || ''} />
      </Field>
      <Field label="Repair warranty in days" htmlFor="j-w" optional>
        <input id="j-w" name="warrantyDays" type="number" step="1" defaultValue={job?.warrantyDays || ''} />
      </Field>
    </FormModal>
  );
}

function JobDetailModal({ job, tenant, onClose, onEdit }: {
  job: Job; tenant: BootstrapPayload; onClose: () => void; onEdit: () => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);
  const live = !['Delivered', 'Cancelled'].includes(job.status);
  const nextStatuses = Catalog.JOB_STATUSES.filter((s) => s !== 'Delivered' && s !== job.status);

  const [partId, setPartId] = useState('');
  const [partQty, setPartQty] = useState('1');
  const [serials, setSerials] = useState('');
  const [nextStatus, setNextStatus] = useState<string>('Ready');
  const [printing, setPrinting] = useState(false);

  const products = useMemo(
    () => ((tenant.products as Product[]) || []).filter((p) => p.sellable !== false),
    [tenant.products],
  );
  const partProduct = products.find((p) => p.id === partId);

  const parts = useMutation({
    mutationFn: (v: { method: 'POST' | 'DELETE'; url: string; body?: unknown }) =>
      api(v.method, v.url, v.body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['jobs'] });
      setPartId(''); setPartQty('1'); setSerials('');
    },
    onError: (e: Error) => toast(e.message),
  });

  function addPart() {
    if (!partId) { toast('Choose a part from the list.'); return; }
    const isSerial = partProduct?.tracking === 'serial';
    const list = isSerial ? serials.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean) : undefined;
    parts.mutate({
      method: 'POST', url: `/jobs/${job.id}/parts`,
      body: { productId: partId, qty: list ? list.length : Number(partQty || 1), serials: list },
    });
  }

  function changeStatus() {
    parts.mutate({ method: 'POST', url: `/jobs/${job.id}/status`, body: { status: nextStatus } });
  }

  function bill() {
    navigate(`/pos?job=${job.id}`);
  }

  if (printing) {
    return <PrintJobCard job={job} businessName={tenant.business.name}
      businessAddress={(tenant.business as unknown as { address?: string }).address || ''}
      businessPhone={(tenant.business as unknown as { phone?: string }).phone || ''}
      onClose={() => setPrinting(false)} />;
  }

  return (
    <Modal title={job.no} wide onClose={onClose}>
      <div className="split even">
        <dl className="statlist">
          <div><dt>Customer</dt><dd>{job.customer}</dd></div>
          <div><dt>Device</dt><dd>{[job.item, job.brand].filter(Boolean).join(', ')}</dd></div>
          <div><dt>Serial / IMEI</dt><dd className="mono">{job.serial || ''}</dd></div>
          <div><dt>Left with it</dt><dd>{job.accessories || ''}</dd></div>
        </dl>
        <dl className="statlist">
          <div><dt>Status</dt><dd><StatusPill status={job.status} /></dd></div>
          <div><dt>Technician</dt><dd>{job.technician || 'Nobody yet'}</dd></div>
          <div><dt>Promised for</dt><dd>{job.due ? fmtDate(job.due) : ''}</dd></div>
          <div><dt>Estimate</dt><dd className="mono">{job.estimate ? money(job.estimate) : ''}</dd></div>
        </dl>
      </div>
      <p><b>Fault:</b> {job.fault}</p>
      {job.diagnosis ? <p><b>Diagnosis:</b> {job.diagnosis}</p> : null}
      {job.underWarranty ? (
        <div className="alert-banner ok">
          <span>This device was under warranty when it came in. Set the labour charge to match.</span>
        </div>
      ) : null}

      <div className="table-wrap">
        <table>
          <thead><tr><th>Parts and labour</th><th className="num">Quantity</th><th className="num">Price</th><th className="num">Total</th><th /></tr></thead>
          <tbody>
            {job.parts.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td className="num">{p.qty}</td>
                <td className="num mono">{money(p.price)}</td>
                <td className="num mono">{money(p.price * p.qty)}</td>
                <td>{live ? (
                  <button type="button" className="icon-btn sm danger" aria-label={`Put back ${p.name}`}
                    onClick={() => parts.mutate({ method: 'DELETE', url: `/jobs/${job.id}/parts/${p.id}` })}>
                    <Icon name="trash" size={16} />
                  </button>
                ) : null}</td>
              </tr>
            ))}
            <tr><td>Labour</td><td /><td /><td className="num mono">{money(job.labour)}</td><td /></tr>
            <tr><td className="strong">Total before GST</td><td /><td />
              <td className="num mono strong">{money(jobTotal(job))}</td><td /></tr>
          </tbody>
        </table>
      </div>

      {live ? (
        <>
          <div className="line-row">
            <select className="grow" value={partId} onChange={(e) => setPartId(e.target.value)} aria-label="Part">
              <option value="">Add a part from stock…</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {partProduct?.tracking === 'serial' ? (
              <input placeholder="Serial number" aria-label="Serial number"
                value={serials} onChange={(e) => setSerials(e.target.value)} />
            ) : (
              <input type="number" min="0" step="any" className="num-in" aria-label="Quantity"
                value={partQty} onChange={(e) => setPartQty(e.target.value)} />
            )}
            <button type="button" className="btn outline" onClick={addPart}>Add part</button>
          </div>
          <div className="row wrap job-actions">
            <select aria-label="New status" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
              {nextStatuses.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <button type="button" className="btn outline" onClick={changeStatus}>Change status</button>
            <button type="button" className="btn outline" onClick={onEdit}>Edit</button>
            {job.status === 'Ready' ? (
              <button type="button" className="btn primary" onClick={bill}>Bill and hand over</button>
            ) : null}
          </div>
        </>
      ) : job.saleId ? (
        <div className="row wrap job-actions">
          <button type="button" className="btn outline" onClick={() => {
            onClose(); navigate(`/invoices/${job.saleId}`);
          }}>Receipt {job.invoiceNo}</button>
          {job.warrantyUntil ? <span>Repair warranty until {fmtDate(job.warrantyUntil)}</span> : null}
        </div>
      ) : null}

      <button type="button" className="btn sm ghost" onClick={() => setPrinting(true)}>
        <Icon name="print" size={16} />Print job card
      </button>

      <h3 className="sub-h">History</h3>
      <div className="mini-list">
        {job.events.map((e, k) => (
          <div key={k} className="mini-row">
            <span className="grow">{e.text}</span>
            <small>{e.byName}, {fmtWhen(e.at)}</small>
          </div>
        ))}
      </div>
    </Modal>
  );
}

function fmtWhen(iso: string) {
  if (!iso) return '';
  const d = new Date(Date.parse(iso) + 6 * 3600e3).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`;
}

function PrintJobCard({ job, businessName, businessAddress, businessPhone, onClose }: {
  job: Job; businessName: string; businessAddress: string; businessPhone: string;
  onClose: () => void;
}) {
  return (
    <Modal title={job.no} onClose={onClose} footer={
      <button type="button" className="btn primary" onClick={() => window.print()}>
        <Icon name="print" />Print
      </button>
    }>
      <div id="print-area">
        <div className="doc">
          <h2>Job card {job.no}</h2>
          <p><b>{businessName}</b><br />{businessAddress}<br />{businessPhone}</p>
          <p>Customer: <b>{job.customer}</b> {job.phone || ''}<br />
            Received: {fmtWhen(job.createdAt)}<br />
            Device: {[job.item, job.brand, job.serial].filter(Boolean).join(', ')}<br />
            Left with it: {job.accessories || 'Nothing'}</p>
          <p>Fault: {job.fault}</p>
          {job.estimate ? <p>Estimate: {money(job.estimate)}</p> : null}
          {job.due ? <p>Promised for: {fmtDate(job.due)}</p> : null}
          <Barcode code={job.no} />
          <p style={{ marginTop: 40 }}>Customer’s signature: ____________________</p>
        </div>
      </div>
    </Modal>
  );
}
