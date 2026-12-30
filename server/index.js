const path = require('path'), { openDb } = require('./db'), { createApp } = require('./app'), { backup } = require('./backup');
const FILE = process.env.POS_DB || path.join(__dirname, '..', 'server-data', 'pos.db'), PORT = Number(process.env.PORT) || 4000, HOST = process.env.HOST || '127.0.0.1';
const db = openDb(FILE);
const app = createApp(db, { secure: process.env.POS_HTTPS === '1', trustProxy: process.env.POS_PROXY === '1' });
const server = app.listen(PORT, HOST, () => {
  console.log(`POS is running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}\nDatabase: ${FILE}`);
  if (!db.get('SELECT 1 FROM platform_admins')) console.log('No platform administrator yet. Create one with: npm run admin');
});
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Start with another one, for example PORT=${PORT + 1}.` : e); process.exit(1); });
// A checked copy of the database when the server starts and every 6 hours; the newest 28 are kept.
const copy = () => backup(db).catch(e => console.error('Backup failed:', e.message));
copy(); const timer = setInterval(copy, 6 * 3600e3); timer.unref();
const stop = () => { clearInterval(timer); server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
