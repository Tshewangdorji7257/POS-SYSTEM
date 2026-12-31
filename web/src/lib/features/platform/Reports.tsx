import { Icon } from '../../../components/Icon';
import { Kpi } from '../../../components/Kpi';
import { Panel } from '../../../components/Panel';
import { StatusPill } from '../../../components/StatusPill';
import { toCsv, downloadBlob } from '../../csv';
import { money } from '../../currency';
import { DemoSwitch, DemoTag } from './parts';
import { moneyByMonth, real, type ScreenProps } from './shared';

export function Reports({ d, demo, setDemo }: ScreenProps) {
  const list = real(d.businesses, demo), mo = moneyByMonth(list), months = Object.keys(mo).sort().reverse();
  const sum = (f: (b: typeof list[number]) => number) => Math.round(list.reduce((t, b) => t + f(b), 0) * 100) / 100;
  const received = Math.round(Object.values(mo).reduce((t, x) => t + x, 0) * 100) / 100;
  return (
    <div className="stack">
      <div className="row between wrap"><h2 className="pf-title">Use and income</h2><DemoSwitch list={d.businesses} demo={demo} setDemo={setDemo} /></div>
      <div className="grid cols-4">
        <Kpi label="Subscription money received" value={money(received)} icon="cash" />
        <Kpi label="Branches" value={sum((b) => b.branches)} icon="branches" />
        <Kpi label="Active employees" value={sum((b) => b.users)} icon="users" />
        <Kpi label="Invoices made" value={sum((b) => b.invoices)} icon="invoices" />
      </div>
      <Panel title="Subscription money by month" action={
        <button className="btn sm outline" disabled={!months.length} onClick={() => downloadBlob(toCsv(['Month', 'Received'], months.map((m) => [m, mo[m]])), 'subscription-money.csv')}><Icon name="download" size={15} />CSV</button>}>
        <div className="table-wrap"><table>
          <thead><tr><th>Month</th><th className="num">Received</th></tr></thead>
          <tbody>{months.length ? months.map((m) => <tr key={m}><td>{m.slice(5)}/{m.slice(0, 4)}</td><td className="num mono">{money(mo[m])}</td></tr>)
            : <tr><td colSpan={2} className="empty-state">No subscription payments yet.</td></tr>}</tbody>
        </table></div>
      </Panel>
      <Panel title="Businesses" action={
        <button className="btn sm outline" disabled={!list.length} onClick={() => downloadBlob(toCsv(['Business', 'Type', 'Business ID', 'Plan', 'Status', 'Branches', 'Employees', 'Invoices', 'Sales', 'Demo'],
          list.map((b) => [b.name, b.typeLabel, b.id, b.subscription.plan, b.subscription.status, b.branches, b.users, b.invoices, b.sales, b.isDemo ? 'Yes' : 'No'])), 'business-report.csv')}><Icon name="download" size={15} />CSV</button>}>
        <div className="table-wrap"><table>
          <thead><tr><th>Business</th><th>Plan</th><th>Status</th><th className="num">Branches</th><th className="num">Employees</th><th className="num">Invoices</th><th className="num">Sales</th></tr></thead>
          <tbody>{list.length ? list.map((b) => (
            <tr key={b.id}><td className="strong">{b.name} {b.isDemo ? <DemoTag /> : null}</td><td>{b.subscription.plan}</td><td><StatusPill status={b.subscription.status} /></td>
              <td className="num">{b.branches}</td><td className="num">{b.users}</td><td className="num">{b.invoices}</td><td className="num mono">{money(b.sales)}</td></tr>
          )) : <tr><td colSpan={7} className="empty-state">No businesses yet.</td></tr>}</tbody>
        </table></div>
      </Panel>
    </div>
  );
}
