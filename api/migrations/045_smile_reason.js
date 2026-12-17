// Smile ID's own reason for each result, kept apart from Tafiki's note (result_text), so the console can always show
// what Smile ID said for anyone it did not verify. Existing rows: from the saved Smile ID answer (members), or the
// result text when it was not written by Tafiki (CMEs, whose answer was not kept).
const OURS = /names? (do|does) not match|no account name|check is needed|does not show who/i;
const smileText = (b) => { if (!b) return null; const t = String(b.ResultText || b.result_text || (Array.isArray(b.reasons) ? b.reasons.join(', ') : b.reason) || '').trim(); return t ? t.slice(0, 250) : null; };
exports.smileText = smileText;
exports.up = async (knex) => {
  for (const t of ['kyc_checks', 'marketer_kyc_checks']) if (!(await knex.schema.hasColumn(t, 'smile_text'))) await knex.schema.alterTable(t, (x) => { x.string('smile_text', 255).nullable(); });
  for (const r of await knex('kyc_checks').whereNotNull('raw').select('id', 'raw')) { let b = null; try { b = typeof r.raw === 'string' ? JSON.parse(r.raw) : r.raw; } catch (e) {} const s = smileText(b); if (s) await knex('kyc_checks').where({ id: r.id }).update({ smile_text: s }); }
  for (const t of ['kyc_checks', 'marketer_kyc_checks']) for (const r of await knex(t).whereNull('smile_text').whereNotNull('result_text').select('id', 'result_text')) if (!OURS.test(r.result_text)) await knex(t).where({ id: r.id }).update({ smile_text: String(r.result_text).slice(0, 250) });
};
exports.down = async (knex) => { for (const t of ['kyc_checks', 'marketer_kyc_checks']) if (await knex.schema.hasColumn(t, 'smile_text')) await knex.schema.alterTable(t, (x) => { x.dropColumn('smile_text'); }); };
