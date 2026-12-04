// Retire placeholder mart accounts left behind when a package was handed to the mart manager's own account.
// Soft close only (status closed, deleted flag): no rows are removed and no email is sent. Accounts with a package,
// stock, cycles, sales or remittances are left alone.
exports.up = async (knex) => {
  const users = await knex('users').where({ role: 'retailer' }).whereNot({ status: 'closed' }).where('email', 'like', '%@marts.tafiki.invalid').select('id');
  for (const u of users) {
    let used = false;
    for (const t of ['packages', 'deliveries', 'store_cycles', 'sales_reports', 'remittances']) if (await knex(t).where({ store_user_id: u.id }).first()) { used = true; break; }
    if (!used) await knex('users').where({ id: u.id }).update({ status: 'closed', closed_at: new Date(), closed_reason: "Replaced by the mart manager's own account", closed_by: 'Tafiki', deleted: true, updated_at: new Date() });
  }
};
exports.down = async () => {};
