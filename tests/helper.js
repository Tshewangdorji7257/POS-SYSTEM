const { openDb } = require('../server/db'), { createApp } = require('../server/app'), C = require('../server/lib/core');
let n = 0; const PW = 'Correct-horse-1';
async function start() {
  const db = openDb(':memory:'), app = createApp(db, { loginLimit: 1000, quiet: false }), srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); }), base = `http://127.0.0.1:${srv.address().port}`;
  function client() {
    let cookie = '';
    const call = async (method, url, body, headers = {}) => { const r = await fetch(base + '/api/v1' + url, { method, headers: { ...(body !== undefined || method !== 'GET' ? { 'Content-Type': 'application/json' } : {}), cookie, ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]; let data = null; try { data = await r.json(); } catch (e) {} return { status: r.status, data }; };
    const ok = async (...a) => { const r = await call(...a); if (r.status !== 200) throw new Error(`${a[0]} ${a[1]} → ${r.status}: ${r.data && r.data.error}`); return r.data; };
    return { call, get: u => ok('GET', u), post: (u, b) => ok('POST', u, b), put: (u, b) => ok('PUT', u, b), del: u => ok('DELETE', u), boot: () => ok('GET', '/bootstrap'), get cookie() { return cookie; }, set cookie(c) { cookie = c; } };
  }
  // A new business of the given type, signed in as its owner
  async function shop(type = 'Grocery', extra = {}) {
    const c = client(), email = `shop${++n}@example.com`, r = await c.post('/auth/register', { name: `Shop ${n}`, type, ownerName: 'Test Owner', phone: '17000000', email, password: PW, gstNo: 'GST-1', plan: 'Enterprise', ...extra });
    c.bid = r.businessId; c.email = email;
    c.product = async (o = {}) => (await c.post('/products', { name: `Item ${++n}`, category: 'Test', purchasePrice: 60, sellPrice: 100, stock: 10, ...o })).id;
    c.customer = async (o = {}) => (await c.post('/customers', { name: `Customer ${++n}`, ...o })).id;
    c.stock = async (id) => (await c.boot()).products.find(p => p.id === id).stock;
    c.sell = (items, payments, more = {}) => c.call('POST', '/sales', { key: 'k' + (++n), items, payments, ...more });
    c.as = async (role, o = {}) => { const username = `u${++n}`; const u = await c.post('/users', { username, name: `${role} ${n}`, role, password: PW, ...o }); const x = client(); await x.post('/auth/login', { login: email, username, password: PW }); x.uid = u.id; x.username = username; return Object.assign(x, { sell: (items, payments, more = {}) => x.call('POST', '/sales', { key: 'k' + (++n), items, payments, ...more }) }); };
    return c;
  }
  return { db, base, client, shop, C, PW, key: () => 'k' + (++n), stop: () => { srv.closeAllConnections(); srv.close(); db.close(); } };
}
const cash = (amount) => [{ method: 'Cash', amount }];
module.exports = { start, cash };
