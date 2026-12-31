// The platform administrator's side: payments, owner password resets and the record of who did what.
const { test, before, after } = require('node:test'), A = require('node:assert/strict'), { start } = require('./helper');
let s, a, b; before(async () => { s = await start(); for (const n of ['boss', 'dolma']) s.db.run('INSERT INTO platform_admins(id,username,password_hash,created_at) VALUES(?,?,?,?)', 'adm-' + n, n, await s.C.hashPassword(s.PW), s.C.now()); a = s.client(); b = s.client(); await a.post('/auth/platform', { username: 'boss', password: s.PW }); await b.post('/auth/platform', { username: 'dolma', password: s.PW }); });
after(() => s.stop());
const find = async (c) => (await a.get('/platform/overview')).businesses.find(x => x.id === c.bid);

test('an owner password reset works once, signs the owner out and unlocks the account', async () => {
  const c = await s.shop(), staff = await c.as('Cashier'); s.db.run("UPDATE users SET locked_until='2999-01-01T00:00:00.000Z', failed_logins=9 WHERE business_id=? AND role='Owner'", c.bid);
  const r = await a.post(`/platform/businesses/${c.bid}/reset-password`); A.equal(r.username, 'owner'); A.equal(r.login, c.email); A.match(r.password, /^[a-z2-9]{4}(-[a-z2-9]{4}){2}$/);
  A.equal((await c.call('GET', '/bootstrap')).status, 401); A.equal((await staff.call('GET', '/bootstrap')).status, 200);
  const x = s.client(); A.equal((await x.call('POST', '/auth/login', { login: c.email, password: s.PW })).status, 401); await x.post('/auth/login', { login: c.email, password: r.password }); await x.post('/auth/password', { current: r.password, password: 'A-new-one-22' }); await s.client().post('/auth/login', { login: c.email, password: 'A-new-one-22' });
  const dump = JSON.stringify([s.db.all('SELECT * FROM platform_logs'), s.db.all('SELECT * FROM audit_logs'), s.db.all('SELECT * FROM subscription_events')]); A.ok(!dump.includes(r.password)); A.ok(s.db.get("SELECT 1 FROM audit_logs WHERE business_id=? AND action='Password reset'", c.bid));
});
test('only a platform administrator can reset an owner password', async () => { const c = await s.shop(), d = await s.shop(); for (const x of [c, d, s.client()]) A.equal((await x.call('POST', `/platform/businesses/${c.bid}/reset-password`)).status, 401); A.equal((await a.call('POST', '/platform/businesses/nope/reset-password')).status, 404); A.equal((await c.call('GET', '/bootstrap')).status, 200); });
test('a payment can cover several months, with the amount that arrived', async () => {
  const c = await s.shop(); s.db.run("UPDATE subscriptions SET expires_at='2030-01-15T17:59:59.000Z' WHERE business_id=?", c.bid); await c.post('/subscription/claims', { plan: 'Starter', bank: 'Bank of Bhutan', reference: 'YEAR-1' }); const cl = (await a.get('/platform/overview')).claims.find(x => x.businessId === c.bid);
  for (const body of [{ months: 0 }, { months: 1.5 }, { months: 99 }, { months: 2, amount: -5 }]) A.equal((await a.call('POST', '/platform/claims/' + cl.id, { approve: true, ...body })).status, 400);
  await a.post('/platform/claims/' + cl.id, { approve: true, months: 12, amount: 9000 }); const x = await find(c); A.equal(x.subscription.expiresAt.slice(0, 10), '2031-01-15'); A.equal(x.subscription.plan, 'Starter'); A.equal(x.history[0].amount, 9000); A.match(x.history[0].event, /12 months/);
});
test('the record shows which administrator acted, and the business never sees the username', async () => {
  const c = await s.shop(); await b.put('/platform/businesses/' + c.bid, { days: 7 }); const o = await a.get('/platform/overview'); A.equal(o.me, 'boss'); A.equal(o.activity[0].byName, 'dolma'); A.equal(o.activity[0].businessId, c.bid); A.equal((await find(c)).history[0].byName, 'dolma'); A.ok(!JSON.stringify(await c.boot()).includes('dolma'));
  const p = o.plans.find(x => x.name === 'Starter'); await a.put('/platform/plans/Starter', { price: p.price + 50 }); const l = (await a.get('/platform/overview')).activity[0]; A.equal(l.byName, 'boss'); A.match(l.detail, /^Starter plan: price/); await a.put('/platform/plans/Starter', { price: p.price + 50 }); A.equal((await a.get('/platform/overview')).activity[0].id, l.id);
});
test('demo businesses are marked', async () => { const c = await s.shop(); s.db.run('UPDATE businesses SET is_demo=1 WHERE id=?', c.bid); A.ok((await find(c)).isDemo); });
