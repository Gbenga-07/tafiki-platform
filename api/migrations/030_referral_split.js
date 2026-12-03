// Referral bonuses are paid half at once (withdrawable) and half at the first payout on the referred purchase.
// paid_now records the half credited straight away; bonuses credited before this change were fully locked (paid_now 0).
exports.up = async (knex) => { await knex.schema.alterTable('referrals', (t) => { t.bigInteger('paid_now').notNullable().defaultTo(0); t.string('now_tx_id', 36).nullable(); }); };
exports.down = async (knex) => { await knex.schema.alterTable('referrals', (t) => { t.dropColumn('paid_now'); t.dropColumn('now_tx_id'); }); };
