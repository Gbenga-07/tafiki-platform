// A closed or deleted account frees its email for a new registration. The original address is kept in closed_email
// (shown in the console and restored on reactivation), and the email column gets a placeholder that never receives mail.
exports.up = async (knex) => {
  await knex.schema.alterTable('users', (t) => { t.string('closed_email', 190).nullable(); });
  const closed = await knex('users').where({ status: 'closed' }).whereNull('closed_email').select('id', 'email');
  for (const u of closed) await knex('users').where({ id: u.id }).update({ closed_email: u.email, email: `closed-${u.id}@closed.tafiki.invalid` });
};
exports.down = async (knex) => {
  const closed = await knex('users').whereNotNull('closed_email').select('id', 'closed_email');
  for (const u of closed) {
    const taken = await knex('users').where({ email: u.closed_email }).whereNot({ id: u.id }).first('id');
    if (!taken) await knex('users').where({ id: u.id }).update({ email: u.closed_email });
  }
  await knex.schema.alterTable('users', (t) => { t.dropColumn('closed_email'); });
};
