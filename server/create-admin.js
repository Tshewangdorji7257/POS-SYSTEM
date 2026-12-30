// npm run admin     Creates a platform administrator, or sets a new password for one.
const path = require('path'), readline = require('readline'), C = require('./lib/core'), { openDb } = require('./db');
(async () => {
  let u = process.env.PLATFORM_USER, p = process.env.PLATFORM_PASSWORD;
  if (!u || !p) { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }), ask = q => new Promise(r => rl.question(q, r)); u = u || await ask('Username: '); p = p || await ask('Password (at least 12 characters): '); rl.close(); }
  if (p.length < 12) throw new Error('Use at least 12 characters.'); const db = openDb(process.env.POS_DB || path.join(__dirname, '..', 'server-data', 'pos.db')), h = await C.hashPassword(p);
  db.run('INSERT INTO platform_admins(id,username,password_hash,created_at) VALUES(?,?,?,?) ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash, failed_logins=0, locked_until=NULL', C.id('adm'), C.v.str(u, 'Username'), h, C.now()); console.log(`Platform administrator ${u} is ready.`); db.close();
})().catch(e => { console.error(e.message); process.exit(1); });
