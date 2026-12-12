// A closed CME account lets go of its email and its code, so the same person can apply again with them.
// What it had is kept in closed_email and closed_code (for the record, and to give them back if the account is reopened).
// Accounts already closed before this are released the same way.
const crypto = require('crypto');
const spare = () => 'ZZ' + crypto.randomBytes(8).toString('hex').toUpperCase().slice(0, 10);
exports.up = async (knex) => {
  await knex.schema.alterTable('marketers', (t) => { t.string('closed_email', 190); t.string('closed_code', 12); });
  const rows = await knex('marketers').where({ status: 'closed' }).select('id', 'email', 'code');
  for (const m of rows) await knex('marketers').where({ id: m.id }).update({ closed_email: m.email, closed_code: m.code, email: `closed-${m.id}@closed.invalid`, code: spare() });
};
exports.down = async (knex) => {
  const rows = await knex('marketers').whereNotNull('closed_email').select('id', 'closed_email', 'closed_code');
  for (const m of rows) { try { await knex('marketers').where({ id: m.id }).update({ email: m.closed_email, code: m.closed_code }); } catch (e) { /* taken since: left as it is */ } }
  await knex.schema.alterTable('marketers', (t) => { t.dropColumn('closed_email'); t.dropColumn('closed_code'); });
};
