// Where a new member came from (an advert link, a campaign, a CME's link or a plain visit), kept for the console.
exports.up = async (knex) => { if (!(await knex.schema.hasColumn('users', 'signup_source'))) await knex.schema.alterTable('users', (t) => { t.string('signup_source', 400).nullable(); }); };
exports.down = async (knex) => { if (await knex.schema.hasColumn('users', 'signup_source')) await knex.schema.alterTable('users', (t) => { t.dropColumn('signup_source'); }); };
