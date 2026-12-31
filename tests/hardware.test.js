// The whole life of a hardware store: units, wholesale prices, purchases, credit, quotations and reports.
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), { start, cash } = require('./helper');
let t; before(async () => { t = await start(); }); after(() => t.stop());
const hw = () => t.shop('Hardware'), unitOf = async (c, pid, u) => (await c.boot()).products.find(p => p.id === pid).units.find(x => x.unit === u).id;
const wire = (c, o = {}) => c.product({ name: 'Wire 2.5 mm', category: 'Electrical wires', unit: 'm', purchasePrice: 20, sellPrice: 30, wholesalePrice: 26, stock: 500, units: [{ unit: 'roll', factor: 100, sellPrice: 2800, barcode: 'ROLL-1' }], ...o });
const day = n => t.C.addDays(t.C.today(), n);

test('registering a hardware store saves its type, categories and quotations module; other types are unchanged', async () => {
  const c = await hw(), b = await c.boot(); assert.equal(b.business.type, 'Hardware'); assert.ok(b.modules.includes('quotations')); assert.equal(b.categories.length, 38);
  assert.deepEqual([...new Set(b.categories.map(x => x.groupName))], ['Building Materials', 'Electrical Materials', 'Plumbing Materials', 'Paint and Finishing', 'Tools and Equipment']);
  const g = await (await t.shop('Grocery')).boot(); assert.ok(!g.modules.includes('quotations')); assert.equal(g.categories.length, 0);
  const s = await c.get('/public/setup'); assert.equal(s.types.length, 10); assert.ok(s.types.some(x => x[1] === 'Hardware / Building Materials Store'));
});
test('categories can be added, renamed on their products, and only deleted when unused', async () => {
  const c = await hw(), { id } = await c.post('/categories', { group: 'Building Materials', name: 'Gravel', icon: 'building' }), p = await c.product({ category: 'Gravel' });
  assert.equal((await c.call('POST', '/categories', { group: 'X', name: 'gravel' })).status, 409); assert.equal((await c.call('DELETE', '/categories/' + id)).status, 409);
  await c.put('/categories/' + id, { group: 'Building Materials', name: 'Gravel 20 mm', icon: 'building' }); assert.equal((await c.boot()).products.find(x => x.id === p).category, 'Gravel 20 mm');
  await c.product({ category: 'Sand' }); await c.del('/products/' + p); await c.del('/categories/' + id);
  assert.equal((await (await c.as('Cashier')).call('POST', '/categories', { group: 'X', name: 'Y' })).status, 403);
});
test('product details, units and wholesale prices are kept, and checked', async () => {
  const c = await hw(), id = await wire(c, { brand: 'Havells', description: 'Copper, 90 m roll' }); let p = (await c.boot()).products.find(x => x.id === id);
  assert.equal(p.description, 'Copper, 90 m roll'); assert.equal(p.wholesalePrice, 26); assert.equal(p.units[0].factor, 100);
  await c.put('/products/' + id, { name: 'Wire', unit: 'm', sellPrice: 31 }); p = (await c.boot()).products.find(x => x.id === id); assert.equal(p.wholesalePrice, 26); assert.equal(p.units.length, 1); // a client that doesn't know units keeps them
  const bad = (o) => c.call('POST', '/products', { name: 'X', sellPrice: 1, ...o }).then(r => r.status);
  assert.equal(await bad({ units: [{ unit: 'box', factor: 0 }] }), 400); assert.equal(await bad({ unit: 'box', units: [{ unit: 'box', factor: 2 }] }), 400); assert.equal(await bad({ units: [{ unit: 'box', factor: 2 }, { unit: 'box', factor: 3 }] }), 400);
  assert.equal(await bad({ units: [{ unit: 'box', factor: 2, barcode: 'ROLL-1' }] }), 409); assert.equal(await bad({ barcode: 'ROLL-1' }), 409); assert.equal(await bad({ sellPrice: -1 }), 400); assert.equal(await bad({ unit: 'parsec' }), 400); assert.equal(await bad({ tracking: 'serial', units: [{ unit: 'box', factor: 2 }] }), 400);
  assert.equal((await c.call('PUT', '/products/' + id, { name: 'Wire', unit: 'ft', sellPrice: 31 })).status, 400);
  assert.equal((await c.call('POST', '/products', { name: 'Sand', unit: 'm³', sellPrice: 1 })).status, 200);
});
test('each product has its own conversion, and stock moves in the product\'s own unit', async () => {
  const c = await hw(), w = await wire(c), nails = await c.product({ unit: 'pc', sellPrice: 2, stock: 1000, units: [{ unit: 'box', factor: 12 }] }), rods = await c.product({ unit: 'pc', sellPrice: 500, stock: 50, units: [{ unit: 'bundle', factor: 10 }, { unit: 'box', factor: 24 }] });
  const s = await c.sell([{ productId: w, qty: 2, unitId: await unitOf(c, w, 'roll') }, { productId: w, qty: 12.5 }, { productId: nails, qty: 3, unitId: await unitOf(c, nails, 'box') }, { productId: rods, qty: 1, unitId: await unitOf(c, rods, 'bundle') }], cash((5600 + 375 + 72 + 5000) * 1.05));
  assert.equal(s.status, 200, s.data.error); assert.equal(await c.stock(w), 287.5); assert.equal(await c.stock(nails), 964); assert.equal(await c.stock(rods), 40);
  const i = s.data.sale.items[0]; assert.deepEqual([i.unit, i.unitFactor, i.price, i.qty, i.cost], ['roll', 100, 2800, 2, 4000]);
  assert.equal((await c.sell([{ productId: w, qty: 3, unitId: await unitOf(c, w, 'roll') }], cash(8820))).status, 409); // only 287.5 m left
  assert.equal((await c.sell([{ productId: nails, qty: 1.5 }], cash(3.15))).status, 400); // pieces are whole
  assert.equal((await c.sell([{ productId: nails, qty: 1, unitId: await unitOf(c, w, 'roll') }], cash(1))).status, 400); // another product's unit
  await c.post(`/sales/${s.data.sale.id}/refund`, { key: t.key(), method: 'Cash', reason: 'Too much', items: [{ itemId: i.id, qty: 1 }] }); assert.equal(await c.stock(w), 387.5);
  const r = await c.get(`/reports/sales?from=${day(0)}&to=${day(0)}`); assert.equal(r.items.find(x => x.id === w).qty, 112.5);
});
test('wholesale prices: automatic for wholesale customers, a discount for anyone else', async () => {
  const c = await hw(), w = await wire(c), u = await unitOf(c, w, 'roll'), whole = await c.customer({ type: 'Wholesale Customer' }); await c.put('/pricing', { type: 'Wholesale Customer', percent: 10 });
  const s = await c.sell([{ productId: w, qty: 1, unitId: u }, { productId: w, qty: 10 }], cash(2860 * 1.05), { customerId: whole, priceLevel: 'wholesale' }); assert.equal(s.status, 200, s.data.error); assert.equal(s.data.sale.priceLevel, 'wholesale');
  const x = await c.as('Cashier', { perms: { screens: ['pos'], actions: [] } }); assert.equal((await x.sell([{ productId: w, qty: 1 }], cash(27.3), { priceLevel: 'wholesale' })).status, 403); assert.equal((await x.sell([{ productId: w, qty: 1 }], cash(27.3), { priceLevel: 'wholesale', customerId: whole })).status, 200);
});
test('buying in rolls raises stock in metres, with the right cost and supplier balance', async () => {
  const c = await hw(), w = await wire(c, { stock: 0 }), u = await unitOf(c, w, 'roll'), sup = (await c.post('/suppliers', { name: 'Lhaki Steel' })).id;
  const po = await c.post('/purchase-orders', { supplierId: sup, send: true, items: [{ productId: w, qty: 5, cost: 1850, unitId: u }] }), item = (await c.get('/purchasing')).orders[0].items[0]; assert.equal(po.total, 9250); assert.equal(item.unit, 'roll');
  await c.post('/goods-receipts', { key: t.key(), poId: po.id, invoiceNo: 'S-1', tax: 370, paid: 2000, items: [{ productId: w, poItemId: item.id, qty: 4, cost: 1850 }] });
  const b = await c.boot(), p = b.products.find(x => x.id === w); assert.equal(p.stock, 400); assert.equal(p.avgCost, 18.5); assert.equal(p.purchasePrice, 18.5); assert.equal(b.suppliers[0].balance, 7400 + 370 - 2000); assert.equal((await c.get('/purchasing')).orders[0].status, 'Part received');
  await c.post('/supplier-returns', { supplierId: sup, reason: 'Damaged', items: [{ productId: w, qty: 1, cost: 1850, unitId: u }] }); assert.equal(await c.stock(w), 300);
  await c.post('/stock/adjust', { productId: w, type: 'Damaged', qty: 1, unitId: u, note: 'Cut' }); assert.equal(await c.stock(w), 200);
  const r = await c.get(`/reports/purchases?from=${day(0)}&to=${day(0)}`); assert.deepEqual([r.totals.bought, r.totals.paid, r.totals.returned, r.totals.owed], [7770, 2000, 1850, 3920]); assert.equal(r.items[0].qty, 400);
});
test('credit sale with a due date, part payment, statement and overdue invoices', async () => {
  const c = await hw(), p = await c.product({ sellPrice: 1000, stock: 100 }), cus = await c.customer({ creditLimit: 5000 });
  const sell = (qty, credit, dueDate) => c.sell([{ productId: p, qty }], [...(1050 * qty > credit ? cash(1050 * qty - credit) : []), { method: 'Credit', amount: credit }], { customerId: cus, dueDate });
  assert.equal((await sell(1, 1050, day(-1))).status, 400); const a = await sell(2, 1500, day(10)), b = await sell(1, 1050, day(30)); assert.equal(a.data.sale.dueDate, day(10)); assert.equal(b.status, 200);
  t.db.run('UPDATE sales SET due_date=? WHERE id=?', day(-3), a.data.sale.id); await c.post(`/customers/${cus}/payments`, { amount: 600, method: 'Cash' });
  const [o] = await c.get('/credit'); assert.equal(o.balance, 1950); assert.deepEqual(o.invoices.map(i => i.open), [900, 1050]); assert.equal(o.overdue, 900); assert.equal(o.daysLate, 3);
  const s = await c.get(`/customers/${cus}/statement?from=${day(0)}&to=${day(0)}`); assert.deepEqual([s.opening, s.charged, s.paid, s.closing], [0, 2550, 600, 1950]); assert.equal(s.entries.length, 3);
});
test('a quotation is priced, approved and sold once at the quoted price', async () => {
  const c = await hw(), w = await wire(c), u = await unitOf(c, w, 'roll'), cus = await c.customer();
  const q = await c.post('/quotations', { customerId: cus, project: 'House in Taba', validUntil: day(15), billDiscount: { type: 'percent', value: 10 }, charges: 200, items: [{ productId: w, qty: 2, unitId: u, discount: 100 }, { productId: w, qty: 33 }] });
  assert.equal(q.status, 'Pending'); assert.equal(q.subtotal, 6590); assert.equal(q.discount, 749); assert.equal(q.total, 5841 * 1.05 + 200); assert.equal(await c.stock(w), 500); assert.equal(q.items[0].manual, 100);
  const conv = (o = {}) => c.call('POST', `/quotations/${q.id}/convert`, { key: 'conv', payments: [{ method: 'Cash', amount: 3000 }, { method: 'Credit', amount: q.total - 3000 }], dueDate: day(30), ...o });
  assert.equal((await conv()).status, 409); await c.post(`/quotations/${q.id}/status`, { status: 'Approved' }); await c.put('/products/' + w, { name: 'Wire', unit: 'm', sellPrice: 99 });
  const s = await conv(); assert.equal(s.status, 200, s.data.error); assert.equal(s.data.sale.total, q.total); assert.equal(s.data.sale.tax, q.tax); assert.equal(await c.stock(w), 267); assert.equal((await conv()).data.repeated, true); assert.equal((await conv({ key: 'other' })).status, 409);
  assert.equal((await c.get('/quotations/' + q.id)).invoiceNo, s.data.sale.invoiceNo); assert.equal((await c.call('PUT', '/quotations/' + q.id, {})).status, 409);
  await c.post(`/sales/${s.data.sale.id}/void`, { reason: 'Test' }); assert.equal((await c.get('/quotations/' + q.id)).saleId, null); assert.equal(await c.stock(w), 500); assert.equal((await c.boot()).customers.find(x => x.id === cus).balance, 0);
});
test('quotations expire, can be renewed or rejected, and belong to one business', async () => {
  const c = await hw(), p = await c.product(), make = () => c.post('/quotations', { customerName: 'Walk-in builder', validUntil: day(1), items: [{ productId: p, qty: 1 }] }), q = await make(), st = (s) => c.call('POST', `/quotations/${q.id}/status`, { status: s });
  t.db.run('UPDATE quotations SET valid_until=? WHERE id=?', day(-1), q.id); assert.equal((await c.get('/quotations'))[0].status, 'Expired'); assert.equal((await st('Approved')).status, 409);
  await c.put('/quotations/' + q.id, { customerName: 'Walk-in builder', validUntil: day(5), items: [{ productId: p, qty: 2 }] }); assert.equal((await st('Rejected')).data.status, 'Rejected'); assert.equal((await c.call('POST', `/quotations/${q.id}/convert`, { key: 'z', payments: cash(210) })).status, 409);
  const other = await hw(); for (const [m, u, b] of [['GET', `/quotations/${q.id}`], ['PUT', `/quotations/${q.id}`, {}], ['POST', `/quotations/${q.id}/status`, { status: 'Approved' }], ['POST', `/quotations/${q.id}/convert`, { key: 'q' }]]) assert.equal((await other.call(m, u, b)).status, 404);
  assert.equal((await other.call('POST', '/quotations', { customerName: 'X', validUntil: day(1), items: [{ productId: p, qty: 1 }] })).status, 404); assert.equal((await (await t.shop('Grocery')).call('GET', '/quotations')).status, 403);
  const cid = (await c.boot()).categories[0].id; assert.equal((await other.call('DELETE', '/categories/' + cid)).status, 404); assert.equal((await other.call('GET', `/customers/${await c.customer()}/statement?from=${day(0)}&to=${day(0)}`)).status, 404); assert.equal((await other.get('/overview')).products, 0);
});
test('the dashboard figures agree with the records', async () => {
  const c = await hw(), p = await c.product({ sellPrice: 100, purchasePrice: 60, stock: 20 }), cus = await c.customer(); await c.sell([{ productId: p, qty: 5 }], cash(525)); await c.sell([{ productId: p, qty: 2 }], [{ method: 'Credit', amount: 210 }], { customerId: cus });
  const o = await c.get('/overview'); assert.deepEqual([o.today, o.revenue, o.transactions, o.products, o.stockValue, o.credit], [735, 735, 2, 1, 780, 210]); assert.equal(o.best[0].qty, 7); assert.equal(o.months.length, 12); assert.equal(o.months[11].sales, 735);
  assert.equal((await (await c.as('Cashier')).call('GET', '/overview')).status, 403);
});
