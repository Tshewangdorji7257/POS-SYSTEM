// Ports js/ui.js:setRange / rangeBar (24-35). Period segmented control plus
// From / To date inputs plus an optional "All branches" switch. Caller owns
// state so each screen can pick its own default and build its own query string.

import { useMemo } from 'react';
import { todayISO, dayFrom } from '../lib/time';

export type RangeKind =
  | 'today' | 'yesterday'
  | 'week' | 'lastweek'
  | 'month' | 'lastmonth'
  | 'year' | 'lastyear';

export const RANGE_NAMES: Record<RangeKind, string> = {
  today: 'Today', yesterday: 'Yesterday',
  week: 'This week', lastweek: 'Last week',
  month: 'This month', lastmonth: 'Last month',
  year: 'This year', lastyear: 'Last year',
};

export interface Range {
  from: string;
  to: string;
  kind: RangeKind | '';
  scope: '' | 'all';
}

export function computeRange(kind: RangeKind): { from: string; to: string } {
  const t = todayISO();
  const wd = (new Date(t + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const m = t.slice(0, 7);
  const firstOfMonth = (n: number) => {
    const d = new Date(m + '-01T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + n);
    return d.toISOString().slice(0, 10);
  };
  const map: Record<RangeKind, [string, string]> = {
    today: [t, t],
    yesterday: [dayFrom(t, -1), dayFrom(t, -1)],
    week: [dayFrom(t, -wd), t],
    lastweek: [dayFrom(t, -wd - 7), dayFrom(t, -wd - 1)],
    month: [m + '-01', t],
    lastmonth: [firstOfMonth(-1), dayFrom(m + '-01', -1)],
    year: [t.slice(0, 4) + '-01-01', t],
    lastyear: [`${Number(t.slice(0, 4)) - 1}-01-01`, `${Number(t.slice(0, 4)) - 1}-12-31`],
  };
  const [from, to] = map[kind];
  return { from, to };
}

export function initialRange(kind: RangeKind = 'today'): Range {
  return { ...computeRange(kind), kind, scope: '' };
}

export interface RangeBarProps {
  kinds: RangeKind[];
  value: Range;
  onChange: (next: Range) => void;
  branches?: boolean;
  branchesLabel?: string;
}

export function RangeBar({ kinds, value, onChange, branches, branchesLabel }: RangeBarProps) {
  const pickKind = (k: RangeKind) => onChange({ ...value, kind: k, ...computeRange(k) });
  const pickFrom = (v: string) => { if (v) onChange({ ...value, kind: '', from: v }); };
  const pickTo = (v: string) => { if (v) onChange({ ...value, kind: '', to: v }); };
  return (
    <div className="filter-bar">
      <div className="segmented">
        {kinds.map((k) => (
          <button key={k} className={value.kind === k ? 'on' : ''} onClick={() => pickKind(k)}>
            {RANGE_NAMES[k]}
          </button>
        ))}
      </div>
      <div className="range-fields">
        <label className="inline-field">
          <span>From</span>
          <input type="date" value={value.from} onChange={(e) => pickFrom(e.target.value)} />
        </label>
        <label className="inline-field">
          <span>To</span>
          <input type="date" value={value.to} onChange={(e) => pickTo(e.target.value)} />
        </label>
        {branches ? (
          <select aria-label="Branches" value={value.scope}
            onChange={(e) => onChange({ ...value, scope: e.target.value as '' | 'all' })}>
            <option value="">{branchesLabel || 'This branch'}</option>
            <option value="all">All branches</option>
          </select>
        ) : null}
      </div>
    </div>
  );
}

export function rangeQuery(r: Range): string {
  const parts = [`from=${r.from}`, `to=${r.to}`];
  if (r.scope) parts.push(`scope=${r.scope}`);
  return '?' + parts.join('&');
}

// Returns a stable useMemo-friendly string for query keys.
export function useRangeKey(r: Range): string {
  return useMemo(() => `${r.from}|${r.to}|${r.scope}`, [r.from, r.to, r.scope]);
}
