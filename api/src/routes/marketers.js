// The CME portal (marketers.tafiki.com): sign-up, sign-in, the dashboard, bonus choices, payout requests, profile.
const express = require('express');
const { z } = require('zod');
const config = require('../config');
const { getDb } = require('../db');
const { uuid, lower, bad, HttpError, now } = require('../lib/util');
const pw = require('../lib/passwords');
const { startSession, endSession, revokeAll, requireMarketer } = require('../lib/auth');
const lockout = require('../lib/lockout');
const codes = require('../lib/codes');
const { sendEmail } = require('../lib/mailer');
const K = require('../lib/emailkit');
const activity = require('../lib/activity');
const M = require('../lib/marketers');
const r = express.Router();
const SESSION_MIN = 7 * 24 * 60;
const MARKETER_TERMS = 'CME Terms 2.0 · December 2026'; // the full text is in web/cme/index.html (cmeTerms); change both together

// Public: the earning rules for the sign-up page, and a check that a CME code is live.
r.get('/config', async (req, res) => { const R = await M.rules(); res.json({ rules: R, termsVersion: MARKETER_TERMS }); });
r.get('/check', async (req, res) => { const m = await M.findActive(req.query.code); res.json(m ? { valid: true, name: M.shortName(m.name) } : { valid: false }); });

const Register = z.object({
  firstName: z.string().trim().min(1).max(60), lastName: z.string().trim().min(1).max(60),
  email: z.string().trim().email().max(190), phone: z.string().trim().min(7).max(40), password: z.string().min(8).max(200),
  city: z.string().trim().max(80).optional(), state: z.string().trim().max(60).optional(), how: z.string().trim().max(600).optional(),
  photo: z.string().max(300000).optional(),
  bank: z.object({ name: z.string().trim().min(2).max(80), account: z.string().regex(/^\d{10}$/), accountName: z.string().trim().min(3).max(120) }).optional(),
  agreeTerms: z.literal(true, { errorMap: () => ({ message: 'Read and agree to the Company Marketing Executive Terms and Conditions.' }) }),
});
r.post('/auth/register', async (req, res) => {
  const d = Register.parse(req.body);
  const R = await M.rules(); if (!R.open) throw new HttpError(403, 'CME sign-ups are closed at the moment. Write to info@tafiki.com.');
  if (!pw.strongEnough(d.password)) throw bad('Use at least 8 characters with letters and a number.');
  const photo = d.photo ? 'data:image/jpeg;base64,' + require('../lib/photos').parse(d.photo) : null;
  const db = getDb(); const email = lower(d.email);
  if (await db('marketers').where({ email }).first('id')) throw new HttpError(409, 'A CME account already exists for this email. Try signing in.');
  const id = uuid(); const code = await M.newCode(d.firstName, d.lastName);
  await db('marketers').insert({ id, name: `${d.firstName} ${d.lastName}`, email, phone: d.phone, city: d.city || null, state: d.state || null, how: d.how || null, photo,
    password_hash: await pw.hash(d.password), code, status: 'pending', bank_name: d.bank ? d.bank.name : null, bank_account: d.bank ? d.bank.account : null, bank_account_name: d.bank ? (require('../lib/banklookup').confirmed(d.bank.name, d.bank.account) || d.bank.accountName) : null,
    terms_version: MARKETER_TERMS, agreed_at: now(), created_at: now() });
  const m = await db('marketers').where({ id }).first();
  await activity.log({ type: 'marketer', id }, 'marketer.applied', { type: 'marketer', id }, { code });
  await sendEmail({ to: email, name: d.firstName, category: 'account', team: 'Tafiki Marketing', ref: code, subject: 'We received your Company Marketing Executive application', title: 'Thank you for applying',
    lead: 'We have received your application to become a **Company Marketing Executive (CME)** for FOODCORE Mart Units. A member of our team will call you, then approve your account.',
    blocks: [{ type: 'kv', title: 'Your application', rows: [['Name', m.name], ['Email', email], ['Phone', d.phone], ['CME code', code + ' (works once approved)']] }],
    next: ['We review applications within 2 working days.', 'You can sign in to your portal now to see your status.', 'Once approved, your personal link goes live and every unit sold through it earns you commission.'],
    cta: { label: 'Open my portal', url: M.portalUrl() } });
  await require('../lib/alerts').send('registrations', { ref: code, subject: `New CME application: ${m.name}`, title: 'A new CME has applied',
    lead: `**${m.name}** has applied to market FOODCORE Mart Units.`, blocks: [{ type: 'kv', title: 'Applicant', rows: [['Name', m.name], ['Email', email], ['Phone', d.phone], ['City', [d.city, d.state].filter(Boolean).join(', ')], ['How they will sell', d.how || '']].filter((x) => x[1]) }],
    next: ['Call the applicant, then approve or reject them in Console > Marketers.'] });
  await startSession(res, req, 'marketer', id, SESSION_MIN);
  res.status(201).json(await M.summary(m));
});

r.post('/auth/login', async (req, res) => {
  const email = lower(req.body && req.body.email), password = req.body && req.body.password; const key = 'marketer:' + email;
  const locked = await lockout.isLocked(key); if (locked) throw new HttpError(429, 'Too many failed attempts. Try again later.', { lockedUntil: locked });
  const db = getDb(); const m = email && await db('marketers').where({ email }).first();
  const ok = m && (await pw.verify(password, m.password_hash));
  if (!ok || !['active', 'pending'].includes(m.status)) {
    await lockout.fail(key); await lockout.event('marketer', email || '(blank)', false, !ok ? 'Wrong email or password' : 'CME ' + m.status, req.ip);
    throw new HttpError(401, m && ok ? (m.status === 'rejected' ? 'This application was not approved. Write to info@tafiki.com.' : 'This CME account is suspended. Write to info@tafiki.com.') : 'The email or password is not correct.');
  }
  await lockout.clear(key); await lockout.event('marketer', email, true, 'Password', req.ip);
  await db('marketers').where({ id: m.id }).update({ last_login_at: now() });
  await startSession(res, req, 'marketer', m.id, SESSION_MIN);
  res.json(await M.summary(m));
});
r.post('/auth/logout', async (req, res) => { await endSession(req, res, 'marketer'); res.json({ ok: true }); });
r.post('/auth/password/forgot', async (req, res) => {
  const email = lower(req.body && req.body.email); const m = email && await getDb()('marketers').where({ email }).first();
  if (m && ['active', 'pending'].includes(m.status)) {
    const { value } = await codes.issue('mk_password_reset', 'marketer', m.id, { minutes: 30, token: true });
    await sendEmail({ to: m.email, name: m.name.split(' ')[0], category: 'security', team: 'Tafiki Marketing', subject: 'Reset your Tafiki CME password', ref: m.code, title: 'Reset your password',
      lead: 'Use the button below within **30 minutes** to choose a new password for your CME portal.', cta: { label: 'Reset my password', url: `${M.portalUrl()}#reset?token=${value}` },
      blocks: [{ type: 'note', tone: 'info', text: 'If you did not ask for this, ignore this email. Your password stays the same.' }], help: false });
  }
  res.json({ ok: true });
});
r.post('/auth/password/reset', async (req, res) => {
  const { token, password } = req.body || {};
  if (!pw.strongEnough(password)) throw bad('Use at least 8 characters with letters and a number.');
  const row = await codes.byToken('mk_password_reset', token);
  if (!row || row.subject_type !== 'marketer') throw bad('This reset link has expired. Request a new one.');
  await codes.consume(row.id);
  await getDb()('marketers').where({ id: row.subject_id }).update({ password_hash: await pw.hash(password), updated_at: now() });
  await revokeAll('marketer', row.subject_id);
  res.json({ ok: true });
});

// Signed in ------------------------------------------------------------------------------------------------------
r.get('/me', requireMarketer, async (req, res) => { // a Smile ID result whose callback was late or lost is picked up here
  await require('../lib/kyc').refreshV3Marketer(req.marketer);
  res.json(await M.summary(await getDb()('marketers').where({ id: req.marketer.id }).first()));
});
r.get('/me/photo', requireMarketer, async (req, res) => res.json({ photo: req.marketer.photo || null }));
const Profile = z.object({ phone: z.string().trim().min(7).max(40).optional(), city: z.string().trim().max(80).optional(), state: z.string().trim().max(60).optional(),
  bank: z.object({ name: z.string().trim().min(2).max(80), account: z.string().regex(/^\d{10}$/, 'Enter the 10-digit account number.'), accountName: z.string().trim().min(3).max(120) }).optional(),
  photo: z.string().max(300000).optional(), code: z.string().trim().max(12).optional() });
// A bank account is added or changed only with a 6-digit code emailed to the CME, as members have for theirs.
// The name on a bank account, from Smile ID, so the form can fill it in (public: the apply form uses it; limited in app.js)
r.post('/bank/resolve', async (req, res) => {
  const b = req.body || {}; res.json(await require('../lib/banklookup').resolve(b.bank, b.account));
});
r.post('/me/bank/code', requireMarketer, async (req, res) => {
  const m = req.marketer; const { value } = await codes.issue('mk_bank_change', 'marketer', m.id, { minutes: 10 });
  await sendEmail({ to: m.email, name: m.name.split(' ')[0], category: 'security', team: 'Tafiki Marketing', ref: m.code, subject: 'Your code to change your bank account', title: 'Confirm your bank account change',
    lead: 'Enter this code in your portal to save the new bank account. It works for **10 minutes**.', hero: { label: 'Security code', value, tone: 'in' },
    blocks: [{ type: 'note', tone: 'warn', text: 'If you did not ask to change your bank account, do not share this code. Change your password and write to info@tafiki.com.' }], help: false });
  res.json({ ok: true, sentTo: m.email.replace(/^(.).*(@.*)$/, '$1•••$2') });
});
r.patch('/me', requireMarketer, async (req, res) => {
  const d = Profile.parse(req.body); const up = { updated_at: now() };
  if (d.bank) {
    const out = await codes.check('mk_bank_change', 'marketer', req.marketer.id, d.code);
    if (!out.ok) throw new HttpError(out.reason === 'too_many' ? 429 : 400, out.reason === 'wrong' ? 'That code is not correct. Check the email and try again.' : out.reason === 'too_many' ? 'Too many wrong codes. Ask for a new code.' : 'Enter the 6-digit code we emailed you. If it has expired, ask for a new one.', { needCode: true });
  }
  if (d.phone) up.phone = d.phone; if (d.city !== undefined) up.city = d.city || null; if (d.state !== undefined) up.state = d.state || null;
  if (d.bank) { d.bank.accountName = require('../lib/banklookup').confirmed(d.bank.name, d.bank.account) || d.bank.accountName; Object.assign(up, { bank_name: d.bank.name, bank_account: d.bank.account, bank_account_name: d.bank.accountName }); }
  if (d.photo) up.photo = 'data:image/jpeg;base64,' + require('../lib/photos').parse(d.photo);
  await getDb()('marketers').where({ id: req.marketer.id }).update(up);
  if (d.bank) await activity.log({ type: 'marketer', id: req.marketer.id }, 'marketer.bank_changed', { type: 'marketer', id: req.marketer.id });
  if (d.bank) await sendEmail({ to: req.marketer.email, name: req.marketer.name.split(' ')[0], category: 'security', team: 'Tafiki Marketing', ref: req.marketer.code, subject: 'Your bank account was changed', title: 'Your bank account was changed',
    lead: 'The bank account for your commission payouts has been changed.', blocks: [{ type: 'kv', title: 'New payout account', rows: [['Bank', d.bank.name], ['Account', '•••• ' + d.bank.account.slice(-4)], ['Account name', d.bank.accountName]] },
      { type: 'note', tone: 'warn', text: 'If this was not you, write to info@tafiki.com at once.' }], help: false });
  res.json(await M.summary(await getDb()('marketers').where({ id: req.marketer.id }).first()));
});
r.post('/me/password', requireMarketer, async (req, res) => {
  const { current, password } = req.body || {};
  if (!(await pw.verify(current, req.marketer.password_hash))) throw bad('Your current password is not correct.');
  if (!pw.strongEnough(password)) throw bad('Use at least 8 characters with letters and a number.');
  await getDb()('marketers').where({ id: req.marketer.id }).update({ password_hash: await pw.hash(password), updated_at: now() });
  res.json({ ok: true });
});
// identity: the same Smile ID check members take (NIN and selfie). The result arrives on the Smile ID callback.
r.post('/me/kyc/start', requireMarketer, async (req, res) => res.json(await require('../lib/kyc').startMarketer(req.marketer, req.body && req.body.via)));
// NIN and selfie on the portal's own camera screen (Smile ID v3), exactly as members verify on the main website
r.post('/me/kyc/biometric', requireMarketer, async (req, res) => res.json(await require('../lib/kyc').submitV3(req.marketer, req.body, { marketer: true })));
r.post('/me/bonuses/:id/choose', requireMarketer, async (req, res) => { await M.chooseBonus(req.marketer, req.params.id, req.body && req.body.choice); res.json(await M.summary(req.marketer)); });
r.post('/me/payouts', requireMarketer, async (req, res) => { await M.requestPayout(req.marketer); res.status(201).json(await M.summary(req.marketer)); });
module.exports = r;
