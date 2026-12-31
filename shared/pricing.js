// Bill arithmetic. The till and the server both use this file, so they always agree on a total.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.Pricing = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const round2 = (n) => Math.round(Number((Number(n) * 100).toPrecision(12))) / 100;
  function lineTax(price, qty, discount, rate, inclusive) {
    const gross = round2(price * qty - (Number(discount) || 0)), r = Number(rate) || 0;
    if (inclusive) { const taxable = round2(gross / (1 + r / 100)); return { taxable, tax: round2(gross - taxable), total: gross }; }
    const tax = round2(gross * r / 100);
    return { taxable: gross, tax, total: round2(gross + tax) };
  }
  // Price of one of the chosen unit. unit: { factor, sellPrice, wholesalePrice } or null for the product's own unit.
  // Without its own price a unit costs what is in it; without a wholesale price the retail price is used.
  function unitPrice(p, unit, level) {
    const has = x => x !== null && x !== undefined && x !== '', w = level === 'wholesale';
    if (!unit) return round2(w && has(p.wholesalePrice) ? p.wholesalePrice : p.sellPrice);
    if (w && has(unit.wholesalePrice)) return round2(unit.wholesalePrice);
    if (w && has(p.wholesalePrice)) return round2(p.wholesalePrice * unit.factor);
    return round2(has(unit.sellPrice) ? unit.sellPrice : p.sellPrice * unit.factor);
  }
  // Best promotion for a product today: { id, name, percent } or null
  function promotionFor(promos, product, date) {
    let best = null;
    for (const p of promos || []) {
      if (!p.active || date < p.starts || date > p.ends) continue;
      const hit = p.scope === 'all' || (p.scope === 'category' && p.target === product.category) || (p.scope === 'product' && (p.target === product.id || p.target === product.parentId));
      if (hit && (!best || p.percent > best.percent)) best = p;
    }
    return best;
  }
  // What comes off one line: the cashier's own discount plus today's promotion.
  const lineDiscount = (price, qty, manual, promo) => round2(Math.min(price * qty, (Number(manual) || 0) + (promo ? round2(price * qty * promo.percent / 100) : 0)));
  // The GST rate that applies to a product today. An inactive or not-yet-effective rate falls back to the default one.
  function taxFor(taxId, rates, date, registered) {
    if (!registered) return { rate: 0, inclusive: false };
    const ok = t => t && t.active && String(t.effectiveDate || '') <= date;
    const own = (rates || []).find(t => t.id === taxId), t = ok(own) ? own : (rates || []).find(t => t.isDefault && ok(t));
    return t ? { rate: Number(t.rate), inclusive: t.mode === 'inclusive' } : { rate: 0, inclusive: false };
  }
  // lines: [{ price, qty, discount, taxRate, inclusive }]. The customer-type and bill discounts are spread
  // over the lines so GST is always charged on the discounted amount.
  function computeBill(lines, { tierPct = 0, billDiscount = null, charges = 0 } = {}) {
    const gross = lines.map(l => Math.max(0, round2(l.price * l.qty - (Number(l.discount) || 0))));
    const base = round2(gross.reduce((a, b) => a + b, 0));
    const tierAmt = round2(base * tierPct / 100), bd = billDiscount || { type: 'percent', value: 0 }, value = Math.max(0, Number(bd.value) || 0);
    const remain = Math.max(0, round2(base - tierAmt));
    const manualAmt = round2(bd.type === 'percent' ? remain * Math.min(100, value) / 100 : Math.min(remain, value));
    const extra = round2(tierAmt + manualAmt);
    let left = extra;
    const out = lines.map((l, i) => {
      let share = 0;
      if (extra && base) { share = i === lines.length - 1 ? left : round2(extra * gross[i] / base); share = Math.max(0, Math.min(share, gross[i], left)); left = round2(left - share); }
      return { ...l, share };
    });
    for (let i = 0; left > 0 && i < out.length; i++) { const room = round2(gross[i] - out[i].share), add = Math.min(room, left); out[i].share = round2(out[i].share + add); left = round2(left - add); }
    const done = out.map(({ share, ...l }) => { const discount = round2((Number(l.discount) || 0) + share); return { ...l, discount, ...lineTax(l.price, l.qty, discount, l.taxRate, l.inclusive) }; });
    const sum = k => round2(done.reduce((a, l) => a + l[k], 0));
    const extraCharges = round2(charges);
    return { lines: done, subtotal: round2(lines.reduce((a, l) => a + round2(l.price * l.qty), 0)), discount: sum('discount'), taxable: sum('taxable'), tax: sum('tax'), charges: extraCharges,
      total: round2(sum('total') + extraCharges), adjust: { base, tierPct, tierAmt, manualType: bd.type, manualValue: value, manualAmt, extra } };
  }
  return { round2, unitPrice, lineTax, computeBill, promotionFor, lineDiscount, taxFor };
});
