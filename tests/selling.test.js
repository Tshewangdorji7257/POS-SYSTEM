const test = require('node:test'), A = require('node:assert/strict'), { start, cash } = require('./helper');
let s; test.before(async () => { s = await start(); }); test.after(() => s.stop());

test('checkout saves the invoice, GST, payment and stock together', async () => {
  const c = await s.shop(), p = await c.product(); const r = await c.sell([{ productId: p, qty: 2 }], [{ method: 'Cash', amount: 210, cashReceived: 500 }], { expectedTotal: 210 });
  A.equal(r.status, 200); const x = r.data.sale; A.equal(x.total, 210); A.equal(x.tax, 10); A.equal(x.cost, 120); A.match(x.invoiceNo, /^INV-\d{4}-00001$/); A.equal(x.payments[0].amount, 210); A.equal(await c.stock(p), 8);
  const db = s.db.get('SELECT * FROM sales WHERE id=?', x.id); A.equal(db.total_c, 21000); A.equal(s.db.get("SELECT qty FROM stock_moves WHERE ref_id=? AND type='Sale'", x.id).qty, -2);
});
test('sending the same checkout twice records one sale', async () => {
  const c = await s.shop(), p = await c.product(), body = { key: s.key(), items: [{ productId: p, qty: 1 }], payments: cash(105) };
  const all = await Promise.all([1, 2, 3, 4].map(() => c.call('POST', '/sales', body))); A.ok(all.every(r => r.status === 200)); A.equal(new Set(all.map(r => r.data.sale.id)).size, 1); A.equal(all.filter(r => r.data.repeated).length, 3); A.equal(await c.stock(p), 9);
});
test('the server sets the price: a changed total is refused', async () => {
  const c = await s.shop(), p = await c.product(); let r = await c.sell([{ productId: p, qty: 1, price: 1 }], cash(1.05), { expectedTotal: 1.05 }); A.equal(r.status, 409); A.equal(r.data.code, 'PRICE'); r = await c.sell([{ productId: p, qty: 1 }], cash(1)); A.equal(r.status, 400); A.equal(await c.stock(p), 10);
});
test('selling more than is in stock changes nothing', async () => {
  const c = await s.shop(), a = await c.product(), b = await c.product({ stock: 1 }); const r = await c.sell([{ productId: a, qty: 1 }, { productId: b, qty: 2 }], cash(315)); A.equal(r.status, 409); A.equal(r.data.code, 'STOCK'); A.equal(await c.stock(a), 10); A.equal(s.db.get('SELECT COUNT(*) n FROM sales WHERE business_id=?', c.bid).n, 0);
});
test('the last item can be sold only once when two tills sell at the same time', async () => {
  const c = await s.shop(), p = await c.product({ stock: 1 }); const r = await Promise.all([1, 2, 3].map(() => c.sell([{ productId: p, qty: 1 }], cash(105)))); A.deepEqual(r.map(x => x.status).sort(), [200, 409, 409]); A.equal(await c.stock(p), 0);
});
test('split payment, unchecked wallet money and a reused reference', async () => {
  const c = await s.shop(), p = await c.product(); const pay = [{ method: 'Cash', amount: 50 }, { method: 'mBoB', amount: 55, journalNo: 'J-77' }]; let r = await c.sell([{ productId: p, qty: 1 }], pay); A.equal(r.status, 200); const m = r.data.sale.payments.find(x => x.method === 'mBoB'); A.equal(m.verification, 'Unchecked');
  r = await c.sell([{ productId: p, qty: 1 }], pay); A.equal(r.status, 409); await c.post(`/payments/${m.id}/check`, { result: 'Checked' }); A.equal(s.db.get('SELECT verification v FROM payments WHERE id=?', m.id).v, 'Checked');
});
test('partial payment goes on the customer account and can be settled', async () => {
  const c = await s.shop(), p = await c.product(), u = await c.customer({ creditLimit: 50 }); let r = await c.sell([{ productId: p, qty: 1 }], [{ method: 'Cash', amount: 5 }, { method: 'Credit', amount: 100 }]); A.equal(r.status, 400);
  r = await c.sell([{ productId: p, qty: 1 }], [{ method: 'Cash', amount: 5 }, { method: 'Credit', amount: 100 }], { customerId: u }); A.equal(r.status, 200); A.equal(r.data.warnings.length, 1); A.equal(r.data.sale.paid, 5);
  A.equal((await c.call('POST', `/customers/${u}/payments`, { amount: 101, method: 'Cash' })).status, 400); A.equal((await c.post(`/customers/${u}/payments`, { amount: 40, method: 'Cash' })).balance, 60);
  await c.put('/settings', { blockOverLimit: true }); A.equal((await c.sell([{ productId: p, qty: 1 }], [{ method: 'Credit', amount: 105 }], { customerId: u })).status, 409);
});
test('discounts, promotions and customer pricing', async () => {
  const c = await s.shop(), p = await c.product(), d = s.C.today(); await c.post('/promotions', { name: 'Losar', scope: 'product', target: p, percent: 10, starts: d, ends: d }); await c.put('/pricing', { type: 'Wholesale', percent: 10 }); const u = await c.customer({ type: 'Wholesale' });
  let r = await c.sell([{ productId: p, qty: 1 }], cash(94.5)); A.equal(r.status, 200); A.equal(r.data.sale.discount, 10); r = await c.sell([{ productId: p, qty: 1 }], cash(85.05), { customerId: u }); A.equal(r.status, 200);
  const w = await c.as('Receptionist'); A.equal((await w.sell([{ productId: p, qty: 1, discount: 5 }], cash(1))).status, 403);
});
test('refund puts stock back once, and a full refund closes the sale', async () => {
  const c = await s.shop(), p = await c.product(), x = (await c.sell([{ productId: p, qty: 3 }], cash(315))).data.sale, i = x.items[0].id, key = s.key();
  let r = await c.post(`/sales/${x.id}/refund`, { key, method: 'Cash', reason: 'Damaged', items: [{ itemId: i, qty: 1 }] }); A.equal(r.ret.amount, 105); A.equal(r.sale.status, 'Partially Refunded'); r = await c.post(`/sales/${x.id}/refund`, { key, method: 'Cash', reason: 'Damaged', items: [{ itemId: i, qty: 1 }] }); A.equal(r.repeated, true); A.equal(await c.stock(p), 8);
  A.equal((await c.call('POST', `/sales/${x.id}/refund`, { key: s.key(), method: 'Cash', reason: 'x', items: [{ itemId: i, qty: 3 }] })).status, 409);
  r = await c.post(`/sales/${x.id}/refund`, { key: s.key(), method: 'Cash', reason: 'x', items: [{ itemId: i, qty: 2, restock: false }] }); A.equal(r.sale.status, 'Refunded'); A.equal(r.sale.refunded, 315); A.equal(await c.stock(p), 8);
});
test('refund of a credit sale lowers the debt before paying anything out', async () => {
  const c = await s.shop(), p = await c.product(), u = await c.customer(), x = (await c.sell([{ productId: p, qty: 2 }], [{ method: 'Cash', amount: 110 }, { method: 'Credit', amount: 100 }], { customerId: u })).data.sale;
  const r = await c.post(`/sales/${x.id}/refund`, { key: s.key(), method: 'Cash', reason: 'x', items: [{ itemId: x.items[0].id, qty: 2 }] }); A.equal(r.ret.creditReduced, 100); A.equal(s.db.get("SELECT amount_c a FROM payments WHERE kind='Refund' AND sale_id=?", x.id).a, 11000); A.equal(s.db.get('SELECT balance_c b FROM customers WHERE id=?', u).b, 0);
});
test('exchange: a credit note pays for another item and cannot be overspent', async () => {
  const c = await s.shop('Clothing'), p = await c.product(), q = await c.product(), x = (await c.sell([{ productId: p, qty: 1 }], cash(105))).data.sale, r = await c.post(`/sales/${x.id}/refund`, { key: s.key(), method: 'Credit note', reason: 'Exchange', items: [{ itemId: x.items[0].id, qty: 1 }] });
  const pay = [{ method: 'Credit note', amount: 105, journalNo: r.ret.creditNote }]; A.equal((await c.sell([{ productId: q, qty: 1 }], pay)).status, 200); A.equal((await c.sell([{ productId: q, qty: 1 }], pay)).status, 409);
});
test('voiding puts everything back, but not after the till is closed', async () => {
  const c = await s.shop(), p = await c.product(), u = await c.customer(), a = (await c.sell([{ productId: p, qty: 1 }], [{ method: 'Credit', amount: 105 }], { customerId: u })).data.sale; await c.post(`/sales/${a.id}/void`, { reason: 'Mistake' }); A.equal(await c.stock(p), 10); A.equal(s.db.get('SELECT balance_c b FROM customers WHERE id=?', u).b, 0); A.equal((await c.call('POST', `/sales/${a.id}/void`, { reason: 'again' })).status, 409);
  const t = await c.post('/shifts', { opening: 100 }), b = (await c.sell([{ productId: p, qty: 1 }], cash(105))).data.sale; await c.post(`/shifts/${t.id}/close`, { counted: 200 }); A.equal((await c.call('POST', `/sales/${b.id}/void`, { reason: 'late' })).status, 409);
});
test('till closing counts cash sales, refunds and cash in and out', async () => {
  const c = await s.shop(), p = await c.product(); await c.put('/settings', { requireShift: true }); A.equal((await c.sell([{ productId: p, qty: 1 }], cash(105))).data.code, 'SHIFT'); const t = await c.post('/shifts', { opening: 1000 }); A.equal((await c.call('POST', '/shifts', { opening: 1 })).status, 409);
  const x = (await c.sell([{ productId: p, qty: 2 }], [{ method: 'Cash', amount: 110 }, { method: 'mPay', amount: 100, journalNo: 'M1' }])).data.sale; await c.post(`/sales/${x.id}/refund`, { key: s.key(), method: 'Cash', reason: 'x', items: [{ itemId: x.items[0].id, qty: 1 }] }); await c.post(`/shifts/${t.id}/cash`, { type: 'out', amount: 50, reason: 'Tea' }); await c.post('/expenses', { name: 'Taxi', category: 'Transport', amount: 20, date: s.C.today(), paymentMethod: 'Cash', fromTill: true });
  const r = await c.post(`/shifts/${t.id}/close`, { counted: 930 }); A.equal(r.expected, 1000 + 110 - 105 - 50 - 20); A.equal(r.difference, -5); A.equal(r.summary.methods.mPay.in, 100);
});
test('loyalty points are earned, spent and never go below zero', async () => {
  const c = await s.shop(), p = await c.product(), u = await c.customer(); await c.put('/settings', { loyalty: { on: true, spend: 10, value: 1 } }); await c.sell([{ productId: p, qty: 1 }], cash(105), { customerId: u }); A.equal(s.db.get('SELECT points n FROM customers WHERE id=?', u).n, 10);
  A.equal((await c.sell([{ productId: p, qty: 1 }], [{ method: 'Points', amount: 11 }, { method: 'Cash', amount: 94 }], { customerId: u })).status, 409); A.equal((await c.sell([{ productId: p, qty: 1 }], [{ method: 'Points', amount: 10 }, { method: 'Cash', amount: 95 }], { customerId: u })).status, 200); A.equal(s.db.get('SELECT points n FROM customers WHERE id=?', u).n, 9);
});
test('held sales are taken back once', async () => { const c = await s.shop(), h = await c.post('/held', { label: 'Aum Dema', data: { cart: [1] } }); A.deepEqual((await c.del('/held/' + h.id)).data, { cart: [1] }); A.equal((await c.call('DELETE', '/held/' + h.id)).status, 404); });
test('reports agree with the sales behind them', async () => {
  const c = await s.shop(), p = await c.product(), d = s.C.today(), x = (await c.sell([{ productId: p, qty: 3 }], cash(315))).data.sale; await c.post(`/sales/${x.id}/refund`, { key: s.key(), method: 'Cash', reason: 'x', items: [{ itemId: x.items[0].id, qty: 1 }] }); const v = (await c.sell([{ productId: p, qty: 1 }], cash(105))).data.sale; await c.post(`/sales/${v.id}/void`, { reason: 'x' }); await c.post('/expenses', { name: 'Rent', category: 'Rent', amount: 30, date: d, paymentMethod: 'Cash' }); await c.post('/stock/adjust', { productId: p, type: 'Damaged', qty: 1 });
  const q = `?from=${d}&to=${d}`, r = await c.get('/reports/sales' + q); A.equal(r.totals.net, 210); A.equal(r.totals.tax, 10); A.equal(r.totals.voided, 1); A.equal(r.items[0].qty, 2); A.equal(r.methods[0].received - r.methods[0].refunded, 210);
  const f = await c.get('/reports/finance' + q); A.equal(f.pl.revenue, 200); A.equal(f.pl.cogs, 120); A.equal(f.pl.stockLoss, 60); A.equal(f.pl.netProfit, -10); A.equal(f.cashIn - f.cashOut, 180); const g = await c.get('/reports/gst' + q); A.equal(g.output, 10); const k = await c.get('/reports/stock'); A.equal(k.value, 7 * 60); A.equal((await c.get('/reports/sales' + q + '&scope=all')).branches[0].net, 210);
});
