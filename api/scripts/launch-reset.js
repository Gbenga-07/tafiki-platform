// Launch reset: deletes ALL data and rebuilds an empty database, keeping only the Super Admin account(s) exactly as
// they are (same email, password and name), so the owner signs in with the details he already uses.
// Everything else goes: members, CMEs, stakes, payments, wallets, marts, deliveries, the admin team, messages and
// console settings (which return to their defaults). Run `npm run backup` first.
// Refuses to run unless WIPE_CONFIRM=WIPE is set, and stops before deleting anything if no active Super Admin is found.
require('dotenv').config({ quiet: true });
const fs = require('fs'); const path = require('path'); const os = require('os');
const knex = require('knex');
const cfg = require('../knexfile');

if (process.env.WIPE_CONFIRM !== 'WIPE') { console.error('✖ Not wiping: set WIPE_CONFIRM=WIPE to confirm. Nothing was deleted.'); process.exit(1); }

(async () => {
  const db = knex(cfg); const sqlite = /sqlite/.test(cfg.client);
  // 1. keep the Super Admin(s), in memory and in a private file beside the backups
  const keep = await db('admins').where({ role: 'Super Admin', status: 'active' }).select('*');
  if (!keep.length) { await db.destroy(); console.error('✖ No active Super Admin found, so nothing was deleted. Create one first: npm run create-admin'); process.exit(1); }
  const dir = path.join(os.homedir(), 'tafiki-backups'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const keepFile = path.join(dir, `super-admin-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`);
  fs.writeFileSync(keepFile, JSON.stringify(keep), { mode: 0o600 });
  const before = {}; for (const t of ['users', 'marketers', 'holdings', 'payments', 'packages', 'admins']) { try { before[t] = Number((await db(t).count({ n: '*' }).first()).n); } catch (e) { before[t] = '-'; } }
  console.log('  Before: ' + Object.entries(before).map(([k, v]) => `${k} ${v}`).join(', '));
  // 2. drop every table
  let tables;
  if (sqlite) { tables = (await db.raw("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")).map((r) => r.name); await db.raw('PRAGMA foreign_keys = OFF'); }
  else { const [rows] = await db.raw('SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()'); tables = rows.map((r) => r.name || r.NAME || r.TABLE_NAME); await db.raw('SET FOREIGN_KEY_CHECKS = 0'); }
  for (const t of tables) await db.schema.dropTableIfExists(t);
  if (!sqlite) await db.raw('SET FOREIGN_KEY_CHECKS = 1');
  console.log(`✔ Deleted all data (${tables.length} tables).`);
  // 3. rebuild the empty tables and put the Super Admin(s) back unchanged
  await db.migrate.latest({ directory: path.join(__dirname, '..', 'migrations') });
  const cols = Object.keys(await db('admins').columnInfo());
  for (const a of keep) { const row = {}; for (const c of cols) if (a[c] !== undefined) row[c] = a[c]; row.must_change = false; row.status = 'active'; await db('admins').insert(row); }
  const back = await db('admins').select('email', 'role');
  const after = {}; for (const t of ['users', 'marketers', 'holdings', 'payments', 'packages', 'admins']) after[t] = Number((await db(t).count({ n: '*' }).first()).n);
  await db.destroy();
  console.log('✔ Empty database rebuilt. Kept: ' + back.map((a) => `${a.email} (${a.role})`).join(', ') + ' with the same password.');
  console.log('  After:  ' + Object.entries(after).map(([k, v]) => `${k} ${v}`).join(', '));
})().catch((e) => { console.error('✖ Reset failed: ' + e.message + '. Restore with the backup in ~/tafiki-backups if needed.'); process.exit(1); });
