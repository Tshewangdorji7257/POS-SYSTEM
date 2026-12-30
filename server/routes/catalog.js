const Stock = require('../services/stock');
module.exports = ({ route, action, db, C, X }) => {
  const { v, bad, id, out } = C, UNITS = ['pc', 'kg', 'g', 'l', 'ml', 'plate', 'box', 'pack', 'dozen', 'm', 'pair', 'strip', 'bottle', 'hour', 'session'];
  function barcode(ctx) { let c; do { const n = '20' + String(db.next(ctx.bid, 'barcode')).padStart(10, '0'); const s = [...n].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0); c = n + ((10 - s % 10) % 10); } while (db.get('SELECT 1 FROM products WHERE business_id=? AND barcode=?', ctx.bid, c)); return c; }
  const sku = (ctx, name, tail = '') => { const base = name.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 4) || 'ITEM'; return `${base}-${String(db.next(ctx.bid, 'sku')).padStart(4, '0')}${tail}`; };
  const code = (x, label) => { const s = v.opt(x, label, 60); if (s && !/^[\x21-\x7E][\x20-\x7E]*$/.test(s)) throw bad(`${label} can only use plain letters, numbers and symbols.`); return s; };
  function fields(ctx, b, old) {
    const kind = v.one(b.kind || (old && old.kind) || 'product', ['product', 'service'], 'Kind'), tracking = kind === 'service' ? 'none' : v.one(b.tracking || (old && old.tracking) || 'qty', ['none', 'qty', 'batch', 'serial'], 'Stock tracking');
    if (b.taxId) X.own(db, ctx, 'tax_rates', b.taxId, 'Tax rate'); if (b.supplierId) X.own(db, ctx, 'suppliers', b.supplierId, 'Supplier');
    let pack = null; if (b.packProductId) { pack = X.own(db, ctx, 'products', b.packProductId, 'Single item'); if (pack.pack_product_id || pack.has_variants || (old && pack.id === old.id)) throw bad('Choose a single item that is not itself a pack.'); if (pack.tracking === 'serial') throw bad("Items with serial numbers can't be sold as packs."); }
    return { kind, tracking: pack ? 'qty' : tracking, name: v.str(b.name, 'Name', { max: 160 }), category: v.opt(b.category, 'Category', 80), brand: v.opt(b.brand, 'Brand', 80), generic_name: v.opt(b.genericName, 'Generic name', 160), unit: v.one(b.unit || 'pc', UNITS, 'Unit'),
      purchase_price_c: b.purchasePrice === undefined && old ? old.purchase_price_c : v.money(b.purchasePrice, 'Purchase price', { req: false }), sell_price_c: v.money(b.sellPrice, 'Selling price'), tax_id: b.taxId || null, min_stock: v.num(b.minStock, 'Minimum stock', { req: false }), supplier_id: b.supplierId || null, image: b.image === undefined && old ? old.image : v.image(b.image, 'Photo'),
      warranty_months: v.int(b.warrantyMonths || 0, 'Warranty', { max: 240 }), restricted: b.restricted ? 1 : 0, duration_min: v.int(b.durationMin || 0, 'Duration', { max: 1440 }), commission_pct: v.num(b.commissionPct, 'Commission', { req: false, max: 100 }), pack_product_id: pack ? pack.id : null, pack_qty: pack ? v.qty(b.packQty, 'Pack size') : null, sellable: b.sellable === false ? 0 : 1 };
  }
  function opening(ctx, p, b) { const q = v.num(b.stock, 'Opening stock', { req: false }); if (q > 0 && p.kind !== 'service' && p.tracking !== 'none' && !p.pack_product_id) { action(ctx, 'adjustStock'); Stock.receive(db, ctx, p, C.q3(q), { type: 'Opening Stock', cost: p.purchase_price_c, batchNo: b.batchNo, expiry: b.expiryDate, serials: b.serials, note: 'Opening stock' }); } }
  function create(ctx, b, more = {}) {
    const f = fields(ctx, b), pid = id('prod'), row = { id: pid, business_id: ctx.bid, ...f, barcode: code(b.barcode, 'Barcode') || barcode(ctx), sku: code(b.sku, 'SKU') || sku(ctx, f.name), created_at: C.now(), ...more };
    db.insert('products', row); if (!row.has_variants) opening(ctx, Stock.product(db, ctx, pid), b); return pid;
  }
  const variantName = (parent, attrs) => `${parent} (${Object.values(attrs).join(', ')})`;
  function variantSku(ctx, parent, attrs) { const base = [parent.sku, ...Object.values(attrs).map(a => a.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4))].filter(Boolean).join('-'); let s = base, n = 2; while (db.get('SELECT 1 FROM products WHERE business_id=? AND sku=?', ctx.bid, s)) s = `${base}-${n++}`; return s; }
  function addVariant(ctx, parent, x) {
    const attrs = {}; for (const [k, val] of Object.entries(x.attrs || {}).slice(0, 4)) attrs[v.str(k, 'Option name', { max: 30 })] = v.str(val, 'Option', { max: 40 }); if (!Object.keys(attrs).length) throw bad('Give each variant a size or colour.');
    const same = JSON.stringify(attrs); if (db.all('SELECT attrs_json FROM products WHERE parent_id=? AND active=1', parent.id).some(r => r.attrs_json === same)) throw C.conflict(`${Object.values(attrs).join(', ')} already exists.`);
    const p = out(parent);
    return create(ctx, { ...p, taxId: p.taxId, name: variantName(parent.name, attrs), sellPrice: x.sellPrice === undefined || x.sellPrice === '' ? p.sellPrice : x.sellPrice, purchasePrice: x.purchasePrice === undefined || x.purchasePrice === '' ? p.purchasePrice : x.purchasePrice, barcode: x.barcode, sku: x.sku || variantSku(ctx, parent, attrs), stock: x.stock, image: '', packProductId: null }, { parent_id: parent.id, attrs_json: same });
  }
  route('post', '/products', 'products', (ctx, req) => { action(ctx, 'editProducts'); return db.tx(() => {
    const vs = Array.isArray(req.body.variants) ? req.body.variants : []; if (vs.length > 200) throw bad('At most 200 variants at once.');
    const pid = create(ctx, req.body, vs.length ? { has_variants: 1 } : {}); vs.forEach(x => addVariant(ctx, Stock.product(db, ctx, pid), x)); X.audit(db, ctx, 'Product created', `${req.body.name}${vs.length ? ` with ${vs.length} variants` : ''}`); return { id: pid };
  }); });
  route('post', '/products/:id/variants', 'products', (ctx, req) => { action(ctx, 'editProducts'); return db.tx(() => { const p = X.own(db, ctx, 'products', req.params.id, 'Product'); if (!p.has_variants) throw bad('This product has no variants.'); const ids = v.list(req.body.variants, 'variant', 200).map(x => addVariant(ctx, p, x)); X.audit(db, ctx, 'Variants added', `${p.name}: ${ids.length}`); return { ids }; }); });
  route('put', '/products/:id', 'products', (ctx, req) => { action(ctx, 'editProducts'); return db.tx(() => {
    const p = X.own(db, ctx, 'products', req.params.id, 'Product'), f = fields(ctx, req.body, p), has = db.get('SELECT 1 FROM stock WHERE product_id=? AND qty>0', p.id);
    if (has && (f.tracking !== p.tracking || f.kind !== p.kind || f.pack_product_id !== p.pack_product_id)) throw bad('Stock tracking can only be changed when there is no stock left.');
    const bc = code(req.body.barcode, 'Barcode'), sk = code(req.body.sku, 'SKU'); db.update('products', p.id, { ...f, ...(bc ? { barcode: bc } : {}), ...(sk ? { sku: sk } : {}) });
    if (p.has_variants) for (const c of db.all('SELECT * FROM products WHERE parent_id=?', p.id)) db.update('products', c.id, { name: variantName(f.name, JSON.parse(c.attrs_json)), category: f.category, brand: f.brand, tax_id: f.tax_id, supplier_id: f.supplier_id, warranty_months: f.warranty_months, ...(c.sell_price_c === p.sell_price_c ? { sell_price_c: f.sell_price_c } : {}) });
    X.audit(db, ctx, p.sell_price_c !== f.sell_price_c ? 'Price changed' : 'Product changed', p.sell_price_c !== f.sell_price_c ? `${f.name}: ${C.money(p.sell_price_c)} → ${C.money(f.sell_price_c)}` : f.name);
  }); });
  // Products with any history are archived, so old invoices and reports stay complete.
  route('delete', '/products/:id', 'products', (ctx, req) => { action(ctx, 'editProducts'); return db.tx(() => {
    const p = X.own(db, ctx, 'products', req.params.id, 'Product'), ids = [p.id, ...db.all('SELECT id FROM products WHERE parent_id=?', p.id).map(r => r.id)];
    if (db.get('SELECT 1 FROM products WHERE pack_product_id=? AND active=1', p.id)) throw bad('A pack uses this item. Archive the pack first.'); if (db.get('SELECT 1 FROM recipes r JOIN products q ON q.id=r.product_id WHERE r.ingredient_id=? AND q.active=1', p.id)) throw bad('A recipe uses this item. Remove it from the recipe first.');
    const used = ids.some(x => ['sale_items', 'stock_moves', 'po_items', 'order_items', 'job_parts', 'folio_charges', 'transfers'].some(t => db.get(`SELECT 1 FROM ${t} WHERE product_id=? LIMIT 1`, x)) || db.get('SELECT 1 FROM appointments WHERE service_id=?', x));
    if (used) ids.forEach(x => db.run('UPDATE products SET active=0 WHERE id=?', x));
    else ids.reverse().forEach(x => { for (const t of ['stock', 'stock_batches', 'serials', 'product_modifiers', 'recipes']) db.run(`DELETE FROM ${t} WHERE product_id=?`, x); db.run('DELETE FROM products WHERE id=?', x); });
    X.audit(db, ctx, used ? 'Product archived' : 'Product deleted', p.name); return { archived: used };
  }); });
  route('post', '/products/:id/restore', 'products', (ctx, req) => { action(ctx, 'editProducts'); const p = X.own(db, ctx, 'products', req.params.id, 'Product'); db.tx(() => { db.run('UPDATE products SET active=1 WHERE id=? OR parent_id=?', p.id, p.id); if (p.parent_id) db.run('UPDATE products SET active=1 WHERE id=?', p.parent_id); X.audit(db, ctx, 'Product restored', p.name); }); });
  route('post', '/products/import', 'products', (ctx, req) => { action(ctx, 'editProducts'); action(ctx, 'export');
    const res = { created: 0, updated: 0, errors: [] }; v.list(req.body.rows, 'row', 5000).forEach((r, i) => { try { db.tx(() => {
      const rate = r.gstRate === '' || r.gstRate === undefined ? null : v.num(r.gstRate, 'GST rate', { max: 100 }), tax = rate === null ? db.get('SELECT id FROM tax_rates WHERE business_id=? AND is_default=1', ctx.bid) : db.get('SELECT id FROM tax_rates WHERE business_id=? AND rate=? AND active=1', ctx.bid, rate); if (rate !== null && !tax) throw bad(`Add a ${rate}% tax rate in Settings first`);
      const sup = r.supplier ? db.get('SELECT id FROM suppliers WHERE business_id=? AND name=? COLLATE NOCASE', ctx.bid, String(r.supplier).trim()) : null, old = r.barcode && db.get('SELECT * FROM products WHERE business_id=? AND barcode=?', ctx.bid, String(r.barcode).trim());
      if (old) { const o = out(old); db.update('products', old.id, fields(ctx, { ...o, ...r, taxId: tax && tax.id, supplierId: sup ? sup.id : o.supplierId, image: undefined }, old)); res.updated++; } else { create(ctx, { ...r, taxId: tax && tax.id, supplierId: sup && sup.id }); res.created++; }
    }); } catch (e) { if (!e.status && !String(e.code).startsWith('SQLITE_CONSTRAINT')) throw e; res.errors.push(`Row ${i + 2}: ${e.status ? e.message : 'could not be saved'}`); } });
    X.audit(db, ctx, 'Products imported', `${res.created} created, ${res.updated} updated, ${res.errors.length} skipped`); return res; });

  route('post', '/promotions', 'promotions', (ctx, req) => { action(ctx, 'editProducts'); const b = req.body, scope = v.one(b.scope, ['all', 'category', 'product'], 'Applies to'), target = scope === 'all' ? '' : v.str(b.target, 'What it applies to'); if (scope === 'product') X.own(db, ctx, 'products', target, 'Product');
    const s = v.date(b.starts, 'Start date'), e = v.date(b.ends, 'End date'); if (e < s) throw bad('The end date is before the start date.'); db.insert('promotions', { id: id('pro'), business_id: ctx.bid, name: v.str(b.name, 'Name', { max: 80 }), scope, target, percent: v.num(b.percent, 'Discount', { min: 0.01, max: 100 }), starts: s, ends: e }); X.audit(db, ctx, 'Promotion added', b.name); });
  route('post', '/promotions/:id/toggle', 'promotions', (ctx, req) => { action(ctx, 'editProducts'); const p = X.own(db, ctx, 'promotions', req.params.id, 'Promotion'); db.run('UPDATE promotions SET active=1-active WHERE id=?', p.id); X.audit(db, ctx, 'Promotion changed', `${p.name} ${p.active ? 'stopped' : 'started'}`); });
};
