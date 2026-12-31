import { useState } from 'react';
import { SearchBox } from '../../../components/SearchBox';
import { whenShort, type ScreenProps } from './shared';

// The stored text is worded for the business; here the administrator already has a column.
const plain = (s: string) => { const t = s.replace(/^Changed by the platform: /, ''); return t.charAt(0).toUpperCase() + t.slice(1); };

export function Activity({ d, go }: ScreenProps) {
  const [q, setQ] = useState(''), [who, setWho] = useState('');
  const all = d.activity || [];
  const names = [...new Set(all.map((a) => a.byName))].sort(), needle = q.trim().toLowerCase();
  const rows = all.filter((a) => (!who || a.byName === who) && (!needle || `${a.business || ''} ${a.detail}`.toLowerCase().includes(needle)));
  return (
    <>
      <p className="lead">What each administrator changed. The latest 200 changes are shown, starting from when this record was added.</p>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Business or change" ariaLabel="Search activity" />
        {names.length > 1 ? <select aria-label="Administrator" value={who} onChange={(e) => setWho(e.target.value)}><option value="">All administrators</option>{names.map((n) => <option key={n}>{n}</option>)}</select> : null}
      </div>
      <div className="table-wrap"><table className="pf-log">
        <thead><tr><th>When</th><th>Administrator</th><th>Business</th><th>What changed</th></tr></thead>
        <tbody>{rows.length ? rows.map((a) => (
          <tr key={a.id}><td className="nowrap">{whenShort(a.at)}</td><td className="strong">{a.byName}</td>
            <td>{a.businessId ? <button className="pf-name" onClick={() => go('businesses', { id: a.businessId! })}>{a.business}</button> : <span className="dim">All on the plan</span>}</td><td>{plain(a.detail)}</td></tr>
        )) : <tr><td colSpan={4} className="empty-state">{all.length ? 'Nothing matches.' : 'No changes recorded yet.'}</td></tr>}</tbody>
      </table></div>
    </>
  );
}
