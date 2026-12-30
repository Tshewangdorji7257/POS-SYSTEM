/* Starts the app: opens a shared invoice link, or the signed-in business, or the sign-in page. Loaded last. */
PUBLIC_SCREENS['invoice-public'] = () => screenInvoicePublic();
// The link carries text from outside, so every value is turned into plain text or a number
function readInvoiceLink(h) {
  const str = (x) => String(x ?? '').slice(0, 300), tidy = (p) => ({ c: str(p.c), g: str(p.g), n: str(p.n), d: str(p.d), cu: str(p.cu), cc: str(p.cc), i: (Array.isArray(p.i) ? p.i : []).slice(0, 50).map(r => [str(r[0]), Number(r[1]) || 0, str(r[2])]), x: Number(p.x) || 0, t: str(p.t), T: str(p.T), s: str(p.s) });
  try {
    if (h.startsWith('#i2=')) { const a = JSON.parse(LZString.decompressFromEncodedURIComponent(h.slice(4).replace(/\./g, '+').replace(/_/g, '$'))); return tidy({ c: a[0], g: a[1], n: a[2], d: a[3], cu: a[4], cc: a[5], i: a[6], x: a[7], t: a[8], T: a[9], s: a[10] }); }
    return tidy(JSON.parse(decodeURIComponent(escape(atob(h.slice(5).replace(/-/g, '+').replace(/_/g, '/'))))));
  } catch (e) { return null; }
}
async function boot() {
  const h = location.hash, hide = () => hideLoader();
  try { S.navMini = await db.get('pref:navMini', false); const last = await db.get('last-login', null); if (last) { S.lastLogin = last.login; S.lastUser = last.username; } } catch (e) { /* preferences only */ }
  if (/^#(i2|inv)=/.test(h)) { S.screen = 'invoice-public'; S.ui = { pubInv: readInvoiceLink(h) }; render(); hide(); return; }
  if (location.protocol === 'file:') { document.getElementById('app').innerHTML = '<div class="auth-wrap"><div class="auth-card"><div class="auth-brand">Start the server first</div><div class="auth-sub">Your records are kept in a database, so the app has to be opened through its server. In this folder run <b>npm start</b>, then open <b>http://localhost:4000/app.html</b>.</div></div></div>'; hide(); return; }
  loadRates().then(ok => { if (ok && S.session) render(); });
  try { const me = await api('GET', '/auth/me'); if (me.kind === 'business') { await enter(); hide(); return; } if (me.kind === 'platform' && h !== '#login') { S.screen = 'saas-admin'; S.ui = {}; render(); hide(); return; } S.screen = h === '#register' ? 'register' : h === '#saas' ? 'saas-admin-login' : 'company-login'; render(); }
  catch (e) { S.screen = 'company-login'; render(); toast(e.message); }
  hide();
}
window.addEventListener('hashchange', () => { if (S.session) return; const h = location.hash; if (h === '#register' || h === '#saas' || h === '#login' || h === '#staff') { S.screen = h === '#register' ? 'register' : h === '#saas' ? 'saas-admin-login' : 'company-login'; S.ui = {}; render(); } });
window.addEventListener('beforeunload', (e) => { if (S.session && (S.posDraft || (S.screen === 'pos' && S.ui.cart && S.ui.cart.length))) e.preventDefault(); });
boot();
