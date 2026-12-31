// Quotations: priced like a sale, kept until the customer decides, then turned into a sale at the quoted prices.
const S = require('../services/sales'), Stock = require('../services/stock');
module.exports = ({ route, db, C, X }) => {
  const { v, bad, conflict, id, outAll, cents } = C, nu = c => c / 100;
  // A quotation nobody took up by its last day has expired
  const expire = (ctx) => db.run("UPDATE quotations SET status='Expired' WHERE business_id=? AND status IN('Pending','Approved') AND sale_id IS NULL AND valid_until<?", ctx.bid, C.today());
  const SELECT = 'SELECT q.*, c.name cust_name, c.phone cust_phone, c.address cust_address, c.gst_id cust_gst, s.invoice_no FROM quotations q LEFT JOIN customers c ON c.id=q.customer_id LEFT JOIN sales s ON s.id=q.sale_id';
  const one = (qid) => { const q = C.out(db.get(`${SELECT} WHERE q.id=?`, qid)); q.items = outAll(db.all('SELECT * FROM quotation_items WHERE quotation_id=? ORDER BY rowid', qid)); return q; };
  const mine = (ctx, qid) => { expire(ctx); return X.ownHere(db, ctx, 'quotations', qid, 'Quotation'); };

  function save(ctx, b, old) {
    const cust = b.customerId ? X.own(db, ctx, 'customers', b.customerId, 'Customer') : null, name = cust ? cust.name : v.str(b.customerName, 'Customer name', { max: 160 }), until = v.date(b.validUntil, 'Valid until'); if (until < C.today()) throw bad('The last valid day is in the past.');
    const level = S.priceLevel(ctx, b, cust), lines = S.priceLines(db, ctx, v.list(b.items, 'item'), level), { bill, bd } = S.billFor(ctx, cust, b, lines, { level });
    if (b.expectedTotal !== undefined && cents(b.expectedTotal) !== cents(bill.total)) throw conflict(`Prices have changed. The new total is ${C.money(cents(bill.total))}.`, { code: 'PRICE' });
    const row = { customer_id: cust ? cust.id : null, customer_name: name, project: v.opt(b.project, 'Project', 160), status: 'Pending', valid_until: until, price_level: level, bill_discount_json: bd ? JSON.stringify(bd) : null, subtotal_c: cents(bill.subtotal), discount_c: cents(bill.discount), taxable_c: cents(bill.taxable), tax_c: cents(bill.tax), charges_c: cents(bill.charges), total_c: cents(bill.total), notes: v.opt(b.notes, 'Notes', 1000), updated_at: C.now() };
    let qid = old && old.id;
    if (old) { db.update('quotations', qid, row); db.run('DELETE FROM quotation_items WHERE quotation_id=?', qid); }
    else { qid = id('quo'); db.insert('quotations', { id: qid, business_id: ctx.bid, branch_id: ctx.branchId, no: `QT-${C.today().slice(0, 4)}-${String(db.next(ctx.bid, 'quotation')).padStart(5, '0')}`, date: C.today(), created_by: ctx.byName, created_at: C.now(), ...row }); }
    bill.lines.forEach((l, i) => db.insert('quotation_items', { id: id('qi'), quotation_id: qid, product_id: l.productId, name: l.name, unit_id: l.unitId, unit: l.unit, unit_factor: l.factor, qty: l.qty, price_c: cents(l.price), manual_c: v.money(b.items[i].discount, 'Discount', { req: false }), discount_c: cents(l.discount), tax_rate: l.taxRate, inclusive: l.inclusive ? 1 : 0, taxable_c: cents(l.taxable), tax_c: cents(l.tax), total_c: cents(l.total) }));
    return qid;
  }
  route('get', '/quotations', 'quotations', (ctx) => { expire(ctx); return outAll(db.all(`${SELECT} WHERE q.branch_id=? ORDER BY q.created_at DESC LIMIT 500`, ctx.branchId)); });
  route('get', '/quotations/:id', 'quotations', (ctx, req) => one(mine(ctx, req.params.id).id));
  route('post', '/quotations', 'quotations', (ctx, req) => db.tx(() => { const q = one(save(ctx, req.body)); X.audit(db, ctx, 'Quotation created', `${q.no} for ${q.customerName}: ${C.money(cents(q.total))}`); return q; }));
  route('put', '/quotations/:id', 'quotations', (ctx, req) => db.tx(() => { const old = mine(ctx, req.params.id); if (old.sale_id) throw conflict(`${old.no} has already been turned into a sale.`); if (old.status === 'Approved') throw conflict('This quotation is approved. Set it back to pending before changing it.'); save(ctx, req.body, old); X.audit(db, ctx, 'Quotation changed', old.no); return one(old.id); }));
  route('post', '/quotations/:id/status', 'quotations', (ctx, req) => db.tx(() => { const q = mine(ctx, req.params.id), to = v.one(req.body.status, ['Pending', 'Approved', 'Rejected'], 'Status'); if (q.sale_id) throw conflict(`${q.no} has already been turned into a sale.`); if (q.status === 'Expired') throw conflict('This quotation has expired. Edit it and choose a new last valid day.'); if (q.status === to) return one(q.id); if (q.status === 'Rejected' && to === 'Approved') throw conflict('Set the quotation back to pending first.');
    db.run('UPDATE quotations SET status=?, updated_at=? WHERE id=?', to, C.now(), q.id); X.audit(db, ctx, `Quotation ${to.toLowerCase()}`, q.no); return one(q.id); }));
  route('post', '/quotations/:id/convert', 'quotations', (ctx, req) => {
    if (!ctx.sees('pos')) throw C.denied('Only staff who can sell can turn a quotation into a sale.'); const key = S.keyOf(req.body);
    return db.tx(() => {
      const seen = S.repeat(db, ctx, key); if (seen) return { sale: S.saleOut(db, seen.id), repeated: true, warnings: [] };
      const q = mine(ctx, req.params.id); if (q.sale_id) throw conflict(`${q.no} has already been turned into a sale.`); if (q.status !== 'Approved') throw conflict(`Only approved quotations can be sold. This one is ${q.status.toLowerCase()}.`);
      const lines = db.all('SELECT * FROM quotation_items WHERE quotation_id=? ORDER BY rowid', q.id).map(i => { const p = Stock.product(db, ctx, i.product_id); if (!p.active || !p.sellable) throw bad(`${p.name} is not for sale any more.`); if (p.tracking === 'serial') throw bad(`${p.name} needs serial numbers. Sell it at the till.`); return { p, productId: p.id, name: i.name, price: nu(i.price_c), qty: i.qty, discount: nu(i.discount_c), taxRate: i.tax_rate, inclusive: !!i.inclusive, unitId: i.unit_id, unit: i.unit, factor: i.unit_factor }; });
      const r = S.postSale(db, ctx, { key, customerId: q.customer_id, charges: nu(q.charges_c), payments: req.body.payments, dueDate: req.body.dueDate, expectedTotal: nu(q.total_c) }, lines, { type: 'quotation', id: q.id, noTier: true, level: q.price_level });
      db.run('UPDATE quotations SET sale_id=?, updated_at=? WHERE id=?', r.saleId, C.now(), q.id); X.audit(db, ctx, 'Quotation sold', `${q.no} → ${r.invoice}`); return { sale: S.saleOut(db, r.saleId), warnings: r.warnings };
    });
  });
};
