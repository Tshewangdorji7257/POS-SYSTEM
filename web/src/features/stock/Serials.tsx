// Ports js/stock.js:SCREENS.serials (152-154). Search + table of /serials.
// The repairs-history modal lands in 5c.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SearchBox } from '../../components/SearchBox';
import { Modal } from '../../components/Modal';
import { api, ApiFail } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { todayISO } from '../../lib/time';
import { useUiStore } from '../../store/ui';

interface RepairJob {
  no: string; createdAt: string; fault: string; diagnosis: string;
  status: string; warrantyUntil?: string;
}
interface RepairHistory { jobs: RepairJob[] }

interface Serial {
  id: string; serial: string; product: string; status: string; branch: string;
  customer?: string; saleId?: string; invoiceNo?: string; warrantyUntil?: string;
}

export function Serials() {
  const [q, setQ] = useState('');
  const [historyId, setHistoryId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['serials', q.trim()],
    queryFn: () => api<Serial[]>('GET', `/serials?q=${encodeURIComponent(q.trim())}`),
    staleTime: 15_000,
  });
  const today = todayISO();
  return (
    <>
      <div className="toolbar">
        <SearchBox id="ser-q" placeholder="Serial, IMEI, product or invoice"
          ariaLabel="Search serial numbers" value={q} onChange={setQ} />
      </div>
      {!query.data ? <div className="loading-state" role="status"><span className="spin" />Loading…</div> : (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Serial / IMEI</th><th>Product</th><th>State</th><th>Branch</th>
                  <th>Sold to</th><th>Invoice</th><th>Warranty until</th><th />
                </tr>
              </thead>
              <tbody>
                {query.data.length ? query.data.map((s) => (
                  <tr key={s.id}>
                    <td className="mono strong">{s.serial}</td>
                    <td>{s.product}</td>
                    <td><span className={`pill ${s.status === 'In stock' ? 'status-Completed' : ''}`}>{s.status}</span></td>
                    <td>{s.branch}</td>
                    <td>{s.customer || (s.saleId ? 'Walk-in' : '')}</td>
                    <td className="mono">{s.invoiceNo || ''}</td>
                    <td className={s.warrantyUntil && s.warrantyUntil < today ? 'bad' : ''}>
                      {s.warrantyUntil ? fmtDate(s.warrantyUntil) : ''}
                    </td>
                    <td>
                      <button className="btn sm outline" onClick={() => setHistoryId(s.id)}>Repairs</button>
                    </td>
                  </tr>
                )) : <tr><td colSpan={8} className="empty-state">No serial numbers yet. They’re recorded when you receive products tracked by serial number.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="hint">Latest 300.</p>
        </>
      )}
      {historyId ? <RepairHistoryModal id={historyId} onClose={() => setHistoryId(null)} /> : null}
    </>
  );
}

function RepairHistoryModal({ id, onClose }: { id: string; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const q = useQuery({
    queryKey: ['serial-history', id],
    queryFn: () => api<RepairHistory>('GET', `/serials/${id}/history`),
  });
  // Surface fetch errors as a toast + close, matching the vanilla catch.
  if (q.error) {
    toast(q.error instanceof ApiFail ? q.error.message : 'Could not load history.');
    onClose();
    return null;
  }
  const footer = (
    <button type="button" className="btn outline" onClick={onClose}>Close</button>
  );
  return (
    <Modal title="Repair history" onClose={onClose} footer={footer}>
      {!q.data ? <div className="loading-state" role="status"><span className="spin" />Loading…</div> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Job</th><th>Date</th><th>Fault</th><th>Diagnosis</th><th>Status</th><th>Warranty until</th></tr>
            </thead>
            <tbody>
              {q.data.jobs.length ? q.data.jobs.map((j) => (
                <tr key={j.no}>
                  <td className="mono">{j.no}</td>
                  <td>{fmtDate(j.createdAt)}</td>
                  <td>{j.fault}</td>
                  <td>{j.diagnosis}</td>
                  <td>{j.status}</td>
                  <td>{j.warrantyUntil ? fmtDate(j.warrantyUntil) : ''}</td>
                </tr>
              )) : <tr><td colSpan={6} className="empty-state">No repairs recorded.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
