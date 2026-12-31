// The other units a product is bought and sold in, and the category list of a hardware store.
const C = require('../lib/core'), Catalog = require('../../shared/catalog');
const { v, bad } = C;

// The unit picked for a line: { id, unit, factor }, or the product's own unit when none was picked.
function pick(db, p, unitId) {
  if (!unitId) return { id: null, unit: p.unit, factor: 1 };
  const u = db.get('SELECT * FROM product_units WHERE id=? AND product_id=?', String(unitId), p.id);
  if (!u) throw bad(`${p.name} is not sold in that unit any more. Choose another unit.`); return u;
}
// A quantity in the product's own unit, which is what stock is counted in
function toBase(p, qty, factor) { const n = C.q3(qty * factor); if (!(n > 0)) throw bad(`That quantity of ${p.name} is too small to count in stock.`); return n; }
function whole(ctx, p, unit, qty) { if (ctx.biz.type === 'Hardware' && !Catalog.isDecimalUnit(unit) && !Number.isInteger(qty)) throw bad(`${p.name} is counted in whole numbers of ${Catalog.unitName(unit)}.`); }

// Replaces the list. Units that stay keep their id, so sales on hold and drafts still find them.
function save(db, ctx, pid, list) {
  const p = db.get('SELECT * FROM products WHERE id=?', pid); if (!Array.isArray(list)) return;
  if (list.length > 12) throw bad('At most 12 other units per product.');
  if (list.length && (p.kind === 'service' || p.tracking === 'serial' || p.pack_product_id || p.has_variants)) throw bad('Other units only work for ordinary products that are counted by quantity or batch.');
  const old = db.all('SELECT * FROM product_units WHERE product_id=?', pid), seen = new Set(), codes = new Set(), rows = list.map(x => {
    const unit = v.one(Catalog.unitCode(x && x.unit), Object.keys(Catalog.UNITS), 'Unit'), money = (n, label) => n === '' || n === null || n === undefined ? null : v.money(n, label);
    if (unit === p.unit) throw bad(`${Catalog.unitName(unit)} is already this product's own unit.`); if (seen.has(unit)) throw bad(`${Catalog.unitName(unit)} is listed twice.`); seen.add(unit);
    const barcode = v.opt(x.barcode, 'Unit barcode', 60) || null;
    if (barcode) { if (codes.has(barcode) || db.get('SELECT 1 FROM products WHERE business_id=? AND barcode=?', ctx.bid, barcode) || db.get('SELECT 1 FROM product_units u JOIN products q ON q.id=u.product_id WHERE q.business_id=? AND u.barcode=? AND u.product_id<>?', ctx.bid, barcode, pid)) throw C.conflict(`Barcode ${barcode} is already used.`); codes.add(barcode); }
    const was = old.find(o => o.unit === unit);
    return { id: was ? was.id : C.id('unt'), product_id: pid, unit, factor: v.num(x.factor, `How many in one ${Catalog.unitName(unit)}`, { min: 0.001, max: 1e6 }), sell_price_c: money(x.sellPrice, 'Unit selling price'), wholesale_price_c: money(x.wholesalePrice, 'Unit wholesale price'), barcode };
  });
  db.run('DELETE FROM product_units WHERE product_id=?', pid); rows.forEach(r => db.insert('product_units', r));
}
// A new hardware store starts with the usual categories. They are ordinary records: the owner can rename, add and delete them.
function seedCategories(db, bid) {
  if (db.get('SELECT 1 FROM product_categories WHERE business_id=?', bid)) return; let sort = 0;
  for (const g of Catalog.HARDWARE_CATEGORIES) for (const name of g.items) db.insert('product_categories', { id: C.id('cat'), business_id: bid, group_name: g.group, name, icon: g.icon, sort: sort++ });
}
module.exports = { pick, toBase, whole, save, seedCategories };
