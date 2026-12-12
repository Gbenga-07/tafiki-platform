// Account-name lookup for the CME forms: the person picks a bank and types the 10-digit account number,
// and Smile ID (Enhanced KYC, id_type BANK_ACCOUNT) tells us the name on the account. Nothing is shown from Smile ID.
// It confirms the account name only; it does not verify the person. That stays with the identity check.
// Every lookup is charged by Smile ID and the apply form is public, so: only banks Smile ID lists, answers are
// remembered for a day, each visitor gets a few tries, and there is a daily ceiling (BANK_LOOKUPS_PER_DAY, default 300).
// BANK_LOOKUP=off switches it off; the name is then typed by hand as before.
const smile = require('smile-identity-core');
const { uuid } = require('./util');
// CBN bank codes, by the names in the portal's bank list. A bank that is not here is typed by hand.
const CODES = { 'Access Bank': '044', 'Citibank Nigeria': '023', 'Ecobank Nigeria': '050', 'FCMB': '214', 'Fidelity Bank': '070', 'First Bank of Nigeria': '011', 'Globus Bank': '103', 'GTBank': '058',
  'Jaiz Bank': '301', 'Keystone Bank': '082', 'Lotus Bank': '303', 'Parallex Bank': '104', 'Polaris Bank': '076', 'PremiumTrust Bank': '105', 'Providus Bank': '101', 'Stanbic IBTC Bank': '221',
  'Standard Chartered Bank': '068', 'Sterling Bank': '232', 'SunTrust Bank': '100', 'TAJBank': '302', 'Titan Trust Bank': '102', 'Union Bank of Nigeria': '032', 'United Bank for Africa (UBA)': '033',
  'Unity Bank': '215', 'Wema Bank': '035', 'Zenith Bank': '057' };
const off = () => /^(off|0|false|no)$/i.test((process.env.BANK_LOOKUP || '').trim()) || /^(off|0|false|paused|manual)$/i.test((process.env.IDENTITY_CHECKS || '').trim());
const on = () => !off() && !!process.env.SMILE_PARTNER_ID && !!process.env.SMILE_API_KEY;
const cap = () => Math.max(0, Number(process.env.BANK_LOOKUPS_PER_DAY || 300) || 0);
let impl = null; const setImpl = (f) => { impl = f; }; // tests can replace
const cache = new Map(); let day = ''; let used = 0;
const reset = () => { cache.clear(); day = ''; used = 0; };
const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 120);
const nameOf = (j) => tidy(j.FullName || j.full_name || [j.FirstName, j.OtherName, j.LastName].filter(Boolean).join(' '));
const OK = ['1012', '1020', '1021'];
async function ask(code, account) {
  if (impl) return impl({ bank_code: code, id_number: account });
  const api = new smile.IDApi(process.env.SMILE_PARTNER_ID, process.env.SMILE_API_KEY, process.env.SMILE_ENV === 'production' ? 1 : 0);
  return api.submit_job({ user_id: 'bank-' + uuid(), job_id: 'tfb-' + uuid(), job_type: 5 }, { country: 'NG', id_type: 'BANK_ACCOUNT', id_number: account, bank_code: code });
}
// -> { name } when Smile ID confirms it, otherwise { name: null, why } and the person types the name
async function resolve(bank, account) {
  bank = String(bank || '').trim(); account = String(account || '').trim();
  if (!/^\d{10}$/.test(account)) return { name: null, why: 'account' };
  const code = CODES[bank]; if (!code) return { name: null, why: 'bank' };
  if (!on()) return { name: null, why: 'off' };
  const key = code + ':' + account; const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 24 * 3600e3) return { name: hit.name, why: hit.name ? undefined : 'notfound' };
  const today = new Date().toISOString().slice(0, 10); if (today !== day) { day = today; used = 0; }
  if (used >= cap()) return { name: null, why: 'busy' };
  used++;
  try {
    const j = (await ask(code, account)) || {}; const name = nameOf(j); const good = !!name && OK.includes(String(j.ResultCode || ''));
    if (!good) console.error('bank lookup: no name', String(j.ResultCode || ''), String(j.ResultText || '').slice(0, 120));
    // a clear "not found" is remembered too, so the same wrong number is not paid for twice
    if (good || String(j.ResultCode || '') === '1013') cache.set(key, { at: Date.now(), name: good ? name : null });
    if (cache.size > 5000) cache.delete(cache.keys().next().value);
    return good ? { name } : { name: null, why: 'notfound' };
  } catch (err) {
    const d = (err.response && err.response.data) || {}; console.error('bank lookup failed', String(d.code || ''), String(d.error || err.message || '').slice(0, 160));
    return { name: null, why: 'failed' };
  }
}
// the name Smile ID gave for this account today, if any: what is saved is that name, not what the browser sent
const confirmed = (bank, account) => { const code = CODES[String(bank || '').trim()]; const hit = code && cache.get(code + ':' + String(account || '').trim()); return hit && hit.name && Date.now() - hit.at < 24 * 3600e3 ? hit.name : null; };
module.exports = { resolve, confirmed, on, setImpl, reset, CODES };
