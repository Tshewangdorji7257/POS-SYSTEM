import type { ReactNode } from 'react';

// From script.js:290
//   <section class="panel"><header class="panel-head"><h2>{title}</h2>{action}</header>{body}</section>
export interface PanelProps {
  title: ReactNode;
  action?: ReactNode;
  figure?: ReactNode; // the vanilla stuffs this into the header as `.panel-figure`
  pad?: boolean;      // wraps body in `.panel-pad`
  children: ReactNode;
}

export function Panel({ title, action, figure, pad, children }: PanelProps) {
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>{title}</h2>
        {figure ? <span className="panel-figure mono">{figure}</span> : null}
        {action}
      </header>
      {pad ? <div className="panel-pad">{children}</div> : children}
    </section>
  );
}
