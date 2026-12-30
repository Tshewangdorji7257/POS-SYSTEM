/* POS SYSTEM: shared interface code (currency, icons, tables, charts, receipt, invoice QR, registration map, drawing).
   Data comes from the server through js/api.js. The other files in js/ hold the screens of each module. */



const uid = (p = '') => p + Math.random().toString(36).slice(2, 9);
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
const fmtDate = (iso) => { const d = String(iso || '').length === 10 ? iso : bt(Date.parse(iso)); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`; }; // Bhutan style: day/month/year
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));




/* ---- Per-employee privileges ----
   Every employee has a Role (a starting template) plus optional custom privileges chosen by the
   admin: which SCREENS they can open and which ACTIONS they can perform. Admin always has everything. */


/* ---------------- Language (English / Dzongkha) ----------------
   Dzongkha labels are a best-effort first draft — have a native Dzongkha speaker review/edit
   them before a client presentation. Anything not listed here simply stays in English.
   Lower-confidence terms are shown as "Dzongkha · English" so the meaning is never lost. */
function t(key) { return key; }



/* ---------------- Global in-memory state ---------------- */
const SCREENS = {}, PUBLIC_SCREENS = {}; // each module file adds its own
const S = {
  lang: 'en',
  screen: 'company-login',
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


/* ---------------- Demo/presentation companies ----------------
   Two ready-to-log-in companies for demoing to the client:
   "Pema Store" (Grocery) and "Test Restaurant" (Restaurant & Café).
   Company login AND admin employee login both use password 1234.
   Created once (skipped if a company with that name already exists),
   with an active subscription and a full set of sample customers
   covering every customer type. All figures are placeholder/demo data. */



/* ---------------- Bootstrap ---------------- */

/* ---------------- Tenant data bundle ---------------- */


/* ---------------- GST engine ---------------- */


/* ---------------- Subscription helpers ---------------- */

/* ---------------- Generic modal form ---------------- */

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

/* ============================================================
   AUTH / ONBOARDING SCREENS
   ============================================================ */







/* ---- Create / change password (after login) ---- */

function togglePassword(id, btn) {
  const input = document.getElementById(id);
  if (!input) return;
  const hidden = input.type === 'password';
  input.type = hidden ? 'text' : 'password';
  btn.textContent = hidden ? 'Hide' : 'Show';
}

/* ---- SaaS admin (separate platform-level login) ---- */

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
// Hides table rows that do not contain the typed text (no re-render, so the field keeps focus)
function filterRows(input, id) {
  const q = input.value.trim().toLowerCase(), root = document.getElementById(id); if (!root) return;
  let n = 0;
  root.querySelectorAll('tbody tr:not(.no-match)').forEach(r => { const on = !q || r.textContent.toLowerCase().includes(q); r.style.display = on ? '' : 'none'; if (on) n++; });
  const e = root.querySelector('.no-match'); if (e) e.style.display = n ? 'none' : '';
}
const noMatchRow = (cols) => `<tr class="no-match" style="display:none;"><td colspan="${cols}" class="empty-state">Nothing matches your search.</td></tr>`;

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

/* ---------- Dashboard ---------- */




/* ---------- POS ---------- */




/* ============================================================
   DASHBOARD
   ============================================================ */
function customerName(id) { const c = S.cur.customers.find(c => c.id === id); return c ? c.name : 'Walk-in'; }



/* ============================================================
   PRODUCTS / MENU + EXCEL-STYLE IMPORT
   ============================================================ */
function toggleView(k) { S.view[k] = S.view[k] === 'grid' ? 'table' : 'grid'; render(); }
function taxLabel(id) { const t = S.cur.taxrates.find(t => t.id === id); return t ? `${t.rate}%` : '—'; }
function downloadBlob(content, filename, mime) {
  if (!can('export')) { denied('export data'); return; }
  const blob = new Blob([content], { type: mime || 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

/* ============================================================
   INVENTORY
   ============================================================ */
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

/* ============================================================
   POS
   ============================================================ */

/* ============================================================
   RESTAURANT — KITCHEN ORDERS BOARD
   ============================================================ */

/* ============================================================
   PAYMENTS REPORT
   ============================================================ */

/* ============================================================
   AUDIT LOG
   ============================================================ */
function screenAudit() {
  const logs = [...(S.cur.auditLogs || [])].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200);
  return `<div class="toolbar">${searchBox(`placeholder="Search activity" oninput="filterRows(this,'audit-table')"`)}<span class="hint">Latest 200 entries</span></div>
  <div class="table-wrap" id="audit-table"><table><thead><tr><th>When</th><th>By</th><th>Action</th><th>Detail</th></tr></thead><tbody>
    ${logs.map(l => `<tr><td class="mono dim nowrap">${new Date(l.at).toLocaleString('en-GB')}</td><td>${escapeHtml(l.by)}</td><td class="strong">${escapeHtml(l.action)}</td><td class="dim">${escapeHtml(l.detail || '')}</td></tr>`).join('')}${noMatchRow(4)}${logs.length ? '' : `<tr><td colspan="4" class="empty-state">No activity recorded yet.</td></tr>`}
  </tbody></table></div>`;
}
function removePayLine(idx) { S.ui.payLines.splice(idx, 1); render(); }
function setBillDiscount(field, v) {
  if (!can('discount')) { denied('give discounts'); render(); return; }
  const bd = S.ui.billDiscount || { type: 'percent', value: 0 };
  bd[field] = field === 'value' ? Math.max(0, Number(v) || 0) : v;
  S.ui.billDiscount = bd; renderSoon();
}



/* ---------------- Receipt / Invoice with barcode ---------------- */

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
  if (!text) return `<div class="qr-wrap no-print"><div class="center" style="font-size:11px;color:#B3261E;max-width:230px;margin:6px auto;">The invoice QR needs your live site address, because phones cannot open a link to this computer. <a onclick="setPublicUrl()">Set live site address</a></div></div>`;
  const m = qrMatrix(text); if (!m) return '';
  const n = m.length, q = 4; let d = '';
  m.forEach((row, r) => { for (let c = 0; c < n;) { if (row[c] === '1') { let e = c; while (row[e] === '1') e++; d += `M${c + q} ${r + q}h${e - c}v1h-${e - c}z`; c = e; } else c++; } });
  return `<div class="qr-wrap"><svg class="qr-svg" viewBox="0 0 ${n + q * 2} ${n + q * 2}" shape-rendering="crispEdges" role="img" aria-label="QR code with invoice details"><rect width="${n + q * 2}" height="${n + q * 2}" fill="#fff"/><path d="${d}" fill="#000"/></svg><div class="center" style="font-size:10px;color:#666;">Scan with your phone camera to see this invoice</div></div>`;
}
/* Scanning an invoice barcode (or typing its number) opens that invoice */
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
  const local = S.cur.transactions.find(x => x.id === S.ui.invoiceNo && x.items.length);
  if (local && !/Refunded/.test(local.status)) return receiptHTML(local); // refunded sales are fetched, with their returns
  return withRemote('/sales/' + encodeURIComponent(S.ui.invoiceNo), d => { S.ui.tx = mapSale(d); return receiptHTML(S.ui.tx); });
}
function receiptHTML(tx) {
  const biz = S.cur.business;
  const cust = S.cur.customers.find(c => c.id === tx.customerId);
  const payments = tx.payments && tx.payments.length ? tx.payments : (tx.paymentMethod ? [{ method: tx.paymentMethod, amount: tx.total }] : []);
  const logo = biz.logo || brandLogo();
  const ba = tx.billAdjust || {};
  const itemDisc = round2((tx.discountTotal || 0) - (ba.tierAmt || 0) - (ba.manualAmt || 0));
  return `
  ${receiptActions(tx)}
  <div id="print-area">
  <div class="receipt">
    ${logo ? `<img class="logo" src="${logo}" alt="logo">` : ''}
    <h3>${escapeHtml(biz.name)}</h3>
    <div class="center">${escapeHtml(biz.address || '')}</div>
    <div class="center">${escapeHtml(biz.phone || '')}${biz.email ? ' · ' + escapeHtml(biz.email) : ''}</div>
    <div class="center">GST / TPN No: <b>${escapeHtml(biz.gstNo || '—')}</b></div>
    <div class="inv-title">${tx.tax || S.cur.settings.gstRegistered !== false ? 'TAX INVOICE' : 'RECEIPT'}</div>${tx.status === 'Completed' ? '' : `<div class="center"><b>${escapeHtml(tx.status.toUpperCase())}</b></div>`}
    <hr>
    <div>Invoice: <b>${tx.invoiceNo}</b></div>
    <div>Date: ${fmtDate(tx.date)} ${tx.time}</div>
    <div>Cashier: ${escapeHtml(tx.cashier)}</div>
    <div>Customer: ${escapeHtml(customerName(tx.customerId))}${cust && cust.phone && cust.phone !== '—' ? ' · ' + escapeHtml(cust.phone) : ''}</div>
    ${cust && cust.gstId ? `<div>Customer GST/TPN: ${escapeHtml(cust.gstId)}</div>` : ''}
    ${tx.orderType ? `<div>Order: ${escapeHtml(tx.orderType)}${tx.tableNo ? ' — Table ' + escapeHtml(tx.tableNo) : ''}</div>` : ''}
    <hr>
    <table style="width:100%;"><thead><tr><th style="text-align:left;">Item</th><th>Qty</th><th>Price</th><th>GST</th><th>Total</th></tr></thead><tbody>
      ${tx.items.map(i => `<tr><td>${escapeHtml(i.name)}${lineNotes(i)}</td><td style="text-align:center;">${i.qty}</td><td style="text-align:right;">${amt(Number(i.price))}</td><td style="text-align:center;">${Number(i.taxRate || 0)}%</td><td style="text-align:right;">${amt(Number(i.total))}</td></tr>`).join('')}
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
    ${tx.refunded ? `<div class="row between" style="font-weight:700;"><span>Refunded</span><span>− ${amt(tx.refunded)}</span></div>` : ''}
    ${tx.pointsEarned || tx.pointsUsed ? `<div class="row between"><span>Loyalty points</span><span>${tx.pointsUsed ? '−' + tx.pointsUsed + ' ' : ''}${tx.pointsEarned ? '+' + tx.pointsEarned : ''}</span></div>` : ''}
    <hr>
    ${qrHTML(invoiceQrLink(tx))}
    ${barcodeBarsHTML(tx.invoiceNo)}
    <div class="center" style="margin-top:8px;">${escapeHtml(S.cur.settings.receiptNote || 'Thank you. Please come again.')}</div>
    <div class="center" style="margin-top:6px;font-size:10px;color:#888;">Amounts in ${escapeHtml(currencyName(dispCur()))} (${dispCur()})${dispCur() !== baseCur() ? ` · converted from ${baseCur()} at 1 ${baseCur()} = ${fxRate(baseCur(), dispCur()).toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${dispCur()}` : ''} · GST as applicable</div>
    <div class="center" style="margin-top:8px;font-size:10px;color:#888;">Powered by Yuevaan Consultancy · Thimphu, Bhutan</div>
  </div>
  </div>`;
}

function downloadReceiptPdf(txnId) {
  const tx = S.cur.transactions.find(x => x.id === txnId && x.items.length) || S.ui.tx;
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
  line(`GST / TPN No: ${biz.gstNo || '-'}`, 8);
  line(tx.tax || S.cur.settings.gstRegistered !== false ? 'TAX INVOICE' : 'RECEIPT', 10, true); if (tx.status !== 'Completed') line(tx.status.toUpperCase(), 9, true);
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
  line(S.cur.settings.receiptNote || 'Thank you. Please come again.', 8);
  line('Powered by Yuevaan Consultancy · Thimphu, Bhutan', 6);
  doc.save(`${tx.invoiceNo}.pdf`);
}


/* ============================================================
   GST / TAX REPORTS — flexible date-time filtering
   ============================================================ */

/* ============================================================
   SALES REPORTS
   ============================================================ */


/* ============================================================
   CUSTOMERS / SUPPLIERS / EXPENSES (generic CRUD pattern)
   ============================================================ */


function screenExpenses() {
  const list = [...S.cur.expenses].sort((a, b) => b.date.localeCompare(a.date)), sum = l => l.reduce((s, e) => s + Number(e.amount || 0), 0), mo = todayISO().slice(0, 7);
  return `<div class="stack"><div class="grid cols-3">${kpi('Today', money(sum(list.filter(e => e.date === todayISO()))), { icon: 'expenses' })}${kpi('This month', money(sum(list.filter(e => e.date.startsWith(mo)))), { icon: 'clock' })}${kpi('All time', money(sum(list)), { icon: 'reports' })}</div>
  <div><div class="toolbar">${searchBox(`placeholder="Search expenses" oninput="filterRows(this,'expenses-table')"`)}<span class="spacer"></span><button class="btn primary" onclick="openExpenseModal()">${icon('plus')}Record expense</button></div>
  <div class="table-wrap" id="expenses-table"><table><thead><tr><th>Date</th><th>Expense</th><th>Category</th><th>Payment</th><th>Recorded by</th><th class="num">Amount</th></tr></thead><tbody>
    ${list.map(e => `<tr><td class="nowrap">${fmtDate(e.date)}</td><td class="strong">${escapeHtml(e.name)}</td><td><span class="pill">${escapeHtml(e.category)}</span></td><td>${escapeHtml(e.paymentMethod)}</td><td class="dim">${escapeHtml(e.employee || '')}</td><td class="mono num strong">${money(e.amount)}</td></tr>`).join('')}${noMatchRow(6)}${list.length ? '' : `<tr><td colspan="6" class="empty-state">No expenses recorded yet.</td></tr>`}
  </tbody></table></div></div></div>`;
}

/* ============================================================
   USERS & ROLES
   ============================================================ */

/* ============================================================
   TAX SETTINGS
   ============================================================ */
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

/* ============================================================
   SUBSCRIPTION MANAGEMENT (business-side)
   ============================================================ */

/* ============================================================
   SAAS ADMIN PANEL
   ============================================================ */

/* ============================================================
   ROUTER
   ============================================================ */
function render() {
  const el = document.getElementById('app');
  let html;
  keepModalValues();
  if (!S.session) html = (PUBLIC_SCREENS[S.screen] || PUBLIC_SCREENS['company-login'])();
  else {
    let inner;
    try { inner = (SCREENS[S.screen] || SCREENS.dashboard)(); }
    catch (err) {
      console.error('Render error on screen', S.screen, err);
      inner = `<div class="card" style="max-width:560px;margin:40px auto;text-align:center;"><h2 style="margin-top:0;color:var(--red);">Something went wrong loading this page</h2><p class="hint">${escapeHtml(err && err.message || String(err))}</p><button class="btn primary" onclick="go('dashboard')">Back to dashboard</button></div>`;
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
const outletLabel = (b) => isBranch(b) ? (b.branchName || b.name) : 'Head Office';


/* ---------- Branches screen ---------- */

/* ---------- Add / edit branch ---------- */

/* ---------- Stock transfer between outlets ---------- */

/* ---------- Push the head-office catalogue to every branch ---------- */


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
  // OpenStreetMap refuses tile requests that don't say which site they come from, so the origin is sent
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors', referrerPolicy: 'origin' }).addTo(map);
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

const saasBar = (rows) => { const mx = Math.max(1, ...rows.map(r => r[1])); return rows.length ? rows.map(r => `<div class="sx-bar"><span class="lb">${escapeHtml(r[0])}</span><span class="tr"><i style="width:${Math.max(3, r[1] / mx * 100)}%"></i></span><em>${r[2] ?? r[1]}</em></div>`).join('') : '<div style="color:var(--muted);font-size:13px;">No data yet.</div>'; };
const saasStat = (l, v) => `<div class="sx-stat"><span>${l}</span><b>${v}</b></div>`;
const saasOn = (checked, handler, label) => `<label class="sx-mod ${checked ? 'on' : ''}"><input type="checkbox" class="sx-sw" ${checked ? 'checked' : ''} onchange="${handler}"><span>${label}</span></label>`;


