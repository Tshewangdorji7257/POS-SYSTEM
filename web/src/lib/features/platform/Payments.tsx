import { useState, type FormEvent } from 'react';
import { Field } from '../../../components/Field';
import { Modal } from '../../../components/Modal';
import { StatusPill } from '../../../components/StatusPill';
import { money } from '../../currency';
import { DemoTag } from './parts';
import { usePlatformSave, whenShort, type Claim, type ScreenProps } from './shared';

export function Payments({ d, go }: ScreenProps) {
  const pending = d.claims.filter((c) => c.status === 'Pending');
  const [show, setShow] = useState<'Pending' | 'Done'>('Pending');
  const [approve, setApprove] = useState<Claim | null>(null);
  const [reject, setReject] = useState<Claim | null>(null);
  const save = usePlatformSave();
  const rows = show === 'Pending' ? pending : d.claims.filter((c) => c.status !== 'Pending');

  return (
    <>
      <p className="lead">When a business says it has paid, find the transfer on your own bank statement before you approve it.</p>
      <div className="toolbar">
        <div className="segmented">
          <button className={show === 'Pending' ? 'on' : ''} onClick={() => setShow('Pending')}>To check ({pending.length})</button>
          <button className={show === 'Done' ? 'on' : ''} onClick={() => setShow('Done')}>Already checked</button>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Reported</th><th>Business</th><th>Plan</th><th>Bank</th><th>Reference</th><th className="num">Amount</th><th>{show === 'Pending' ? '' : 'Status'}</th></tr></thead>
          <tbody>
            {rows.length ? rows.map((c) => (
              <tr key={c.id}>
                <td className="nowrap">{whenShort(c.createdAt)}</td>
                <td><button className="pf-name" onClick={() => go('businesses', { id: c.businessId })}>{c.business}</button> {c.isDemo ? <DemoTag /> : null}</td>
                <td>{c.plan}</td>
                <td>{c.bank}</td>
                <td className="mono">{c.reference}</td>
                <td className="num mono strong">{money(c.amount)}</td>
                <td>{c.status === 'Pending' ? (
                  <span className="actions">
                    <button className="btn sm primary" onClick={() => setApprove(c)}>Money received</button>
                    <button className="btn sm outline" onClick={() => setReject(c)}>Not found</button>
                  </span>
                ) : <StatusPill status={c.status} />}</td>
              </tr>
            )) : <tr><td colSpan={7} className="empty-state">{show === 'Pending' ? 'No payments are waiting.' : 'No payments have been checked yet.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {approve ? <Approve c={approve} onClose={() => setApprove(null)} /> : null}
      {reject ? (
        <Modal title="Payment not found?" onClose={() => setReject(null)} footer={<>
          <button className="btn outline" onClick={() => setReject(null)}>Cancel</button>
          <button className="btn danger" disabled={save.isPending} onClick={() => save.mutate({ method: 'POST', url: `/platform/claims/${reject.id}`, body: { approve: false }, done: 'Marked as not found.' }, { onSettled: () => setReject(null) })}>Mark as not found</button>
        </>}>
          <p>{reject.business} said they paid {money(reject.amount)} from {reject.bank}, reference {reject.reference}. Their plan won’t change, and they can report the payment again.</p>
        </Modal>
      ) : null}
    </>
  );
}

function Approve({ c, onClose }: { c: Claim; onClose: () => void }) {
  const save = usePlatformSave();
  const [months, setMonths] = useState('1');
  const [amount, setAmount] = useState(String(c.amount));
  const n = Number(months);
  function pick(v: string) {
    setMonths(v);
    if (Number.isInteger(Number(v)) && Number(v) > 0) setAmount(String(Math.round(c.amount * Number(v) * 100) / 100));
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate({ method: 'POST', url: `/platform/claims/${c.id}`, body: { approve: true, months: n, amount: Number(amount) }, done: `${c.business}: ${n} month${n === 1 ? '' : 's'} added.` }, { onSuccess: onClose });
  }
  return (
    <Modal title="Money received" onClose={onClose} footer={<>
      <button type="button" className="btn outline" onClick={onClose}>Cancel</button>
      <button type="submit" form="pf-approve" className="btn primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Approve'}</button>
    </>}>
      <form id="pf-approve" onSubmit={submit}>
        <dl className="pf-facts">
          <dt>Business</dt><dd>{c.business}</dd>
          <dt>Plan</dt><dd>{c.plan}, {money(c.amount)} a month</dd>
          <dt>Transfer</dt><dd>{c.bank}, {c.reference}</dd>
        </dl>
        <Field label="Months paid for" htmlFor="pf-months" hint="Added after the current end date, or from today if the plan has ended.">
          <div className="row wrap">
            <input id="pf-months" type="number" min={1} max={36} step={1} required style={{ width: 84 }} value={months} onChange={(e) => pick(e.target.value)} />
            <div className="segmented">
              {['1', '3', '6', '12'].map((m) => <button type="button" key={m} className={months === m ? 'on' : ''} onClick={() => pick(m)}>{m === '12' ? '1 year' : `${m} mo`}</button>)}
            </div>
          </div>
        </Field>
        <Field label="Amount received (Nu.)" htmlFor="pf-amount" hint="Change this if you gave a discount.">
          <input id="pf-amount" type="number" min={0} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}
