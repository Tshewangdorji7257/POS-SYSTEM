// npm run demo      Adds one practice business of each type, with a few days of made-up records.
// It goes through the real API, so every rule applies. Businesses that are already there are left alone.
const path = require('path'), crypto = require('crypto'), C = require('./lib/core'), { openDb } = require('./db'), { createApp } = require('./app');
const SHOPS = {
  Grocery: ['Demo Grocery', [['Red rice', 95, 70, 120, 'kg', 'Staples'], ['Cooking oil 1 L', 180, 150, 40, 'pc', 'Staples'], ['Milk powder 500 g', 320, 270, 25, 'pc', 'Dairy'], ['Soap', 45, 30, 4, 'pc', 'Home']]],
  Restaurant: ['Demo Restaurant', [['Ema datshi', 180, 60], ['Momo (plate)', 150, 50], ['Butter tea', 40, 12], ['Red rice (plate)', 50, 15]]],
  Clothing: ['Demo Clothing', [['Kira', 3500, 2400], ['T-shirt', 750, 420], ['Scarf', 600, 350, 15]]],
  Electronics: ['Demo Mobile Shop', [['Phone case', 350, 150, 30], ['USB charger', 650, 400, 20]]],
  Pharmacy: ['Demo Pharmacy', [['Paracetamol 500 mg', 2, 1, 500], ['ORS sachet', 15, 8, 100], ['Amoxicillin 500 mg', 10, 6, 200]]],
  Salon: ['Demo Salon', [['Haircut', 300, 0], ['Hair colour', 1500, 0], ['Shampoo', 450, 300, 12]]],
  Clinic: ['Demo Clinic', [['Consultation', 500, 0], ['Dressing', 200, 0]]],
  Repair: ['Demo Repair Centre', [['Phone screen', 2500, 1700, 6], ['Battery', 1200, 750, 8]]],
  Hotel: ['Demo Hotel', [['Laundry', 150, 0], ['Breakfast', 350, 0], ['Airport pick-up', 1200, 0]]],
  Hardware: ['Demo Hardware Store', []] // its records are in seed-hardware.js
};
const SERVICES = new Set(['Haircut', 'Hair colour', 'Consultation', 'Dressing', 'Laundry', 'Breakfast', 'Airport pick-up']);
(async () => {
  let made = 0; const db = openDb(process.env.POS_DB || path.join(__dirname, '..', 'server-data', 'pos.db'));
  const srv = await new Promise(r => { const s = createApp(db, { loginLimit: 100 }).listen(0, '127.0.0.1', () => r(s)); }), base = `http://127.0.0.1:${srv.address().port}/api/v1`, pw = crypto.randomBytes(9).toString('base64url'), day = n => C.addDays(C.today(), n);
  try {
    for (const [type, [name, items]] of Object.entries(SHOPS)) {
      let cookie = ''; const call = async (method, url, body) => { const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }), d = await r.json(); if (!r.ok) throw new Error(`${name}: ${url}: ${d.error}`); if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; return d; }, post = (u, b) => call('POST', u, b);
      const email = `demo.${type.toLowerCase()}@example.com`; if (db.get('SELECT 1 FROM businesses WHERE email=?', email)) { console.log(`${name.padEnd(20)} already there`); continue; } made++;
      const reg = await post('/auth/register', { name, type, ownerName: 'Demo Owner', phone: '17000000', email, password: pw, gstNo: 'DEMO', plan: 'Enterprise', address: 'Thimphu' }); db.run('UPDATE businesses SET is_demo=1 WHERE id=?', reg.businessId);
      const cust = (await post('/customers', { name: 'Demo Customer', phone: '17000001', creditLimit: 5000 })).id, ids = {}; await post('/suppliers', { name: 'Demo Supplier', phone: '02300000' });
      for (const [n, sell, cost, stock, unit = 'pc', category = ''] of items) { const svc = SERVICES.has(n), batch = type === 'Pharmacy'; ids[n] = (await post('/products', { name: n, sellPrice: sell, purchasePrice: cost, unit, category, kind: svc ? 'service' : 'product', durationMin: svc ? 30 : undefined, minStock: stock ? 5 : 0, tracking: svc || !stock ? 'none' : batch ? 'batch' : 'qty', stock, batchNo: batch ? 'DEMO-1' : undefined, expiryDate: batch ? day(n === 'ORS sachet' ? 20 : 300) : undefined, restricted: n.startsWith('Amox') || undefined, ...(type === 'Clothing' && !stock ? { tracking: 'qty', variants: ['S', 'M', 'L'].map(Size => ({ attrs: { Size }, stock: 6 })) } : {}) })).id; }
      const staff = async (role, more = {}) => (await post('/users', { username: role.toLowerCase().replace(/ /g, ''), name: `Demo ${role}`, role, password: pw, ...more })).id;
      if (type === 'Hardware') { await require('./seed-hardware')({ db, bid: reg.businessId, post, call, day, staff }); console.log(`${name.padEnd(20)} ${email}`); continue; }
      await staff('Cashier');
      if (type === 'Restaurant') { await staff('Waiter'); const t = []; for (const [n, area] of [['T1', 'Inside'], ['T2', 'Inside'], ['G1', 'Garden']]) t.push((await post('/tables', { name: n, area, seats: 4 })).id); await post('/orders', { orderType: 'Dine-in', tableId: t[0], items: [{ productId: ids['Ema datshi'], qty: 2 }, { productId: ids['Butter tea'], qty: 2 }] }); }
      if (type === 'Electronics') await post('/products', { name: 'Smartphone', sellPrice: 18000, purchasePrice: 15000, tracking: 'serial', warrantyMonths: 12, serials: ['DEMO-IMEI-1', 'DEMO-IMEI-2'] });
      if (type === 'Salon') { const s = await staff('Stylist', { commissionPct: 10 }); await post('/appointments', { customerId: cust, staffId: s, serviceId: ids.Haircut, date: day(1), start: '10:00' }); }
      if (type === 'Clinic') { const s = await staff('Doctor'); await post('/patients', { customerId: cust, name: 'Demo Customer' }); await post('/appointments', { customerId: cust, staffId: s, serviceId: ids.Consultation, date: day(1), start: '10:00' }); }
      if (type === 'Repair') { const s = await staff('Technician'); await post('/jobs', { customerId: cust, item: 'Phone', brand: 'Demo', fault: 'Cracked screen', labour: 500, technicianId: s, due: day(2) }); }
      if (type === 'Hotel') { await staff('Receptionist'); const r = []; for (const [n, k, rate] of [['101', 'Standard', 1800], ['102', 'Standard', 1800], ['201', 'Suite', 3500]]) r.push((await post('/rooms', { number: n, type: k, rate, capacity: 2 })).id); await post('/reservations', { roomId: r[0], customerId: cust, checkIn: day(0), checkOut: day(2), guests: 1 }); }
      const sell = items.find(([n]) => !n.startsWith('Amox') && !(type === 'Clothing' && n !== 'Scarf')); for (const method of ['Cash', 'mBoB']) await post('/sales', { key: crypto.randomUUID(), items: [{ productId: ids[sell[0]], qty: 1 }], payments: [{ method, amount: Math.round(sell[1] * 105) / 100, ...(method === 'Cash' ? {} : { journalNo: 'DEMO' }) }] });
      console.log(`${name.padEnd(20)} ${email}`);
    }
    if (made) console.log(`\nPassword for the ones just added (username: owner): ${pw}\nWrite it down: it is not saved anywhere. These are practice records, not real ones.`);
  } finally { srv.closeAllConnections(); srv.close(); db.close(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
