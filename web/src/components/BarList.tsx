import type { ReactNode } from 'react';

// From script.js:315-317. rows: [label, value, displayed-value-text]
export interface BarRow {
  label: string;
  value: number;
  display: ReactNode;
}

export interface BarListProps {
  rows: BarRow[];
}

export function BarList({ rows }: BarListProps) {
  const mx = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="barlist">
      {rows.map((r, i) => (
        <div key={i} className="barrow">
          <span className="nm" title={r.label}>{r.label}</span>
          <span className="vl mono">{r.display}</span>
          <span className="tr">
            <i style={{ width: `${Math.max(1, r.value / mx * 100)}%` }} />
          </span>
        </div>
      ))}
    </div>
  );
}
