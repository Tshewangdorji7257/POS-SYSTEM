import { Avatar } from '../../../components/Avatar';
import { BarList } from '../../../components/BarList';
import { ColumnChart } from '../../../components/ColumnChart';
import { Kpi } from '../../../components/Kpi';
import { Panel } from '../../../components/Panel';
import { StatusPill } from '../../../components/StatusPill';
import { money } from '../../currency';
import { fmtDate } from '../../format';
import { DemoSwitch, DemoTag, PhoneLink } from './parts';
import { daysLeft, endText, endingSoon, isRunning, justEnded, lastMonths, moneyByMonth, real, type ScreenProps } from './shared';

function count(list: string[]) {
  const o: Record<string, number> = {};
  list.forEach((k) => { o[k] = (o[k] || 0) + 1; });
  return Object.entries(o).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value, display: value }));
}

export function Overview({ d, demo, setDemo, go }: ScreenProps) {
  const list = real(d.businesses, demo);
  const st = (s: string) => list.filter((b) => b.subscription.status === s).length;
  const pending = d.claims.filter((c) => c.status === 'Pending');
  const months = lastMonths(12), byMonth = moneyByMonth(list);
  const thisMonth = byMonth[months[11]!.key] || 0;
  const call = list.filter((b) => endingSoon(b) || justEnded(b)).sort((a, b) => Number(justEnded(a)) - Number(justEnded(b)) || Math.abs(daysLeft(a)!) - Math.abs(daysLeft(b)!));
  const soon = call.filter((b) => endingSoon(b)).length;

  return (
    <div className="stack">
      <div className="row between wrap">
        <h2 className="pf-title">Your platform today</h2>
        <DemoSwitch list={d.businesses} demo={demo} setDemo={setDemo} />
      </div>
      {pending.length ? (
        <div className="alert-banner" style={{ margin: 0 }}>
          <span className="grow">{pending.length === 1 ? '1 payment is' : `${pending.length} payments are`} waiting to be checked.</span>
          <button className="btn sm primary" onClick={() => go('claims')}>Check payments</button>
        </div>
      ) : null}
      <div className="grid pf-kpis">
        <Kpi label="Businesses" value={list.length} icon="branches" />
        <Kpi label="Active" value={st('Active')} icon="check" tone="good" />
        <Kpi label="On trial" value={st('Trial')} icon="clock" />
        <Kpi label="Ending in 7 days" value={soon} icon="alert" tone={soon ? 'warn' : ''} />
        <Kpi label="Ended or stopped" value={list.filter((b) => !isRunning(b)).length} icon="lock" />
        <Kpi label="Received this month" value={money(thisMonth)} icon="cash" />
      </div>
      <Panel title="Ending soon or just ended">
        {call.length ? (
          <ul className="pf-list">
            {call.map((b) => {
              const n = daysLeft(b)!, ended = justEnded(b);
              return (
                <li key={b.id}>
                  <Avatar name={b.name} />
                  <span className="grow">
                    <b>{b.name} {b.isDemo ? <DemoTag /> : null}</b>
                    <small>{b.ownerName} · {b.subscription.plan} · {fmtDate(b.subscription.expiresAt!)}</small>
                  </span>
                  <span className={`pf-when ${ended ? 'bad' : 'warnc'}`}>{endText(n, ended)}</span>
                  <span className="actions">
                    <PhoneLink phone={b.phone} button />
                    <button className="btn sm outline" onClick={() => go('businesses', { id: b.id })}>Manage</button>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : <div className="empty-state">Nobody’s plan ends in the next 7 days.</div>}
      </Panel>
      <Panel title="Subscription money" action={<span className="dim">Last 12 months</span>} pad>
        <ColumnChart items={months.map((m) => ({ label: m.label, value: byMonth[m.key] || 0 }))} />
      </Panel>
      <div className="grid cols-2">
        <Panel title="By type" pad>{list.length ? <BarList rows={count(list.map((b) => b.typeLabel))} /> : <p className="hint">No businesses yet.</p>}</Panel>
        <Panel title="By plan" pad>{list.length ? <BarList rows={count(list.map((b) => b.subscription.plan))} /> : <p className="hint">No businesses yet.</p>}</Panel>
      </div>
      <Panel title="Newest businesses" action={<button className="link-btn" onClick={() => go('businesses')}>View all</button>}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Business</th><th>Type</th><th>Registered</th><th>Plan</th><th>Status</th></tr></thead>
            <tbody>
              {list.length ? list.slice(0, 6).map((b) => (
                <tr key={b.id} className="clickable" onClick={() => go('businesses', { id: b.id })}>
                  <td><button className="pf-name" onClick={(e) => { e.stopPropagation(); go('businesses', { id: b.id }); }}>{b.name}</button> {b.isDemo ? <DemoTag /> : null}</td>
                  <td>{b.typeLabel}</td>
                  <td className="nowrap">{fmtDate(b.createdAt)}</td>
                  <td>{b.subscription.plan}</td>
                  <td><StatusPill status={b.subscription.status} /></td>
                </tr>
              )) : <tr><td colSpan={5} className="empty-state">No businesses yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
