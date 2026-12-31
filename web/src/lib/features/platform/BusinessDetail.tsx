import { useState } from 'react';
import { Avatar } from '../../../components/Avatar';
import { Field } from '../../../components/Field';
import { Icon } from '../../../components/Icon';
import { Kpi } from '../../../components/Kpi';
import { Modal } from '../../../components/Modal';
import { Panel } from '../../../components/Panel';
import { StatusPill } from '../../../components/StatusPill';
import { api } from '../../api';
import { money } from '../../currency';
import { fmtDate } from '../../format';
import { bt } from '../../time';
import { useQueryClient } from '@tanstack/react-query';
import { DemoTag, PhoneLink } from './parts';
import { daysLeft, endText, platformKey, usePlatformSave, whenShort, type Business, type PlatformData } from './shared';

const STATUSES = ['Active', 'Trial', 'Suspended', 'Cancelled'];

export function BusinessDetail({ d, b, onBack }: { d: PlatformData; b: Business; onBack: () => void }) {
  const save = usePlatformSave();
  const [reset, setReset] = useState(false);
  const url = `/platform/businesses/${b.id}`, s = b.subscription;
  const planModules = d.plans.find((p) => p.name === s.plan)?.modules || d.modules.map((m) => m[0]);
  const on = s.modules || planModules, n = daysLeft(b);

  return (
    <div className="stack">
      <div className="pf-head">
        <button className="btn sm outline" onClick={onBack}>All businesses</button>
        <Avatar name={b.name} />
        <div className="grow">
          <h2>{b.name} {b.isDemo ? <DemoTag /> : null} <StatusPill status={s.status} /></h2>
          <small>{b.typeLabel} · {b.id} · Registered {fmtDate(b.createdAt)}</small>
        </div>
      </div>
      <div className="grid cols-4">
        <Kpi label="Plan" value={s.plan} small icon="subscription" sub={n === null ? 'No end date' : endText(n, s.status === 'Expired')} />
        <Kpi label="Branches" value={b.branches} small icon="branches" />
        <Kpi label="Active employees" value={b.users} small icon="users" />
        <Kpi label="Invoices" value={b.invoices} small icon="invoices" />
      </div>
      <div className="grid cols-2">
        <Panel title="Subscription" pad>
          <SubscriptionForm key={`${s.plan}|${s.status}|${s.expiresAt}`} d={d} b={b} />
          <div className="pf-extend">
            <span className="dim">Add time without a payment</span>
            <span className="row wrap">
              {([['7 days', { days: 7 }], ['1 month', { months: 1 }], ['1 year', { months: 12 }]] as const).map(([l, body]) => (
                <button key={l} className="btn sm outline" disabled={save.isPending} onClick={() => save.mutate({ url, body, done: `${l} added.` })}><Icon name="plus" size={15} />{l}</button>
              ))}
            </span>
          </div>
        </Panel>
        <Panel title="Owner" pad>
          <dl className="pf-facts">
            <dt>Name</dt><dd>{b.ownerName}</dd>
            <dt>Phone</dt><dd><PhoneLink phone={b.phone} /></dd>
            <dt>Email</dt><dd>{b.email || 'None'}</dd>
            <dt>Address</dt><dd>{b.address || 'None'}</dd>
          </dl>
          <div className="pf-extend">
            <span className="dim">The owner can’t sign in?</span>
            <button className="btn sm outline" onClick={() => setReset(true)}><Icon name="key" size={15} />Reset password</button>
          </div>
        </Panel>
      </div>
      <Panel title="Screens this business can use" action={s.modules
        ? <button className="btn sm outline" disabled={save.isPending} onClick={() => save.mutate({ url, body: { modules: null }, done: 'Now follows the plan.' })}>Follow the {s.plan} plan</button>
        : <span className="dim">Follows the {s.plan} plan</span>} pad>
        <p className="hint">{s.modules ? 'This business has its own list, so changes to the plan don’t affect it.' : 'Changing a switch gives this business its own list.'} It only sees screens that suit its type.</p>
        <div className="sx-mods">
          {d.modules.map(([k, l]) => (
            <label key={k} className={`sx-mod ${on.includes(k) ? 'on' : ''}`}>
              <input type="checkbox" className="sx-sw" checked={on.includes(k)} disabled={save.isPending}
                onChange={(e) => save.mutate({ url, body: { modules: e.target.checked ? [...on, k] : on.filter((m) => m !== k) } })} />
              <span>{l}</span>
            </label>
          ))}
        </div>
      </Panel>
      <Panel title="History">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>What happened</th><th>Administrator</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {b.history.length ? b.history.map((h) => (
                <tr key={h.id}><td className="nowrap">{whenShort(h.at)}</td><td>{h.event}</td><td>{h.byName || <span className="dim">Not recorded</span>}</td><td className="num mono">{h.amount ? money(h.amount) : ''}</td></tr>
              )) : <tr><td colSpan={4} className="empty-state">Nothing yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
      {reset ? <ResetPassword b={b} onClose={() => setReset(false)} /> : null}
    </div>
  );
}

function SubscriptionForm({ d, b }: { d: PlatformData; b: Business }) {
  const save = usePlatformSave();
  const s = b.subscription, was = { plan: s.plan, status: s.status, expiresAt: s.expiresAt ? bt(Date.parse(s.expiresAt)).slice(0, 10) : '' };
  const [f, setF] = useState(was);
  const body = Object.fromEntries((Object.keys(was) as Array<keyof typeof was>).filter((k) => f[k] && f[k] !== was[k]).map((k) => [k, f[k]]));
  const changed = Object.keys(body).length > 0, stops = ['Suspended', 'Cancelled'].includes(f.status) && f.status !== was.status;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (changed) save.mutate({ url: `/platform/businesses/${b.id}`, body }); }}>
      <div className="grid cols-2">
        <Field label="Plan" htmlFor="pf-plan"><select id="pf-plan" value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}>{d.plans.map((p) => <option key={p.name}>{p.name}</option>)}</select></Field>
        <Field label="Status" htmlFor="pf-status"><select id="pf-status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          {STATUSES.map((x) => <option key={x}>{x}</option>)}{STATUSES.includes(was.status) ? null : <option disabled>{was.status}</option>}
        </select></Field>
        <Field label="Ends" htmlFor="pf-ends"><input id="pf-ends" type="date" value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} /></Field>
      </div>
      {stops ? <div className="alert-banner">Nobody at {b.name} will be able to record anything. They can still look at their records.</div> : null}
      <div className="row">
        <button className={`btn ${stops ? 'danger' : 'primary'}`} disabled={!changed || save.isPending}>{save.isPending ? 'Saving…' : 'Save changes'}</button>
        {changed ? <button type="button" className="btn ghost" onClick={() => setF(was)}>Undo</button> : null}
      </div>
    </form>
  );
}

function ResetPassword({ b, onClose }: { b: Business; onClose: () => void }) {
  const qc = useQueryClient();
  const [r, setR] = useState<{ login: string; username: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [copied, setCopied] = useState(false);
  async function run() {
    setBusy(true); setError('');
    try { setR(await api('POST', `/platform/businesses/${b.id}/reset-password`, {})); void qc.invalidateQueries({ queryKey: platformKey }); }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  async function copy() {
    try { await navigator.clipboard.writeText(r!.password); setCopied(true); } catch { setError('Could not copy. Select the password and copy it yourself.'); }
  }
  if (!r) return (
    <Modal title="Reset the owner’s password?" onClose={onClose} error={error} footer={<>
      <button className="btn outline" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={busy} onClick={run}>{busy ? 'Resetting…' : 'Reset password'}</button>
    </>}>
      <p>First make sure you are talking to the real owner. Call the number you have for them{b.phone ? <>: <PhoneLink phone={b.phone} /></> : null}.</p>
      <p>Their old password stops working and they are signed out everywhere. The business can see the reset in its subscription history.</p>
    </Modal>
  );
  return (
    <Modal title="Give this to the owner" onClose={onClose} error={error} footer={<button className="btn primary" onClick={onClose}>Done</button>}>
      <dl className="pf-facts"><dt>Sign in with</dt><dd>{r.login}</dd><dt>Username</dt><dd>{r.username}</dd></dl>
      <div className="pf-secret"><code>{r.password}</code><button className="btn sm outline" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>
      <p className="hint">You won’t see this password again. Ask the owner to change it after signing in: name at the top right, then Change password.</p>
    </Modal>
  );
}
