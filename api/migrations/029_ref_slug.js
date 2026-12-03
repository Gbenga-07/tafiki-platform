// Referral links read as tafiki.com/surname.initial (for example tafiki.com/okafor.a). The slug is made the first time a
// member opens Refer and earn; members with the same surname and initial get a number (okafor.a2). Older ?ref=CODE links keep working.
exports.up = async (knex) => { await knex.schema.alterTable('users', (t) => { t.string('ref_slug', 60).nullable().unique(); }); };
exports.down = async (knex) => { await knex.schema.alterTable('users', (t) => { t.dropUnique(['ref_slug']); t.dropColumn('ref_slug'); }); };
