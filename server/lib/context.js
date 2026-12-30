// Who is asking, for which business and branch, and what they may do.
const C = require('./core'), Catalog = require('../../shared/catalog');
const COOKIE = 'pos_session', HOURS = 12;

const readCookie = (req) => { const m = String(req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '=')); return m ? m.slice(COOKIE.length + 1) : ''; };
function startSession(db, res, { userId = null, adminId = null, branchId = null }, secure) {
  const token = C.newToken(), expires = new Date(Date.now() + HOURS * 3600e3);
  db.run('DELETE FROM sessions WHERE expires_at < ?', C.now());
  db.insert('sessions', { token_hash: C.sha(token), user_id: userId, platform_admin_id: adminId, branch_id: branchId, created_at: C.now(), expires_at: expires.toISOString() });
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Expires=${expires.toUTCString()}${secure ? '; Secure' : ''}`);
}
const clearCookie = (res) => res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);

function subscriptionOf(db, bid) {
  const s = C.out(db.get('SELECT * FROM subscriptions WHERE business_id=?', bid)); if (!s) return null;
  if (['Active', 'Trial'].includes(s.status) && s.expiresAt && s.expiresAt < C.now()) s.status = 'Expired';
  s.allowed = ['Active', 'Trial'].includes(s.status);
  s.planModules = s.modules || C.out(db.get('SELECT * FROM plans WHERE name=?', s.plan)).modules;
  return s;
}
function loadContext(db, req) {
  const token = readCookie(req); if (!token) return null;
  const s = db.get('SELECT * FROM sessions WHERE token_hash=? AND expires_at>?', C.sha(token), C.now()); if (!s) return null;
  if (s.platform_admin_id) return { platform: s.platform_admin_id, token: s.token_hash };
  const user = C.out(db.get('SELECT * FROM users WHERE id=? AND active=1', s.user_id)); if (!user) return null;
  const branch = C.out(db.get('SELECT * FROM branches WHERE id=? AND business_id=? AND active=1', s.branch_id, user.businessId)); if (!branch) return null;
  if (user.branchId && user.branchId !== branch.id) return null;
  const biz = C.out(db.get('SELECT * FROM businesses WHERE id=?', user.businessId)), sub = subscriptionOf(db, biz.id);
  const modules = Catalog.modulesFor(biz.type, biz.settings, sub && sub.planModules), perms = Catalog.permsOf(user);
  return makeCtx({ token: s.token_hash, bid: biz.id, branchId: branch.id, branch, biz, user, sub, modules, perms });
}
function makeCtx(c) {
  c.isAdmin = Catalog.full(c.user.role); c.byName = c.user.name || c.user.username;
  c.sees = (screen) => c.modules.includes(screen) && c.perms.screens.includes(screen);
  c.can = (action) => c.perms.actions.includes(action);
  return c;
}
// Finds a row that belongs to this business. Another business's id gets the same answer as an id that doesn't exist.
function own(db, ctx, table, rid, label = 'Record') {
  const r = typeof rid === 'string' && rid ? db.get(`SELECT * FROM ${table} WHERE id=? AND business_id=?`, rid, ctx.bid) : null;
  if (!r) throw C.notFound(`${label} not found.`); return r;
}
function ownHere(db, ctx, table, rid, label) { const r = own(db, ctx, table, rid, label); if (r.branch_id !== ctx.branchId) throw C.notFound(`${label} not found in this branch.`); return r; }
function audit(db, ctx, action, detail = '') {
  db.insert('audit_logs', { id: C.id('log'), business_id: ctx.bid, branch_id: ctx.branchId, user_id: ctx.user.id, by_name: ctx.byName, action, detail: String(detail).slice(0, 500), at: C.now() });
}
const openShift = (db, ctx) => db.get('SELECT * FROM shifts WHERE branch_id=? AND user_id=? AND closed_at IS NULL', ctx.branchId, ctx.user.id);
module.exports = { startSession, clearCookie, loadContext, makeCtx, subscriptionOf, own, ownHere, audit, openShift };
