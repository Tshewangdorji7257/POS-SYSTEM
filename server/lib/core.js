const crypto = require('crypto');

class ApiError extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
const bad = (m, extra) => new ApiError(400, m, extra), notFound = (m = 'Not found.') => new ApiError(404, m), denied = (m = "You don't have permission to do that.") => new ApiError(403, m), conflict = (m, extra) => new ApiError(409, m, extra);

const id = (prefix) => prefix + '_' + crypto.randomBytes(9).toString('hex');
const now = () => new Date().toISOString();
// Bhutan time is UTC+6 all year. Business dates are always Bhutan dates, whatever the server's clock zone is.
const local = (d = new Date()) => { const s = new Date(d.getTime() + 6 * 3600e3).toISOString(); return { date: s.slice(0, 10), time: s.slice(11, 16) }; };
const today = () => local().date;
const addDays = (date, n) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const addMonths = (date, n) => { const [y, m, day] = date.split('-').map(Number), last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))).toISOString().slice(0, 10); };
const nights = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const cents = (n) => Math.round(Number((Number(n) * 100).toPrecision(12)));
const money = (c) => 'Nu. ' + (c / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const q3 = (n) => Math.round(n * 1000) / 1000;

const BOOL = new Set(['active', 'is_default', 'is_head', 'has_variants', 'restricted', 'sellable', 'billed', 'inclusive', 'is_demo', 'under_warranty']);
const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
// Database row -> API object: snake_case to camelCase, chhertum to Nu., JSON text to values.
function out(row) {
  if (!row) return row;
  const o = {};
  for (const k in row) {
    const v = row[k];
    if (k.endsWith('_c')) o[camel(k.slice(0, -2))] = v === null ? null : Math.round(v) / 100;
    else if (k.endsWith('_json')) o[camel(k.slice(0, -5))] = v === null ? null : JSON.parse(v);
    else o[camel(k)] = BOOL.has(k) ? !!v : v;
  }
  return o;
}
const outAll = (rows) => rows.map(out);

// ---- Input checks. Each returns a clean value or throws a 400 with a message a person can act on. ----
const v = {
  str(x, label, { max = 200, req = true } = {}) {
    if (x !== undefined && x !== null && typeof x === 'object') throw bad(`${label} is not valid.`);
    const s = String(x ?? '').trim(); if (req && !s) throw bad(`${label} is required.`); if (s.length > max) throw bad(`${label} is too long (${max} characters at most).`); return s;
  },
  opt: (x, label, max = 200) => v.str(x, label, { max, req: false }),
  num(x, label, { min = 0, max = 1e9, req = true } = {}) {
    if (x === '' || x === null || x === undefined) { if (req) throw bad(`${label} is required.`); return 0; }
    const n = typeof x === 'number' || typeof x === 'string' ? Number(x) : NaN;
    if (!Number.isFinite(n)) throw bad(`${label} must be a number.`); if (n < min) throw bad(`${label} can't be less than ${min}.`); if (n > max) throw bad(`${label} is too large.`); return n;
  },
  int(x, label, o) { const n = v.num(x, label, o); if (!Number.isInteger(n)) throw bad(`${label} must be a whole number.`); return n; },
  money: (x, label, o) => cents(v.num(x, label, o)),
  qty(x, label = 'Quantity') { const n = q3(v.num(x, label, { max: 1e6 })); if (n <= 0) throw bad(`${label} must be more than zero.`); return n; },
  one(x, list, label) { if (!list.includes(x)) throw bad(`${label} is not one of the allowed choices.`); return x; },
  date(x, label, { req = true } = {}) { if (!x && !req) return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(x || '') || Number.isNaN(Date.parse(x)) || new Date(x + 'T00:00:00Z').toISOString().slice(0, 10) !== x) throw bad(`${label} must be a valid date.`); return x; },
  time(x, label) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(x || '')) throw bad(`${label} must be a time such as 09:30.`); return x; },
  email(x) { const s = v.str(x, 'Email').toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad('Enter a valid email address.'); return s; },
  list(x, label, max = 300) { if (!Array.isArray(x) || !x.length) throw bad(`Add at least one ${label}.`); if (x.length > max) throw bad(`Too many ${label}s in one go (${max} at most).`); if (x.some(i => !i || typeof i !== 'object')) throw bad(`A ${label} is not valid.`); return x; },
  image(x, label = 'Image') { const s = String(x || ''); if (s && !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s)) throw bad(`${label} must be a PNG, JPEG, WebP or GIF picture.`); if (s.length > 600000) throw bad(`${label} is too large.`); return s; },
  password(x) { const s = String(x || ''); if (s.length < 8) throw bad('The password must be at least 8 characters.'); if (s.length > 200) throw bad('The password is too long.'); return s; }
};

const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => e ? rej(e) : res(k)));
async function hashPassword(pw) { const salt = crypto.randomBytes(16); return `scrypt$${salt.toString('hex')}$${(await scrypt(pw, salt)).toString('hex')}`; }
async function checkPassword(pw, stored) {
  const [, salt, hash] = String(stored || 'scrypt$00$' + '00'.repeat(64)).split('$'), k = await scrypt(String(pw || ''), Buffer.from(salt, 'hex')), h = Buffer.from(hash, 'hex');
  return h.length === k.length && crypto.timingSafeEqual(h, k) && !!stored;
}
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');

module.exports = { ApiError, bad, notFound, denied, conflict, id, now, local, today, addDays, addMonths, nights, cents, money, q3, out, outAll, v, hashPassword, checkPassword, sha, newToken };
