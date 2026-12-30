const Stock = require('../services/stock');
const { openShift } = require('../lib/context'), { METHODS_OUT, paySupplier } = require('../services/payments');
module.exports = ({ route, action, db, C, X }) => {
  const { v, bad, conflict, id, out, outAll } = C, nu = c => c / 100;
  const no = (ctx, name, p) => `${p}-${String(db.next(ctx.bid, name)).padStart(5, '0')}`;
  const items = (ctx, list) => v.list(list, 'item').map(i => { const p = Stock.product(db, ctx, i.productId); if (p.has_variants) throw bad(`Choose a size or colour for ${p.name}.`); if (p.kind === 'service' || (p.tracking === 'none' && !p.pack_product_id)) throw bad(`${p.name} doesn't keep stock.`); return { p, qty: v.qty(i.qty), cost: v.money(i.cost, `Cost of ${p.name}`), src: i }; });
  route('get', '/purchasing', 'purchases', (ctx) => {
    const pos = outAll(db.all('SELECT * FROM purchase_orders WHERE branch_id=? ORDER BY created_at DESC LIMIT 300', ctx.branchId)), by = {};
    outAll(db.all('SELECT i.*, p.name, p.unit, p.tracking FROM po_items i JOIN products p ON p.id=i.product_id JOIN purchase_orders o ON o.id=i.po_id WHERE o.branch_id=? ORDER BY i.rowid', ctx.branchId)).forEach(i => (by[i.poId] = by[i.poId] || []).push(i)); pos.forEach(o => { o.items = by[o.id] || []; });
    return { orders: pos, receipts: outAll(db.all('SELECT * FROM goods_receipts WHERE branch_id=? ORDER BY created_at DESC LIMIT 300', ctx.branchId)), returns: outAll(db.all('SELECT * FROM supplier_returns WHERE branch_id=? ORDER BY created_at DESC LIMIT 100', ctx.branchId)) };
  });
  const savePo = (ctx, b, pid) => { const s = X.own(db, ctx, 'suppliers', b.supplierId, 'Supplier'), list = items(ctx, b.items), total = list.reduce((a, i) => a + Math.round(i.cost * i.qty), 0), row = { supplier_id: s.id, expected: v.date(b.expected, 'Expected date', { req: false }), notes: v.opt(b.notes, 'Notes', 500), total_c: total, status: b.send ? 'Ordered' : 'Draft' };
    if (pid) { db.update('purchase_orders', pid, row); db.run('DELETE FROM po_items WHERE po_id=?', pid); } else { pid = id('po'); db.insert('purchase_orders', { id: pid, business_id: ctx.bid, branch_id: ctx.branchId, no: no(ctx, 'po', 'PO'), created_by: ctx.byName, created_at: C.now(), ...row }); }
    list.forEach(i => db.insert('po_items', { id: id('poi'), po_id: pid, product_id: i.p.id, qty: i.qty, cost_c: i.cost })); return pid; };
  route('post', '/purchase-orders', 'purchases', (ctx, req) => db.tx(() => { const pid = savePo(ctx, req.body), o = db.get('SELECT * FROM purchase_orders WHERE id=?', pid); X.audit(db, ctx, 'Purchase order created', `${o.no}: ${C.money(o.total_c)}`); return out(o); }));
  route('put', '/purchase-orders/:id', 'purchases', (ctx, req) => db.tx(() => { const o = X.ownHere(db, ctx, 'purchase_orders', req.params.id, 'Purchase order'); if (o.status !== 'Draft') throw conflict('Only drafts can be edited.'); savePo(ctx, req.body, o.id); X.audit(db, ctx, 'Purchase order changed', o.no); }));
  route('post', '/purchase-orders/:id/status', 'purchases', (ctx, req) => db.tx(() => { const o = X.ownHere(db, ctx, 'purchase_orders', req.params.id, 'Purchase order'), to = v.one(req.body.status, ['Ordered', 'Cancelled', 'Closed'], 'Status'); const ok = { Ordered: ['Draft'], Cancelled: ['Draft', 'Ordered'], Closed: ['Part received'] }[to]; if (!ok.includes(o.status)) throw conflict(`A purchase order that is ${o.status.toLowerCase()} can't be marked ${to.toLowerCase()}.`); db.run('UPDATE purchase_orders SET status=? WHERE id=?', to, o.id); X.audit(db, ctx, 'Purchase order ' + to.toLowerCase(), o.no); }));

  route('post', '/goods-receipts', 'purchases', (ctx, req) => db.tx(() => {
    const b = req.body, key = v.str(b.key, 'Request key', { max: 80 }), seen = db.get('SELECT * FROM goods_receipts WHERE business_id=? AND idempotency_key=?', ctx.bid, key); if (seen) return out(seen);
    const po = b.poId ? X.ownHere(db, ctx, 'purchase_orders', b.poId, 'Purchase order') : null; if (po && !['Ordered', 'Part received'].includes(po.status)) throw conflict(`This purchase order is ${po.status.toLowerCase()}.`);
    const s = X.own(db, ctx, 'suppliers', po ? po.supplier_id : b.supplierId, 'Supplier'), list = items(ctx, b.items), rid = id('grn'), num = no(ctx, 'grn', 'GRN'), saved = []; let goods = 0;
    for (const i of list) {
      if (po) { const pi = db.get('SELECT * FROM po_items WHERE id=? AND po_id=? AND product_id=?', String(i.src.poItemId || ''), po.id, i.p.id); if (!pi) throw bad(`${i.p.name} is not on this purchase order.`); if (C.q3(pi.received + i.qty) > pi.qty) throw conflict(`Only ${C.q3(pi.qty - pi.received)} of ${i.p.name} is still expected.`); db.run('UPDATE po_items SET received=ROUND(received+?,3) WHERE id=?', i.qty, pi.id); }
      const sell = i.src.sellPrice === undefined || i.src.sellPrice === '' ? i.p.sell_price_c : v.money(i.src.sellPrice, 'Selling price'); if (sell !== i.p.sell_price_c) action(ctx, 'editProducts');
      const r = Stock.receive(db, ctx, i.p, i.qty, { type: 'Purchase', cost: i.cost, sell, oldCost: i.p.purchase_price_c, oldSell: i.p.sell_price_c, batchNo: i.src.batchNo, expiry: i.src.expiry, serials: i.src.serials, supplierId: s.id, refType: 'grn', refId: rid, note: `${num} · ${s.name}` });
      db.run('UPDATE products SET purchase_price_c=?, sell_price_c=?, supplier_id=COALESCE(supplier_id,?) WHERE id=?', i.cost, sell, s.id, i.p.id); goods += Math.round(i.cost * i.qty); saved.push({ productId: i.p.id, name: i.p.name, qty: i.qty, cost: nu(i.cost), batchNo: i.src.batchNo || '', batchId: r.batchId });
    }
    const tax = v.money(b.tax, 'GST on the supplier invoice', { req: false }), total = goods + tax, paid = v.money(b.paid, 'Amount paid', { req: false }); if (paid > total) throw bad('The amount paid is more than the invoice.');
    db.insert('goods_receipts', { id: rid, business_id: ctx.bid, branch_id: ctx.branchId, no: num, po_id: po ? po.id : null, supplier_id: s.id, invoice_no: v.opt(b.invoiceNo, 'Supplier invoice number', 60), idempotency_key: key, total_c: total, tax_c: tax, paid_c: paid, items_json: JSON.stringify(saved), date: C.today(), created_at: C.now(), by_name: ctx.byName });
    db.run('UPDATE suppliers SET balance_c=balance_c+? WHERE id=?', total, s.id); if (paid) paySupplier(db, ctx, s.id, paid, { method: b.method, journalNo: b.journalNo, ref: num });
    if (po) { const left = db.get('SELECT COUNT(*) n FROM po_items WHERE po_id=? AND received<qty', po.id).n; db.run('UPDATE purchase_orders SET status=? WHERE id=?', left ? 'Part received' : 'Received', po.id); }
    X.audit(db, ctx, 'Goods received', `${num} from ${s.name}: ${C.money(total)}`); return out(db.get('SELECT * FROM goods_receipts WHERE id=?', rid));
  }));
  route('post', '/supplier-returns', 'purchases', (ctx, req) => db.tx(() => {
    action(ctx, 'adjustStock'); const b = req.body, s = X.own(db, ctx, 'suppliers', b.supplierId, 'Supplier'), list = items(ctx, b.items), rid = id('sr'), num = no(ctx, 'supplier_return', 'SR'), reason = v.str(b.reason, 'Reason', { max: 300 }); let total = 0;
    for (const i of list) { Stock.consume(db, ctx, i.p, i.qty, { type: 'Supplier return', noRecipe: true, allowExpired: true, batchId: i.src.batchId, serials: i.src.serials, serialStatus: 'Returned to supplier', refType: 'supplier_return', refId: rid, note: `${num} · ${s.name}` }); total += Math.round(i.cost * i.qty); }
    db.insert('supplier_returns', { id: rid, business_id: ctx.bid, branch_id: ctx.branchId, no: num, supplier_id: s.id, amount_c: total, reason, items_json: JSON.stringify(list.map(i => ({ productId: i.p.id, name: i.p.name, qty: i.qty, cost: nu(i.cost) }))), date: C.today(), created_at: C.now(), by_name: ctx.byName });
    db.run('UPDATE suppliers SET balance_c=balance_c-? WHERE id=?', total, s.id); X.audit(db, ctx, 'Returned to supplier', `${num} to ${s.name}: ${C.money(total)}`); return { no: num, amount: nu(total) };
  }));
};
