import type { ReactNode } from 'react';
import { Icon } from './Icon';

// From script.js:287-289. Note the two spaces on `.value {tone} {small}` are
// intentional: the vanilla template string leaves them when either is empty,
// and selectors in style.css do not rely on exact whitespace.
export type KpiTone = '' | 'good' | 'warn' | 'badt';

export interface KpiProps {
  label: ReactNode;
  value: ReactNode;
  icon?: string;
  tone?: KpiTone;
  small?: boolean;
  sub?: ReactNode;
}

export function Kpi({ label, value, icon, tone = '', small, sub }: KpiProps) {
  return (
    <div className="card kpi">
      {icon ? (
        <span className={`kpi-ic ${tone}`.trim()}>
          <Icon name={icon} />
        </span>
      ) : null}
      <div className="label">{label}</div>
      <div className={`value ${tone} ${small ? 'small' : ''}`.replace(/\s+/g, ' ').trim()}>{value}</div>
      {sub ? <div className="sub">{sub}</div> : null}
    </div>
  );
}
