// npm run restore -- <backup file>     Stop the server first.
const fs = require('fs'), path = require('path'), Database = require('better-sqlite3'), { check } = require('./backup');
const from = process.argv[2], to = process.env.POS_DB || path.join(__dirname, '..', 'server-data', 'pos.db');
if (!from || !fs.existsSync(from)) { console.error('Give the backup file to restore: npm run restore -- server-data/backups/<file>.db'); process.exit(1); }
check(from);
if (fs.existsSync(to)) {
  try { const d = new Database(to, { timeout: 500 }); d.pragma('locking_mode = EXCLUSIVE'); d.exec('BEGIN EXCLUSIVE; COMMIT'); d.pragma('wal_checkpoint(TRUNCATE)'); d.close(); } catch (e) { console.error('The database is in use. Stop the server, then try again.'); process.exit(1); }
  const old = to.replace(/\.db$/, '') + `-before-restore-${Date.now()}.db`; fs.renameSync(to, old); for (const x of ['-wal', '-shm']) if (fs.existsSync(to + x)) fs.unlinkSync(to + x); console.log('The current database was kept as ' + old);
}
fs.copyFileSync(from, to); check(to); console.log('Restored ' + from);
