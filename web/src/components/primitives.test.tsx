// Phase 2 safety net: assert the class names each primitive emits. Vanilla
// screens depend on exact class names from style.css; if a rename slips in,
// this file fails before it breaks any screen.
//
// These are shape assertions, NOT visual assertions — Playwright owns pixel
// diffs. They're the kind of 3-line smoke test the brief §11 asks for.
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { Panel } from './Panel';
import { Kpi } from './Kpi';
import { StatList } from './StatList';
import { StatusPill } from './StatusPill';
import { Thumb } from './Thumb';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { DataTable } from './DataTable';
import { Tabs } from './Tabs';
import { SearchBox } from './SearchBox';
import { ColumnChart } from './ColumnChart';
import { BarList } from './BarList';
import { Modal } from './Modal';
import { Field, InlineField } from './Field';
import { FormModal } from './FormModal';
import { Toast } from './Toast';
import { QuickActions } from './QuickActions';
import { CurrencyPicker } from './CurrencyPicker';
import { ErrorBoundary } from './ErrorBoundary';

const inRouter = (node: React.ReactNode) =>
  render(<MemoryRouter>{node}</MemoryRouter>);

describe('Panel', () => {
  it('emits .panel > .panel-head > h2, and .panel-figure when figure set', () => {
    const { container } = render(<Panel title="Sales" figure="Nu. 10.00"><div>body</div></Panel>);
    expect(container.querySelector('section.panel')).toBeTruthy();
    expect(container.querySelector('.panel .panel-head h2')?.textContent).toBe('Sales');
    expect(container.querySelector('.panel-figure.mono')?.textContent).toBe('Nu. 10.00');
  });
});

describe('Kpi', () => {
  it('emits .card.kpi with label and value, optional .kpi-ic and tone class', () => {
    const { container } = render(<Kpi label="Today" value="Nu. 42" icon="cash" tone="good" sub="vs. yesterday" />);
    expect(container.querySelector('.card.kpi')).toBeTruthy();
    expect(container.querySelector('.kpi-ic.good')).toBeTruthy();
    expect(container.querySelector('.label')?.textContent).toBe('Today');
    expect(container.querySelector('.value.good')?.textContent).toBe('Nu. 42');
    expect(container.querySelector('.sub')?.textContent).toBe('vs. yesterday');
  });
});

describe('StatList', () => {
  it('wraps rows in .panel > dl.statlist > div > dt + dd.mono', () => {
    const { container } = render(<StatList title="Floor" rows={[['Tables', '3 of 10']]} />);
    expect(container.querySelector('.panel dl.statlist dt')?.textContent).toBe('Tables');
    expect(container.querySelector('.panel dl.statlist dd.mono')?.textContent).toBe('3 of 10');
  });
});

describe('StatusPill', () => {
  it('uses the first word of the status as the class', () => {
    const { container } = render(<StatusPill status="Partially Refunded" />);
    const pill = container.querySelector('span.pill');
    expect(pill?.className).toBe('pill status-Partially');
    expect(pill?.textContent).toBe('Partially Refunded');
  });
});

describe('Thumb + Avatar', () => {
  it('Thumb renders initials when no image and image tag when set', () => {
    const { container: a } = render(<Thumb name="Jane Doe" />);
    expect(a.querySelector('.pthumb')?.textContent).toBe('JD');
    const { container: b } = render(<Thumb name="x" image="data:," />);
    expect(b.querySelector('.pthumb img')).toBeTruthy();
  });
  it('Avatar emits .avatar with initials', () => {
    const { container } = render(<Avatar name="Dupchu Wangmo" />);
    expect(container.querySelector('.avatar')?.textContent).toBe('DW');
  });
});

describe('Icon', () => {
  it('emits an svg.ic with the given size', () => {
    const { container } = render(<Icon name="pos" size={24} />);
    const svg = container.querySelector('svg.ic');
    expect(svg?.getAttribute('width')).toBe('24');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('DataTable', () => {
  it('marks #-prefixed headers numeric and wraps in .table-wrap', () => {
    const { container } = render(
      <DataTable columns={[{ header: 'Name' }, { header: '#Total' }]}>
        <tr><td>a</td><td className="num mono">1</td></tr>
      </DataTable>,
    );
    expect(container.querySelector('.table-wrap table')).toBeTruthy();
    expect(container.querySelectorAll('thead th')[0]?.textContent).toBe('Name');
    expect(container.querySelectorAll('thead th.num')[0]?.textContent).toBe('Total');
  });
  it('shows the empty-state row when there are no children', () => {
    const { container } = render(<DataTable columns={[{ header: 'A' }]} empty="None" />);
    expect(container.querySelector('tbody .empty-state')?.textContent).toBe('None');
  });
});

describe('Tabs', () => {
  it('marks the active tab with .on and aria-pressed', () => {
    const { container } = render(
      <Tabs active="a" onChange={() => {}} tabs={[{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]} />,
    );
    const btns = container.querySelectorAll('.tabs button');
    expect(btns[0]?.className).toBe('on');
    expect(btns[0]?.getAttribute('aria-pressed')).toBe('true');
    expect(btns[1]?.className).toBe('');
  });
});

describe('SearchBox', () => {
  it('wraps the input in .search and uses type=search', () => {
    const { container } = render(<SearchBox value="" onChange={() => {}} placeholder="Find" />);
    expect(container.querySelector('.search input[type=search]')).toBeTruthy();
    expect(container.querySelector('.search svg.ic')).toBeTruthy();
  });
});

describe('ColumnChart', () => {
  it('emits .colchart with .plot, .cols, .col[role=img], and .collabels', () => {
    const { container } = render(<ColumnChart items={[{ label: 'Mon', value: 10 }, { label: 'Tue', value: 20 }]} />);
    expect(container.querySelector('.colchart .plot .gridline')).toBeTruthy();
    expect(container.querySelectorAll('.colchart .cols .col[role=img]').length).toBe(2);
    expect(container.querySelectorAll('.colchart .collabels span').length).toBe(2);
  });
});

describe('BarList', () => {
  it('emits .barlist > .barrow for each row with nm/vl/tr spans', () => {
    const { container } = render(<BarList rows={[{ label: 'Cash', value: 100, display: 'Nu. 100' }]} />);
    const row = container.querySelector('.barlist .barrow');
    expect(row?.querySelector('.nm')?.textContent).toBe('Cash');
    expect(row?.querySelector('.vl.mono')?.textContent).toBe('Nu. 100');
    expect(row?.querySelector('.tr i')).toBeTruthy();
  });
});

describe('Modal + FormModal + Field + Toast + QuickActions', () => {
  it('Modal: .modal-backdrop > .modal[role=dialog][aria-modal=true] + .modal-close + #modal-title', () => {
    const { container } = render(
      <Modal title="Add" onClose={() => {}} wide>body</Modal>,
    );
    const m = container.querySelector('.modal-backdrop .modal.wide');
    expect(m?.getAttribute('role')).toBe('dialog');
    expect(m?.getAttribute('aria-modal')).toBe('true');
    expect(m?.querySelector('.modal-close')?.getAttribute('aria-label')).toBe('Close');
    expect(m?.querySelector('h2#modal-title')?.textContent).toBe('Add');
  });

  it('FormModal: wraps body in <form id=dynform> with save/cancel buttons', () => {
    const { container } = render(
      <FormModal title="x" onClose={() => {}} onSubmit={() => {}}>
        <input name="a" defaultValue="1" />
      </FormModal>,
    );
    expect(container.querySelector('form#dynform input[name=a]')).toBeTruthy();
    const btns = container.querySelectorAll('.modal-foot button');
    expect(btns.length).toBe(2);
  });

  it('Field: .field with label and hint; InlineField: .inline-field', () => {
    const { container } = render(
      <Field label="Name" htmlFor="x" hint="A short name" optional><input id="x" /></Field>,
    );
    expect(container.querySelector('.field label')?.textContent).toContain('Name');
    expect(container.querySelector('.field label i')?.textContent).toBe('optional');
    expect(container.querySelector('.field .hint')?.textContent).toBe('A short name');
    const { container: i } = render(<InlineField label="From"><input /></InlineField>);
    expect(i.querySelector('label.inline-field span')?.textContent).toBe('From');
  });

  it('Toast: wraps in aria-live polite region; nothing when toast is empty', () => {
    const { container } = render(<Toast />);
    expect(container.querySelector('[aria-live=polite]')).toBeTruthy();
    expect(container.querySelector('.toast')).toBeNull();
  });

  it('QuickActions: .quick-actions with .btn per action', () => {
    const { container } = inRouter(
      <QuickActions actions={[
        { icon: 'pos', label: 'New sale', onClick: () => {}, variant: 'primary' },
        { icon: 'plus', label: 'Add', onClick: () => {} },
      ]} />,
    );
    const btns = container.querySelectorAll('.quick-actions button.btn');
    expect(btns.length).toBe(2);
    expect(btns[0]?.className).toBe('btn primary');
    expect(btns[1]?.className).toBe('btn outline');
  });
});

describe('CurrencyPicker', () => {
  it('emits .cur-picker with .cur-btn, .cur-pop, .cur-list, .cur-item, and a hidden input when named', () => {
    const { container } = render(
      <CurrencyPicker id="reg" value="BTN" onChange={() => {}} name="baseCurrency" />,
    );
    expect(container.querySelector('#cp-reg.cur-picker')).toBeTruthy();
    expect(container.querySelector('input[type=hidden][name=baseCurrency]')?.getAttribute('value')).toBe('BTN');
    expect(container.querySelector('.cur-btn .sym')?.textContent).toBe('Nu.');
    expect(container.querySelector('.cur-pop .cur-search')).toBeTruthy();
    expect(container.querySelectorAll('.cur-list .cur-item').length).toBeGreaterThan(5);
    expect(container.querySelector('.cur-item.sel b')?.textContent).toBe('BTN');
  });
});

describe('ErrorBoundary', () => {
  function Boom(): JSX.Element { throw new Error('nope'); }
  it('renders the fallback when a child throws', () => {
    // Silence the expected React error log from componentDidCatch.
    const err = console.error;
    console.error = () => {};
    try {
      const { container } = render(
        <ErrorBoundary><Boom /></ErrorBoundary>,
      );
      expect(container.querySelector('[role=alert]')?.textContent).toContain('nope');
    } finally {
      console.error = err;
    }
  });
});
