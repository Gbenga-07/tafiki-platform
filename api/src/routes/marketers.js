// The marketer portal (marketers.tafiki.com): sign-up, sign-in, the dashboard, bonus choices, payout requests, profile.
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
const MARKETER_TERMS = 'Marketer terms 1.0 · December 2026';

// Public: the earning rules for the sign-up page, and a check that a marketer code is live.
r.get('/config', async (req, res) => { const R = await M.rules(); res.json({ rules: R, termsVersion: MARKETER_TERMS }); });
r.get('/check', async (req, res) => { const m = await M.findActive(req.query.code); res.json(m ? { valid: true, name: M.shortName(m.name) } : { valid: false }); });

const Register = z.object({
  firstName: z.string().trim().min(1).max(60), lastName: z.string().trim().min(1).max(60),
  email: z.string().trim().email().max(190), phone: z.string().trim().min(7).max(40), password: z.string().min(8).max(200),
  city: z.string().trim().max(80).optional(), state: z.string().trim().max(60).optional(), how: z.string().trim().max(600).optional(),
  photo: z.string().max(300000).optional(),
  bank: z.object({ name: z.string().trim().min(2).max(80), account: z.string().regex(/^\d{10}$/), accountName: z.string().trim().min(3).max(120) }).optional(),
  agreeTerms: z.literal(true, { errorMap: () => ({ message: 'Tick the box to agree to the marketer terms.' }) }),
});
r.post('/auth/register', async (req, res) => {
  const d = Register.parse(req.body);
  const R = await M.rules(); if (!R.open) throw new HttpError(403, 'Marketer sign-ups are closed at the moment. Write to info@tafiki.com.');
  if (!pw.strongEnough(d.password)) throw bad('Use at least 8 characters with letters and a number.');
  const photo = d.photo ? 'data:image/jpeg;base64,' + require('../lib/photos').parse(d.photo) : null;
  const db = getDb(); const email = lower(d.email);
  if (await db('marketers').where({ email }).first('id')) throw new HttpError(409, 'A marketer account already exists for this email. Try signing in.');
  const id = uuid(); const code = await M.newCode();
  await db('marketers').insert({ id, name: `${d.firstName} ${d.lastName}`, email, phone: d.phone, city: d.city || null, state: d.state || null, how: d.how || null, photo,
    password_hash: await pw.hash(d.password), code, status: 'pending', bank_name: d.bank ? d.bank.name : null, bank_account: d.bank ? d.bank.account : null, bank_account_name: d.bank ? d.bank.accountName : null,
    terms_version: MARKETER_TERMS, agreed_at: now(), created_at: now() });
  const m = await db('marketers').where({ id }).first();
  await activity.log({ type: 'marketer', id }, 'marketer.applied', { type: 'marketer', id }, { code });
  await sendEmail({ to: email, name: d.firstName, category: 'account', team: 'Tafiki Marketing', ref: code, subject: 'We received your Tafiki marketer application', title: 'Thank you for applying',
    lead: 'We have received your application to market FOODCORE Mart Units. A member of our team will call you, then approve your account.',
    blocks: [{ type: 'kv', title: 'Your application', rows: [['Name', m.name], ['Email', email], ['Phone', d.phone], ['Marketer code', code + ' (works once approved)']] }],
    next: ['We review applications within 2 working days.', 'You can sign in to your portal now to see your status.', 'Once approved, your personal link goes live and every unit sold through it earns you commission.'],
    cta: { label: 'Open my portal', url: M.portalUrl() } });
  await require('../lib/alerts').send('registrations', { ref: code, subject: `New marketer application: ${m.name}`, title: 'A new marketer has applied',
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
    await lockout.fail(key); await lockout.event('marketer', email || '(blank)', false, !ok ? 'Wrong email or password' : 'Marketer ' + m.status, req.ip);
    throw new HttpError(401, m && ok ? (m.status === 'rejected' ? 'This application was not approved. Write to info@tafiki.com.' : 'This marketer account is suspended. Write to info@tafiki.com.') : 'The email or password is not correct.');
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
    await sendEmail({ to: m.email, name: m.name.split(' ')[0], category: 'security', team: 'Tafiki Marketing', subject: 'Reset your Tafiki marketer password', ref: m.code, title: 'Reset your password',
      lead: 'Use the button below within **30 minutes** to choose a new password for your marketer portal.', cta: { label: 'Reset my password', url: `${M.portalUrl()}#reset?token=${value}` },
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
r.get('/me', requireMarketer, async (req, res) => res.json(await M.summary(req.marketer)));
r.get('/me/photo', requireMarketer, async (req, res) => res.json({ photo: req.marketer.photo || null }));
const Profile = z.object({ phone: z.string().trim().min(7).max(40).optional(), city: z.string().trim().max(80).optional(), state: z.string().trim().max(60).optional(),
  bank: z.object({ name: z.string().trim().min(2).max(80), account: z.string().regex(/^\d{10}$/, 'Enter the 10-digit account number.'), accountName: z.string().trim().min(3).max(120) }).optional(),
  photo: z.string().max(300000).optional() });
r.patch('/me', requireMarketer, async (req, res) => {
  const d = Profile.parse(req.body); const up = { updated_at: now() };
  if (d.phone) up.phone = d.phone; if (d.city !== undefined) up.city = d.city || null; if (d.state !== undefined) up.state = d.state || null;
  if (d.bank) Object.assign(up, { bank_name: d.bank.name, bank_account: d.bank.account, bank_account_name: d.bank.accountName });
  if (d.photo) up.photo = 'data:image/jpeg;base64,' + require('../lib/photos').parse(d.photo);
  await getDb()('marketers').where({ id: req.marketer.id }).update(up);
  if (d.bank) await activity.log({ type: 'marketer', id: req.marketer.id }, 'marketer.bank_changed', { type: 'marketer', id: req.marketer.id });
  res.json(await M.summary(await getDb()('marketers').where({ id: req.marketer.id }).first()));
});
r.post('/me/password', requireMarketer, async (req, res) => {
  const { current, password } = req.body || {};
  if (!(await pw.verify(current, req.marketer.password_hash))) throw bad('Your current password is not correct.');
  if (!pw.strongEnough(password)) throw bad('Use at least 8 characters with letters and a number.');
  await getDb()('marketers').where({ id: req.marketer.id }).update({ password_hash: await pw.hash(password), updated_at: now() });
  res.json({ ok: true });
});
r.post('/me/bonuses/:id/choose', requireMarketer, async (req, res) => { await M.chooseBonus(req.marketer, req.params.id, req.body && req.body.choice); res.json(await M.summary(req.marketer)); });
r.post('/me/payouts', requireMarketer, async (req, res) => { await M.requestPayout(req.marketer); res.status(201).json(await M.summary(req.marketer)); });
module.exports = r;
