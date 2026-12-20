// Member accounts: register (cooperative membership), sign in, email verification, password reset.
const express = require('express');
const counters = require('../lib/counters');
const { z } = require('zod');
const config = require('../config');
const { getDb } = require('../db');
const { uuid, lower, bad, HttpError } = require('../lib/util');
const pw = require('../lib/passwords');
const { startSession, endSession, requireUser, revokeAll } = require('../lib/auth');
const lockout = require('../lib/lockout');
const codes = require('../lib/codes');
const { sendEmail } = require('../lib/mailer');
const K = require('../lib/emailkit');
const activity = require('../lib/activity');
const present = require('../lib/present');
const r = express.Router();

const Register = z.object({
  role: z.enum(['investor', 'retailer']),
  firstName: z.string().trim().min(1).max(60), lastName: z.string().trim().min(1).max(60),
  email: z.string().trim().email().max(190), phone: z.string().trim().min(7).max(40),
  password: z.string().min(8).max(200),
  city: z.string().trim().max(80).optional(), photo: z.string().max(300000).optional(),
  shop: z.string().trim().max(120).optional(), area: z.string().trim().max(160).optional(),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  ref: z.string().trim().max(64).optional(), // a referral link name (okafor.a) or code from someone's invite
  source: z.object({ via: z.string().max(20).optional(), source: z.string().max(80).optional(), medium: z.string().max(80).optional(), campaign: z.string().max(80).optional(), content: z.string().max(80).optional(), click: z.string().max(20).optional() }).optional(), // where they came from (advert link, campaign)
  mref: z.string().trim().max(20).optional(), // a CME code (MKXXXXXX) from a CME's link, tafiki.com/?m=CODE
  refMember: z.boolean().optional(), // ref came from a member's own link (tafiki.com/okafor.a): never read it as a CME code, even if a CME has the same name
  bank: z.object({ name: z.string().trim().min(2).max(80), account: z.string().regex(/^\d{10}$/), accountName: z.string().trim().min(3).max(120) }).optional(),
  agreeTerms: z.literal(true, { errorMap: () => ({ message: 'You must agree to the Terms and Conditions, including cooperative membership.' }) }),
  termsVersion: z.string().max(40).optional(),
});

// Membership numbers come from an atomic counter, so simultaneous sign-ups never get the same number.
async function nextCoopNo(db) {
  const year = new Date().getFullYear();
  const prefix = `FMC-${year}-`;
  const last = await db('users').where('coop_no', 'like', prefix + '%').max({ m: 'coop_no' }).first();
  const start = last && last.m ? parseInt(String(last.m).split('-').pop(), 10) + 1 : 1001; // used only when the year's counter is first created
  const n = await counters.next('coop_' + year, start);
  return prefix + String(n).padStart(4, '0');
}

// Check a referral code typed at sign-up. Returns only the referrer's first name and initial.
r.get('/referral', async (req, res) => {
  const R = require('../lib/referrals'); const MK = require('../lib/marketers');
  if (req.query.kind !== 'member' && MK.isCode(req.query.code)) { const m = await MK.findActive(req.query.code); return res.json(m ? { valid: true, by: MK.shortName(m.name), marketer: true } : { valid: false }); }
  const u = await R.findReferrer(req.query.code);
  res.json(u ? { valid: true, by: R.shortName(u.name) } : { valid: false });
});
r.post('/register', async (req, res) => {
  const d = Register.parse(req.body);
  if (!pw.strongEnough(d.password)) throw bad('Use at least 8 characters with letters and a number.');
  if (d.role === 'retailer' && !(d.shop && /^FOODCORE\s+\S/i.test(d.shop))) throw bad('Mart names start with FOODCORE.');
  const photos = require('../lib/photos');
  if (photos.required() && !d.photo) throw bad('Add your passport photograph to finish signing up.');
  if (d.photo) photos.parse(d.photo); // refuse a bad picture before the account exists
  const db = getDb();
  const email = lower(d.email);
  if (await db('users').where({ email }).first()) throw new HttpError(409, 'An account already exists for this email. Try signing in.');
  const id = uuid();
  const coopNo = await nextCoopNo(db);
  await db('users').insert({ id, role: d.role, name: `${d.firstName} ${d.lastName}`, email, phone: d.phone, city: d.city || null, shop: d.role === 'retailer' ? d.shop : null, area: d.role === 'retailer' ? d.area || null : null, dob: d.dob || null,
    password_hash: await pw.hash(d.password), bank_name: d.bank ? d.bank.name : null, bank_account: d.bank ? d.bank.account : null, bank_account_name: d.bank ? d.bank.accountName : null,
    coop_no: coopNo, coop_agreed_at: new Date(), terms_version: d.termsVersion || config.termsVersion,
    signup_source: require('../lib/signupsource').clean(d.source, { cme: !!d.mref, referral: !!d.ref }) });
  if (d.photo) await photos.save(id, d.photo);
  await activity.log({ type: 'user', id }, 'member.registered', { type: 'user', id }, { role: d.role, coopNo });
  { // a CME's link (mref, or a CME code typed in the referral box) ties the member to that CME; a member's link credits the member
    // A member's link name (okafor.a) and a CME's code (OKAFORA, printed okafor.a) can be the same letters. A code that came from
    // a member's link (refMember) always credits that member; a typed code is read as a CME's first, then as a member's.
    const MK = require('../lib/marketers'); const typedCme = !d.refMember && MK.isCode(d.ref); const mk = d.mref || (typedCme ? d.ref : null);
    if (mk) { try { await MK.attach(await db('users').where({ id }).first(), mk); } catch (e) { console.error(e); } }
    if (d.ref && !typedCme) { try { await require('../lib/referrals').attach(await db('users').where({ id }).first(), d.ref); } catch (e) { console.error(e); } }
  }
  // one email at sign-up: welcome, account details and the confirm-email button together
  const confirmUrl = await confirmLink(id);
  try { await require('../lib/accounts').welcome(await db('users').where({ id }).first(), confirmUrl); } catch (e) { console.error(e); }
  await require('../lib/alerts').registered(await db('users').where({ id }).first());
  // no session yet: the member signs in by tapping the link in the welcome email (see /confirm-email)
  const u = await db('users').where({ id }).first();
  res.status(201).json({ user: present.user(u), confirmEmail: true, email: u.email });
});

// Email confirmation by link: one tap confirms the address and signs the member in (the link works once, for 24 hours).
async function confirmLink(id) { const { value } = await codes.issue('email_link', 'user', id, { minutes: 24 * 60, token: true }); return `${config.appUrl}/#confirm?t=${value}`; }
async function sendConfirmLink(u, first) {
  const url = await confirmLink(u.id);
  await sendEmail({ to: u.email, name: u.name, category: 'account', subject: first ? 'Confirm your email for Tafiki' : 'Your new Tafiki confirmation link', ref: u.id, title: 'Confirm your email',
    lead: first ? 'Welcome to Tafiki. Tap the button below to confirm your email address. It also signs you straight in to your dashboard.' : 'Here is your new confirmation link. Tap it to confirm your email and sign in. Earlier links no longer work.',
    blocks: [{ type: 'link', title: 'Confirm your email', label: 'Confirm and sign in', url, sub: 'Works once · expires in 24 hours' }, u.coopNo ? { type: 'kv', title: 'Your membership', rows: [['FOODCORE membership number', u.coopNo]] } : null],
    next: u.role === 'retailer' ? ['Tap the button to confirm your email.', 'Tafiki then reviews and approves your mart, and emails you when a package is assigned to it.']
      : first ? ['Tap the button to confirm your email and open your dashboard.', ...(require('../lib/kyc').paused() ? [] : ['Complete your identity check (it takes about 5 minutes).']), (require('../lib/kyc').paused() ? 'Buy units' : 'Then buy units') + ' from the available FOODCORE Mart packages.']
      : ['Tap the button to confirm your email and sign in.', require('../lib/kyc').paused() ? 'Buy units from the available FOODCORE Mart packages.' : 'Complete your identity check if you have not yet, then buy units from the available FOODCORE Mart packages.'],
    help: first ? 'If you did not sign up for Tafiki, you can ignore this email.' : false });
}
r.post('/confirm-email', async (req, res) => {
  const row = await codes.byToken('email_link', req.body && req.body.token);
  if (!row) throw bad('This link has expired or has already been used. Sign in and we can send you a new one.');
  await codes.consume(row.id);
  const db = getDb(); const u = await db('users').where({ id: row.subject_id }).first();
  if (!u || u.status === 'closed') throw bad('This account is not available.');
  if (u.status === 'suspended') throw new HttpError(403, 'This account is suspended. Contact support@tafiki.com.');
  const was = !!u.email_verified;
  await db('users').where({ id: u.id }).update({ email_verified: true, updated_at: new Date() });
  if (!was) await require('../lib/accounts').activated(u);
  await activity.log({ type: 'user', id: u.id }, 'member.email_confirmed', { type: 'user', id: u.id });
  await startSession(res, req, 'user', u.id, config.memberSessionHours * 60);
  res.json({ user: present.user(await db('users').where({ id: u.id }).first()) });
});
r.post('/verify-email/resend', requireUser, async (req, res) => {
  if (req.user.email_verified) return res.json({ ok: true, alreadyConfirmed: true });
  await sendConfirmLink({ id: req.user.id, email: req.user.email, name: req.user.name.split(' ')[0], role: req.user.role }, false);
  res.json({ ok: true });
});

// a new confirmation link for someone who is not signed in (the answer is the same whether or not the email has an account)
r.post('/verify-email/send', async (req, res) => {
  const email = lower(req.body && req.body.email); const db = getDb();
  const u = email && await db('users').where({ email }).first();
  if (u && u.status === 'active' && !u.email_verified) {
    const recent = await db('emails').where({ to_email: u.email, subject: 'Your new Tafiki confirmation link' }).where('created_at', '>', new Date(Date.now() - 60000)).first('id');
    if (!recent) await sendConfirmLink({ id: u.id, email: u.email, name: u.name.split(' ')[0], role: u.role }, false);
  }
  res.json({ ok: true, message: 'If that email is waiting to be confirmed, a new link is on its way. Check your inbox and spam folder.' });
});
r.post('/login', async (req, res) => {
  const email = lower(req.body && req.body.email), password = req.body && req.body.password;
  const key = 'user:' + email;
  const locked = await lockout.isLocked(key);
  if (locked) throw new HttpError(429, 'Too many failed attempts. Try again later.', { lockedUntil: locked });
  const db = getDb();
  // a closed account keeps its old address in closed_email, so its owner still hears that it is closed
  const u = (await db('users').where({ email }).first()) || (email && await db('users').where({ closed_email: email, status: 'closed' }).orderBy('closed_at', 'desc').first());
  const ok = u && (await pw.verify(password, u.password_hash));
  if (!ok || u.status !== 'active') {
    await lockout.fail(key); await lockout.event('user', email || '(blank)', false, !ok ? 'Wrong email or password' : 'Account ' + u.status, req.ip);
    throw new HttpError(401, u && ok ? (u.status === 'closed' ? 'This account is closed. Contact support@tafiki.com to reopen it.' : 'This account is suspended. Contact support@tafiki.com.') : 'The email or password is not correct.');
  }
  if (!u.email_verified) {
    // a temporary password sent by Tafiki to this address proves the member has the email
    if (u.must_change) await db('users').where({ id: u.id }).update({ email_verified: true });
    else { await lockout.event('user', email, false, 'Email not confirmed', req.ip); throw new HttpError(403, 'Please confirm your email first. Tap the link we sent you to sign in.', { code: 'email_unconfirmed', email: u.email }); }
  }
  await lockout.clear(key); await lockout.event('user', email, true, 'Password', req.ip);
  await startSession(res, req, 'user', u.id, config.memberSessionHours * 60);
  res.json({ user: present.user(u) });
});

r.post('/logout', async (req, res) => { await endSession(req, res, 'user'); res.json({ ok: true }); });

r.post('/password/forgot', async (req, res) => {
  const email = lower(req.body && req.body.email);
  const u = email && (await getDb()('users').where({ email }).first());
  if (u && u.status === 'active') {
    const { value } = await codes.issue('password_reset', 'user', u.id, { minutes: 30, token: true });
    await sendEmail({ to: u.email, name: u.name.split(' ')[0], category: 'security', subject: 'Reset your Tafiki password', ref: u.id, title: 'Reset your password',
      lead: 'We received a request to reset your password. Use the button below within **30 minutes** to choose a new one.',
      cta: { label: 'Reset my password', url: `${config.appUrl}/#reset?token=${value}` },
      blocks: [{ type: 'kv', title: 'Request', rows: [['Account', u.email], ['Requested', K.when()]] }, { type: 'note', tone: 'info', text: 'If you did not ask for this, you can ignore this email. Your password stays the same.' }],
      next: ['Tap **Reset my password** and choose a new password.', 'Sign in to Tafiki with your email and the new password.', 'The link works once and expires in 30 minutes. If it expires, use **Forgot password** again.'], help: false });
  }
  res.json({ ok: true }); // same answer either way, so emails cannot be discovered
});
r.post('/password/reset', async (req, res) => {
  const { token, password } = req.body || {};
  if (!pw.strongEnough(password)) throw bad('Use at least 8 characters with letters and a number.');
  const row = await codes.byToken('password_reset', token);
  if (!row || row.subject_type !== 'user') throw bad('This reset link has expired. Request a new one.');
  await codes.consume(row.id);
  await getDb()('users').where({ id: row.subject_id }).update({ password_hash: await pw.hash(password), must_change: false, email_verified: true, updated_at: new Date() });
  await revokeAll('user', row.subject_id);
  await activity.log({ type: 'user', id: row.subject_id }, 'member.password_reset', { type: 'user', id: row.subject_id });
  res.json({ ok: true });
});
module.exports = r;
