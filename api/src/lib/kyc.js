// Identity verification with Smile ID (Hosted Web Integration): the server issues a web token,
// the member completes the check in Smile ID's secure widget, and Smile ID posts the result to our callback.
const smile = require('smile-identity-core');
const config = require('../config');
const { getDb } = require('../db');
const { uuid, now } = require('./util');
const { sendEmail } = require('./mailer');
const K = require('./emailkit');
const activity = require('./activity');
let tokenImpl = null; // tests can replace
const setTokenImpl = (f) => { tokenImpl = f; };
const env = () => ({ partnerId: process.env.SMILE_PARTNER_ID || '', apiKey: process.env.SMILE_API_KEY || '', server: process.env.SMILE_ENV === 'production' ? 1 : 0, callback: process.env.SMILE_CALLBACK_URL || `${config.apiUrl}/webhooks/smileid`, approved: (process.env.SMILE_APPROVED_CODES || '1012,1020,0810,1210').split(',').map((s) => s.trim()) });
// Nigerian ID types offered in Smile ID's screen (SMILE_ID_TYPES, comma separated; "all" = whatever the Smile ID account allows).
// NIN and BVN also show Smile ID's consent screen, which the ID authorities require.
const CONSENT = ['BVN', 'BVN_MFA', 'NIN', 'NIN_V2', 'NIN_SLIP', 'V_NIN'];
const idTypes = () => { const v = (process.env.SMILE_ID_TYPES || 'NIN_V2').trim(); return /^all$/i.test(v) ? [] : v.split(',').map((x) => x.trim().toUpperCase()).filter(Boolean); };
// Smile Links: when SMILE_LINK_URL holds a link made in the Smile ID portal, each member gets their own single-use copy of it
// (same ID types and checks) tied to their Tafiki account, so the result comes back to our callback and updates them.
// If Smile ID will not create the copy, the member is sent to the shared link and the console approves them by hand.
let linkImpl = null; const setLinkImpl = (f) => { linkImpl = f; };
// IDENTITY_CHECKS=off pauses Smile ID without touching the keys: members are verified by the Tafiki team in the console.
const paused = () => /^(off|0|false|paused|manual)$/i.test((process.env.IDENTITY_CHECKS || '').trim());
const linkUrl = () => (process.env.SMILE_LINK_URL || '').trim();
const linkCall = async (path, body) => {
  if (linkImpl) return linkImpl(path, body);
  const e = env(); const sig = new smile.Signature(e.partnerId, e.apiKey).generate_signature();
  const r = await fetch((e.server ? 'https://api.smileidentity.com' : 'https://testapi.smileidentity.com') + '/v1/smile_links' + path, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ partner_id: e.partnerId, signature: sig.signature, timestamp: sig.timestamp, ...body }), signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error('Smile ID link: ' + (j.error || j.message || r.status)); return j;
};
let linkTpl = null;
// What each member's own link asks for (SMILE_LINK_ID_TYPES, "TYPE:method" pairs). By default:
//   NIN          -> Biometric KYC: the member types the NIN and takes a selfie, matched to the NIMC photo. No card photo.
//   Bank account -> Enhanced KYC: the member gives the account number and bank. Smile ID has no Biometric KYC for bank accounts
//                   (there is no photo on file to match), so a bank-account result is checked by the Tafiki team, not approved automatically.
// Set SMILE_LINK_ID_TYPES=link to use exactly what the link in the Smile ID portal is set to.
const METHODS = ['biometric_kyc', 'enhanced_kyc', 'doc_verification', 'enhanced_document_verification'];
const linkIdTypes = () => { const v = (process.env.SMILE_LINK_ID_TYPES || 'NIN_V2:biometric_kyc,BANK_ACCOUNT:enhanced_kyc').trim(); if (/^(link|portal|template)$/i.test(v)) return null;
  const out = v.split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [t, m] = x.split(':').map((y) => y.trim()); return { country: 'NG', id_type: t.toUpperCase(), verification_method: METHODS.includes((m || '').toLowerCase()) ? m.toLowerCase() : 'biometric_kyc' }; });
  return out.length ? out : null; };
// ID types with no face match: their result never verifies a member on its own
const NO_FACE = ['BANK_ACCOUNT', 'PHONE_NUMBER'];
async function startLink(user) {
  const e = env(); const shared = linkUrl(); const ref = shared.replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop();
  const jobId = 'tf-' + uuid(); let link = shared; let own = false;
  try {
    if (!linkTpl || Date.now() - linkTpl.at > 600000) linkTpl = { at: Date.now(), v: await linkCall('/' + ref, {}) };
    const t = linkTpl.v || {};
    const base = (id_types) => ({ name: ('Tafiki ' + (user.coop_no || user.id)).slice(0, 60), id_types, callback_url: e.callback, company_name: t.company_name || 'Tafiki', data_privacy_policy_url: t.data_privacy_policy_url || config.appUrl + '/privacy', ...(t.logo_url ? { logo_url: t.logo_url } : {}),
      is_single_use: true, user_id: user.id, partner_params: { job_id: jobId, user_id: user.id }, redirect_url: config.appUrl + '/?kyc-done', expires_at: new Date(Date.now() + 48 * 3600e3).toISOString() });
    const want = linkIdTypes(); let made = null;
    // ask for our own ID options first; if Smile ID refuses them (a type not enabled on the account), fall back to the portal link's own
    if (want) { try { made = await linkCall('', base(want)); } catch (err) { console.error('smile link (own ID options refused, using the portal link settings)', err.message); } }
    if (!made || !made.link) made = await linkCall('', base(t.id_types));
    if (made && made.link) { link = made.link; own = true; }
  } catch (err) { console.error('smile link', err.message); }
  await getDb()('kyc_checks').insert({ id: uuid(), user_id: user.id, job_id: jobId, product: 'smile_link', status: 'pending' });
  return { link, jobId, personal: own, environment: e.server ? 'live' : 'sandbox' };
}
async function start(user, product = 'biometric_kyc', idType) {
  const e = env();
  if (paused()) throw Object.assign(new Error('Our team verifies your identity for now. You do not need to do anything.'), { status: 503 });
  if (!e.partnerId || !e.apiKey) throw Object.assign(new Error('Identity verification is not configured yet. Add the Smile ID keys to .env.'), { status: 503 });
  if (linkUrl()) return startLink(user);
  const jobId = 'tf-' + uuid();
  const tok = tokenImpl ? await tokenImpl({ user_id: user.id, job_id: jobId, product }) : await new smile.WebApi(e.partnerId, e.callback, e.apiKey, e.server).get_web_token({ user_id: user.id, job_id: jobId, product, callback_url: e.callback });
  await getDb()('kyc_checks').insert({ id: uuid(), user_id: user.id, job_id: jobId, product, id_type: idType || null, status: 'pending' });
  return { token: tok.token, partnerId: e.partnerId, jobId, product, environment: e.server ? 'live' : 'sandbox', callbackUrl: e.callback, idTypes: idTypes(), consentTypes: idTypes().filter((t) => CONSENT.includes(t)) };
}
function validCallback(body) {
  const e = env(); if (!e.apiKey || !body || !body.signature || !body.timestamp) return false;
  try { return new smile.Signature(e.partnerId, e.apiKey).confirm_signature(body.timestamp, body.signature); } catch { return false; }
}
// Approved result codes verify the member automatically; anything else goes to manual review. Never auto-rejects.

// "Your account is verified" email, after an automatic Smile ID check or a manual check by the Tafiki team
// certs: stakes confirmed by this verification. Their Certificates of Stake ride along in this email, and so do the
// bank details of any transfer the member still has to make, so the identity result is one email, not three.
async function sendVerified(u, by, certs = []) {
  const smileId = by === 'Smile ID';
  const retailer = u.role === 'retailer';
  const U = require('./units'); const db = getDb();
  const certData = []; const certBlocks = [];
  for (const h of certs) { certData.push(await U.certificateData(h, u, h.cert_no)); certBlocks.push(await U.certificateBlock(h, u, h.cert_no)); }
  const owed = [];
  if (!retailer) {
    const open = await db('holdings').where({ user_id: u.id, status: 'unpaid', payment_verified: false, method: 'transfer' });
    for (const h of open) { const p = await db('payments').where({ holding_id: h.id, provider: 'transfer', status: 'initialized' }).orderBy('created_at', 'desc').first(); if (p && p.asset !== 'usdt') owed.push({ h, p }); } // USDT payers already have their wallet details by email
  }
  const escrow = owed.length ? await require('./settings').getSetting('escrow') : null;
  const owedBlocks = owed.length ? [{ type: 'kv', title: 'Bank transfer still to make', rows: [['Bank', escrow.bank], ['Account name', escrow.accountName], ['Account number', escrow.accountNumber],
    ...owed.flatMap(({ h, p }) => [['Stake ' + h.ref, `${K.units(h.units)} · ${K.N(p.amount)}`], ['Narration / reference', p.reference], ['Held until', h.reserved_until ? K.when(h.reserved_until) : '']])].filter((r) => r[1]) },
    { type: 'note', tone: 'warn', title: 'Pay only into this escrow account', text: "Use the reference exactly so we can match your transfer, then tap **I've sent the transfer** on your dashboard." }] : [];
  const subject = certs.length ? `Your Tafiki account is verified: Certificate of Stake attached` : owed.length ? 'Your Tafiki account is verified: complete your bank transfer' : 'Your Tafiki account is verified';
  return sendEmail({ to: u.email, name: u.name.split(' ')[0], category: 'account', ref: u.id, subject, title: 'Your account is verified',
    extraBlocks: [...certBlocks, ...owedBlocks], ...(certData.length ? { fullName: u.name, certificates: certData } : {}),
    lead: smileId ? 'Smile ID has **confirmed your identity**, so your Tafiki account is now fully verified.' : 'Our team has **checked and verified your identity**, so your Tafiki account is now fully verified.',
    blocks: [{ type: 'kv', title: 'Verification', rows: [['Name', retailer ? (u.shop || u.name) : u.name], ['Membership number', u.coop_no || ''], ['Checked by', smileId ? 'Smile ID (automatic)' : 'Tafiki team (manual review)'], ['Result', 'Verified'], ['Verified on', K.when()]].filter((r) => r[1]) }],
    next: retailer ? ['Your mart portal is fully open: deliveries, sales and remittances.', 'Tafiki emails you when a package is assigned to your mart.']
      : [...(certs.length ? [`Your paid units are now confirmed. Your **Certificate${certs.length > 1 ? 's' : ''} of Stake** ${certs.length > 1 ? 'are' : 'is'} attached to this email.`] : []),
        ...(owed.length ? [`**Your next step:** transfer ${owed.map(({ p }) => K.N(p.amount)).join(' and ')} to the escrow account below, using the reference as the narration.`] : ['**Your next step:** log in to your Tafiki account and buy units from the available FOODCORE Mart packages.']), 'You can now withdraw from your wallet to your bank account.', 'You can take part in every member offer from your dashboard.'],
    cta: retailer ? { label: 'Open my mart portal', url: K.link('login') } : certs.length ? { label: 'Download my certificate', url: K.link('me-slots') } : owed.length ? { label: 'Open my stake', url: K.link('me-slots') } : { label: 'Log in and buy units', url: K.link('login') } });
}
async function handleResult(body) {
  const db = getDb(); const e = env();
  // Smile ID's newer (v3) results use lower-case names and a status word instead of a result code: both shapes are read
  const pp = body.PartnerParams || body.partner_params || {}; const jobId = pp.job_id || body.job_id; if (!pp.user_id && body.user_id) pp.user_id = body.user_id;
  let chk = jobId ? await db('kyc_checks').where({ job_id: jobId }).first() : null;
  // a Smile Link job carries Smile ID's own job id: match it to the member's open link check by their user id
  if (!chk && pp.user_id) chk = await db('kyc_checks').where({ user_id: pp.user_id, product: 'smile_link' }).whereIn('status', ['pending', 'review']).orderBy('created_at', 'desc').first();
  if (!chk || chk.status === 'verified') return chk;
  const status = String(body.status || '').toLowerCase(); const code = String(body.ResultCode || body.result_code || (status ? status : '')); const idType = String(body.IDType || body.id_type || (body.id_info && body.id_info.id_type) || '').toUpperCase();
  // a bank-account (or phone) check has no selfie match, so it goes to the team even when the number is confirmed
  const ok = (e.approved.includes(code) || (!body.ResultCode && status === 'clear')) && !NO_FACE.includes(idType);
  await db('kyc_checks').where({ id: chk.id }).update({ status: ok ? 'verified' : 'review', smile_job_id: body.SmileJobID || body.smile_job_id || null, result_code: code, result_text: String(body.ResultText || body.result_text || (Array.isArray(body.reasons) ? body.reasons.join(', ') : body.reason) || '').slice(0, 160), confidence: Number.isFinite(+body.ConfidenceValue) ? Math.round(+body.ConfidenceValue) : null, actions: JSON.stringify(body.Actions || {}), raw: JSON.stringify(body).slice(0, 60000), completed_at: now(), id_type: (body.IDType || chk.id_type || null) });
  const u = await db('users').where({ id: chk.user_id }).first();
  if (ok && u.kyc_status !== 'verified') {
    await db('users').where({ id: u.id }).update({ kyc_status: 'verified', updated_at: new Date() });
    await activity.log({ type: 'system' }, 'kyc.verified', { type: 'user', id: u.id }, { provider: 'Smile ID', code });
    const certs = await require('./units').onKycVerified(u.id, { type: 'system' }, { quiet: true });
    await sendVerified(u, 'Smile ID', certs);
  } else if (!ok) {
    await activity.log({ type: 'system' }, 'kyc.review', { type: 'user', id: u.id }, { provider: 'Smile ID', code, text: body.ResultText });
    const told = await db('emails').where({ to_email: u.email, subject: 'We are reviewing your identity check' }).first('id');
    if (!told) await sendEmail({ inAppOnly: true, to: u.email, name: u.name.split(' ')[0], category: 'account', ref: u.id, subject: 'We are reviewing your identity check', title: 'Your identity check is being reviewed',
      lead: 'Smile ID could not confirm every detail automatically, so our team is **reviewing your check** by hand. This usually takes one working day.',
      blocks: [{ type: 'kv', title: 'Identity check', rows: [['Name', u.name], ['Checked by', 'Smile ID'], ['Result', 'Manual review'], ['Submitted', K.when()]] },
        { type: 'note', tone: 'info', text: 'Common reasons: a name spelt differently on your ID, a blurred photo, or poor lighting in the selfie. You do not need to do anything yet.' }],
      next: ['Our team checks your details against your ID.', 'We email you as soon as it is done, with next steps if anything is needed.'] });
  }
  return db('kyc_checks').where({ id: chk.id }).first();
}
module.exports = { paused, sendVerified, start, validCallback, handleResult, setTokenImpl, setLinkImpl };
