const C = require('../lib/core'), P = require('../../shared/pricing'), Catalog = require('../../shared/catalog'), Stock = require('./stock'), Units = require('./units');
const { own, ownHere, audit, openShift } = require('../lib/context');
const { v, bad, conflict, denied, cents, out, outAll } = C;
const nu = (c) => c / 100;
const CHECKED = new Set(['Card', 'Bank', ...Catalog.PAYMENTS.wallets]);

const registered = (ctx) => ctx.biz.settings.gstRegistered !== false;
const taxRates = (db, ctx) => outAll(db.all('SELECT * FROM tax_rates WHERE business_id=?', ctx.bid));
const keyOf = (body) => v.str(body.key, 'Request key', { max: 80 });
const saleOut = (db, id) => {
  const s = out(db.get('SELECT * FROM sales WHERE id=?', id));
  s.items = outAll(db.all('SELECT * FROM sale_items WHERE sale_id=? ORDER BY rowid', id)); s.payments = outAll(db.all("SELECT * FROM payments WHERE sale_id=? AND direction='in' ORDER BY rowid", id));
  s.returns = outAll(db.all('SELECT * FROM returns WHERE sale_id=? ORDER BY rowid', id)); return s;
};

function modifiersFor(db, ctx, p, picked) {
  const groups = outAll(db.all('SELECT g.* FROM modifier_groups g JOIN product_modifiers m ON m.group_id=g.id WHERE m.product_id=? AND g.active=1', p.id)), list = [];
  const chosen = Array.isArray(picked) ? picked : [];
  for (const g of groups) {
    const names = [...new Set(chosen.filter(x => x && x.groupId === g.id).map(x => String(x.option)))];
    if (names.length < g.minPick) throw bad(`Choose ${g.name} for ${p.name}.`); if (names.length > g.maxPick) throw bad(`Choose at most ${g.maxPick} for ${g.name}.`);
    for (const n of names) { const o = g.options.find(o => o.name === n); if (!o) throw bad(`${n} is not an option of ${g.name}.`); list.push({ groupId: g.id, group: g.name, option: o.name, price: o.price }); }
  }
  return list;
}
// Reads prices, GST and promotions from the database. The browser only says what was picked.
// Wholesale prices are for wholesale customers; giving them to anyone else is a discount.
function priceLevel(ctx, b, cust) {
  const level = v.one(b.priceLevel || 'retail', ['retail', 'wholesale'], 'Price level');
  if (level === 'wholesale' && !(cust && cust.type === 'Wholesale Customer') && !ctx.can('discount')) throw denied("You don't have permission to give wholesale prices to this customer."); return level;
}
// Wholesale prices already are the customer's discount, so the customer-type discount isn't taken off again.
function billFor(ctx, cust, b, lines, src = {}) {
  const bd = b.billDiscount && Number(b.billDiscount.value) > 0 ? { type: v.one(b.billDiscount.type, ['percent', 'value'], 'Discount type'), value: v.num(b.billDiscount.value, 'Discount') } : null;
  if (bd && !ctx.can('discount')) throw denied("You don't have permission to give discounts.");
  return { bd, bill: P.computeBill(lines, { tierPct: cust && !src.noTier && src.level !== 'wholesale' ? Number(ctx.biz.pricing[cust.type]) || 0 : 0, billDiscount: bd, charges: v.num(b.charges, 'Extra charges', { req: false }) }) };
}
function priceLines(db, ctx, items, level = 'retail') {
  const rates = taxRates(db, ctx), promos = outAll(db.all('SELECT * FROM promotions WHERE business_id=? AND active=1', ctx.bid)), day = C.today();
  return items.map(i => {
    const p = Stock.product(db, ctx, i.productId); if (!p.active || !p.sellable) throw bad(`${p.name} is not for sale any more.`); if (p.has_variants) throw bad(`Choose a size or colour for ${p.name}.`);
    const qty = v.qty(i.qty), unit = Units.pick(db, p, i.orderItemId ? null : i.unitId); if (unit.id && p.tracking === 'serial') throw bad(`${p.name} is sold one by one.`); Units.whole(ctx, p, unit.unit, qty);
    const mods = modifiersFor(db, ctx, p, i.modifiers), price = P.round2(P.unitPrice(out(p), unit.id ? out(unit) : null, level) + mods.reduce((s, m) => s + m.price, 0));
    const manual = v.num(i.discount, 'Discount', { req: false }); if (manual > 0 && !ctx.can('discount')) throw denied("You don't have permission to give discounts.");
    if (manual > price * qty) throw bad(`The discount on ${p.name} is more than its price.`);
    const promo = P.promotionFor(promos, { id: p.id, parentId: p.parent_id, category: p.category }, day), tax = P.taxFor(p.tax_id, rates, day, registered(ctx));
    let staff = null; if (i.staffId) staff = own(db, ctx, 'users', i.staffId, 'Staff member');
    return { p, productId: p.id, name: p.name, unitId: unit.id, unit: unit.unit, factor: unit.factor, price, qty, discount: P.lineDiscount(price, qty, manual, promo), taxRate: tax.rate, inclusive: tax.inclusive, modifiers: mods.length || promo ? { options: mods, promo: promo ? `${promo.name} −${promo.percent}%` : undefined } : null,
      serials: i.serials, batchId: i.batchId, staff, commissionPct: staff ? (p.commission_pct || staff.commission_pct) : 0, orderItemId: i.orderItemId };
  });
}
// Records one sale: invoice, lines, stock, payments, customer balance and loyalty. All of it happens, or none of it.
function postSale(db, ctx, b, lines, src = {}) {
  const day = C.local(), at = C.now(), shift = openShift(db, ctx), set = ctx.biz.settings;
  if (set.requireShift && !shift) throw bad('Open your till in Cash Closing before selling.', { code: 'SHIFT' });
  const cust = b.customerId ? own(db, ctx, 'customers', b.customerId, 'Customer') : null;
  const { bill } = billFor(ctx, cust, b, lines, src), total = cents(bill.total);
  if (b.expectedTotal !== undefined && cents(b.expectedTotal) !== total) throw conflict(`Prices have changed. The new total is ${C.money(total)}.`, { code: 'PRICE', total: nu(total) });

  const pays = (Array.isArray(b.payments) ? b.payments : []).map(p => ({ method: v.one(p && p.method, Catalog.PAYMENTS.methods, 'Payment method'), amount: v.money(p.amount, 'Payment amount'), fee: v.money(p.chargesFee, 'Handling fee', { req: false }), cash: p.cashReceived ? v.money(p.cashReceived, 'Cash received') : 0,
    bank: v.opt(p.bankName, 'Bank name'), journal: v.opt(p.journalNo, 'Reference', 80), remarks: v.opt(p.remarks, 'Remarks', 500) })).filter(p => p.amount > 0);
  const sum = (f) => pays.filter(f).reduce((s, p) => s + p.amount, 0), credit = sum(p => p.method === 'Credit');
  if (sum(() => true) !== total) throw bad(`The payments add up to ${C.money(sum(() => true))}, but the bill is ${C.money(total)}.`);
  if (credit && !cust) throw bad('Choose a customer for a credit sale.');
  const due = credit ? v.date(b.dueDate, 'Due date', { req: false }) : null; if (due && due < day.date) throw bad('The due date is in the past.');
  const warnings = [];
  if (credit && cust.credit_limit_c && cust.balance_c + credit > cust.credit_limit_c) { const m = `${cust.name} would owe ${C.money(cust.balance_c + credit)}, over the limit of ${C.money(cust.credit_limit_c)}.`; if (set.blockOverLimit) throw conflict(m); warnings.push(m); }
  for (const p of pays) {
    if (p.method === 'Cash' && p.cash && p.cash < p.amount) throw bad('Cash received is less than the amount owed.');
    if (CHECKED.has(p.method)) {
      if (set.requireReference && p.method !== 'Card' && !p.journal) throw bad(`Enter the ${p.method} transaction reference.`);
      if (p.journal && db.get("SELECT 1 FROM payments WHERE business_id=? AND method=? AND journal_no=? COLLATE NOCASE AND direction='in' AND status='Completed'", ctx.bid, p.method, p.journal)) throw conflict(`${p.method} reference ${p.journal} has already been used for another payment.`);
    }
  }
  // Prescription-only medicines
  let rx = null; if (b.prescriptionId) rx = own(db, ctx, 'prescriptions', b.prescriptionId, 'Prescription');
  const limited = lines.filter(l => l.p && l.p.restricted);
  if (limited.length) { if (!rx) throw bad(`${limited[0].name} needs a prescription. Choose or record one first.`, { code: 'PRESCRIPTION' }); if (!ctx.sees('prescriptions')) throw denied('Only staff with access to prescriptions can sell this medicine.'); }

  const saleId = C.id('sal'), invoice = `INV-${day.date.slice(0, 4)}-${String(db.next(ctx.bid, 'invoice')).padStart(5, '0')}`;
  const pointCfg = set.loyalty && set.loyalty.on ? set.loyalty : null, pointPay = sum(p => p.method === 'Points');
  let used = 0; if (pointPay) { if (!pointCfg) throw bad('Loyalty points are switched off.'); if (!cust) throw bad('Choose the customer whose points are used.'); used = Math.ceil(nu(pointPay) / pointCfg.value - 1e-9); if (used > cust.points) throw conflict(`${cust.name} has only ${cust.points} points.`); }
  const earned = pointCfg && cust ? Math.floor(nu(total - pointPay) / pointCfg.spend) : 0;
  db.insert('sales', { id: saleId, business_id: ctx.bid, branch_id: ctx.branchId, invoice_no: invoice, idempotency_key: b.key, date: day.date, time: day.time, created_at: at, user_id: ctx.user.id, cashier: ctx.byName, customer_id: cust ? cust.id : null, order_type: v.opt(b.orderType, 'Order type', 40), table_no: src.tableNo || v.opt(b.tableNo, 'Table', 40),
    subtotal_c: cents(bill.subtotal), discount_c: cents(bill.discount), taxable_c: cents(bill.taxable), tax_c: cents(bill.tax), charges_c: cents(bill.charges), total_c: total, paid_c: total - credit, credit_c: credit, status: 'Completed', bill_adjust_json: JSON.stringify({ ...bill.adjust, custType: cust ? cust.type : '' }),
    source_type: src.type || null, source_id: src.id || null, prescription_id: rx ? rx.id : null, shift_id: shift ? shift.id : null, points_earned: earned, points_used: used, due_date: due, price_level: src.level || 'retail' });
  let cost = 0;
  bill.lines.forEach(l => {
    let took = { cost: l.cost || 0, parts: l.parts || [] };
    if (!l.skipStock) took = Stock.consume(db, ctx, l.p, Units.toBase(l.p, l.qty, l.factor || 1), { type: 'Sale', refType: 'sale', refId: saleId, note: l.unitId ? `${invoice} · ${l.qty} ${Catalog.unitName(l.unit)}` : invoice, serials: l.serials, batchId: l.batchId });
    cost += took.cost;
    took.parts.filter(x => x.serialId && !l.skipStock).forEach(x => db.run('UPDATE serials SET sale_id=?, customer_id=?, sold_at=?, warranty_until=? WHERE id=?', saleId, cust ? cust.id : null, at, l.p.warranty_months ? C.addMonths(day.date, l.p.warranty_months) : null, x.serialId));
    db.insert('sale_items', { id: C.id('sit'), sale_id: saleId, product_id: l.productId || null, name: l.name, unit: l.unit || '', unit_factor: l.factor || 1, price_c: cents(l.price), qty: l.qty, discount_c: cents(l.discount), tax_rate: l.taxRate, inclusive: l.inclusive ? 1 : 0, taxable_c: cents(l.taxable), tax_c: cents(l.tax), total_c: cents(l.total), cost_c: took.cost,
      modifiers_json: l.modifiers ? JSON.stringify(l.modifiers) : null, serials_json: took.parts.some(x => x.serial) ? JSON.stringify(took.parts.filter(x => x.serial).map(x => x.serial)) : null, stock_json: JSON.stringify(took.parts), staff_id: l.staff ? l.staff.id : null, order_item_id: l.orderItemId || null, commission_c: Math.round(cents(l.taxable) * (l.commissionPct || 0) / 100) });
  });
  db.run('UPDATE sales SET cost_c=? WHERE id=?', cost, saleId);
  for (const p of pays) {
    if (p.method === 'Credit note') {
      const n = db.get('SELECT * FROM credit_notes WHERE business_id=? AND code=? COLLATE NOCASE', ctx.bid, p.journal); if (!n) throw bad('Enter a valid credit note number.');
      if (n.remaining_c < p.amount) throw conflict(`Credit note ${n.code} has ${C.money(n.remaining_c)} left.`); db.run('UPDATE credit_notes SET remaining_c=remaining_c-? WHERE id=?', p.amount, n.id); p.journal = n.code;
    }
    if (p.method === 'Deposit' && !(src.deposit >= sum(x => x.method === 'Deposit'))) throw bad('The deposit used is more than the deposit held.');
    db.insert('payments', { id: C.id('pay'), business_id: ctx.bid, branch_id: ctx.branchId, direction: 'in', kind: p.method === 'Deposit' ? 'Deposit used' : 'Sale', ref_no: invoice, sale_id: saleId, customer_id: cust ? cust.id : null, method: p.method, amount_c: p.amount, cash_received_c: p.method === 'Cash' && p.cash > p.amount ? p.cash : null, fee_c: p.fee, bank_name: p.bank, journal_no: p.journal, remarks: p.remarks,
      verification: CHECKED.has(p.method) ? 'Unchecked' : 'Not needed', date: day.date, time: day.time, created_at: at, shift_id: shift ? shift.id : null, user_id: ctx.user.id, created_by: ctx.byName });
  }
  if (cust) db.run('UPDATE customers SET spent_c=spent_c+?, balance_c=balance_c+?, points=points+?-? WHERE id=?', total, credit, earned, used, cust.id);
  audit(db, ctx, 'Sale completed', `${invoice}: ${C.money(total)} (${pays.map(p => p.method).join(' + ') || 'nothing to pay'})`);
  return { saleId, invoice, warnings };
}
const repeat = (db, ctx, key) => db.get('SELECT id FROM sales WHERE business_id=? AND idempotency_key=?', ctx.bid, key);

function checkout(db, ctx, b) {
  b.key = keyOf(b);
  return db.tx(() => {
    const seen = repeat(db, ctx, b.key); if (seen) return { sale: saleOut(db, seen.id), repeated: true, warnings: [] };
    const src = { level: priceLevel(ctx, b, b.customerId ? own(db, ctx, 'customers', b.customerId, 'Customer') : null) }, lines = priceLines(db, ctx, v.list(b.items, 'item'), src.level); let order, appt;
    if (b.orderId) {
      order = ownHere(db, ctx, 'orders', b.orderId, 'Order'); if (order.billed) throw conflict(`${order.order_no} has already been billed.`); if (order.status === 'Cancelled') throw conflict(`${order.order_no} was cancelled.`);
      Object.assign(src, { type: 'order', id: order.id }); if (order.table_id) src.tableNo = db.get('SELECT name FROM dining_tables WHERE id=?', order.table_id).name;
      for (const l of lines.filter(l => l.orderItemId)) {
        const oi = db.get('SELECT * FROM order_items WHERE id=? AND order_id=?', l.orderItemId, order.id); if (!oi || oi.product_id !== l.productId) throw bad('An item on this bill is not on that order.');
        if (C.q3(oi.billed_qty + l.qty) > oi.qty) throw conflict(`Only ${C.q3(oi.qty - oi.billed_qty)} of ${oi.name} is left to bill.`);
        db.run('UPDATE order_items SET billed_qty=ROUND(billed_qty+?,3) WHERE id=?', l.qty, oi.id);
      }
      if (!lines.some(l => l.orderItemId)) throw bad('Choose which items of the order to bill.');
    } else if (b.appointmentId) {
      appt = ownHere(db, ctx, 'appointments', b.appointmentId, 'Appointment'); if (appt.sale_id) throw conflict('This appointment has already been billed.'); if (['Cancelled', 'No-show'].includes(appt.status)) throw conflict(`This appointment is marked ${appt.status}.`);
      Object.assign(src, { type: 'appointment', id: appt.id }); b.customerId = appt.customer_id;
    }
    const r = postSale(db, ctx, b, lines, src);
    if (order) { const open = db.get('SELECT COUNT(*) n FROM order_items WHERE order_id=? AND billed_qty<qty', order.id).n; if (!open) db.run("UPDATE orders SET billed=1, status='Served', updated_at=? WHERE id=?", C.now(), order.id); }
    if (appt) db.run("UPDATE appointments SET sale_id=?, status='Completed' WHERE id=?", r.saleId, appt.id);
    return { sale: saleOut(db, r.saleId), warnings: r.warnings };
  });
}

function voidSale(db, ctx, sid, reason) {
  if (!ctx.can('void')) throw denied("You don't have permission to void sales.");
  reason = v.str(reason, 'Reason', { max: 300 });
  return db.tx(() => {
    const s = ownHere(db, ctx, 'sales', sid, 'Sale'); if (s.status !== 'Completed') throw conflict(`This sale is already ${s.status.toLowerCase()}.`);
    if (s.shift_id && db.get('SELECT closed_at FROM shifts WHERE id=?', s.shift_id).closed_at) throw conflict('This sale is in a till that has been closed. Use a refund instead.');
    if (s.source_type === 'reservation' && db.get("SELECT 1 FROM reservations r JOIN reservations o ON o.room_id=r.room_id AND o.id<>r.id WHERE r.id=? AND o.status='Checked in'", s.source_id)) throw conflict('Another guest is in that room now. Use a refund instead.');
    for (const i of db.all('SELECT * FROM sale_items WHERE sale_id=?', s.id)) if (s.source_type !== 'job' && s.source_type !== 'reservation') Stock.restore(db, ctx, JSON.parse(i.stock_json), { type: 'Void restock', refType: 'sale', refId: s.id, note: s.invoice_no });
    for (const p of db.all("SELECT * FROM payments WHERE sale_id=? AND method='Credit note'", s.id)) db.run('UPDATE credit_notes SET remaining_c=remaining_c+? WHERE business_id=? AND code=?', p.amount_c, ctx.bid, p.journal_no);
    db.run("UPDATE payments SET status='Voided' WHERE sale_id=?", s.id); db.run("UPDATE sales SET status='Voided', void_reason=? WHERE id=?", reason, s.id);
    if (s.customer_id) db.run('UPDATE customers SET spent_c=MAX(0,spent_c-?), balance_c=balance_c-?, points=MAX(0,points-?+?) WHERE id=?', s.total_c, s.credit_c, s.points_earned, s.points_used, s.customer_id);
    if (s.source_type === 'order') {
      db.all('SELECT * FROM sale_items WHERE sale_id=? AND order_item_id IS NOT NULL', s.id).forEach(i => db.run('UPDATE order_items SET billed_qty=MAX(0,ROUND(billed_qty-?,3)) WHERE id=?', i.qty, i.order_item_id));
      db.run('UPDATE orders SET billed=0 WHERE id=?', s.source_id);
    }
    if (s.source_type === 'quotation') db.run('UPDATE quotations SET sale_id=NULL WHERE id=?', s.source_id);
    if (s.source_type === 'job') db.run("UPDATE jobs SET sale_id=NULL, status='Ready', warranty_until=NULL WHERE id=?", s.source_id);
    if (s.source_type === 'reservation') db.run("UPDATE reservations SET sale_id=NULL, status='Checked in', left_at=NULL WHERE id=?", s.source_id);
    if (s.source_type === 'appointment') db.run("UPDATE appointments SET sale_id=NULL, status='Arrived' WHERE id=?", s.source_id);
    audit(db, ctx, 'Invoice voided', `${s.invoice_no}: ${C.money(s.total_c)}. ${reason}`);
    return saleOut(db, s.id);
  });
}

function refund(db, ctx, sid, b) {
  if (!ctx.can('refund')) throw denied("You don't have permission to refund sales.");
  const key = keyOf(b), reason = v.str(b.reason, 'Reason', { max: 300 }), method = v.one(b.method, ['Cash', 'Card', 'Bank', 'Credit note', ...Catalog.PAYMENTS.wallets], 'Refund method');
  return db.tx(() => {
    const seen = db.get('SELECT * FROM returns WHERE business_id=? AND idempotency_key=?', ctx.bid, key); if (seen) return { ret: out(seen), sale: saleOut(db, seen.sale_id), repeated: true };
    const s = ownHere(db, ctx, 'sales', sid, 'Sale'); if (s.status === 'Voided' || s.status === 'Refunded') throw conflict(`This sale is already ${s.status.toLowerCase()}.`);
    let amount = 0, tax = 0, cost = 0; const items = [], no = `RET-${String(db.next(ctx.bid, 'return')).padStart(5, '0')}`, rid = C.id('ret');
    for (const x of v.list(b.items, 'item to return')) {
      const i = db.get('SELECT * FROM sale_items WHERE id=? AND sale_id=?', String(x.itemId || ''), s.id); if (!i) throw bad('That item is not on this sale.');
      const qty = v.qty(x.qty), after = C.q3(i.returned_qty + qty); if (after > i.qty) throw conflict(`Only ${C.q3(i.qty - i.returned_qty)} of ${i.name} can still be returned.`);
      const share = (c) => Math.round(c * after / i.qty) - Math.round(c * i.returned_qty / i.qty), amt = share(i.total_c), parts = JSON.parse(i.stock_json), back = takeSafe(parts, i.qty, qty, x.serials);
      const restock = x.restock !== false, physical = back.filter(p => !p.recipe);
      if (restock && physical.length) { Stock.restore(db, ctx, physical, { type: 'Return', refType: 'return', refId: rid, note: `${no} · ${s.invoice_no}` }); cost += share(i.cost_c); }
      else back.filter(p => p.serialId).forEach(p => db.run("UPDATE serials SET status='Returned faulty' WHERE id=?", p.serialId));
      db.run('UPDATE sale_items SET returned_qty=?, stock_json=?, commission_c=commission_c-? WHERE id=?', after, JSON.stringify(parts), Math.round(i.commission_c * qty / C.q3(i.qty - i.returned_qty)), i.id);
      amount += amt; tax += share(i.tax_c); items.push({ itemId: i.id, productId: i.product_id, name: i.name, qty, amount: nu(amt), tax: nu(share(i.tax_c)), taxRate: i.tax_rate, restocked: restock && !!physical.length, serials: back.filter(p => p.serial).map(p => p.serial) });
    }
    // What the customer still owes on this sale is written off first; only the rest is paid out.
    const cust = s.customer_id && db.get('SELECT * FROM customers WHERE id=?', s.customer_id), already = db.get('SELECT COALESCE(SUM(credit_reduced_c),0) n FROM returns WHERE sale_id=?', s.id).n;
    const off = cust ? Math.max(0, Math.min(amount, s.credit_c - already, cust.balance_c)) : 0, pay = amount - off, day = C.local(), shift = openShift(db, ctx); let note = null;
    if (pay && method === 'Credit note') { note = `CN-${String(db.next(ctx.bid, 'credit_note')).padStart(4, '0')}-${C.id('x').slice(2, 6).toUpperCase()}`; db.insert('credit_notes', { id: C.id('cn'), business_id: ctx.bid, code: note, amount_c: pay, remaining_c: pay, sale_id: s.id, customer_id: s.customer_id, created_at: C.now() }); }
    if (pay && method !== 'Credit note') db.insert('payments', { id: C.id('pay'), business_id: ctx.bid, branch_id: ctx.branchId, direction: 'out', kind: 'Refund', ref_no: no, sale_id: s.id, customer_id: s.customer_id, method, amount_c: pay, journal_no: v.opt(b.journalNo, 'Reference', 80), remarks: reason, verification: CHECKED.has(method) ? 'Unchecked' : 'Not needed', date: day.date, time: day.time, created_at: C.now(), shift_id: shift ? shift.id : null, user_id: ctx.user.id, created_by: ctx.byName });
    db.insert('returns', { id: rid, business_id: ctx.bid, branch_id: ctx.branchId, no, sale_id: s.id, idempotency_key: key, amount_c: amount, tax_c: tax, cost_c: cost, method: pay ? method : 'Credit reduced', credit_reduced_c: off, reason, items_json: JSON.stringify(items), credit_note: note, date: day.date, created_at: C.now(), user_id: ctx.user.id, by_name: ctx.byName });
    const open = db.get('SELECT COUNT(*) n FROM sale_items WHERE sale_id=? AND returned_qty<qty', s.id).n;
    db.run('UPDATE sales SET refunded_c=refunded_c+?, status=? WHERE id=?', amount, open ? 'Partially Refunded' : 'Refunded', s.id);
    if (cust) { const pts = (r) => s.total_c ? Math.floor(s.points_earned * r / s.total_c) : 0; db.run('UPDATE customers SET spent_c=MAX(0,spent_c-?), balance_c=balance_c-?, points=MAX(0,points-?) WHERE id=?', amount, off, pts(s.refunded_c + amount) - pts(s.refunded_c), cust.id); }
    audit(db, ctx, 'Sale refunded', `${s.invoice_no}: ${C.money(amount)} (${no}, ${pay ? method : 'credit reduced'}). ${reason}`);
    return { ret: out(db.get('SELECT * FROM returns WHERE id=?', rid)), sale: saleOut(db, s.id) };
  });
}
const takeSafe = (parts, sold, qty, serials) => parts.length ? Stock.takeBack(parts, sold, qty, serials) : [];

module.exports = { checkout, postSale, priceLines, priceLevel, billFor, modifiersFor, voidSale, refund, saleOut, registered, taxRates, repeat, keyOf, CHECKED };
