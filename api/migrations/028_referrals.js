// Referrals: every investor gets a personal link. When someone signs up through it and their first unit purchase is paid,
// the referrer earns a bonus (1.5% of the unit capital, never the membership fee) into their wallet. The bonus is locked
// until the first quarterly payout on that purchase, then it can be withdrawn.
exports.up = async (knex) => {
  const now3 = String(knex.client.config.client).startsWith('mysql') ? knex.fn.now(3) : knex.fn.now();
  await knex.schema.alterTable('users', (t) => {
    t.string('ref_code', 12).nullable().unique();
    t.string('referred_by', 36).nullable().index();
  });
  await knex.schema.createTable('referrals', (t) => {
    t.string('id', 36).primary();
    t.string('referrer_id', 36).notNullable().index();
    t.string('referred_id', 36).notNullable().unique();
    t.string('status', 12).notNullable(); // joined | locked | released
    t.string('holding_id', 36).nullable().index(); t.string('payment_id', 36).nullable();
    t.bigInteger('purchase').nullable(); t.bigInteger('bonus').nullable(); t.string('wallet_tx_id', 36).nullable();
    t.datetime('credited_at').nullable(); t.datetime('released_at').nullable();
    t.datetime('created_at', { precision: 3 }).notNullable().defaultTo(now3);
  });
};
exports.down = async (knex) => {
  await knex.schema.dropTableIfExists('referrals');
  await knex.schema.alterTable('users', (t) => { t.dropUnique(['ref_code']); t.dropIndex(['referred_by']); t.dropColumn('ref_code'); t.dropColumn('referred_by'); });
};
