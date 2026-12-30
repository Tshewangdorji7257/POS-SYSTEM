const S = require('../services/sales');
module.exports = ({ route, action, db, C, X }) => {
  const { v, id, outAll } = C;
  route('post', '/sales', 'pos', (ctx, req) => S.checkout(db, ctx, req.body));
  route('get', '/sales/:id', ['invoices', 'pos'], (ctx, req) => { const s = X.own(db, ctx, 'sales', req.params.id, 'Sale'); if (ctx.user.branchId && s.branch_id !== ctx.user.branchId) throw C.notFound('Sale not found.'); const r = S.saleOut(db, s.id); if (!ctx.sees('finance')) { delete r.cost; } r.items.forEach(i => { delete i.stock; if (!ctx.sees('finance')) delete i.cost; }); return r; });
  route('get', '/sales', 'invoices', (ctx, req) => { const q = String(req.query.q || '').trim(), like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%'; return outAll(db.all("SELECT s.*, c.name customer FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE s.branch_id=? AND (?='' OR s.invoice_no LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\') AND (? IS NULL OR s.date>=?) AND (? IS NULL OR s.date<=?) ORDER BY s.created_at DESC LIMIT 500", ctx.branchId, q, like, like, req.query.from || null, req.query.from || null, req.query.to || null, req.query.to || null)); });
  route('post', '/sales/:id/void', 'invoices', (ctx, req) => S.voidSale(db, ctx, req.params.id, req.body.reason));
  route('post', '/sales/:id/refund', 'invoices', (ctx, req) => S.refund(db, ctx, req.params.id, req.body));
  route('get', '/credit-notes/:code', 'pos', (ctx, req) => { const n = db.get('SELECT * FROM credit_notes WHERE business_id=? AND code=? COLLATE NOCASE', ctx.bid, req.params.code); if (!n) throw C.notFound('No credit note has that number.'); return C.out(n); });
  route('post', '/held', 'pos', (ctx, req) => { const data = JSON.stringify(req.body.data || {}); if (data.length > 200000) throw C.bad('This sale is too large to hold.'); const hid = id('held'); db.insert('held_carts', { id: hid, business_id: ctx.bid, branch_id: ctx.branchId, label: v.str(req.body.label, 'Label', { max: 80 }), data_json: data, created_at: C.now() }); X.audit(db, ctx, 'Sale held', req.body.label); return { id: hid }; });
  route('delete', '/held/:id', 'pos', (ctx, req) => db.tx(() => { const h = X.ownHere(db, ctx, 'held_carts', req.params.id, 'Held sale'); db.run('DELETE FROM held_carts WHERE id=?', h.id); return C.out(h); }));
};
