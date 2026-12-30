// Every change to stock goes through this file, inside the caller's transaction.
const C = require('../lib/core');
const { bad, conflict } = C;

function move(db, ctx, p, qty, balance, o) {
  db.insert('stock_moves', { id: C.id('mv'), business_id: ctx.bid, branch_id: o.branchId || ctx.branchId, product_id: p.id, batch_id: o.batchId || null, type: o.type, qty, balance, cost_c: o.cost ?? null, sell_c: o.sell ?? null, old_cost_c: o.oldCost ?? null, old_sell_c: o.oldSell ?? null,
    ref_type: o.refType || null, ref_id: o.refId || null, note: o.note || '', user_id: ctx.user.id, at: C.now() });
}
const level = (db, branchId, pid) => db.get('SELECT qty,avg_cost_c FROM stock WHERE branch_id=? AND product_id=?', branchId, pid) || { qty: 0, avg_cost_c: 0 };
const product = (db, ctx, pid) => { const p = db.get('SELECT * FROM products WHERE id=? AND business_id=?', typeof pid === 'string' ? pid : '', ctx.bid); if (!p) throw C.notFound('Product not found.'); return p; };

function setLevel(db, branchId, pid, qty, avg) {
  db.run('INSERT INTO stock(branch_id,product_id,qty,avg_cost_c) VALUES(?,?,?,?) ON CONFLICT(branch_id,product_id) DO UPDATE SET qty=excluded.qty, avg_cost_c=excluded.avg_cost_c', branchId, pid, C.q3(qty), avg);
}
// Takes stock out. Returns { cost, parts }; parts say exactly what left (which batch, which serial) so it can be put back.
function consume(db, ctx, p, qty, o, depth = 0) {
  if (depth > 5) throw bad(`The recipe for ${p.name} refers to itself.`);
  if (p.has_variants) throw bad(`Choose a size or colour for ${p.name}.`);
  const recipe = o.noRecipe ? [] : db.all('SELECT * FROM recipes WHERE product_id=?', p.id);
  if (recipe.length) {
    let cost = 0; const parts = [];
    for (const r of recipe) { const x = consume(db, ctx, product(db, ctx, r.ingredient_id), C.q3(r.qty * qty), { ...o, note: `${o.note || ''} (${p.name})`.trim() }, depth + 1); cost += x.cost; parts.push(...x.parts.map(q => ({ ...q, recipe: 1 }))); }
    return { cost, parts };
  }
  if (p.pack_product_id) return consume(db, ctx, product(db, ctx, p.pack_product_id), C.q3(p.pack_qty * qty), o, depth + 1);
  if (p.kind === 'service' || p.tracking === 'none') return { cost: Math.round(p.purchase_price_c * qty), parts: [] };
  const branchId = o.branchId || ctx.branchId, s = level(db, branchId, p.id);
  if (s.qty < qty - 1e-9) throw conflict(`Not enough stock of ${p.name}: ${s.qty} ${p.unit} left.`, { code: 'STOCK', productId: p.id, left: s.qty });
  const cost = Math.round(s.avg_cost_c * qty), left = C.q3(s.qty - qty), parts = [];
  if (p.tracking === 'serial') {
    const list = [...new Set((o.serials || []).map(x => String(x).trim().toLowerCase()).filter(Boolean))];
    if (!Number.isInteger(qty) || list.length !== qty) throw bad(`Choose ${qty} serial / IMEI number${qty === 1 ? '' : 's'} for ${p.name}.`);
    for (const sn of list) {
      const r = db.get("SELECT * FROM serials WHERE business_id=? AND product_id=? AND branch_id=? AND serial=? AND status='In stock'", ctx.bid, p.id, branchId, sn);
      if (!r) throw conflict(`Serial ${sn} of ${p.name} is not in stock here.`);
      db.run('UPDATE serials SET status=? WHERE id=?', o.serialStatus || 'Sold', r.id); parts.push({ productId: p.id, qty: 1, serialId: r.id, serial: r.serial });
    }
    move(db, ctx, p, -qty, left, { ...o, branchId, cost: Math.round(s.avg_cost_c) });
  } else if (p.tracking === 'batch') {
    let need = qty, bal = s.qty; const day = C.today();
    const rows = o.batchId ? db.all('SELECT * FROM stock_batches WHERE id=? AND branch_id=? AND product_id=? AND qty>0', o.batchId, branchId, p.id)
      : db.all("SELECT * FROM stock_batches WHERE branch_id=? AND product_id=? AND qty>0 ORDER BY COALESCE(expiry,'9999'), rowid", branchId, p.id);
    for (const b of rows) {
      if (need <= 1e-9) break;
      if (!o.allowExpired && b.expiry && b.expiry < day) { if (o.batchId) throw conflict(`Batch ${b.batch_no} of ${p.name} expired on ${b.expiry}.`); continue; }
      const t = C.q3(Math.min(need, b.qty)); db.run('UPDATE stock_batches SET qty=? WHERE id=?', C.q3(b.qty - t), b.id); need = C.q3(need - t); bal = C.q3(bal - t);
      parts.push({ productId: p.id, qty: t, batchId: b.id, batchNo: b.batch_no, expiry: b.expiry }); move(db, ctx, p, -t, bal, { ...o, branchId, batchId: b.id, cost: Math.round(s.avg_cost_c) });
    }
    if (need > 1e-9) throw conflict(o.batchId ? `That batch of ${p.name} doesn't have enough left.` : `Not enough unexpired stock of ${p.name}: short by ${need} ${p.unit}.`, { code: 'STOCK' });
  } else { parts.push({ productId: p.id, qty }); move(db, ctx, p, -qty, left, { ...o, branchId, cost: Math.round(s.avg_cost_c) }); }
  setLevel(db, branchId, p.id, left, s.avg_cost_c);
  return { cost, parts };
}
// Brings stock in and keeps the moving-average cost up to date. cost is in chhertum for one unit.
function receive(db, ctx, p, qty, o) {
  if (p.has_variants) throw bad(`Choose a size or colour for ${p.name}.`);
  if (p.pack_product_id) return receive(db, ctx, product(db, ctx, p.pack_product_id), C.q3(p.pack_qty * qty), { ...o, cost: o.cost === undefined ? undefined : Math.round(o.cost / p.pack_qty), oldSell: undefined, sell: undefined });
  if (p.kind === 'service' || p.tracking === 'none') throw bad(`${p.name} doesn't keep stock.`);
  const branchId = o.branchId || ctx.branchId, s = level(db, branchId, p.id), cost = o.cost ?? Math.round(s.avg_cost_c || p.purchase_price_c), total = C.q3(s.qty + qty); let batchId = null;
  if (p.tracking === 'batch') {
    const no = C.v.str(o.batchNo, `Batch number for ${p.name}`, { max: 60 }), expiry = C.v.date(o.expiry, `Expiry date for ${p.name}`, { req: false });
    const b = db.get('SELECT * FROM stock_batches WHERE branch_id=? AND product_id=? AND batch_no=?', branchId, p.id, no);
    if (b && expiry && b.expiry && b.expiry !== expiry) throw conflict(`Batch ${no} of ${p.name} is already recorded with expiry ${b.expiry}.`);
    if (b) { batchId = b.id; db.run('UPDATE stock_batches SET qty=?, expiry=COALESCE(expiry,?) WHERE id=?', C.q3(b.qty + qty), expiry, b.id); }
    else { batchId = C.id('bat'); db.insert('stock_batches', { id: batchId, branch_id: branchId, product_id: p.id, batch_no: no, expiry, qty, cost_c: cost }); }
  }
  if (p.tracking === 'serial' && !o.existingSerials) {
    const list = (o.serials || []).map(x => String(x).trim()).filter(Boolean);
    if (!Number.isInteger(qty) || list.length !== qty || new Set(list.map(x => x.toLowerCase())).size !== qty) throw bad(`Enter ${qty} different serial / IMEI number${qty === 1 ? '' : 's'} for ${p.name}.`);
    for (const sn of list) {
      if (sn.length > 60) throw bad('A serial number is too long.');
      const old = db.get('SELECT * FROM serials WHERE business_id=? AND serial=?', ctx.bid, sn);
      if (old) throw conflict(`Serial ${sn} is already recorded (${old.status}).`);
      db.insert('serials', { id: C.id('ser'), business_id: ctx.bid, branch_id: branchId, product_id: p.id, serial: sn, status: 'In stock', cost_c: cost, supplier_id: o.supplierId || null, received_at: C.now() });
    }
  }
  setLevel(db, branchId, p.id, total, total > 0 ? (s.qty * s.avg_cost_c + qty * cost) / total : cost);
  move(db, ctx, p, qty, total, { ...o, branchId, batchId, cost });
  return { batchId };
}
// Puts back what a sale took. fraction() decides how much of each product's parts comes back.
function restore(db, ctx, parts, o) {
  for (const part of parts) {
    if (!(part.qty > 0)) continue;
    const p = product(db, ctx, part.productId), branchId = o.branchId || ctx.branchId, s = level(db, branchId, p.id), total = C.q3(s.qty + part.qty);
    if (part.batchId) db.run('UPDATE stock_batches SET qty=ROUND(qty+?,3) WHERE id=?', part.qty, part.batchId);
    if (part.serialId) db.run("UPDATE serials SET status=?, branch_id=?, sale_id=NULL, customer_id=NULL, sold_at=NULL, warranty_until=NULL WHERE id=?", o.serialStatus || 'In stock', branchId, part.serialId);
    setLevel(db, branchId, p.id, total, s.avg_cost_c || p.purchase_price_c); move(db, ctx, p, part.qty, total, { ...o, branchId, batchId: part.batchId });
  }
}
// Splits off the parts that belong to `qty` of the `sold` units, and marks them as returned.
function takeBack(parts, sold, qty, serials) {
  const back = [], by = {};
  if (parts.some(p => p.serialId)) {
    const want = (serials || []).map(x => String(x).toLowerCase());
    for (const p of parts) if (!p.ret && want.includes(p.serial.toLowerCase())) { p.ret = 1; back.push({ ...p, qty: 1 }); }
    if (back.length !== qty) throw bad('Choose which serial numbers are coming back.'); return back;
  }
  parts.forEach(p => { by[p.productId] = (by[p.productId] || 0) + p.qty; });
  for (const pid in by) {
    let need = C.q3(by[pid] / sold * qty);
    for (const p of parts.filter(p => p.productId === pid).reverse()) { const t = C.q3(Math.min(need, p.qty - (p.ret || 0))); if (t > 0) { p.ret = C.q3((p.ret || 0) + t); need = C.q3(need - t); back.push({ ...p, qty: t }); } }
  }
  return back;
}
module.exports = { consume, receive, restore, takeBack, level, product, move };
