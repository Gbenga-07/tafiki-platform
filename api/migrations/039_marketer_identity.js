// CMEs verify their identity with Smile ID, the same check members use (NIN and selfie through the Smile Link).
// Their checks sit in their own table so the members' records are untouched.
exports.up = async (knex) => {
  const now3 = String(knex.client.config.client).startsWith('mysql') ? knex.fn.now(3) : knex.fn.now();
  await knex.schema.alterTable('marketers', (t) => { t.string('kyc_status', 16).notNullable().defaultTo('none'); }); // none | pending | review | verified
  await knex.schema.createTable('marketer_kyc_checks', (t) => {
    t.string('id', 36).primary();
    t.string('marketer_id', 36).notNullable().index();
    t.string('job_id', 60).notNullable().unique();
    t.string('smile_job_id', 60); t.string('id_type', 30);
    t.string('status', 16).notNullable().defaultTo('pending'); // pending | review | verified
    t.string('result_code', 20); t.string('result_text', 160);
    t.datetime('completed_at');
    t.datetime('created_at', { precision: 3 }).notNullable().defaultTo(now3);
  });
};
exports.down = async (knex) => { await knex.schema.dropTableIfExists('marketer_kyc_checks'); await knex.schema.alterTable('marketers', (t) => { t.dropColumn('kyc_status'); }); };
