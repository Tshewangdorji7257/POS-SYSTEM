const Database = require('better-sqlite3');
const fs = require('fs'), path = require('path');
const { id } = require('./lib/core');

const PLAN_ALL = Object.keys(require('../shared/catalog').MODULES);
const without = (...x) => PLAN_ALL.filter(m => !x.includes(m));
const PLANS = [['Starter', 80000, without('branches', 'finance', 'audit', 'promotions', 'commissions', 'expenses', 'gst', 'reports')], ['Professional', 220000, without('audit')], ['Enterprise', 450000, PLAN_ALL]];

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL'); db.pragma('foreign_keys = ON'); db.pragma('synchronous = FULL'); db.pragma('busy_timeout = 5000');
  migrate(db);
  const cache = new Map(), prep = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
  const x = {
    raw: db, file,
    get: (sql, ...a) => prep(sql).get(...a), all: (sql, ...a) => prep(sql).all(...a), run: (sql, ...a) => prep(sql).run(...a),
    // Write transactions take the write lock first, so two tills can never both read the same stock.
    tx: (fn) => db.inTransaction ? fn() : db.transaction(fn).immediate(),
    insert(table, row) { const k = Object.keys(row); prep(`INSERT INTO ${table}(${k.join(',')}) VALUES(${k.map(c => '@' + c).join(',')})`).run(row); return row; },
    update(table, rid, row, key = 'id') { const k = Object.keys(row); if (k.length) prep(`UPDATE ${table} SET ${k.map(c => c + '=@' + c).join(',')} WHERE ${key}=@__id`).run({ ...row, __id: rid }); },
    next(bid, name) { return prep('INSERT INTO counters(business_id,name,value) VALUES(?,?,1) ON CONFLICT(business_id,name) DO UPDATE SET value=value+1 RETURNING value').get(bid, name).value; },
    newId: id, close: () => db.close()
  };
  return x;
}
function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY, at TEXT NOT NULL)');
  const dir = path.join(__dirname, 'migrations'), done = new Set(db.prepare('SELECT name FROM schema_migrations').all().map(r => r.name));
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    db.transaction(() => { db.exec(fs.readFileSync(path.join(dir, f), 'utf8')); db.prepare('INSERT INTO schema_migrations VALUES(?,?)').run(f, new Date().toISOString()); })();
  }
  const ins = db.prepare('INSERT OR IGNORE INTO plans(name,price_c,modules_json,sort) VALUES(?,?,?,?)');
  PLANS.forEach(([n, p, m], i) => ins.run(n, p, JSON.stringify(m), i));
}
module.exports = { openDb };
