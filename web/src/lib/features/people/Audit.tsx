// Audit log. Ports script.js:screenAudit.
import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { SearchBox } from '../../../components/SearchBox';
import type { BootstrapPayload } from '../../tenant';

interface Log { id: string; at: string; by: string; action: string; detail?: string }

export function Audit() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const [q, setQ] = useState('');
  const rows = ((tenant.auditLogs as unknown as Log[]) || []).filter((l) => `${l.by} ${l.action} ${l.detail || ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <div className="toolbar"><SearchBox placeholder="Search activity" value={q} onChange={setQ} /><span className="hint">Latest 200 entries</span></div>
      <div className="table-wrap"><table>
        <thead><tr><th>When</th><th>By</th><th>Action</th><th>Detail</th></tr></thead>
        <tbody>{rows.length ? rows.map((l) => (
          <tr key={l.id}><td className="mono dim nowrap">{new Date(l.at).toLocaleString('en-GB')}</td><td>{l.by}</td><td className="strong">{l.action}</td><td className="dim">{l.detail || ''}</td></tr>
        )) : <tr><td colSpan={4} className="empty-state">{q ? 'Nothing matches your search.' : 'No activity recorded yet.'}</td></tr>}</tbody>
      </table></div>
    </>
  );
}
