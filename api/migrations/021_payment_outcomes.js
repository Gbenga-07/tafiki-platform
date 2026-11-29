// Records why a payment did not go through, for the console's "Rejected and Failed Payments" record:
// who or what closed it (Finance in the console, Flutterwave/Paystack, an expired reservation, a 24-hour release, a checkout
// that could not start), when, by whom and the reason. Existing rejected and failed payments are filled in from their stakes.
exports.up = async (knex) => {
  await knex.schema.alterTable('payments', (t) => {
    t.string('closed_source', 16); // console | flutterwave | paystack | expired | released | checkout
    t.string('closed_reason', 200);
    t.string('closed_by_name', 120);
    t.datetime('closed_at', { precision: 3 });
  });
  const rows = await knex('payments as y').leftJoin('holdings as h', 'h.id', 'y.holding_id').whereIn('y.status', ['rejected', 'failed'])
    .select('y.id', 'y.status', 'y.provider', 'y.created_at', 'y.verified_at', 'h.cancel_reason');
  for (const r of rows) {
    const reason = r.cancel_reason || (r.status === 'rejected' ? 'Transfer not found in the escrow account' : 'Payment did not go through');
    const source = r.status === 'rejected' ? 'console' : /expired/i.test(reason) ? 'expired' : /not confirmed within/i.test(reason) ? 'released' : ['flutterwave', 'paystack'].includes(r.provider) ? r.provider : 'expired';
    await knex('payments').where({ id: r.id }).update({ closed_source: source, closed_reason: String(reason).slice(0, 200), closed_at: r.verified_at || r.created_at });
  }
};
exports.down = async (knex) => {
  await knex.schema.alterTable('payments', (t) => { t.dropColumn('closed_source'); t.dropColumn('closed_reason'); t.dropColumn('closed_by_name'); t.dropColumn('closed_at'); });
};
