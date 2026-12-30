/* The link between the screens and the server. Business records live only in the server's database.
   This browser keeps nothing but display preferences and exchange rates. */
const db = { // preferences only, never business data
  async get(key, fallback) { try { const raw = localStorage.getItem('pos_pref:' + key); return raw === null ? fallback : JSON.parse(raw); } catch (e) { return fallback; } },
  async set(key, value) { try { if (value === null || value === undefined) localStorage.removeItem('pos_pref:' + key); else localStorage.setItem('pos_pref:' + key, JSON.stringify(value)); } catch (e) { /* private browsing: preferences are optional */ } }
};
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''));
const round2 = Pricing.round2;
// Bhutan dates (UTC+6), whatever this computer's clock zone is
const bt = (ms = Date.now()) => new Date(ms + 6 * 3600e3).toISOString();
const todayISO = () => bt().slice(0, 10), nowTime = () => bt().slice(11, 16), dayFrom = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

class ApiFail extends Error { constructor(message, status, data) { super(message); this.status = status; this.data = data || {}; } }
async function api(method, url, body) {
  let r, data = null;
  try { r = await fetch('/api/v1' + url, { method, headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}), credentials: 'same-origin' }); }
  catch (e) { throw new ApiFail("Can't reach the server. Check the connection, then try again.", 0); }
  try { data = await r.json(); } catch (e) { /* no body */ }
  if (r.ok) return data;
  if (r.status === 401 && S.session) { signedOut('You have been signed out. Please sign in again.'); }
  throw new ApiFail((data && data.error) || `The server gave an error (${r.status}).`, r.status, data);
}
// Runs one change on the server, then redraws from fresh data. Returns the answer, or false when it failed.
async function save(method, url, body, done) {
  try { const r = await api(method, url, body); await refresh(); if (S.modal) S.modal.error = ''; if (done) toast(typeof done === 'function' ? done(r) : done); else render(); return r === null ? true : r; }
  catch (e) { return failed(e); }
}
function failed(e) { if (!(e instanceof ApiFail)) console.error(e); if (S.modal) { S.modal.error = e.message; renderModal(); } else if (S.session || e.status !== 401) toast(e.message); return false; }

/* Data that a screen asks for when it opens (reports, histories). Shows loading and error states and refetches after a change. */
function remote(url) {
  const box = S.ui.remote = S.ui.remote || {}; let r = box[url];
  if (!r || r.stale) {
    r = box[url] = { data: r && r.data, loading: true };
    api('GET', url).then(d => { r.data = d; r.error = ''; }, e => { r.error = e.message; }).then(() => { r.loading = false; if (S.ui.remote === box && box[url] === r) S.modal && !S.modal.html ? 0 : render(); });
  }
  return r;
}
function withRemote(url, draw) {
  const r = remote(url);
  if (r.data !== undefined && r.data !== null) return draw(r.data);
  if (r.error) return `<div class="panel empty-state">${icon('alert', 24)}<p>${escapeHtml(r.error)}</p><button class="btn outline" onclick="staleRemote();render()">Try again</button></div>`;
  return `<div class="panel loading-state" role="status"><span class="spin"></span>Loading…</div>`;
}
function staleRemote() { const b = (S.ui && S.ui.remote) || {}; Object.values(b).forEach(r => { r.stale = true; }); }

/* ---------- Who may see and do what (the server checks again on every request) ---------- */
const SCREEN_MODULE = { menu: 'products' };
const has = (m) => !!(S.cur && S.cur.modules.includes(m));
function userCanAccess(emp, screen) {
  if (!emp) return false; if (screen === 'dashboard' || screen === 'receipt') return true;
  if (['users', 'subscription', 'renew'].includes(screen)) return isAdmin();
  const m = SCREEN_MODULE[screen] || screen; return has(m) && S.cur.perms.screens.includes(m);
}
const sees = (s) => !!S.session && userCanAccess(S.session.employee, s);
function isAdmin() { return !!(S.session && Catalog.full(S.session.employee.role)); }
function can(action) { return !!(S.cur && S.cur.perms.actions.includes(action)); }

/* ---------- Turns the server's answer into the shapes the screens use ---------- */
const mapSale = (s) => ({ ...s, tableNo: s.tableNo, discountTotal: s.discount, taxableAmount: s.taxable, taxAmount: s.tax, amountPaid: s.paid, creditAmount: s.credit, billAdjust: s.billAdjust, payments: (s.payments || []).filter(p => p.status !== 'Voided' || s.status === 'Voided').map(p => ({ ...p, changeGiven: p.cashReceived ? round2(p.cashReceived - p.amount) : 0 })), paymentMethod: !(s.payments || []).length ? '' : s.payments.length > 1 ? 'Split' : s.payments[0].method });
const mapPay = (p) => ({ ...p, invoiceId: p.refNo, txnId: p.saleId, charges: p.fee });
const mapCustomer = (c) => ({ ...c, totalSpent: c.spent, outstandingBalance: c.balance });
function adapt(b) {
  const head = b.branches.find(x => x.isHead) || b.branch, biz = b.business, name = (x) => x.isHead ? biz.name : `${biz.name} (${x.name})`;
  S.businessesIndex = b.branches.map(x => ({ businessId: x.id, parentId: x.isHead ? null : head.id, branchCode: x.code, branchName: x.name, name: name(x), address: x.address, phone: x.phone, ownerName: x.manager, active: x.active, type: biz.type }));
  const br = b.branch;
  return {
    business: { businessId: br.id, parentId: br.isHead ? null : head.id, branchName: br.name, loginId: biz.id, name: name(br), companyName: biz.name, type: biz.type, ownerName: biz.ownerName, phone: br.phone || biz.phone, email: biz.email, address: br.address || biz.address, gstNo: biz.gstNo, logo: biz.logo, baseCurrency: biz.baseCurrency, displayCurrency: biz.displayCurrency, isDemo: biz.isDemo },
    settings: biz.settings, pricing: biz.pricing, modules: b.modules, perms: b.perms, subscription: { ...b.subscription, activatedAt: b.subscription.startedAt }, plans: b.plans, taxrates: b.taxrates, promotions: b.promotions, modifierGroups: b.modifierGroups, staff: b.staff,
    products: b.products.map(p => ({ ...p, ownStock: p.stock, stock: p.available === null ? 0 : p.available, untracked: p.available === null })),
    customers: b.customers.map(mapCustomer), suppliers: b.suppliers.map(s => ({ ...s, amountPaid: s.paid, amountOutstanding: s.balance })), expenses: b.expenses.map(e => ({ ...e, paymentMethod: e.method })), users: b.users, transactions: b.transactions.map(mapSale), payments: b.payments.map(mapPay),
    inventory: b.inventory, orders: b.orders.map(o => ({ ...o, table: o.tableName || '' })), tables: b.tables, heldOrders: b.heldOrders.map(h => ({ ...h.data, id: h.id, label: h.label, cart: (h.data && h.data.cart) || [] })), auditLogs: b.auditLogs.map(l => ({ ...l, by: l.byName })), shift: b.shift
  };
}
async function loadTenant() {
  const b = await api('GET', '/bootstrap'); S.cur = adapt(b); S.session = { businessId: S.cur.business.businessId, employee: { ...b.me, password: true } };
  if (S.viewFor !== S.cur.business.loginId) { S.view = has('orders') || has('appointments') ? { products: 'table', pos: 'grid' } : { products: 'table', pos: 'table' }; S.viewFor = S.cur.business.loginId; }
}
async function refresh() { if (!S.session) return; const b = await api('GET', '/bootstrap'); S.cur = adapt(b); S.session.employee = { ...b.me, password: true }; S.session.businessId = S.cur.business.businessId; staleRemote(); }
function signedOut(message) { S.session = null; S.cur = null; S.viewFor = null; S.modal = null; S.posDraft = null; S.screen = 'company-login'; S.ui = {}; history.replaceState(null, '', '#login'); render(); if (message) toast(message); }

/* ---------- Small helpers shared by the module screens ---------- */
const prod = (id) => S.cur.products.find(p => p.id === id);
const childrenOf = (id) => S.cur.products.filter(p => p.parentId === id && p.active);
const keepsStock = (p) => p.active && p.kind !== 'service' && p.tracking !== 'none' && !p.packProductId && !p.hasVariants && !(p.recipe || []).length;
const stockText = (p) => p.untracked ? (p.kind === 'service' ? 'Service' : 'Not counted') : `${p.stock} ${p.unit || ''}`.trim();
const isLow = (p) => keepsStock(p) && p.stock <= Number(p.minStock || 0) && (Number(p.minStock) > 0 || p.stock <= 0);
const nuFmt = (n) => (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const table = (heads, rows, empty, id = '') => `<div class="table-wrap" ${id ? `id="${id}"` : ''}><table><thead><tr>${heads.map(h => h.startsWith('#') ? `<th class="num">${h.slice(1)}</th>` : `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${heads.length}" class="empty-state">${empty}</td></tr>`}${rows.length && id ? noMatchRow(heads.length) : ''}</tbody></table></div>`;
const tabs = (list, key, def) => { const on = S.ui[key] || def; return `<div class="tabs">${list.map(([k, l]) => `<button class="${on === k ? 'on' : ''}" onclick="S.ui.${key}='${k}';render()">${l}</button>`).join('')}</div>`; };
const options = (list, sel, none) => (none === undefined ? '' : `<option value="">${escapeHtml(none)}</option>`) + list.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${escapeHtml(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${escapeHtml(l)}</option>`; }).join('');
const customerOptions = () => S.cur.customers.filter(c => c.active !== false).map(c => [c.id, c.name + (c.phone ? ' · ' + c.phone : '')]);
const staffOptions = (...roles) => { const l = S.cur.staff.filter(s => !roles.length || roles.includes(s.role)); return (l.length ? l : S.cur.staff).map(s => [s.id, `${s.name} (${s.role})`]); };
// Product boxes: type or scan; the list shows matches
const pickable = (f) => S.cur.products.filter(p => p.active && !p.hasVariants && (!f || f(p)));
const pickLabel = (p) => p.name + (p.barcode ? ' · ' + p.barcode : '');
function findPick(text, f) { const q = String(text || '').trim().toLowerCase(); if (!q) return null; const l = pickable(f); return l.find(p => pickLabel(p).toLowerCase() === q || String(p.barcode || '').toLowerCase() === q || String(p.sku || '').toLowerCase() === q) || l.find(p => p.name.toLowerCase() === q) || (l.filter(p => pickLabel(p).toLowerCase().includes(q)).length === 1 ? l.find(p => pickLabel(p).toLowerCase().includes(q)) : null); }
const pickList = (id, f) => `<datalist id="${id}">${pickable(f).slice(0, 2000).map(p => `<option value="${escapeHtml(pickLabel(p))}">`).join('')}</datalist>`;
const csvCell = (x) => { let s = String(x ?? ''); if (/^[=+@\t\r]|^-(?![\d.]+$)/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }; // a leading = + @ would run as a formula in Excel
const toCsv = (heads, rows) => '\ufeff' + [heads, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
const when = (iso) => { const d = bt(Date.parse(iso)); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`; };
