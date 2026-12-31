// Ports js/people.js:SCREENS.subscription / renew (102-107) + openClaim (109)
// + cancelSubscription (110).

import { FormEvent, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Kpi } from '../../components/Kpi';
import { Icon } from '../../components/Icon';
import { Panel } from '../../components/Panel';
import { Modal } from '../../components/Modal';
import { Field } from '../../components/Field';
import { api, ApiFail } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { money } from '../../lib/currency';
import { Catalog } from '../../lib/shared';
import { useInvalidateTenant } from '../../lib/tenant';
import { useUiStore } from '../../store/ui';
import type { BootstrapPayload } from '../../lib/tenant';

interface Plan { name: string; price: number; modules?: string[] }
interface Claim { id: string; amount: number; reference: string; status: string }
interface History { at: string; event: string; amount?: number }
interface SubscriptionDetails {
  plan: string; status: string; startedAt?: string; activatedAt?: string;
  expiresAt?: string; allowed: boolean;
  planModules?: string[];
  claims: Claim[];
  history: History[];
}

export function Subscription() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const s = tenant.subscription as unknown as SubscriptionDetails;
  const plans = (tenant.plans as unknown as Plan[]) || [];
  const [claimFor, setClaimFor] = useState<Plan | null>(null);

  const cancel = useMutation({
    mutationFn: () => api('POST', '/subscription/cancel', {}),
    onSuccess: () => { toast('Subscription cancelled.'); invalidate(); },
    onError: (e: Error) => toast(e.message),
  });

  const days = s.expiresAt ? Math.ceil((new Date(s.expiresAt).getTime() - Date.now()) / 864e5) : null;
  const wait = s.claims.find((c) => c.status === 'Pending');

  const planNames = (p: Plan): string[] =>
    p.modules
      ? p.modules.map((m) => (Catalog.MODULES[m] || [m])[0])
      : ['Every screen'];

  return (
    <div className="stack">
      {days !== null && days <= 7 ? (
        <div className="alert-banner">
          <Icon name="alert" />
          <span className="grow">
            {days < 0
              ? 'Your subscription has ended. You can still look at your records.'
              : `Your subscription ends in ${days} day${days === 1 ? '' : 's'}.`}
          </span>
        </div>
      ) : null}
      {wait ? (
        <div className="alert-banner">
          <span className="grow">Your {money(wait.amount)} transfer ({wait.reference}) is waiting to be checked.</span>
        </div>
      ) : null}

      <div className="grid cols-4">
        <Kpi label="Plan" value={s.plan} small />
        <Kpi label="Status" value={s.status} small />
        <Kpi label="Started" value={s.activatedAt ? fmtDate(s.activatedAt) : ''} small />
        <Kpi label="Ends"
          value={s.expiresAt ? fmtDate(s.expiresAt) : 'No end date'}
          small
          sub={days !== null && days >= 0 ? `${days} days left` : ''} />
      </div>

      <div>
        <h2 className="section-title">Plans</h2>
        <div className="grid cols-3">
          {plans.map((p) => {
            const names = planNames(p);
            return (
              <div key={p.name} className={`plan-card ${s.plan === p.name ? 'selected' : ''}`}>
                <h3>{p.name}</h3>
                <div className="price mono">{money(p.price)} a month</div>
                <p className="hint">
                  {names.length > 1
                    ? `${names.length} screens, including ${names.slice(0, 6).join(', ')}`
                    : names[0]}
                </p>
                {wait ? null : (
                  <button className={`btn ${s.plan === p.name ? 'primary' : 'outline'} sm`}
                    onClick={() => setClaimFor(p)}>
                    {s.plan === p.name ? 'Renew for a month' : `Change to ${p.name}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <Panel
        title="History"
        action={s.status === 'Cancelled' || !s.allowed ? null : (
          <button className="btn sm ghost danger" onClick={() => {
            if (window.confirm('Cancel your subscription? Nobody in your business can record anything until it is renewed. Your records stay.')) {
              cancel.mutate();
            }
          }}>Cancel subscription</button>
        )}
      >
        <div className="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Event</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {s.history.length ? [...s.history].reverse().map((h, i) => (
                <tr key={i}>
                  <td className="nowrap">{fmtDate(h.at)}</td>
                  <td>{h.event}</td>
                  <td className="num mono">{h.amount ? money(h.amount) : ''}</td>
                </tr>
              )) : <tr><td colSpan={3} className="empty-state">Nothing yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>

      {claimFor ? <ClaimModal plan={claimFor} onClose={() => setClaimFor(null)} /> : null}
    </div>
  );
}

function ClaimModal({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const [bank, setBank] = useState(Catalog.PAYMENTS.banks[0]);
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('POST', '/subscription/claims', { bank, reference, plan: plan.name });
      invalidate();
      toast('Sent. The platform administrator will check the transfer.');
      onClose();
    } catch (x) {
      setError(x instanceof ApiFail ? x.message : 'Could not save.');
    } finally { setBusy(false); }
  }

  const footer = (
    <>
      <button type="button" className="btn outline" onClick={onClose}>Cancel</button>
      <button type="submit" className="btn primary" form="claim-form" disabled={busy}>
        {busy ? 'Saving…' : 'Send for checking'}
      </button>
    </>
  );
  return (
    <Modal title={`${plan.name}: ${money(plan.price)}`} onClose={onClose} footer={footer} error={error}>
      <form id="claim-form" onSubmit={submit}>
        <p className="hint">Transfer the amount to the platform owner, then enter the reference here. Your plan starts when they have checked the payment.</p>
        <Field label="Bank you paid from" htmlFor="cl-b">
          <select id="cl-b" value={bank} onChange={(e) => setBank(e.target.value)}>
            {Catalog.PAYMENTS.banks.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </Field>
        <Field label="Transfer reference / journal no." htmlFor="cl-r">
          <input id="cl-r" required value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}
