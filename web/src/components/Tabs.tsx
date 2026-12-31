import type { ReactNode } from 'react';

// From js/api.js:90:
//   <div class="tabs">{buttons with .on for active}</div>
// Vanilla also uses `.tabbar` as an outer wrapper in some screens; we expose
// both via an `outer` prop.
export interface Tab<K extends string = string> {
  key: K;
  label: ReactNode;
}

export interface TabsProps<K extends string = string> {
  tabs: Tab<K>[];
  active: K;
  onChange: (key: K) => void;
  outer?: boolean;
}

export function Tabs<K extends string = string>({ tabs, active, onChange, outer }: TabsProps<K>) {
  const list = (
    <div className="tabs">
      {tabs.map((t) => (
        <button
          key={t.key}
          className={active === t.key ? 'on' : ''}
          onClick={() => onChange(t.key)}
          aria-pressed={active === t.key}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
  return outer ? <div className="tabbar">{list}</div> : list;
}
