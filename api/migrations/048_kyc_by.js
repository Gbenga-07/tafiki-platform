// Who verified each person: 'smile' (Smile ID, automatic) or 'team' (approved by Tafiki). A new column only; nothing
// else is changed. People verified before this: Smile ID when it passed one of their checks, otherwise the team.
exports.up = async (knex) => {
  for (const t of ['users', 'marketers']) if (!(await knex.schema.hasColumn(t, 'kyc_by'))) await knex.schema.alterTable(t, (x) => { x.string('kyc_by', 10).nullable(); });
  const passed = new Set(await knex('kyc_checks').where({ status: 'verified' }).pluck('user_id'));
  for (const u of await knex('users').where({ kyc_status: 'verified' }).whereNull('kyc_by').select('id')) await knex('users').where({ id: u.id }).update({ kyc_by: passed.has(u.id) ? 'smile' : 'team' });
  const by = {}; for (const a of await knex('activity_log').where({ action: 'marketer.kyc_verified' }).orderBy('id').select('target_id', 'detail')) if (!by[a.target_id]) by[a.target_id] = /Tafiki team/.test(String(a.detail || '')) ? 'team' : 'smile';
  for (const m of await knex('marketers').where({ kyc_status: 'verified' }).whereNull('kyc_by').select('id')) await knex('marketers').where({ id: m.id }).update({ kyc_by: by[m.id] || 'smile' });
};
exports.down = async (knex) => { for (const t of ['users', 'marketers']) if (await knex.schema.hasColumn(t, 'kyc_by')) await knex.schema.alterTable(t, (x) => { x.dropColumn('kyc_by'); }); };
