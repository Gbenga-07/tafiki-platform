// When a new package opens for funding, every member is emailed once. This records that it was done,
// so resuming or restoring a package later never sends the announcement a second time.
exports.up = async (knex) => { await knex.schema.alterTable('packages', (t) => { t.datetime('announced_at').nullable(); t.integer('announced_to').nullable(); }); };
exports.down = async (knex) => { await knex.schema.alterTable('packages', (t) => { t.dropColumn('announced_at'); t.dropColumn('announced_to'); }); };
