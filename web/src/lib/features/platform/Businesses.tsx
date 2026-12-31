import { useState } from 'react';
import { Icon } from '../../../components/Icon';
import { SearchBox } from '../../../components/SearchBox';
import { StatusPill } from '../../../components/StatusPill';
import { toCsv, downloadBlob } from '../../csv';
import { fmtDate } from '../../format';
import { BusinessDetail } from './BusinessDetail';
import { DemoSwitch, DemoTag, PhoneLink } from './parts';
import { daysLeft, endText, endingSoon, real, type ScreenProps } from './shared';

const NONE = { q: '', type: '', plan: '', status: '' };

export function Businesses(props: ScreenProps & { id: string }) {
  const { d, demo, setDemo, go, id } = props;
  const [f, setF] = useState(NONE);
  const one = id ? d.businesses.find((b) => b.id === id) : undefined;
  if (one) return <BusinessDetail key={one.id} d={d} b={one} onBack={() => go('businesses')} />;

  const pool = real(d.businesses, demo);
  const types = [...new Map(pool.map((b) => [b.type, b.typeLabel])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const needle = f.q.trim().toLowerCase();
  const rows = pool.filter((b) => (!f.type || b.type === f.type) && (!f.plan || b.subscription.plan === f.plan)
    && (!f.status || (f.status === 'soon' ? endingSoon(b) : b.subscription.status === f.status))
    && (!needle || [b.name, b.ownerName, b.email, b.phone, b.id].join(' ').toLowerCase().includes(needle)));
  const filtered = !!(needle || f.type || f.plan || f.status);

  function exportCsv() {
    downloadBlob(toCsv(['Business', 'Business ID', 'Type', 'Owner', 'Phone', 'Email', 'Plan', 'Status', 'Ends', 'Demo'],
      rows.map((b) => [b.name, b.id, b.typeLabel, b.ownerName, b.phone || '', b.email || '', b.subscription.plan, b.subscription.status, b.subscription.expiresAt ? fmtDate(b.subscription.expiresAt) : '', b.isDemo ? 'Yes' : 'No'])), 'businesses.csv');
  }

  return (
    <>
      <div className="toolbar">
        <SearchBox value={f.q} onChange={(q) => setF({ ...f, q })} placeholder="Name, owner, phone, email or ID" ariaLabel="Search businesses" />
        <select aria-label="Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
          <option value="">All types</option>{types.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select aria-label="Plan" value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}>
          <option value="">All plans</option>{d.plans.map((p) => <option key={p.name}>{p.name}</option>)}
        </select>
        <select aria-label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          <option value="">All statuses</option><option value="soon">Ending in 7 days</option>
          {['Active', 'Trial', 'Expired', 'Suspended', 'Cancelled'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <span className="spacer" />
        <button className="btn outline" onClick={exportCsv} disabled={!rows.length}><Icon name="download" />CSV</button>
      </div>
      <div className="row between wrap pf-count">
        <span className="dim">{rows.length} business{rows.length === 1 ? '' : 'es'}{filtered ? <> <button className="link-btn" onClick={() => setF(NONE)}>Clear filters</button></> : null}</span>
        <DemoSwitch list={d.businesses} demo={demo} setDemo={setDemo} />
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Business</th><th>Type</th><th>Owner</th><th>Plan</th><th>Status</th><th>Ends</th><th /></tr></thead>
          <tbody>
            {rows.length ? rows.map((b) => {
              const n = daysLeft(b), soon = endingSoon(b);
              return (
                <tr key={b.id} className="clickable" onClick={() => go('businesses', { id: b.id })}>
                  <td className="strong">{b.name} {b.isDemo ? <DemoTag /> : null}<small className="mono dim" style={{ display: 'block' }}>{b.id}</small></td>
                  <td>{b.typeLabel}</td>
                  <td>{b.ownerName}<small style={{ display: 'block' }}><PhoneLink phone={b.phone} /></small></td>
                  <td>{b.subscription.plan}</td>
                  <td><StatusPill status={b.subscription.status} /></td>
                  <td className="nowrap">{b.subscription.expiresAt ? fmtDate(b.subscription.expiresAt) : 'No end date'}{soon ? <small className="warnc" style={{ display: 'block' }}>{endText(n!)}</small> : null}</td>
                  <td className="num"><button className="btn sm outline" aria-label={`Manage ${b.name}`} onClick={(e) => { e.stopPropagation(); go('businesses', { id: b.id }); }}>Manage</button></td>
                </tr>
              );
            }) : <tr><td colSpan={7} className="empty-state">{filtered ? 'No businesses match.' : 'No businesses yet.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
