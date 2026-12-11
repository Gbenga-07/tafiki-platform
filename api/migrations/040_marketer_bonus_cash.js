// A unit bonus taken as cash goes straight into the CME's wallet as its own line, beside their commission,
// so it shows in their history and is paid out with the next payout.
exports.up = async (knex) => {
  await knex.schema.alterTable('marketer_commissions', (t) => { t.string('kind', 12).notNullable().defaultTo('commission'); }); // commission | bonus
};
exports.down = async (knex) => { await knex.schema.alterTable('marketer_commissions', (t) => { t.dropColumn('kind'); }); };
