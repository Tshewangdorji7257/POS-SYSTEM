const express = require('express'), path = require('path');
const C = require('./lib/core'), X = require('./lib/context');

function createApp(db, opts = {}) {
  const app = express(), api = express.Router(), root = path.join(__dirname, '..'); app.disable('x-powered-by');
  if (opts.trustProxy) app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' https://open.er-api.com https://photon.komoot.io https://nominatim.openstreetmap.org; frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
    if (opts.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000'); next();
  });
  app.get('/api/health', (req, res) => { db.get('SELECT 1'); res.json({ status: 'ok' }); });
  app.use('/api/v1', api);
  api.use((req, res, next) => { // a form on another site can't send JSON with our cookie
    res.setHeader('Cache-Control', 'no-store');
    if (['GET', 'HEAD'].includes(req.method)) return next();
    const origin = req.headers.origin; if (origin && new URL(origin).host !== req.headers.host) return next(C.denied('This request came from another website.'));
    if (!req.is('application/json')) return next(C.bad('Send JSON.')); next();
  });
  api.use(express.json({ limit: '4mb' }));

  // Tools for the route files. Handlers get (ctx, req, res) and return the reply.
  const wrap = (fn) => (req, res, next) => { Promise.resolve().then(() => fn(req, res)).then(r => { if (!res.headersSent) res.json(r === undefined ? { ok: true } : r); }).catch(next); };
  const t = { api, db, opts, wrap, C, X };
  t.open = (method, url, fn) => api[method](url, wrap((req, res) => fn(req, res)));
  // need: a module name, a list (any one is enough), or null for any signed-in employee
  t.route = (method, url, need, fn, { evenIfExpired = false } = {}) => api[method](url, wrap((req, res) => {
    const ctx = X.loadContext(db, req); if (!ctx || !ctx.user) throw new C.ApiError(401, 'Please sign in again.');
    if (!evenIfExpired && method !== 'get' && !(ctx.sub && ctx.sub.allowed)) throw new C.ApiError(402, `Your subscription is ${ctx.sub ? ctx.sub.status.toLowerCase() : 'not active'}. Renew it to make changes.`);
    if (need === 'admin') { if (!ctx.isAdmin) throw C.denied('Only the owner or an administrator can do that.'); }
    else if (need && ![].concat(need).some(ctx.sees)) throw C.denied();
    return fn(ctx, req, res);
  }));
  t.platform = (method, url, fn) => api[method](url, wrap((req, res) => { const c = X.loadContext(db, req); if (!c || !c.platform) throw new C.ApiError(401, 'Please sign in as a platform administrator.'); return fn(c, req, res); }));
  t.action = (ctx, a) => { if (!ctx.can(a)) throw C.denied(); };

  for (const f of ['auth', 'bootstrap', 'catalog', 'purchasing', 'inventory', 'people', 'selling', 'quotations', 'money', 'settings', 'restaurant', 'appointments', 'clinic', 'jobs', 'hotel', 'reports', 'platform']) require('./routes/' + f)(t);
  api.use((req, res, next) => next(C.notFound('There is no such address in the API.')));

  // Only the files the app needs are served. The database, server code and data folder never are.
  const files = ['app.html', 'script.js', 'style.css', 'logo.js', 'qrcode.js', 'bg.js'];
  files.forEach(f => app.get('/' + f, (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(root, f)); }));
  for (const d of ['js', 'shared']) app.use('/' + d, express.static(path.join(root, d), { index: false, dotfiles: 'ignore', setHeaders: r => r.setHeader('Cache-Control', 'no-cache') }));

  // Marketing landing page at the root — leads visitors to /login or /register.
  app.get('/', (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(root, 'landing.html')); });

  // React app: serve the built bundle, with a catch-all so client-side routes
  // (e.g. /dashboard, /pos) still resolve to the SPA on a hard reload.
  const distDir = path.join(root, 'web', 'dist');
  app.use(express.static(distDir, { index: false, dotfiles: 'ignore', setHeaders: r => r.setHeader('Cache-Control', 'no-cache') }));
  // Only extension-less paths (e.g. /dashboard) fall through to the SPA; a
  // request for a file (.db, .json, .js) that wasn't served above still 404s.
  app.get(/^\/(?!api(?:\/|$))[^.]*$/, (req, res, next) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(distDir, 'index.html'), (err) => err && next(err));
  });

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    let status = err.status || err.statusCode || 500, message = err.message;
    if (String(err.code || '').startsWith('SQLITE_CONSTRAINT')) {
      status = err.code.includes('UNIQUE') ? 409 : 400; const m = String(err.message);
      message = m.includes('barcode') ? 'Another product already uses that barcode.' : m.includes('sku') ? 'Another product already uses that SKU.' : m.includes('email') ? 'A business is already registered with this email.' : m.includes('username') ? 'That username already exists.' : status === 409 ? 'That already exists.' : 'That change is not allowed because other records depend on it.';
    } else if (err.type === 'entity.too.large') message = 'That is too much data for one request.'; else if (err.type === 'entity.parse.failed') message = 'The request is not valid JSON.';
    if (status >= 500) { if (!opts.quiet) console.error(new Date().toISOString(), req.method, req.originalUrl, err); message = 'Something went wrong on the server. Nothing was saved.'; }
    res.status(status).json({ error: message, ...(err.extra || {}) });
  });
  return app;
}
module.exports = { createApp };
