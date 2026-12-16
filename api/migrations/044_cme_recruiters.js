// CME recruiters: a CME can invite another CME with a recruitment link (tafiki.com/cme/join/?r=<code>).
// The recruiter then earns an override on the sales of the CMEs they recruited (one level only), paid by FOODCORE
// and never taken from the recruited CME's own commission. Overrides are rows in marketer_commissions with kind
// 'override': units 0 and purchase 0 (so they never count as the recruiter's own sales or towards unit bonuses),
// base = the member's unit capital, via_marketer_id = the recruited CME whose member bought.
// One payment can now earn both the selling CME's commission and the recruiter's override, so the one-row-per-payment
// rule becomes one row per payment per CME.
exports.up = async (knex) => {
  await knex.schema.alterTable('marketers', (t) => { t.string('recruited_by', 36).nullable().index(); t.datetime('recruited_at', { precision: 3 }).nullable(); });
  await knex.schema.alterTable('marketer_commissions', (t) => { t.string('via_marketer_id', 36).nullable().index(); t.bigInteger('base').nullable(); });
  await knex.schema.alterTable('marketer_commissions', (t) => { t.dropUnique(['payment_id']); });
  await knex.schema.alterTable('marketer_commissions', (t) => { t.unique(['payment_id', 'marketer_id']); t.index(['payment_id']); });
};
exports.down = async (knex) => {
  await knex('marketer_commissions').where({ kind: 'override' }).del();
  await knex.schema.alterTable('marketer_commissions', (t) => { t.dropUnique(['payment_id', 'marketer_id']); t.dropIndex(['payment_id']); });
  await knex.schema.alterTable('marketer_commissions', (t) => { t.unique(['payment_id']); t.dropColumn('via_marketer_id'); t.dropColumn('base'); });
  await knex.schema.alterTable('marketers', (t) => { t.dropIndex(['recruited_by']); t.dropColumn('recruited_by'); t.dropColumn('recruited_at'); });
};
