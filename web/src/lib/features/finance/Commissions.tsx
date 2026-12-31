// Ports js/reports.js:SCREENS.commissions (52).

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Panel } from '../../../components/Panel';
import { RangeBar, initialRange, useRangeKey } from '../../../components/RangeBar';
import type { Range } from '../../../components/RangeBar';
import { api } from '../../api';
import { money } from '../../currency';

interface Row { name: string; role: string; sales: number; worked: number; commission: number }

export function Commissions() {
  const [range, setRange] = useState<Range>(() => initialRange('month'));
  const key = useRangeKey(range);

  const q = useQuery({
    queryKey: ['commissions', key],
    queryFn: () => api<Row[]>('GET', `/commissions?from=${range.from}&to=${range.to}`),
    staleTime: 30_000,
  });

  const total = (q.data || []).reduce((s, r) => s + r.commission, 0);

  return (
    <>
      <RangeBar kinds={['today', 'week', 'month', 'lastmonth']} value={range} onChange={setRange} />
      {!q.data ? (
        <div className="loading-state" role="status"><span className="spin" />Loading…</div>
      ) : (
        <>
          <Panel title="Commission by employee" figure={<b className="mono">{money(total)}</b>}>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Employee</th><th>Role</th><th className="num">#Sales</th><th className="num">Work before GST</th><th className="num">Commission</th></tr></thead>
                <tbody>
                  {q.data.length ? q.data.map((s, k) => (
                    <tr key={k}>
                      <td className="strong">{s.name}</td>
                      <td>{s.role}</td>
                      <td className="num mono">{s.sales}</td>
                      <td className="num mono">{money(s.worked)}</td>
                      <td className="num mono strong">{money(s.commission)}</td>
                    </tr>
                  )) : <tr><td colSpan={5} className="empty-state">
                    No commission in this period. Choose who did the work on each sale line, and set a rate on the employee or the service.
                  </td></tr>}
                </tbody>
              </table>
            </div>
          </Panel>
          <p className="hint">Paying staff isn’t recorded here. Add it as a Salaries expense.</p>
        </>
      )}
    </>
  );
}
