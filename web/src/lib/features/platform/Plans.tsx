import { useState } from 'react';
import { Panel } from '../../../components/Panel';
import { useUiStore } from '../../../store/ui';
import { usePlatformSave, type Plan, type ScreenProps } from './shared';

export function Plans({ d }: ScreenProps) {
  const save = usePlatformSave();
  const all = d.modules.map((m) => m[0]);
  const put = (p: Plan, body: Record<string, unknown>, done: string) => save.mutate({ url: `/platform/plans/${encodeURIComponent(p.name)}`, body: { price: p.price, ...body }, done });
  const using = (p: Plan) => d.businesses.filter((b) => !b.isDemo && b.subscription.plan === p.name).length;
  return (
    <div className="stack">
      <p className="lead" style={{ margin: 0 }}>Changes apply straight away to every business on the plan, except those with their own list of screens.</p>
      <div className="grid cols-3">
        {d.plans.map((p) => (
          <div className="card" key={p.name}>
            <div className="row between"><b className="pf-plan">{p.name}</b><span className="dim">{using(p)} business{using(p) === 1 ? '' : 'es'}</span></div>
            <PriceBox key={p.price} plan={p} busy={save.isPending} onSave={(price) => put(p, { price }, `${p.name} price saved.`)} />
            <small>{(p.modules || all).length} of {all.length} screens</small>
          </div>
        ))}
      </div>
      <Panel title="Screens in each plan">
        <div className="table-wrap">
          <table className="sx-matrix">
            <thead><tr><th>Screen</th>{d.plans.map((p) => <th key={p.name} className="pf-mid">{p.name}</th>)}</tr></thead>
            <tbody>
              {d.modules.map(([k, l]) => (
                <tr key={k}>
                  <td>{l}</td>
                  {d.plans.map((p) => {
                    const cur = p.modules || all;
                    return (
                      <td key={p.name} className="pf-mid">
                        <input type="checkbox" className="sx-sw" aria-label={`${l} in ${p.name}`} checked={cur.includes(k)} disabled={save.isPending}
                          onChange={(e) => put(p, { modules: e.target.checked ? [...cur, k] : cur.filter((m) => m !== k) }, `${p.name}: ${l} ${e.target.checked ? 'on' : 'off'}.`)} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

// Saved with the button, never while typing: a half-typed price would be live for customers.
function PriceBox({ plan, busy, onSave }: { plan: Plan; busy: boolean; onSave: (n: number) => void }) {
  const [v, setV] = useState(String(plan.price));
  const toast = useUiStore((s) => s.showToast);
  const changed = v.trim() !== '' && Number(v) !== plan.price;
  return (
    <form className="pf-price" onSubmit={(e) => { e.preventDefault(); if (Number(v) >= 0 && changed) onSave(Number(v)); else toast('Enter a new price.'); }}>
      <span>Nu.</span>
      <input type="number" min={0} step="0.01" required aria-label={`${plan.name} price a month`} value={v} onChange={(e) => setV(e.target.value)} />
      <span className="dim">a month</span>
      {changed ? <button className="btn sm primary" disabled={busy}>Save</button> : null}
    </form>
  );
}
