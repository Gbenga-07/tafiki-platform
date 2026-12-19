// npm run backup: saves a full copy of the database to ~/tafiki-backups/ before an update.
// Reads the database login from api/.env and hands the password to mysqldump privately (never printed or typed).
require('dotenv').config({ quiet: true });
const { spawn } = require('child_process');
const fs = require('fs'); const path = require('path'); const os = require('os');
const client = process.env.DB_CLIENT || 'mysql2';
const dir = process.env.BACKUP_HOME || path.join(os.homedir(), 'tafiki-backups'); // the test site sets BACKUP_HOME to its own folder fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
if (!/mysql/.test(client)) { // SQLite: copy the file
  const src = path.resolve(__dirname, '..', process.env.DB_FILE || './data/tafiki.sqlite'); const out = path.join(dir, `tafiki-${stamp}.sqlite`);
  fs.copyFileSync(src, out); fs.chmodSync(out, 0o600); console.log('✔ Backup saved: ' + out); process.exit(0);
}
const out = path.join(dir, `tafiki-${stamp}.sql`);
const file = fs.openSync(out, 'w', 0o600);
const args = ['--single-transaction', '--no-tablespaces', '-h', process.env.DB_HOST || '127.0.0.1', '-P', String(process.env.DB_PORT || 3306), '-u', process.env.DB_USER || 'tafiki', process.env.DB_NAME || 'tafiki'];
const p = spawn('mysqldump', args, { env: { ...process.env, MYSQL_PWD: process.env.DB_PASSWORD || '' }, stdio: ['ignore', file, 'pipe'] });
let err = ''; p.stderr.on('data', (d) => { err += d; });
p.on('error', (e) => { console.error('✖ Could not run mysqldump: ' + e.message + '. Install it with: sudo apt install mariadb-client'); process.exit(1); });
p.on('close', (code) => {
  fs.closeSync(file);
  const size = fs.statSync(out).size;
  if (code !== 0 || size < 100) { try { fs.unlinkSync(out); } catch (e) {} console.error('✖ Backup failed: ' + err.replace(/password[^\n]*/gi, '').trim()); process.exit(1); }
  console.log(`✔ Backup saved: ${out} (${Math.round(size / 1024)} KB)`);
});
