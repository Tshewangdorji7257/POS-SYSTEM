import type { ReactNode } from 'react';
import { Panel } from './Panel';

// From js/ui.js:20
//   statList(title, rows) -> panel(title, `<dl class="statlist">
//     ${rows.map(r => `<div><dt>${r[0]}</dt><dd class="mono ${r[2] || ''}">${r[1]}</dd></div>`)}
//   </dl>`);
export type StatRow = [label: ReactNode, value: ReactNode, tone?: string];

export interface StatListProps {
  title: ReactNode;
  rows: StatRow[];
}

export function StatList({ title, rows }: StatListProps) {
  return (
    <Panel title={title}>
      <dl className="statlist">
        {rows.map((r, i) => (
          <div key={i}>
            <dt>{r[0]}</dt>
            <dd className={`mono ${r[2] || ''}`.trim()}>{r[1]}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
