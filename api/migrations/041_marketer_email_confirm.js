// CMEs now confirm their email as members do: the link in the sign-up email confirms the address and signs them in.
// CMEs who applied before this never had a link to tap, so they are treated as confirmed and nobody is locked out.
exports.up = async (knex) => { await knex('marketers').where({ email_verified: false }).update({ email_verified: true }); };
exports.down = async () => {};
