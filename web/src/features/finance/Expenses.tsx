// Ports script.js:screenExpenses (646-653) + js/people.js:openExpenseModal (38).

import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { Kpi } from '../../components/Kpi';
import { Icon } from '../../components/Icon';
import { SearchBox } from '../../components/SearchBox';
import { FormModal } from '../../components/FormModal';
import { Field } from '../../components/Field';
import { api } from '../../lib/api';
import { money } from '../../lib/currency';
import { fmtDate } from '../../lib/format';
import { todayISO } from '../../lib/time';
import { useUiStore } from '../../store/ui';
import { useInvalidateTenant } from '../../lib/tenant';
import type { BootstrapPayload } from '../../lib/tenant';

interface Expense {
  id: string; date: string; name: string; category: string;
  paymentMethod: string; employee?: string; amount: number;
  description?: string;
}

const CATEGORIES = ['Rent', 'Utilities', 'Salaries', 'Supplies', 'Maintenance', 'Transport', 'Marketing', 'Tax & licences', 'Other'];
const METHODS = ['Cash', 'Card', 'Bank Transfer', 'Other'];

export function Expenses() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const expenses = (tenant.expenses as Expense[]) || [];
  const hasShift = !!tenant.shift;
  const invalidate = useInvalidateTenant();
  const toast = useUiStore((s) => s.showToast);

  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);

  const sorted = useMemo(
    () => [...expenses].sort((a, b) => b.date.localeCompare(a.date)),
    [expenses],
  );
  const today = todayISO();
  const mo = today.slice(0, 7);
  const sum = (l: Expense[]) => l.reduce((s, e) => s + Number(e.amount || 0), 0);

  const needle = search.trim().toLowerCase();
  const rows = needle
    ? sorted.filter((e) => [e.name, e.category, e.paymentMethod, e.employee || '']
        .join(' ').toLowerCase().includes(needle))
    : sorted;

  const create = useMutation({
    mutationFn: (v: Record<string, unknown>) => api('POST', '/expenses', v),
    onSuccess: () => { toast('Expense recorded.'); setAdding(false); invalidate(); },
    onError: (e: Error) => toast(e.message),
  });

  return (
    <div className="stack">
      <div className="grid cols-3">
        <Kpi label="Today" value={money(sum(sorted.filter((e) => e.date === today)))} icon="expenses" />
        <Kpi label="This month" value={money(sum(sorted.filter((e) => e.date.startsWith(mo))))} icon="clock" />
        <Kpi label="All time" value={money(sum(sorted))} icon="reports" />
      </div>
      <div>
        <div className="toolbar">
          <SearchBox placeholder="Search expenses" value={search} onChange={setSearch} />
          <span className="spacer" />
          <button className="btn primary" onClick={() => setAdding(true)}>
            <Icon name="plus" />Record expense
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th><th>Expense</th><th>Category</th>
                <th>Payment</th><th>Recorded by</th><th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.length ? rows.map((e) => (
                <tr key={e.id}>
                  <td className="nowrap">{fmtDate(e.date)}</td>
                  <td className="strong">{e.name}</td>
                  <td><span className="pill">{e.category}</span></td>
                  <td>{e.paymentMethod}</td>
                  <td className="dim">{e.employee || ''}</td>
                  <td className="mono num strong">{money(e.amount)}</td>
                </tr>
              )) : (
                <tr><td colSpan={6} className="empty-state">
                  {needle ? 'No match.' : 'No expenses recorded yet.'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {adding ? (
        <FormModal title="Record expense" wide onClose={() => setAdding(false)}
          onSubmit={async (fd) => {
            await create.mutateAsync({
              name: String(fd.get('name') || ''),
              category: String(fd.get('category') || CATEGORIES[0]),
              amount: Number(fd.get('amount') || 0),
              date: String(fd.get('date') || today),
              paymentMethod: String(fd.get('paymentMethod') || METHODS[0]),
              fromTill: fd.get('fromTill') === 'on',
              description: String(fd.get('description') || ''),
            });
          }}>
          <Field label="What was it for" htmlFor="ex-name">
            <input id="ex-name" name="name" required />
          </Field>
          <Field label="Category" htmlFor="ex-cat">
            <select id="ex-cat" name="category" defaultValue="Rent">
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Amount" htmlFor="ex-amt">
            <input id="ex-amt" name="amount" type="number" step="0.01" required />
          </Field>
          <Field label="Date" htmlFor="ex-date">
            <input id="ex-date" name="date" type="date" defaultValue={today} required />
          </Field>
          <Field label="Paid by" htmlFor="ex-pm">
            <select id="ex-pm" name="paymentMethod" defaultValue="Cash">
              {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          {hasShift ? (
            <Field label="Cash was taken from my open till" htmlFor="ex-till" row>
              <input id="ex-till" name="fromTill" type="checkbox" />
            </Field>
          ) : null}
          <Field label="Details" htmlFor="ex-desc" optional full>
            <textarea id="ex-desc" name="description" />
          </Field>
        </FormModal>
      ) : null}
    </div>
  );
}
