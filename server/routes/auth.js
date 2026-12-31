const Catalog = require('../../shared/catalog'), Units = require('../services/units');
module.exports = ({ open, route, db, opts, C, X }) => {
  const { v, bad, id, now } = C;
  // Slows down password guessing: per account in the database, per address in memory.
  const hits = new Map();
  function limit(req, max = 30) { const k = req.ip, t = Date.now(); if (hits.size > 5000) hits.clear(); const h = (hits.get(k) || []).filter(x => t - x < 15 * 60e3); if (h.length >= (opts.loginLimit || max)) throw new C.ApiError(429, 'Too many attempts. Wait 15 minutes and try again.'); h.push(t); hits.set(k, h); }
  async function verify(table, row, password) {
    const locked = row && row.locked_until && row.locked_until > now(), ok = await C.checkPassword(password, row && row.password_hash);
    if (locked) throw new C.ApiError(429, 'This account is locked for 15 minutes after too many wrong passwords.');
    if (!ok) { if (row) db.run(`UPDATE ${table} SET failed_logins=failed_logins+1, locked_until=CASE WHEN failed_logins+1>=5 THEN ? ELSE NULL END WHERE id=?`, new Date(Date.now() + 15 * 60e3).toISOString(), row.id); throw new C.ApiError(401, 'Those sign-in details are not correct.'); }
    db.run(`UPDATE ${table} SET failed_logins=0, locked_until=NULL WHERE id=?`, row.id);
  }
  open('get', '/public/setup', () => ({ types: Object.entries(Catalog.TYPES).map(([k, t]) => [k, t.label]), plans: C.outAll(db.all('SELECT * FROM plans ORDER BY sort')), demo: !!db.get('SELECT 1 FROM businesses WHERE is_demo=1') }));

  open('post', '/auth/register', async (req, res) => {
    limit(req); const b = req.body, email = v.email(b.email), type = v.one(b.type, Object.keys(Catalog.TYPES), 'Business type'), name = v.str(b.name, 'Business name', { max: 120 }), owner = v.str(b.ownerName, 'Owner name', { max: 120 }), hash = await C.hashPassword(v.password(b.password));
    const plan = b.plan ? v.one(b.plan, db.all('SELECT name FROM plans').map(p => p.name), 'Plan') : 'Professional', cur = String(b.baseCurrency || 'BTN'); if (!/^[A-Z]{3}$/.test(cur)) throw bad('Choose a currency.');
    if (db.get('SELECT 1 FROM businesses WHERE email=?', email)) throw C.conflict('A business is already registered with this email. Sign in instead.');
    const gst = v.opt(b.gstNo, 'GST number', 40);
    const made = db.tx(() => {
      let bid; do bid = 'BIZ-' + C.newToken().replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase(); while (db.get('SELECT 1 FROM businesses WHERE id=?', bid));
      const br = id('br'), uid = id('usr');
      db.insert('businesses', { id: bid, name, type, owner_name: owner, phone: v.str(b.phone, 'Phone', { max: 40 }), email, address: v.opt(b.address, 'Address', 300), gst_no: gst, lat: b.lat ? v.num(b.lat, 'Location', { min: -90, max: 90 }) : null, lng: b.lng ? v.num(b.lng, 'Location', { min: -180, max: 180 }) : null, base_currency: cur, display_currency: cur, settings_json: JSON.stringify({ gstRegistered: !!gst }), created_at: now() });
      db.insert('branches', { id: br, business_id: bid, code: 'HO', name: 'Head Office', address: v.opt(b.address, 'Address', 300), phone: String(b.phone).trim(), manager: owner, is_head: 1, created_at: now() });
      db.insert('users', { id: uid, business_id: bid, username: 'owner', name: owner, password_hash: hash, role: 'Owner', created_at: now() });
      const end = new Date(Date.now() + 30 * 864e5).toISOString();
      db.insert('subscriptions', { business_id: bid, plan, status: 'Trial', started_at: now(), expires_at: end }); db.insert('subscription_events', { id: id('se'), business_id: bid, event: `30-day trial of ${plan} started`, at: now() });
      db.insert('tax_rates', { id: id('tax'), business_id: bid, name: 'GST Standard', rate: 5, mode: 'exclusive', is_default: 1, effective_date: '2026-01-01' }); db.insert('tax_rates', { id: id('tax'), business_id: bid, name: 'GST Zero-rated', rate: 0, mode: 'exclusive', effective_date: '2026-01-01' });
      if (type === 'Hardware') Units.seedCategories(db, bid);
      return { bid, br, uid };
    });
    X.startSession(db, res, { userId: made.uid, branchId: made.br }, opts.secure); return { businessId: made.bid };
  });

  open('post', '/auth/login', async (req, res) => {
    limit(req); const login = v.str(req.body.login, 'Business email or ID'), username = v.opt(req.body.username, 'Username') || 'owner', pw = String(req.body.password || '');
    const biz = db.get('SELECT * FROM businesses WHERE id=? OR email=?', login.toUpperCase(), login), u = biz && db.get('SELECT * FROM users WHERE business_id=? AND username=? AND active=1', biz.id, username);
    await verify('users', u, pw);
    const br = u.branch_id ? db.get('SELECT id FROM branches WHERE id=? AND active=1', u.branch_id) : db.get('SELECT id FROM branches WHERE business_id=? AND active=1 ORDER BY is_head DESC, code', biz.id);
    if (!br) throw C.denied('Your branch has been deactivated. Ask the owner.');
    X.startSession(db, res, { userId: u.id, branchId: br.id }, opts.secure);
    X.audit(db, { bid: biz.id, branchId: br.id, user: u, byName: u.name }, 'Login', `${u.name} (${u.role}) signed in`);
  });
  open('post', '/auth/platform', async (req, res) => {
    limit(req); const a = db.get('SELECT * FROM platform_admins WHERE username=?', v.str(req.body.username, 'Username')); await verify('platform_admins', a, String(req.body.password || '')); X.startSession(db, res, { adminId: a.id }, opts.secure);
  });
  open('post', '/auth/logout', (req, res) => { const c = X.loadContext(db, req); if (c) { if (c.user) X.audit(db, c, 'Logout', `${c.byName} signed out`); db.run('DELETE FROM sessions WHERE token_hash=?', c.token); } X.clearCookie(res); });
  open('get', '/auth/me', (req) => { const c = X.loadContext(db, req); return { kind: !c ? null : c.platform ? 'platform' : 'business' }; });

  route('post', '/auth/password', null, async (ctx, req) => {
    limit(req); const u = db.get('SELECT * FROM users WHERE id=?', ctx.user.id); await verify('users', u, String(req.body.current || '')).catch(e => { throw e.status === 401 ? bad('Your current password is not correct.') : e; });
    db.run('UPDATE users SET password_hash=? WHERE id=?', await C.hashPassword(v.password(req.body.password)), u.id); db.run('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', u.id, ctx.token); X.audit(db, ctx, 'Password changed', ctx.byName);
  }, { evenIfExpired: true });
  route('post', '/auth/branch', null, (ctx, req) => {
    if (ctx.user.branchId) throw C.denied('Your account works in one branch only.'); const b = X.own(db, ctx, 'branches', req.body.branchId, 'Branch'); if (!b.active) throw bad('That branch is not active.');
    db.run('UPDATE sessions SET branch_id=? WHERE token_hash=?', b.id, ctx.token); X.audit(db, { ...ctx, branchId: b.id }, 'Branch opened', b.name);
  }, { evenIfExpired: true });
};
