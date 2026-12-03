// Deletes ALL data: every table in the Tafiki database is dropped, so the next `npm run migrate`
// rebuilds an empty database. Used by scripts/go-live.sh after a backup has been saved.
// Refuses to run unless WIPE_CONFIRM=WIPE is set, so it can't be started by accident.
require('dotenv').config({ quiet: true });
const knex = require('knex');
const cfg = require('../knexfile');

if (process.env.WIPE_CONFIRM !== 'WIPE') {
  console.error('✖ Not wiping: set WIPE_CONFIRM=WIPE to confirm. Nothing was deleted.');
  process.exit(1);
}

(async () => {
  const db = knex(cfg);
  const sqlite = /sqlite/.test(cfg.client);
  let tables;
  if (sqlite) {
    tables = (await db.raw("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")).map((r) => r.name);
    await db.raw('PRAGMA foreign_keys = OFF');
  } else {
    const [rows] = await db.raw('SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()');
    tables = rows.map((r) => r.name || r.NAME || r.TABLE_NAME);
    await db.raw('SET FOREIGN_KEY_CHECKS = 0');
  }
  for (const t of tables) await db.schema.dropTableIfExists(t);
  if (!sqlite) await db.raw('SET FOREIGN_KEY_CHECKS = 1');
  await db.destroy();
  console.log(`✔ Wiped ${tables.length} tables. Run npm run migrate to rebuild an empty database.`);
})().catch((e) => { console.error('✖ Wipe failed: ' + e.message); process.exit(1); });
