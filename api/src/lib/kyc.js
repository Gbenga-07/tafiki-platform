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
//   Bank account -> Enhanced KYC: the member gives the account number and bank, and Smile ID returns the name on the account.
//                   The owner's choice (Dec 2026): members and CMEs may pick either; a bank account Smile ID approves verifies them
//                   when at least two of their names match the name on the account.
// Set SMILE_LINK_ID_TYPES=link to use exactly what the link in the Smile ID portal is set to.
const METHODS = ['biometric_kyc', 'enhanced_kyc', 'doc_verification', 'enhanced_document_verification'];
const linkIdTypes = () => { const v = (process.env.SMILE_LINK_ID_TYPES || 'NIN_V2:biometric_kyc,BANK_ACCOUNT:enhanced_kyc').trim(); if (/^(link|portal|template)$/i.test(v)) return null;
  const out = v.split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [t, m] = x.split(':').map((y) => y.trim()); return { country: 'NG', id_type: t.toUpperCase(), verification_method: METHODS.includes((m || '').toLowerCase()) ? m.toLowerCase() : 'biometric_kyc' }; });
  // the owner's rule (Dec 2026): NIN with a selfie, or a bank account; a phone number proves nothing about who someone is and is not offered
  const kept = out.filter((x) => !NOT_OFFERED.includes(x.id_type)); return kept.length ? kept : out.length ? out : null; };
// ID types never offered, and whose result never verifies anyone: a phone number names no one
const NOT_OFFERED = ['PHONE_NUMBER'];
const faceOnly = (types) => { const f = (types || []).filter((x) => !NOT_OFFERED.includes(String(x.id_type || '').toUpperCase())); return f.length ? f : types; };
async function startLink(user, only, as) {
  const e = env(); const shared = linkUrl(); const ref = shared.replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop();
  const jobId = 'tf-' + uuid(); let link = shared; let own = false;
  try {
    if (!linkTpl || Date.now() - linkTpl.at > 600000) linkTpl = { at: Date.now(), v: await linkCall('/' + ref, {}) };
    const t = linkTpl.v || {};
    // the logo on Smile ID's page: the full Tafiki logo (SMILE_LOGO_URL, or /img/smile-logo.png on the website)
    const ourLogo = (process.env.SMILE_LOGO_URL || (/^https:\/\//.test(config.appUrl) ? config.appUrl + '/img/smile-logo.png' : '')).trim(); let logo = ourLogo || t.logo_url;
    const base = (id_types) => ({ name: ('Tafiki ' + ((as && as.label) || user.coop_no || user.id)).slice(0, 60), id_types, callback_url: e.callback, company_name: t.company_name || 'Tafiki', data_privacy_policy_url: t.data_privacy_policy_url || config.appUrl + '/privacy', ...(logo ? { logo_url: logo } : {}),
      is_single_use: true, user_id: user.id, partner_params: { job_id: jobId, user_id: user.id }, redirect_url: (as && as.redirect) || config.appUrl + '/?kyc-done', expires_at: new Date(Date.now() + 48 * 3600e3).toISOString() });
    let want = linkIdTypes(); if (only) want = (want || []).filter((x) => only.includes(x.id_type)); if (want && !want.length) want = only.map((t) => ({ country: 'NG', id_type: t, verification_method: 'enhanced_kyc' })); let made = null;
    // ask for our own ID options first; if Smile ID refuses them (a type not enabled on the account), fall back to the portal link's own
    if (want) { try { made = await linkCall('', base(want)); } catch (err) { console.error('smile link (own ID options refused, using the portal link settings)', err.message); } }
    if (!made || !made.link) { try { made = await linkCall('', base(faceOnly(t.id_types))); } catch (err) { if (!ourLogo || logo === t.logo_url) throw err; console.error('smile link (our logo refused, using the portal link logo)', err.message); logo = t.logo_url; made = await linkCall('', base(want || t.id_types)).catch(() => linkCall('', base(t.id_types))); } }
    if (made && made.link) { link = made.link; own = true; }
  } catch (err) { console.error('smile link', err.message); }
  if (as && as.marketer) { // a CME's check: kept apart from the members' records
    if (!own) throw Object.assign(new Error('The identity check could not be opened just now. Please try again in a few minutes.'), { status: 502, expose: true });
    await getDb()('marketer_kyc_checks').insert({ id: uuid(), marketer_id: user.id, job_id: jobId, status: 'pending' });
    await getDb()('marketers').where({ id: user.id }).whereNot({ kyc_status: 'verified' }).update({ kyc_status: 'pending' });
    return { link, jobId, personal: true, environment: e.server ? 'live' : 'sandbox' };
  }
  await getDb()('kyc_checks').insert({ id: uuid(), user_id: user.id, job_id: jobId, product: 'smile_link', status: 'pending' });
  return { link, jobId, personal: own, environment: e.server ? 'live' : 'sandbox' };
}
// ---- Smile ID v3 (SMILE_API=v3): Biometric KYC sent straight to Smile ID's /v3/biometric_kyc ----
// The member types the NIN and takes a selfie on our own camera screen; the server gets a short-lived token (/v3/token),
// sends the NIN, the selfie and the liveness frames, and Smile ID answers later on our callback. A result is never taken
// from the callback alone: the server asks Smile ID itself (/v3/status/{job}) and acts on that answer only.
const v3On = () => /^(v3|3)$/i.test((process.env.SMILE_API || '').trim());
const v3Base = () => (env().server ? 'https://api.smileidentity.com' : 'https://testapi.smileidentity.com') + '/v3';
let v3Impl = null; const setV3Impl = (f) => { v3Impl = f; };
const v3Err = (j, r) => Object.assign(new Error((j && (j.message || j.error)) || 'Smile ID ' + r.status), { smile: r.status });
async function v3Token(userId) {
  if (v3Impl) return v3Impl('token', { user_id: userId });
  const e = env(); const f = new FormData(); f.append('user_id', userId); f.append('product', 'biometric_kyc');
  const r = await fetch(v3Base() + '/token', { method: 'POST', headers: { 'smileid-partner-id': e.partnerId, 'smileid-api-key': e.apiKey, accept: 'application/json' }, body: f, signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.token) throw v3Err(j, r); return j.token;
}
async function v3Status(userId, smileJob) {
  if (v3Impl) return v3Impl('status', { user_id: userId, job_id: smileJob });
  const r = await fetch(v3Base() + '/status/' + encodeURIComponent(smileJob), { headers: { 'SmileID-Token': await v3Token(userId), 'SmileID-Partner-ID': env().partnerId, accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({})); if (!r.ok && r.status !== 202) throw v3Err(j, r); return j;
}
const jpeg = (d) => { const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(d || '')); if (!m) return null; const b = Buffer.from(m[1], 'base64'); return b.length > 2000 && b.length < 900000 && b[0] === 0xff && b[1] === 0xd8 ? b : null; };
const bad = (m, status = 400) => Object.assign(new Error(m), { status, expose: true });
async function submitV3(user, body = {}, who = {}) {
  const e = env(); const db = getDb(); const mk = !!who.marketer; // a CME's check is kept in marketer_kyc_checks
  if (!v3On()) throw bad('This identity check is not switched on.', 404);
  if (paused()) throw bad('Our team verifies your identity for now. You do not need to do anything.', 503);
  if (!e.partnerId || !e.apiKey) throw bad('Identity verification is not configured yet. Add the Smile ID keys to .env.', 503);
  if (user.kyc_status === 'verified') throw bad('Your identity is already verified.', 409);
  const nin = String(body.nin || '').replace(/\D/g, ''); if (nin.length !== 11) throw bad('Enter your 11-digit NIN.');
  if (body.consent !== true) throw bad('Tick the box to allow Smile ID to check your NIN.');
  const selfie = jpeg(body.selfie); const live = (Array.isArray(body.liveness) ? body.liveness : []).map(jpeg);
  if (!selfie || live.length < 6 || live.length > 8 || live.some((x) => !x)) throw bad('The camera pictures did not come through. Please take them again.');
  // each try is billed by Smile ID: at most 3 in a day for one member
  const since = new Date(Date.now() - 24 * 3600e3);
  const tries = await (mk ? db('marketer_kyc_checks').where({ marketer_id: user.id }).whereNotNull('smile_job_id').where('job_id', 'like', 'tf-%') : db('kyc_checks').where({ user_id: user.id, product: 'biometric_kyc_v3' })).where('created_at', '>', since).count({ n: '*' }).first();
  if (Number(tries.n) >= 3) throw bad('You have tried three times today. Our team will check your identity by hand, or you can try again tomorrow.', 429);
  const jobId = 'tf-' + uuid(); const names = String(user.name || '').trim().split(/\s+/);
  const fields = { country: 'NG', id_type: 'NIN', id_number: nin, user_id: user.id, callback_url: e.callback,
    consent: JSON.stringify({ granted: true, granted_at: new Date().toISOString(), notice_language: 'EN', notice_privacy_policy_url: config.appUrl.replace(/^http:/, 'https:') + '/privacy' }),
    user_details: JSON.stringify({ given_names: names.slice(0, -1).join(' ') || names[0] || 'Member', last_name: names.length > 1 ? names[names.length - 1] : names[0] || 'Member', email: user.email }),
    partner_params: JSON.stringify({ job_id: jobId, user_id: user.id, ...(mk ? { cme: true } : {}) }) };
  // Smile ID names the NIN check differently from account to account: if one name is not enabled (403), the next is tried.
  // A refused request is not a check, so nothing is billed for it.
  const send = async (idType) => {
    const fl = { ...fields, id_type: idType };
    if (v3Impl) return v3Impl('biometric_kyc', { fields: fl, selfie, live });
    const f = new FormData(); for (const [k, v] of Object.entries(fl)) f.append(k, v);
    f.append('selfie_image', new Blob([selfie], { type: 'image/jpeg' }), 'selfie.jpg'); live.forEach((b, i) => f.append('liveness_images', new Blob([b], { type: 'image/jpeg' }), `live${i + 1}.jpg`));
    const r = await fetch(v3Base() + '/biometric_kyc', { method: 'POST', headers: { 'SmileID-Token': await v3Token(user.id), 'SmileID-Partner-ID': e.partnerId, accept: 'application/json' }, body: f, signal: AbortSignal.timeout(45000) });
    const j = await r.json().catch(() => ({})); if (r.status !== 202 && !(r.ok && j.job_id)) throw v3Err(j, r); return j;
  };
  const kinds = (process.env.SMILE_V3_ID_TYPES || 'NIN,NIN_V2,NIN_SLIP').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
  let out; let used = kinds[0];
  try {
    for (let i = 0; i < kinds.length; i++) {
      try { used = kinds[i]; out = await send(used); break; } catch (err) {
        console.error('smile v3 biometric_kyc', used, err.smile || '', err.message); // never the NIN or the pictures
        if (!(err.smile === 403 && /not enabled/i.test(err.message) && i < kinds.length - 1)) throw err;
      }
    }
  } catch (err) {
    const m = err.smile === 403 ? 'NIN checks are not switched on for Tafiki yet. You do not need to do anything: our team will verify your identity.' : err.smile === 400 ? 'Smile ID could not read those details. Check your NIN and take the pictures again in good light.' : err.smile === 429 ? 'This NIN has been tried too many times. Our team will check your identity by hand.' : 'The identity check could not be sent just now. Please try again in a few minutes.';
    throw bad(m, err.smile === 400 ? 400 : err.smile === 403 ? 503 : 502);
  }
  if (mk) await db('marketer_kyc_checks').insert({ id: uuid(), marketer_id: user.id, job_id: jobId, smile_job_id: String(out.job_id || '').slice(0, 60) || null, id_type: used, status: 'pending', created_at: new Date() });
  else await db('kyc_checks').insert({ id: uuid(), user_id: user.id, job_id: jobId, smile_job_id: String(out.job_id || '').slice(0, 80) || null, product: 'biometric_kyc_v3', id_type: used, status: 'pending' });
  return { ok: true, status: 'pending' };
}
// Ask Smile ID for the result of a v3 job and act on it. Safe to call any number of times.
async function settleV3(chk, hint = {}) {
  if (!chk || chk.status !== 'pending' || chk.product !== 'biometric_kyc_v3' || !chk.smile_job_id) return chk;
  const st = await v3Status(chk.user_id, chk.smile_job_id); const status = String((st && st.status) || '').toLowerCase();
  if (!['clear', 'attention', 'block', 'error'].includes(status)) return chk; // still processing
  return handleResult({ partner_params: { job_id: chk.job_id, user_id: chk.user_id }, status, id_type: 'NIN', smile_job_id: chk.smile_job_id, reason: String(hint.reason || st.message || '').slice(0, 160) });
}
async function settleV3Marketer(chk, hint = {}) {
  if (!chk || chk.status !== 'pending' || !chk.smile_job_id || !/^tf-/.test(chk.job_id)) return chk;
  const st = await v3Status(chk.marketer_id, chk.smile_job_id); const status = String((st && st.status) || '').toLowerCase();
  if (!['clear', 'attention', 'block', 'error'].includes(status)) return chk; // still processing
  return marketerResult(chk, { status, id_type: 'NIN', smile_job_id: chk.smile_job_id, reason: String(hint.reason || st.message || '').slice(0, 160) });
}
// A v3 callback only tells us which job to look up: a member's check, or a CME's
async function handleV3(body) {
  const id = String((body && (body.job_id || (body.partner_params && body.partner_params.smile_job_id))) || ''); if (!/^job_[0-9a-z]{20,40}$/.test(id)) return null;
  const chk = await getDb()('kyc_checks').where({ smile_job_id: id, product: 'biometric_kyc_v3' }).first();
  if (chk) return settleV3(chk, { reason: body.reason });
  return settleV3Marketer(await getDb()('marketer_kyc_checks').where({ smile_job_id: id }).first(), { reason: body.reason });
}
// When the callback is late or lost, the CME's own portal picks the result up
async function refreshV3Marketer(m) {
  if (!v3On() || !m) return; const chk = await getDb()('marketer_kyc_checks').where({ marketer_id: m.id, status: 'pending' }).whereNotNull('smile_job_id').where('job_id', 'like', 'tf-%').orderBy('created_at', 'desc').first();
  if (!chk || Date.now() - new Date(chk.created_at).getTime() < 10000) return;
  try { await settleV3Marketer(chk); } catch (err) { console.error('smile v3 status (CME)', err.smile || '', err.message); }
}
// When the callback is late or lost, the member's own dashboard picks the result up
async function refreshV3(user) {
  if (!v3On()) return; const chk = await getDb()('kyc_checks').where({ user_id: user.id, product: 'biometric_kyc_v3', status: 'pending' }).orderBy('created_at', 'desc').first();
  if (!chk || Date.now() - new Date(chk.created_at).getTime() < 10000) return;
  try { await settleV3(chk); } catch (err) { console.error('smile v3 status', err.smile || '', err.message); }
}
async function start(user, product = 'biometric_kyc', idType, via) {
  const e = env();
  if (paused()) throw Object.assign(new Error('Our team verifies your identity for now. You do not need to do anything.'), { status: 503 });
  if (!e.partnerId || !e.apiKey) throw Object.assign(new Error('Identity verification is not configured yet. Add the Smile ID keys to .env.'), { status: 503 });
  // v3: NIN is checked on our own camera screen; a bank account (number only, confirmed by the team) still goes through the Smile Link
  if (v3On() && via === 'bank' && linkUrl()) return startLink(user, ['BANK_ACCOUNT']);
  if (v3On()) return { v3: true, idType: 'NIN', bank: !!linkUrl(), environment: e.server ? 'live' : 'sandbox', privacyUrl: config.appUrl + '/privacy' };
  if (linkUrl()) return startLink(user);
  const jobId = 'tf-' + uuid();
  const tok = tokenImpl ? await tokenImpl({ user_id: user.id, job_id: jobId, product }) : await new smile.WebApi(e.partnerId, e.callback, e.apiKey, e.server).get_web_token({ user_id: user.id, job_id: jobId, product, callback_url: e.callback });
  await getDb()('kyc_checks').insert({ id: uuid(), user_id: user.id, job_id: jobId, product, id_type: idType || null, status: 'pending' });
  return { token: tok.token, partnerId: e.partnerId, jobId, product, environment: e.server ? 'live' : 'sandbox', callbackUrl: e.callback, idTypes: idTypes(), consentTypes: idTypes().filter((t) => CONSENT.includes(t)) };
}
// ---- CMEs (the CME portal): the same Smile ID check, NIN and selfie, through each CME's own copy of the Smile Link ----
const cmeMode = () => { const e = env(); if (paused() || !e.partnerId || !e.apiKey) return 'off'; const own = /^(v3|3|own)$/i.test((process.env.CME_ID_CHECK || '').trim());
  if (v3On() && (own || !linkUrl())) return 'own-screen'; return linkUrl() ? 'smile-page' : 'off'; };
async function startMarketer(m, via) {
  const e = env(); const bad = (msg, status) => Object.assign(new Error(msg), { status, expose: true });
  if (m.kyc_status === 'verified') throw bad('Your identity is already verified.', 409);
  if (paused()) throw bad('Our team verifies your identity for now. You do not need to do anything.', 503);
  if (!e.partnerId || !e.apiKey) throw bad('Identity verification is not switched on yet. Our team will verify you by phone.', 503);
  // CMEs verify on Smile ID's own page (their personal Smile Link: NIN with selfie, or bank account).
  // CME_ID_CHECK=v3 uses our own camera screen instead; it is also what is used if no Smile Link is set and v3 is on.
  if (cmeMode() === 'own-screen' && via !== 'bank') return { v3: true, idType: 'NIN', bank: !!linkUrl(), environment: e.server ? 'live' : 'sandbox', privacyUrl: config.appUrl + '/privacy' };
  if (!linkUrl()) throw bad('Identity verification is not switched on yet. Our team will verify you by phone.', 503);
  const since = new Date(Date.now() - 24 * 3600e3); const tries = await getDb()('marketer_kyc_checks').where({ marketer_id: m.id }).where('created_at', '>', since).count({ n: '*' }).first();
  if (Number(tries.n) >= 5) throw bad('You have opened the identity check several times today. Please try again tomorrow, or write to info@tafiki.com.', 429);
  const M = require('./marketers');
  // exactly the options members get (SMILE_LINK_ID_TYPES): NIN by Biometric KYC, or a bank account by Enhanced KYC.
  // As for members, an approved bank account verifies them when two names match the account.
  return startLink(m, cmeMode() === 'own-screen' ? ['BANK_ACCOUNT'] : null, { marketer: true, label: 'CME ' + m.code, redirect: M.portalUrl() + '?kyc-done' });
}
// Smile ID's own words for a result (kept apart from Tafiki's note, so the console can always show what Smile ID said)
const smileSaid = (body) => { const t = String(body.ResultText || body.result_text || (Array.isArray(body.reasons) ? body.reasons.join(', ') : body.reason) || '').trim(); return t ? t.slice(0, 250) : null; };
// ---- Who is verified automatically (the owner's rules, Dec 2026):
//   NIN: Smile ID approves the NIN and the selfie matched to it, the number is not unverified, and at least two of the names
//        we hold are among the names on the ID.
//   Bank account: Smile ID approves the account and at least two of the names we hold are on the account (names are always
//        compared for a bank account, since it has no selfie; with no name returned it goes to the team).
//   A phone number never verifies. Anything else goes to the team, and the person is told the reason.
// When Smile ID approves a selfie check but sends no name to compare, the person is verified and the note says so.
// ID_NAME_MATCH=off stops comparing names (number + selfie only).
const nameMatchOn = () => !/^(off|0|false|no)$/i.test((process.env.ID_NAME_MATCH || '').trim());
function judge(body, ourName, approved) {
  const status = String(body.status || '').toLowerCase(); const code = String(body.ResultCode || body.result_code || status || ''); const idType = String(body.IDType || body.id_type || (body.id_info && body.id_info.id_type) || '').toUpperCase();
  const passed = approved.includes(code) || (!body.ResultCode && !body.result_code && status === 'clear'); const act = body.Actions || body.actions || {};
  const base = { code, idType, passed, ok: false, why: '', note: '' };
  if (!passed) return { ...base, why: 'other' };
  if (NOT_OFFERED.includes(idType)) return { ...base, why: 'noselfie', note: 'Approved by Smile ID, but a phone number check does not show who someone is: a NIN or bank account check is needed' };
  if (idType === 'BANK_ACCOUNT') { const acct = nameIn(body);
    if (!acct) return { ...base, why: 'name', note: 'Bank account approved by Smile ID, but no account name came back to compare' };
    if (sameName(ourName, acct)) return { ...base, ok: true, note: 'Bank account approved by Smile ID and at least two names match the account' };
    return { ...base, why: 'name', note: `Bank account approved, but the name on the account (${acct.slice(0, 60)}) does not match ${ourName}` }; }
  if (/^not verified$/i.test(String(act.Verify_ID_Number || ''))) return { ...base, why: 'number', note: 'Selfie taken, but the ID number was not verified' };
  const official = nameIn(body);
  if (!nameMatchOn()) return { ...base, ok: true, note: 'ID number and selfie approved (names not compared)' };
  if (!official) return { ...base, ok: true, note: 'ID number and selfie approved; Smile ID sent no name to compare' };
  if (sameName(ourName, official)) return { ...base, ok: true, note: 'ID number, selfie and at least two names match' };
  return { ...base, why: 'name', note: `ID number and selfie approved, but the name on the ID (${official.slice(0, 60)}) does not match ${ourName}` };
}
const nameIn = (body) => { const g = (...k) => { for (const x of k) { const v = body[x] ?? (body.id_info && body.id_info[x]) ?? (body.personal_info && body.personal_info[x]) ?? (body.result && body.result[x]); if (v && String(v).trim() && !/^not (available|applicable|provided)$/i.test(String(v).trim())) return String(v).trim(); } return ''; };
  return g('FullName', 'full_name', 'fullName', 'AccountName', 'account_name', 'name') || [g('FirstName', 'first_name'), g('OtherName', 'MiddleName', 'other_name', 'middle_name'), g('LastName', 'last_name', 'Surname', 'surname')].filter(Boolean).join(' '); };
const nameTokens = (n) => [...new Set(String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z\s'-]/g, ' ').replace(/['-]/g, '').split(/\s+/).filter((t) => t.length >= 2 && !['mr', 'mrs', 'miss', 'ms', 'dr', 'chief', 'alhaji', 'alhaja', 'prof', 'engr', 'pastor', 'rev'].includes(t)))];
// the same person (the owner's rule, Dec 2026): at least TWO of the names we hold are among the official names, in any
// order, with extra names allowed on either side. Each official name counts once. A short form inside a longer one
// counts (Gbenga in Olugbenga) when it is at least 5 letters.
const sameName = (ours, theirs) => { const a = nameTokens(ours), b = nameTokens(theirs); if (a.length < 2 || b.length < 2) return false;
  const used = new Set(); let n = 0; const take = (fit) => { for (const t of a) { if (t === null) continue; const i = b.findIndex((x, k) => !used.has(k) && fit(x, t)); if (i >= 0) { used.add(i); a[a.indexOf(t)] = null; n++; } } };
  take((x, t) => x === t); take((x, t) => Math.min(x.length, t.length) >= 5 && (x.includes(t) || t.includes(x))); return n >= 2; };
// Told once, in plain words, why they were not verified and what to do next. The name on the ID or account is never put in the email.
async function sendWhy(why, to, name, ref, url, team) { const db = getDb(); const nameCase = why === 'name';
  const subject = nameCase ? 'We could not match your name to your ID' : 'Please verify with your NIN or bank account';
  if (await db('emails').where({ to_email: to, subject }).first('id')) return;
  await sendEmail({ to, name: name.split(' ')[0], category: 'account', ...(team ? { team } : {}), ref, subject, title: nameCase ? 'The name on your ID is different' : 'A NIN or bank account check is needed',
    lead: nameCase ? `Smile ID checked your details, but **fewer than two of your names** on Tafiki (${name}) are on that ID or bank account, so you could not be verified automatically.`
      : 'Smile ID confirmed a phone number, but a phone number **does not show who you are**, so it cannot verify you.',
    blocks: [{ type: 'kv', title: 'Identity check', rows: [['Your name on Tafiki', name], ['Checked by', 'Smile ID'], ['Result', nameCase ? 'Names do not match' : 'NIN or bank account check needed']] },
      { type: 'note', tone: 'info', text: 'You are verified when Smile ID approves your NIN and selfie, or your bank account, and at least two of your names on Tafiki match.' }],
    next: nameCase ? ['Our team is checking your details and will email you.', 'If your name on Tafiki is not as it is on your NIN or bank account, reply to this email with the correct names.'] : ['Verify with your NIN and a selfie, or with your bank account. It takes about two minutes and is checked at once.'],
    cta: { label: nameCase ? 'Open Tafiki' : 'Verify my identity', url } }); }
async function marketerResult(chk, body) {
  const db = getDb(); const e = env(); if (chk.status === 'verified') return chk;
  const m0 = await db('marketers').where({ id: chk.marketer_id }).first();
  const J = judge(body, m0 ? m0.name : '', e.approved); const { code, idType, ok, note } = J;
  // the check row moves forward only: once a claim on the row wins, a duplicate or late callback changes nothing
  const text = (note || String(body.ResultText || body.result_text || (Array.isArray(body.reasons) ? body.reasons.join(', ') : body.reason) || '')).slice(0, 160);
  const won = await db('marketer_kyc_checks').where({ id: chk.id }).whereNot({ status: 'verified' }).update({ status: ok ? 'verified' : 'review', smile_job_id: String(body.SmileJobID || body.smile_job_id || '').slice(0, 60) || null, id_type: idType.slice(0, 30) || null, result_code: code.slice(0, 20), result_text: text, smile_text: smileSaid(body), completed_at: new Date() });
  if (!won) return db('marketer_kyc_checks').where({ id: chk.id }).first();
  const fresh = () => db('marketer_kyc_checks').where({ id: chk.id }).first();
  // the CME moves forward only too: a later doubtful result never takes back a pass, and only one caller sends the emails
  const moved = await db('marketers').where({ id: chk.marketer_id }).whereNot({ kyc_status: 'verified' }).modify((q) => { if (!ok) q.whereNot({ kyc_status: 'review' }); }).update({ kyc_status: ok ? 'verified' : 'review', kyc_by: ok ? 'smile' : null, updated_at: new Date() });
  const m = await db('marketers').where({ id: chk.marketer_id }).first(); if (!m || !moved) return fresh();
  await activity.log({ type: 'system' }, ok ? 'marketer.kyc_verified' : 'marketer.kyc_review', { type: 'marketer', id: m.id }, { provider: 'Smile ID', code, idType, note: note || undefined });
  const M = require('./marketers');
  // verified and still waiting: approved at once (one email says both). Otherwise the plain "verified" email.
  if (!ok && (J.why === 'name' || J.why === 'noselfie')) { await sendWhy(J.why, m.email, m.name, m.code, M.portalUrl(), 'Tafiki Marketing'); return fresh(); }
  if (ok && m.status === 'pending' && await M.autoApprove(m.id)) return fresh();
  if (ok) await sendEmail({ to: m.email, name: m.name.split(' ')[0], category: 'account', team: 'Tafiki Marketing', ref: m.code, subject: 'Your identity is verified', title: 'Your identity is verified',
    lead: 'Smile ID has confirmed your identity. Thank you.', blocks: [{ type: 'kv', title: 'Identity check', rows: [['Name', m.name], ['CME code', M.codeLabel(m.code)], ['Checked by', 'Smile ID'], ['Result', 'Verified']] }],
    next: [m.status === 'active' ? 'Nothing more is needed. Keep sharing your link.' : 'Our team completes the review of your application and emails you once you are approved.'], cta: { label: 'Open my portal', url: M.portalUrl() } });
  return fresh();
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
  // approved by the team before the email address was confirmed: the button confirms it and signs them in, so they can use
  // their account at once. Only the owner of the inbox has the link; it works once, for 3 days.
  let enter = null;
  if (!smileId && !u.email_verified && !require('./marts').isPlaceholderEmail(u.email)) enter = `${config.appUrl}/#confirm?t=${(await require('./codes').issue('email_link', 'user', u.id, { minutes: 3 * 24 * 60, token: true })).value}`;
  const subject = certs.length ? `Your Tafiki account is verified: Certificate of Stake attached` : owed.length ? 'Your Tafiki account is verified: complete your bank transfer' : 'Your Tafiki account is verified';
  return sendEmail({ to: u.email, name: u.name.split(' ')[0], category: 'account', ref: u.id, subject, title: 'Your account is verified',
    extraBlocks: [...certBlocks, ...owedBlocks], ...(certData.length ? { fullName: u.name, certificates: certData } : {}),
    lead: smileId ? 'Smile ID has **confirmed your identity**, so your Tafiki account is now fully verified.' : 'Our team has **checked and verified your identity**, so your Tafiki account is now fully verified.',
    blocks: [{ type: 'kv', title: 'Verification', rows: [['Name', retailer ? (u.shop || u.name) : u.name], ['Membership number', u.coop_no || ''], smileId ? ['Checked by', 'Smile ID (automatic)'] : ['Approved by', 'Tafiki'], ['Result', 'Verified'], ['Verified on', K.when()]].filter((r) => r[1]) }],
    next: [...(enter ? ['Tap **Log in to my account** below. It confirms your email and signs you straight in. It works once, for 3 days; after that, sign in and ask for a new link.'] : []), ...(retailer ? ['Your mart portal is fully open: deliveries, sales and remittances.', 'Tafiki emails you when a package is assigned to your mart.']
      : [...(certs.length ? [`Your paid units are now confirmed. Your **Certificate${certs.length > 1 ? 's' : ''} of Stake** ${certs.length > 1 ? 'are' : 'is'} attached to this email.`] : []),
        ...(owed.length ? [`**Your next step:** transfer ${owed.map(({ p }) => K.N(p.amount)).join(' and ')} to the escrow account below, using the reference as the narration.`] : ['**Your next step:** log in to your Tafiki account and buy units from the available FOODCORE Mart packages.']), 'You can now withdraw from your wallet to your bank account.', 'You can take part in every member offer from your dashboard.'])],
    cta: enter ? { label: 'Log in to my account', url: enter } : retailer ? { label: 'Open my mart portal', url: K.link('login') } : certs.length ? { label: 'Download my certificate', url: K.link('me-slots') } : owed.length ? { label: 'Open my stake', url: K.link('me-slots') } : { label: 'Log in and buy units', url: K.link('login') } });
}
async function handleResult(body) {
  const db = getDb(); const e = env();
  // Smile ID's newer (v3) results use lower-case names and a status word instead of a result code: both shapes are read
  const pp = body.PartnerParams || body.partner_params || {}; const jobId = pp.job_id || body.job_id; if (!pp.user_id && body.user_id) pp.user_id = body.user_id;
  let chk = jobId ? await db('kyc_checks').where({ job_id: jobId }).first() : null;
  // a Smile Link job carries Smile ID's own job id: match it to the member's open link check by their user id
  if (!chk && pp.user_id) chk = await db('kyc_checks').where({ user_id: pp.user_id, product: 'smile_link' }).whereIn('status', ['pending', 'review']).orderBy('created_at', 'desc').first();
  if (!chk) { // not a member's check: a CME's, by our job id or by their id on an open check
    let mk = jobId ? await db('marketer_kyc_checks').where({ job_id: jobId }).first() : null;
    if (!mk && pp.user_id) mk = await db('marketer_kyc_checks').where({ marketer_id: pp.user_id }).whereIn('status', ['pending', 'review']).orderBy('created_at', 'desc').first();
    if (mk) return marketerResult(mk, body);
  }
  if (!chk || chk.status === 'verified') return chk;
  const status = String(body.status || '').toLowerCase(); const code = String(body.ResultCode || body.result_code || (status ? status : '')); const idType = String(body.IDType || body.id_type || (body.id_info && body.id_info.id_type) || '').toUpperCase();
  const u0 = await db('users').where({ id: chk.user_id }).first('name'); const J = judge(body, u0 ? u0.name : '', e.approved); const { ok, note } = J;
  await db('kyc_checks').where({ id: chk.id }).update({ status: ok ? 'verified' : 'review', smile_job_id: body.SmileJobID || body.smile_job_id || null, result_code: code, smile_text: smileSaid(body), result_text: (note || String(body.ResultText || body.result_text || (Array.isArray(body.reasons) ? body.reasons.join(', ') : body.reason) || '')).slice(0, 160), confidence: Number.isFinite(+body.ConfidenceValue) ? Math.round(+body.ConfidenceValue) : null, actions: JSON.stringify(body.Actions || {}), raw: JSON.stringify(body).slice(0, 60000), completed_at: now(), id_type: (body.IDType || chk.id_type || null) });
  const u = await db('users').where({ id: chk.user_id }).first();
  if (ok && u.kyc_status !== 'verified') {
    // Smile ID can deliver the same result twice in the same instant: only the copy that changes the member's status
    // goes on to confirm their units and send the one "verified" email
    const won = await db('users').where({ id: u.id }).whereNot({ kyc_status: 'verified' }).update({ kyc_status: 'verified', kyc_by: 'smile', updated_at: new Date() });
    if (!won) return chk;
    await activity.log({ type: 'system' }, 'kyc.verified', { type: 'user', id: u.id }, { provider: 'Smile ID', code });
    const certs = await require('./units').onKycVerified(u.id, { type: 'system' }, { quiet: true });
    await sendVerified(u, 'Smile ID', certs);
  } else if (!ok && (J.why === 'name' || J.why === 'noselfie')) { // told the real reason, not a general "being reviewed"
    await activity.log({ type: 'system' }, 'kyc.review', { type: 'user', id: u.id }, { provider: 'Smile ID', code, text: note });
    if (u.kyc_status !== 'verified') await sendWhy(J.why, u.email, u.name, u.id, config.appUrl + '/#me');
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
module.exports = { settleV3, settleV3Marketer, paused, sendVerified, start, startMarketer, cmeMode, sameName, nameIn, validCallback, handleResult, setTokenImpl, setLinkImpl, v3On, submitV3, handleV3, refreshV3, refreshV3Marketer, setV3Impl };
