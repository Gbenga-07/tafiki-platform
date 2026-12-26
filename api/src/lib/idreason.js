// Why someone is not verified: Smile ID's own reason (smile_text), and Tafiki's note when our rules held a result
// (for example, names that do not match). Used by the console under every unverified member's and CME's name.
const { getDb } = require('../db');
const shape = (c) => {
  if (!c) return { state: 'none', said: 'Has not taken the Smile ID check yet', smile: null, ours: null, code: null, at: null };
  if (c.status === 'pending' && !c.result_code) return { state: 'pending', said: 'Started the Smile ID check; Smile ID has not sent a result yet', smile: null, ours: null, code: null, at: c.created_at };
  const smile = c.smile_text || null; const ours = c.result_text && c.result_text !== c.smile_text ? c.result_text : null;
  return { state: c.status, said: null, smile, ours, code: c.result_code || null, idType: c.id_type || null, at: c.completed_at || c.created_at };
};
// latest identity check for each id: kind 'user' (members) or 'marketer' (CMEs)
async function latest(kind, ids) {
  ids = [...new Set((ids || []).filter(Boolean))]; if (!ids.length) return {};
  const t = kind === 'marketer' ? 'marketer_kyc_checks' : 'kyc_checks', col = kind === 'marketer' ? 'marketer_id' : 'user_id';
  const out = {};
  for (let i = 0; i < ids.length; i += 500) {
    const rows = await getDb()(t).whereIn(col, ids.slice(i, i + 500)).orderBy('created_at', 'asc').select(col, 'status', 'id_type', 'result_code', 'result_text', 'smile_text', 'created_at', 'completed_at');
    for (const r of rows) out[r[col]] = r; // the last one wins
  }
  return out;
}
async function reasons(kind, ids) { const L = await latest(kind, ids); return Object.fromEntries([...new Set(ids)].filter(Boolean).map((id) => [id, shape(L[id])])); }
module.exports = { reasons, shape };
