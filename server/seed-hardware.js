// The practice hardware store of `npm run demo`. Made-up records, saved through the real API in a business marked as a demo.
const crypto = require('crypto'), C = require('./lib/core');
// name, category, brand, unit, cost, retail, wholesale, opening stock, minimum, supplier, [other unit, how many inside, retail price of it]
const ITEMS = [
  ['OPC cement 50 kg', 'Cement', 'Penden', 'bag', 385, 440, 420, 320, 50, 0], ['PPC cement 50 kg', 'Cement', 'Dungsam', 'bag', 360, 415, 395, 40, 50, 0],
  ['River sand', 'Sand', '', 'm3', 1400, 1800, 1700, 60, 10, 0], ['Red clay brick', 'Bricks', '', 'pc', 11, 15, 13, 8000, 1000, 0],
  ['TMT steel rod 12 mm x 12 m', 'Steel rods', 'Lhaki Steel', 'pc', 690, 810, 775, 260, 40, 1, ['bundle', 7, 5500]], ['TMT steel rod 8 mm x 12 m', 'Steel rods', 'Lhaki Steel', 'pc', 310, 370, 352, 400, 60, 1, ['bundle', 15, 5400]],
  ['CGI roofing sheet 8 ft', 'Roofing sheets', '', 'sheet', 620, 760, 720, 150, 30, 1, ['bundle', 10, 7400]], ['Ceramic floor tile 600 x 600', 'Tiles', '', 'pc', 88, 120, 108, 640, 80, 0, ['box', 4, 460]],
  ['Electrical wire 2.5 sq mm', 'Electrical wires', 'Havells', 'm', 24, 34, 30, 1800, 300, 2, ['roll', 90, 2900]], ['Electrical wire 1.5 sq mm', 'Electrical wires', 'Havells', 'm', 15, 22, 19, 250, 300, 2, ['roll', 90, 1850]],
  ['Modular switch 6 A', 'Switches', 'Anchor', 'pc', 42, 65, 58, 220, 40, 2, ['box', 20, 1200]], ['MCB 32 A', 'Circuit breakers', 'Havells', 'pc', 190, 270, 245, 60, 15, 2],
  ['PVC pipe 1 inch x 6 m', 'PVC pipes', 'Supreme', 'pc', 210, 285, 265, 180, 30, 2, ['bundle', 10, 2750]], ['Brass water tap 1/2 inch', 'Water taps', 'Jaquar', 'pc', 380, 520, 480, 45, 10, 2],
  ['Wall paint, white', 'Wall paint', 'Asian Paints', 'l', 235, 310, 290, 260, 40, 2, ['box', 20, 5900]], ['Paint thinner', 'Paint thinner', '', 'l', 130, 180, 165, 70, 20, 2],
  ['Wire nails 3 inch', 'Hammers', '', 'kg', 88, 120, 110, 140, 25, 1, ['bag', 25, 2850]], ['Wood screws 2 inch', 'Screwdrivers', '', 'pc', 1, 2, 1.8, 6000, 1000, 1, ['box', 100, 180]],
  ['Claw hammer 500 g', 'Hammers', 'Stanley', 'pc', 420, 580, 540, 24, 6, 2], ['Electric drill 13 mm', 'Drills', 'Bosch', 'pc', 3200, 4100, 3900, 8, 3, 2], ['Safety helmet', 'Safety equipment', '', 'pc', 180, 260, 240, 3, 10, 2]
];
module.exports = async ({ db, bid, post, call, day, staff }) => {
  const pct = 1.05, r2 = n => Math.round(n * 100) / 100, key = () => crypto.randomUUID();
  await post('/categories', { group: 'Tools and Equipment', name: 'Nails and screws', icon: 'tools' }); // a category this store added itself
  const sup = []; for (const [name, contact, address] of [['Demo Cement Agency', '05252525, Pema', 'Phuentsholing'], ['Demo Steel Traders', '05253636, Sonam', 'Pasakha'], ['Demo Electrical & Sanitary Suppliers', '02324545, Karma', 'Thimphu']]) sup.push((await post('/suppliers', { name, contact, address })).id);
  const cus = []; for (const c of [['Demo Builder Pvt. Ltd.', 'Wholesale Customer', 200000], ['Demo House Owner, Taba', 'Regular Customer', 50000], ['Demo Contractor, Paro', 'Credit Customer', 150000]]) cus.push((await post('/customers', { name: c[0], type: c[1], phone: `1700010${cus.length}`, creditLimit: c[2], address: 'Bhutan' })).id);
  for (const [name, category, brand, unit, cost, sell, wholesale, stock, min, s, alt] of ITEMS) await post('/products', { name, category: /nails|screws/i.test(name) ? 'Nails and screws' : category, brand, unit, purchasePrice: cost, sellPrice: sell, wholesalePrice: wholesale, stock, minStock: min, supplierId: sup[s], tracking: 'qty', units: alt ? [{ unit: alt[0], factor: alt[1], sellPrice: alt[2] }] : [] });
  await staff('Cashier');
  const products = (await call('GET', '/bootstrap')).products, line = (name, qty, unit) => { const p = products.find(x => x.name === name), u = unit && p.units.find(x => x.unit === unit); return { productId: p.id, qty, unitId: u ? u.id : undefined, price: u ? u.sellPrice : p.sellPrice, whole: u ? r2(p.wholesalePrice * u.factor) : p.wholesalePrice }; };

  // Goods bought: one order received in full, one still on its way, one damaged return
  const po = await post('/purchase-orders', { supplierId: sup[1], send: true, items: [{ ...line('TMT steel rod 12 mm x 12 m', 10, 'bundle'), cost: 4800 }] }), item = (await call('GET', '/purchasing')).orders.find(o => o.id === po.id).items[0];
  await post('/goods-receipts', { key: key(), poId: po.id, invoiceNo: 'DEMO-STEEL-1', tax: 2400, paid: 20000, method: 'Bank', journalNo: 'DEMO-B1', items: [{ poItemId: item.id, productId: item.productId, qty: 10, cost: 4800 }] });
  await post('/purchase-orders', { supplierId: sup[2], send: true, expected: day(4), items: [{ ...line('Electrical wire 1.5 sq mm', 10, 'roll'), cost: 1350 }, { ...line('Safety helmet', 20), cost: 180 }] });
  await post('/goods-receipts', { key: key(), supplierId: sup[0], invoiceNo: 'DEMO-CEM-1', paid: 0, items: [{ ...line('OPC cement 50 kg', 100), cost: 388 }] });
  await post('/supplier-returns', { supplierId: sup[0], reason: 'Bags burst in transport', items: [{ ...line('OPC cement 50 kg', 2), cost: 388 }] });
  await post('/stock/adjust', { productId: line('Ceramic floor tile 600 x 600', 1).productId, type: 'Damaged', qty: 6, note: 'Broken while unloading' });

  // Sales: [days ago, lines, customer, part on credit, days to pay, method]
  const SALES = [
    [150, [['OPC cement 50 kg', 40], ['River sand', 4]], null], [120, [['Wall paint, white', 2, 'box'], ['Paint thinner', 5]], 1], [95, [['TMT steel rod 8 mm x 12 m', 3, 'bundle'], ['Red clay brick', 1500]], 0], [64, [['CGI roofing sheet 8 ft', 2, 'bundle'], ['Wire nails 3 inch', 2.5]], null],
    [48, [['TMT steel rod 12 mm x 12 m', 4, 'bundle'], ['OPC cement 50 kg', 50]], 2, 25000, 30], [30, [['Ceramic floor tile 600 x 600', 30, 'box']], 1, 8000, 45], [12, [['Electrical wire 2.5 sq mm', 3, 'roll'], ['Modular switch 6 A', 1, 'box'], ['MCB 32 A', 4]], null, 0, 0, 'mBoB'], [6, [['PVC pipe 1 inch x 6 m', 1, 'bundle'], ['Brass water tap 1/2 inch', 3]], null],
    [3, [['OPC cement 50 kg', 30], ['River sand', 2.5]], 0, 6000, 30], [1, [['Claw hammer 500 g', 1], ['Wood screws 2 inch', 2, 'box'], ['Wire nails 3 inch', 1.5]], null], [0, [['Electric drill 13 mm', 1]], null, 0, 0, 'mBoB'], [0, [['Electrical wire 2.5 sq mm', 35.5], ['Modular switch 6 A', 6]], null], [0, [['OPC cement 50 kg', 20]], 2, 9240, 30]
  ];
  let n = 0; for (const [ago, items, who, credit = 0, term, method = 'Cash'] of SALES) {
    const ls = items.map(i => line(...i)), whole = who === 0, total = r2(ls.reduce((s, l) => s + r2(l.qty * (whole ? l.whole : l.price) * pct), 0)), cash = r2(total - credit), at = day(-ago);
    const s = (await post('/sales', { key: key(), items: ls.map(({ productId, qty, unitId }) => ({ productId, qty, unitId })), priceLevel: whole ? 'wholesale' : 'retail', customerId: who === null ? null : cus[who], dueDate: credit ? day(term) : null, payments: [...(cash > 0 ? [{ method, amount: cash, ...(method === 'Cash' ? {} : { journalNo: `DEMO-M${++n}` }) }] : []), ...(credit ? [{ method: 'Credit', amount: credit }] : [])] })).sale;
    // Give the practice sales a past, so the charts and due dates have something to show
    if (ago) { const iso = (x) => at + String(x).slice(10); db.run('UPDATE sales SET date=?, created_at=?, due_date=? WHERE id=? AND business_id=?', at, iso(C.now()), credit ? C.addDays(at, term) : null, s.id, bid); db.run('UPDATE payments SET date=?, created_at=? WHERE sale_id=? AND business_id=?', at, iso(C.now()), s.id, bid); db.run("UPDATE stock_moves SET at=? WHERE business_id=? AND ref_type='sale' AND ref_id=?", iso(C.now()), bid, s.id); }
  }
  await post(`/customers/${cus[2]}/payments`, { amount: 10000, method: 'mBoB', journalNo: 'DEMO-M9', remarks: 'Part payment' });

  const quote = (customerId, project, items, more = {}) => post('/quotations', { customerId, project, validUntil: day(20), items: items.map(i => { const { productId, qty, unitId } = line(...i); return { productId, qty, unitId }; }), ...more });
  await quote(cus[1], 'House in Taba, first floor', [['OPC cement 50 kg', 60], ['TMT steel rod 12 mm x 12 m', 5, 'bundle'], ['River sand', 8]], { billDiscount: { type: 'percent', value: 3 }, charges: 2500, notes: 'Delivery to the site is included. Prices are for the whole order.' });
  const q = await quote(cus[0], 'School building, Paro', [['CGI roofing sheet 8 ft', 6, 'bundle'], ['Wire nails 3 inch', 1, 'bag']], { priceLevel: 'wholesale' }); await post(`/quotations/${q.id}/status`, { status: 'Approved' });
};
