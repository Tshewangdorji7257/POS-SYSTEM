// Ports js/people.js:109-130 — the platform (SaaS) admin surface.
// One route; tabs are state. All tabs read /platform/overview and write to
// /platform/{claims,businesses,plans}/:id. Sign-out drops the cookie and
// kicks back to the business sign-in page.

import { useMemo, useState } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../components/StatusPill';
import { api } from '../lib/api';
import { brandLogo } from '../lib/shared';
import { money } from '../lib/currency';
import { fmtDate } from '../lib/format';
import { toCsv, downloadBlob } from '../lib/csv';
import { useSessionStore } from '../store/session';
import { useUiStore } from '../store/ui';

type PfTab = 'overview' | 'claims' | 'businesses' | 'plans' | 'reports';

interface Claim {
  id: string; createdAt: string; business: string; plan: string;
  bank: string; reference: string; amount: number; status: 'Pending' | 'Approved' | 'Rejected';
}
interface HistoryRow { at: string; event: string; amount?: number }
interface Business {
  id: string; name: string; typeLabel: string;
  ownerName: string; email?: string; phone?: string; address?: string;
  branches: number; users: number; invoices: number; sales: number;
  createdAt: string; history: HistoryRow[];
  subscription: { plan: string; status: string; expiresAt?: string; modules?: string[] };
}
interface Plan { name: string; price: number; modules?: string[] }
interface PlatformResp {
  businesses: Business[];
  claims: Claim[];
  plans: Plan[];
  modules: Array<[string, string]>;
}

const SUB_STATUSES = ['Active', 'Trial', 'Suspended', 'Cancelled'];

function round2(n: number) { return Math.round(Number((Number(n) * 100).toPrecision(12))) / 100; }
function bt(ms: number) { return new Date(ms + 6 * 3600e3).toISOString(); }
function whenShort(iso: string) {
  if (!iso) return '';
  const d = bt(Date.parse(iso));
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`;
}
function countBy<T>(l: T[], f: (x: T) => string | undefined): Array<[string, number]> {
  const o: Record<string, number> = {};
  l.forEach((x) => { const k = f(x) || 'None'; o[k] = (o[k] || 0) + 1; });
  return Object.entries(o).sort((a, b) => b[1] - a[1]);
}

export function Platform() {
  const nav = useNavigate();
  const kind = useSessionStore((s) => s.kind);
  const booted = useSessionStore((s) => s.booted);
  const signOut = useSessionStore((s) => s.signOut);
  const toast = useUiStore((s) => s.showToast);

  const [tab, setTab] = useState<PfTab>('overview');
  const [selected, setSelected] = useState('');

  const q = useQuery({
    queryKey: ['platform'],
    queryFn: () => api<PlatformResp>('GET', '/platform/overview'),
    enabled: kind === 'platform',
    retry: false,
  });

  async function logout() {
    try { await api('POST', '/auth/logout'); } catch (e) { toast((e as Error).message); return; }
    signOut();
    nav('/login', { replace: true });
  }

  if (!booted) return null;
  if (kind !== 'platform') return <Navigate to="/saas-admin-login" replace />;

  const tabs: Array<[PfTab, string]> = [
    ['overview', 'Overview'],
    ['claims', 'Payments to check'],
    ['businesses', 'Businesses'],
    ['plans', 'Plans & access'],
    ['reports', 'Reports'],
  ];

  return (
    <div className="sx">
      <div className="sx-top">
        <img src={brandLogo()} alt="" />
        <b>Platform administration</b>
        <span className="sp" />
        <button onClick={logout}>Log out</button>
      </div>
      <div className="sx-wrap">
        <div className="sx-tabs">
          {tabs.map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
        {!q.data ? (
          q.isError ? (
            <div className="sx-card empty-state">
              {(q.error as Error).message}<br />
              <button className="btn outline" onClick={() => q.refetch()}>Try again</button>
            </div>
          ) : (
            <div className="sx-card loading-state"><span className="spin" />Loading…</div>
          )
        ) : tab === 'overview' ? <Overview d={q.data} />
          : tab === 'claims' ? <Claims d={q.data} />
          : tab === 'businesses' ? <Businesses d={q.data} selected={selected} setSelected={setSelected} />
          : tab === 'plans' ? <Plans d={q.data} />
          : <Reports d={q.data} />}
      </div>
    </div>
  );
}

function SaasStat({ label, value }: { label: string; value: number }) {
  return <div className="sx-stat"><span>{label}</span><b>{value}</b></div>;
}

function SaasBar({ rows }: { rows: Array<[string, number, string?]> }) {
  const mx = Math.max(1, ...rows.map((r) => r[1]));
  if (!rows.length) return <div style={{ color: 'var(--muted)', fontSize: 13 }}>No data yet.</div>;
  return (
    <>
      {rows.map((r, i) => (
        <div key={i} className="sx-bar">
          <span className="lb">{r[0]}</span>
          <span className="tr"><i style={{ width: `${Math.max(3, r[1] / mx * 100)}%` }} /></span>
          <em>{r[2] ?? r[1]}</em>
        </div>
      ))}
    </>
  );
}

function Overview({ d }: { d: PlatformResp }) {
  const b = d.businesses;
  const st = (s: string) => b.filter((x) => x.subscription.status === s).length;
  return (
    <>
      <div className="sx-stats">
        <SaasStat label="Businesses" value={b.length} />
        <SaasStat label="Active" value={st('Active')} />
        <SaasStat label="On trial" value={st('Trial')} />
        <SaasStat label="Expired or stopped" value={b.filter((x) => !['Active', 'Trial'].includes(x.subscription.status)).length} />
        <SaasStat label="Payments to check" value={d.claims.filter((c) => c.status === 'Pending').length} />
      </div>
      <div className="sx-grid2">
        <div className="sx-card">
          <h3>By type</h3>
          <SaasBar rows={countBy(b, (x) => x.typeLabel)} />
        </div>
        <div className="sx-card">
          <h3>By plan</h3>
          <SaasBar rows={countBy(b, (x) => x.subscription.plan)} />
        </div>
      </div>
      <div className="sx-card">
        <h3>Newest</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Business</th><th>Type</th><th>Registered</th><th>Plan</th><th>Status</th></tr>
            </thead>
            <tbody>
              {b.length ? b.slice(0, 6).map((x) => (
                <tr key={x.id}>
                  <td className="strong">{x.name}</td>
                  <td>{x.typeLabel}</td>
                  <td>{fmtDate(x.createdAt)}</td>
                  <td>{x.subscription.plan}</td>
                  <td><StatusPill status={x.subscription.status} /></td>
                </tr>
              )) : <tr><td colSpan={5} className="empty-state">No businesses yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function Claims({ d }: { d: PlatformResp }) {
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);
  const act = useMutation({
    mutationFn: (v: { id: string; approve: boolean }) =>
      api('POST', `/platform/claims/${v.id}`, { approve: v.approve }),
    onSuccess: (_d, v) => { toast(v.approve ? 'Approved.' : 'Marked as not found.');
      qc.invalidateQueries({ queryKey: ['platform'] }); },
    onError: (e: Error) => toast(e.message),
  });

  return (
    <div className="sx-card">
      <h3>Subscription payments</h3>
      <p className="hint">Find the transfer on your own bank statement before you approve it. Approving adds one month.</p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Reported</th><th>Business</th><th>Plan</th><th>Bank</th>
              <th>Reference</th><th className="num">Amount</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {d.claims.length ? d.claims.map((c) => (
              <tr key={c.id}>
                <td className="nowrap">{whenShort(c.createdAt)}</td>
                <td className="strong">{c.business}</td>
                <td>{c.plan}</td>
                <td>{c.bank}</td>
                <td className="mono">{c.reference}</td>
                <td className="num mono">{money(c.amount)}</td>
                <td><StatusPill status={c.status} /></td>
                <td>{c.status === 'Pending' ? (
                  <span className="actions">
                    <button className="btn sm primary" onClick={() => act.mutate({ id: c.id, approve: true })}>
                      Money received
                    </button>
                    <button className="btn sm outline" onClick={() => act.mutate({ id: c.id, approve: false })}>
                      Not found
                    </button>
                  </span>
                ) : null}</td>
              </tr>
            )) : <tr><td colSpan={8} className="empty-state">No payments reported yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Businesses({ d, selected, setSelected }: {
  d: PlatformResp; selected: string; setSelected: (id: string) => void;
}) {
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const rows = d.businesses.filter((b) => !needle
    || [b.name, b.ownerName, b.email || '', b.phone || '', b.id].join(' ').toLowerCase().includes(needle));
  const one = d.businesses.find((b) => b.id === selected);

  return (
    <>
      <div className="sx-card">
        <div className="toolbar">
          <div className="searchbox">
            <input placeholder="Search businesses" aria-label="Search businesses"
              value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Business</th><th>Type</th><th>Owner</th><th>Plan</th><th>Status</th><th>Ends</th><th /></tr>
            </thead>
            <tbody>
              {rows.length ? rows.map((b) => (
                <tr key={b.id}>
                  <td className="strong">
                    {b.name}
                    <small className="mono dim" style={{ display: 'block' }}>{b.id}</small>
                  </td>
                  <td>{b.typeLabel}</td>
                  <td>{b.ownerName}
                    <small className="dim" style={{ display: 'block' }}>{b.phone || ''}</small>
                  </td>
                  <td>{b.subscription.plan}</td>
                  <td><StatusPill status={b.subscription.status} /></td>
                  <td>{b.subscription.expiresAt ? fmtDate(b.subscription.expiresAt) : ''}</td>
                  <td><button className="btn sm outline" onClick={() => setSelected(b.id)}>Manage</button></td>
                </tr>
              )) : <tr><td colSpan={7} className="empty-state">No businesses yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {one ? <BusinessCard d={d} b={one} onClose={() => setSelected('')} /> : null}
    </>
  );
}

function BusinessCard({ d, b, onClose }: { d: PlatformResp; b: Business; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);
  const plan = d.plans.find((p) => p.name === b.subscription.plan);
  const defaultModules = useMemo(() => d.modules.map((m) => m[0]), [d.modules]);
  const on = b.subscription.modules || (plan && plan.modules) || defaultModules;

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('PUT', `/platform/businesses/${b.id}`, body),
    onSuccess: () => { toast('Saved.'); qc.invalidateQueries({ queryKey: ['platform'] }); },
    onError: (e: Error) => toast(e.message),
  });

  const put = (body: Record<string, unknown>) => save.mutate(body);
  const expiresAt = b.subscription.expiresAt
    ? bt(Date.parse(b.subscription.expiresAt)).slice(0, 10) : '';

  function toggleModule(k: string, isOn: boolean) {
    const cur = b.subscription.modules || (plan && plan.modules) || defaultModules;
    put({ modules: isOn ? [...cur, k] : cur.filter((m) => m !== k) });
  }

  return (
    <div className="sx-card" id="pf-one">
      <div className="row between">
        <h3>{b.name}</h3>
        <button className="btn sm ghost" onClick={onClose}>Close</button>
      </div>
      <p className="hint">
        {[b.email, b.phone, b.address].filter(Boolean).join(' · ')}.{' '}
        {b.branches} branch{b.branches === 1 ? '' : 'es'},{' '}
        {b.users} active employee{b.users === 1 ? '' : 's'}.
      </p>
      <div className="sx-fields">
        <label className="sx-f">
          <span>Plan</span>
          <select value={b.subscription.plan} onChange={(e) => put({ plan: e.target.value })}>
            {d.plans.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
          </select>
        </label>
        <label className="sx-f">
          <span>Status</span>
          <select value={b.subscription.status} onChange={(e) => put({ status: e.target.value })}>
            {SUB_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            {SUB_STATUSES.includes(b.subscription.status) ? null
              : <option value={b.subscription.status}>{b.subscription.status}</option>}
          </select>
        </label>
        <label className="sx-f">
          <span>Ends</span>
          <input type="date" defaultValue={expiresAt}
            onChange={(e) => { if (e.target.value) put({ expiresAt: e.target.value }); }} />
        </label>
      </div>
      <div className="row wrap" style={{ margin: '12px 0' }}>
        <button className="btn sm outline" onClick={() => put({ days: 7 })}>+ 7 days</button>
        <button className="btn sm outline" onClick={() => put({ months: 1 })}>+ 1 month</button>
        <button className="btn sm outline" onClick={() => put({ months: 12 })}>+ 1 year</button>
        <button className="btn sm outline" onClick={() => put({ modules: null })}>Use the plan’s screens</button>
      </div>
      <div className="sx-mods">
        {d.modules.map(([k, l]) => (
          <label key={k} className={`sx-mod ${on.includes(k) ? 'on' : ''}`}>
            <input type="checkbox" className="sx-sw" checked={on.includes(k)}
              onChange={(e) => toggleModule(k, e.target.checked)} />
            <span>{l}</span>
          </label>
        ))}
      </div>
      <h3 style={{ marginTop: 16 }}>History</h3>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Event</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {b.history.length ? b.history.map((h, k) => (
              <tr key={k}>
                <td>{fmtDate(h.at)}</td>
                <td>{h.event}</td>
                <td className="num mono">{h.amount ? money(h.amount) : ''}</td>
              </tr>
            )) : <tr><td colSpan={3} className="empty-state">Nothing yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Plans({ d }: { d: PlatformResp }) {
  const qc = useQueryClient();
  const toast = useUiStore((s) => s.showToast);
  const defaultModules = useMemo(() => d.modules.map((m) => m[0]), [d.modules]);
  const save = useMutation({
    mutationFn: (v: { name: string; body: Record<string, unknown> }) =>
      api('PUT', `/platform/plans/${v.name}`, v.body),
    onSuccess: () => { toast('Saved.'); qc.invalidateQueries({ queryKey: ['platform'] }); },
    onError: (e: Error) => toast(e.message),
  });

  function toggle(plan: Plan, k: string, isOn: boolean) {
    const cur = plan.modules || defaultModules;
    save.mutate({
      name: plan.name,
      body: { price: plan.price, modules: isOn ? [...cur, k] : cur.filter((m) => m !== k) },
    });
  }

  return (
    <div className="sx-card">
      <h3>Plans &amp; access</h3>
      <p className="hint">Changes apply straight away to every business on the plan, except those with their own list of screens.</p>
      <div className="table-wrap">
        <table className="sx-matrix">
          <thead>
            <tr>
              <th>Screen</th>
              {d.plans.map((p) => <th key={p.name} style={{ textAlign: 'center' }}>{p.name}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr className="sx-price">
              <td><b>Price (Nu. a month)</b></td>
              {d.plans.map((p) => (
                <td key={p.name} style={{ textAlign: 'center' }}>
                  <input type="number" min="0" aria-label={`${p.name} price`}
                    defaultValue={p.price}
                    onChange={(e) => save.mutate({ name: p.name, body: { price: Number(e.target.value) } })} />
                </td>
              ))}
            </tr>
            {d.modules.map(([k, l]) => (
              <tr key={k}>
                <td>{l}</td>
                {d.plans.map((p) => {
                  const checked = !p.modules || p.modules.includes(k);
                  return (
                    <td key={p.name} style={{ textAlign: 'center' }}>
                      <input type="checkbox" className="sx-sw" aria-label={`${l} in ${p.name}`}
                        checked={checked}
                        onChange={(e) => toggle(p, k, e.target.checked)} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Reports({ d }: { d: PlatformResp }) {
  const mo: Record<string, number> = {};
  d.businesses.forEach((b) => b.history.forEach((h) => {
    if (h.amount) {
      const k = bt(Date.parse(h.at)).slice(0, 7);
      mo[k] = round2((mo[k] || 0) + h.amount);
    }
  }));
  const rows: Array<[string, number, string]> = Object.keys(mo).sort().reverse()
    .map((k) => [k, mo[k], money(mo[k])]);

  function exportCsv() {
    downloadBlob(toCsv(
      ['Business', 'Type', 'Business ID', 'Plan', 'Status', 'Branches', 'Employees', 'Invoices', 'Sales'],
      d.businesses.map((b) => [b.name, b.typeLabel, b.id, b.subscription.plan,
        b.subscription.status, b.branches, b.users, b.invoices, b.sales]),
    ), 'businesses.csv');
  }

  return (
    <>
      <div className="sx-card">
        <div className="row between">
          <h3>Businesses</h3>
          <button className="btn sm outline" onClick={exportCsv}>Download CSV</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Business</th><th>Plan</th><th>Status</th>
                <th className="num">Branches</th><th className="num">Employees</th>
                <th className="num">Invoices</th><th className="num">Sales</th></tr>
            </thead>
            <tbody>
              {d.businesses.length ? d.businesses.map((b) => (
                <tr key={b.id}>
                  <td className="strong">{b.name}</td>
                  <td>{b.subscription.plan}</td>
                  <td><StatusPill status={b.subscription.status} /></td>
                  <td className="num">{b.branches}</td>
                  <td className="num">{b.users}</td>
                  <td className="num">{b.invoices}</td>
                  <td className="num mono">{money(b.sales)}</td>
                </tr>
              )) : <tr><td colSpan={7} className="empty-state">No businesses yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="sx-card">
        <h3>Subscription money by month</h3>
        <SaasBar rows={rows} />
      </div>
    </>
  );
}
