const fs = require('fs'), path = require('path'), Database = require('better-sqlite3');
const KEEP = 28, dirOf = (file) => process.env.POS_BACKUPS || path.join(path.dirname(file), 'backups');
const check = (file) => { const d = new Database(file, { readonly: true, fileMustExist: true }); try { const r = d.pragma('integrity_check', { simple: true }); if (r !== 'ok') throw new Error('The copy is damaged: ' + r); d.prepare('SELECT COUNT(*) FROM schema_migrations').get(); } finally { d.close(); } };
async function backup(db, dir = dirOf(db.file)) {
  fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, `pos-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  await db.raw.backup(f); check(f);
  fs.readdirSync(dir).filter(n => /^pos-.*\.db$/.test(n)).sort().slice(0, -KEEP).forEach(n => fs.unlinkSync(path.join(dir, n))); return f;
}
module.exports = { backup, check, dirOf };
if (require.main === module) { const { openDb } = require('./db'), db = openDb(process.env.POS_DB || path.join(__dirname, '..', 'server-data', 'pos.db')); backup(db).then(f => { console.log('Saved and checked: ' + f); db.close(); }); }
