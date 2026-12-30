/* ============================================================
   POS SYSTEM — Multi-tenant POS + GST SaaS Prototype
   Single-file vanilla JS app. Persists via window.storage.
   NOTE: this is a browser-only prototype. "Multi-tenant" is
   simulated by namespacing every record with a business_id;
   there is no real server, so isolation is enforced by key
   scoping rather than a network boundary. Passwords are stored
   in plain text in this storage layer — fine for a prototype,
   never do this in production.
   ============================================================ */

const DB_SHARED = false; // single-browser demo; flip to true for a shared multi-user demo

const db = {
  async get(key, fallback) {
    // First use the ChatGPT/browser host storage when available.
    try {
      if (window.storage && typeof window.storage.get === 'function') {
        const r = await window.storage.get(key, DB_SHARED);
        if (r && r.value !== undefined && r.value !== null) return JSON.parse(r.value);
      }
    } catch (e) { console.warn('host storage read failed; using browser storage', e); }

    // Fallback for normal Chrome/Edge/Firefox opened from VS Code or file://.
    try {
      const raw = window.localStorage.getItem('nimbus_pos:' + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) { return fallback; }
  },
  async set(key, value) {
    const serialized = JSON.stringify(value);
    try {
      if (window.storage && typeof window.storage.set === 'function') {
        await window.storage.set(key, serialized, DB_SHARED);
      }
    } catch (e) { console.warn('host storage write failed; using browser storage', e); }

    try {
      const storageKey = 'nimbus_pos:' + key;
      if (value === null || value === undefined) window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, serialized);
    } catch (e) { console.error('browser storage set failed', key, e); }
  }
};

const uid = (p = '') => p + Math.random().toString(36).slice(2, 9);
const pad = (n, l = 4) => String(n).padStart(l, '0');
/* ============================================================
   CURRENCY — every world currency, live exchange rates
   Amounts are stored in the business's BASE currency (the one it prices in,
   chosen at registration). Screens/receipts can DISPLAY any other currency,
   converted with live rates (open.er-api.com, cached 12h; offline estimate fallback).
   ============================================================ */
const FX_FALLBACK = { USD:1, BTN:83.5, INR:83.5, EUR:0.92, GBP:0.79, JPY:150, CNY:7.2, AUD:1.52, CAD:1.37, CHF:0.88, SGD:1.34, HKD:7.8, NZD:1.66, KRW:1350, THB:35.5, MYR:4.7, IDR:15700, PHP:56, VND:25000, LKR:300, NPR:133, BDT:110, PKR:278, MVR:15.4, AED:3.67, SAR:3.75, QAR:3.64, KWD:0.31, TRY:32, RUB:92, ZAR:18.5, NGN:1500, KES:130, EGP:48, BRL:5.1, MXN:17, ARS:900, SEK:10.6, NOK:10.7, DKK:6.9 };
const FX = { rates: null, updatedAt: null, source: 'built-in estimate', live: false };
const FX_URL = 'https://open.er-api.com/v6/latest/USD';
const _fxDigits = {};
function fxRates() { return FX.rates || FX_FALLBACK; }
function currencyCodes() { return Object.keys(fxRates()).filter(c => /^[A-Z]{3}$/.test(c)).sort(); }
function currencyName(c) { try { return new Intl.DisplayNames(['en'], { type: 'currency' }).of(c) || c; } catch (e) { return c; } }
const _symCache = {};
function currencySymbol(c) {
  if (_symCache[c]) return _symCache[c];
  let sym = c;
  try { const part = new Intl.NumberFormat('en', { style: 'currency', currency: c, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find(x => x.type === 'currency'); if (part) sym = part.value; } catch (e) {}
  if (c === 'BTN') sym = 'Nu.';
  return (_symCache[c] = sym);
}
// Searchable currency picker: full name + symbol + code. Search by any of them.
function currencyPicker(id, selected, opts = {}) {
  const items = currencyCodes().map(c => {
    const nm = currencyName(c), sy = currencySymbol(c);
    return `<div class="cur-item ${c === selected ? 'sel' : ''}" data-q="${escapeHtml((c + ' ' + nm + ' ' + sy).toLowerCase())}" onclick="pickCur('${id}','${c}')"><span class="sym">${escapeHtml(sy)}</span><span class="nm"><b>${c}</b> ${escapeHtml(nm)}</span></div>`;
  }).join('');
  return `<div class="cur-picker ${opts.compact ? 'compact' : ''} ${opts.right ? 'right' : ''}" id="cp-${id}" data-handler="${opts.handler || ''}">
    ${opts.name ? `<input type="hidden" name="${opts.name}" value="${selected}">` : ''}
    <button type="button" class="cur-btn" onclick="toggleCurPicker('${id}')" title="${escapeHtml(currencyName(selected))}">
      <span class="sym">${escapeHtml(currencySymbol(selected))}</span>
      <span class="nm">${opts.compact ? `<b>${selected}</b>` : `<b>${selected}</b> — ${escapeHtml(currencyName(selected))}`}</span><span class="car">▾</span>
    </button>
    <div class="cur-pop">
      <input class="cur-search" type="text" placeholder="Search by name, code or symbol…" oninput="filterCur('${id}',this.value)" onkeydown="if(event.key==='Enter')event.preventDefault()" autocomplete="off">
      <div class="cur-list">${items}<div class="cur-empty" style="display:none;">No currency found.</div></div>
    </div>
  </div>`;
}
function toggleCurPicker(id) {
  const el = document.getElementById('cp-' + id); if (!el) return;
  const open = !el.classList.contains('open');
  document.querySelectorAll('.cur-picker.open').forEach(x => x.classList.remove('open'));
  if (open) { el.classList.add('open'); const i = el.querySelector('.cur-search'); i.value = ''; filterCur(id, ''); setTimeout(() => { i.focus(); const sel = el.querySelector('.cur-item.sel'); if (sel) sel.scrollIntoView({ block: 'center' }); }, 20); }
}
function filterCur(id, q) {
  const el = document.getElementById('cp-' + id); if (!el) return;
  q = q.trim().toLowerCase(); let n = 0;
  el.querySelectorAll('.cur-item').forEach(it => { const show = !q || it.dataset.q.includes(q); it.style.display = show ? '' : 'none'; if (show) n++; });
  el.querySelector('.cur-empty').style.display = n ? 'none' : '';
}
function pickCur(id, code) {
  const el = document.getElementById('cp-' + id); if (!el) return;
  const h = el.querySelector('input[type=hidden]'); if (h) h.value = code;
  el.classList.remove('open');
  const handler = el.dataset.handler;
  if (handler && typeof window[handler] === 'function') window[handler](code);
  else { // form use: just update the label
    el.querySelector('.cur-btn .sym').textContent = currencySymbol(code);
    el.querySelector('.cur-btn .nm').innerHTML = `<b>${code}</b> — ${escapeHtml(currencyName(code))}`;
    el.querySelectorAll('.cur-item').forEach(x => x.classList.toggle('sel', x.querySelector('b').textContent === code));
  }
}
document.addEventListener('click', (e) => { if (!e.target.closest('.cur-picker')) document.querySelectorAll('.cur-picker.open').forEach(x => x.classList.remove('open')); });
function baseCur() { return (S.cur && S.cur.business && S.cur.business.baseCurrency) || 'BTN'; }
function dispCur() { return (S.cur && S.cur.business && S.cur.business.displayCurrency) || baseCur(); }
function fxRate(from, to) { const r = fxRates(); return (r[from] && r[to]) ? r[to] / r[from] : 1; }
function fxFactor() { return fxRate(baseCur(), dispCur()); }
function curDigits(c) {
  if (_fxDigits[c] !== undefined) return _fxDigits[c];
  let d = 2; try { d = new Intl.NumberFormat('en', { style: 'currency', currency: c }).resolvedOptions().maximumFractionDigits; } catch (e) {}
  return (_fxDigits[c] = d);
}
// number only (converted to the display currency) — used on receipts
const amt = (n) => { const d = curDigits(dispCur()); return ((Number(n) || 0) * fxFactor()).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); };
// full formatted amount with symbol
const money = (n) => {
  const c = dispCur(), v = (Number(n) || 0) * fxFactor();
  if (c === 'BTN') return 'Nu. ' + v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: c, currencyDisplay: 'narrowSymbol' }).format(v); }
  catch (e) { return c + ' ' + amt(n); }
};
// platform subscription prices are always quoted in Ngultrum
const moneyNu = (n) => 'Nu. ' + (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
async function fetchRates() {
  try {
    const r = await fetch(FX_URL, { cache: 'no-store' });
    const j = await r.json();
    if (j && j.result === 'success' && j.rates && j.rates.USD) {
      FX.rates = j.rates; FX.updatedAt = new Date().toISOString(); FX.source = 'open.er-api.com'; FX.live = true;
      await db.set('fx:rates', { rates: FX.rates, updatedAt: FX.updatedAt, source: FX.source });
      return true;
    }
  } catch (e) { console.warn('exchange-rate fetch failed', e); }
  return false;
}
async function loadRates(force) {
  const cached = await db.get('fx:rates', null);
  if (cached && cached.rates) { FX.rates = cached.rates; FX.updatedAt = cached.updatedAt; FX.source = cached.source; FX.live = true; }
  const stale = !cached || (Date.now() - new Date(cached.updatedAt).getTime() > 12 * 3600 * 1000);
  if (force || stale) return fetchRates();
  return false;
}
async function refreshRatesNow() {
  toast('Fetching latest exchange rates…');
  const ok = await fetchRates();
  render(); toast(ok ? 'Exchange rates updated.' : 'Could not reach the exchange-rate service — still using the last saved rates.');
}
async function setDisplayCurrency(code) {
  S.cur.business.displayCurrency = code; await saveBusinessesIndex(); render();
  toast(code === baseCur() ? `Showing amounts in ${code}.` : `Showing amounts in ${code} at 1 ${baseCur()} = ${fxRate(baseCur(), code).toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${code}.`);
}
async function setBaseCurrency(code) {
  if (!confirm(`Change the currency you PRICE in to ${code}?\n\nExisting prices and past sales are NOT converted — they will simply be read as ${code}. Only do this if your prices are already in ${code}.`)) { render(); return; }
  S.cur.business.baseCurrency = code; S.cur.business.displayCurrency = code;
  await saveBusinessesIndex(); render(); toast(`Pricing currency set to ${code}.`);
}
const todayISO = () => new Date().toISOString().slice(0, 10);
const nowTime = () => new Date().toTimeString().slice(0, 5);
const fmtDate = (iso) => { const d = new Date(iso); return d.toLocaleDateString('en-GB'); };
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const PLANS = {
  Starter:      { price: 800,  features: ['POS + basic inventory', '1 employee account', 'Manual product entry', 'Basic sales summary'] },
  Professional: { price: 2200, features: ['Everything in Starter', 'GST reports & filters', 'Excel import/export', 'Up to 10 employees', 'Customer & supplier management'] },
  Enterprise:   { price: 4500, features: ['Everything in Professional', 'Unlimited employees', 'Advanced permissions', 'Priority support', 'Future integrations'] }
};

const ROLES = ['Admin', 'Manager', 'Cashier', 'Accountant', 'Inventory Officer', 'Storekeeper', 'Waiter', 'Kitchen Staff'];

// Role -> screens allowed. Admin implicitly has everything. Checked both in the sidebar (hide)
// and in go() (redirect) so it's not just a hidden-button illusion.
const ROLE_SCREENS = {
  Admin: null, // null = full access
  Manager: ['dashboard','pos','orders','products','menu','purchases','inventory','invoices','customers','suppliers','expenses','gst','reports'],
  Cashier: ['dashboard','pos','orders','invoices','customers'],
  Accountant: ['dashboard','expenses','gst','reports','payments','invoices'],
  'Inventory Officer': ['dashboard','products','menu','purchases','inventory'],
  Storekeeper: ['dashboard','products','menu','purchases','inventory'],
  Waiter: ['dashboard','orders','pos'],
  'Kitchen Staff': ['dashboard','orders']
};
function roleCanAccess(role, screen) { return userCanAccess({ role }, screen); }

/* ---- Per-employee privileges ----
   Every employee has a Role (a starting template) plus optional custom privileges chosen by the
   admin: which SCREENS they can open and which ACTIONS they can perform. Admin always has everything. */
const SCREEN_GROUPS = [
  { id: 'pos',       label: 'POS / Billing',            keys: ['pos'] },
  { id: 'orders',    label: 'Kitchen Orders',           keys: ['orders'],               only: 'Restaurant' },
  { id: 'products',  label: 'Products / Menu items',    keys: ['products', 'menu'] },
  { id: 'purchases', label: 'Purchases',                keys: ['purchases'],            only: 'Grocery' },
  { id: 'inventory', label: 'Inventory / Stock',        keys: ['inventory'] },
  { id: 'invoices',  label: 'Invoices',                 keys: ['invoices'] },
  { id: 'payments',  label: 'Payment reports',          keys: ['payments'] },
  { id: 'customers', label: 'Customers',                keys: ['customers'] },
  { id: 'suppliers', label: 'Suppliers',                keys: ['suppliers'] },
  { id: 'expenses',  label: 'Expenses',                 keys: ['expenses'] },
  { id: 'gst',       label: 'GST / Tax reports',        keys: ['gst'] },
  { id: 'reports',   label: 'Sales reports',            keys: ['reports'] },
  { id: 'settings',  label: 'Tax, currency & backup settings', keys: ['settings'] },
  { id: 'audit',     label: 'Audit log',                keys: ['audit'] },
];
const ACTIONS = [
  { k: 'discount',     label: 'Give discounts at the POS' },
  { k: 'void',         label: 'Void / cancel completed sales' },
  { k: 'editProducts', label: 'Add / edit products & prices' },
  { k: 'export',       label: 'Export / import data (CSV, Excel)' },
];
const ROLE_ACTION_DEFAULTS = {
  Manager: ['discount', 'void', 'editProducts', 'export'], Cashier: ['discount'], Accountant: ['export'],
  'Inventory Officer': ['editProducts', 'export'], Storekeeper: ['editProducts'], Waiter: [], 'Kitchen Staff': []
};
function groupsFor(type) { return SCREEN_GROUPS.filter(g => !g.only || g.only === type); }
function roleTemplate(role, type) {
  if (role === 'Admin') return { screens: groupsFor(type).map(g => g.id), actions: ACTIONS.map(a => a.k) };
  const allowed = ROLE_SCREENS[role] || [];
  return { screens: groupsFor(type).filter(g => g.keys.some(k => allowed.includes(k))).map(g => g.id), actions: ROLE_ACTION_DEFAULTS[role] || [] };
}
// Effective privileges of a user record (custom perms win; older accounts fall back to their role)
function effectivePerms(u, type) {
  if (u.role === 'Admin') return roleTemplate('Admin', type);
  if (u.perms && Array.isArray(u.perms.screens)) return { screens: groupsFor(type).filter(g => g.keys.some(k => u.perms.screens.includes(k))).map(g => g.id), actions: u.perms.actions || [] };
  const t = roleTemplate(u.role, type); return { screens: t.screens, actions: ACTIONS.map(a => a.k) }; // legacy accounts: unchanged behaviour
}
function userCanAccess(emp, screen) {
  if (!emp) return false;
  if (!planAllowsScreen(screen)) return false; // function switched off for this plan by the platform admin
  if (emp.role === 'Admin') return true;
  if (screen === 'dashboard' || screen === 'receipt') return true;
  if (screen === 'users' || screen === 'subscription' || screen === 'renew') return false;
  const list = (emp.perms && Array.isArray(emp.perms.screens)) ? emp.perms.screens : (ROLE_SCREENS[emp.role] || []);
  return list.includes(screen);
}
function isAdmin() { return !!(S.session && S.session.employee && S.session.employee.role === 'Admin'); }
function can(action) {
  const e = S.session && S.session.employee; if (!e) return false;
  if (e.role === 'Admin') return true;
  if (e.perms && Array.isArray(e.perms.actions)) return e.perms.actions.includes(action);
  return true; // legacy accounts keep what they had
}
function denied(what) { toast(`You don't have permission to ${what}. Ask your administrator.`); }

const KITCHEN_STATUSES = ['New', 'Accepted', 'Preparing', 'Ready', 'Served', 'Cancelled'];
// Payment methods. Mobile wallets are the everyday Bhutan options; each takes a transaction/reference ID.
const MOBILE_WALLETS = ['mBoB', 'mPay', 'DK Bank', 'TPay', 'Other wallet'];
const PAYMENT_METHOD_TYPES = ['Cash', 'Card', ...MOBILE_WALLETS, 'Bank', 'Credit'];
const isMobileWallet = (m) => MOBILE_WALLETS.includes(m);
const BHUTAN_BANKS = ['Bank of Bhutan', 'Bhutan National Bank', 'Bhutan Development Bank', 'Druk PNB Bank', 'T Bank', 'DK Bank'];
// Every per-company collection (used by backup & restore)
const TENANT_COLLECTIONS = ['subscription', 'taxrates', 'users', 'products', 'inventory', 'customers', 'suppliers', 'expenses', 'transactions', 'counters', 'payments', 'orders', 'auditLogs', 'heldOrders', 'pricing'];

/* ---------------- Language (English / Dzongkha) ----------------
   Dzongkha labels are a best-effort first draft — have a native Dzongkha speaker review/edit
   them before a client presentation. Anything not listed here simply stays in English.
   Lower-confidence terms are shown as "Dzongkha · English" so the meaning is never lost. */
const I18N = { dz: {
  'Dashboard': 'གཙོ་ངོས། · Dashboard', 'POS': 'ཚོང་འབྲེལ། · POS', 'Kitchen Orders': 'ཐབ་ཚང་། · Kitchen',
  'Menu': 'ཟས་ཐོ།', 'Products': 'ཐོན་རྫས།', 'Purchases': 'ཉོ་ཚོང་། · Purchases', 'Inventory': 'གསོག་འཇོག · Inventory',
  'Invoices': 'རྩིས་ཐོ། · Invoices', 'Payments': 'དངུལ་སྤྲོད། · Payments', 'Customers': 'ཉོ་མི།',
  'Suppliers': 'ཚོང་སྤྲོད་པ། · Suppliers', 'Expenses': 'འགྲོ་སྐྱོད།', 'GST / Tax': 'ཁྲལ། · GST / Tax',
  'Reports': 'སྙན་ཞུ།', 'Users': 'ལག་ལེན་པ། · Users', 'Audit Log': 'Audit Log', 'Subscription': 'Subscription',
  'Settings': 'སྒྲིག་བཀོད། · Settings', 'Log out': 'ཕྱིར་ཐོན། · Log out',
  'Point of Sale': 'ཚོང་འབྲེལ། · Point of Sale', 'Users & Roles': 'ལག་ལེན་པ། · Users & Roles',
  'Sales Reports': 'ཚོང་སྙན་ཞུ། · Sales Reports', 'Tax Settings': 'ཁྲལ་སྒྲིག་བཀོད། · Tax Settings',
  "Today's Sales": 'དེ་རིང་གི་ཚོང་འབྲེལ། · Today\'s Sales', "Today's Orders": "Today's Orders",
  'Billing': 'རྩིས་ཐོ། · Billing', 'Subtotal': 'ཡོངས་བསྡོམས་ཆུང་། · Subtotal', 'Discount': 'རིན་ཕབ། · Discount',
  'Grand total': 'བསྡོམས། · Grand total', 'Price': 'རིན་ཐང་།', 'Cash': 'ཕྱག་དངུལ།', 'Customer': 'ཉོ་མི།',
  'Payments ': 'དངུལ་སྤྲོད། · Payments', 'Complete sale': 'Complete sale'
} };
function t(key) { return key; }
function langToggleHTML() { return ''; } // language switch removed — English only
async function setLang(l) { S.lang = l; await db.set('pref:lang', l); render(); }


// Customer types differ by business — grocery stores deal in wholesale/retail/institutional
// buyers, while restaurants & cafés deal in dine-in/delivery patrons instead.
const CUSTOMER_TYPES = {
  Grocery: ['Walk-in', 'Regular Customer', 'VIP Customer', 'Corporate Customer', 'Wholesale Customer', 'Retail Customer', 'Credit Customer', 'Government/Institutional Customer', 'Online Customer'],
  Restaurant: ['Walk-in', 'Regular Customer', 'VIP Customer', 'Corporate Customer', 'Credit Customer', 'Government/Institutional Customer', 'Online Customer', 'Delivery Customer']
};
function customerTypesFor(business) {
  return CUSTOMER_TYPES[(business && business.type) || 'Grocery'] || CUSTOMER_TYPES.Grocery;
}

/* ---------------- Global in-memory state ---------------- */
const S = {
  lang: 'en',
  screen: 'landing',
  businessesIndex: [],   // [{businessId, name, type, ownerName, password, gstNo, phone, email, address}]
  session: null,         // { businessId, employee: {username, role, name} }
  cur: null,             // loaded tenant bundle when logged into a company
  ui: {},                // scratch state for the active screen (cart, filters, modal, etc.)
  toastMsg: null,
  view: { products: 'grid', pos: 'grid' }   // grid | table
};

function toast(msg) {
  S.toastMsg = msg;
  render();
  setTimeout(() => { S.toastMsg = null; renderToastOnly(); }, 2600);
}
function renderToastOnly() {
  const el = document.getElementById('toast-slot');
  if (el) el.outerHTML = toastHTML();
}
function toastHTML() {
  return `<div id="toast-slot">${S.toastMsg ? `<div class="toast">${escapeHtml(S.toastMsg)}</div>` : ''}</div>`;
}

function go(screen, uiPatch = {}) {
  if (S.session && !userCanAccess(S.session.employee, screen)) {
    S.screen = 'dashboard'; S.ui = {};
    render();
    toast('You do not have access to that screen. Ask your administrator.');
    return;
  }
  S.screen = screen;
  S.ui = { ...uiPatch };
  render();
}

/* ---------------- Demo/presentation companies ----------------
   Two ready-to-log-in companies for demoing to the client:
   "Pema Store" (Grocery) and "Test Restaurant" (Restaurant & Café).
   Company login AND admin employee login both use password 1234.
   Created once (skipped if a company with that name already exists),
   with an active subscription and a full set of sample customers
   covering every customer type. All figures are placeholder/demo data. */
async function ensureDemoBusinesses() {
  const DEMO_SEED_VERSION = 'v8-features-history';
  const demos = [
    { name: 'Pema Store', type: 'Grocery', ownerName: 'Pema Yangzom', phone: '+975 17123450', email: 'pemastore.bt@gmail.com', address: 'Changzamtok, Thimphu', gstNo: 'GST-100223344' },
    { name: 'Test Restaurant', type: 'Restaurant', ownerName: 'Sonam Dorji', phone: '+975 17998877', email: 'testrestaurant.bt@gmail.com', address: 'Norzin Lam, Thimphu', gstNo: 'GST-100556677' },
    { name: 'Norbu General Store', type: 'Grocery', ownerName: 'Norbu Wangdi', phone: '+975 17887766', email: 'norbugeneralstore.bt@gmail.com', address: 'Olakha, Thimphu', gstNo: 'GST-100998877' },
    { name: 'Menjong Kitchen', type: 'Restaurant', ownerName: 'Deki Choden', phone: '+975 17776655', email: 'menjongkitchen.bt@gmail.com', address: 'Chubachu, Thimphu', gstNo: 'GST-100887766' }
  ];
  let indexChanged = false;
  for (const d of demos) {
    const old = S.businessesIndex.find(b => b.name.toLowerCase() === d.name.toLowerCase());

    // If an old/empty copy exists from before seeding existed, or from an older seed
    // version, drop it from the index and create a brand-new company in its place
    // (fresh businessId, so old storage keys are simply orphaned, not touched).
    if (old && old.demoSeed === DEMO_SEED_VERSION) continue; // already a fresh, fully-seeded copy — leave as-is
    if (old) {
      S.businessesIndex = S.businessesIndex.filter(b => b !== old);
      indexChanged = true;
    }

    const businessId = 'BIZ-' + d.name.replace(/[^A-Za-z]/g, '').slice(0, 4).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
    const biz = {
      businessId, name: d.name, type: d.type, ownerName: d.ownerName,
      phone: d.phone, email: d.email, address: d.address, gstNo: d.gstNo,
      password: '1234', demoSeed: DEMO_SEED_VERSION, createdAt: new Date(Date.now() - 90 * 86400000).toISOString()
    };
    S.businessesIndex.push(biz);
    indexChanged = true;

    const startedAt = new Date(Date.now() - 60 * 86400000);
    const lastRenewedAt = new Date(Date.now() - 30 * 86400000);
    const expiresAt = new Date(Date.now() + 30 * 86400000);
    const sub = {
      plan: 'Professional', status: 'Active',
      activatedAt: startedAt.toISOString(), startedAt: startedAt.toISOString(), expiresAt: expiresAt.toISOString(),
      history: [
        { event: `Subscribed to Professional`, at: startedAt.toISOString(), amount: PLANS.Professional.price },
        { event: `Renewed 30 days`, at: lastRenewedAt.toISOString(), amount: PLANS.Professional.price }
      ]
    };
    await db.set(`biz:${businessId}:subscription`, sub);
    const gstTaxId = uid('tax_');
    await db.set(`biz:${businessId}:taxrates`, [
      { id: gstTaxId, name: 'GST Standard', rate: 5, mode: 'exclusive', active: true, isDefault: true, effectiveDate: todayISO() },
      { id: uid('tax_'), name: 'GST Zero-rated', rate: 0, mode: 'exclusive', active: true, isDefault: false, effectiveDate: todayISO() }
    ]);
    await db.set(`biz:${businessId}:users`, [
      { username: 'admin', password: '1234', role: 'Admin', name: d.ownerName, active: true },
      { username: 'manager1', password: '1234', role: 'Manager', name: 'Sample Manager', active: true },
      { username: 'cashier1', password: '1234', role: 'Cashier', name: 'Sample Cashier', active: true },
      { username: 'accountant1', password: '1234', role: 'Accountant', name: 'Sample Accountant', active: true },
      { username: 'inventoryofficer1', password: '1234', role: 'Inventory Officer', name: 'Sample Inventory Officer', active: true },
      { username: 'storekeeper1', password: '1234', role: 'Storekeeper', name: 'Sample Storekeeper', active: true },
      { username: 'waiter1', password: '1234', role: 'Waiter', name: 'Sample Waiter', active: true },
      { username: 'kitchenstaff1', password: '1234', role: 'Kitchen Staff', name: 'Sample Kitchen Staff', active: true }
    ]);
    const seededCustomers = demoCustomersFor(d.type);
    await db.set(`biz:${businessId}:customers`, seededCustomers);
    const seededProducts = demoProductsFor(d.type, gstTaxId);
    await db.set(`biz:${businessId}:products`, seededProducts);
    await db.set(`biz:${businessId}:inventory`, demoInventoryFor(seededProducts));
    await db.set(`biz:${businessId}:suppliers`, demoSuppliersFor(d.type));
    await db.set(`biz:${businessId}:expenses`, demoExpensesFor(d.type));
    const history = demoSalesHistory(d.type, seededProducts, 5, seededCustomers, businessId);
    await db.set(`biz:${businessId}:transactions`, history.transactions);
    await db.set(`biz:${businessId}:payments`, history.payments);
    await db.set(`biz:${businessId}:counters`, { invoice: history.lastInvoice });
    await db.set(`biz:${businessId}:pricing`, demoPricingFor(d.type));
  }
  if (indexChanged) await saveBusinessesIndex();
}
// Local barcode generator for seed data — mirrors generateProductBarcode()'s format
// but doesn't depend on S.cur (which isn't loaded yet at boot time).
function seedBarcode(used) {
  let code;
  do { code = '20' + String(Math.floor(100000000 + Math.random() * 900000000)); } while (used.has(code));
  used.add(code);
  return code;
}
function demoProductsFor(type, taxId) {
  const used = new Set();
  const mk = (o) => ({ id: uid('prod_'), taxId, manualGstRate: 5, active: true, purchasePrice: 0, barcode: seedBarcode(used), ...o });
  if (type === 'Grocery') {
    return [
      mk({ name: 'Basmati Rice 5kg', category: 'Staples', purchasePrice: 420, sellPrice: 480, unit: 'box', stock: 40, minStock: 10 }),
      mk({ name: 'Red Rice 5kg (local)', category: 'Staples', purchasePrice: 380, sellPrice: 440, unit: 'box', stock: 30, minStock: 8 }),
      mk({ name: 'Mustard Oil 1L', category: 'Cooking Oil', purchasePrice: 180, sellPrice: 210, unit: 'l', stock: 60, minStock: 15 }),
      mk({ name: 'Sunflower Oil 1L', category: 'Cooking Oil', purchasePrice: 165, sellPrice: 195, unit: 'l', stock: 55, minStock: 15 }),
      mk({ name: 'Sugar 1kg', category: 'Staples', purchasePrice: 55, sellPrice: 68, unit: 'kg', stock: 100, minStock: 20 }),
      mk({ name: 'Iodised Salt 1kg', category: 'Staples', purchasePrice: 18, sellPrice: 25, unit: 'kg', stock: 90, minStock: 20 }),
      mk({ name: 'Red Lentils (Masoor Dal) 1kg', category: 'Staples', purchasePrice: 95, sellPrice: 120, unit: 'kg', stock: 70, minStock: 15 }),
      mk({ name: 'Milk Powder 400g', category: 'Dairy', purchasePrice: 260, sellPrice: 310, unit: 'box', stock: 35, minStock: 10 }),
      mk({ name: 'Fresh Datse (Cheese) 250g', category: 'Dairy', purchasePrice: 90, sellPrice: 120, unit: 'pc', stock: 30, minStock: 8 }),
      mk({ name: 'Farm Eggs (tray of 30)', category: 'Dairy & Eggs', purchasePrice: 260, sellPrice: 300, unit: 'box', stock: 25, minStock: 8 }),
      mk({ name: 'Marie Biscuits (pack)', category: 'Snacks', purchasePrice: 20, sellPrice: 30, unit: 'pc', stock: 150, minStock: 30 }),
      mk({ name: 'Potato Chips (large)', category: 'Snacks', purchasePrice: 45, sellPrice: 65, unit: 'pc', stock: 80, minStock: 20 }),
      mk({ name: 'Bottled Water 1L', category: 'Beverages', purchasePrice: 12, sellPrice: 20, unit: 'pc', stock: 200, minStock: 40 }),
      mk({ name: 'Coca-Cola 600ml', category: 'Beverages', purchasePrice: 25, sellPrice: 35, unit: 'pc', stock: 120, minStock: 30 }),
      mk({ name: 'Red Label Tea 250g', category: 'Beverages', purchasePrice: 110, sellPrice: 135, unit: 'box', stock: 40, minStock: 10 }),
      mk({ name: 'Fresh Potatoes', category: 'Vegetables', purchasePrice: 25, sellPrice: 35, unit: 'kg', stock: 80, minStock: 20 }),
      mk({ name: 'Onions', category: 'Vegetables', purchasePrice: 30, sellPrice: 42, unit: 'kg', stock: 70, minStock: 20 }),
      mk({ name: 'Detergent Powder 1kg', category: 'Household', purchasePrice: 140, sellPrice: 170, unit: 'kg', stock: 45, minStock: 10 }),
      mk({ name: 'Dish Wash Bar', category: 'Household', purchasePrice: 15, sellPrice: 22, unit: 'pc', stock: 100, minStock: 20 }),
      mk({ name: 'Colgate Toothpaste 150g', category: 'Personal Care', purchasePrice: 60, sellPrice: 80, unit: 'pc', stock: 60, minStock: 15 })
    ];
  }
  return [
    mk({ name: 'Ema Datshi', category: 'Main Course', sellPrice: 180, unit: 'plate', stock: 999, minStock: 0 }),
    mk({ name: 'Kewa Datshi (Potato & Cheese)', category: 'Main Course', sellPrice: 170, unit: 'plate', stock: 999, minStock: 0 }),
    mk({ name: 'Shamu Datshi (Mushroom & Cheese)', category: 'Main Course', sellPrice: 190, unit: 'plate', stock: 999, minStock: 0 }),
    mk({ name: 'Phaksha Paa (Pork with Radish)', category: 'Main Course', sellPrice: 260, unit: 'plate', stock: 999, minStock: 0 }),
    mk({ name: 'Chicken Curry', category: 'Main Course', sellPrice: 250, unit: 'plate', stock: 999, minStock: 0 }),
    mk({ name: 'Red Rice (bowl)', category: 'Sides', sellPrice: 60, unit: 'plate', stock: 999, minStock: 0 }),
    mk({ name: 'Pork Momos (plate of 8)', category: 'Momos', sellPrice: 220, unit: 'plate', stock: 999, minStock: 0 }),
    mk({ name: 'Veg Momos (plate of 8)', category: 'Momos', sellPrice: 190, unit: 'plate', stock: 999, minStock: 0 }),
    mk({ name: 'Chicken Momos (plate of 8)', category: 'Momos', sellPrice: 210, unit: 'plate', stock: 999, minStock: 0 }),
    mk({ name: 'Fried Rice with Egg', category: 'Rice & Noodles', sellPrice: 200, unit: 'plate', stock: 999, minStock: 0 }),
    mk({ name: 'Chow Mein (Chicken)', category: 'Rice & Noodles', sellPrice: 210, unit: 'plate', stock: 999, minStock: 0 }),
    mk({ name: 'Thukpa (Noodle Soup)', category: 'Rice & Noodles', sellPrice: 160, unit: 'plate', stock: 999, minStock: 0 }),
    mk({ name: 'Suja (Butter Tea)', category: 'Beverages', sellPrice: 50, unit: 'pc', stock: 999, minStock: 0 }),
    mk({ name: 'Ngaja (Milk Tea)', category: 'Beverages', sellPrice: 40, unit: 'pc', stock: 999, minStock: 0 }),
    mk({ name: 'Fresh Lime Soda', category: 'Beverages', sellPrice: 70, unit: 'pc', stock: 999, minStock: 0 }),
    mk({ name: 'Mineral Water 600ml', category: 'Beverages', purchasePrice: 15, sellPrice: 30, unit: 'pc', stock: 60, minStock: 15 }),
    mk({ name: 'Coca-Cola 300ml', category: 'Beverages', purchasePrice: 20, sellPrice: 40, unit: 'pc', stock: 60, minStock: 15 }),
    mk({ name: 'Zow Shungo (Rice & Vegetable Mix)', category: 'Sides', sellPrice: 90, unit: 'plate', stock: 999, minStock: 0 }),
    mk({ name: 'Khapse (Fried Pastry, 6pc)', category: 'Desserts', sellPrice: 80, unit: 'plate', stock: 999, minStock: 0 })
  ];
}
function demoInventoryFor(products) {
  const now = Date.now();
  return products.slice(0, 10).map((p, i) => ({
    id: uid('mv_'), productId: p.id, type: 'Opening Stock',
    qty: Number(p.stock) || 0,
    note: 'Demo opening stock',
    at: new Date(now - (i + 1) * 86400000).toISOString()
  })).concat(products.slice(0, 4).map((p, i) => ({
    id: uid('mv_'), productId: p.id, type: 'Purchase',
    qty: 10 + i * 5,
    note: 'Demo supplier purchase',
    at: new Date(now - (i + 1) * 172800000).toISOString()
  })), products.slice(0, 5).map((p, i) => ({
    id: uid('mv_'), productId: p.id, type: 'Sale',
    qty: -(2 + i),
    note: `INV-DEMO-${1001 + i}`,
    at: new Date(now - (i + 1) * 43200000).toISOString()
  })));
}
function demoSuppliersFor(type) {
  return type === 'Grocery' ? [
    { id: uid('sup_'), name: 'Bhutan Food Distributors', phone: '+975 2 323210', email: 'sales@demofood.bt', address: 'Olakha, Thimphu', active: true },
    { id: uid('sup_'), name: 'Druk Wholesale Supply', phone: '+975 17112299', email: 'orders@drukwholesale.bt', address: 'Babesa, Thimphu', active: true },
    { id: uid('sup_'), name: 'Thimphu Beverage Traders', phone: '+975 17667788', email: 'info@thimphubeverage.bt', address: 'Changzamtok, Thimphu', active: true }
  ] : [
    { id: uid('sup_'), name: 'Bhutan Fresh Foods', phone: '+975 17334455', email: 'orders@bhutanfresh.bt', address: 'Olakha, Thimphu', active: true },
    { id: uid('sup_'), name: 'Druk Beverage Supply', phone: '+975 17778899', email: 'sales@drukbeverage.bt', address: 'Babesa, Thimphu', active: true },
    { id: uid('sup_'), name: 'Local Produce Cooperative', phone: '+975 17221100', email: 'produce@localcoop.bt', address: 'Thimphu', active: true }
  ];
}
function demoExpensesFor(type) {
  const now = Date.now();
  return [
    { id: uid('exp_'), category: 'Rent', amount: 18000, date: new Date(now - 20*86400000).toISOString().slice(0,10), note: 'Demo monthly rent' },
    { id: uid('exp_'), category: 'Utilities', amount: 4200, date: new Date(now - 12*86400000).toISOString().slice(0,10), note: 'Demo electricity and internet' },
    { id: uid('exp_'), category: type === 'Restaurant' ? 'Kitchen supplies' : 'Store supplies', amount: 5600, date: new Date(now - 6*86400000).toISOString().slice(0,10), note: 'Demo operating expense' }
  ];
}
function demoPaymentsFor(type) {
  const now = Date.now();
  return [
    { id: uid('pay_'), amount: 4800, method: 'Cash', reference: 'DEMO-CASH-01', at: new Date(now - 3*86400000).toISOString() },
    { id: uid('pay_'), amount: 7350, method: 'Card', reference: 'DEMO-CARD-01', at: new Date(now - 2*86400000).toISOString() },
    { id: uid('pay_'), amount: 6200, method: 'Mobile Payment', reference: 'DEMO-MPAY-01', at: new Date(now - 86400000).toISOString() }
  ];
}

function demoPricingFor(type) {
  return type === 'Grocery'
    ? { 'Regular Customer': 2, 'VIP Customer': 5, 'Corporate Customer': 5, 'Wholesale Customer': 10, 'Retail Customer': 3, 'Credit Customer': 0, 'Government/Institutional Customer': 3, 'Online Customer': 0 }
    : { 'Regular Customer': 3, 'VIP Customer': 10, 'Corporate Customer': 5, 'Credit Customer': 0, 'Government/Institutional Customer': 5, 'Online Customer': 0, 'Delivery Customer': 0 };
}
// 30 days of believable sales so dashboards, GST and payment reports have data on first load.
function demoSalesHistory(type, products, taxRate, customers, businessId) {
  let seed = 7; for (const ch of businessId) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) >>> 0;
  let x = seed || 1;
  const rnd = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const sellable = products.filter(p => p.active !== false && p.sellPrice > 0);
  const buyers = customers.filter(c => c.type !== 'Walk-in');
  const methods = ['Cash', 'Cash', 'Cash', 'mBoB', 'mBoB', 'mPay', 'TPay', 'DK Bank', 'Card', 'Bank'];
  const orderTypes = type === 'Restaurant' ? ['Walk-in', 'Walk-in', 'Take out', 'Pre-ordered'] : ['Walk-in', 'Walk-in', 'Walk-in', 'Pre-ordered'];
  const nowHour = new Date().getHours();
  const txns = [], pays = [];
  let counter = 0;
  for (let d = 29; d >= 0; d--) {
    const day = new Date(Date.now() - d * 86400000);
    const date = day.toISOString().slice(0, 10);
    const weekend = [0, 6].includes(day.getDay());
    const n = 3 + Math.floor(rnd() * 4) + (weekend ? 2 : 0);
    const slots = [];
    for (let i = 0; i < n; i++) {
      let hh = 9 + Math.floor(rnd() * 11);
      if (d === 0) hh = Math.min(hh, Math.max(7, nowHour));
      slots.push([hh, Math.floor(rnd() * 60)]);
    }
    slots.sort((a, b) => a[0] * 60 + a[1] - (b[0] * 60 + b[1]));
    for (const [hh, mm] of slots) {
      const time = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      const chosen = new Set(); const k = 1 + Math.floor(rnd() * 4);
      while (chosen.size < Math.min(k, sellable.length)) chosen.add(pick(sellable));
      const items = [...chosen].map(p => {
        const qty = 1 + Math.floor(rnd() * 3);
        const discount = rnd() < 0.12 ? round2(p.sellPrice * qty * 0.05) : 0;
        const r = computeLineTax(p.sellPrice, qty, discount, taxRate, false);
        return { productId: p.id, name: p.name, price: p.sellPrice, qty, discount, taxRate, inclusive: false, ...r };
      });
      const total = round2(items.reduce((s, i) => s + i.total, 0));
      const cust = rnd() < 0.45 && buyers.length ? pick(buyers) : null;
      const onCredit = cust && cust.type === 'Credit Customer' && rnd() < 0.5;
      const method = onCredit ? 'Credit' : pick(methods);
      const journalNo = ['Cash', 'Card', 'Credit'].includes(method) ? '' : (method === 'Bank' ? 'JRN' : 'TXN') + String(10000000 + Math.floor(rnd() * 89999999));
      const bankName = method === 'Bank' ? pick(BHUTAN_BANKS) : '';
      counter++;
      const invoiceNo = `INV-${date.slice(0, 4)}-${pad(counter, 5)}`;
      const txnId = uid('txn_');
      const cashier = 'Sample Cashier';
      txns.push({
        id: txnId, invoiceNo, date, time, createdAt: `${date}T${time}:00.000Z`,
        cashier, customerId: cust ? cust.id : null, orderType: pick(orderTypes), tableNo: '',
        items, subtotal: round2(items.reduce((s, i) => s + i.price * i.qty, 0)),
        discountTotal: round2(items.reduce((s, i) => s + i.discount, 0)),
        taxableAmount: round2(items.reduce((s, i) => s + i.taxable, 0)), taxAmount: round2(items.reduce((s, i) => s + i.tax, 0)),
        charges: 0, total,
        payments: [{ method, amount: total, bankName, journalNo, remarks: '' }], paymentMethod: method,
        amountPaid: onCredit ? 0 : total, creditAmount: onCredit ? total : 0, status: 'Completed'
      });
      pays.push({ id: uid('pay_'), invoiceId: invoiceNo, txnId, businessId, customerId: cust ? cust.id : null, method, amount: total, charges: 0, bankName, journalNo, remarks: '', date, time, createdBy: cashier, status: 'Completed' });
    }
  }
  return { transactions: txns, payments: pays, lastInvoice: counter };
}

function demoCustomersFor(type) {
  const mk = (o) => ({ id: uid('cus_'), totalSpent: 0, outstandingBalance: 0, active: true, ...o });
  if (type === 'Grocery') {
    return [
      mk({ name: 'Walk-in Customer', type: 'Walk-in', phone: '—', notes: 'Generic record for untracked walk-in customers.' }),
      mk({ name: 'Tshering Dema', type: 'Regular Customer', phone: '+975 17123456', address: 'Changzamtok, Thimphu', totalSpent: 18500, notes: 'Buys groceries weekly.' }),
      mk({ name: 'Karma Wangchuk', type: 'VIP Customer', phone: '+975 17234567', address: 'Motithang, Thimphu', totalSpent: 96200, creditLimit: 20000, notes: 'High-value repeat customer — priority service.' }),
      mk({ name: 'Druk Holdings Ltd', type: 'Corporate Customer', phone: '+975 2 322345', email: 'accounts@drukholdings.bt', address: 'Norzin Lam, Thimphu', gstId: 'GST-100234567', creditLimit: 50000, totalSpent: 142000, notes: 'Monthly office pantry supplies, invoiced.' }),
      mk({ name: 'Sonam General Wholesalers', type: 'Wholesale Customer', phone: '+975 17345678', address: 'Olakha Industrial Area, Thimphu', gstId: 'GST-100345678', creditLimit: 150000, totalSpent: 410000, notes: 'Bulk purchase, resells in Paro.' }),
      mk({ name: "Pema's Mini Mart", type: 'Retail Customer', phone: '+975 17456789', address: 'Babesa, Thimphu', totalSpent: 65000, notes: 'Small retail shop owner, buys in moderate volumes.' }),
      mk({ name: 'Dorji Tshering', type: 'Credit Customer', phone: '+975 17567890', address: 'Hejo, Thimphu', creditLimit: 10000, outstandingBalance: 3200, totalSpent: 27800, notes: 'Settles credit account monthly.' }),
      mk({ name: 'Thimphu Thromde Office', type: 'Government/Institutional Customer', phone: '+975 2 323456', address: 'Thromde Office, Thimphu', gstId: 'GST-100456789', creditLimit: 80000, totalSpent: 210000, notes: 'Institutional supply contract, billed quarterly.' }),
      mk({ name: 'Yeshi Lhamo', type: 'Online Customer', phone: '+975 77678901', email: 'yeshi.lhamo@gmail.com', address: 'Babesa, Thimphu (home delivery)', totalSpent: 9400, notes: 'Orders via phone/Facebook page, delivered to door.' })
    ];
  }
  return [
    mk({ name: 'Walk-in Customer', type: 'Walk-in', phone: '—', notes: 'Generic record for untracked walk-in customers.' }),
    mk({ name: 'Ugyen Norbu', type: 'Regular Customer', phone: '+975 17112233', address: 'Changangkha, Thimphu', totalSpent: 22500, notes: 'Weekday lunch regular.' }),
    mk({ name: 'Jigme Namgyel', type: 'VIP Customer', phone: '+975 17223344', address: 'Motithang, Thimphu', totalSpent: 88000, creditLimit: 15000, notes: 'Frequent large group bookings.' }),
    mk({ name: 'Bhutan Telecom Ltd', type: 'Corporate Customer', phone: '+975 2 335566', email: 'events@bt.bt', address: 'Thori Lam, Thimphu', gstId: 'GST-100667788', creditLimit: 40000, totalSpent: 96000, notes: 'Monthly corporate lunch meetings, invoiced.' }),
    mk({ name: 'Tandin Wangmo', type: 'Credit Customer', phone: '+975 17334455', address: 'Hejo, Thimphu', creditLimit: 8000, outstandingBalance: 2100, totalSpent: 19600, notes: 'Running tab, settled monthly.' }),
    mk({ name: 'Royal Institute of Management', type: 'Government/Institutional Customer', phone: '+975 2 341234', address: 'Semtokha, Thimphu', gstId: 'GST-100778899', creditLimit: 60000, totalSpent: 130000, notes: 'Catering for institutional events.' }),
    mk({ name: 'Sangay Choden', type: 'Online Customer', phone: '+975 77445566', email: 'sangay.choden@gmail.com', totalSpent: 5200, notes: 'Orders by phone/app for pickup.' }),
    mk({ name: 'Pelden Dorji', type: 'Delivery Customer', phone: '+975 77556677', address: 'Babesa, Thimphu', totalSpent: 12300, notes: 'Regular home-delivery orders.' })
  ];
}

/* ---------------- Bootstrap ---------------- */
async function boot() {
  S.businessesIndex = await db.get('index:businesses', []);
  S.lang = 'en'; // English only
  S.navMini = await db.get('pref:navMini', false);
  await ensureDemoBusinesses();
  loadRates().then(updated => { if (updated && !S.modal && S.screen !== 'pos') render(); });

  // Never sign in automatically: every visit starts at the login page. Clear any session saved by older versions.
  await db.set('session:remember', null);
  // deep links from the marketing website: app.html#login / app.html#register
  if (location.hash.startsWith('#i2=')) {
    try { const a = JSON.parse(LZString.decompressFromEncodedURIComponent(location.hash.slice(4).replace(/\./g, '+').replace(/_/g, '$'))); S.ui.pubInv = { c: a[0], g: a[1], n: a[2], d: a[3], cu: a[4], cc: a[5], i: a[6], x: a[7], t: a[8], T: a[9], s: a[10] }; } catch (e) { S.ui.pubInv = null; }
    S.screen = 'invoice-public';
  }
  else if (location.hash.startsWith('#inv=')) {
    try { S.ui.pubInv = JSON.parse(decodeURIComponent(escape(atob(location.hash.slice(5).replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { S.ui.pubInv = null; }
    S.screen = 'invoice-public';
  }
  else if (location.hash === '#login' || location.hash === '#staff') S.screen = 'company-login';
  else if (location.hash === '#register') S.screen = 'register';
  else if (location.hash === '#saas') S.screen = 'saas-admin-login';
  await loadPlans();
  render();
  hideLoader();
}

/* ---------------- Tenant data bundle ---------------- */
async function loadTenant(businessId) {
  let [subscription, taxrates, users, products, inventory, customers, suppliers, expenses, transactions, counters, payments, orders, auditLogs, heldOrders, pricing] = await Promise.all([
    db.get(`biz:${businessId}:subscription`, null),
    db.get(`biz:${businessId}:taxrates`, []),
    db.get(`biz:${businessId}:users`, []),
    db.get(`biz:${businessId}:products`, []),
    db.get(`biz:${businessId}:inventory`, []),
    db.get(`biz:${businessId}:customers`, []),
    db.get(`biz:${businessId}:suppliers`, []),
    db.get(`biz:${businessId}:expenses`, []),
    db.get(`biz:${businessId}:transactions`, []),
    db.get(`biz:${businessId}:counters`, { invoice: 0 }),
    db.get(`biz:${businessId}:payments`, []),
    db.get(`biz:${businessId}:orders`, []),
    db.get(`biz:${businessId}:auditLogs`, []),
    db.get(`biz:${businessId}:heldOrders`, []),
    db.get(`biz:${businessId}:pricing`, {})
  ]);
  const business = S.businessesIndex.find(b => b.businessId === businessId);
  // A branch is covered by its head office's subscription.
  if (business && business.parentId) subscription = (await db.get(`biz:${business.parentId}:subscription`, null)) || subscription;
  products.forEach(p => {
    if (!p.barcode) p.barcode = '20' + String(Math.floor(100000000 + Math.random() * 900000000));
    delete p.sku;
  });
  S.cur = { business, subscription, taxrates, users, products, inventory, customers, suppliers, expenses, transactions, counters, payments, orders, auditLogs, heldOrders, pricing: pricing || {} };
  // Default layout: grid for restaurants & cafés, table for grocery / general stores.
  if (S.viewFor !== businessId) {
    S.view = (business && business.type === 'Restaurant') ? { products: 'grid', pos: 'grid' } : { products: 'table', pos: 'table' };
    S.viewFor = businessId;
  }
  if (API.ok) await applyApiData();
}

async function saveTenant(fields) {
  const id = S.cur.business.businessId;
  const jobs = [];
  for (const f of fields) jobs.push(db.set(`biz:${id}:${f}`, S.cur[f === 'taxrates' ? 'taxrates' : f]));
  await Promise.all(jobs);
}
// simpler single-collection save
async function saveCollection(name) {
  await db.set(`biz:${S.cur.business.businessId}:${name}`, S.cur[name]);
}
async function saveBusinessesIndex() { await db.set('index:businesses', S.businessesIndex); }

/* ---------------- GST engine ---------------- */
function computeLineTax(price, qty, discount, taxRate, inclusive) {
  const gross = price * qty - (discount || 0);
  if (inclusive) {
    const taxable = gross / (1 + taxRate / 100);
    return { taxable: round2(taxable), tax: round2(gross - taxable), total: round2(gross) };
  } else {
    const tax = gross * (taxRate / 100);
    return { taxable: round2(gross), tax: round2(tax), total: round2(gross + tax) };
  }
}
const round2 = (n) => Math.round(n * 100) / 100;

function activeTaxRates() {
  return (S.cur.taxrates || []).filter(t => t.active);
}
function defaultTaxRate() {
  const list = activeTaxRates();
  return list.find(t => t.isDefault) || list[0] || null;
}

/* ---------------- Subscription helpers ---------------- */
function subStatusOf(sub) {
  if (!sub) return 'Trial';
  if (sub.status === 'Active' && sub.expiresAt && new Date(sub.expiresAt) < new Date()) return 'Expired';
  return sub.status;
}
function subAllowsAccess(sub) {
  const st = subStatusOf(sub);
  return st === 'Active' || st === 'Trial';
}

/* ---------------- Generic modal form ---------------- */
function openFormModal(title, fields, onSave, initial = {}, wide = false) {
  S.modal = { title, fields, onSave, values: { ...initial }, wide };
  renderModal();
}
function closeModal() { S.modal = null; S.subscriptionPayment = null; renderModal(); }

function renderModal() {
  const slot = document.getElementById('modal-slot');
  if (!slot) return;
  if (!S.modal) { slot.innerHTML = ''; return; }
  const m = S.modal;
  if (m.subscriptionPayment) {
    slot.innerHTML = `
    <div class="modal-backdrop" onmousedown="if(event.target===this) closeModal()">
      <div class="modal wide">
        <button class="modal-close" onclick="closeModal()">&times;</button>
        <h2>${escapeHtml(m.title)}</h2>
        <p style="margin-top:-8px;color:var(--muted);font-size:12.5px;">Choose a payment method to reactivate your account for 30 days.</p>
        <div id="subscription-pay-body" class="subscription-pay">Loading payment options…</div>
        <div class="row" style="margin-top:16px;justify-content:flex-end;">
          <button type="button" class="btn outline" onclick="closeModal()">Cancel</button>
          <button type="button" class="btn primary" onclick="submitSubscriptionPayment()">Pay & reactivate</button>
        </div>
      </div>
    </div>`;
    return;
  }
  slot.innerHTML = `
  <div class="modal-backdrop" onmousedown="if(event.target===this) closeModal()">
    <div class="modal ${m.wide ? 'wide' : ''}">
      <button class="modal-close" onclick="closeModal()">&times;</button>
      <h2>${escapeHtml(m.title)}</h2>
      <form id="dynform" onsubmit="return submitModalForm(event)">
        <div class="grid ${m.wide ? 'cols-2' : 'cols-1'}">
        ${m.fields.map(f => fieldHTML(f, m.values[f.name])).join('')}
        </div>
        <div class="row" style="margin-top:16px;justify-content:flex-end;">
          <button type="button" class="btn outline" onclick="closeModal()">Cancel</button>
          <button type="submit" class="btn primary">Save</button>
        </div>
      </form>
    </div>
  </div>`;
}
function fieldHTML(f, val) {
  val = val ?? f.default ?? '';
  if (f.type === 'heading' && !f.label) return '<div></div>';
  if (f.type === 'heading') return `<div class="perm-head" style="grid-column:1/-1;">${escapeHtml(f.label)}${f.hint ? `<span>${escapeHtml(f.hint)}</span>` : ''}</div>`;
  if (f.type === 'select') {
    return `<div class="field"><label>${escapeHtml(f.label)}</label>
      <select name="${f.name}" ${f.onchange ? `onchange="${f.onchange}"` : ''}>${f.options.map(o => {
        const [ov, ol] = Array.isArray(o) ? o : [o, o];
        return `<option value="${escapeHtml(ov)}" ${String(ov) === String(val) ? 'selected' : ''}>${escapeHtml(ol)}</option>`;
      }).join('')}</select></div>`;
  }
  if (f.type === 'checkbox') {
    return `<div class="field row ${f.perm ? 'perm' : ''}"><label style="margin:0;"><input type="checkbox" name="${f.name}" ${val ? 'checked' : ''} style="width:auto;margin-right:6px;">${escapeHtml(f.label)}</label></div>`;
  }
  if (f.type === 'textarea') {
    return `<div class="field"><label>${escapeHtml(f.label)}</label><textarea name="${f.name}" rows="3">${escapeHtml(val)}</textarea></div>`;
  }
  if (f.type === 'image') {
    const preview = val ? `<img src="${escapeHtml(val)}" style="width:64px;height:64px;object-fit:cover;border-radius:8px;border:1px solid var(--line);">` : `<div style="width:64px;height:64px;border-radius:8px;border:1px dashed var(--line);display:flex;align-items:center;justify-content:center;font-size:12.5px;color:var(--muted);text-align:center;">No photo</div>`;
    return `<div class="field">
      <label>${escapeHtml(f.label)}</label>
      <div class="row" style="align-items:center;gap:10px;">
        <div id="imgprev_${f.name}">${preview}</div>
        <div>
          <input type="file" accept="image/*" onchange="handleImageFieldChange(event,'${f.name}')">
          <div class="hint" style="margin-top:4px;">Optional — photo is resized automatically.</div>
        </div>
      </div>
      <input type="hidden" name="${f.name}" id="imgval_${f.name}" value="${escapeHtml(val)}">
    </div>`;
  }
  return `<div class="field"><label>${escapeHtml(f.label)}</label>
    <input type="${f.type || 'text'}" name="${f.name}" value="${escapeHtml(val)}" ${f.step ? `step="${f.step}"` : ''} ${f.required !== false ? 'required' : ''} placeholder="${escapeHtml(f.placeholder || '')}">
  </div>`;
}
// Reads a chosen photo, downsizes it to a small thumbnail (keeps localStorage light),
// and writes the result into the field's hidden input + live preview.
function handleImageFieldChange(e, fieldName) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function (ev) {
    const img = new Image();
    img.onload = function () {
      const maxDim = 220;
      let w = img.width, h = img.height;
      if (w > h) { if (w > maxDim) { h = Math.round(h * maxDim / w); w = maxDim; } }
      else { if (h > maxDim) { w = Math.round(w * maxDim / h); h = maxDim; } }
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      const hidden = document.getElementById('imgval_' + fieldName);
      if (hidden) hidden.value = dataUrl;
      const prev = document.getElementById('imgprev_' + fieldName);
      if (prev) prev.innerHTML = `<img src="${dataUrl}" style="width:64px;height:64px;object-fit:cover;border-radius:8px;border:1px solid var(--line);">`;
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
}
function submitModalForm(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const out = {};
  for (const f of S.modal.fields) {
    if (f.type === 'checkbox') out[f.name] = fd.has(f.name);
    else if (f.type === 'number') out[f.name] = Number(fd.get(f.name) || 0);
    else out[f.name] = fd.get(f.name) || '';
  }
  const cb = S.modal.onSave;
  closeModal();
  cb(out);
  return false;
}

/* ============================================================
   AUTH / ONBOARDING SCREENS
   ============================================================ */
function screenLanding() {
  return `
  <div class="auth-wrap">
    <div class="auth-card">
      <div class="auth-logo"><img src="${brandLogo()}" alt="Yuevaan Consultancy logo"></div>
      <div class="auth-brand">POS SYSTEM</div>
      <div class="auth-sub">Smart POS & GST platform for restaurants, cafés and grocery stores.</div>
      <div class="field" style="display:flex;flex-direction:column;gap:10px;">
        <button class="btn primary" style="width:100%;justify-content:center;" onclick="go('register')">Register a new business</button>
        <button class="btn outline" style="width:100%;justify-content:center;" onclick="go('company-login')">Company login</button>
        <button class="btn outline" style="width:100%;justify-content:center;" onclick="go('saas-admin-login')">SaaS admin panel</button>
      </div>
      <div style="margin-top:18px;font-size:12px;color:var(--muted);">Prototype build — subscription payments are simulated.</div>
      ${langToggleHTML()}
      <div style="margin-top:10px;font-size:12.5px;color:var(--muted);border-top:1px solid var(--line);padding-top:10px;">Demo companies for presentation — Company login with email <b>pemastore.bt@gmail.com</b>, <b>norbugeneralstore.bt@gmail.com</b> (Grocery), <b>testrestaurant.bt@gmail.com</b> or <b>menjongkitchen.bt@gmail.com</b> (Restaurant &amp; Café), password <b>1234</b>.</div>
    </div>
  </div>`;
}

function screenRegister() {
  const v = S.ui.values || {};
  return `
  <div class="auth-wrap"><div class="auth-card wide">
    <div class="auth-brand">Register your business</div>
    <div class="stepper"><div class="step done"></div><div class="step"></div><div class="step"></div></div>
    <form onsubmit="return handleRegisterSubmit(event)">
      <div class="grid cols-2">
        <div class="field"><label>Business / Company name</label><input required name="name" placeholder="e.g. Thimphu Grill House"></div>
        <div class="field"><label>Business type</label>
          <select name="type"><option value="Restaurant">Restaurant &amp; Café</option><option value="Grocery">Grocery Store</option></select>
        </div>
        <div class="field"><label>Owner / Administrator name</label><input required name="ownerName"></div>
        <div class="field"><label>Phone</label><input required name="phone"></div>
        <div class="field"><label>Email</label><input required type="email" name="email"></div>
        <div class="field"><label>Tax / GST registration no.</label><input name="gstNo" placeholder="optional at trial stage"></div>
        <div class="field" style="grid-column:1/-1;"><label>Business location</label>
          <input name="address" id="reg-address" placeholder="Type the address, search the map, or tap a spot on it" autocomplete="street-address">
          <input type="hidden" name="lat" id="reg-lat"><input type="hidden" name="lng" id="reg-lng">
          <div class="map-tools">
            <input id="reg-map-q" type="search" placeholder="Search a place, e.g. Norzin Lam, Thimphu" onkeydown="if(event.key==='Enter'){event.preventDefault();regMapSearch();}">
            <button type="button" class="btn outline sm" onclick="regMapSearch()">Search</button>
            <button type="button" class="btn outline sm" onclick="regMapLocate()">${icon('pin', 16)}Use my location</button>
          </div>
          <div id="reg-map" class="reg-map"><div class="reg-map-msg">Loading map…</div></div>
          <div id="reg-map-hint" class="map-hint">Tap the map or drag the pin to mark your business. The address above fills in automatically.</div>
        </div>
        <div class="field"><label>Currency you price in</label>
          ${currencyPicker('reg', 'BTN', { name: 'baseCurrency' })}</div>
        <div class="field" style="align-self:end;font-size:12.5px;color:var(--muted);">No password needed yet. You will create one after your first login.</div>
      </div>
      <div id="reg-error" style="color:var(--red);font-size:12.5px;margin-bottom:8px;"></div>
      <button class="btn primary" style="width:100%;justify-content:center;" type="submit">Continue to subscription</button>
    </form>
    <div style="margin-top:14px;font-size:12.5px;">Already registered? <button class="link-btn" onclick="go('company-login')">Log in</button></div>
  </div></div>`;
}
async function handleRegisterSubmit(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const data = Object.fromEntries(fd.entries());
  const em = String(data.email || '').trim().toLowerCase();
  if (S.businessesIndex.some(b => !b.parentId && String(b.email || '').trim().toLowerCase() === em)) {
    document.getElementById('reg-error').textContent = 'A business is already registered with this email. Log in instead.';
    return false;
  }
  const businessId = 'BIZ-' + Math.random().toString(36).slice(2, 7).toUpperCase();
  const business = {
    businessId, name: data.name, type: data.type, ownerName: data.ownerName,
    phone: data.phone, email: data.email, address: data.address, gstNo: data.gstNo,
    location: (data.lat && data.lng) ? { lat: Number(data.lat), lng: Number(data.lng) } : null,
    password: '', baseCurrency: data.baseCurrency || 'BTN', displayCurrency: data.baseCurrency || 'BTN', createdAt: new Date().toISOString()
  };
  S.businessesIndex.push(business);
  await saveBusinessesIndex();
  S.pendingBusiness = business;
  go('subscribe');
  return false;
}

function screenSubscribe() {
  const chosen = S.ui.plan || 'Professional';
  return `
  <div class="auth-wrap"><div class="auth-card wide">
    <div class="auth-brand">Choose a subscription plan</div>
    <div class="stepper"><div class="step done"></div><div class="step done"></div><div class="step"></div></div>
    <div class="grid cols-3">
      ${Object.entries(PLANS).map(([name, p]) => `
        <div class="plan-card ${chosen === name ? 'selected' : ''}" onclick="go('subscribe',{plan:'${name}'})">
          <h3>${name}</h3>
          <div class="price mono">${moneyNu(p.price)}<span style="font-size:12.5px;color:var(--muted);font-weight:500;">/mo</span></div>
          <ul>${p.features.map(f => `<li>${escapeHtml(f)}</li>`).join('')}</ul>
        </div>`).join('')}
    </div>
    <button class="btn primary" style="width:100%;justify-content:center;margin-top:18px;" onclick="go('checkout',{plan:'${chosen}'})">Continue with ${chosen}</button>
  </div></div>`;
}

function screenCheckout() {
  const plan = S.ui.plan;
  const p = PLANS[plan];
  return `
  <div class="auth-wrap"><div class="auth-card">
    <div class="auth-brand">Prototype Payment</div>
    <div class="stepper"><div class="step done"></div><div class="step done"></div><div class="step done"></div></div>
    <div class="card" style="margin-bottom:16px;">
      <div class="row between"><b>${plan} plan</b><span class="mono">${moneyNu(p.price)}/mo</span></div>
    </div>
    <div class="field"><label>Card number (simulated — not processed)</label><input placeholder="4242 4242 4242 4242"></div>
    <div class="row"><div class="field" style="flex:1;"><label>Expiry</label><input placeholder="MM/YY"></div><div class="field" style="flex:1;"><label>CVC</label><input placeholder="123"></div></div>
    <button class="btn primary" style="width:100%;justify-content:center;" onclick="activateSubscription('${plan}')">Pay &amp; activate subscription</button>
    <div style="margin-top:10px;font-size:12.5px;color:var(--muted);text-align:center;">No real payment is processed in this prototype. A live gateway can be wired in behind this same flow later.</div>
  </div></div>`;
}
async function activateSubscription(plan) {
  const biz = S.pendingBusiness;
  const now = new Date();
  const expires = new Date(now); expires.setDate(expires.getDate() + 30);
  const sub = {
    plan, status: 'Active', activatedAt: now.toISOString(), startedAt: now.toISOString(), expiresAt: expires.toISOString(),
    history: [{ event: `Subscribed to ${plan}`, at: now.toISOString(), amount: PLANS[plan].price }]
  };
  await db.set(`biz:${biz.businessId}:subscription`, sub);
  await db.set(`biz:${biz.businessId}:taxrates`, [
    { id: uid('tax_'), name: 'GST Standard', rate: 5, mode: 'exclusive', active: true, isDefault: true, effectiveDate: todayISO() },
    { id: uid('tax_'), name: 'GST Zero-rated', rate: 0, mode: 'exclusive', active: true, isDefault: false, effectiveDate: todayISO() }
  ]);
  await db.set(`biz:${biz.businessId}:users`, [
    { username: 'admin', password: biz.password, role: 'Admin', name: biz.ownerName, active: true }
  ]);
  toast(`Subscription activated. Log in with your email or Business ID ${biz.businessId}.`);
  go('company-login', { businessId: biz.businessId });
}

function screenCompanyLogin() {
  return `
  <div class="auth-wrap">
    <div class="auth-card" style="max-width:440px;">
      <div class="auth-logo"><img src="${brandLogo()}" alt="Yuevaan Consultancy logo"></div>
      <div class="auth-brand">Welcome back</div>
      <div class="auth-sub">Sign in to your POS SYSTEM business account.</div>
      <div class="auth-progress"><span></span></div>
      <form onsubmit="return handleCompanyLogin(event)">
        <div class="field">
          <label>Business email or Business ID</label>
          <input required name="idOrName" type="text" inputmode="email" autocomplete="username" autocapitalize="off" spellcheck="false" autofocus value="${escapeHtml(S.ui.businessId || '')}" placeholder="you@business.bt  or  BIZ-ABC12">
        </div>
        <div class="field">
          <label>Password</label>
          <div class="password-wrap">
            <input id="company-password" type="password" name="password" autocomplete="current-password" placeholder="Leave blank if you haven't set one yet">
            <button type="button" class="password-toggle" onclick="togglePassword('company-password',this)">Show</button>
          </div>
        </div>
        <div id="login-error" style="color:var(--red);font-size:12.5px;min-height:18px;margin-bottom:8px;"></div>
        <button class="btn primary" style="width:100%;justify-content:center;padding:11px;" type="submit">Continue</button>
        <div style="text-align:center;margin-top:10px;"><button class="btn outline" type="submit" name="staff" value="1" style="width:100%;justify-content:center;padding:11px;">Employee login</button></div>
      </form>
      <div class="auth-note">Continue takes you straight to your company dashboard. Branch managers can use their branch's Business ID.</div>
      <div style="margin-top:16px;font-size:12.5px;text-align:center;">New business? <button class="link-btn" onclick="go('register')">Create an account</button></div>
      <div style="text-align:center;margin-top:8px;font-size:12.5px;"><button class="link-btn" onclick="go('saas-admin-login')">SaaS admin panel</button></div>
      <div style="text-align:center;"><a class="link-btn" style="margin-top:8px;display:inline-block;text-decoration:none;" href="index.html">&larr; Back to home page</a></div>
    </div>
  </div>`;
}
// A company is found by its Business ID or its registered email (never by name).
// An email shared by a head office and its branches resolves to the head office.
function findBusinessByLogin(raw) {
  const q = String(raw || '').trim().toLowerCase();
  if (!q) return null;
  const byId = S.businessesIndex.find(b => String(b.businessId).toLowerCase() === q);
  if (byId) return byId;
  if (q.includes('@')) {
    const m = S.businessesIndex.filter(b => String(b.email || '').trim().toLowerCase() === q);
    return m.find(b => !b.parentId) || m[0] || null;
  }
  return null;
}
async function findOrCreateAdmin() {
  let users = Array.isArray(S.cur.users) ? S.cur.users : (S.cur.users = []);
  let u = users.find(x => String(x.username || '').toLowerCase() === 'admin' && x.active !== false)
       || users.find(x => x.role === 'Admin' && x.active !== false);
  if (!u) {
    u = { username: 'admin', password: S.cur.business.password, role: 'Admin', name: S.cur.business.ownerName || 'Administrator', active: true };
    users.push(u);
    await saveCollection('users');
  }
  return u;
}
async function startSession(u, remember) {
  S.session = { businessId: S.cur.business.businessId, employee: u };
  logAudit('Login', `${u.name || u.username} (${u.role}) signed in`);
  go('dashboard');
  if (!u.password) setTimeout(openPasswordModal, 250);
}
async function handleCompanyLogin(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const staff = !!(e.submitter && e.submitter.name === 'staff');
  const password = String(fd.get('password') || '');
  const err = document.getElementById('login-error');
  const biz = findBusinessByLogin(fd.get('idOrName'));
  if (!biz || String(biz.password ?? '') !== password) {
    err.textContent = 'No business matches that email / Business ID and password.';
    return false;
  }
  if (biz.active === false) { err.textContent = 'This branch has been deactivated. Ask the head office.'; return false; }
  await loadTenant(biz.businessId);
  if (!subAllowsAccess(S.cur.subscription)) { go('employee-login', { businessId: biz.businessId, blocked: true }); return false; }
  if (staff) { go('employee-login', { businessId: biz.businessId }); return false; }
  await startSession(await findOrCreateAdmin(), !!fd.get('remember'));
  return false;
}

function screenEmployeeLogin() {
  const blocked = S.ui.blocked;
  const _hq = S.businessesIndex.find(b => b.businessId === (S.cur.business.parentId || S.cur.business.businessId)) || S.cur.business;
  const _outs = [_hq, ...S.businessesIndex.filter(b => b.parentId === _hq.businessId && b.active !== false)];
  return `
  <div class="auth-wrap">
    <div class="auth-card" style="max-width:440px;">
      <div class="auth-logo"><img src="${brandLogo()}" alt="Yuevaan Consultancy logo"></div>
      <div class="auth-brand">${escapeHtml(S.cur.business.name)}</div>
      <div class="auth-sub">Employee sign-in · Stage 2 of 2</div>
      <div class="auth-progress"><span></span></div>
      ${blocked ? `<div class="card" style="border-color:#E6B9B3;background:var(--red-soft);color:var(--red);margin-bottom:14px;font-size:13px;">Subscription is <b>${subStatusOf(S.cur.subscription)}</b>. <button class="link-btn" onclick="go('renew')">Reactivate account</button></div>` : ''}
      <form onsubmit="return handleEmployeeLogin(event)">
        <div class="field">
          <label>Company branch</label>
          <select name="outlet">${_outs.map(b => `<option value="${escapeHtml(b.businessId)}" ${b.businessId === S.cur.business.businessId ? 'selected' : ''}>${escapeHtml(outletLabel(b))}</option>`).join('')}</select>
        </div>
        <div class="field">
          <label>Employee ID / Username</label>
          <input required name="username" autocomplete="username" value="admin" autofocus placeholder="admin">
        </div>
        <div class="field">
          <label>Password</label>
          <div class="password-wrap">
            <input id="employee-password" type="password" name="password" autocomplete="current-password" placeholder="Leave blank if you haven't set one yet">
            <button type="button" class="password-toggle" onclick="togglePassword('employee-password',this)">Show</button>
          </div>
        </div>
        <div id="emp-error" style="color:var(--red);font-size:12.5px;min-height:18px;margin-bottom:8px;"></div>
        <button class="btn primary" style="width:100%;justify-content:center;padding:11px;" type="submit">Sign in</button>
      </form>
      <div class="auth-note">Tip: the default administrator ID is <b>admin</b>. New account? Leave the password blank — you'll be asked to create one after signing in.</div>
      <button class="link-btn" style="margin-top:12px;" onclick="go('company-login')">&larr; Back to company login</button>
    </div>
  </div>`;
}
async function handleEmployeeLogin(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const username = String(fd.get('username') || '').trim();
  const password = String(fd.get('password') || '');
  const error = document.getElementById('emp-error');

  if (!S.cur || !S.cur.business) {
    if (error) error.textContent = 'Company session is missing. Please log in to the company again.';
    go('company-login');
    return false;
  }

  // Company branch chosen in the dropdown: sign in to that outlet.
  const outlet = String(fd.get('outlet') || '');
  if (outlet && outlet !== S.cur.business.businessId) {
    await loadTenant(outlet);
    if (!subAllowsAccess(S.cur.subscription)) { if (error) error.textContent = 'This branch\'s subscription is not active. Ask the head office.'; return false; }
  }
  // Make sure the default company administrator always exists.
  // The admin password is the same password used for the company login.
  let users = Array.isArray(S.cur.users) ? S.cur.users : [];
  let u = users.find(x => String(x.username || '').trim().toLowerCase() === username.toLowerCase() && x.active !== false);

  if (!u && username.toLowerCase() === 'admin') {
    u = {
      username: 'admin',
      password: S.cur.business.password,
      role: 'Admin',
      name: S.cur.business.ownerName || 'Administrator',
      active: true
    };
    users.push(u);
    S.cur.users = users;
    await saveCollection('users');
  }

  if (!u || String(u.password ?? '') !== password) {
    // The head-office administrator may also sign in to any branch of the company.
    if (isBranch(S.cur.business)) {
      const bid = S.cur.business.businessId, hq = S.businessesIndex.find(b => b.businessId === S.cur.business.parentId);
      if (hq) {
        await loadTenant(hq.businessId);
        let hu = (S.cur.users || []).find(x => x.role === 'Admin' && x.active !== false && String(x.username || '').trim().toLowerCase() === username.toLowerCase() && String(x.password ?? '') === password);
        if (!hu && username.toLowerCase() === 'admin' && String(hq.password ?? '') === password) hu = { username: 'admin', password, role: 'Admin', name: hq.ownerName || 'Administrator', active: true };
        await loadTenant(bid);
        if (hu) {
          const emp = await findOrCreateAdmin();
          S.session = { businessId: bid, employee: emp, hqId: hq.businessId, hqEmployee: hu };
          logAudit('Login', `${hu.name || hu.username} (head office) signed in to ${outletLabel(S.cur.business)}`);
          go('dashboard'); return false;
        }
      }
    }
    if (error) error.textContent = "Incorrect employee ID or password. If you haven't created a password yet, leave it blank.";
    return false;
  }

  await startSession(u, !!fd.get('remember'));
  return false;
}
function logout() {
  if (S.session) logAudit('Logout', `${S.session.employee.name || S.session.employee.username} signed out`);
  db.set('session:remember', null);
  S.session = null; S.cur = null; S.viewFor = null;
  history.replaceState(null, '', '#login'); location.reload(); // back to the sign-in screen, not the marketing page
}


/* ---- Create / change password (after login) ---- */
function openPasswordModal() {
  if (!S.session) return;
  const emp = S.session.employee, hasPw = !!emp.password;
  const fields = [];
  if (hasPw) fields.push({ name: 'current', label: 'Current password', type: 'password' });
  fields.push({ name: 'password', label: 'New password (at least 4 characters)', type: 'password' });
  fields.push({ name: 'password2', label: 'Confirm new password', type: 'password' });
  openFormModal(hasPw ? 'Change password' : 'Create your password', fields, async (v) => {
    const fail = (m) => { toast(m); setTimeout(openPasswordModal, 50); };
    if (hasPw && String(v.current) !== String(emp.password)) return fail('Current password is incorrect.');
    if ((v.password || '').length < 4) return fail('Password must be at least 4 characters.');
    if (v.password !== v.password2) return fail('Passwords do not match.');
    const u = S.cur.users.find(x => x.username === emp.username) || emp;
    u.password = v.password; emp.password = v.password;
    await saveCollection('users');
    if (emp.role === 'Admin') { S.cur.business.password = v.password; await saveBusinessesIndex(); }
    logAudit('Password changed', `${emp.name || emp.username} ${hasPw ? 'changed' : 'created'} their password`);
    render(); toast(emp.role === 'Admin' ? 'Password saved — it now also protects your company login.' : 'Password saved.');
  });
}

function togglePassword(id, btn) {
  const input = document.getElementById(id);
  if (!input) return;
  const hidden = input.type === 'password';
  input.type = hidden ? 'text' : 'password';
  btn.textContent = hidden ? 'Hide' : 'Show';
}

/* ---- SaaS admin (separate platform-level login) ---- */
function screenSaasAdminLogin() {
  return `
  <div class="auth-wrap"><div class="auth-card">
    <div class="auth-brand">SaaS Admin Panel</div>
    <div class="auth-sub">Platform-level access — not a business account.</div>
    <form onsubmit="return handleSaasAdminLogin(event)">
      <div class="field"><label>Admin username</label><input required name="u" value="platform"></div>
      <div class="field"><label>Password</label><input required type="password" name="p" value=""></div>
      <div style="font-size:12.5px;color:var(--muted);margin-bottom:10px;">Prototype credentials: <span class="mono">platform / platform</span></div>
      <div id="saas-error" style="color:var(--red);font-size:12.5px;"></div>
      <button class="btn primary" style="width:100%;justify-content:center;" type="submit">Enter admin panel</button>
    </form>
    <button class="link-btn" style="margin-top:10px;" onclick="go('landing')">&larr; Back</button>
  </div></div>`;
}
function handleSaasAdminLogin(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  if (fd.get('u') === 'platform' && fd.get('p') === 'platform') { go('saas-admin'); }
  else document.getElementById('saas-error').textContent = 'Invalid admin credentials.';
  return false;
}

/* ============================================================
   APP SHELL (sidebar + topbar) for logged-in screens
   ============================================================ */
/* ---------- Icon set (inline SVG, 24px grid) ---------- */
const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  pos: '<path d="M4 10h16l-1.2-5.2A1 1 0 0 0 17.8 4H6.2a1 1 0 0 0-1 .8L4 10Z"/><path d="M5 10v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9"/><path d="M9 14h6"/>',
  orders: '<path d="M4 11h16a8 8 0 0 1-16 0Z"/><path d="M8 7c0-1.5 1.5-1.5 1.5-3M12.500 7c0-1.500 1.500-1.500 1.500-3"/><path d="M8 20h8"/>',
  menu: '<path d="M7 3v7a2 2 0 0 1-4 0V3M5 12v9M17 3c-2 1-3 3.500-3 6.500 0 2 1 3.500 3 3.500V3ZM17 13v8"/>',
  products: '<path d="m12 3 8 4.500v9L12 21l-8-4.500v-9L12 3Z"/><path d="m4 7.500 8 4.500 8-4.500M12 12v9"/>',
  purchases: '<circle cx="9" cy="20" r="1.300"/><circle cx="18" cy="20" r="1.300"/><path d="M2.500 3.500h3l2.300 11.200a1 1 0 0 0 1 .8h9.100a1 1 0 0 0 1-.8L20.500 8H6.500"/>',
  inventory: '<path d="M3 9.500 12 4l9 5.500V20H3V9.500Z"/><path d="M7 20v-7h10v7M7 16.500h10"/>',
  invoices: '<path d="M6 3h12v18l-2.500-1.700L13 21l-2.500-1.700L8 21l-2-1.700V3Z"/><path d="M9.500 8h5M9.500 12h5"/>',
  payments: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>',
  customers: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20a6.500 6.500 0 0 1 13 0M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.200a6.500 6.500 0 0 1 3.500 5.800"/>',
  suppliers: '<path d="M2.500 6h11v11h-11zM13.500 10h4l3.500 3.500V17h-7.500z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  expenses: '<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Zm0 0a2 2 0 0 1 2-2h10v2"/><path d="M15.500 13.500h.01"/>',
  gst: '<path d="M19 5 5 19"/><circle cx="7.500" cy="7.500" r="2.500"/><circle cx="16.500" cy="16.500" r="2.500"/>',
  reports: '<path d="M4 4v16h16"/><path d="M8.500 16v-4M13 16V8M17.500 16v-6"/>',
  users: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="10" r="2.500"/><path d="M8 17a4 4 0 0 1 8 0"/>',
  branches: '<path d="M4 10v10h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0Z"/><path d="M10 20v-5h4v5"/>',
  audit: '<path d="M3.500 12a8.500 8.500 0 1 0 2.800-6.300L3.500 8M3.500 4v4h4M12 8v4.500l3 1.800"/>',
  subscription: '<path d="M12 3.500 14.600 9l6 .7-4.400 4.100 1.200 5.900L12 16.800l-5.400 2.900 1.200-5.900L3.400 9.700l6-.7L12 3.500Z"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  search: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6.500 7l.8 13h9.400l.8-13M10 11v5M14 11v5"/>',
  edit: '<path d="M4 20h4L19.500 8.500l-4-4L4 16v4ZM13 7l4 4"/>',
  restore: '<path d="M4 9h10a6 6 0 0 1 0 12H9M4 9l4-4M4 9l4 4"/>',
  bell: '<path d="M6 10a6 6 0 0 1 12 0c0 5 2 6.500 2 6.500H4S6 15 6 10ZM10 20a2 2 0 0 0 4 0"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>', logout: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8.500-8.500M16 7l3 3"/>',
  grid: '<rect x="4" y="4" width="6.500" height="6.500" rx="1"/><rect x="13.500" y="4" width="6.500" height="6.500" rx="1"/><rect x="4" y="13.500" width="6.500" height="6.500" rx="1"/><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01"/>',
  alert: '<path d="M12 4 2.800 20h18.400L12 4ZM12 10v4.500M12 17.300h.01"/>',
  cash: '<rect x="2.500" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.500"/><path d="M6 12h.01M18 12h.01"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 17.500h2"/>',
  bank: '<path d="M3 9.500 12 4l9 5.500H3ZM5.500 10v7M10 10v7M14 10v7M18.500 10v7M3 20h18"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
  pause: '<path d="M9 5v14M15 5v14"/>', print: '<path d="M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>', upload: '<path d="M12 16V5M7 9l5-5 5 5M4 20h16"/>',
  transfer: '<path d="M4 8h15l-4-4M20 16H5l4 4"/>', check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  pin: '<path d="M12 21s7-6 7-11.500a7 7 0 0 0-14 0C5 15 12 21 12 21Z"/><circle cx="12" cy="9.500" r="2.500"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', dot: '<circle cx="12" cy="12" r="3"/>'
};
function icon(name, size = 18) {
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.dot}</svg>`;
}

/* ---------- Shared UI pieces ---------- */
function initials(name) { return escapeHtml((String(name || '').replace(/\(.*?\)/g, ' ').match(/[\p{L}\p{M}]{2,}/gu) || [String(name || '?').trim()]).slice(0, 2).map(w => w.charAt(0)).join('').toUpperCase()); }
function avatar(name) { return `<span class="avatar">${initials(name)}</span>`; }
function thumbHTML(p, cls = '') { return p.image ? `<span class="pthumb ${cls}"><img src="${escapeHtml(p.image)}" alt=""></span>` : `<span class="pthumb ${cls}">${initials(p.name)}</span>`; }
function kpi(label, value, o = {}) {
  return `<div class="card kpi">${o.icon ? `<span class="kpi-ic ${o.tone || ''}">${icon(o.icon)}</span>` : ''}<div class="label">${label}</div><div class="value ${o.tone || ''} ${o.small ? 'small' : ''}">${value}</div>${o.sub ? `<div class="sub">${o.sub}</div>` : ''}</div>`;
}
function panel(title, body, action = '') { return `<section class="panel"><header class="panel-head"><h2>${title}</h2>${action}</header>${body}</section>`; }
function statusPill(s) { return `<span class="pill status-${String(s).split(' ')[0]}">${escapeHtml(s)}</span>`; }
function searchBox(attrs) { return `<div class="search">${icon('search')}<input type="search" autocomplete="off" ${attrs}></div>`; }
function stockPill(p) { return p.stock <= 0 ? '<span class="pill status-Refunded">Out of stock</span>' : p.stock <= Number(p.minStock || 0) ? '<span class="pill status-Partially">Low stock</span>' : '<span class="pill status-Completed">In stock</span>'; }
// Hides table rows that do not contain the typed text (no re-render, so the field keeps focus)
function filterRows(input, id) {
  const q = input.value.trim().toLowerCase(), root = document.getElementById(id); if (!root) return;
  let n = 0;
  root.querySelectorAll('tbody tr:not(.no-match)').forEach(r => { const on = !q || r.textContent.toLowerCase().includes(q); r.style.display = on ? '' : 'none'; if (on) n++; });
  const e = root.querySelector('.no-match'); if (e) e.style.display = n ? 'none' : '';
}
const noMatchRow = (cols) => `<tr class="no-match" style="display:none;"><td colspan="${cols}" class="empty-state">Nothing matches your search.</td></tr>`;
function rangeBar(kinds, extra = '') {
  const names = { today: 'Today', yesterday: 'Yesterday', week: 'This week', lastweek: 'Last week', month: 'This month', lastmonth: 'Last month', year: 'This year' };
  const on = S.ui.range === undefined ? 'today' : S.ui.range;
  const d = (k, lab, type = 'date') => `<label class="inline-field"><span>${lab}</span><input id="range-${k}" type="${type}" value="${S.ui[k]}" onchange="S.ui.range='';S.ui['${k}']=this.value;renderSoon()"></label>`;
  return `<div class="filter-bar"><div class="segmented">${kinds.map(k => `<button class="${on === k ? 'on' : ''}" onclick="S.ui.range='${k}';quickRange('${k}')">${names[k]}</button>`).join('')}</div>
    <div class="range-fields">${d('from', 'From')}${extra === 'time' ? d('fromTime', '', 'time') : ''}${d('to', 'To')}${extra === 'time' ? d('toTime', '', 'time') : ''}${extra === 'time' ? `<button class="btn outline" onclick="S.ui.range='today';quickRange('today')">Clear filter</button>` : ''}</div></div>`;
}

/* ---------- Charts (plain HTML; hover or focus a mark for its value) ---------- */
function columnChart(items) {
  const f = fxFactor(), vals = items.map(x => x[1] * f), hi = Math.max(0, ...vals), lo = Math.min(0, ...vals);
  const raw = ((hi - lo) || 1) / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p, step = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
  const top = Math.ceil(hi / step) * step || (lo < 0 ? 0 : step), bot = Math.floor(lo / step) * step, span = top - bot;
  const pos = v => (v - bot) / span * 100, big = Math.max(Math.abs(top), Math.abs(bot)) >= 10000;
  const tick = v => v.toLocaleString('en-US', big ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 2 });
  const ticks = []; for (let i = 0; i <= Math.round(span / step); i++) ticks.push(bot + i * step);
  return `<div class="colchart"><div class="plot">${ticks.map(v => `<div class="gridline ${Math.abs(v) < step / 1e6 ? 'zero' : ''}" style="bottom:${pos(v)}%"><span>${tick(Math.abs(v) < step / 1e6 ? 0 : v)}</span></div>`).join('')}
    <div class="cols">${items.map(([lab, v], i) => { const a = pos(Math.min(0, vals[i])), h = Math.abs(vals[i]) / span * 100;
      return `<div class="col" tabindex="0" role="img" aria-label="${escapeHtml(lab)}: ${escapeHtml(money(v))}">${v ? `<i class="${v < 0 ? 'neg' : ''}" style="bottom:${a}%;height:max(2px,${h}%)"></i>` : ''}<span class="tip" style="bottom:${Math.min(82, a + h)}%"><b>${money(v)}</b>${escapeHtml(lab)}</span></div>`; }).join('')}</div></div>
    <div class="collabels">${items.map(([lab]) => `<span>${escapeHtml(lab)}</span>`).join('')}</div></div>`;
}
function barList(rows) { // rows: [label, value, shown value]
  const mx = Math.max(1, ...rows.map(r => r[1]));
  return `<div class="barlist">${rows.map(r => `<div class="barrow"><span class="nm" title="${escapeHtml(r[0])}">${escapeHtml(r[0])}</span><span class="vl mono">${r[2]}</span><span class="tr"><i style="width:${Math.max(1, r[1] / mx * 100)}%"></i></span></div>`).join('')}</div>`;
}
const shortDay = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/* ---------- Render helpers ---------- */
let _pointerDown = false;
document.addEventListener('pointerdown', () => { _pointerDown = true; }, true);
['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, () => { _pointerDown = false; }, true));
// Re-render after the current click/tab has landed, so leaving a field by clicking a button never swallows that click.
function renderSoon() {
  if (_pointerDown) document.addEventListener('pointerup', () => setTimeout(render, 0), { once: true });
  else setTimeout(render, 0);
}
function toggleMenu(id) {
  const el = document.getElementById('menu-' + id), open = el && !el.classList.contains('open');
  document.querySelectorAll('.menu.open').forEach(x => x.classList.remove('open'));
  if (open) el.classList.add('open');
}
document.addEventListener('click', (e) => { if (!e.target.closest('.menu')) document.querySelectorAll('.menu.open').forEach(x => x.classList.remove('open')); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (S.modal) { closeModal(); return; }
  document.querySelectorAll('.menu.open').forEach(x => x.classList.remove('open'));
  const sh = document.getElementById('app-shell'); if (sh) sh.classList.remove('nav-open');
});
function toggleNav() {
  const sh = document.getElementById('app-shell'); if (!sh) return;
  if (window.innerWidth <= 900) { sh.classList.toggle('nav-open'); return; }
  S.navMini = !sh.classList.contains('nav-mini');
  sh.classList.toggle('nav-mini', S.navMini); db.set('pref:navMini', S.navMini);
}
const NAV_GROUPS = [
  ['', ['dashboard']],
  ['Sell', ['pos', 'orders', 'invoices', 'payments', 'customers']],
  ['Stock', ['products', 'menu', 'purchases', 'inventory', 'suppliers']],
  ['Finance', ['expenses', 'gst', 'reports']],
  ['Manage', ['users', 'branches', 'audit', 'subscription', 'settings']]
];
// Everything here is read from the open business; nothing is stored.
function notifications() {
  const emp = S.session.employee, ok = (s) => userCanAccess(emp, s), out = [], n = (c, one, many) => `${c} ${c === 1 ? one : many}`;
  const orders = S.cur.business.type === 'Restaurant' && ok('orders') ? (S.cur.orders || []) : [];
  const ready = orders.filter(o => o.status === 'Ready' && !o.billed).length, fresh = orders.filter(o => o.status === 'New').length;
  if (ready) out.push({ ic: 'orders', t: `${n(ready, 'order is', 'orders are')} ready`, d: 'Serve or bill from Kitchen Orders', go: "go('orders')" });
  if (fresh) out.push({ ic: 'orders', t: n(fresh, 'new kitchen order', 'new kitchen orders'), d: 'Waiting to be accepted', go: "go('orders')" });
  const low = lowStockItems();
  if (low.length) out.push({ ic: 'alert', tone: 'warn', t: `${n(low.length, 'item is', 'items are')} low on stock`, d: low.slice(0, 3).map(p => p.name).join(', ') + (low.length > 3 ? ` and ${low.length - 3} more` : ''), go: ok('inventory') ? "go('inventory',{invStatus:'low'})" : '' });
  const held = (S.cur.heldOrders || []).length;
  if (held && ok('pos')) out.push({ ic: 'pause', t: n(held, 'sale on hold', 'sales on hold'), d: 'Resume from Point of Sale', go: "go('pos')" });
  const sub = S.cur.subscription, days = sub && sub.expiresAt ? Math.ceil((new Date(sub.expiresAt) - new Date()) / 86400000) : null;
  if (isAdmin() && days !== null && days <= 7) out.push({ ic: 'subscription', tone: 'warn', t: days < 0 ? 'Subscription has expired' : `Subscription ends in ${n(days, 'day', 'days')}`, d: 'Renew to keep selling', go: isBranch(S.cur.business) ? '' : "go('subscription')" });
  return out;
}

/* ---------- Dashboard ---------- */
function quickActionsHTML() {
  const emp = S.session.employee, ok = (s) => userCanAccess(emp, s), rest = S.cur.business.type === 'Restaurant', cat = rest ? 'menu' : 'products';
  const a = [
    ok('pos') && ['pos', 'New sale', "go('pos')", 'primary'],
    rest && ok('orders') && ['orders', 'Kitchen orders', "go('orders')"],
    ok(cat) && can('editProducts') && ['plus', rest ? 'Add menu item' : 'Add product', `go('${cat}');openProductModal()`],
    ok('inventory') && ['inventory', 'Stock in', "go('inventory');openStockModal()"],
    ok('customers') && ['customers', 'Add customer', "go('customers');openCustomerModal()"],
    ok('expenses') && ['expenses', 'Record expense', "go('expenses');openExpenseModal()"],
    ok('reports') && ['reports', 'View reports', "go('reports')"]
  ].filter(Boolean);
  return a.length ? `<div class="quick-actions">${a.map(x => `<button class="btn ${x[3] || 'outline'}" onclick="${x[2]}">${icon(x[0])}${x[1]}</button>`).join('')}</div>` : '';
}

function statList(title, rows) { return panel(title, `<dl class="statlist">${rows.map(r => `<div><dt>${r[0]}</dt><dd class="mono ${r[2] || ''}">${r[1]}</dd></div>`).join('')}</dl>`); }

// Products that appear in past sales or stock records are archived so history stays intact; unused ones are removed.
async function deleteProduct(id) {
  if (!can('editProducts')) { denied('delete products'); return; }
  const p = S.cur.products.find(x => x.id === id); if (!p) return;
  const has = (l) => (l || []).some(r => (r.items || r.cart || [r]).some(i => i.productId === id));
  const used = has(S.cur.transactions) || has(S.cur.inventory) || has(S.cur.orders) || has(S.cur.heldOrders);
  if (!confirm(used ? `Delete "${p.name}"? It has sales or stock history, so it will be archived: hidden from the POS and product list, with past records kept. You can restore it from the Archived filter.` : `Delete "${p.name}" permanently? This cannot be undone.`)) return;
  if (used) p.active = false; else S.cur.products = S.cur.products.filter(x => x.id !== id);
  logAudit(used ? 'Product archived' : 'Product deleted', p.name);
  await saveCollection('products'); render(); toast(used ? `${p.name} archived.` : `${p.name} deleted.`);
}
async function restoreProduct(id) {
  if (!can('editProducts')) { denied('restore products'); return; }
  const p = S.cur.products.find(x => x.id === id); if (!p) return;
  p.active = true; logAudit('Product restored', p.name);
  await saveCollection('products'); render(); toast(`${p.name} restored.`);
}

function stockTableHTML() {
  const q = (S.ui.invQ || '').trim().toLowerCase(), st = S.ui.invStatus || '';
  const rows = S.cur.products.filter(p => p.active !== false && (!q || (p.name + ' ' + (p.barcode || '') + ' ' + (p.category || '')).toLowerCase().includes(q)) && (!st || (st === 'out' ? p.stock <= 0 : p.stock <= Number(p.minStock || 0))));
  return `<div class="table-wrap"><table><thead><tr><th>Product</th><th>Status</th><th class="num">Stock</th><th class="num">Min</th><th class="num">Purchase price</th><th class="num">Selling price</th><th class="num">Margin</th><th>Batch</th><th>Expiry</th></tr></thead><tbody>
    ${rows.map(p => `<tr><td><div class="cell-main">${thumbHTML(p, 'sm')}<b>${escapeHtml(p.name)}</b></div></td><td>${stockPill(p)}</td><td class="mono num strong nowrap">${p.stock} ${escapeHtml(p.unit || '')}</td><td class="mono num dim">${p.minStock || 0}</td><td class="mono num">${money(p.purchasePrice || 0)}</td><td class="mono num">${money(p.sellPrice)}</td><td class="mono num">${marginHTML(p)}</td><td class="mono dim">${escapeHtml(p.batchNo || '—')}</td><td class="nowrap dim">${p.expiryDate ? fmtDate(p.expiryDate) : '—'}</td></tr>`).join('') || `<tr><td colspan="9" class="empty-state">${q || st ? 'No products match these filters.' : 'No products yet.'}</td></tr>`}
  </tbody></table></div>`;
}

/* ---------- POS ---------- */
function posGrandTotal() { return round2(cartTotals(S.ui.cart, true).total + (Number(S.ui.charges) || 0)); }
// A payment method picked with one tap covers the whole bill and follows it when the cart changes.
function syncAutoPayment() {
  const l = S.ui.payLines;
  if (l.length !== 1 || !l[0].auto) return;
  if (!S.ui.cart.length) { S.ui.payLines = []; return; }
  l[0].amount = posGrandTotal(); updateChange(l[0]);
}
function updateChange(p) { const r = Number(p.cashReceived) || 0; p.changeGiven = p.method === 'Cash' && r > p.amount ? round2(r - p.amount) : 0; }
function quickPay(method) {
  ensurePosState();
  if (!S.ui.cart.length) return;
  if (method === 'Credit' && !S.ui.customerId) { toast('Select a customer before adding a credit payment.'); return; }
  if (S.ui.payLines.length === 1 && S.ui.payLines[0].auto) S.ui.payLines = [];
  const l = S.ui.payLines, due = round2(posGrandTotal() - l.reduce((s, p) => s + Number(p.amount), 0));
  if (l.length && due <= 0) { toast('The bill is already covered. Lower an amount first to split it.'); return; }
  l.push({ method, amount: due, cashReceived: '', chargesFee: 0, bankName: '', journalNo: '', remarks: '', changeGiven: 0, auto: !l.length });
  render();
}
function setPayAmount(idx, v) { const p = S.ui.payLines[idx]; if (!p) return; p.amount = Math.max(0, round2(Number(v) || 0)); p.auto = false; updateChange(p); renderSoon(); }
function setPayText(idx, field, v) {
  const p = S.ui.payLines[idx]; if (!p) return;
  p[field] = v;
  if (field === 'cashReceived') { updateChange(p); const el = document.getElementById('pay-change-' + idx); if (el) el.innerHTML = changeText(p); }
}
function changeText(p) {
  const r = Number(p.cashReceived) || 0;
  return !r ? 'Exact amount' : r < p.amount ? `<span class="bad">Short by ${money(round2(p.amount - r))}</span>` : `Change <b class="mono">${money(p.changeGiven)}</b>`;
}
function finishSale() {
  syncAutoPayment();
  const short = S.ui.payLines.find(p => p.method === 'Cash' && Number(p.cashReceived) > 0 && Number(p.cashReceived) < p.amount);
  if (short) { toast('Cash received is less than the amount owed.'); return; }
  completeSale();
}
function payIcon(m) { return m === 'Cash' ? 'cash' : m === 'Card' ? 'payments' : m === 'Bank' ? 'bank' : m === 'Credit' ? 'customers' : 'phone'; }
function posEnter(value) {
  const v = value.trim(), q = v.toLowerCase(); if (!v) return;
  const hit = S.cur.products.find(p => p.active !== false && (String(p.barcode || '').toLowerCase() === q || p.name.toLowerCase() === q));
  if (hit) { S.ui.posQ = ''; addToCart(hit.id); return; }
  if (openInvoiceByScan(v)) return;
  S.ui.posQ = v; searchEnter();
  const si = document.getElementById('scan-input'); if (si && si.value) si.select(); // the next scan replaces the text
}

function setPosCat(i) { S.ui.posCat = i < 0 ? '' : posCategories()[i]; renderPosProductsTable(); const el = document.getElementById('pos-products-table'); if (el) el.scrollTop = 0; }
function posCategories() { return [...new Set(S.cur.products.filter(p => p.active !== false).map(p => (p.category || '').trim() || 'Uncategorized'))].sort((a, b) => a.localeCompare(b)); }
function navConfig(type) {
  const common = [
    { s: 'dashboard', label: 'Dashboard' },
    { s: 'pos', label: 'Point of Sale' },
  ];
  const restaurantOnly = [{ s: 'orders', label: 'Kitchen Orders' }, { s: 'menu', label: 'Menu' }];
  const groceryOnly = [{ s: 'products', label: 'Products' }, { s: 'purchases', label: 'Purchases' }];
  const rest = [
    { s: 'inventory', label: 'Inventory' },
    { s: 'invoices', label: 'Sales History' },
    { s: 'payments', label: 'Payments' },
    { s: 'customers', label: 'Customers' },
    { s: 'suppliers', label: 'Suppliers' },
    { s: 'expenses', label: 'Expenses' },
    { s: 'gst', label: 'GST / Tax' },
    { s: 'reports', label: 'Reports' },
    { s: 'users', label: 'Employees' },
    { s: 'branches', label: 'Branches' },
    { s: 'audit', label: 'Audit Log' },
    { s: 'subscription', label: 'Subscription' },
    { s: 'settings', label: 'Settings' },
  ];
  const all = [...common, ...(type === 'Restaurant' ? restaurantOnly : groceryOnly), ...rest];
  return all.filter(n => userCanAccess(S.session.employee, n.s) && (n.s !== 'branches' || branchOwner()) && !(n.s === 'subscription' && isBranch(S.cur.business)));
}
function lowStockItems() {
  return (S.cur.products || []).filter(p => p.active !== false && Number(p.stock) <= Number(p.minStock || 0));
}

function shell(innerHTML) {
  const biz = S.cur.business, emp = S.session.employee, st = subStatusOf(S.cur.subscription);
  const nav = navConfig(biz.type), by = Object.fromEntries(nav.map(n => [n.s, n])), who = emp.name || emp.username, notes = notifications();
  const active = S.screen === 'receipt' ? 'invoices' : S.screen;
  const low = lowStockItems().length;
  const item = (n) => `<button class="nav-item ${active === n.s ? 'active' : ''}" ${active === n.s ? 'aria-current="page"' : ''} onclick="go('${n.s}')" title="${escapeHtml(t(n.label))}">${icon(n.s)}<span class="lbl">${t(n.label)}</span>${n.s === 'inventory' && low ? `<span class="nav-badge" title="Low-stock items">${low}</span>` : ''}</button>`;
  return `
  <div id="app-shell" class="${S.navMini ? 'nav-mini' : ''} ${S.screen === 'pos' ? 'pos-mode' : ''}">
    <div class="nav-scrim" onclick="toggleNav()"></div>
    <aside class="sidebar">
      <div class="brand"><img src="${biz.logo || brandLogo()}" alt=""><div class="brand-text"><div class="mark">${escapeHtml(biz.name)}</div><div class="sub">${isBranch(biz) ? escapeHtml(biz.branchName || 'Branch') : biz.type === 'Restaurant' ? 'Restaurant &amp; café' : 'Grocery store'}</div></div></div>
      <nav class="nav-list" data-keep="nav" aria-label="Main">
      ${NAV_GROUPS.map(([label, keys]) => { const list = keys.filter(k => by[k]); return list.length ? `<div class="nav-group">${label ? `<div class="nav-section-label">${label}</div>` : ''}${list.map(k => item(by[k])).join('')}</div>` : ''; }).join('')}
      </nav>
      <div class="sidebar-foot"><span class="mono">${escapeHtml(biz.businessId)}</span><span>POS SYSTEM</span></div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn" onclick="toggleNav()" aria-label="Toggle menu">${icon('sidebar')}</button>
        <h1>${screenTitle()}</h1>
        <div class="topbar-right">
          ${st === 'Active' ? '' : `<span class="sub-badge ${st.toLowerCase()}">${st}</span>`}
          ${branchSwitcherHTML()}${currencyPicker('top', dispCur(), { handler: 'setDisplayCurrency', compact: true, right: true })}
          <div class="menu" id="menu-notif"><button class="icon-btn" onclick="toggleMenu('notif')" aria-label="Notifications (${notes.length})">${icon('bell')}${notes.length ? `<span class="dot-badge">${notes.length}</span>` : ''}</button>
            <div class="menu-pop notif"><div class="menu-title">Notifications</div>${notes.map(n => `<button class="notif-row" ${n.go ? `onclick="${n.go}"` : 'disabled'}><span class="kpi-ic ${n.tone || ''}">${icon(n.ic, 16)}</span><span><b>${escapeHtml(n.t)}</b><small>${escapeHtml(n.d)}</small></span></button>`).join('') || '<div class="empty-state">You’re all caught up.</div>'}</div></div>
          ${by.settings ? `<button class="icon-btn hide-sm" onclick="go('settings')" aria-label="Settings" title="Settings">${icon('settings')}</button>` : ''}
          <div class="menu" id="menu-user"><button class="user-btn" onclick="toggleMenu('user')" aria-label="Account menu">${avatar(who)}<span class="user-text"><b>${escapeHtml(who)}</b><small>${escapeHtml(emp.role)}</small></span>${icon('chevron', 16)}</button>
            <div class="menu-pop"><div class="menu-title">${escapeHtml(who)}<small>${escapeHtml(emp.role)} · ${escapeHtml(biz.name)}</small></div>
              ${by.settings ? `<button class="menu-item" onclick="go('settings')">${icon('settings')}Settings</button>` : ''}
              <button class="menu-item" onclick="toggleMenu('user');openPasswordModal()">${icon('key')}${emp.password ? 'Change password' : 'Create password'}</button>
              <button class="menu-item danger" onclick="logout()">${icon('logout')}${t('Log out')}</button></div></div>
        </div>
      </header>
      ${emp.password ? '' : `<div class="pw-banner">${icon('key')}<span><b>Your account has no password yet.</b> Anyone who knows your business email can sign in.</span><button class="btn sm outline" onclick="openPasswordModal()">Create password</button></div>`}
      <main class="content">${innerHTML}</main>
    </div>
  </div>`;
}
function screenTitle() {
  const map = { dashboard: 'Dashboard', pos: 'Point of Sale', products: 'Products', menu: 'Menu',
    inventory: 'Inventory', invoices: 'Sales History', customers: 'Customers', suppliers: 'Suppliers',
    expenses: 'Expenses', gst: 'GST / Tax Reports', reports: 'Sales Reports', users: 'Employees',
    subscription: 'Subscription', renew: 'Subscription', branches: 'Branches', settings: 'Settings', purchases: 'Purchases',
    orders: 'Kitchen Orders', payments: 'Payment Reports', receipt: 'Receipt', audit: 'Audit Log' };
  return t(map[S.screen] || '');
}

function requiresActiveSub() {
  const st = subStatusOf(S.cur.subscription);
  const restricted = ['pos', 'invoices', 'gst', 'reports', 'orders', 'payments'];
  return restricted.includes(S.screen) && st !== 'Active' && st !== 'Trial';
}
function blockedScreen() {
  return `<div class="card" style="max-width:520px;margin:40px auto;text-align:center;">
    <h2 style="margin-top:0;">Subscription ${subStatusOf(S.cur.subscription)}</h2>
    <p style="color:var(--muted);">This feature is restricted while your subscription is inactive.</p>
    <button class="btn primary" onclick="go('renew')">Renew or upgrade</button>
  </div>`;
}

/* ============================================================
   DASHBOARD
   ============================================================ */
// Which dashboard "lens" each role sees. Admin/Manager get everything (unchanged
// behaviour); other roles get a smaller, relevant-to-their-job subset instead of
// the full financial + inventory + floor picture.
const DASHBOARD_ROLE_VIEW = {
  Admin: 'full', Manager: 'full',
  Accountant: 'finance',
  Cashier: 'sales',
  'Inventory Officer': 'inventory', Storekeeper: 'inventory',
  Waiter: 'floor', 'Kitchen Staff': 'floor'
};
function dashboardViewFor() {
  const role = S.session && S.session.employee ? S.session.employee.role : 'Admin';
  return DASHBOARD_ROLE_VIEW[role] || 'full';
}
function screenDashboard() {
  const view = dashboardViewFor(), role = S.session.employee.role, today = todayISO();
  const ok = (s) => userCanAccess(S.session.employee, s);
  const done = S.cur.transactions.filter(t => t.status === 'Completed');
  const txns = done.filter(t => t.date === today), sum = (l, k) => l.reduce((s, x) => s + Number(x[k] || 0), 0);
  const yd = new Date(); yd.setDate(yd.getDate() - 1); const yTx = done.filter(t => t.date === yd.toISOString().slice(0, 10));
  const activeP = S.cur.products.filter(p => p.active !== false), low = lowStockItems(), out = activeP.filter(p => p.stock <= 0);
  const customers = S.cur.customers.filter(c => c.active !== false).length;
  const pending = (S.cur.orders || []).filter(o => !['Served', 'Cancelled'].includes(o.status)).length;
  const units = {}; done.forEach(t => t.items.forEach(i => { units[i.name] = (units[i.name] || 0) + i.qty; }));
  const top = Object.entries(units).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const recent = [...S.cur.transactions].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 7);

  const kSales = kpi("Today's sales", money(sum(txns, 'total')), { icon: 'cash', sub: `Yesterday ${money(sum(yTx, 'total'))}` });
  const kTx = kpi('Transactions today', txns.length, { icon: 'invoices', sub: `Yesterday ${yTx.length}` });
  const kProd = kpi('Total products', activeP.length, { icon: 'products', sub: `${out.length} out of stock` });
  const kLow = kpi('Low-stock products', low.length, { icon: 'alert', tone: low.length ? 'warn' : 'good', sub: low.length ? 'At or below minimum' : 'All above minimum' });
  const kPend = kpi('Pending orders', pending, { icon: 'clock' }), kCust = kpi('Customers', customers, { icon: 'customers' });
  const kProfit = kpi("Today's profit (est.)", money(estimatedProfitFor(txns, today, today)), { small: 1 }), kGst = kpi('GST collected today', money(sum(txns, 'taxAmount')), { small: 1 });
  const kExp = kpi("Today's expenses", money(sum(S.cur.expenses.filter(e => e.date === today), 'amount')), { small: 1 });
  const cards = (...k) => `<div class="grid cols-4">${k.join('')}</div>`;

  const recentPanel = panel('Recent transactions', `<div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Status</th><th class="num">Total</th></tr></thead><tbody>
    ${recent.map(t => `<tr class="clickable" onclick="go('receipt',{invoiceNo:'${t.id}'})"><td class="mono strong">${t.invoiceNo}</td><td class="nowrap">${fmtDate(t.date)} ${t.time || ''}</td><td>${escapeHtml(customerName(t.customerId))}</td><td>${statusPill(t.status)}</td><td class="mono num strong">${money(t.total)}</td></tr>`).join('') || `<tr><td colspan="5" class="empty-state">No transactions yet. Start a new sale to record the first one.</td></tr>`}
  </tbody></table></div>`, ok('invoices') ? `<button class="link-btn" onclick="go('invoices')">View all</button>` : '');
  const lowPanel = panel('Low stock', low.length ? `<div class="mini-list">${[...low].sort((a, b) => a.stock - b.stock).slice(0, 7).map(p => `<div class="mini-row">${thumbHTML(p, 'sm')}<span class="grow"><b>${escapeHtml(p.name)}</b><small>${escapeHtml(p.category || 'Uncategorized')} · minimum ${p.minStock || 0}</small></span><span class="mono strong ${p.stock <= 0 ? 'bad' : 'warnc'}">${p.stock} ${escapeHtml(p.unit || '')}</span></div>`).join('')}</div>` : '<div class="empty-state">Every product is above its minimum level.</div>',
    ok('inventory') ? `<button class="link-btn" onclick="go('inventory',{invStatus:'low'})">Open inventory</button>` : '');
  const topPanel = panel('Top-selling products', top.length ? barList(top.map(([n, q]) => [n, q, `${q} sold`])) : '<div class="empty-state">No sales recorded yet.</div>');
  const extra = S.cur.business.type === 'Restaurant' ? restaurantDashboardExtra() : groceryDashboardExtra();
  const kitchen = (() => {
    const q = (S.cur.orders || []).filter(o => ['New', 'Accepted', 'Preparing', 'Ready'].includes(o.status)).slice(0, 8);
    return panel('Open kitchen tickets', `<div class="table-wrap"><table><thead><tr><th>Ticket</th><th>Type</th><th>Status</th><th>Items</th></tr></thead><tbody>
      ${q.map(o => `<tr><td class="mono strong">${escapeHtml(o.orderNo || o.id)}</td><td>${escapeHtml(o.orderType || '—')}${o.table ? ' · Table ' + escapeHtml(o.table) : ''}</td><td>${statusPill(o.status)}</td><td>${(o.items || []).map(i => `${i.qty}× ${escapeHtml(i.name)}`).join(', ')}</td></tr>`).join('') || `<tr><td colspan="4" class="empty-state">No open kitchen tickets right now.</td></tr>`}
    </tbody></table></div>`, `<button class="link-btn" onclick="go('orders')">View all</button>`);
  })();
  const head = `<div class="dash-head"><div><div class="hello">${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</div>${view === 'full' ? '' : `<div class="hint">Showing the ${escapeHtml(role)} view.</div>`}</div>${quickActionsHTML()}</div>`;
  const wide = (a, b) => `<div class="split">${a}${b}</div>`;
  let body;
  if (view === 'finance') body = cards(kSales, kTx, kProfit, kGst) + dashboardCharts() + recentPanel + cards(kExp, kpi('Total products', activeP.length, { small: 1 }), kpi('Customers', customers, { small: 1 }), kpi('Pending orders', pending, { small: 1 }));
  else if (view === 'sales') body = cards(kSales, kTx, kPend, kCust) + wide(recentPanel, lowPanel);
  else if (view === 'inventory') body = cards(kProd, kLow, kPend, kCust) + wide(topPanel, lowPanel) + extra;
  else if (view === 'floor') body = extra + kitchen;
  else body = cards(kSales, kTx, kProd, kLow) + dashboardCharts() + wide(recentPanel, lowPanel) + cards(kProfit, kGst, kExp, kpi('Customers', customers, { small: 1, sub: `${pending} pending order${pending === 1 ? '' : 's'}` })) + `<div class="split even">${topPanel}${extra}</div>`;
  return `<div class="stack">${head}${body}</div>`;
}
function customerName(id) { const c = S.cur.customers.find(c => c.id === id); return c ? c.name : 'Walk-in'; }

function dashboardCharts() {
  const daily = {}; S.cur.transactions.filter(t => t.status === 'Completed').forEach(t => { daily[t.date] = (daily[t.date] || 0) + Number(t.total || 0); });
  const days = []; for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); const k = d.toISOString().slice(0, 10); days.push([shortDay(k), daily[k] || 0]); }
  const total = days.reduce((s, d) => s + d[1], 0), byPay = {};
  (S.cur.payments || []).filter(p => p.date === todayISO()).forEach(p => { byPay[p.method] = (byPay[p.method] || 0) + Number(p.amount || 0); });
  const pays = Object.entries(byPay).sort((a, b) => b[1] - a[1]);
  return `<div class="split">
    ${panel('Sales, last 7 days', total ? columnChart(days) : '<div class="empty-state">No completed sales in the last 7 days.</div>', `<span class="panel-figure mono">${money(total)}</span>`)}
    ${panel('Payment methods today', pays.length ? barList(pays.map(([m, v]) => [m, v, money(v)])) : '<div class="empty-state">No payments taken today.</div>')}
  </div>`;
}

function restaurantDashboardExtra() {
  const active = (S.cur.orders || []).filter(o => o.status !== 'Served' && o.status !== 'Cancelled');
  const tables = new Set(active.filter(o => o.orderType === 'Dine-in' && o.table).map(o => o.table)), kitchen = active.filter(o => ['New', 'Accepted', 'Preparing'].includes(o.status)).length;
  return statList('Restaurant floor', [['Active tables', tables.size], ['Pending kitchen orders', kitchen, kitchen ? 'warnc' : ''], ['Dine-in orders', active.filter(o => o.orderType === 'Dine-in').length], ['Takeaway orders', active.filter(o => o.orderType === 'Takeaway').length]]);
}
function groceryDashboardExtra() {
  const value = S.cur.products.reduce((s, p) => s + (p.purchasePrice || 0) * (p.stock || 0), 0), by = {};
  S.cur.transactions.filter(t => t.status === 'Completed' && t.date === todayISO()).forEach(t => t.items.forEach(i => { by[i.name] = (by[i.name] || 0) + i.qty; }));
  const fast = Object.entries(by).sort((a, b) => b[1] - a[1])[0], since = new Date(Date.now() - 30 * 86400000).toISOString();
  return statList('Stock snapshot', [['Inventory value (at cost)', money(value)], ['Fastest-moving today', fast ? escapeHtml(fast[0]) : '—'], ['Purchases, last 30 days', (S.cur.inventory || []).filter(m => m.type === 'Purchase' && m.at >= since).length], ['Low-stock products', lowStockCount(), lowStockCount() ? 'warnc' : '']]);
}
function lowStockCount() { return S.cur.products.filter(p => p.stock <= p.minStock && p.active !== false).length; }

/* ============================================================
   PRODUCTS / MENU + EXCEL-STYLE IMPORT
   ============================================================ */
function productFields() {
  const taxOpts = activeTaxRates().map(t => [t.id, `${t.name} (${t.rate}%)`]);
  return [
    { name: 'name', label: 'Product name' },
    { name: 'image', label: 'Photo', type: 'image', required: false },
    { name: 'barcode', label: 'Barcode', required: false, placeholder: 'Auto-generated if left blank' },
    { name: 'category', label: 'Category' },
    { name: 'purchasePrice', label: 'Purchase price', type: 'number', step: '0.01' },
    { name: 'sellPrice', label: 'Selling price', type: 'number', step: '0.01' },
    { name: 'manualGstRate', label: 'GST rate (%) — enter manually', type: 'number', step: '0.01', default: 0, required: false },
    { name: 'unit', label: 'Unit', type: 'select', options: ['pc', 'kg', 'g', 'l', 'ml', 'plate', 'box'] },
    { name: 'stock', label: 'Opening stock', type: 'number' },
    { name: 'minStock', label: 'Minimum stock', type: 'number' },
    { name: 'supplierId', label: 'Supplier', type: 'select', options: [['', 'None'], ...S.cur.suppliers.map(s => [s.id, s.name])] },
    { name: 'batchNo', label: 'Batch number', required: false },
    { name: 'expiryDate', label: 'Expiry date', type: 'date', required: false },
  ];
}
function screenProducts() {
  const rest = S.cur.business.type === 'Restaurant', edit = can('editProducts');
  const cats = [...new Set(S.cur.products.map(p => (p.category || '').trim() || 'Uncategorized'))].sort((a, b) => a.localeCompare(b));
  const sel = (id, key, opts) => `<select id="${id}" aria-label="Filter" onchange="S.ui.${key}=this.value;renderProductsTable()">${opts.map(([v, l]) => `<option value="${escapeHtml(v)}" ${(S.ui[key] || '') === v ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select>`;
  return `
  <div class="toolbar">
    ${searchBox(`id="product-search" placeholder="Search by name or barcode" value="${escapeHtml(S.ui.q || '')}" oninput="S.ui.q=this.value;renderProductsTable()"`)}
    ${sel('p-cat', 'pCat', [['', 'All categories'], ...cats.map(c => [c, c])])}
    ${sel('p-status', 'pStatus', [['', 'All stock levels'], ['ok', 'In stock'], ['low', 'Low stock'], ['out', 'Out of stock'], ['archived', 'Archived']])}
    <div class="segmented icons"><button class="${S.view.products === 'table' ? 'on' : ''}" ${S.view.products === 'table' ? '' : `onclick="toggleView('products')"`} aria-label="Table view" title="Table view">${icon('list')}</button><button class="${S.view.products === 'grid' ? 'on' : ''}" ${S.view.products === 'grid' ? '' : `onclick="toggleView('products')"`} aria-label="Grid view" title="Grid view">${icon('grid')}</button></div>
    <span class="spacer"></span>
    ${can('export') ? `<div class="menu" id="menu-io"><button class="btn outline" onclick="toggleMenu('io')">Import / export${icon('chevron', 16)}</button><div class="menu-pop">
      ${edit ? `<label class="menu-item">${icon('upload')}Import from Excel (CSV)<input type="file" accept=".csv" hidden onchange="handleImportFile(event)"></label>
      <button class="menu-item" onclick="downloadTemplate()">${icon('invoices')}Download import template</button>` : ''}
      <button class="menu-item" onclick="exportCollectionCsv('products')">${icon('download')}Export to Excel (CSV)</button></div></div>` : ''}
    ${edit ? `<button class="btn primary" onclick="openProductModal()">${icon('plus')}Add ${rest ? 'menu item' : 'product'}</button>` : ''}
  </div>
  <div id="import-summary"></div>
  <div id="products-table">${productsTableHTML(S.cur.products)}</div>`;
}
function productsTableHTML(list) {
  const q = (S.ui.q || '').trim().toLowerCase(), cat = S.ui.pCat || '', st = S.ui.pStatus || '', edit = can('editProducts');
  const noun = S.cur.business.type === 'Restaurant' ? 'menu item' : 'product', catOf = x => (x.category || '').trim() || 'Uncategorized';
  const rows = list.filter(x => (st === 'archived' ? x.active === false : x.active !== false) && (!q || (x.name + ' ' + (x.barcode || '')).toLowerCase().includes(q)) && (!cat || catOf(x) === cat)
    && (st !== 'low' || (x.stock > 0 && x.stock <= Number(x.minStock || 0))) && (st !== 'out' || x.stock <= 0) && (st !== 'ok' || x.stock > Number(x.minStock || 0)))
    .sort((a, b) => catOf(a).localeCompare(catOf(b)) || a.name.localeCompare(b.name));
  if (!rows.length) return `<div class="panel empty-state">${q || cat || st ? `No ${noun}s match these filters.` : `No ${noun}s yet. Add one or import a list.`}</div>`;
  const acts = x => !edit ? '' : `<span class="actions">${x.active === false ? `<button class="icon-btn sm" title="Restore" aria-label="Restore ${escapeHtml(x.name)}" onclick="event.stopPropagation();restoreProduct('${x.id}')">${icon('restore', 16)}</button>` : ''}<button class="icon-btn sm" title="Edit" aria-label="Edit ${escapeHtml(x.name)}" onclick="event.stopPropagation();openProductModal('${x.id}')">${icon('edit', 16)}</button>${x.active === false ? '' : `<button class="icon-btn sm danger" title="Delete" aria-label="Delete ${escapeHtml(x.name)}" onclick="event.stopPropagation();deleteProduct('${x.id}')">${icon('trash', 16)}</button>`}</span>`;
  const count = `<div class="list-count">${rows.length} ${noun}${rows.length === 1 ? '' : 's'}</div>`;
  if (S.view.products === 'grid') return count + `<div class="tile-grid">${rows.map(x => `
      <div class="item-tile ${edit ? '' : 'static'}" ${edit ? `onclick="openProductModal('${x.id}')"` : ''}>
        <div class="thumb">${x.image ? `<img src="${escapeHtml(x.image)}" alt="">` : initials(x.name)}</div>
        <div class="tile-body"><small>${escapeHtml(catOf(x))}</small><div class="nm">${escapeHtml(x.name)}</div>
        <div class="row between"><span class="pr mono">${money(x.sellPrice)}</span>${stockPill(x)}</div>
        <div class="tile-foot"><span>${x.stock} ${escapeHtml(x.unit || '')} · GST ${taxLabel(x.taxId)}</span>${acts(x)}</div></div>
      </div>`).join('')}</div>`;
  return count + `<div class="table-wrap"><table><thead><tr><th>Product</th><th>SKU / barcode</th><th>Category</th><th class="num">Cost</th><th class="num">Price</th><th class="num">Margin</th><th class="num">GST</th><th class="num">Stock</th><th>Status</th><th></th></tr></thead><tbody>
      ${rows.map(x => `<tr><td><div class="cell-main">${thumbHTML(x)}<b>${escapeHtml(x.name)}</b></div></td><td class="mono dim">${escapeHtml(x.barcode || '—')}</td><td>${escapeHtml(catOf(x))}</td>
        <td class="mono num dim">${money(x.purchasePrice || 0)}</td><td class="mono num strong">${money(x.sellPrice)}</td><td class="mono num">${marginHTML(x)}</td><td class="num">${taxLabel(x.taxId)}</td>
        <td class="mono num nowrap">${x.stock} ${escapeHtml(x.unit || '')}</td><td>${x.active === false ? '<span class="pill">Archived</span>' : stockPill(x)}</td><td>${acts(x)}</td></tr>`).join('')}
    </tbody></table></div>`;
}
function toggleView(k) { S.view[k] = S.view[k] === 'grid' ? 'table' : 'grid'; render(); }
function renderProductsTable() {
  const el = document.getElementById('products-table');
  if (el) el.innerHTML = productsTableHTML(S.cur.products);
}
function taxLabel(id) { const t = S.cur.taxrates.find(t => t.id === id); return t ? `${t.rate}%` : '—'; }
function openProductModal(id) {
  if (!can('editProducts')) { denied('add or edit products'); return; }
  const existing = id ? S.cur.products.find(p => p.id === id) : {};
  const prevPrice = existing.sellPrice;
  const productInitial = id ? { ...existing, manualGstRate: existing.manualGstRate ?? ((S.cur.taxrates.find(t=>t.id===existing.taxId)||{}).rate || 0) } : { manualGstRate: 0 };
  openFormModal(id ? 'Edit product' : 'Add product', productFields(), async (vals) => {
    const manualRate = Number(vals.manualGstRate || 0);
    let tax = S.cur.taxrates.find(t => Number(t.rate) === manualRate);
    if (!tax) {
      tax = { id: uid('tax_'), name: `Manual GST ${manualRate}%`, rate: manualRate, mode: 'exclusive', active: true, isDefault: false, effectiveDate: todayISO() };
      S.cur.taxrates.push(tax);
      await saveCollection('taxrates');
    }
    vals.taxId = tax.id;
    vals.manualGstRate = manualRate;
    if (id) {
      Object.assign(existing, vals);
      if (prevPrice !== undefined && Number(prevPrice) !== Number(vals.sellPrice)) logAudit('Price changed', `${vals.name}: ${money(prevPrice)} → ${money(vals.sellPrice)}`);
      else logAudit('Product changed', vals.name);
    } else {
      vals.barcode = vals.barcode || generateProductBarcode();
      if (S.cur.products.some(p => p.barcode === vals.barcode)) { toast('A product with this barcode already exists.'); return; }
      S.cur.products.push({ id: uid('prod_'), active: true, ...vals });
      logAudit('Product created', `${vals.name} — Barcode ${vals.barcode}`);
    }
    await saveCollection('products');
    render();
    toast('Product saved.');
  }, productInitial, true);
}
function downloadTemplate() {
  const header = 'Product Name,Barcode,Category,Purchase Price,Selling Price,GST Rate,Unit,Opening Stock,Minimum Stock,Supplier\n';
  downloadBlob(header, 'nimbus-product-template.csv');
}
function downloadBlob(content, filename, mime) {
  if (!can('export')) { denied('export data'); return; }
  const blob = new Blob([content], { type: mime || 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
function handleImportFile(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const rows = String(reader.result).split(/\r?\n/).filter(r => r.trim());
    const header = rows.shift();
    let created = 0, updated = 0, errors = [];
    for (const [i, r] of rows.entries()) {
      const cols = r.split(',');
      if (cols.length < 5) { errors.push(`Row ${i + 2}: not enough columns`); continue; }
      const [name, barcode, category, purchasePrice, sellPrice, taxRate, unit, stock, minStock, supplier] = cols;
      if (!name) { errors.push(`Row ${i + 2}: missing product name`); continue; }
      const tax = S.cur.taxrates.find(t => Number(t.rate) === Number(taxRate)) || defaultTaxRate();
      const generatedBarcode = (barcode || '').trim() || generateProductBarcode();
      const existing = S.cur.products.find(p => p.barcode === generatedBarcode);
      const rec = {
        name: name.trim(), barcode: generatedBarcode, category: (category || '').trim(),
        purchasePrice: Number(purchasePrice) || 0, sellPrice: Number(sellPrice) || 0, taxId: tax ? tax.id : '',
        unit: (unit || 'pc').trim(), stock: Number(stock) || 0, minStock: Number(minStock) || 0, active: true
      };
      if (existing) { Object.assign(existing, rec); updated++; }
      else { S.cur.products.push({ id: uid('prod_'), ...rec }); created++; }
    }
    await saveCollection('products');
    document.getElementById('import-summary').innerHTML = `<div class="card" style="border-color:#BFE3D3;background:#F1FAF6;margin-bottom:12px;font-size:13px;">
      Import complete — ${created} created, ${updated} updated${errors.length ? `, ${errors.length} rows skipped` : ''}.
      ${errors.length ? `<ul style="margin:6px 0 0;">${errors.slice(0,5).map(x=>`<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
    </div>`;
    e.target.value = '';
    renderProductsTable();
  };
  reader.readAsText(file);
}
function exportCollectionCsv(name) {
  const rows = { products: S.cur.products, customers: S.cur.customers, suppliers: S.cur.suppliers, expenses: S.cur.expenses };
  const data = rows[name] || [];
  if (!data.length) { toast('Nothing to export yet.'); return; }
  const keys = Object.keys(data[0]);
  const csv = [keys.join(','), ...data.map(r => keys.map(k => JSON.stringify(r[k] ?? '')).join(','))].join('\n');
  downloadBlob(csv, `${name}.csv`);
}

/* ============================================================
   INVENTORY
   ============================================================ */
function screenInventory() {
  const cur = S.cur.business, hqId = cur.parentId || cur.businessId;
  const multi = S.businessesIndex.some(b => b.parentId === hqId && b.active !== false);
  if (!S.ui.invTab) { S.ui.invTab = S.screen === 'purchases' ? 'moves' : 'stock'; if (S.screen === 'purchases') S.ui.mvType = 'Purchase'; }
  const tab = S.ui.invTab, act = S.cur.products.filter(p => p.active !== false), low = act.filter(p => p.stock > 0 && p.stock <= Number(p.minStock || 0)).length, out = act.filter(p => p.stock <= 0).length;
  const in30 = new Date(); in30.setDate(in30.getDate() + 30);
  const expiring = act.filter(p => p.expiryDate && new Date(p.expiryDate) <= in30).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  const tabs = [['stock', 'Current stock'], ['moves', 'Movements'], ['prices', 'Old vs new prices'], ['expiry', `Expiring soon${expiring.length ? ` (${expiring.length})` : ''}`], ...(multi ? [['company', 'All branches']] : [])];
  let body;
  if (tab === 'moves') {
    const types = [...new Set(['Purchase', ...S.cur.inventory.map(m => m.type)])];
    const moves = S.cur.inventory.filter(m => !S.ui.mvType || m.type === S.ui.mvType).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100);
    body = `<div class="toolbar"><select id="mv-type" aria-label="Movement type" onchange="S.ui.mvType=this.value;render()"><option value="">All movement types</option>${types.map(x => `<option ${S.ui.mvType === x ? 'selected' : ''}>${escapeHtml(x)}</option>`).join('')}</select><span class="hint">Latest 100 records</span></div>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>Product</th><th>Type</th><th class="num">Qty</th><th class="num">Purchase price</th><th class="num">Selling price</th><th>Note</th></tr></thead><tbody>
    ${moves.map(m => `<tr><td>${fmtDate(m.at)}</td><td class="strong">${escapeHtml(productName(m.productId))}</td><td>${escapeHtml(m.type)}</td><td class="mono num strong ${m.qty < 0 ? 'bad' : 'goodc'}">${m.qty > 0 ? '+' : ''}${m.qty}</td><td class="mono num">${m.cost != null ? money(m.cost) : '—'}</td><td class="mono num">${m.sell != null ? money(m.sell) : '—'}</td><td class="dim">${escapeHtml(m.note || '')}</td></tr>`).join('') || `<tr><td colspan="7" class="empty-state">No stock movements of this type yet.</td></tr>`}
    </tbody></table></div>`;
  } else if (tab === 'prices') body = oldNewStockHTML();
  else if (tab === 'company') body = companyMovesHTML();
  else if (tab === 'expiry') body = `<div class="table-wrap"><table><thead><tr><th>Product</th><th>Batch</th><th>Expiry date</th><th class="num">Stock</th></tr></thead><tbody>
    ${expiring.map(p => { const gone = new Date(p.expiryDate) < new Date(); return `<tr><td class="strong">${escapeHtml(p.name)}</td><td class="mono">${escapeHtml(p.batchNo || '—')}</td><td>${fmtDate(p.expiryDate)} <span class="pill ${gone ? 'status-Refunded' : 'status-Partially'}">${gone ? 'Expired' : 'Expiring'}</span></td><td class="mono num">${p.stock} ${escapeHtml(p.unit || '')}</td></tr>`; }).join('') || `<tr><td colspan="4" class="empty-state">Nothing expires in the next 30 days.</td></tr>`}</tbody></table></div>`;
  else body = `<div class="toolbar">${searchBox(`id="inv-stock-search" placeholder="Search stock" value="${escapeHtml(S.ui.invQ || '')}" oninput="S.ui.invQ=this.value;document.getElementById('stock-table').innerHTML=stockTableHTML()"`)}
    <select id="inv-status" aria-label="Stock level" onchange="S.ui.invStatus=this.value;render()">${[['', 'All stock levels'], ['low', 'Low or out of stock'], ['out', 'Out of stock']].map(([v, l]) => `<option value="${v}" ${(S.ui.invStatus || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div id="stock-table">${stockTableHTML()}</div>`;
  return `<div class="stack"><div class="grid cols-4">${kpi('Stock value (at cost)', money(act.reduce((s, p) => s + (p.purchasePrice || 0) * (p.stock || 0), 0)), { icon: 'inventory' })}${kpi('Products tracked', act.length, { icon: 'products' })}${kpi('Low stock', low, { icon: 'alert', tone: low ? 'warn' : 'good' })}${kpi('Out of stock', out, { icon: 'x', tone: out ? 'badt' : 'good' })}</div>
  <div class="tabbar"><div class="tabs">${tabs.map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" onclick="S.ui.invTab='${k}';render()">${l}</button>`).join('')}</div><button class="btn primary" onclick="openStockModal()">${icon('plus')}Stock in / adjust</button></div><div>${body}</div></div>`;
}
/* ---------- margin and old-vs-new stock price comparison ---------- */
function marginOf(sell, cost) { const sp = Number(sell) || 0, m = round2(sp - (Number(cost) || 0)); return { m, pct: sp ? round2(m / sp * 100) : 0 }; }
function marginHTML(p) { const g = marginOf(p.sellPrice, p.purchasePrice); return `<span style="color:${g.m < 0 ? 'var(--red)' : 'var(--teal)'};font-weight:600;">${money(g.m)}</span> <span class="hint">(${g.pct}%)</span>`; }
// Stock on hand split by delivery, oldest stock sold first (FIFO)
function stockLots(prod) {
  const recs = (S.cur.inventory || []).filter(m => m.productId === prod.id && ['Stock In', 'Purchase'].includes(m.type) && m.qty > 0 && m.cost != null).sort((a, b) => a.at.localeCompare(b.at));
  let left = Math.max(0, Number(prod.stock) || 0); const lots = [];
  for (let i = recs.length - 1; i >= 0 && left > 0; i--) { const take = Math.min(left, recs[i].qty); lots.unshift({ qty: take, cost: recs[i].cost, sell: recs[i].sell }); left -= take; }
  if (left > 0) lots.unshift({ qty: left, cost: recs.length ? recs[0].oldCost : Number(prod.purchasePrice) || 0, sell: recs.length ? recs[0].oldSell : prod.sellPrice });
  const out = []; lots.forEach(l => { const last = out[out.length - 1]; if (last && last.cost === l.cost) last.qty += l.qty; else out.push({ ...l }); });
  return out;
}
function oldNewStockHTML() {
  const rows = S.cur.products.map(p => ({ p, t: stockLots(p) })).filter(x => x.t.length > 1);
  const q = (n, u) => `${round2(n)} ${escapeHtml(u || '')}`;
  return `<div class="section-title">Old stock vs new stock: purchase price comparison</div>
  <div class="table-wrap"><table><thead><tr><th>Product</th><th>Old stock</th><th>Old purchase price</th><th>New stock</th><th>New purchase price</th><th>Price difference</th><th>Selling price now</th><th>Margin on old</th><th>Margin on new</th></tr></thead><tbody>
  ${rows.map(({ p, t }) => {
    const nw = t[t.length - 1], olds = t.slice(0, -1), oq = olds.reduce((s, x) => s + x.qty, 0), oc = round2(olds.reduce((s, x) => s + x.cost * x.qty, 0) / (oq || 1));
    const d = round2(nw.cost - oc), pct = oc ? round2(d / oc * 100) : 0, mo = marginOf(p.sellPrice, oc), mn = marginOf(p.sellPrice, nw.cost), sg = d > 0 ? '+' : '';
    return `<tr><td>${escapeHtml(p.name)}</td><td class="mono">${q(oq, p.unit)}</td><td class="mono">${money(oc)}</td><td class="mono">${q(nw.qty, p.unit)}</td><td class="mono">${money(nw.cost)}</td><td class="mono" style="font-weight:600;color:${d > 0 ? 'var(--red)' : d < 0 ? 'var(--teal)' : 'inherit'};">${sg}${money(d)} (${sg}${pct}%)</td><td class="mono">${money(p.sellPrice)}</td><td class="mono">${money(mo.m)} (${mo.pct}%)</td><td class="mono">${money(mn.m)} (${mn.pct}%)</td></tr>`;
  }).join('') || `<tr><td colspan="9" class="empty-state">No product has stock bought at two different prices right now. Record a Stock In with a new purchase price and the old and new stock will show here.</td></tr>`}
  </tbody></table></div>
  <p class="hint" style="margin:6px 0 16px;">Margin = selling price minus purchase price. The oldest stock is assumed to be sold first.</p>`;
}
function productName(id) { const p = S.cur.products.find(p => p.id === id); return p ? p.name : '—'; }
function openStockModal() {
  const opts = S.cur.products.map(p => [p.id, p.name]);
  openFormModal('Stock in / adjustment', [
    { name: 'productId', label: 'Product', type: 'select', options: opts.length ? opts : [['', 'Add a product first']] },
    { name: 'type', label: 'Movement type', type: 'select', options: ['Stock In', 'Stock Out', 'Adjustment', 'Purchase', 'Transfer'] },
    { name: 'qty', label: 'Quantity (use negative for stock out)', type: 'number' },
    { name: 'purchasePrice', label: 'Purchase price per unit: what you paid (Stock In / Purchase)', type: 'number', step: '0.01', required: false },
    { name: 'sellPrice', label: 'Selling price per unit (optional, updates the product)', type: 'number', step: '0.01', required: false },
    { name: 'batchNo', label: 'Batch number (Stock In / Purchase — updates product record)', required: false },
    { name: 'expiryDate', label: 'Expiry date (Stock In / Purchase — updates product record)', type: 'date', required: false },
    { name: 'note', label: 'Note', required: false },
  ], async (vals) => {
    const prod = S.cur.products.find(p => p.id === vals.productId);
    if (!prod) { toast('Select a product.'); return; }
    const mvRec = { id: uid('mv_'), productId: vals.productId, type: vals.type, qty: Number(vals.qty), note: vals.note, at: new Date().toISOString() };
    const priced = ['Stock In', 'Purchase'].includes(vals.type) && Number(vals.qty) > 0, hasN = v => v !== '' && v != null && !isNaN(Number(v));
    if (priced) {
      // remember the price of this delivery so old and new stock can be compared later
      mvRec.oldCost = Number(prod.purchasePrice) || 0; mvRec.oldSell = Number(prod.sellPrice) || 0;
      mvRec.cost = hasN(vals.purchasePrice) ? Number(vals.purchasePrice) : mvRec.oldCost;
      mvRec.sell = hasN(vals.sellPrice) ? Number(vals.sellPrice) : mvRec.oldSell;
      mvRec.batchNo = vals.batchNo || '';
      prod.purchasePrice = mvRec.cost; prod.sellPrice = mvRec.sell;
    }
    prod.stock = Math.max(0, prod.stock + Number(vals.qty));
    if (['Stock In', 'Purchase'].includes(vals.type)) {
      if (vals.batchNo) prod.batchNo = vals.batchNo;
      if (vals.expiryDate) prod.expiryDate = vals.expiryDate;
    }
    S.cur.inventory.push(mvRec);
    logAudit('Inventory adjustment', `${prod.name}: ${vals.type} ${vals.qty}`);
    await Promise.all([saveCollection('products'), saveCollection('inventory')]);
    render(); toast('Inventory updated.');
  });
}

/* ============================================================
   POS
   ============================================================ */
function ensurePosState() {
  if (!S.ui.cart) S.ui.cart = [];
  if (!S.ui.charges) S.ui.charges = 0;
  if (!S.ui.payLines) S.ui.payLines = [];
  if (!S.ui.orderType) S.ui.orderType = S.cur.business.type === 'Restaurant' ? 'Dine-in' : 'Walk-in';
  if (!S.ui.posQ) S.ui.posQ = '';
}
function readyKitchenOrders() {
  return (S.cur.orders || []).filter(o => o.status === 'Ready' || o.status === 'Served');
}
function screenPos() {
  ensurePosState(); syncAutoPayment();
  const cart = S.ui.cart, totals = cartTotals(cart, true), adj = computeBillAdjust(cart), charges = Number(S.ui.charges) || 0, grand = round2(totals.total + charges);
  const lines = S.ui.payLines, credit = lines.filter(p => p.method === 'Credit').reduce((s, p) => s + Number(p.amount), 0), allocated = round2(lines.reduce((s, p) => s + Number(p.amount), 0)), remaining = round2(grand - allocated);
  const rest = S.cur.business.type === 'Restaurant', ready = readyKitchenOrders().filter(o => !o.billed), held = S.cur.heldOrders || [];
  const bd = S.ui.billDiscount || { type: 'percent', value: 0 }, disc = can('discount') ? '' : 'disabled title="No permission to give discounts"', enter = `onkeydown="if(event.key==='Enter')this.blur()"`;
  const count = cart.reduce((s, c) => s + Number(c.qty || 0), 0), itemDisc = round2(cart.reduce((s, c) => s + Number(c.discount || 0), 0));
  const types = [...new Set([S.ui.orderType, ...(rest ? ['Dine-in'] : []), 'Walk-in', 'Pre-booked', 'Pre-ordered', 'Take out'])];
  const over = c => { const p = S.cur.products.find(x => x.id === c.productId); return p && c.qty > p.stock ? `<span class="bad">Only ${p.stock} in stock</span>` : ''; };
  const isOn = m => lines.some(p => p.method === m), paid = cart.length && lines.length && remaining === 0;
  return `
  <div class="pos-layout">
    <section class="pos-left">
      <div class="pos-tools">
        ${searchBox(`id="scan-input" placeholder="Search products or scan a barcode" value="${escapeHtml(S.ui.posQ || '')}" oninput="S.ui.posQ=this.value;renderPosProductsTable()" onkeydown="if(event.key==='Enter'){event.preventDefault();posEnter(this.value);}"`)}
        ${rest ? `<select id="pos-kot" class="kot" aria-label="Bill a kitchen order" onchange="if(this.value)loadKitchenOrderIntoCart(this.value);else{S.ui.activeOrderId=null;render();}"><option value="">Bill a kitchen order (${ready.length})</option>${ready.map(o => `<option value="${o.id}" ${S.ui.activeOrderId === o.id ? 'selected' : ''}>${escapeHtml(o.orderNo || '')} · ${escapeHtml(o.orderType)}${o.table ? ' · Table ' + escapeHtml(o.table) : ''} · ${o.items.length} item(s) · ${o.status}</option>`).join('')}</select>` : ''}
        ${held.length ? `<div class="menu" id="menu-held"><button class="btn outline" onclick="toggleMenu('held')">${icon('pause')}On hold (${held.length})</button><div class="menu-pop wide"><div class="menu-title">Sales on hold</div>${held.map(h => `<div class="held-row"><span class="grow"><b>${escapeHtml(h.label)}</b><small>${h.cart.length} item(s) · ${money(cartTotals(h.cart).total)}</small></span><button class="btn sm primary" onclick="resumeHeldOrder('${h.id}')">Resume</button><button class="icon-btn sm danger" aria-label="Delete held sale" title="Delete" onclick="deleteHeldOrder('${h.id}')">${icon('trash', 16)}</button></div>`).join('')}</div></div>` : ''}
        <div class="segmented icons"><button class="${S.view.pos === 'grid' ? 'on' : ''}" ${S.view.pos === 'grid' ? '' : `onclick="toggleView('pos')"`} aria-label="Grid view" title="Grid view">${icon('grid')}</button><button class="${S.view.pos === 'table' ? 'on' : ''}" ${S.view.pos === 'table' ? '' : `onclick="toggleView('pos')"`} aria-label="List view" title="List view">${icon('list')}</button></div>
      </div>
      <div class="pos-products" id="pos-products-table" data-keep="products">${posProductsTableHTML()}</div>
      ${cart.length ? `<button class="mobile-cart" onclick="document.getElementById('pos-cart').scrollIntoView({behavior:'smooth'})"><span>${count} item${count === 1 ? '' : 's'}</span><b class="mono">${money(grand)}</b><span>View sale</span></button>` : ''}
    </section>
    <aside class="cart" id="pos-cart">
      <div class="cart-head"><h2>Current sale</h2><span class="count">${count}</span><span class="spacer"></span>
        <button class="btn sm ghost" ${cart.length ? '' : 'disabled'} onclick="holdOrder()">${icon('pause', 16)}Hold</button>
        <button class="btn sm ghost danger" ${cart.length || lines.length ? '' : 'disabled'} onclick="cancelOrder()">${icon('trash', 16)}Clear</button></div>
      <div class="cart-who">
        <select id="pos-customer" aria-label="Customer" onchange="S.ui.customerId=this.value;render()"><option value="">Walk-in customer</option>${S.cur.customers.filter(c => c.active !== false).map(c => `<option value="${c.id}" ${S.ui.customerId === c.id ? 'selected' : ''}>${escapeHtml(c.name)} · ${escapeHtml(c.phone)}</option>`).join('')}</select>
        <select id="pos-type" aria-label="Order type" onchange="S.ui.orderType=this.value;render()">${types.map(v => `<option ${S.ui.orderType === v ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('')}</select>
      </div>
      <div class="cart-scroll" data-keep="cart">
        ${cart.map((c, i) => `<div class="cart-line">
          <div class="cl-top"><span class="grow"><b>${escapeHtml(c.name)}</b><small>${money(c.price)} each ${over(c)}</small></span><span class="mono strong">${money(lineTotal(c))}</span></div>
          <div class="cl-ctl"><div class="stepper-qty"><button aria-label="Decrease quantity" onclick="stepCartQty(${i},-1)" ${c.qty <= 1 ? 'disabled' : ''}>${icon('minus', 16)}</button><input id="cart-qty-${i}" type="number" min="1" value="${c.qty}" aria-label="Quantity" ${enter} onchange="setCartQty(${i},this.value)"><button aria-label="Increase quantity" onclick="stepCartQty(${i},1)">${icon('plus', 16)}</button></div>
            <label class="line-disc">Discount<input id="cart-disc-${i}" type="number" min="0" step="0.01" value="${c.discount || ''}" placeholder="0" ${disc} ${enter} onchange="setCartDiscount(${i},this.value)"></label>
            <span class="spacer"></span><button class="icon-btn sm danger" aria-label="Remove ${escapeHtml(c.name)}" title="Remove" onclick="removeCartLine(${i})">${icon('trash', 16)}</button></div>
        </div>`).join('') || `<div class="cart-empty">${icon('purchases', 28)}<b>No items yet</b><span>Scan a barcode or tap a product to add it.</span></div>`}
      </div>
      <div class="cart-foot">
        ${dispCur() !== baseCur() ? `<div class="fx-note">Enter prices and discounts in <b>${baseCur()}</b>. Shown in <b>${dispCur()}</b> at 1 ${baseCur()} = ${fxRate(baseCur(), dispCur()).toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${dispCur()}.</div>` : ''}
        <div class="sumrows">
          <div><span>${t('Subtotal')}</span><span class="mono">${money(cart.reduce((s, c) => s + c.price * c.qty, 0))}</span></div>
          ${itemDisc ? `<div><span>Item discounts</span><span class="mono">− ${money(itemDisc)}</span></div>` : ''}
          ${adj.tierAmt > 0 ? `<div class="goodc"><span>${escapeHtml(adj.custType)} pricing (${adj.tierPct}%)</span><span class="mono">− ${money(adj.tierAmt)}</span></div>` : ''}
          <div class="editable"><span>${t('Discount')}</span><span class="adj"><span class="mono">${adj.manualAmt > 0 ? '− ' + money(adj.manualAmt) : ''}</span><input id="bill-disc" aria-label="Bill discount" type="number" min="0" step="0.01" value="${bd.value || ''}" placeholder="0" ${disc} ${enter} onchange="setBillDiscount('value',this.value)"><select id="bill-disc-type" aria-label="Discount type" ${disc} onchange="setBillDiscount('type',this.value)"><option value="percent" ${bd.type === 'percent' ? 'selected' : ''}>%</option><option value="amount" ${bd.type === 'amount' ? 'selected' : ''}>${escapeHtml(currencySymbol(baseCur()))}</option></select></span></div>
          <div class="editable"><span>Extra charges</span><span class="adj"><input id="bill-charges" aria-label="Extra charges" type="number" min="0" step="0.01" value="${charges || ''}" placeholder="0" ${enter} onchange="S.ui.charges=Math.max(0,Number(this.value)||0);renderSoon()"></span></div>
          <div><span>Tax (GST) <small>on ${money(totals.taxable)}</small></span><span class="mono">${money(totals.tax)}</span></div>
        </div>
        <div class="grand"><span>Total</span><span class="mono">${money(grand)}</span></div>
        <div class="pay-head"><span>Payment method</span><button class="link-btn" ${cart.length ? '' : 'disabled'} onclick="openAddPaymentLine()">Split or add details</button></div>
        <div class="pay-grid">${PAYMENT_METHOD_TYPES.map(m => `<button class="${isOn(m) ? 'on' : ''}" aria-pressed="${isOn(m)}" ${cart.length ? '' : 'disabled'} onclick="quickPay('${m}')">${icon(payIcon(m), 16)}<span>${m === 'Other wallet' ? 'Other' : m}</span></button>`).join('')}</div>
        ${lines.length ? `<div class="pay-lines">${lines.map((p, i) => `<div class="pay-line"><b>${escapeHtml(p.method)}</b><input id="pay-amt-${i}" class="mono" aria-label="${escapeHtml(p.method)} amount" type="number" min="0" step="0.01" value="${p.amount}" ${enter} onchange="setPayAmount(${i},this.value)">
          ${p.method === 'Cash' ? `<input id="pay-rec-${i}" aria-label="Cash received" type="number" min="0" step="0.01" placeholder="Received" value="${escapeHtml(p.cashReceived || '')}" oninput="setPayText(${i},'cashReceived',this.value)">` : p.method === 'Bank' || isMobileWallet(p.method) ? `<input id="pay-ref-${i}" aria-label="Transaction ID" type="text" placeholder="${p.method === 'Bank' ? 'Journal no.' : 'Transaction ID'}" value="${escapeHtml(p.journalNo || '')}" oninput="setPayText(${i},'journalNo',this.value)">` : `<span class="grow dim">${escapeHtml(p.remarks || '')}</span>`}
          <button class="icon-btn sm" aria-label="Remove payment" onclick="removePayLine(${i})">${icon('x', 16)}</button>
          ${p.method === 'Cash' ? `<small id="pay-change-${i}">${changeText(p)}</small>` : p.method === 'Bank' && p.bankName ? `<small>${escapeHtml(p.bankName)}</small>` : ''}</div>`).join('')}</div>` : ''}
        ${lines.length && remaining !== 0 ? `<div class="balance"><span>${remaining > 0 ? 'Balance due' : 'Overpaid'}</span><b class="mono">${money(Math.abs(remaining))}</b></div>` : ''}
        ${credit > 0 ? `<div class="balance soft"><span>Added to customer credit</span><b class="mono">${money(credit)}</b></div>` : ''}
        <div class="cart-actions">
          ${rest && !S.ui.activeOrderId ? `<button class="btn outline lg" ${cart.length ? '' : 'disabled'} onclick="openSendToKitchenModal()">${icon('orders')}Send to kitchen</button>` : ''}
          <button class="btn primary lg grow" ${paid ? '' : 'disabled'} onclick="finishSale()">${!cart.length || paid || lines.length ? 'Complete payment' : 'Choose payment'}</button>
        </div>
      </div>
    </aside>
  </div>`;
}
function posProductsTableHTML() {
  const q = (S.ui.posQ || '').trim().toLowerCase(), cat = S.ui.posCat || '', catOf = p => (p.category || '').trim() || 'Uncategorized';
  const all = S.cur.products.filter(p => p.active !== false), cats = posCategories();
  // A typed search looks through every category
  const list = all.filter(p => q ? (p.name + ' ' + (p.barcode || '') + ' ' + (p.category || '')).toLowerCase().includes(q) : !cat || catOf(p) === cat);
  const inCart = Object.fromEntries((S.ui.cart || []).map(c => [c.productId, c.qty]));
  const chips = `<div class="chips" data-keep="chips"><button class="${!cat && !q ? 'on' : ''}" onclick="setPosCat(-1)">All <small>${all.length}</small></button>${cats.map((c, i) => `<button class="${cat === c && !q ? 'on' : ''}" onclick="S.ui.posQ='';document.getElementById('scan-input').value='';setPosCat(${i})">${escapeHtml(c)} <small>${all.filter(p => catOf(p) === c).length}</small></button>`).join('')}</div>`;
  if (!list.length) return chips + `<div class="empty-state">${q ? 'No products match your search.' : 'No products yet. Add products first.'}</div>`;
  const avail = p => p.stock <= 0 ? '<span class="bad">Out of stock</span>' : p.stock <= Number(p.minStock || 0) ? `<span class="warnc">${p.stock} left</span>` : `${p.stock} in stock`;
  if (S.view.pos === 'grid') return chips + `<div class="tile-grid pos">${list.map(p => `
      <button class="item-tile ${inCart[p.id] ? 'in-cart' : ''}" ${p.stock <= 0 ? 'disabled' : `onclick="addToCart('${p.id}')"`}>
        <div class="thumb">${p.image ? `<img src="${escapeHtml(p.image)}" alt="">` : initials(p.name)}${inCart[p.id] ? `<span class="qty-badge">${inCart[p.id]}</span>` : ''}</div>
        <div class="tile-body"><div class="nm">${escapeHtml(p.name)}</div><div class="pr mono">${money(p.sellPrice)}</div><small>${avail(p)}</small></div>
      </button>`).join('')}</div>`;
  return chips + `<div class="table-wrap"><table><thead><tr><th>Product</th><th>Barcode</th><th>Availability</th><th class="num">Price</th><th></th></tr></thead><tbody>
    ${list.map(p => `<tr class="${p.stock <= 0 ? 'off' : 'clickable'}" ${p.stock <= 0 ? '' : `onclick="addToCart('${p.id}')"`}><td><div class="cell-main">${thumbHTML(p, 'sm')}<b>${escapeHtml(p.name)}</b></div></td><td class="mono dim">${escapeHtml(p.barcode || '—')}</td><td>${avail(p)}</td><td class="mono num strong">${money(p.sellPrice)}</td>
      <td class="num"><button class="btn sm outline" ${p.stock <= 0 ? 'disabled' : ''} onclick="event.stopPropagation();addToCart('${p.id}')">${inCart[p.id] ? `Add (${inCart[p.id]})` : 'Add'}</button></td></tr>`).join('')}
  </tbody></table></div>`;
}
function renderPosProductsTable() {
  const el = document.getElementById('pos-products-table');
  if (el) el.innerHTML = posProductsTableHTML();
}
function openSendToKitchenModal() {
  openFormModal('Send order to kitchen', [
    { name: 'orderType', label: 'Order type', type: 'select', options: ['Dine-in', 'Takeaway', 'Delivery', 'Pre-order'], default: S.ui.orderType || 'Dine-in' },
    { name: 'table', label: 'Table number (dine-in)', required: false },
    { name: 'note', label: 'Kitchen note', type: 'textarea', required: false },
  ], async (v) => {
    const order = {
      id: uid('ord_'), orderNo: 'KOT-' + pad((S.cur.orders.length + 1), 4),
      orderType: v.orderType, table: v.table, note: v.note, status: 'New', billed: false,
      customerId: S.ui.customerId || null, createdBy: S.session.employee.name || S.session.employee.username,
      items: S.ui.cart.map(c => ({ productId: c.productId, name: c.name, qty: c.qty })),
      createdAt: new Date().toISOString()
    };
    S.cur.orders.push(order);
    await saveCollection('orders');
    apiPostOrder(order);
    logAudit('Kitchen order created', `${order.orderNo} — ${order.orderType}${order.table?(' Table '+order.table):''}`);
    S.ui.cart = []; S.ui.payLines = []; S.ui.charges = 0; S.ui.billDiscount = null;
    go('orders');
    toast(`${order.orderNo} sent to kitchen.`);
  });
}

/* ============================================================
   RESTAURANT — KITCHEN ORDERS BOARD
   ============================================================ */
function screenOrders() {
  const orders = [...S.cur.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return `<div class="board" data-keep="board">${KITCHEN_STATUSES.map(st => { const list = orders.filter(o => o.status === st); return `
    <section class="lane"><header><span class="lane-dot s-${st}"></span>${st}<span class="count">${list.length}</span></header>
      ${list.map(o => `<article class="ticket"><div class="row between"><b class="mono">${escapeHtml(o.orderNo)}</b><small>${new Date(o.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></div>
          <div class="ticket-type">${escapeHtml(o.orderType)}${o.table ? ' · Table ' + escapeHtml(o.table) : ''}${o.billed ? ' · <span class="goodc">Billed</span>' : ''}</div>
          <ul>${o.items.map(i => `<li><b class="mono">${i.qty}×</b> ${escapeHtml(i.name)}</li>`).join('')}</ul>
          ${o.note ? `<div class="ticket-note">${escapeHtml(o.note)}</div>` : ''}<div class="ticket-actions">${nextKitchenAction(o)}</div></article>`).join('') || '<div class="lane-empty">No orders</div>'}
    </section>`; }).join('')}</div>`;
}
function nextKitchenAction(o) {
  const idx = KITCHEN_STATUSES.indexOf(o.status), btns = [], verb = { Accepted: 'Accept', Preparing: 'Start preparing', Ready: 'Mark ready', Served: 'Mark served' };
  const bill = (o.status === 'Ready' || o.status === 'Served') && !o.billed;
  if (bill) btns.push(`<button class="btn sm primary" onclick="go('pos');loadKitchenOrderIntoCart('${o.id}')">Bill order</button>`);
  if (o.status !== 'Served' && o.status !== 'Cancelled') {
    const next = KITCHEN_STATUSES[idx + 1];
    if (next && next !== 'Cancelled') btns.push(`<button class="btn sm ${bill ? 'outline' : 'primary'}" onclick="setOrderStatus('${o.id}','${next}')">${verb[next]}</button>`);
    btns.push(`<button class="btn sm ghost danger" onclick="setOrderStatus('${o.id}','Cancelled')">Cancel</button>`);
  }
  return btns.join('');
}
async function setOrderStatus(id, status) {
  const o = S.cur.orders.find(o => o.id === id);
  if (!o) return;
  o.status = status;
  await saveCollection('orders');
  logAudit('Kitchen order status changed', `${o.orderNo} → ${status}`);
  render();
}

/* ============================================================
   PAYMENTS REPORT
   ============================================================ */
function screenPayments() {
  ensureGstFilter();
  const all = (S.cur.payments || []).filter(inRange), by = {};
  all.forEach(p => { const m = by[p.method] = by[p.method] || { amount: 0, count: 0 }; m.amount += Number(p.amount); m.count++; });
  return `<div class="stack">${rangeBar(['today', 'yesterday', 'week', 'month', 'year'])}
  <div class="grid auto">${kpi('All payments', money(all.reduce((s, p) => s + Number(p.amount), 0)), { small: 1, sub: `${all.length} payment${all.length === 1 ? '' : 's'}` })}${PAYMENT_METHOD_TYPES.map(m => kpi(m, money((by[m] || { amount: 0 }).amount), { small: 1, sub: `${(by[m] || { count: 0 }).count} payment${(by[m] || {}).count === 1 ? '' : 's'}` })).join('')}</div>
  ${panel('Payment records', `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Invoice</th><th>Method</th><th>Bank / reference</th><th>Remarks</th><th>By</th><th class="num">Amount</th></tr></thead><tbody>
    ${all.slice().sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)).map(p => `<tr><td class="nowrap">${fmtDate(p.date)} ${p.time}</td><td class="mono strong">${escapeHtml(p.invoiceId)}</td><td>${escapeHtml(p.method)}</td><td class="dim">${[p.bankName, p.journalNo].filter(Boolean).map(escapeHtml).join(' · ')}</td><td class="dim">${escapeHtml(p.remarks || '')}</td><td>${escapeHtml(p.createdBy)}</td><td class="mono num strong">${money(p.amount)}</td></tr>`).join('') || `<tr><td colspan="7" class="empty-state">No payments in this range.</td></tr>`}
  </tbody></table></div>`, `<button class="btn sm outline" onclick="exportPaymentsCsv()">${icon('download', 16)}Export CSV</button>`)}</div>`;
}
function exportPaymentsCsv() {
  const all = S.cur.payments || [];
  const csv = 'Date,Time,Invoice,Method,Amount,Charges,Bank,JournalNo,Remarks,CreatedBy\n' +
    all.map(p => [p.date,p.time,p.invoiceId,p.method,p.amount,p.charges,p.bankName,p.journalNo,p.remarks,p.createdBy].map(x=>JSON.stringify(x??'')).join(',')).join('\n');
  downloadBlob(csv, `payments-${S.ui.from}_to_${S.ui.to}.csv`);
}

/* ============================================================
   AUDIT LOG
   ============================================================ */
function logAudit(action, detail) {
  if (!S.cur.auditLogs) S.cur.auditLogs = [];
  S.cur.auditLogs.push({ id: uid('log_'), at: new Date().toISOString(), by: S.session ? (S.session.employee.name || S.session.employee.username) : 'system', action, detail });
  saveCollection('auditLogs');
}
function screenAudit() {
  const logs = [...(S.cur.auditLogs || [])].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200);
  return `<div class="toolbar">${searchBox(`placeholder="Search activity" oninput="filterRows(this,'audit-table')"`)}<span class="hint">Latest 200 entries</span></div>
  <div class="table-wrap" id="audit-table"><table><thead><tr><th>When</th><th>By</th><th>Action</th><th>Detail</th></tr></thead><tbody>
    ${logs.map(l => `<tr><td class="mono dim nowrap">${new Date(l.at).toLocaleString('en-GB')}</td><td>${escapeHtml(l.by)}</td><td class="strong">${escapeHtml(l.action)}</td><td class="dim">${escapeHtml(l.detail || '')}</td></tr>`).join('')}${noMatchRow(4)}${logs.length ? '' : `<tr><td colspan="4" class="empty-state">No activity recorded yet.</td></tr>`}
  </tbody></table></div>`;
}
function openAddPaymentLine() {
  const auto = S.ui.payLines.length === 1 && S.ui.payLines[0].auto ? S.ui.payLines[0] : null;
  const remaining = auto ? auto.amount : round2(posGrandTotal() - S.ui.payLines.reduce((s, p) => s + Number(p.amount), 0));
  openFormModal('Add payment', [
    { name: 'method', label: 'Payment method', type: 'select', options: PAYMENT_METHOD_TYPES },
    { name: 'amount', label: 'Amount (owed for this line)', type: 'number', step: '0.01', default: remaining > 0 ? remaining : 0 },
    { name: 'cashReceived', label: 'Cash received (cash only, blank for exact amount)', type: 'number', step: '0.01', required: false },
    { name: 'chargesFee', label: 'Charges (cash handling fee, if any)', type: 'number', step: '0.01', required: false },
    { name: 'bankName', label: 'Bank name (bank payments only)', required: false },
    { name: 'journalNo', label: 'Journal no. / transaction ID (bank and wallets)', required: false },
    { name: 'remarks', label: 'Remarks', type: 'textarea', required: false },
  ], (v) => {
    if (v.method === 'Credit' && !S.ui.customerId) { toast('Select a customer before adding a credit payment.'); return; }
    const amount = Number(v.amount) || 0;
    let changeGiven = 0;
    if (v.method === 'Cash' && v.cashReceived) {
      const received = Number(v.cashReceived) || 0;
      changeGiven = round2(received - amount);
      if (changeGiven < 0) { toast('Cash received is less than the amount owed.'); return; }
    }
    if (auto) { // the one-tap payment gives up this part of the bill
      auto.amount = round2(auto.amount - amount); auto.auto = false; updateChange(auto);
      if (auto.amount <= 0) S.ui.payLines = [];
    }
    S.ui.payLines.push({ ...v, amount, changeGiven });
    render();
    if (changeGiven > 0) toast(`Change to return: ${money(changeGiven)}`);
  }, {}, true);
}
function removePayLine(idx) { S.ui.payLines.splice(idx, 1); render(); }
function loadKitchenOrderIntoCart(orderId) {
  if (!orderId) return;
  const o = S.cur.orders.find(o => o.id === orderId);
  if (!o) return;
  S.ui.cart = o.items.map(i => {
    const p = S.cur.products.find(p => p.id === i.productId);
    const tax = p ? S.cur.taxrates.find(t => t.id === p.taxId) : null;
    return { productId: i.productId, name: i.name, price: p ? p.sellPrice : 0, qty: i.qty, discount: 0, taxRate: tax ? tax.rate : 0, inclusive: tax ? tax.mode === 'inclusive' : false };
  });
  S.ui.activeOrderId = orderId;
  if (o.customerId) S.ui.customerId = o.customerId;
  render();
}
function lineTotal(c) {
  const r = computeLineTax(c.price, c.qty, c.discount, c.taxRate, c.inclusive);
  return r.total;
}
// Customer-type pricing + optional bill-level discount are spread across the cart lines
// (proportionally) so GST is always calculated on the discounted amount.
function computeBillAdjust(cart) {
  const base = round2(cart.reduce((s, c) => s + Math.max(0, c.price * c.qty - Number(c.discount || 0)), 0));
  const cust = (S.cur.customers || []).find(c => c.id === S.ui.customerId);
  const tierPct = cust ? Number((S.cur.pricing || {})[cust.type] || 0) : 0;
  const tierAmt = round2(base * tierPct / 100);
  const bd = S.ui.billDiscount || { type: 'percent', value: 0 };
  const remain = Math.max(0, base - tierAmt);
  let manualAmt = bd.type === 'percent' ? remain * Math.min(100, Number(bd.value) || 0) / 100 : Math.min(remain, Number(bd.value) || 0);
  manualAmt = round2(Math.max(0, manualAmt));
  return { base, tierPct, tierAmt, manualAmt, extra: round2(tierAmt + manualAmt), custType: cust ? cust.type : '', manualType: bd.type, manualValue: Number(bd.value) || 0 };
}
function effectiveCart(cart) {
  const adj = computeBillAdjust(cart);
  if (!adj.extra || !cart.length || !adj.base) return { lines: cart, adj };
  let allocated = 0;
  const lines = cart.map((c, i) => {
    const gross = Math.max(0, c.price * c.qty - Number(c.discount || 0));
    let share = i === cart.length - 1 ? round2(adj.extra - allocated) : round2(adj.extra * gross / adj.base);
    share = Math.max(0, Math.min(share, gross));
    allocated = round2(allocated + share);
    return { ...c, discount: round2(Number(c.discount || 0) + share) };
  });
  return { lines, adj };
}
function setBillDiscount(field, v) {
  if (!can('discount')) { denied('give discounts'); render(); return; }
  const bd = S.ui.billDiscount || { type: 'percent', value: 0 };
  bd[field] = field === 'value' ? Math.max(0, Number(v) || 0) : v;
  S.ui.billDiscount = bd; renderSoon();
}
function setTierPct(type, v) {
  S.cur.pricing = S.cur.pricing || {};
  S.cur.pricing[type] = Math.min(100, Math.max(0, Number(v) || 0));
  saveCollection('pricing'); toast(`${type}: ${S.cur.pricing[type]}% automatic discount saved.`);
}
function cartTotals(cart, withBill) {
  if (withBill) cart = effectiveCart(cart).lines;
  let taxable = 0, tax = 0, total = 0;
  cart.forEach(c => { const r = computeLineTax(c.price, c.qty, c.discount, c.taxRate, c.inclusive); taxable += r.taxable; tax += r.tax; total += r.total; });
  return { taxable: round2(taxable), tax: round2(tax), total: round2(total) };
}
// Enter in the product search box: exact barcode/name match, or the only remaining result, goes to the cart.
function searchEnter() {
  const q = (S.ui.posQ || '').trim().toLowerCase();
  if (!q) return;
  const active = S.cur.products.filter(p => p.active !== false);
  let hit = active.find(p => String(p.barcode || '').toLowerCase() === q || p.name.toLowerCase() === q);
  if (!hit) {
    const matches = active.filter(p => (p.name + ' ' + (p.barcode || '') + ' ' + (p.category || '')).toLowerCase().includes(q));
    if (matches.length === 1) hit = matches[0];
    else { toast(matches.length ? `${matches.length} products match — refine the search or click Add.` : 'No product matches.'); return; }
  }
  S.ui.posQ = '';
  addToCart(hit.id);
}
function addToCart(productId) {
  ensurePosState();
  const p = S.cur.products.find(p => p.id === productId);
  if (!p || p.stock <= 0) { toast('Out of stock.'); return; }
  const tax = S.cur.taxrates.find(t => t.id === p.taxId);
  const existing = S.ui.cart.find(c => c.productId === productId);
  if (existing) existing.qty += 1;
  else S.ui.cart.push({ productId, name: p.name, price: p.sellPrice, qty: 1, discount: 0, taxRate: tax ? tax.rate : 0, inclusive: tax ? tax.mode === 'inclusive' : false });
  render();
}
function setCartQty(idx, v) { S.ui.cart[idx].qty = Math.max(1, Number(v)); renderSoon(); }
function stepCartQty(idx, delta) { S.ui.cart[idx].qty = Math.max(1, (Number(S.ui.cart[idx].qty)||1) + delta); render(); }
function setCartDiscount(idx, v) {
  if (!can('discount')) { denied('give discounts'); render(); return; }
  S.ui.cart[idx].discount = Math.max(0, Number(v)); renderSoon(); }
function removeCartLine(idx) { S.ui.cart.splice(idx, 1); render(); }

function holdOrder() {
  if (!S.ui.cart.length) return;
  if (!S.cur.heldOrders) S.cur.heldOrders = [];
  S.cur.heldOrders.push({
    id: uid('hold_'), label: `Held ${new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}`,
    cart: S.ui.cart, payLines: S.ui.payLines, charges: S.ui.charges, orderType: S.ui.orderType, customerId: S.ui.customerId || null
  });
  saveCollection('heldOrders');
  logAudit('Order held', `${S.ui.cart.length} item(s) parked`);
  S.ui.cart = []; S.ui.payLines = []; S.ui.charges = 0; S.ui.billDiscount = null; S.ui.customerId = null;
  render(); toast('Order held. Resume it any time from the POS screen.');
}
function resumeHeldOrder(id) {
  const h = (S.cur.heldOrders || []).find(h => h.id === id);
  if (!h) return;
  S.ui.cart = h.cart; S.ui.payLines = h.payLines; S.ui.charges = h.charges; S.ui.orderType = h.orderType; S.ui.customerId = h.customerId;
  S.cur.heldOrders = S.cur.heldOrders.filter(x => x.id !== id);
  saveCollection('heldOrders');
  render(); toast('Held order resumed.');
}
function deleteHeldOrder(id) {
  S.cur.heldOrders = (S.cur.heldOrders || []).filter(x => x.id !== id);
  saveCollection('heldOrders');
  render();
}
function cancelOrder() {
  if (!S.ui.cart.length && !S.ui.payLines.length) return;
  logAudit('Order cancelled at POS', `${S.ui.cart.length} item(s) cleared`);
  S.ui.cart = []; S.ui.payLines = []; S.ui.charges = 0; S.ui.billDiscount = null; S.ui.activeOrderId = null;
  render(); toast('Order cancelled.');
}

async function completeSale() {
  const cart = S.ui.cart;
  if (!cart.length) return;
  const charges = round2(Number(S.ui.charges) || 0);
  const eff = effectiveCart(cart);
  const totals = cartTotals(cart, true);
  const grandTotal = round2(totals.total + charges);
  const payLines = S.ui.payLines || [];
  const paid = round2(payLines.filter(p => p.method !== 'Credit').reduce((s, p) => s + Number(p.amount), 0));
  const creditAmount = round2(payLines.filter(p => p.method === 'Credit').reduce((s, p) => s + Number(p.amount), 0));
  const allocated = round2(paid + creditAmount);
  if (!payLines.length || allocated !== grandTotal) { toast('Payments must add up exactly to the grand total.'); return; }
  for (const c of cart) {
    const p = S.cur.products.find(p => p.id === c.productId);
    if (!p || p.stock < c.qty) { toast(`Not enough stock for ${c.name}.`); return; }
  }
  const customerId = S.ui.customerId || (document.getElementById('pos-customer') || {}).value || null;
  if (creditAmount > 0 && !customerId) { toast('Select a customer for a credit sale.'); return; }
  let creditWarning = '';
  if (creditAmount > 0 && customerId) {
    const cu = S.cur.customers.find(c => c.id === customerId);
    if (cu && cu.creditLimit && (cu.outstandingBalance || 0) + creditAmount > cu.creditLimit) {
      creditWarning = `Note: this sale pushes ${cu.name} over their credit limit of ${money(cu.creditLimit)}.`;
    }
  }
  S.cur.counters.invoice = (S.cur.counters.invoice || 0) + 1;
  const invoiceNo = `INV-${new Date().getFullYear()}-${pad(S.cur.counters.invoice, 5)}`;
  const cashier = S.session.employee.name || S.session.employee.username;
  const date = todayISO(), time = nowTime(), now = new Date().toISOString();
  const txnId = uid('txn_');

  const paymentRecords = payLines.map(p => ({
    id: uid('pay_'), invoiceId: invoiceNo, txnId, businessId: S.cur.business.businessId,
    customerId, method: p.method, amount: Number(p.amount), charges: Number(p.chargesFee) || 0,
    bankName: p.bankName || '', journalNo: p.journalNo || '', remarks: p.remarks || '',
    date, time, createdBy: cashier, status: 'Completed'
  }));

  const txn = {
    id: txnId, invoiceNo, date, time, createdAt: now,
    cashier, customerId, orderType: S.ui.orderType || '', tableNo: S.ui.tableNo || '',
    items: eff.lines.map(c => ({ ...c, ...computeLineTax(c.price, c.qty, c.discount, c.taxRate, c.inclusive) })),
    subtotal: round2(cart.reduce((s, c) => s + c.price * c.qty, 0)),
    discountTotal: round2(eff.lines.reduce((s, c) => s + Number(c.discount || 0), 0)),
    billAdjust: { custType: eff.adj.custType, tierPct: eff.adj.tierPct, tierAmt: eff.adj.tierAmt, manualType: eff.adj.manualType, manualValue: eff.adj.manualValue, manualAmt: eff.adj.manualAmt },
    taxableAmount: totals.taxable, taxAmount: totals.tax, charges, total: grandTotal,
    payments: payLines.map(p => ({ method: p.method, amount: Number(p.amount), bankName: p.bankName || '', journalNo: p.journalNo || '', remarks: p.remarks || '' })),
    paymentMethod: payLines.length === 1 ? payLines[0].method : 'Split',
    amountPaid: paid, creditAmount, status: 'Completed'
  };
  S.cur.transactions.push(txn);
  S.cur.payments.push(...paymentRecords);
  cart.forEach(c => {
    const p = S.cur.products.find(p => p.id === c.productId);
    p.stock -= c.qty;
    S.cur.inventory.push({ id: uid('mv_'), productId: c.productId, type: 'Sale', qty: -c.qty, note: invoiceNo, at: now });
  });
  if (customerId) {
    const cu = S.cur.customers.find(c => c.id === customerId);
    if (cu) { cu.totalSpent = round2((cu.totalSpent || 0) + txn.total); cu.outstandingBalance = round2((cu.outstandingBalance || 0) + creditAmount); }
  }
  if (S.ui.activeOrderId) {
    const o = S.cur.orders.find(o => o.id === S.ui.activeOrderId);
    if (o) { o.status = 'Served'; o.billed = true; o.invoiceNo = invoiceNo; }
  }
  logAudit('Sale completed', `${invoiceNo} — ${money(grandTotal)} (${txn.paymentMethod})`);
  await Promise.all([saveCollection('transactions'), saveCollection('payments'), saveCollection('products'), saveCollection('inventory'), saveCollection('customers'), saveCollection('orders'), saveTenant(['counters'])]);
  S.ui.cart = []; S.ui.payLines = []; S.ui.charges = 0; S.ui.billDiscount = null; S.ui.activeOrderId = null; S.ui.customerId = null; S.ui.tableNo = '';
  const nowLow = cart.map(c => S.cur.products.find(p => p.id === c.productId)).filter(p => p && p.stock <= Number(p.minStock || 0));
  const lowNote = nowLow.length ? `Low stock: ${nowLow.map(p => `${p.name} (${p.stock} left)`).join(', ')}.` : '';
  if (creditWarning || lowNote) toast([creditWarning, lowNote].filter(Boolean).join(' '));
  go('receipt', { invoiceNo: txn.id });
}

/* ---------------- Receipt / Invoice with barcode ---------------- */
function generateProductBarcode() {
  let code;
  do {
    code = '20' + String(Math.floor(100000000 + Math.random() * 900000000));
  } while (S.cur.products.some(p => String(p.barcode || '') === code));
  return code;
}

/* ---- Real, scannable Code 128 (subset B) barcode ---- */
const C128 = ["11011001100", "11001101100", "11001100110", "10010011000", "10010001100", "10001001100", "10011001000", "10011000100", "10001100100", "11001001000", "11001000100", "11000100100", "10110011100", "10011011100", "10011001110", "10111001100", "10011101100", "10011100110", "11001110010", "11001011100", "11001001110", "11011100100", "11001110100", "11101101110", "11101001100", "11100101100", "11100100110", "11101100100", "11100110100", "11100110010", "11011011000", "11011000110", "11000110110", "10100011000", "10001011000", "10001000110", "10110001000", "10001101000", "10001100010", "11010001000", "11000101000", "11000100010", "10110111000", "10110001110", "10001101110", "10111011000", "10111000110", "10001110110", "11101110110", "11010001110", "11000101110", "11011101000", "11011100010", "11011101110", "11101011000", "11101000110", "11100010110", "11101101000", "11101100010", "11100011010", "11101111010", "11001000010", "11110001010", "10100110000", "10100001100", "10010110000", "10010000110", "10000101100", "10000100110", "10110010000", "10110000100", "10011010000", "10011000010", "10000110100", "10000110010", "11000010010", "11001010000", "11110111010", "11000010100", "10001111010", "10100111100", "10010111100", "10010011110", "10111100100", "10011110100", "10011110010", "11110100100", "11110010100", "11110010010", "11011011110", "11011110110", "11110110110", "10101111000", "10100011110", "10001011110", "10111101000", "10111100010", "11110101000", "11110100010", "10111011110", "10111101110", "11101011110", "11110101110", "11010000100", "11010010000", "11010011100"];
const C128_STOP = '1100011101011';
function code128Modules(text) {
  text = String(text || '').replace(/[^\x20-\x7E]/g, '');
  let sum = 104, out = C128[104];
  [...text].forEach((ch, i) => { const v = ch.charCodeAt(0) - 32; sum += v * (i + 1); out += C128[v]; });
  return out + C128[sum % 103] + C128_STOP;
}
function code128Runs(text) { // [[startModule, widthInModules], ...] for the dark bars
  const m = code128Modules(text), runs = [];
  for (let i = 0; i < m.length;) { if (m[i] === '1') { let j = i; while (m[j] === '1') j++; runs.push([i, j - i]); i = j; } else i++; }
  return { runs, total: m.length };
}
function barcodeBarsHTML(code) {
  const { runs, total } = code128Runs(code), quiet = 10;
  const rects = runs.map(([x, w]) => `<rect x="${x + quiet}" y="0" width="${w}" height="50"/>`).join('');
  return `<svg class="barcode-svg" viewBox="0 0 ${total + quiet * 2} 50" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Barcode ${escapeHtml(code)}"><rect width="${total + quiet * 2}" height="50" fill="#fff"/><g fill="#000">${rects}</g></svg><div class="center mono" style="font-size:11px;letter-spacing:2px;">${escapeHtml(code)}</div>`;
}
/* ---- QR code carrying the invoice details: any phone camera shows the invoice, no app needed ---- */
function invoiceQrText(tx) {
  const b = S.cur.business, cur = dispCur();
  const L = ['INVOICE ' + tx.invoiceNo, b.name + (b.gstNo ? ' (GST/TPN ' + b.gstNo + ')' : ''), 'Date: ' + tx.date + ' ' + (tx.time || ''), 'Customer: ' + customerName(tx.customerId), '-----'];
  tx.items.slice(0, 12).forEach(i => L.push(`${i.qty} x ${i.name} = ${amt(Number(i.total))}`));
  if (tx.items.length > 12) L.push('+ ' + (tx.items.length - 12) + ' more items');
  L.push('-----', 'GST: ' + amt(gstBreakdown(tx).reduce((s, g) => s + g.tax, 0)), `TOTAL: ${cur} ${amt(tx.total)}`, 'Status: ' + (tx.status || 'Completed'));
  return L.join('\n');
}
function qrMatrix(text) {
  if (typeof qrcode === 'undefined') return null;
  try { qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8']; } catch (e) {}
  for (let t = text; t.length > 40; t = t.slice(0, -40)) {
    try { const q = qrcode(0, 'M'); q.addData(t); q.make(); const n = q.getModuleCount(); const rows = []; for (let r = 0; r < n; r++) { let line = ''; for (let c = 0; c < n; c++) line += q.isDark(r, c) ? '1' : '0'; rows.push(line); } return rows; } catch (e) { /* too long: shorten and retry */ }
  }
  return null;
}
function qrHTML(text) {
  if (!text) return `<div class="qr-wrap"><div class="center" style="font-size:11px;color:#B3261E;max-width:230px;margin:6px auto;">The invoice QR needs your live site address, because phones cannot open a link to this computer. <a onclick="setPublicUrl()">Set live site address</a></div></div>`;
  const m = qrMatrix(text); if (!m) return '';
  const n = m.length, q = 4; let d = '';
  m.forEach((row, r) => { for (let c = 0; c < n;) { if (row[c] === '1') { let e = c; while (row[e] === '1') e++; d += `M${c + q} ${r + q}h${e - c}v1h-${e - c}z`; c = e; } else c++; } });
  return `<div class="qr-wrap"><svg class="qr-svg" viewBox="0 0 ${n + q * 2} ${n + q * 2}" shape-rendering="crispEdges" role="img" aria-label="QR code with invoice details"><rect width="${n + q * 2}" height="${n + q * 2}" fill="#fff"/><path d="${d}" fill="#000"/></svg><div class="center" style="font-size:10px;color:#666;">Scan with your phone camera to see this invoice</div></div>`;
}
/* Scanning an invoice barcode (or typing its number) opens that invoice */
function openInvoiceByScan(code) {
  if (!S.cur) return false;
  const c = String(code || '').trim().toUpperCase();
  if (!c) return false;
  const tx = S.cur.transactions.find(t => String(t.invoiceNo).toUpperCase() === c);
  if (!tx) return false;
  go('receipt', { invoiceNo: tx.id });
  toast('Opened invoice ' + tx.invoiceNo);
  return true;
}
function brandLogo() { return (typeof LOGO_DATA_URI !== 'undefined') ? LOGO_DATA_URI : ''; }
function numberToWords(n) {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const below1000 = (x) => {
    let out = '';
    if (x >= 100) { out += ones[Math.floor(x / 100)] + ' Hundred'; x %= 100; if (x) out += ' '; }
    if (x >= 20) { out += tens[Math.floor(x / 10)]; if (x % 10) out += '-' + ones[x % 10]; }
    else if (x > 0) out += ones[x];
    return out;
  };
  if (n === 0) return 'Zero';
  const units = [[1e9, 'Billion'], [1e6, 'Million'], [1e3, 'Thousand']];
  let out = '';
  for (const [v, name] of units) { if (n >= v) { out += (out ? ' ' : '') + below1000(Math.floor(n / v)) + ' ' + name; n %= v; } }
  if (n > 0) out += (out ? ' ' : '') + below1000(n);
  return out;
}
function amountInWords(amount) {
  const nu = Math.floor(amount + 1e-9), ch = Math.round((amount - nu) * 100);
  return `${numberToWords(nu)} Ngultrum${ch ? ' and ' + numberToWords(ch) + ' Chhertum' : ''} only`;
}
function gstBreakdown(tx) {
  const byRate = {};
  (tx.items || []).forEach(i => { const r = Number(i.taxRate || 0); byRate[r] = byRate[r] || { taxable: 0, tax: 0 }; byRate[r].taxable += Number(i.taxable || 0); byRate[r].tax += Number(i.tax || 0); });
  return Object.entries(byRate).sort((x, y) => Number(x[0]) - Number(y[0])).map(([rate, v]) => ({ rate: Number(rate), taxable: round2(v.taxable), tax: round2(v.tax) }));
}
function screenReceipt() {
  const tx = S.cur.transactions.find(x => x.id === S.ui.invoiceNo);
  if (!tx) return `<div class="empty-state">Transaction not found.</div>`;
  const biz = S.cur.business;
  const cust = S.cur.customers.find(c => c.id === tx.customerId);
  const payments = tx.payments && tx.payments.length ? tx.payments : (tx.paymentMethod ? [{ method: tx.paymentMethod, amount: tx.total }] : []);
  const logo = biz.logo || brandLogo();
  const ba = tx.billAdjust || {};
  const itemDisc = round2((tx.discountTotal || 0) - (ba.tierAmt || 0) - (ba.manualAmt || 0));
  return `
  <div class="row" style="justify-content:center;gap:10px;margin-bottom:16px;">
    <button class="btn outline" onclick="window.print()">Print receipt</button>
    <button class="btn outline" onclick="downloadReceiptPdf('${tx.id}')">Download PDF</button>
    <button class="btn outline" onclick="go('invoices')">Back to invoices</button>
    <button class="btn primary" onclick="go('pos')">New sale</button>
  </div>
  <div id="print-area">
  <div class="receipt">
    ${logo ? `<img class="logo" src="${logo}" alt="logo">` : ''}
    <h3>${escapeHtml(biz.name)}</h3>
    <div class="center">${escapeHtml(biz.address || '')}</div>
    <div class="center">${escapeHtml(biz.phone || '')}${biz.email ? ' · ' + escapeHtml(biz.email) : ''}</div>
    <div class="center">GST / TPN No: <b>${escapeHtml(biz.gstNo || '—')}</b></div>
    <div class="inv-title">TAX INVOICE</div>
    <hr>
    <div>Invoice: <b>${tx.invoiceNo}</b></div>
    <div>Date: ${fmtDate(tx.date)} ${tx.time}</div>
    <div>Cashier: ${escapeHtml(tx.cashier)}</div>
    <div>Customer: ${escapeHtml(customerName(tx.customerId))}${cust && cust.phone && cust.phone !== '—' ? ' · ' + escapeHtml(cust.phone) : ''}</div>
    ${cust && cust.gstId ? `<div>Customer GST/TPN: ${escapeHtml(cust.gstId)}</div>` : ''}
    ${tx.orderType ? `<div>Order: ${escapeHtml(tx.orderType)}${tx.tableNo ? ' — Table ' + escapeHtml(tx.tableNo) : ''}</div>` : ''}
    <hr>
    <table style="width:100%;"><thead><tr><th style="text-align:left;">Item</th><th>Qty</th><th>Price</th><th>GST</th><th>Total</th></tr></thead><tbody>
      ${tx.items.map(i => `<tr><td>${escapeHtml(i.name)}</td><td style="text-align:center;">${i.qty}</td><td style="text-align:right;">${amt(Number(i.price))}</td><td style="text-align:center;">${Number(i.taxRate || 0)}%</td><td style="text-align:right;">${amt(Number(i.total))}</td></tr>`).join('')}
    </tbody></table>
    <hr>
    <div class="row between"><span>Subtotal</span><span>${amt((tx.subtotal || 0))}</span></div>
    ${itemDisc > 0 ? `<div class="row between"><span>Item discounts</span><span>− ${amt(itemDisc)}</span></div>` : ''}
    ${ba.tierAmt > 0 ? `<div class="row between"><span>${escapeHtml(ba.custType)} pricing (${ba.tierPct}%)</span><span>− ${amt(ba.tierAmt)}</span></div>` : ''}
    ${ba.manualAmt > 0 ? `<div class="row between"><span>Discount${ba.manualType === 'percent' ? ' (' + ba.manualValue + '%)' : ''}</span><span>− ${amt(ba.manualAmt)}</span></div>` : ''}
    ${!tx.billAdjust && tx.discountTotal ? `<div class="row between"><span>Discount</span><span>− ${amt((tx.discountTotal || 0))}</span></div>` : ''}
    <div class="row between"><span>Taxable amount</span><span>${amt(tx.taxableAmount)}</span></div>
    ${gstBreakdown(tx).map(g => `<div class="row between"><span>GST @ ${g.rate}%</span><span>${amt(g.tax)}</span></div>`).join('')}
    ${tx.charges ? `<div class="row between"><span>Charges</span><span>${amt(tx.charges)}</span></div>` : ''}
    <div class="row between" style="font-weight:700;font-size:13.5px;"><span>Grand total (${dispCur()})</span><span>${amt(tx.total)}</span></div>
    <div style="font-size:10.5px;color:#666;margin-top:2px;">${amountInWords(tx.total)}</div>
    <hr>
    ${payments.map(p => `<div class="row between"><span>${escapeHtml(p.method)}${p.bankName ? ' — ' + escapeHtml(p.bankName) : ''}</span><span>${amt(Number(p.amount))}</span></div>${p.journalNo ? `<div style="font-size:10.5px;color:#888;">${isMobileWallet(p.method) ? 'Txn ID' : 'Journal No.'}: ${escapeHtml(p.journalNo)}</div>` : ''}${p.changeGiven ? `<div class="row between" style="font-size:11px;color:#888;"><span>Cash received</span><span>${amt(Number(p.cashReceived || 0))}</span></div><div class="row between" style="font-size:11px;color:#888;"><span>Change</span><span>${amt(Number(p.changeGiven))}</span></div>` : ''}`).join('')}
    ${tx.creditAmount ? `<div class="row between" style="font-weight:700;color:#B3452C;"><span>Outstanding (credit)</span><span>${amt(tx.creditAmount)}</span></div>` : ''}
    <hr>
    ${qrHTML(invoiceQrLink(tx))}
    ${barcodeBarsHTML(tx.invoiceNo)}
    <div class="center" style="margin-top:8px;">Thank you — please come again.</div>
    <div class="center" style="margin-top:6px;font-size:10px;color:#888;">Amounts in ${escapeHtml(currencyName(dispCur()))} (${dispCur()})${dispCur() !== baseCur() ? ` · converted from ${baseCur()} at 1 ${baseCur()} = ${fxRate(baseCur(), dispCur()).toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${dispCur()}` : ''} · GST as applicable</div>
    <div class="center" style="margin-top:8px;font-size:10px;color:#888;">Powered by Yuevaan Consultancy · Thimphu, Bhutan</div>
  </div>
  </div>`;
}

function downloadReceiptPdf(txnId) {
  const tx = S.cur.transactions.find(x => x.id === txnId);
  if (!tx) return;
  if (!window.jspdf) { toast('PDF library did not load — use Print receipt instead.'); return; }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: [80, 230 + tx.items.length * 6] });
  const biz = S.cur.business;
  const cust = S.cur.customers.find(c => c.id === tx.customerId);
  let y = 8;
  const logo = biz.logo || brandLogo();
  if (logo) { try { doc.addImage(logo, logo.includes('image/png') ? 'PNG' : 'JPEG', 30, y, 20, 20); y += 23; } catch (e) { /* logo is optional */ } }
  const line = (txt, size = 9, bold = false, center = true) => {
    doc.setFontSize(size); doc.setFont(undefined, bold ? 'bold' : 'normal');
    if (center) doc.text(String(txt), 40, y, { align: 'center' }); else doc.text(String(txt), 5, y);
    y += size * 0.5 + 2;
  };
  const row = (l, r, bold = false, size = 8) => {
    doc.setFontSize(size); doc.setFont(undefined, bold ? 'bold' : 'normal');
    doc.text(String(l), 5, y); doc.text(String(r), 75, y, { align: 'right' }); y += size * 0.5 + 2;
  };
  line(biz.name, 12, true);
  if (biz.address) line(biz.address, 8);
  if (biz.phone) line(biz.phone, 8);
  line(`GST / TPN No: ${biz.gstNo || '—'}`, 8);
  line('TAX INVOICE', 10, true);
  y += 1;
  line(`Invoice: ${tx.invoiceNo}`, 8, false, false);
  line(`Date: ${fmtDate(tx.date)} ${tx.time}`, 8, false, false);
  line(`Cashier: ${tx.cashier}`, 8, false, false);
  line(`Customer: ${customerName(tx.customerId)}`, 8, false, false);
  if (cust && cust.gstId) line(`Customer GST/TPN: ${cust.gstId}`, 8, false, false);
  y += 2;
  tx.items.forEach(i => { row(`${i.qty} x ${i.name} (GST ${Number(i.taxRate || 0)}%)`.slice(0, 40), amt(Number(i.total))); });
  y += 2;
  const ba = tx.billAdjust || {};
  row('Subtotal', amt((tx.subtotal || 0)));
  if (tx.discountTotal) row('Discounts', '- ' + amt((tx.discountTotal || 0)));
  row('Taxable amount', amt(tx.taxableAmount));
  gstBreakdown(tx).forEach(g => row(`GST @ ${g.rate}%`, amt(g.tax)));
  if (tx.charges) row('Charges', amt(tx.charges));
  row(`Grand total (${dispCur()})`, amt(tx.total), true, 10);
  doc.setFontSize(7); doc.setFont(undefined, 'normal');
  const words = doc.splitTextToSize(amountInWords(tx.total), 70); doc.text(words, 5, y); y += words.length * 3.5 + 2;
  (tx.payments || []).forEach(p => row(`${p.method}${p.journalNo ? ' (' + p.journalNo + ')' : ''}`.slice(0, 40), amt(Number(p.amount))));
  y += 3;
  { const qm = qrMatrix(invoiceQrLink(tx));
    if (qm) { const n = qm.length, mq = 44 / n, x0 = 40 - 22; doc.setFillColor(0, 0, 0);
      qm.forEach((row, r) => { for (let c = 0; c < n;) { if (row[c] === '1') { let e = c; while (row[e] === '1') e++; doc.rect(x0 + c * mq, y + r * mq, (e - c) * mq, mq, 'F'); c = e; } else c++; } });
      y += 46; doc.setFontSize(6); doc.text('Scan with your phone camera to see this invoice', 40, y, { align: 'center' }); y += 4; } }
  { const { runs, total } = code128Runs(tx.invoiceNo), mod = 70 / (total + 20); // 70mm incl. quiet zones
    doc.setFillColor(0, 0, 0); runs.forEach(([x, w]) => doc.rect(5 + (x + 10) * mod, y, w * mod, 12, 'F'));
    y += 15; line(tx.invoiceNo, 7); }
  y += 2;
  line('Thank you — please come again.', 8);
  line('Powered by Yuevaan Consultancy · Thimphu, Bhutan', 6);
  doc.save(`${tx.invoiceNo}.pdf`);
}

function screenInvoices() {
  const sts = [...new Set(S.cur.transactions.map(t => t.status))];
  return `<div class="toolbar">${searchBox(`id="inv-search" placeholder="Search invoice or customer, or scan a receipt" value="${escapeHtml(S.ui.q || '')}" oninput="S.ui.q=this.value;renderInvoicesTable()" onkeydown="if(event.key==='Enter'){event.preventDefault();if(!openInvoiceByScan(this.value))toast('No invoice matches that number.');}"`)}
    <select id="inv-st" aria-label="Status" onchange="S.ui.invSt=this.value;renderInvoicesTable()"><option value="">All statuses</option>${sts.map(s => `<option ${S.ui.invSt === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}</select><span class="spacer"></span>
    ${userCanAccess(S.session.employee, 'pos') ? `<button class="btn primary" onclick="go('pos')">${icon('plus')}New sale</button>` : ''}</div>
  <div id="invoices-table">${invoicesTableHTML([...S.cur.transactions].sort((a, b) => b.createdAt.localeCompare(a.createdAt)))}</div>`;
}
function invoicesTableHTML(list) {
  const q = (S.ui.q || '').trim().toLowerCase(), st = S.ui.invSt || '';
  const rows = list.filter(t => (!q || (t.invoiceNo + customerName(t.customerId)).toLowerCase().includes(q)) && (!st || t.status === st));
  return `<div class="list-count">${rows.length} sale${rows.length === 1 ? '' : 's'}</div><div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Cashier</th><th>Payment</th><th>Status</th><th class="num">GST</th><th class="num">Total</th><th></th></tr></thead><tbody>
    ${rows.map(t => `<tr class="clickable" onclick="go('receipt',{invoiceNo:'${t.id}'})"><td class="mono strong">${t.invoiceNo}</td><td class="nowrap">${fmtDate(t.date)} ${t.time}</td><td>${escapeHtml(customerName(t.customerId))}</td><td class="dim">${escapeHtml(t.cashier || '')}</td><td>${escapeHtml(t.paymentMethod || '—')}</td><td>${statusPill(t.status)}</td><td class="mono num dim">${money(t.taxAmount)}</td><td class="mono num strong">${money(t.total)}</td>
      <td><span class="actions"><button class="btn sm outline" onclick="event.stopPropagation();go('receipt',{invoiceNo:'${t.id}'})">View</button>${t.status === 'Completed' && can('void') ? `<button class="btn sm ghost danger" onclick="event.stopPropagation();voidTxn('${t.id}')">Void</button>` : ''}</span></td></tr>`).join('') || `<tr><td colspan="9" class="empty-state">${q || st ? 'No sales match these filters.' : 'No sales yet.'}</td></tr>`}
  </tbody></table></div>`;
}
function renderInvoicesTable(){ const el=document.getElementById('invoices-table'); if(el) el.innerHTML = invoicesTableHTML([...S.cur.transactions].sort((a,b)=>b.createdAt.localeCompare(a.createdAt))); }
async function voidTxn(id) {
  if (!can('void')) { denied('void sales'); return; }
  const t = S.cur.transactions.find(x => x.id === id);
  if (!t || t.status !== 'Completed') return;
  if (!confirm(`Void invoice ${t.invoiceNo}? This restores stock and keeps a voided record — it will not be deleted.`)) return;
  t.status = 'Voided';
  t.items.forEach(i => {
    const p = S.cur.products.find(p => p.id === i.productId);
    if (p) p.stock += i.qty;
    S.cur.inventory.push({ id: uid('mv_'), productId: i.productId, type: 'Void restock', qty: i.qty, note: t.invoiceNo, at: new Date().toISOString() });
  });
  logAudit('Invoice voided', `${t.invoiceNo} — ${money(t.total)}`);
  await Promise.all([saveCollection('transactions'), saveCollection('products'), saveCollection('inventory')]);
  render(); toast('Invoice voided; stock restored.');
}

/* ============================================================
   GST / TAX REPORTS — flexible date-time filtering
   ============================================================ */
function ensureGstFilter() {
  if (!S.ui.from) S.ui.from = todayISO();
  if (!S.ui.to) S.ui.to = todayISO();
  if (!S.ui.fromTime) S.ui.fromTime = '00:00';
  if (!S.ui.toTime) S.ui.toTime = '23:59';
}
function inRange(t) {
  const from = new Date(`${S.ui.from}T${S.ui.fromTime}:00`);
  const to = new Date(`${S.ui.to}T${S.ui.toTime}:59`);
  const at = new Date(`${t.date}T${t.time}:00`);
  return at >= from && at <= to;
}
function quickRange(kind) {
  const d = new Date();
  const iso = (dt) => dt.toISOString().slice(0, 10);
  let from = new Date(d), to = new Date(d);
  if (kind === 'today') { /* defaults */ }
  else if (kind === 'yesterday') { from.setDate(d.getDate() - 1); to.setDate(d.getDate() - 1); }
  else if (kind === 'week') { const day = d.getDay() || 7; from.setDate(d.getDate() - day + 1); }
  else if (kind === 'lastweek') { const day = d.getDay() || 7; from.setDate(d.getDate() - day - 6); to.setDate(d.getDate() - day); }
  else if (kind === 'month') { from = new Date(d.getFullYear(), d.getMonth(), 1); }
  else if (kind === 'lastmonth') { from = new Date(d.getFullYear(), d.getMonth() - 1, 1); to = new Date(d.getFullYear(), d.getMonth(), 0); }
  else if (kind === 'year') { from = new Date(d.getFullYear(), 0, 1); }
  S.ui.from = iso(from); S.ui.to = iso(to); S.ui.fromTime = '00:00'; S.ui.toTime = '23:59';
  render();
}
function screenGst() {
  ensureGstFilter();
  const all = S.cur.transactions;
  const filtered = all.filter(t => inRange(t));
  const completed = filtered.filter(t => t.status === 'Completed');
  const refunded = filtered.filter(t => t.status === 'Refunded' || t.status === 'Partially Refunded');
  const voided = filtered.filter(t => t.status === 'Voided' || t.status === 'Cancelled');
  const grossSales = completed.reduce((s, t) => s + t.total, 0);
  const taxable = completed.reduce((s, t) => s + t.taxableAmount, 0);
  const gst = completed.reduce((s, t) => s + t.taxAmount, 0);
  const discounts = completed.reduce((s, t) => s + t.discountTotal, 0);
  const netSales = grossSales - refunded.reduce((s, t) => s + t.total, 0);

  const byDay = {};
  completed.forEach(t => {
    byDay[t.date] = byDay[t.date] || { sales: 0, taxable: 0, gst: 0, count: 0 };
    byDay[t.date].sales += t.total; byDay[t.date].taxable += t.taxableAmount; byDay[t.date].gst += t.taxAmount; byDay[t.date].count++;
  });
  const byRate = {};
  completed.forEach(t => t.items.forEach(i => {
    const key = i.taxRate + '%';
    byRate[key] = byRate[key] || { taxable: 0, gst: 0 };
    byRate[key].taxable += i.taxable; byRate[key].gst += i.tax;
  }));

  return `
  <div style="margin-bottom:20px;">${rangeBar(['today','yesterday','week','lastweek','month','lastmonth','year'], 'time')}</div>
  <div class="grid cols-4">
    <div class="card kpi"><div class="label">Total Sales</div><div class="value">${money(grossSales)}</div></div>
    <div class="card kpi"><div class="label">Taxable Sales</div><div class="value">${money(taxable)}</div></div>
    <div class="card kpi"><div class="label">GST Collected</div><div class="value good">${money(gst)}</div></div>
    <div class="card kpi"><div class="label">Transactions</div><div class="value">${completed.length}</div></div>
  </div>
  <div class="grid cols-4" style="margin-top:16px;">
    <div class="card kpi"><div class="label">Discounts</div><div class="value">${money(discounts)}</div></div>
    <div class="card kpi"><div class="label">Refunds</div><div class="value warn">${money(refunded.reduce((s,t)=>s+t.total,0))}</div></div>
    <div class="card kpi"><div class="label">Voided</div><div class="value">${voided.length}</div></div>
    <div class="card kpi"><div class="label">Net Sales</div><div class="value good">${money(netSales)}</div></div>
  </div>

  <div class="section-title">Daily breakdown <span class="hint"><button class="link-btn" onclick="exportGstCsv('daily')">Export CSV</button></span></div>
  <div class="table-wrap"><table><thead><tr><th>Date</th><th>Sales</th><th>Taxable</th><th>GST</th><th>Transactions</th></tr></thead><tbody>
    ${Object.keys(byDay).length ? Object.entries(byDay).sort((a,b)=>a[0].localeCompare(b[0])).map(([d, v]) => `<tr><td>${fmtDate(d)}</td><td class="mono">${money(v.sales)}</td><td class="mono">${money(v.taxable)}</td><td class="mono">${money(v.gst)}</td><td class="mono">${v.count}</td></tr>`).join('') : `<tr><td colspan="5" class="empty-state">No transactions in this range.</td></tr>`}
  </tbody></table></div>

  <div class="section-title">GST rate breakdown <span class="hint"><button class="link-btn" onclick="exportGstCsv('rate')">Export CSV</button></span></div>
  <div class="table-wrap"><table><thead><tr><th>Rate</th><th>Taxable amount</th><th>GST amount</th></tr></thead><tbody>
    ${Object.keys(byRate).length ? Object.entries(byRate).map(([r, v]) => `<tr><td>${r}</td><td class="mono">${money(v.taxable)}</td><td class="mono">${money(v.gst)}</td></tr>`).join('') : `<tr><td colspan="3" class="empty-state">No transactions in this range.</td></tr>`}
  </tbody></table></div>

  <div class="section-title">Transactions in range <span class="hint"><button class="link-btn" onclick="exportGstCsv('txns')">Export CSV</button> · <button class="link-btn" onclick="window.print()">Print</button></span></div>
  <div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Date</th><th>Time</th><th>Taxable</th><th>GST</th><th>Total</th><th>Status</th></tr></thead><tbody>
    ${filtered.length ? filtered.map(t => `<tr><td class="mono">${t.invoiceNo}</td><td>${fmtDate(t.date)}</td><td>${t.time}</td><td class="mono">${money(t.taxableAmount)}</td><td class="mono">${money(t.taxAmount)}</td><td class="mono">${money(t.total)}</td><td><span class="pill status-${t.status.replace(' ','')}">${t.status}</span></td></tr>`).join('') : `<tr><td colspan="7" class="empty-state">No transactions in this range.</td></tr>`}
  </tbody></table></div>
  <div style="font-size:12.5px;color:var(--muted);margin-top:10px;">GST rates are locked to the rate active at the time of sale — changing a rate in Settings never recalculates historical transactions.</div>
  `;
}
function exportGstCsv(kind) {
  const all = S.cur.transactions.filter(t => inRange(t));
  let csv = '';
  if (kind === 'txns') {
    csv = 'Invoice,Date,Time,Taxable,GST,Total,Status\n' + all.map(t => `${t.invoiceNo},${t.date},${t.time},${t.taxableAmount},${t.taxAmount},${t.total},${t.status}`).join('\n');
  } else if (kind === 'daily') {
    const byDay = {};
    all.filter(t=>t.status==='Completed').forEach(t => { byDay[t.date] = byDay[t.date] || {sales:0,taxable:0,gst:0,count:0}; byDay[t.date].sales+=t.total; byDay[t.date].taxable+=t.taxableAmount; byDay[t.date].gst+=t.taxAmount; byDay[t.date].count++; });
    csv = 'Date,Sales,Taxable,GST,Transactions\n' + Object.entries(byDay).map(([d,v])=>`${d},${v.sales},${v.taxable},${v.gst},${v.count}`).join('\n');
  } else {
    const byRate = {};
    all.filter(t=>t.status==='Completed').forEach(t => t.items.forEach(i => { const k=i.taxRate+'%'; byRate[k]=byRate[k]||{taxable:0,gst:0}; byRate[k].taxable+=i.taxable; byRate[k].gst+=i.tax; }));
    csv = 'Rate,Taxable,GST\n' + Object.entries(byRate).map(([r,v])=>`${r},${v.taxable},${v.gst}`).join('\n');
  }
  downloadBlob(csv, `gst-${kind}-${S.ui.from}_to_${S.ui.to}.csv`);
}

/* ============================================================
   SALES REPORTS
   ============================================================ */
function reportsCharts(filtered, byCategory) {
  const daily = {}; filtered.forEach(t => { daily[t.date] = (daily[t.date] || 0) + Number(t.total || 0); });
  const days = Object.entries(daily).sort((a, b) => a[0].localeCompare(b[0])).slice(-10);
  const cats = Object.entries(byCategory).sort((a, b) => b[1] - a[1]).slice(0, 6), none = '<div class="empty-state">No sales in this range.</div>';
  const profit = days.map(([d]) => [shortDay(d), estimatedProfitFor(filtered.filter(t => t.date === d), d, d)]);
  return `<div class="split even">${panel('Revenue by date', days.length ? columnChart(days.map(([d, v]) => [shortDay(d), v])) : none, days.length === 10 ? '<span class="hint">Latest 10 days with sales</span>' : '')}${panel('Estimated profit by date', days.length ? columnChart(profit) : none)}</div>
  ${panel('Sales by category', cats.length ? barList(cats.map(([c, v]) => [c || 'Uncategorised', v, money(v)])) : none)}`;
}

function screenReports() {
  ensureGstFilter();
  const filtered = S.cur.transactions.filter(t => inRange(t) && t.status === 'Completed'), byCashier = {}, byCategory = {};
  filtered.forEach(t => {
    byCashier[t.cashier] = (byCashier[t.cashier] || 0) + t.total;
    t.items.forEach(i => { const p = S.cur.products.find(p => p.id === i.productId); const cat = p ? p.category : 'Uncategorised'; byCategory[cat] = (byCategory[cat] || 0) + i.total; });
  });
  const total = filtered.reduce((s, t) => s + t.total, 0);
  const table = (head, o) => `<div class="table-wrap"><table><thead><tr><th>${head}</th><th class="num">Sales</th></tr></thead><tbody>${Object.entries(o).sort((a, b) => b[1] - a[1]).map(([c, a]) => `<tr><td>${escapeHtml(c || 'Uncategorised')}</td><td class="mono num strong">${money(a)}</td></tr>`).join('') || `<tr><td colspan="2" class="empty-state">No sales in this range.</td></tr>`}</tbody></table></div>`;
  return `<div class="stack">${rangeBar(['today', 'yesterday', 'week', 'lastweek', 'month', 'lastmonth', 'year'])}
  <div><div class="grid cols-4">${kpi('Gross sales', money(total), { icon: 'cash' })}${kpi('Transactions', filtered.length, { icon: 'invoices' })}${kpi('Average transaction', money(filtered.length ? total / filtered.length : 0), { icon: 'reports' })}${kpi('Estimated profit', money(estimatedProfit(filtered)), { icon: 'gst' })}</div>
  <p class="hint">Estimated profit = revenue − cost of goods sold (from purchase price) − expenses in range.</p></div>
  ${reportsCharts(filtered, byCategory)}
  <div class="split even">${panel('Sales by employee', table('Cashier', byCashier))}${panel('All categories', table('Category', byCategory))}</div></div>`;
}
function estimatedProfit(txns) {
  return estimatedProfitFor(txns, S.ui.from, S.ui.to);
}
function estimatedProfitFor(txns, from, to) {
  const revenue = txns.reduce((s,t)=>s+t.total,0);
  const cogs = txns.reduce((s,t)=>s+t.items.reduce((ss,i)=>{ const p=S.cur.products.find(p=>p.id===i.productId); return ss+(p?p.purchasePrice*i.qty:0); },0),0);
  const expenses = S.cur.expenses.filter(e=>e.date>=from && e.date<=to).reduce((s,e)=>s+e.amount,0);
  return round2(revenue - cogs - expenses);
}

/* ============================================================
   CUSTOMERS / SUPPLIERS / EXPENSES (generic CRUD pattern)
   ============================================================ */
function screenCustomers() {
  const list = S.cur.customers, owing = list.filter(c => (c.outstandingBalance || 0) > 0);
  return `<div class="stack"><div class="grid cols-3">${kpi('Customers', list.filter(c => c.active !== false).length, { icon: 'customers' })}${kpi('Credit outstanding', money(owing.reduce((s, c) => s + Number(c.outstandingBalance), 0)), { icon: 'payments', tone: owing.length ? 'warn' : '' })}${kpi('Customers with a balance', owing.length, { icon: 'clock' })}</div>
  <div><div class="toolbar">${searchBox(`placeholder="Search name, type or phone" oninput="filterRows(this,'customers-table')"`)}<span class="spacer"></span><button class="btn primary" onclick="openCustomerModal()">${icon('plus')}Add customer</button></div>
  <div class="table-wrap" id="customers-table"><table><thead><tr><th>Customer</th><th>Type</th><th>Phone</th><th class="num">Total spent</th><th class="num">Credit limit</th><th class="num">Outstanding</th><th></th></tr></thead><tbody>
    ${list.map(c => `<tr><td><div class="cell-main">${avatar(c.name)}<b>${escapeHtml(c.name)}</b>${c.active === false ? '<span class="pill">Inactive</span>' : ''}</div></td><td>${escapeHtml(c.type || 'Walk-in')}</td><td class="mono nowrap">${escapeHtml(c.phone)}</td><td class="mono num">${money(c.totalSpent || 0)}</td><td class="mono num dim">${money(c.creditLimit || 0)}</td><td class="mono num strong ${(c.outstandingBalance || 0) > 0 ? 'bad' : ''}">${money(c.outstandingBalance || 0)}</td>
      <td><span class="actions">${(c.outstandingBalance || 0) > 0 ? `<button class="btn sm primary" onclick="openReceivePaymentModal('${c.id}')">Receive payment</button>` : ''}<button class="btn sm outline" onclick="viewCustomerHistory('${c.id}');document.getElementById('customer-history').scrollIntoView({behavior:'smooth'})">History</button></span></td></tr>`).join('') + noMatchRow(7) || ''}${list.length ? '' : `<tr><td colspan="7" class="empty-state">No customers yet.</td></tr>`}
  </tbody></table></div></div>
  <div id="customer-history"></div></div>`;
}
function customerFields() {
  return [
    { name: 'name', label: 'Full name' },
    { name: 'type', label: 'Customer type', type: 'select', options: customerTypesFor(S.cur.business) },
    { name: 'phone', label: 'Contact number' },
    { name: 'email', label: 'Email', required: false },
    { name: 'address', label: 'Address', required: false },
    { name: 'gstId', label: 'Tax / GST ID (if business)', required: false },
    { name: 'creditLimit', label: 'Credit limit', type: 'number', step: '0.01', required: false },
    { name: 'notes', label: 'Notes / remarks', type: 'textarea', required: false },
  ];
}
function openCustomerModal() {
  openFormModal('Add customer', customerFields(), async (v) => {
    S.cur.customers.push({ id: uid('cus_'), totalSpent: 0, outstandingBalance: 0, active: true, ...v });
    await saveCollection('customers'); render(); toast('Customer added.');
  }, {}, true);
}
// Credit ledger: customer pays off (part of) their outstanding balance.
function openReceivePaymentModal(id) {
  const c = S.cur.customers.find(c => c.id === id);
  if (!c) return;
  const due = round2(c.outstandingBalance || 0);
  openFormModal(`Receive payment — ${c.name}`, [
    { name: 'amount', label: `Amount received (outstanding ${money(due)})`, type: 'number', step: '0.01', default: due },
    { name: 'method', label: 'Payment method', type: 'select', options: PAYMENT_METHOD_TYPES.filter(m => m !== 'Credit') },
    { name: 'bankName', label: 'Bank name (bank payments only)', required: false },
    { name: 'journalNo', label: 'Journal No. / Transaction ID (bank & mobile wallet)', required: false },
    { name: 'remarks', label: 'Remarks', type: 'textarea', required: false },
  ], async (v) => {
    const amount = round2(Number(v.amount) || 0);
    if (amount <= 0) { toast('Enter an amount greater than zero.'); return; }
    if (amount > due) { toast(`Amount is more than the outstanding balance (${money(due)}).`); return; }
    c.outstandingBalance = round2(due - amount);
    S.cur.counters.settlement = (S.cur.counters.settlement || 0) + 1;
    S.cur.payments.push({
      id: uid('pay_'), invoiceId: `CR-${pad(S.cur.counters.settlement, 4)}`, txnId: null, businessId: S.cur.business.businessId,
      customerId: id, method: v.method, amount, charges: 0, bankName: v.bankName || '', journalNo: v.journalNo || '',
      remarks: v.remarks || 'Credit balance payment', kind: 'Credit settlement',
      date: todayISO(), time: nowTime(), createdBy: S.session.employee.name || S.session.employee.username, status: 'Completed'
    });
    logAudit('Credit payment received', `${c.name}: ${money(amount)} via ${v.method} — balance now ${money(c.outstandingBalance)}`);
    await Promise.all([saveCollection('customers'), saveCollection('payments'), saveTenant(['counters'])]);
    render(); toast(`${money(amount)} received from ${c.name}. Balance: ${money(c.outstandingBalance)}.`);
    viewCustomerHistory(id);
  }, {}, true);
}
function viewCustomerHistory(id) {
  const c = S.cur.customers.find(c => c.id === id);
  const txns = S.cur.transactions.filter(t => t.customerId === id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const settlements = S.cur.payments.filter(p => p.customerId === id && p.kind === 'Credit settlement').sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  document.getElementById('customer-history').innerHTML = `
  <div class="section-title">History — ${escapeHtml(c.name)}</div>
  <div class="grid cols-3" style="margin-bottom:12px;">
    <div class="card kpi"><div class="label">Total spending</div><div class="value">${money(c.totalSpent||0)}</div></div>
    <div class="card kpi"><div class="label">Outstanding credit</div><div class="value warn">${money(c.outstandingBalance||0)}</div></div>
    <div class="card kpi"><div class="label">Credit limit</div><div class="value">${money(c.creditLimit||0)}</div></div>
  </div>
  <div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Date</th><th>Total</th><th>Paid</th><th>Credit</th><th>Status</th></tr></thead><tbody>
    ${txns.length ? txns.map(t => `<tr><td class="mono">${t.invoiceNo}</td><td>${fmtDate(t.date)}</td><td class="mono">${money(t.total)}</td><td class="mono">${money(t.amountPaid||0)}</td><td class="mono">${money(t.creditAmount||0)}</td><td><span class="pill status-${t.status.replace(' ','')}">${t.status}</span></td></tr>`).join('') : `<tr><td colspan="6" class="empty-state">No purchases yet.</td></tr>`}
  </tbody></table></div>
  <div class="section-title">Payments received against credit</div>
  <div class="table-wrap"><table><thead><tr><th>Date</th><th>Ref</th><th>Method</th><th>Amount</th><th>Details</th></tr></thead><tbody>
    ${settlements.length ? settlements.map(p => `<tr><td>${fmtDate(p.date)} ${p.time}</td><td class="mono">${escapeHtml(p.invoiceId)}</td><td>${escapeHtml(p.method)}</td><td class="mono">${money(p.amount)}</td><td style="font-size:11.5px;">${escapeHtml(p.journalNo || '')} ${escapeHtml(p.remarks || '')}</td></tr>`).join('') : `<tr><td colspan="5" class="empty-state">No balance payments recorded yet.</td></tr>`}
  </tbody></table></div>`;
}

function screenSuppliers() {
  const list = S.cur.suppliers, sum = k => list.reduce((s, x) => s + (Number(x[k]) || 0), 0), n = id => S.cur.products.filter(p => p.supplierId === id && p.active !== false).length;
  return `<div class="stack"><div class="grid cols-3">${kpi('Suppliers', list.length, { icon: 'suppliers' })}${kpi('Paid to date', money(sum('amountPaid')), { icon: 'cash' })}${kpi('Outstanding', money(sum('amountOutstanding')), { icon: 'clock', tone: sum('amountOutstanding') ? 'warn' : '' })}</div>
  <div><div class="toolbar">${searchBox(`placeholder="Search suppliers" oninput="filterRows(this,'suppliers-table')"`)}<span class="spacer"></span><button class="btn primary" onclick="openSupplierModal()">${icon('plus')}Add supplier</button></div>
  <div class="table-wrap" id="suppliers-table"><table><thead><tr><th>Supplier</th><th>Contact</th><th class="num">Products</th><th class="num">Paid</th><th class="num">Outstanding</th></tr></thead><tbody>
    ${list.map(s => `<tr><td><div class="cell-main">${avatar(s.name)}<b>${escapeHtml(s.name)}</b></div></td><td class="mono">${escapeHtml(s.contact)}</td><td class="mono num">${n(s.id)}</td><td class="mono num">${money(s.amountPaid || 0)}</td><td class="mono num strong ${s.amountOutstanding > 0 ? 'bad' : ''}">${money(s.amountOutstanding || 0)}</td></tr>`).join('')}${noMatchRow(5)}${list.length ? '' : `<tr><td colspan="5" class="empty-state">No suppliers yet.</td></tr>`}
  </tbody></table></div></div></div>`;
}
function openSupplierModal() {
  openFormModal('Add supplier', [
    { name: 'name', label: 'Name' }, { name: 'contact', label: 'Contact (phone/email)' },
    { name: 'amountPaid', label: 'Amount paid so far', type: 'number', required: false },
    { name: 'amountOutstanding', label: 'Amount outstanding', type: 'number', required: false },
  ], async (v) => { S.cur.suppliers.push({ id: uid('sup_'), ...v }); await saveCollection('suppliers'); render(); toast('Supplier added.'); });
}

function screenExpenses() {
  const list = [...S.cur.expenses].sort((a, b) => b.date.localeCompare(a.date)), sum = l => l.reduce((s, e) => s + Number(e.amount || 0), 0), mo = todayISO().slice(0, 7);
  return `<div class="stack"><div class="grid cols-3">${kpi('Today', money(sum(list.filter(e => e.date === todayISO()))), { icon: 'expenses' })}${kpi('This month', money(sum(list.filter(e => e.date.startsWith(mo)))), { icon: 'clock' })}${kpi('All time', money(sum(list)), { icon: 'reports' })}</div>
  <div><div class="toolbar">${searchBox(`placeholder="Search expenses" oninput="filterRows(this,'expenses-table')"`)}<span class="spacer"></span><button class="btn primary" onclick="openExpenseModal()">${icon('plus')}Record expense</button></div>
  <div class="table-wrap" id="expenses-table"><table><thead><tr><th>Date</th><th>Expense</th><th>Category</th><th>Payment</th><th>Recorded by</th><th class="num">Amount</th></tr></thead><tbody>
    ${list.map(e => `<tr><td class="nowrap">${fmtDate(e.date)}</td><td class="strong">${escapeHtml(e.name)}</td><td><span class="pill">${escapeHtml(e.category)}</span></td><td>${escapeHtml(e.paymentMethod)}</td><td class="dim">${escapeHtml(e.employee || '')}</td><td class="mono num strong">${money(e.amount)}</td></tr>`).join('')}${noMatchRow(6)}${list.length ? '' : `<tr><td colspan="6" class="empty-state">No expenses recorded yet.</td></tr>`}
  </tbody></table></div></div></div>`;
}
function openExpenseModal() {
  openFormModal('Record expense', [
    { name: 'name', label: 'Expense name' },
    { name: 'category', label: 'Category', type: 'select', options: ['Rent','Utilities','Salaries','Supplies','Maintenance','Marketing','Other'] },
    { name: 'amount', label: 'Amount', type: 'number', step: '0.01' },
    { name: 'date', label: 'Date', type: 'date', default: todayISO() },
    { name: 'paymentMethod', label: 'Payment method', type: 'select', options: ['Cash','Card','Bank Transfer','Other'] },
    { name: 'description', label: 'Description', type: 'textarea', required: false },
  ], async (v) => {
    S.cur.expenses.push({ id: uid('exp_'), employee: S.session.employee.name || S.session.employee.username, status: 'Recorded', ...v });
    await saveCollection('expenses'); render(); toast('Expense recorded.');
  });
}

/* ============================================================
   USERS & ROLES
   ============================================================ */
function accessSummary(u) {
  const type = S.cur.business.type;
  if (u.role === 'Admin') return '<span class="pill status-Completed">Full access</span>';
  const ep = effectivePerms(u, type);
  const names = groupsFor(type).filter(g => ep.screens.includes(g.id)).map(g => g.label.split(' /')[0].split(',')[0]);
  const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3} more` : '');
  return `<div style="">${names.length ? escapeHtml(shown) : '<i>Dashboard only</i>'}</div><div style="font-size:12.5px;color:var(--muted);">${ep.actions.length} of ${ACTIONS.length} actions allowed</div>`;
}
function screenUsers() {
  const list = S.cur.users, me = S.session.employee.username;
  return `<p class="lead">Choose which screens each employee can open and which actions they can perform. Admins always have full access.</p>
  <div class="toolbar">${searchBox(`placeholder="Search employees" oninput="filterRows(this,'users-table')"`)}<span class="spacer"></span><button class="btn primary" onclick="openUserModal()">${icon('plus')}Add employee</button></div>
  <div class="table-wrap" id="users-table"><table><thead><tr><th>Employee</th><th>Role</th><th>Access</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map(u => `<tr><td><div class="cell-main">${avatar(u.name || u.username)}<span><b>${escapeHtml(u.name)}</b><small class="mono">${escapeHtml(u.username)}${u.username === me ? ' · you' : ''}</small></span></div></td><td>${escapeHtml(u.role)}</td><td>${accessSummary(u)}</td>
      <td>${u.active !== false ? '<span class="pill status-Completed">Active</span>' : '<span class="pill status-Refunded">Disabled</span>'}</td>
      <td><span class="actions"><button class="btn sm outline" onclick="openUserModal('${escapeHtml(u.username)}')">Edit access</button>${u.username === me ? '' : `<button class="btn sm ghost ${u.active !== false ? 'danger' : ''}" onclick="toggleUser('${escapeHtml(u.username)}')">${u.active !== false ? 'Disable' : 'Enable'}</button>`}</span></td></tr>`).join('')}${noMatchRow(5)}
  </tbody></table></div>`;
}
function userModalFields(isEdit, lockRole) {
  const type = S.cur.business.type;
  const f = [
    { name: 'name', label: 'Full name' },
    ...(!isEdit && branchOwner() && companyOutlets(true).length > 1 ? [{ name: 'outlet', label: 'Company branch', type: 'select', options: companyOutlets(true).map(outletLabel) }] : []),
    isEdit ? { type: 'heading', label: '' } : { name: 'username', label: 'Employee ID / Username' },
    { name: 'password', label: isEdit ? 'Reset password (leave blank to keep the current one)' : 'Starting password (they can change it after login)', type: 'password', required: !isEdit },
    { name: 'role', label: lockRole ? 'Role (your own role cannot be changed)' : 'Role (loads a starting set of privileges)', type: 'select', options: ROLES, onchange: 'applyRoleTemplate(this.value)' },
    { type: 'heading', label: 'Screens this employee can open', hint: 'Dashboard and receipts are always available' },
    ...groupsFor(type).map(g => ({ name: 'g_' + g.id, label: g.label, type: 'checkbox', perm: true })),
    { type: 'heading', label: 'Actions this employee can perform' },
    ...ACTIONS.map(a => ({ name: 'a_' + a.k, label: a.label, type: 'checkbox', perm: true })),
  ];
  return f;
}
function applyRoleTemplate(role) {
  const t = roleTemplate(role, S.cur.business.type);
  const form = document.getElementById('dynform'); if (!form) return;
  groupsFor(S.cur.business.type).forEach(g => { const el = form.elements['g_' + g.id]; if (el) el.checked = t.screens.includes(g.id); });
  ACTIONS.forEach(a => { const el = form.elements['a_' + a.k]; if (el) el.checked = t.actions.includes(a.k); });
}
function openUserModal(username, prefill) {
  const type = S.cur.business.type;
  const existing = username ? S.cur.users.find(u => u.username === username) : null;
  const isEdit = !!existing, lockRole = isEdit && existing.username === S.session.employee.username;
  let initial;
  if (prefill) initial = prefill;
  else {
    const role = existing ? existing.role : 'Cashier';
    const ep = existing ? effectivePerms(existing, type) : roleTemplate(role, type);
    initial = { name: existing ? existing.name : '', username: existing ? existing.username : '', password: '', role, outlet: outletLabel(S.cur.business) };
    groupsFor(type).forEach(g => { initial['g_' + g.id] = ep.screens.includes(g.id); });
    ACTIONS.forEach(a => { initial['a_' + a.k] = ep.actions.includes(a.k); });
  }
  openFormModal(isEdit ? `Edit access — ${existing.name || existing.username}` : 'Add employee', userModalFields(isEdit, lockRole), async (v) => {
    const retry = (msg) => { toast(msg); setTimeout(() => openUserModal(username, { ...v }), 50); };
    const uname = isEdit ? existing.username : String(v.username || '').trim();
    if (!String(v.name || '').trim()) return retry('Please enter the employee name.');
    if (!uname) return retry('Please enter a username.');
    if (!isEdit && S.cur.users.some(u => String(u.username).toLowerCase() === uname.toLowerCase())) return retry('That username already exists.');
    if (!isEdit && (v.password || '').length < 4) return retry('Starting password must be at least 4 characters.');
    if (isEdit && v.password && v.password.length < 4) return retry('New password must be at least 4 characters.');
    const role = lockRole ? existing.role : v.role;
    const perms = role === 'Admin' ? null : {
      screens: groupsFor(type).filter(g => v['g_' + g.id]).flatMap(g => g.keys),
      actions: ACTIONS.filter(a => v['a_' + a.k]).map(a => a.k)
    };
    if (isEdit) {
      existing.name = v.name.trim(); existing.role = role; existing.perms = perms;
      if (v.password) existing.password = v.password;
      logAudit('User changed', `${existing.username}: role ${role}, ${perms ? perms.screens.length + ' screen keys, ' + perms.actions.length + ' actions' : 'full access'}${v.password ? ', password reset' : ''}`);
    } else {
      const rec = { username: uname, name: v.name.trim(), password: v.password, role, perms, active: true };
      const tgt = v.outlet && branchOwner() ? companyOutlets(true).find(o => outletLabel(o) === v.outlet) : null;
      if (tgt && tgt.businessId !== S.cur.business.businessId) {
        const list = await db.get(`biz:${tgt.businessId}:users`, []);
        if (list.some(u => String(u.username).toLowerCase() === uname.toLowerCase())) return retry('That username already exists in ' + v.outlet + '.');
        list.push(rec); await db.set(`biz:${tgt.businessId}:users`, list);
        logAudit('User created', `${rec.name} (${role}) for ${v.outlet}`);
        render(); toast('Employee added to ' + v.outlet + '.'); return;
      }
      S.cur.users.push(rec);
      logAudit('User created', `${v.name.trim()} (${role})`);
    }
    await saveCollection('users'); render(); toast(isEdit ? 'Employee updated.' : 'Employee added.');
  }, initial, true);
}
async function toggleUser(username) {
  const u = S.cur.users.find(u => u.username === username);
  if (!u) return;
  if (username === S.session.employee.username) { toast('You cannot disable your own account.'); return; }
  if (u.active !== false && u.role === 'Admin' && S.cur.users.filter(x => x.role === 'Admin' && x.active !== false).length <= 1) { toast('At least one active Admin is required.'); return; }
  u.active = u.active === false ? true : false;
  logAudit('User changed', `${u.username} ${u.active ? 'enabled' : 'disabled'}`);
  await saveCollection('users'); render();
}

/* ============================================================
   TAX SETTINGS
   ============================================================ */
function screenSettings() {
  const list = S.cur.taxrates;
  return `
  <div class="section-title">Tax rates <button class="btn primary" onclick="openTaxModal()">${icon('plus')}Add tax rate</button></div>
  <div class="table-wrap"><table><thead><tr><th>Name</th><th>Rate</th><th>Mode</th><th>Default</th><th>Effective from</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map(t => `<tr><td>${escapeHtml(t.name)}</td><td class="mono">${t.rate}%</td><td>${t.mode}</td><td>${t.isDefault?'<span class="pill">Default</span>':''}</td><td>${fmtDate(t.effectiveDate)}</td>
      <td>${t.active ? '<span class="pill status-Completed">Active</span>' : '<span class="pill status-Refunded">Inactive</span>'}</td>
      <td><button class="btn sm outline" onclick="toggleTax('${t.id}')">${t.active?'Deactivate':'Activate'}</button></td>
    </tr>`).join('')}
  </tbody></table></div>
  <div style="font-size:12.5px;color:var(--muted);margin-top:10px;">Changing or deactivating a rate here only affects future sales — every past transaction keeps the rate that was active when it was recorded.</div>
  <div class="section-title">Customer-type pricing (automatic discount at POS)</div>
  <div class="table-wrap"><table><thead><tr><th>Customer type</th><th>Automatic discount</th></tr></thead><tbody>
    ${customerTypesFor(S.cur.business).filter(x => x !== 'Walk-in').map(ty => `<tr><td>${escapeHtml(ty)}</td><td><input type="number" min="0" max="100" step="0.5" style="width:80px;" value="${(S.cur.pricing || {})[ty] || 0}" onchange="setTierPct('${ty}',this.value)"> %</td></tr>`).join('')}
  </tbody></table></div>
  <div style="font-size:12.5px;color:var(--muted);margin-top:8px;">When a customer of that type is selected at the POS, this discount is applied to the bill automatically (GST is calculated on the discounted price).</div>
  <div class="section-title">Currency &amp; exchange rates</div>
  ${currencyCardHTML()}
  <div class="section-title">Business logo</div>
  <div class="card row" style="gap:14px;align-items:center;">
    <img src="${S.cur.business.logo || brandLogo()}" style="width:56px;height:56px;object-fit:contain;border-radius:8px;border:1px solid var(--line);background:#fff;">
    <div style="flex:1;font-size:12.5px;color:var(--muted);">Shown at the top of receipts and tax invoices.</div>
    <button class="btn outline" onclick="openLogoModal()">Change logo</button>
    ${S.cur.business.logo ? `<button class="btn outline" onclick="resetLogo()">Use default</button>` : ''}
  </div>
  <div class="section-title">Backup &amp; restore</div>
  <div class="card row" style="gap:10px;align-items:center;flex-wrap:wrap;">
    <div style="flex:1;min-width:240px;font-size:12.5px;color:var(--muted);">Data is stored in this browser only. Download a backup file regularly, and restore it here (or on another computer) if browser data is ever cleared.</div>
    ${isAdmin() ? `<button class="btn primary" onclick="downloadBackup()">Download backup</button>
    <label class="btn outline" style="margin:0;">Restore from backup<input type="file" accept=".json,application/json" style="display:none;" onchange="handleRestoreFile(event)"></label>` : '<span style="font-size:12px;color:var(--muted);">Backup &amp; restore: administrators only.</span>'}
  </div>`;
}
function currencyCardHTML() {
  const b = baseCur(), d = dispCur(), same = b === d;
  const when = FX.updatedAt ? new Date(FX.updatedAt).toLocaleString('en-GB') : null;
  return `<div class="card">
    <div class="grid cols-2">
      <div class="field"><label>Currency you price in (amounts are stored in this)</label>
        ${currencyPicker('base', b, { handler: 'setBaseCurrency' })}</div>
      <div class="field"><label>Display / bill in (converted at the current exchange rate)</label>
        ${currencyPicker('disp', d, { handler: 'setDisplayCurrency' })}</div>
    </div>
    <div style="font-size:12.5px;margin-top:4px;">${same ? `Showing amounts in <b>${b}</b> — no conversion.` : `<b>1 ${b} = ${fxRate(b, d).toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${d}</b> · example: ${money(100)} for a ${moneyIn(100, b)} item`}</div>
    <div class="row" style="margin-top:10px;align-items:center;gap:10px;flex-wrap:wrap;">
      <button class="btn outline" onclick="refreshRatesNow()">Refresh rates</button>
      <span style="font-size:12.5px;color:var(--muted);">${FX.live ? `Live rates from ${FX.source}, last updated ${when}.` : 'Offline — using approximate built-in rates. Connect to the internet and press Refresh for live rates.'} ${currencyCodes().length} currencies available. Rates refresh automatically every 12 hours.</span>
    </div>
  </div>`;
}
function moneyIn(n, code) { try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).format(n); } catch (e) { return code + ' ' + n; } }
function openLogoModal() {
  openFormModal('Business logo', [{ name: 'logo', label: 'Logo (shown on receipts)', type: 'image', required: false }], async (v) => {
    S.cur.business.logo = v.logo || '';
    await saveBusinessesIndex(); render(); toast('Logo updated.');
  }, { logo: S.cur.business.logo || '' });
}
async function resetLogo() { S.cur.business.logo = ''; await saveBusinessesIndex(); render(); toast('Default logo restored.'); }
function downloadBackup() {
  if (!isAdmin()) { denied('download backups'); return; }
  const b = S.cur.business;
  const data = { app: 'POS SYSTEM', version: 1, exportedAt: new Date().toISOString(), business: { name: b.name, type: b.type, gstNo: b.gstNo, address: b.address, phone: b.phone, email: b.email, logo: b.logo || '' }, collections: {} };
  TENANT_COLLECTIONS.forEach(k => { data.collections[k] = S.cur[k]; });
  downloadBlob(JSON.stringify(data), `${b.name.replace(/[^A-Za-z0-9]+/g, '-')}-backup-${todayISO()}.json`, 'application/json');
  logAudit('Backup downloaded', 'Full company data exported');
  toast('Backup downloaded.');
}
async function restoreFromBackupObject(data) {
  if (!data || data.app !== 'POS SYSTEM' || !data.collections) throw new Error('This is not a POS SYSTEM backup file.');
  const id = S.cur.business.businessId;
  for (const k of TENANT_COLLECTIONS) {
    if (data.collections[k] !== undefined) await db.set(`biz:${id}:${k}`, data.collections[k]);
  }
  if (data.business && data.business.logo !== undefined) { S.cur.business.logo = data.business.logo; await saveBusinessesIndex(); }
  await loadTenant(id);
  const me = S.cur.users.find(u => u.username === S.session.employee.username);
  if (me) S.session.employee = me;
}
function handleRestoreFile(e) {
  if (!isAdmin()) { denied('restore backups'); return; }
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const data = JSON.parse(reader.result);
      const when = data.exportedAt ? new Date(data.exportedAt).toLocaleString('en-GB') : 'unknown date';
      if (!confirm(`Restore backup of "${(data.business && data.business.name) || 'company'}" from ${when}?\n\nThis REPLACES all current data for ${S.cur.business.name}.`)) return;
      await restoreFromBackupObject(data);
      render(); toast('Backup restored.');
    } catch (err) { toast('Restore failed: ' + err.message); }
  };
  reader.readAsText(f);
  e.target.value = '';
}
function openTaxModal() {
  openFormModal('Add tax rate', [
    { name: 'name', label: 'Tax name' }, { name: 'rate', label: 'Rate (%)', type: 'number', step: '0.01' },
    { name: 'mode', label: 'Mode', type: 'select', options: [['exclusive','Tax exclusive (price + GST)'],['inclusive','Tax inclusive (GST included in price)']] },
    { name: 'effectiveDate', label: 'Effective date', type: 'date', default: todayISO() },
    { name: 'isDefault', label: 'Set as default rate for new products', type: 'checkbox' },
  ], async (v) => {
    if (v.isDefault) S.cur.taxrates.forEach(t => t.isDefault = false);
    S.cur.taxrates.push({ id: uid('tax_'), active: true, ...v });
    logAudit('GST rate added', `${v.name} — ${v.rate}%`);
    await saveCollection('taxrates'); render(); toast('Tax rate added.');
  });
}
async function toggleTax(id) { const t = S.cur.taxrates.find(t=>t.id===id); t.active = !t.active; logAudit('GST rate changed', `${t.name} ${t.active?'activated':'deactivated'}`); await saveCollection('taxrates'); render(); }

/* ============================================================
   SUBSCRIPTION MANAGEMENT (business-side)
   ============================================================ */
// Some businesses (e.g. registered but never finished the checkout step) may have
// no subscription record saved at all — db.get(...,null) returns null for those.
// Reading sub.plan / sub.history on null used to throw and silently blank the
// screen. This self-heals by giving them a default Trial record instead.
function ensureSubscription() {
  if (!S.cur.subscription) {
    const now = new Date().toISOString();
    S.cur.subscription = { plan: 'Starter', status: 'Trial', activatedAt: now, startedAt: now, expiresAt: null, history: [{ event: 'Trial started', at: now }] };
  }
  if (!Array.isArray(S.cur.subscription.history)) S.cur.subscription.history = [];
  if (!PLANS[S.cur.subscription.plan]) S.cur.subscription.plan = 'Starter';
  return S.cur.subscription;
}
function screenSubscription() {
  const sub = ensureSubscription(); const st = subStatusOf(sub);
  const planFeatures = (PLANS[sub.plan] || {features:[]}).features;
  const started = sub.activatedAt || sub.startedAt;
  const daysRemaining = sub.expiresAt ? Math.ceil((new Date(sub.expiresAt) - new Date()) / 86400000) : null;
  return `
  ${daysRemaining !== null && daysRemaining <= 7 && daysRemaining >= 0 ? `<div class="card" style="border-color:#E6B9B3;background:var(--amber-soft);color:#6E4200;margin-bottom:16px;font-size:13.5px;font-weight:600;">Your subscription expires in ${daysRemaining} day${daysRemaining===1?'':'s'}. <button class="link-btn" onclick="renewSubscription()">Renew now</button></div>` : ''}
  ${daysRemaining !== null && daysRemaining < 0 ? `<div class="card" style="border-color:#E6B9B3;background:var(--red-soft);color:var(--red);margin-bottom:16px;font-size:13.5px;font-weight:600;">Your subscription expired ${Math.abs(daysRemaining)} day${Math.abs(daysRemaining)===1?'':'s'} ago. <button class="link-btn" onclick="renewSubscription()">Renew now</button></div>` : ''}
  <div class="grid cols-4">
    <div class="card"><div class="label" style="font-size:12px;color:var(--muted);">Plan</div><div style="font-size:19px;font-weight:600;">${escapeHtml(sub.plan || '—')}</div></div>
    <div class="card"><div class="label" style="font-size:12px;color:var(--muted);">Status</div><div><span class="sub-badge ${st.toLowerCase()}">${st}</span></div></div>
    <div class="card"><div class="label" style="font-size:12px;color:var(--muted);">Subscription started</div><div style="font-size:14px;font-weight:700;">${started ? fmtDate(started) : '—'}</div></div>
    <div class="card"><div class="label" style="font-size:12px;color:var(--muted);">Subscription ends</div><div style="font-size:14px;font-weight:700;">${sub.expiresAt ? fmtDate(sub.expiresAt) : '—'}${daysRemaining !== null ? ` <span style="font-weight:500;color:var(--muted);font-size:11.5px;">(${daysRemaining >= 0 ? daysRemaining+' days left' : 'expired'})</span>` : ''}</div></div>
  </div>
  <div class="section-title">Benefits you're currently availing (${escapeHtml(sub.plan || '—')} plan)</div>
  <div class="card">
    <div class="grid cols-2">
      ${planFeatures.map(f => `<div style="padding:10px 12px;border:1px solid var(--line);border-radius:8px;"><span class="row"><span class="goodc">${icon('check', 16)}</span>${escapeHtml(f)}</span></div>`).join('')}
    </div>
  </div>
  <div class="section-title">Change plan</div>
  <div class="grid cols-3">
    ${Object.entries(PLANS).map(([name,p]) => `<div class="plan-card ${sub.plan===name?'selected':''}">
      <h3>${name}</h3><div class="price mono">${moneyNu(p.price)}/mo</div>
      <ul>${p.features.map(f=>`<li>${escapeHtml(f)}</li>`).join('')}</ul>
      ${sub.plan===name ? `<div class="pill status-Completed" style="margin-top:8px;">Current plan</div>` : `<button class="btn outline sm" style="margin-top:8px;" onclick="changePlan('${name}')">Switch to ${name}</button>`}
    </div>`).join('')}
  </div>
  <div class="section-title">Recommended upgrades <span class="hint">Optional tools for growing businesses</span></div>
  <div class="grid cols-3">
    <div class="card"><div style="font-weight:600;font-size:14px;">Smart Inventory</div><div style="font-size:12px;color:var(--muted);margin:5px 0 10px;">Low-stock alerts, stock movement history and reorder planning.</div><button class="btn outline sm" onclick="toast('Smart Inventory upgrade selected for demo.')">Explore upgrade</button></div>
    <div class="card"><div style="font-weight:600;font-size:14px;">Advanced Analytics</div><div style="font-size:12px;color:var(--muted);margin:5px 0 10px;">Sales trends, product performance and expense insights.</div><button class="btn outline sm" onclick="toast('Advanced Analytics upgrade selected for demo.')">Explore upgrade</button></div>
    <div class="card"><div style="font-weight:600;font-size:14px;">Multi-branch Ready</div><div style="font-size:12px;color:var(--muted);margin:5px 0 10px;">Prepare separate locations, stock and staff for future expansion.</div><button class="btn outline sm" onclick="toast('Multi-branch upgrade selected for demo.')">Explore upgrade</button></div>
  </div>
  <div class="section-title">Actions</div>
  <div class="row">
    <button class="btn ${st === 'Active' ? 'outline' : 'primary'}" onclick="renewSubscription()">${st === 'Active' ? 'Renew 30 days' : 'Reactivate account (30 days)'}</button>
    <button class="btn outline" onclick="simulateExpire()">Simulate expiration</button>
    ${st !== 'Cancelled' ? `<button class="btn danger" onclick="cancelSubscription()">Cancel subscription</button>` : ''}
  </div>
  <div class="section-title">History</div>
  <div class="table-wrap"><table><thead><tr><th>Event</th><th>Date</th><th>Amount</th></tr></thead><tbody>
    ${sub.history.slice().reverse().map(h => `<tr><td>${escapeHtml(h.event)}</td><td>${fmtDate(h.at)}</td><td class="mono">${h.amount?moneyNu(h.amount):'—'}</td></tr>`).join('')}
  </tbody></table></div>`;
}
async function changePlan(name) {
  const sub = ensureSubscription();
  sub.plan = name;
  sub.history.push({ event: `Switched to ${name}`, at: new Date().toISOString(), amount: PLANS[name].price });
  logAudit('Subscription changed', `Plan switched to ${name}`);
  await saveTenant(['subscription']); render(); toast(`Plan changed to ${name}.`);
}
function openSubscriptionPayment() {
  const sub = ensureSubscription();
  const amount = PLANS[sub.plan].price;
  S.subscriptionPayment = { method: 'Card', bank: 'Bank of Bhutan', values: { cardName:'', cardNumber:'', expiry:'', cvv:'', bankAccountName:'', bankAccountNumber:'', transferReference:'' } };
  const renderPay = () => {
    const p = S.subscriptionPayment;
    const card = p.method === 'Card';
    document.getElementById('subscription-pay-body').innerHTML = `
      <div class="pay-tabs">
        <button class="pay-tab ${card?'active':''}" onclick="setSubscriptionPayMethod('Card')">Card payment</button>
        <button class="pay-tab ${!card?'active':''}" onclick="setSubscriptionPayMethod('Bank')">Bank transfer</button>
      </div>
      <div class="pay-panel">
        ${card ? `
          <div class="grid cols-2">
            <div class="field"><label>Name on card</label><input id="pay-cardName" value="${escapeHtml(p.values.cardName)}" placeholder="Cardholder name"></div>
            <div class="field"><label>Card number</label><input id="pay-cardNumber" inputmode="numeric" value="${escapeHtml(p.values.cardNumber)}" placeholder="0000 0000 0000 0000"></div>
            <div class="field"><label>Expiry</label><input id="pay-expiry" value="${escapeHtml(p.values.expiry)}" placeholder="MM/YY"></div>
            <div class="field"><label>CVV</label><input id="pay-cvv" type="password" inputmode="numeric" value="${escapeHtml(p.values.cvv)}" placeholder="123"></div>
          </div>
          <div class="pay-help">For this prototype, card details are not sent to a payment gateway. Use dummy details only.</div>
        ` : `
          <div class="field"><label>Choose your Bhutan bank</label><select id="pay-bank">${['Bank of Bhutan','Bhutan National Bank','Bhutan Development Bank','Druk PNB Bank','T Bank'].map(b=>`<option ${p.bank===b?'selected':''}>${b}</option>`).join('')}</select></div>
          <div class="grid cols-2">
            <div class="field"><label>Account holder name</label><input id="pay-bankAccountName" value="${escapeHtml(p.values.bankAccountName)}" placeholder="Account holder"></div>
            <div class="field"><label>Account number</label><input id="pay-bankAccountNumber" value="${escapeHtml(p.values.bankAccountNumber)}" placeholder="Account number"></div>
          </div>
          <div class="field"><label>Transfer/reference number</label><input id="pay-transferReference" value="${escapeHtml(p.values.transferReference)}" placeholder="Reference number"></div>
          <div class="pay-help">Select your bank, enter the transfer details, and submit the reference. A real implementation should verify the transfer with the bank/payment gateway before activating the subscription.</div>
        `}
        <div class="demo-payment-note">Demo payment: this button simulates successful payment. No real money is moved and no banking credentials are verified.</div>
      </div>`;
  };
  S.subscriptionPayment.renderPay = renderPay;
  S.modal = { title: `Reactivate ${sub.plan} — ${moneyNu(amount)}`, subscriptionPayment: true };
  renderModal();
  setTimeout(renderPay, 0);
}
function setSubscriptionPayMethod(method) {
  if (!S.subscriptionPayment) return;
  S.subscriptionPayment.method = method;
  S.subscriptionPayment.renderPay();
}
async function submitSubscriptionPayment() {
  const p = S.subscriptionPayment;
  if (!p) return;
  if (p.method === 'Card') {
    p.values.cardName = document.getElementById('pay-cardName').value.trim();
    p.values.cardNumber = document.getElementById('pay-cardNumber').value.trim();
    p.values.expiry = document.getElementById('pay-expiry').value.trim();
    p.values.cvv = document.getElementById('pay-cvv').value.trim();
    if (!p.values.cardName || !p.values.cardNumber || !p.values.expiry || !p.values.cvv) { toast('Please complete all card fields.'); return; }
  } else {
    p.bank = document.getElementById('pay-bank').value;
    p.values.bankAccountName = document.getElementById('pay-bankAccountName').value.trim();
    p.values.bankAccountNumber = document.getElementById('pay-bankAccountNumber').value.trim();
    p.values.transferReference = document.getElementById('pay-transferReference').value.trim();
    if (!p.values.bankAccountName || !p.values.bankAccountNumber || !p.values.transferReference) { toast('Please complete the bank transfer fields.'); return; }
  }
  const sub = ensureSubscription();
  const exp = new Date(); exp.setDate(exp.getDate() + 30);
  sub.status = 'Active'; sub.expiresAt = exp.toISOString();
  sub.history.push({ event: `Paid by ${p.method}${p.method === 'Bank' ? ` — ${p.bank}` : ''} and reactivated 30 days`, at: new Date().toISOString(), amount: PLANS[sub.plan].price });
  logAudit('Subscription payment', `Demo ${p.method} payment completed and account reactivated for 30 days`);
  await saveTenant(['subscription']);
  S.subscriptionPayment = null;
  closeModal(); render(); toast('Payment recorded. Subscription reactivated for 30 days.');
}
async function renewSubscription() { openSubscriptionPayment(); }
async function simulateExpire() {
  const sub = ensureSubscription(); sub.expiresAt = new Date(Date.now() - 86400000).toISOString();
  sub.history.push({ event: 'Manually expired (demo)', at: new Date().toISOString() });
  logAudit('Subscription changed', 'Manually expired (demo)');
  await saveTenant(['subscription']); render(); toast('Subscription set to expired for demonstration.');
}
async function cancelSubscription() {
  if (!confirm('Cancel this subscription?')) return;
  const sub = ensureSubscription();
  sub.status = 'Cancelled';
  sub.history.push({ event: 'Cancelled', at: new Date().toISOString() });
  logAudit('Subscription changed', 'Cancelled');
  await saveTenant(['subscription']); render(); toast('Subscription cancelled.');
}
function screenRenew() { go('subscription'); return ''; }

/* ============================================================
   SAAS ADMIN PANEL
   ============================================================ */
function screenSaasAdminOld() {
  const rows = S.businessesIndex;
  return `
  <div style="max-width:1100px;">
  <div class="row between"><h1 style="font-size:19px;">SaaS Admin — Registered businesses</h1><button class="btn outline" onclick="go('landing')">Exit admin</button></div>
  <div class="table-wrap" style="margin-top:14px;">
  <table><thead><tr><th>Business</th><th>Type</th><th>Business ID</th><th>Owner</th><th></th></tr></thead><tbody>
  ${rows.length ? rows.map(b => `<tr><td>${escapeHtml(b.name)}</td><td>${b.type}</td><td class="mono">${b.businessId}</td><td>${escapeHtml(b.ownerName)}</td>
    <td><button class="btn sm outline" onclick="viewBizAdmin('${b.businessId}')">View subscription</button></td></tr>`).join('') : `<tr><td colspan="5" class="empty-state">No businesses registered yet.</td></tr>`}
  </tbody></table></div>
  <div id="biz-admin-detail" style="margin-top:20px;"></div>
  </div>`;
}
async function viewBizAdmin(businessId) {
  const sub = await db.get(`biz:${businessId}:subscription`, null);
  const users = await db.get(`biz:${businessId}:users`, []);
  const st = subStatusOf(sub);
  document.getElementById('biz-admin-detail').innerHTML = `
    <div class="card">
      <div class="row between"><b>${escapeHtml(businessId)}</b><span class="sub-badge ${st.toLowerCase()}">${st}</span></div>
      <div style="margin-top:8px;font-size:13.5px;">Plan: <b>${sub?.plan||'—'}</b> · Users: ${users.length} · Expires: ${sub?sfmtDate(sub.expiresAt):'—'}</div>
      <div class="row" style="margin-top:12px;">
        <button class="btn sm outline" onclick="adminExtendTrial('${businessId}')">Extend 14 days</button>
        <button class="btn sm outline" onclick="adminSuspend('${businessId}')">Suspend</button>
        <button class="btn sm outline" onclick="adminReactivate('${businessId}')">Reactivate</button>
      </div>
    </div>`;
}
function sfmtDate(iso){ return iso? new Date(iso).toLocaleDateString('en-GB') : '—'; }
async function adminExtendTrial(id) {
  const sub = await db.get(`biz:${id}:subscription`, null); if (!sub) return;
  const exp = new Date(sub.expiresAt || Date.now()); exp.setDate(exp.getDate() + 14);
  sub.expiresAt = exp.toISOString(); sub.status = 'Active';
  sub.history.push({ event: 'Platform admin extended 14 days', at: new Date().toISOString() });
  await db.set(`biz:${id}:subscription`, sub); saasRefresh(); toast('Trial extended.');
}
async function adminSuspend(id) {
  const sub = await db.get(`biz:${id}:subscription`, null); if (!sub) return;
  sub.status = 'Suspended'; sub.history.push({ event: 'Platform admin suspended business', at: new Date().toISOString() });
  await db.set(`biz:${id}:subscription`, sub); saasRefresh(); toast('Business suspended.');
}
async function adminReactivate(id) {
  const sub = await db.get(`biz:${id}:subscription`, null); if (!sub) return;
  const exp = new Date(); exp.setDate(exp.getDate() + 30);
  sub.status = 'Active'; sub.expiresAt = exp.toISOString();
  sub.history.push({ event: 'Platform admin reactivated business', at: new Date().toISOString() });
  await db.set(`biz:${id}:subscription`, sub); saasRefresh(); toast('Business reactivated.');
}

/* ============================================================
   ROUTER
   ============================================================ */
function render() {
  const el = document.getElementById('app');
  let html;
  if (!S.session) {
    switch (S.screen) {
      case 'register': html = screenRegister(); break;
      case 'subscribe': html = screenSubscribe(); break;
      case 'checkout': html = screenCheckout(); break;
      case 'company-login': html = screenCompanyLogin(); break;
      case 'employee-login': html = screenEmployeeLogin(); break;
      case 'saas-admin-login': html = screenSaasAdminLogin(); break;
      case 'saas-admin': html = screenSaasAdmin(); break;
      case 'invoice-public': html = screenInvoicePublic(); break;
      default: html = screenLanding();
    }
  } else {
    let inner;
    try {
      if (requiresActiveSub()) inner = blockedScreen();
      else switch (S.screen) {
        case 'dashboard': inner = screenDashboard(); break;
        case 'pos': inner = screenPos(); break;
        case 'receipt': inner = screenReceipt(); break;
        case 'products': case 'menu': inner = screenProducts(); break;
        case 'purchases': inner = screenInventory(); break;
        case 'inventory': inner = screenInventory(); break;
        case 'invoices': inner = screenInvoices(); break;
        case 'orders': inner = screenOrders(); break;
        case 'payments': inner = screenPayments(); break;
        case 'customers': inner = screenCustomers(); break;
        case 'suppliers': inner = screenSuppliers(); break;
        case 'expenses': inner = screenExpenses(); break;
        case 'gst': inner = screenGst(); break;
        case 'reports': inner = screenReports(); break;
        case 'users': inner = screenUsers(); break;
        case 'branches': inner = screenBranches(); break;
        case 'audit': inner = screenAudit(); break;
        case 'subscription': case 'renew': inner = screenSubscription(); break;
        case 'settings': inner = screenSettings(); break;
        default: inner = screenDashboard();
      }
    } catch (err) {
      console.error('Render error on screen', S.screen, err);
      inner = `<div class="card" style="max-width:560px;margin:40px auto;text-align:center;">
        <h2 style="margin-top:0;color:var(--red);">Something went wrong loading this page</h2>
        <p style="color:var(--muted);font-size:13px;">${escapeHtml(err && err.message || String(err))}</p>
        <button class="btn primary" onclick="go('dashboard')">Back to dashboard</button>
      </div>`;
    }
    html = shell(inner);
  }
  // Keep scroll positions and the focused field when the same screen is drawn again
  const same = render.last === S.screen, keep = {}, ae = document.activeElement, focusId = same && ae && ae !== document.body && el.contains(ae) ? ae.id : '';
  let caret = null; if (focusId) { try { caret = [ae.selectionStart, ae.selectionEnd]; } catch (e) { /* number fields have no caret */ } }
  if (same) el.querySelectorAll('[data-keep]').forEach(x => { keep[x.dataset.keep] = [x.scrollTop, x.scrollLeft]; });
  const nav = el.querySelector('[data-keep="nav"]'); if (nav) keep.nav = [nav.scrollTop, 0];
  el.innerHTML = html + `<div id="modal-slot"></div>` + toastHTML();
  el.querySelectorAll('[data-keep]').forEach(x => { const k = keep[x.dataset.keep]; if (k) { x.scrollTop = k[0]; x.scrollLeft = k[1]; } });
  if (!same) window.scrollTo(0, 0);
  render.last = S.screen;
  renderModal();
  const back = focusId && !S.modal ? document.getElementById(focusId) : null;
  if (back) { back.focus({ preventScroll: true }); try { if (caret && caret[0] !== null) back.setSelectionRange(caret[0], caret[1]); } catch (e) { /* not a text field */ } }
  // POS: keep the barcode box focused so a hardware scanner can keep scanning
  try {
    if (S.session && S.screen === 'pos' && !S.modal && !back && window.innerWidth > 900) {
      const si = document.getElementById('scan-input');
      if (si && typeof si.focus === 'function') { si.focus({ preventScroll: true }); si.select(); }
    }
  } catch (e) { /* focus is a nicety only */ }
  if (!S.session && S.screen === 'register') setTimeout(initRegMap, 0);
}

/* ============================================================
   BACK-END (Express API) — optional, silent background sync
   The app never waits for the API: it works fully offline from the browser's storage.
   The API is only contacted when it can exist (localhost, or window.API_BASE is set).
   ============================================================ */
const API_BASE = String(window.API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const API_ENABLED = !!window.API_BASE || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const API = { ok: false, cache: { customers: [], orders: [] } };
async function apiFetch(path, opts = {}, timeoutMs = 2500) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(API_BASE + path, { ...opts, signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(timer); }
}
// Quietly checks /api/health; no overlay, no toast. Retries every 15 s while the API is down.
async function checkBackend() {
  if (!API_ENABLED) return;
  try {
    const h = await apiFetch('/api/health');
    if (!h || h.status !== 'ok') throw new Error('unexpected health response');
    API.ok = true;
    await syncFromApi();
  } catch (e) {
    API.ok = false;
    setTimeout(checkBackend, 15000);
  }
}
checkBackend();

// Customers and kitchen orders now come from the API (rows carry a "business" field naming the business they belong to).
async function syncFromApi() {
  try {
    const [customers, orders] = await Promise.all([apiFetch('/api/customers'), apiFetch('/api/orders')]);
    API.cache.customers = Array.isArray(customers) ? customers : [];
    API.cache.orders = Array.isArray(orders) ? orders : [];
    if (await applyApiData() && S.session && !S.modal) render();
  } catch (e) { console.warn('Could not load data from the API:', e); }
}
// Merge API rows into the open business (by id; never overwrites local edits). Returns true if anything was added.
async function applyApiData() {
  if (!S.cur || !S.cur.business) return false;
  const name = String(S.cur.business.name || '').toLowerCase();
  let addedC = 0, addedO = 0;
  API.cache.customers.forEach(c => {
    if (String(c.business || '').toLowerCase() !== name || S.cur.customers.some(x => x.id === c.id)) return;
    const { business, ...rec } = c; S.cur.customers.push(rec); addedC++;
  });
  API.cache.orders.forEach(o => {
    if (String(o.business || '').toLowerCase() !== name || S.cur.orders.some(x => x.id === o.id)) return;
    const { business, ...rec } = o; S.cur.orders.push(rec); addedO++;
  });
  if (addedC) await saveCollection('customers');
  if (addedO) await saveCollection('orders');
  return !!(addedC || addedO);
}
async function apiPostOrder(order) {
  if (!API.ok) return; // offline: the order is already saved on this device
  try { await apiFetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...order, business: S.cur.business.name }) }); }
  catch (e) { console.warn('Could not send order to the API:', e); }
}

// Hardware / phone scanner anywhere in the app: fast keystrokes ending in Enter that match an invoice number open it
(function () {
  let buf = '', last = 0;
  document.addEventListener('keydown', (e) => {
    if (!S.session) return;
    const t = e.target, typing = t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
    if (e.key === 'Enter') { const code = buf; buf = ''; if (!typing && code.length >= 8 && openInvoiceByScan(code)) e.preventDefault(); return; }
    if (e.key.length === 1) { const now = Date.now(); if (now - last > 80) buf = ''; last = now; if (!typing) buf += e.key; }
  });
})();
/* ============================================================
   BRANCHES — several outlets under one company
   A branch is its own business record (own stock, sales, staff) linked to the head office by
   `parentId`. The head-office admin can switch between outlets, compare them, move stock
   between them and push the product catalogue to every branch.
   ============================================================ */
const isBranch = (b) => !!(b && b.parentId);
function branchOwner() {            // head-office admin (also while viewing a branch)
  if (!S.session || !S.cur) return false;
  if (S.session.hqId) return true;
  return S.session.employee.role === 'Admin' && !isBranch(S.cur.business);
}
const hqIdNow = () => S.session.hqId || S.cur.business.businessId;
const hqRecord = () => S.businessesIndex.find(b => b.businessId === hqIdNow());
const companyOutlets = (activeOnly) => {
  const hq = hqRecord();
  return [hq, ...S.businessesIndex.filter(b => b.parentId === hq.businessId)].filter(b => b && (!activeOnly || b.active !== false));
};
const outletLabel = (b) => isBranch(b) ? (b.branchName || b.name) : 'Head Office';

function branchSwitcherHTML() {
  if (!branchOwner()) return '';
  const outlets = companyOutlets(true);
  if (outlets.length < 2) return '';
  return `<label class="branch-switch" title="Switch outlet">${icon('branches')}
    <select onchange="switchBranch(this.value)">${outlets.map(b => `<option value="${escapeHtml(b.businessId)}" ${b.businessId === S.cur.business.businessId ? 'selected' : ''}>${escapeHtml(outletLabel(b))}</option>`).join('')}</select></label>`;
}
async function switchBranch(id) {
  if (!branchOwner() || id === S.cur.business.businessId) return;
  const hqEmp = S.session.hqEmployee || S.session.employee, hqId = hqIdNow();
  await loadTenant(id);
  const emp = id === hqId ? hqEmp : await findOrCreateAdmin();
  S.session = { businessId: id, employee: emp, hqId, hqEmployee: hqEmp };
  logAudit('Outlet opened', `${hqEmp.name || hqEmp.username} (head office) opened ${outletLabel(S.cur.business)}`);
  go('dashboard');
}

/* ---------- Branches screen ---------- */
function screenBranches() {
  if (!branchOwner()) return `<div class="card empty-state">Only the head-office administrator can manage branches.</div>`;
  const outlets = companyOutlets(false);
  if (!S.ui.bstats && !S.ui.bstatsBusy) { S.ui.bstatsBusy = true; setTimeout(refreshBranchStats, 0); }
  const st = S.ui.bstats || {};
  const tot = outlets.filter(b => b.active !== false).reduce((a, b) => {
    const x = st[b.businessId] || {};
    a.today += x.today || 0; a.month += x.month || 0; a.low += x.low || 0; a.value += x.value || 0; return a;
  }, { today: 0, month: 0, low: 0, value: 0 });
  const cur = S.cur.business.businessId;
  return `
  <div class="row between" style="margin-bottom:14px;flex-wrap:wrap;gap:8px;">
    <div style="font-size:13px;color:var(--muted);">${escapeHtml(hqRecord().name)} · ${outlets.length - 1} branch${outlets.length === 2 ? '' : 'es'}</div>
    <div class="row">
      <button class="btn outline" onclick="syncCatalogueToBranches()">${icon('transfer')}Sync catalogue to branches</button>
      <button class="btn outline" onclick="openTransferModal()">${icon('suppliers')}Transfer stock</button>
      <button class="btn primary" onclick="openBranchModal()">${icon('plus')}Add branch</button>
    </div>
  </div>
  <div class="grid cols-4">
    <div class="card kpi"><div class="label">All outlets · today</div><div class="value">${S.ui.bstats ? money(tot.today) : '…'}</div></div>
    <div class="card kpi"><div class="label">All outlets · this month</div><div class="value">${S.ui.bstats ? money(tot.month) : '…'}</div></div>
    <div class="card kpi"><div class="label">Stock value (cost)</div><div class="value">${S.ui.bstats ? money(tot.value) : '…'}</div></div>
    <div class="card kpi"><div class="label">Low-stock items</div><div class="value ${tot.low ? 'warn' : 'good'}">${S.ui.bstats ? tot.low : '…'}</div></div>
  </div>
  <div class="section-title" style="margin-top:20px;">Outlets compared</div>
  <div class="table-wrap"><table><thead><tr><th>Outlet</th><th>Business ID</th><th>Today</th><th>This month</th><th>Invoices (month)</th><th>Expenses (month)</th><th>Low stock</th><th></th></tr></thead><tbody>
  ${outlets.map(b => { const x = st[b.businessId]; const off = b.active === false; return `<tr style="${off ? 'opacity:.55;' : ''}">
    <td><b>${escapeHtml(outletLabel(b))}</b>${b.businessId === cur ? ' <span class="pill">viewing</span>' : ''}${off ? ' <span class="pill">inactive</span>' : ''}<div style="font-size:12.5px;color:var(--muted);">${escapeHtml(b.address || '')}${b.phone ? ' · ' + escapeHtml(b.phone) : ''}</div></td>
    <td class="mono" style="font-size:12px;">${escapeHtml(b.businessId)}</td>
    <td class="mono">${x ? money(x.today) : '…'}</td><td class="mono">${x ? money(x.month) : '…'}</td>
    <td class="mono">${x ? x.invoices : '…'}</td><td class="mono">${x ? money(x.expenses) : '…'}</td>
    <td class="mono" style="color:${x && x.low ? 'var(--red)' : ''}">${x ? x.low : '…'}</td>
    <td style="white-space:nowrap;">${!off && b.businessId !== cur ? `<button class="btn sm primary" onclick="switchBranch('${b.businessId}')">Open</button> ` : ''}${isBranch(b) ? `<button class="btn sm outline" onclick="openBranchModal('${b.businessId}')">Edit</button> <button class="btn sm outline" onclick="toggleBranchActive('${b.businessId}')">${off ? 'Activate' : 'Deactivate'}</button>` : ''}</td></tr>`; }).join('')}
  </tbody></table></div>
  ${outlets.length < 2 ? `<div class="card" style="margin-top:14px;font-size:13px;color:var(--muted);">No branches yet. Add one to give it its own stock, sales and staff, while you keep one view of the whole company. Each branch gets its own Business ID so its manager can sign in directly.</div>` : ''}
  <div class="section-title" style="margin-top:22px;">Recent stock transfers</div>
  <div class="table-wrap"><table><thead><tr><th>When</th><th>Item</th><th>Qty</th><th>From</th><th>To</th><th>By</th><th>Note</th></tr></thead><tbody>
  ${(S.ui.btransfers || []).length ? S.ui.btransfers.map(t => `<tr><td class="mono" style="font-size:11.5px;">${new Date(t.at).toLocaleString('en-GB')}</td><td>${escapeHtml(t.item)}</td><td class="mono">${t.qty}</td><td>${escapeHtml(t.fromName)}</td><td>${escapeHtml(t.toName)}</td><td>${escapeHtml(t.by)}</td><td style="font-size:12.5px;color:var(--muted);">${escapeHtml(t.note || '')}</td></tr>`).join('') : `<tr><td colspan="7" class="empty-state">${S.ui.bstats ? 'No transfers yet.' : 'Loading…'}</td></tr>`}
  </tbody></table></div>`;
}
async function refreshBranchStats() {
  if (!S.session || !S.cur) return;
  const stats = {}, today = todayISO(), month = today.slice(0, 7);
  for (const b of companyOutlets(false)) {
    const id = b.businessId;
    const [txns, exps, prods] = await Promise.all([db.get(`biz:${id}:transactions`, []), db.get(`biz:${id}:expenses`, []), db.get(`biz:${id}:products`, [])]);
    const done = txns.filter(t => t.status === 'Completed');
    stats[id] = {
      today: done.filter(t => t.date === today).reduce((s, t) => s + Number(t.total || 0), 0),
      month: done.filter(t => String(t.date).startsWith(month)).reduce((s, t) => s + Number(t.total || 0), 0),
      invoices: done.filter(t => String(t.date).startsWith(month)).length,
      expenses: exps.filter(e => String(e.date).startsWith(month)).reduce((s, e) => s + Number(e.amount || 0), 0),
      low: prods.filter(p => p.active !== false && Number(p.stock) <= Number(p.minStock || 0)).length,
      value: prods.reduce((s, p) => s + Math.max(0, Number(p.stock) || 0) * Number(p.purchasePrice || 0), 0)
    };
  }
  const transfers = await db.get(`biz:${hqIdNow()}:transfers`, []);
  if (S.screen !== 'branches') return;
  S.ui.bstats = stats; S.ui.bstatsBusy = false;
  S.ui.btransfers = [...transfers].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);
  if (!S.modal) render();
}

/* ---------- Add / edit branch ---------- */
function openBranchModal(id) {
  const ex = id ? S.businessesIndex.find(b => b.businessId === id) : null;
  const fields = [
    { name: 'branchName', label: 'Branch name', placeholder: 'e.g. Paro, Changzamtok, Airport' },
    { name: 'address', label: 'Address', required: false },
    { name: 'phone', label: 'Phone', required: false },
    { name: 'manager', label: 'Branch manager', required: false }
  ];
  if (!ex) fields.push({ name: 'copyCatalogue', label: 'Copy the product / menu catalogue from head office (stock starts at 0)', type: 'checkbox' });
  openFormModal(ex ? 'Edit branch' : 'Add branch', fields, async (v) => {
    if (ex) {
      Object.assign(ex, { branchName: v.branchName.trim(), name: `${hqRecord().name} — ${v.branchName.trim()}`, address: v.address, phone: v.phone, ownerName: v.manager || ex.ownerName });
      await saveBusinessesIndex(); if (S.cur.business === ex) { render(); }
      S.ui.bstats = null; render(); toast('Branch updated.'); return;
    }
    await createBranch(v);
  }, ex ? { branchName: ex.branchName, address: ex.address, phone: ex.phone, manager: ex.ownerName } : { copyCatalogue: true });
}
async function createBranch(v) {
  const hq = hqRecord(), hid = hq.businessId;
  const n = S.businessesIndex.filter(b => b.parentId === hid).length;
  let code, id, i = n + 1;
  do { code = 'B' + String(i++).padStart(2, '0'); id = `${hid}-${code}`; } while (S.businessesIndex.some(b => b.businessId === id));
  const branchName = v.branchName.trim();
  const biz = {
    businessId: id, parentId: hid, branchCode: code, branchName, name: `${hq.name} — ${branchName}`, active: true,
    type: hq.type, ownerName: v.manager || hq.ownerName, phone: v.phone || hq.phone, email: hq.email, address: v.address || hq.address,
    gstNo: hq.gstNo, password: hq.password, baseCurrency: hq.baseCurrency, displayCurrency: hq.displayCurrency, logo: hq.logo, createdAt: new Date().toISOString()
  };
  S.businessesIndex.push(biz); await saveBusinessesIndex();
  const hqProducts = await db.get(`biz:${hid}:products`, []);
  const prods = v.copyCatalogue ? hqProducts.map(p => ({ ...p, id: uid('prod_'), stock: 0 })) : [];
  await db.set(`biz:${id}:subscription`, await db.get(`biz:${hid}:subscription`, null));
  await db.set(`biz:${id}:taxrates`, await db.get(`biz:${hid}:taxrates`, []));
  await db.set(`biz:${id}:users`, [{ username: 'admin', password: hq.password, role: 'Admin', name: biz.ownerName, active: true }]);
  await db.set(`biz:${id}:products`, prods);
  await db.set(`biz:${id}:pricing`, await db.get(`biz:${hid}:pricing`, {}));
  for (const k of ['inventory', 'customers', 'suppliers', 'expenses', 'transactions', 'payments', 'orders', 'auditLogs', 'heldOrders']) await db.set(`biz:${id}:${k}`, []);
  await db.set(`biz:${id}:counters`, { invoice: 0 });
  logAudit('Branch added', `${biz.name} (${id})`);
  S.ui.bstats = null; S.ui.bstatsBusy = false; render();
  toast(`Branch created. Business ID: ${id}`);
}
async function toggleBranchActive(id) {
  const b = S.businessesIndex.find(x => x.businessId === id); if (!b) return;
  if (b.active !== false && !confirm(`Deactivate ${outletLabel(b)}? Its data is kept, but nobody can sign in to it until you activate it again.`)) return;
  b.active = b.active === false; await saveBusinessesIndex();
  logAudit(b.active ? 'Branch activated' : 'Branch deactivated', b.name);
  S.ui.bstats = null; S.ui.bstatsBusy = false; render();
}

/* ---------- Stock transfer between outlets ---------- */
function openTransferModal(prev) {
  const outlets = companyOutlets(true);
  if (outlets.length < 2) { toast('Add a branch first.'); return; }
  const opts = outlets.map(b => [b.businessId, outletLabel(b)]);
  openFormModal('Transfer stock between outlets', [
    { name: 'from', label: 'From', type: 'select', options: opts },
    { name: 'to', label: 'To', type: 'select', options: opts },
    { name: 'item', label: 'Product name or barcode', placeholder: 'Exactly as in the source outlet' },
    { name: 'qty', label: 'Quantity', type: 'number', step: 'any' },
    { name: 'note', label: 'Note', required: false }
  ], doTransfer, prev || { from: outlets[0].businessId, to: outlets[1].businessId });
}
async function doTransfer(v) {
  const fail = (m) => { toast(m); setTimeout(() => openTransferModal(v), 60); };
  if (v.from === v.to) return fail('Choose two different outlets.');
  const qty = Number(v.qty); if (!(qty > 0)) return fail('Enter a quantity above zero.');
  const src = await db.get(`biz:${v.from}:products`, []), dst = await db.get(`biz:${v.to}:products`, []);
  const k = String(v.item).trim().toLowerCase();
  const p = src.find(x => String(x.barcode || '').toLowerCase() === k) || src.find(x => String(x.name).toLowerCase() === k);
  if (!p) return fail('No product with that name or barcode in the source outlet.');
  if (Number(p.stock) < qty) return fail(`Only ${p.stock} ${p.unit || ''} of ${p.name} in stock there.`);
  let d = dst.find(x => (p.barcode && x.barcode === p.barcode) || String(x.name).toLowerCase() === String(p.name).toLowerCase());
  if (!d) { d = { ...p, id: uid('prod_'), stock: 0 }; dst.push(d); }
  p.stock = round2(Number(p.stock) - qty); d.stock = round2(Number(d.stock || 0) + qty);
  const at = new Date().toISOString(), nm = (id) => outletLabel(S.businessesIndex.find(b => b.businessId === id));
  for (const [id, list, prod, type] of [[v.from, src, p, 'Transfer Out'], [v.to, dst, d, 'Transfer In']]) {
    const inv = await db.get(`biz:${id}:inventory`, []);
    inv.push({ id: uid('mv_'), productId: prod.id, type, qty, note: `Transfer ${type === 'Transfer Out' ? 'to ' + nm(v.to) : 'from ' + nm(v.from)}`, at });
    await db.set(`biz:${id}:inventory`, inv); await db.set(`biz:${id}:products`, list);
    if (S.cur.business.businessId === id) { S.cur.products = list; S.cur.inventory = inv; }
  }
  const log = await db.get(`biz:${hqIdNow()}:transfers`, []);
  log.push({ id: uid('tr_'), at, item: p.name, barcode: p.barcode || '', qty, fromId: v.from, toId: v.to, fromName: nm(v.from), toName: nm(v.to), by: S.session.employee.name || S.session.employee.username, note: v.note });
  await db.set(`biz:${hqIdNow()}:transfers`, log);
  logAudit('Stock transfer', `${qty} × ${p.name}: ${nm(v.from)} → ${nm(v.to)}`);
  S.ui.bstats = null; S.ui.bstatsBusy = false; render(); toast('Stock transferred.');
}

/* ---------- Push the head-office catalogue to every branch ---------- */
async function syncCatalogueToBranches() {
  const hid = hqIdNow(), branches = S.businessesIndex.filter(b => b.parentId === hid && b.active !== false);
  if (!branches.length) { toast('Add a branch first.'); return; }
  if (!confirm('Copy new products to every branch and update names, prices and categories of existing ones? Branch stock levels are not changed.')) return;
  const hqProducts = S.cur.business.businessId === hid ? S.cur.products : await db.get(`biz:${hid}:products`, []);
  let added = 0, updated = 0;
  for (const b of branches) {
    const list = await db.get(`biz:${b.businessId}:products`, []);
    for (const p of hqProducts) {
      const m = list.find(x => (p.barcode && x.barcode === p.barcode) || String(x.name).toLowerCase() === String(p.name).toLowerCase());
      if (m) { Object.assign(m, { name: p.name, category: p.category, sellPrice: p.sellPrice, purchasePrice: p.purchasePrice, unit: p.unit, taxId: p.taxId, manualGstRate: p.manualGstRate, image: p.image, active: p.active }); updated++; }
      else { list.push({ ...p, id: uid('prod_'), stock: 0 }); added++; }
    }
    await db.set(`biz:${b.businessId}:products`, list);
    if (S.cur.business.businessId === b.businessId) S.cur.products = list;
  }
  logAudit('Catalogue synced', `${added} added, ${updated} updated across ${branches.length} branch(es)`);
  toast(`Catalogue synced: ${added} added, ${updated} updated.`);
}


/* ============================================================
   REGISTRATION MAP — pick the business location (Leaflet + OpenStreetMap, loaded on demand)
   ============================================================ */
const REG_MAP = { map: null, marker: null, autoAddr: true };
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
    document.head.appendChild(css);
    const sc = document.createElement('script');
    sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
    sc.onload = resolve; sc.onerror = () => reject(new Error('Leaflet failed to load'));
    document.head.appendChild(sc);
  });
}
async function initRegMap() {
  const box = document.getElementById('reg-map');
  if (!box || box.dataset.ready) return;
  box.dataset.ready = '1';
  try { await loadLeaflet(); } catch (e) {
    box.innerHTML = '<div class="reg-map-msg">The map needs an internet connection. You can still type your address above.</div>'; return;
  }
  if (!document.body.contains(box)) return;
  box.innerHTML = '';
  const start = [27.4728, 89.6390];             // Thimphu
  const map = L.map(box).setView(start, 14);
  // OpenStreetMap's own tile server refuses requests that carry no website Referer (for example a page opened
  // straight from disk), which shows as "Access blocked". CARTO's OSM-based tiles work everywhere; OSM is the fallback.
  const carto = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', { subdomains: 'abcd', maxZoom: 19, attribution: '&copy; OpenStreetMap contributors &copy; CARTO' }).addTo(map);
  let fellBack = false;
  carto.on('tileerror', () => {
    if (fellBack) return; fellBack = true; map.removeLayer(carto);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors', referrerPolicy: 'origin' }).addTo(map);
  });
  REG_MAP.map = map; REG_MAP.marker = null;
  map.on('click', (e) => regMapSet(e.latlng.lat, e.latlng.lng, true));
  document.getElementById('reg-address').addEventListener('input', () => { REG_MAP.autoAddr = false; });
}
function regMapHint(t) { const h = document.getElementById('reg-map-hint'); if (h) h.textContent = t; }
function regMapSet(lat, lng, fillAddress, zoom) {
  const map = REG_MAP.map; if (!map) return;
  if (!REG_MAP.marker) {
    REG_MAP.marker = L.marker([lat, lng], { draggable: true }).addTo(map);
    REG_MAP.marker.on('dragend', () => { const q = REG_MAP.marker.getLatLng(); regMapSet(q.lat, q.lng, true); });
  } else REG_MAP.marker.setLatLng([lat, lng]);
  map.setView([lat, lng], zoom || Math.max(map.getZoom(), 16));
  document.getElementById('reg-lat').value = lat.toFixed(6);
  document.getElementById('reg-lng').value = lng.toFixed(6);
  regMapHint(`Pinned at ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
  if (fillAddress) regMapReverse(lat, lng);
}
function photonName(f) {
  const p = (f && f.properties) || {};
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  return [p.name && p.name !== p.street ? p.name : '', street, p.district || p.locality, p.city || p.county, p.state, p.country].filter(Boolean).join(', ');
}
async function geoReverse(lat, lng) {
  try {
    const j = await (await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`)).json();
    const n = photonName(j.features && j.features[0]); if (n) return n;
  } catch (e) { /* try the next service */ }
  const j = await (await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${lat}&lon=${lng}`)).json();
  return j && j.display_name;
}
async function geoSearch(q) {
  try {
    const j = await (await fetch(`https://photon.komoot.io/api/?limit=1&q=${encodeURIComponent(q)}`)).json();
    const f = j.features && j.features[0];
    if (f) return { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], name: photonName(f) };
  } catch (e) { /* try the next service */ }
  const j = await (await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`)).json();
  return j.length ? { lat: Number(j[0].lat), lng: Number(j[0].lon), name: j[0].display_name } : null;
}
async function regMapReverse(lat, lng) {
  const inp = document.getElementById('reg-address');
  if (!inp || (inp.value.trim() && !REG_MAP.autoAddr)) return;     // never overwrite an address the user typed
  try {
    const name = await geoReverse(lat, lng);
    if (name) { inp.value = name; REG_MAP.autoAddr = true; }
  } catch (e) { regMapHint(`Pinned at ${lat.toFixed(5)}, ${lng.toFixed(5)} (address lookup unavailable, please type it)`); }
}
async function regMapSearch() {
  const q = (document.getElementById('reg-map-q').value || '').trim();
  if (!q) return;
  if (!REG_MAP.map) { regMapHint('The map is still loading.'); return; }
  regMapHint('Searching…');
  try {
    const r = await geoSearch(q);
    if (!r) { regMapHint('No place found. Try a different name, or tap the map.'); return; }
    const inp = document.getElementById('reg-address');
    if (!inp.value.trim()) REG_MAP.autoAddr = true;
    regMapSet(r.lat, r.lng, false, 16);
    if (REG_MAP.autoAddr || !inp.value.trim()) { inp.value = r.name; REG_MAP.autoAddr = true; }
  } catch (e) { regMapHint('Search needs an internet connection.'); }
}
function regMapLocate() {
  if (!REG_MAP.map) { regMapHint('The map is still loading.'); return; }
  if (!navigator.geolocation) { regMapHint('Your browser cannot share its location.'); return; }
  regMapHint('Finding your location…');
  navigator.geolocation.getCurrentPosition(
    (pos) => regMapSet(pos.coords.latitude, pos.coords.longitude, true),
    () => regMapHint('Location permission was denied. Tap the map instead.'),
    { enableHighAccuracy: true, timeout: 10000 });
}

/* ============================================================
   LOADING SCREEN, COMPANY-WIDE STOCK MOVEMENT, PHONE-FRIENDLY INVOICE QR
   ============================================================ */
function hideLoader() {
  const l = document.getElementById('boot-loader'); if (!l) return;
  setTimeout(() => { l.style.opacity = '0'; setTimeout(() => l.remove(), 450); }, 800);
}
// Inventory movements of every branch of the company, for roles that may open Inventory
function companyMovesHTML() {
  if (!S.session || !S.cur || !userCanAccess(S.session.employee, 'inventory')) return '';
  const cur = S.cur.business, hq = cur.parentId ? S.businessesIndex.find(b => b.businessId === cur.parentId) : cur;
  if (!hq) return '';
  const outs = [hq, ...S.businessesIndex.filter(b => b.parentId === hq.businessId && b.active !== false)];
  if (outs.length < 2) return '';
  if (!S.ui.coMoves && !S.ui.coBusy) {
    S.ui.coBusy = true;
    Promise.all(outs.map(async o => {
      const same = o.businessId === cur.businessId;
      const inv = same ? S.cur.inventory : await db.get(`biz:${o.businessId}:inventory`, []);
      const prods = same ? S.cur.products : await db.get(`biz:${o.businessId}:products`, []);
      const nm = Object.fromEntries((prods || []).map(p => [p.id, p.name]));
      return (inv || []).map(m => ({ ...m, outlet: outletLabel(o), pname: nm[m.productId] || m.productId }));
    })).then(r => { S.ui.coMoves = r.flat().sort((a, b) => String(b.at).localeCompare(String(a.at))); S.ui.coBusy = false; if (S.screen === 'inventory') render(); });
  }
  const f = S.ui.coFilter || '', rows = (S.ui.coMoves || []).filter(m => !f || m.outlet === f).slice(0, 150);
  return `<div class="section-title">Company stock movement — all branches</div>
  <div style="margin-bottom:8px;"><select onchange="S.ui.coFilter=this.value;render()"><option value="">All branches</option>${outs.map(o => `<option ${f === outletLabel(o) ? 'selected' : ''}>${escapeHtml(outletLabel(o))}</option>`).join('')}</select></div>
  <div class="table-wrap"><table><thead><tr><th>When</th><th>Branch</th><th>Product</th><th>Type</th><th>Qty</th><th>Note</th></tr></thead><tbody>
  ${S.ui.coMoves ? (rows.map(m => `<tr><td class="mono" style="font-size:11.5px;">${new Date(m.at).toLocaleString()}</td><td>${escapeHtml(m.outlet)}</td><td>${escapeHtml(m.pname)}</td><td>${escapeHtml(m.type)}</td><td class="mono">${m.qty}</td><td>${escapeHtml(m.note || '')}</td></tr>`).join('') || '<tr><td colspan="6">No movements yet.</td></tr>') : '<tr><td colspan="6">Loading…</td></tr>'}
  </tbody></table></div>`;
}
// The invoice QR is a link: scanning it opens this invoice on the phone (works on your hosted site)
function publicAppUrl() {
  // A phone can only open the invoice if the link points at your live https:// site.
  if (location.protocol === 'https:' && !/^(localhost|127\.|10\.|192\.168\.)/.test(location.hostname)) return location.href.split('#')[0].replace(/[^/]*$/, '') + 'app.html';
  let u = ''; try { u = (localStorage.getItem('yuevaan_public_url') || '').trim(); } catch (e) {}
  if (!/^https:\/\//i.test(u)) return '';
  u = u.replace(/#.*$/, ''); return /\.html?$/i.test(u) ? u : u.replace(/\/?$/, '/') + 'app.html';
}
function setPublicUrl() {
  const v = prompt('Enter your live site address (the https:// link where this app is hosted), e.g. https://yourname.github.io/PoS/');
  if (v === null) return;
  if (!/^https:\/\/[^/]+\.[^/]+/i.test(v.trim())) return alert('Please enter a full https:// address.');
  try { localStorage.setItem('yuevaan_public_url', v.trim()); } catch (e) {}
  render();
}
function invoiceQrLink(tx) {
  const base = publicAppUrl(); if (!base) return '';
  const b = S.cur.business, all = tx.items || [];
  const make = (n) => {
    const it = all.slice(0, n).map(i => [String(i.name).slice(0, 18), i.qty, amt(Number(i.total))]);
    const a = [b.name, b.gstNo || '', tx.invoiceNo, tx.date + ' ' + (tx.time || ''), customerName(tx.customerId), dispCur(), it, all.length - it.length, amt(gstBreakdown(tx).reduce((s, g) => s + g.tax, 0)), amt(tx.total), tx.status || 'Completed'];
    return base + '#i2=' + LZString.compressToEncodedURIComponent(JSON.stringify(a)).replace(/\+/g, '.').replace(/\$/g, '_');
  };
  let n = Math.min(all.length, 8), link = make(n);
  while (link.length > 330 && n > 1) link = make(--n);
  return link;
}
function screenInvoicePublic() {
  const p = S.ui.pubInv;
  if (!p) return `<div class="auth-wrap"><div class="auth-card"><div class="auth-brand">Invoice not found</div><div class="auth-sub">This link looks incomplete. Please scan the QR code on the receipt again.</div></div></div>`;
  return `<div class="auth-wrap"><div class="auth-card" style="max-width:440px;">
    <div class="auth-logo"><img src="${brandLogo()}" alt="Yuevaan Consultancy logo"></div>
    <div class="auth-brand">${escapeHtml(p.c)}</div>
    <div class="auth-sub">${p.g ? 'GST/TPN ' + escapeHtml(p.g) + ' · ' : ''}Invoice ${escapeHtml(p.n)}<br>${escapeHtml(p.d)}${p.cu ? ' · ' + escapeHtml(p.cu) : ''}</div>
    <table style="width:100%;font-size:13px;margin:10px 0;">${p.i.map(r => `<tr><td>${escapeHtml(r[0])} × ${r[1]}</td><td style="text-align:right;">${escapeHtml(r[2])}</td></tr>`).join('')}${p.x > 0 ? `<tr><td colspan="2">+ ${p.x} more items</td></tr>` : ''}</table>
    <div class="row between"><span>GST</span><span>${escapeHtml(p.t)}</span></div>
    <div class="row between" style="font-weight:700;font-size:15px;"><span>Total (${escapeHtml(p.cc)})</span><span>${escapeHtml(p.T)}</span></div>
    <div style="font-size:12px;color:var(--muted);margin:6px 0 14px;">Status: ${escapeHtml(p.s)}</div>
    <button class="btn primary" style="width:100%;justify-content:center;" onclick="downloadInvoiceJpg()">Download as JPG</button>
    <button class="btn outline" style="width:100%;justify-content:center;margin-top:8px;" onclick="downloadInvoiceJpg(true)">Share / save to Photos</button>
  </div></div>`;
}
async function downloadInvoiceJpg(share) {
  const p = S.ui.pubInv; if (!p) return;
  const img = (src) => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
  const lg = await img(brandLogo()), W = 640, rows = p.i.length + (p.x > 0 ? 1 : 0), m = qrMatrix(location.href) || [], n = m.length;
  const cs = n ? Math.max(2, Math.floor(260 / (n + 8))) : 0, sz = cs * (n + 8), H = 280 + 34 * (rows + 2) + 14 + sz + 70;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  if (lg) x.drawImage(lg, W / 2 - 45, 20, 90, 90);
  x.textAlign = 'center'; x.fillStyle = '#111'; x.font = 'bold 26px sans-serif'; x.fillText(p.c, W / 2, 150);
  x.font = '16px sans-serif'; x.fillStyle = '#555';
  if (p.g) x.fillText('GST/TPN ' + p.g, W / 2, 176);
  x.fillText(p.d + (p.cu ? ' · ' + p.cu : ''), W / 2, 200);
  x.fillStyle = '#111'; x.font = 'bold 20px sans-serif'; x.fillText('Invoice ' + p.n, W / 2, 232);
  let y = 280;
  const row = (a, b, bold) => { x.font = (bold ? 'bold ' : '') + '18px sans-serif'; x.textAlign = 'left'; x.fillText(a, 30, y); x.textAlign = 'right'; x.fillText(b, W - 30, y); y += 34; };
  p.i.forEach(r => row(r[0] + ' × ' + r[1], r[2]));
  if (p.x > 0) row('+ ' + p.x + ' more items', '');
  row('GST', p.t); row('Total (' + p.cc + ')', p.T, true);
  if (n) { const ox = (W - sz) / 2; y += 14; x.fillStyle = '#fff'; x.fillRect(ox, y, sz, sz); x.fillStyle = '#000'; for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) if (m[r][q] === '1') x.fillRect(ox + (q + 4) * cs, y + (r + 4) * cs, cs, cs); }
  x.textAlign = 'center'; x.font = '13px sans-serif'; x.fillStyle = '#777'; x.fillText('Powered by Yuevaan Consultancy · Thimphu, Bhutan', W / 2, H - 24);
  c.toBlob(b => {
    const f = new File([b], p.n + '.jpg', { type: 'image/jpeg' });
    if (share && navigator.canShare && navigator.canShare({ files: [f] })) navigator.share({ files: [f], title: p.n }).catch(() => {});
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = p.n + '.jpg'; document.body.appendChild(a); a.click(); a.remove(); }
  }, 'image/jpeg', 0.92);
}

/* lz-string (MIT) - compresses the invoice data inside the QR link */
var LZString=function(){var r=String.fromCharCode,o="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",n="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$",e={};function t(r,o){if(!e[r]){e[r]={};for(var n=0;n<r.length;n++)e[r][r.charAt(n)]=n}return e[r][o]}var i={compressToBase64:function(r){if(null==r)return"";var n=i._compress(r,6,function(r){return o.charAt(r)});switch(n.length%4){default:case 0:return n;case 1:return n+"===";case 2:return n+"==";case 3:return n+"="}},decompressFromBase64:function(r){return null==r?"":""==r?null:i._decompress(r.length,32,function(n){return t(o,r.charAt(n))})},compressToUTF16:function(o){return null==o?"":i._compress(o,15,function(o){return r(o+32)})+" "},decompressFromUTF16:function(r){return null==r?"":""==r?null:i._decompress(r.length,16384,function(o){return r.charCodeAt(o)-32})},compressToUint8Array:function(r){for(var o=i.compress(r),n=new Uint8Array(2*o.length),e=0,t=o.length;e<t;e++){var s=o.charCodeAt(e);n[2*e]=s>>>8,n[2*e+1]=s%256}return n},decompressFromUint8Array:function(o){if(null==o)return i.decompress(o);for(var n=new Array(o.length/2),e=0,t=n.length;e<t;e++)n[e]=256*o[2*e]+o[2*e+1];var s=[];return n.forEach(function(o){s.push(r(o))}),i.decompress(s.join(""))},compressToEncodedURIComponent:function(r){return null==r?"":i._compress(r,6,function(r){return n.charAt(r)})},decompressFromEncodedURIComponent:function(r){return null==r?"":""==r?null:(r=r.replace(/ /g,"+"),i._decompress(r.length,32,function(o){return t(n,r.charAt(o))}))},compress:function(o){return i._compress(o,16,function(o){return r(o)})},_compress:function(r,o,n){if(null==r)return"";var e,t,i,s={},u={},a="",p="",c="",l=2,f=3,h=2,d=[],m=0,v=0;for(i=0;i<r.length;i+=1)if(a=r.charAt(i),Object.prototype.hasOwnProperty.call(s,a)||(s[a]=f++,u[a]=!0),p=c+a,Object.prototype.hasOwnProperty.call(s,p))c=p;else{if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++),s[p]=f++,c=String(a)}if(""!==c){if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++)}for(t=2,e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;for(;;){if(m<<=1,v==o-1){d.push(n(m));break}v++}return d.join("")},decompress:function(r){return null==r?"":""==r?null:i._decompress(r.length,32768,function(o){return r.charCodeAt(o)})},_decompress:function(o,n,e){var t,i,s,u,a,p,c,l=[],f=4,h=4,d=3,m="",v=[],g={val:e(0),position:n,index:1};for(t=0;t<3;t+=1)l[t]=t;for(s=0,a=Math.pow(2,2),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 2:return""}for(l[3]=c,i=c,v.push(c);;){if(g.index>o)return"";for(s=0,a=Math.pow(2,d),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(c=s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 2:return v.join("")}if(0==f&&(f=Math.pow(2,d),d++),l[c])m=l[c];else{if(c!==h)return null;m=i+i.charAt(0)}v.push(m),l[h++]=i+m.charAt(0),i=m,0==--f&&(f=Math.pow(2,d),d++)}}};return i}();"function"==typeof define&&define.amd?define(function(){return LZString}):"undefined"!=typeof module&&null!=module?module.exports=LZString:"undefined"!=typeof angular&&null!=angular&&angular.module("LZString",[]).factory("LZString",function(){return LZString});

/* ============================================================
   SAAS ADMIN v2: overview, businesses, plans & module access, reports
   ============================================================ */
const MODULES = [['pos','POS / Billing'],['orders','Kitchen orders'],['menu','Menu'],['products','Products'],['purchases','Purchases'],['inventory','Inventory'],['invoices','Invoices'],['customers','Customers'],['suppliers','Suppliers'],['expenses','Expenses'],['payments','Payments'],['gst','GST reports'],['reports','Reports'],['branches','Branches / multi-outlet']];
const DEFAULT_PLAN_MODULES = {
  Starter: ['pos','orders','menu','products','inventory','invoices'],
  Professional: ['pos','orders','menu','products','inventory','invoices','purchases','customers','suppliers','expenses','payments','gst','reports','branches'],
  Enterprise: MODULES.map(m => m[0])
};
const planModulesOf = (name) => (S.plans && S.plans[name] && Array.isArray(S.plans[name].modules)) ? S.plans[name].modules : (DEFAULT_PLAN_MODULES[name] || DEFAULT_PLAN_MODULES.Starter);
const planModules = (sub) => (sub && Array.isArray(sub.modules)) ? sub.modules : planModulesOf(sub && sub.plan);
function planAllowsScreen(screen) {
  if (!MODULES.some(m => m[0] === screen)) return true;
  const sub = S.cur && S.cur.subscription; if (!sub) return true;
  return planModules(sub).includes(screen);
}
function syncPlanFeatures() {
  Object.keys(PLANS).forEach(n => {
    const l = planModulesOf(n).map(k => (MODULES.find(m => m[0] === k) || [k, k])[1]);
    PLANS[n].features = l.length > 7 ? [...l.slice(0, 7), `+ ${l.length - 7} more modules`] : l;
  });
}
async function loadPlans() {
  try {
    S.plans = (await db.get('saas:plans', null)) || {};
    Object.keys(PLANS).forEach(n => { if (S.plans[n] && typeof S.plans[n].price === 'number') PLANS[n].price = S.plans[n].price; });
  } catch (e) { S.plans = {}; }
  syncPlanFeatures();
}
async function savePlans() { syncPlanFeatures(); await db.set('saas:plans', S.plans); toast('Plan updated.'); }
function saasPlanMod(p, key, on) {
  S.plans = S.plans || {}; const cur = planModulesOf(p).slice();
  S.plans[p] = { ...(S.plans[p] || {}), modules: on ? [...new Set([...cur, key])] : cur.filter(x => x !== key) }; savePlans();
}
function saasPlanPrice(p, v) { const n = Math.max(0, Number(v) || 0); S.plans = S.plans || {}; S.plans[p] = { ...(S.plans[p] || {}), price: n }; PLANS[p].price = n; savePlans(); }

async function saasLoad() {
  const rows = [];
  for (const b of S.businessesIndex) {
    const [sub, users, tx] = await Promise.all([db.get(`biz:${b.businessId}:subscription`, null), db.get(`biz:${b.businessId}:users`, []), db.get(`biz:${b.businessId}:transactions`, [])]);
    const ok = (tx || []).filter(t => !['Cancelled', 'Void', 'Voided'].includes(t.status));
    rows.push({ b, sub, users: (users || []).length, tx: ok.length, sales: ok.reduce((s, t) => s + (Number(t.total) || 0), 0) });
  }
  S.ui.saas = rows; S.ui.saasBusy = false; if (S.screen === 'saas-admin') render();
}
function saasRefresh() { S.ui.saas = null; S.ui.saasBusy = false; render(); }
function saasAgg(r) {
  const k = (S.ui.saas || []).filter(x => x.b.parentId === r.b.businessId);
  return { branches: k.length, users: r.users + k.reduce((s, x) => s + x.users, 0), tx: r.tx + k.reduce((s, x) => s + x.tx, 0), sales: r.sales + k.reduce((s, x) => s + x.sales, 0) };
}
function screenSaasAdmin() {
  const tab = S.ui.saasTab || 'overview';
  if (!S.ui.saas && !S.ui.saasBusy) { S.ui.saasBusy = true; saasLoad(); }
  const hq = (S.ui.saas || []).filter(r => !r.b.parentId);
  const tabs = [['overview', 'Overview'], ['businesses', 'Businesses'], ['plans', 'Plans & Access'], ['reports', 'Reports']];
  const body = S.ui.saas ? ({ overview: saasOverview, businesses: saasBusinesses, plans: saasPlans, reports: saasReports }[tab])(hq) : '<div class="sx-card">Loading…</div>';
  return `<div class="sx"><header class="sx-top"><img src="${brandLogo()}" alt=""><div><b>Yuevaan POS · Platform admin</b><small>Businesses, subscriptions and access</small></div><span class="sp"></span><button onclick="go('landing')">Exit admin</button></header>
  <div class="sx-wrap"><nav class="sx-tabs">${tabs.map(t => `<button class="sx-tab ${tab === t[0] ? 'on' : ''}" onclick="S.ui.saasTab='${t[0]}';render()">${t[1]}</button>`).join('')}</nav>${body}</div></div>`;
}
const saasBar = (rows) => { const mx = Math.max(1, ...rows.map(r => r[1])); return rows.length ? rows.map(r => `<div class="sx-bar"><span class="lb">${escapeHtml(r[0])}</span><span class="tr"><i style="width:${Math.max(3, r[1] / mx * 100)}%"></i></span><em>${r[2] ?? r[1]}</em></div>`).join('') : '<div style="color:var(--muted);font-size:13px;">No data yet.</div>'; };
const saasStat = (l, v) => `<div class="sx-stat"><span>${l}</span><b>${v}</b></div>`;
const saasOn = (checked, handler, label) => `<label class="sx-mod ${checked ? 'on' : ''}"><input type="checkbox" class="sx-sw" ${checked ? 'checked' : ''} onchange="${handler}"><span>${label}</span></label>`;
function saasOverview(hq) {
  const cnt = {}, byPlan = {}; hq.forEach(r => { const st = subStatusOf(r.sub); cnt[st] = (cnt[st] || 0) + 1; const p = (r.sub && r.sub.plan) || 'No plan'; byPlan[p] = (byPlan[p] || 0) + 1; });
  const ag = hq.map(saasAgg), mrr = hq.filter(r => subStatusOf(r.sub) === 'Active').reduce((t, r) => t + ((PLANS[r.sub.plan] || {}).price || 0), 0);
  const top = hq.map((r, i) => [r.b.name, ag[i].sales, moneyNu(ag[i].sales)]).sort((a, b) => b[1] - a[1]).slice(0, 6);
  return `<div class="sx-stats">${saasStat('Businesses', hq.length)}${saasStat('Branches', (S.ui.saas || []).length - hq.length)}${saasStat('Employees', ag.reduce((t, a) => t + a.users, 0))}${saasStat('Monthly revenue', moneyNu(mrr))}${saasStat('Sales processed', moneyNu(ag.reduce((t, a) => t + a.sales, 0)))}</div>
  <div class="sx-grid2"><div class="sx-card"><h3>Subscription status</h3>${saasBar(Object.entries(cnt))}</div><div class="sx-card"><h3>Businesses by plan</h3>${saasBar(Object.entries(byPlan))}</div></div>
  <div class="sx-card" style="margin-top:18px;"><h3>Sales by business</h3>${saasBar(top)}</div>`;
}
function saasBusinesses(hq) {
  return `<div class="sx-card" style="padding:0;"><div class="table-wrap" style="border:0;"><table><thead><tr><th>Business</th><th>Type</th><th>Business ID</th><th>Plan</th><th>Status</th><th>Access ends</th><th>Branches</th><th>Staff</th><th></th></tr></thead><tbody>
  ${hq.map(r => { const a = saasAgg(r), st = subStatusOf(r.sub); return `<tr class="${S.ui.saasSel === r.b.businessId ? 'sx-sel' : ''}"><td><b>${escapeHtml(r.b.name)}</b></td><td>${r.b.type}</td><td class="mono">${r.b.businessId}</td><td>${(r.sub && r.sub.plan) || '—'}</td><td><span class="sub-badge ${st.toLowerCase()}">${st}</span></td><td>${sfmtDate(r.sub && r.sub.expiresAt)}</td><td>${a.branches}</td><td>${a.users}</td><td style="text-align:right;"><button class="btn sm outline" onclick="S.ui.saasSel='${r.b.businessId}';render()">Manage</button></td></tr>`; }).join('') || '<tr><td colspan="9" class="empty-state">No businesses registered yet.</td></tr>'}
  </tbody></table></div></div>${S.ui.saasSel ? saasPanel(S.ui.saasSel) : ''}`;
}
function saasPanel(id) {
  const r = (S.ui.saas || []).find(x => x.b.businessId === id); if (!r) return '';
  const sub = r.sub || { plan: 'Starter', status: 'Trial' }, mods = r.sub ? planModules(sub) : MODULES.map(m => m[0]), custom = Array.isArray(sub.modules);
  const sel = (f, list) => `<select onchange="saasSet('${id}','${f}',this.value)">${list.map(p => `<option ${sub[f] === p ? 'selected' : ''}>${p}</option>`).join('')}</select>`;
  return `<div class="sx-card" style="margin-top:18px;">
  <div class="row between" style="align-items:flex-start;"><div><h3 style="margin:0;">${escapeHtml(r.b.name)}</h3><div class="mono" style="color:var(--muted);font-size:12.5px;margin-top:2px;">${id}</div></div><button class="btn sm outline" onclick="S.ui.saasSel=null;render()">Close</button></div>
  ${r.sub ? '' : '<div class="sx-note">No subscription record yet, so this business currently has full access. Choose a plan or status below to start applying plan limits.</div>'}
  <div class="sx-fields"><label class="sx-f"><span>Plan</span>${sel('plan', Object.keys(PLANS))}</label><label class="sx-f"><span>Status</span>${sel('status', ['Trial', 'Active', 'Suspended', 'Cancelled'])}</label><label class="sx-f"><span>Access ends</span><input type="date" value="${sub.expiresAt ? String(sub.expiresAt).slice(0, 10) : ''}" onchange="saasSet('${id}','expiresAt',this.value)"></label></div>
  <div class="row between" style="margin:22px 0 10px;align-items:center;"><div><b>Functions this business can use</b> <span style="color:var(--muted);font-size:12.5px;">· ${custom ? 'custom for this business' : 'follows the ' + sub.plan + ' plan'}</span></div>${custom ? `<button class="btn sm outline" onclick="saasResetMods('${id}')">Use plan defaults</button>` : ''}</div>
  <div class="sx-mods">${MODULES.map(m => saasOn(mods.includes(m[0]), `saasToggleMod('${id}','${m[0]}',this.checked)`, m[1])).join('')}</div>
  <div class="row" style="margin-top:20px;gap:8px;"><button class="btn sm outline" onclick="adminExtendTrial('${id}')">Extend 14 days</button><button class="btn sm outline" onclick="adminSuspend('${id}')">Suspend</button><button class="btn sm outline" onclick="adminReactivate('${id}')">Reactivate 30 days</button></div></div>`;
}
async function saasSet(id, field, val) {
  const r = S.ui.saas.find(x => x.b.businessId === id);
  const sub = r.sub || (r.sub = { plan: 'Starter', status: 'Trial', startedAt: new Date().toISOString(), expiresAt: null, history: [] });
  if (!Array.isArray(sub.history)) sub.history = [];
  if (field === 'expiresAt') sub.expiresAt = val ? new Date(val + 'T23:59:59').toISOString() : null; else sub[field] = val;
  if (field === 'plan') delete sub.modules;
  sub.history.push({ event: `Platform admin set ${field} to ${val || 'none'}`, at: new Date().toISOString() });
  await db.set(`biz:${id}:subscription`, sub); toast('Saved.'); render();
}
async function saasToggleMod(id, key, on) {
  const r = S.ui.saas.find(x => x.b.businessId === id); if (!r || !r.sub) return toast('This business has no subscription yet.');
  const cur = planModules(r.sub).slice(); r.sub.modules = on ? [...new Set([...cur, key])] : cur.filter(x => x !== key);
  await db.set(`biz:${id}:subscription`, r.sub); render();
}
async function saasResetMods(id) { const r = S.ui.saas.find(x => x.b.businessId === id); if (!r || !r.sub) return; delete r.sub.modules; await db.set(`biz:${id}:subscription`, r.sub); render(); }
function saasPlans() {
  const P = Object.keys(PLANS);
  return `<div class="sx-card"><h3>Plans &amp; access</h3><p style="color:var(--muted);font-size:13px;margin:-6px 0 14px;">Switch on the functions each plan includes. Changes apply straight away to every business on that plan, except businesses with custom access. Branches follow their head office's plan.</p>
  <div class="table-wrap" style="border:0;"><table class="sx-matrix"><thead><tr><th>Function</th>${P.map(p => `<th style="text-align:center;">${p}</th>`).join('')}</tr></thead><tbody>
  <tr class="sx-price"><td><b>Price (Nu. per month)</b></td>${P.map(p => `<td style="text-align:center;"><input type="number" min="0" value="${PLANS[p].price}" onchange="saasPlanPrice('${p}',this.value)"></td>`).join('')}</tr>
  ${MODULES.map(m => `<tr><td>${m[1]}</td>${P.map(p => `<td style="text-align:center;"><input type="checkbox" class="sx-sw" ${planModulesOf(p).includes(m[0]) ? 'checked' : ''} onchange="saasPlanMod('${p}','${m[0]}',this.checked)"></td>`).join('')}</tr>`).join('')}
  </tbody></table></div></div>`;
}
function saasReports(hq) {
  const mo = {}; (S.ui.saas || []).forEach(r => ((r.sub && r.sub.history) || []).forEach(h => { if (h.amount) { const k = String(h.at).slice(0, 7); mo[k] = (mo[k] || 0) + Number(h.amount); } }));
  const months = Object.keys(mo).sort().reverse();
  return `<div class="sx-card" style="padding:0;"><div class="row between" style="padding:18px 20px 6px;align-items:center;"><h3 style="margin:0;">Business report</h3><button class="btn sm outline" onclick="saasCsv()">Download CSV</button></div>
  <div class="table-wrap" style="border:0;"><table><thead><tr><th>Business</th><th>Plan</th><th>Status</th><th>Branches</th><th>Staff</th><th>Invoices</th><th style="text-align:right;">Sales</th></tr></thead><tbody>
  ${hq.map(r => { const a = saasAgg(r); return `<tr><td><b>${escapeHtml(r.b.name)}</b></td><td>${(r.sub && r.sub.plan) || '—'}</td><td>${subStatusOf(r.sub)}</td><td>${a.branches}</td><td>${a.users}</td><td>${a.tx}</td><td style="text-align:right;">${moneyNu(a.sales)}</td></tr>`; }).join('') || '<tr><td colspan="7" class="empty-state">No data yet.</td></tr>'}</tbody></table></div></div>
  <div class="sx-card" style="margin-top:18px;"><h3>Subscription revenue by month</h3>${saasBar(months.map(k => [k, mo[k], moneyNu(mo[k])]))}</div>`;
}
function saasCsv() {
  const hq = (S.ui.saas || []).filter(r => !r.b.parentId), q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const lines = [['Business', 'Type', 'Business ID', 'Plan', 'Status', 'Branches', 'Employees', 'Invoices', 'Sales'].map(q).join(',')];
  hq.forEach(r => { const a = saasAgg(r); lines.push([r.b.name, r.b.type, r.b.businessId, (r.sub && r.sub.plan) || '', subStatusOf(r.sub), a.branches, a.users, a.tx, a.sales.toFixed(2)].map(q).join(',')); });
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })); a.download = 'saas-report.csv'; document.body.appendChild(a); a.click(); a.remove();
}

boot();

