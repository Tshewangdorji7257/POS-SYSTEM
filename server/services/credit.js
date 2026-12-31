// What customers owe, invoice by invoice. Payments are taken against the whole balance, so they clear the oldest invoice first.
const C = require('../lib/core');
function openInvoices(db, c) {
  let left = c.balance_c; const list = [], day = C.today();
  if (left <= 0) return list;
  for (const s of db.all("SELECT s.id, s.invoice_no, s.date, s.due_date, s.total_c, s.credit_c-COALESCE((SELECT SUM(credit_reduced_c) FROM returns r WHERE r.sale_id=s.id),0) owed FROM sales s WHERE s.customer_id=? AND s.status<>'Voided' AND s.credit_c>0 ORDER BY s.created_at DESC, s.rowid DESC", c.id)) {
    if (left <= 0) break; const open = Math.min(left, s.owed); if (open <= 0) continue; left -= open;
    list.unshift({ saleId: s.id, invoiceNo: s.invoice_no, date: s.date, dueDate: s.due_date, total: s.total_c / 100, open: open / 100, overdue: !!s.due_date && s.due_date < day, daysLate: s.due_date && s.due_date < day ? C.nights(s.due_date, day) : 0 });
  }
  return list;
}
function owing(db, bid) {
  return db.all('SELECT * FROM customers WHERE business_id=? AND balance_c>0 ORDER BY balance_c DESC', bid).map(c => { const invoices = openInvoices(db, c), late = invoices.filter(i => i.overdue), due = invoices.map(i => i.dueDate).filter(Boolean).sort();
    return { id: c.id, name: c.name, phone: c.phone, balance: c.balance_c / 100, creditLimit: c.credit_limit_c / 100, overdue: Math.round(late.reduce((s, i) => s + i.open, 0) * 100) / 100, nextDue: due[0] || null, daysLate: Math.max(0, ...late.map(i => i.daysLate)), invoices }; });
}
// Every change to a customer's balance in a period, with the balance before and after
function statement(db, c, from, to) {
  const rows = [
    ...db.all("SELECT date, created_at at, id saleId, invoice_no ref, credit_c amount, due_date due, total_c total FROM sales WHERE customer_id=? AND status<>'Voided' AND credit_c>0", c.id).map(r => ({ ...r, what: 'Credit sale', sign: 1 })),
    ...db.all("SELECT date, created_at at, ref_no ref, amount_c amount, method FROM payments WHERE customer_id=? AND kind='Credit settlement' AND status='Completed'", c.id).map(r => ({ ...r, what: `Payment by ${r.method}`, sign: -1 })),
    ...db.all("SELECT r.date, r.created_at at, r.no ref, r.credit_reduced_c amount FROM returns r JOIN sales s ON s.id=r.sale_id WHERE s.customer_id=? AND r.credit_reduced_c>0 AND s.status<>'Voided'", c.id).map(r => ({ ...r, what: 'Goods returned', sign: -1 }))
  ].sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at));
  const sum = l => l.reduce((s, r) => s + r.sign * r.amount, 0); let bal = c.balance_c - sum(rows.filter(r => r.date >= from)); const opening = bal;
  const entries = rows.filter(r => r.date >= from && r.date <= to).map(r => { bal += r.sign * r.amount; return { date: r.date, what: r.what, ref: r.ref, dueDate: r.due || null, charged: r.sign > 0 ? r.amount / 100 : 0, paid: r.sign < 0 ? r.amount / 100 : 0, balance: bal / 100 }; });
  return { customer: C.out(c), from, to, opening: opening / 100, entries, charged: entries.reduce((s, e) => s + C.cents(e.charged), 0) / 100, paid: entries.reduce((s, e) => s + C.cents(e.paid), 0) / 100, closing: bal / 100, open: openInvoices(db, c) };
}
module.exports = { openInvoices, owing, statement };
