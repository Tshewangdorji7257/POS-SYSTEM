import type { ReactNode } from 'react';
import { Icon } from './Icon';

// From js/ui.js:115-118. Each action: [iconName, label, onClick, variant?]
export interface QuickAction {
  icon: string;
  label: ReactNode;
  onClick: () => void;
  variant?: 'primary' | 'outline';
}

export interface QuickActionsProps {
  actions: QuickAction[];
}

export function QuickActions({ actions }: QuickActionsProps) {
  if (!actions.length) return null;
  return (
    <div className="quick-actions">
      {actions.map((a, i) => (
        <button key={i} className={`btn ${a.variant || 'outline'}`} onClick={a.onClick}>
          <Icon name={a.icon} />
          {a.label}
        </button>
      ))}
    </div>
  );
}
