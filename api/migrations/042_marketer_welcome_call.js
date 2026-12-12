// The welcome call: Smile ID verifies a CME's identity (light green badge); once the team has spoken to them,
// the console marks the call done and the badge turns deep green.
exports.up = async (knex) => { await knex.schema.alterTable('marketers', (t) => { t.datetime('called_at'); t.string('called_by', 36); }); };
exports.down = async (knex) => { await knex.schema.alterTable('marketers', (t) => { t.dropColumn('called_at'); t.dropColumn('called_by'); }); };
