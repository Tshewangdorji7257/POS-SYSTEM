// Money out to suppliers, and the slot where real payment providers plug in.
const C = require('../lib/core'), X = require('../lib/context'), Catalog = require('../../shared/catalog');
const METHODS_OUT = ['Cash', 'Bank', ...Catalog.PAYMENTS.wallets];
function paySupplier(db, ctx, sid, amount, o) {
  const s = X.own(db, ctx, 'suppliers', sid, 'Supplier'), day = C.local(), shift = X.openShift(db, ctx), method = C.v.one(o.method || 'Cash', METHODS_OUT, 'Payment method');
  if (amount <= 0) throw C.bad('Enter an amount greater than zero.'); if (amount > s.balance_c) throw C.bad(`You owe ${s.name} only ${C.money(s.balance_c)}.`);
  db.insert('payments', { id: C.id('pay'), business_id: ctx.bid, branch_id: ctx.branchId, direction: 'out', kind: 'Supplier payment', ref_no: o.ref || `SP-${String(db.next(ctx.bid, 'supplier_payment')).padStart(4, '0')}`, supplier_id: s.id, method, amount_c: amount, journal_no: C.v.opt(o.journalNo, 'Reference', 80), remarks: C.v.opt(o.remarks, 'Remarks', 500), date: day.date, time: day.time, created_at: C.now(), shift_id: shift ? shift.id : null, user_id: ctx.user.id, created_by: ctx.byName });
  db.run('UPDATE suppliers SET balance_c=balance_c-?, paid_c=paid_c+? WHERE id=?', amount, amount, s.id);
}
// Providers. None is connected: each needs a merchant agreement, an official API specification and credentials.
// A provider is { name, configured(env), createPayment({amount, reference}), getStatus(providerRef) }. A sale may only be
// marked "Confirmed by provider" from getStatus() or a signature-checked callback, never from the browser.
const providers = [
  { code: 'mbob', name: 'mBoB (Bank of Bhutan)', env: ['MBOB_MERCHANT_ID', 'MBOB_API_KEY'] },
  { code: 'mpay', name: 'mPay (Bhutan National Bank)', env: ['MPAY_MERCHANT_ID', 'MPAY_API_KEY'] },
  { code: 'rma', name: 'RMA payment gateway (cards)', env: ['RMA_BENEFICIARY_ID', 'RMA_PRIVATE_KEY'] }
];
const providerStatus = () => providers.map(p => ({ code: p.code, name: p.name, connected: false, credentials: p.env.every(k => process.env[k]) ? 'present' : 'missing' }));
module.exports = { METHODS_OUT, paySupplier, providerStatus };
