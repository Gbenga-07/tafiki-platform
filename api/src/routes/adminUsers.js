// Admin views of members and stores, editing details and resetting passwords.
const express = require('express');
const { z } = require('zod');
const { getDb } = require('../db');
const { lower, bad, HttpError, tempPassword } = require('../lib/util');
const pw = require('../lib/passwords');
const { requireAdmin, requirePerm, revokeAll } = require('../lib/auth');
const codes = require('../lib/codes');
const { sendEmail } = require('../lib/mailer');
const K = require('../lib/emailkit');
const activity = require('../lib/activity');
const present = require('../lib/present');
const config = require('../config');
const r = express.Router();
r.use(requireAdmin);
const me = (req) => ({ type: 'admin', id: req.admin.id });

r.get('/', async (req, res) => {
  const { role, kyc, q } = req.query; const db = getDb();
  let x = db('users').orderBy('created_at', 'desc').limit(500);
  if (role) x = x.where({ role }); if (kyc) x = x.where({ kyc_status: kyc });
  if (q) x = x.where((b) => b.where('name', 'like', `%${q}%`).orWhere('email', 'like', `%${q}%`).orWhere('closed_email', 'like', `%${q}%`).orWhere('shop', 'like', `%${q}%`));
  const rows = await x; const out = rows.map(present.user);
  // under every unverified member's name the console shows why: Smile ID's reason, and Tafiki's note when ours held it
  const why = await require('../lib/idreason').reasons('user', rows.filter((u) => u.kyc_status !== 'verified').map((u) => u.id));
  out.forEach((u) => { if (why[u.id]) u.idReason = why[u.id]; });
  { const SS = require('../lib/signupsource'); const src = Object.fromEntries(rows.map((u) => [u.id, SS.label(u.signup_source)])); out.forEach((u) => { if (src[u.id]) u.cameFrom = src[u.id]; }); } // where each member came from
  res.json({ users: out });
});
// sign-up analytics: where new members came from and how far they went (kept above /:id so 'sources' is not read as a member)
r.get('/sources', async (req, res) => { const d = Number(req.query.days); res.json(await require('../lib/signupsource').analytics(getDb(), [7, 30, 90].includes(d) ? d : 0)); });
r.get('/:id/photo', async (req, res) => res.json({ photo: await require('../lib/photos').get(req.params.id) }));
r.get('/:id', async (req, res) => {
  const u = await getDb()('users').where({ id: req.params.id }).first(); if (!u) throw new HttpError(404, 'Member not found.');
  const log = await getDb()('activity_log').where({ target_type: 'user', target_id: u.id }).orderBy('id', 'desc').limit(50);
  res.json({ user: { ...present.userFull(u), cameFrom: require('../lib/signupsource').label(u.signup_source) || undefined }, activity: log });
});
const LABELS = { name: 'name', email: 'email', phone: 'phone', city: 'city', shop: 'mart name', area: 'mart address', bank_name: 'bank', bank_account: 'account number', bank_account_name: 'account name', kyc_status: 'verification status' };
const Edit = z.object({ name: z.string().trim().min(3).max(120).optional(), email: z.string().trim().email().optional(), phone: z.string().trim().max(40).optional(), city: z.string().trim().max(80).optional(),
  shop: z.string().trim().max(120).optional(), area: z.string().trim().max(160).optional(), kycStatus: z.enum(['pending', 'verified', 'rejected']).optional(),
  bank: z.object({ name: z.string().trim().max(80), account: z.string().regex(/^(\d{10})?$/), accountName: z.string().trim().max(120) }).optional() });
r.patch('/:id', requirePerm('members'), async (req, res) => {
  const d = Edit.parse(req.body); const db = getDb(); const u = await db('users').where({ id: req.params.id }).first();
  if (!u) throw new HttpError(404, 'Member not found.');
  const upd = {};
  for (const k of ['name', 'phone', 'city', 'shop', 'area']) if (d[k] !== undefined) upd[k] = d[k];
  if (d.email) upd.email = lower(d.email);
  if (d.kycStatus) upd.kyc_status = d.kycStatus;
  const by = d.kycStatus && d.kycStatus !== u.kyc_status ? { kyc_by: d.kycStatus === 'verified' ? 'team' : null } : {}; // approved by Tafiki
  if (d.bank) Object.assign(upd, { bank_name: d.bank.name || null, bank_account: d.bank.account || null, bank_account_name: d.bank.accountName || null });
  if (upd.shop && u.role === 'retailer' && !/^FOODCORE\s+\S/i.test(upd.shop)) throw bad('Mart names start with FOODCORE.');
  if (upd.email && upd.email !== u.email && (await db('users').where({ email: upd.email }).first())) throw new HttpError(409, 'That email is used by another account.');
  const changed = Object.keys(upd).filter((k) => String(u[k] ?? '') !== String(upd[k] ?? ''));
  if (!changed.length) return res.json({ user: present.userFull(u), changed: [] });
  await db('users').where({ id: u.id }).update({ ...upd, ...by, updated_at: new Date() });
  await activity.log(me(req), 'member.edited_by_admin', { type: 'user', id: u.id }, { fields: changed });
  const certs = changed.includes('kyc_status') && upd.kyc_status === 'verified' ? await require('../lib/units').onKycVerified(u.id, me(req), { quiet: true }) : [];
  if (upd.email && require('../lib/marts').isPlaceholderEmail(u.email) && !require('../lib/marts').isPlaceholderEmail(upd.email)) {
    await sendEmail({ to: upd.email, name: (upd.name || u.name).split(' ')[0], category: 'account', subject: `You now manage ${upd.shop || u.shop} on Tafiki`, ref: u.id, title: `You now manage ${upd.shop || u.shop}`,
      lead: `Tafiki has set you up as the manager of **${upd.shop || u.shop}**. Welcome aboard.`,
      blocks: [{ type: 'kv', title: 'Your mart', rows: [['Mart', upd.shop || u.shop], ['Manager', upd.name || u.name], ['Sign-in email', upd.email], ['Phone', upd.phone || u.phone || '']] }],
      next: ['Go to the Tafiki sign-in page and choose **Forgot your password?**', 'Enter this email address to set your own password.', 'Your mart portal shows incoming deliveries, sales and remittances.'],
      cta: { label: 'Set my password', url: K.link('login') } });
    return res.json({ user: present.userFull(await db('users').where({ id: u.id }).first()), changed });
  }
  const verifiedNow = changed.includes('kyc_status') && upd.kyc_status === 'verified';
  if (verifiedNow) await require('../lib/kyc').sendVerified({ ...u, ...upd }, 'Tafiki team', certs);
  const rest = verifiedNow ? changed.filter((k) => k !== 'kyc_status') : changed;
  if (!rest.length) return res.json({ user: present.userFull(await db('users').where({ id: u.id }).first()), changed });
  const fields = rest.map((k) => LABELS[k]).join(', ');
  for (const to of [...new Set([u.email, upd.email || u.email])]) await sendEmail({ to, name: u.name.split(' ')[0], category: 'account', subject: 'Your Tafiki account details were updated', ref: u.id, title: 'Your account details were updated',
    lead: 'Some details on your Tafiki account were updated by our team.',
    blocks: [{ type: 'kv', title: 'What changed', rows: [['Fields updated', fields], ['Updated', K.when()], ['Account', u.name + (u.coop_no ? ' · ' + u.coop_no : '')]] },
      { type: 'note', tone: 'warn', title: 'Not expected?', text: 'If you did not ask for this change, contact **support@tafiki.com** straight away.' }],
    next: ['Sign in to Tafiki and check that your details are correct.', 'If anything is wrong, reply to this email and we will fix it.'] });
  res.json({ user: present.userFull(await db('users').where({ id: u.id }).first()), changed });
});
// "Re-run check": ask Smile ID for the latest on this member's check. A finished Smile ID job never changes, so
// a new result needs the member to take the check again; nothing here makes up or changes a result by hand.
r.post('/:id/kyc/refresh', requirePerm('members'), async (req, res) => {
  const db = getDb(); const u = await db('users').where({ id: req.params.id }).first(); if (!u) return res.status(404).json({ error: 'Member not found.' });
  const kyc = require('../lib/kyc'); let chk = await db('kyc_checks').where({ user_id: u.id }).orderBy('created_at', 'desc').first();
  if (!chk) return res.json({ state: 'none', message: `${u.name} has not taken the Smile ID check yet.` });
  if (chk.status === 'pending') {
    if (chk.product === 'biometric_kyc_v3' && chk.smile_job_id && kyc.v3On()) {
      try { await kyc.settleV3(chk); } catch (e) { return res.json({ state: 'error', message: 'Smile ID did not answer just now. Try again in a minute.' }); }
      chk = await db('kyc_checks').where({ id: chk.id }).first();
    }
    if (chk.status === 'pending') return res.json({ state: 'pending', message: 'Smile ID is still working on this check. Try again in a few minutes.' });
    await require('../lib/activity').log(me(req), 'kyc.refreshed', { type: 'user', id: u.id }, { status: chk.status });
    return res.json({ state: 'updated', status: chk.status, message: `Smile ID's result is in: ${chk.status === 'verified' ? 'verified' : chk.status === 'review' ? 'needs your review' : 'not verified'}.` });
  }
  const when = new Date(chk.completed_at || chk.updated_at || chk.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  res.json({ state: 'final', status: chk.status, message: `Smile ID gave its final result on ${when}. To check again, ${u.name.split(' ')[0]} takes the check again from their dashboard.` });
});
r.post('/:id/reset-link', requirePerm('members'), async (req, res) => {
  const u = await getDb()('users').where({ id: req.params.id }).first(); if (!u) throw new HttpError(404, 'Member not found.');
  const { value } = await codes.issue('password_reset', 'user', u.id, { minutes: 30, token: true });
  await sendEmail({ to: u.email, name: u.name.split(' ')[0], category: 'security', subject: 'Reset your Tafiki password', ref: u.id, title: 'Reset your password',
    lead: 'A password reset was started for your account by Tafiki support. Use the button below within **30 minutes** to choose a new password.',
    cta: { label: 'Reset my password', url: `${config.appUrl}/#reset?token=${value}` },
    blocks: [{ type: 'note', tone: 'warn', title: 'Not expected?', text: 'If you did not ask for this, contact **support@tafiki.com**. Your current password keeps working until it is changed.' }],
    next: ['Tap **Reset my password** and choose a new password.', 'Sign in to Tafiki with your email and the new password.', 'The link works once and expires in 30 minutes. If it expires, ask Tafiki support for a new one or use **Forgot password**.'] });
  await activity.log(me(req), 'member.reset_link_sent', { type: 'user', id: u.id });
  res.json({ ok: true });
});
r.post('/:id/temporary-password', requirePerm('members'), async (req, res) => {
  const db = getDb(); const u = await db('users').where({ id: req.params.id }).first(); if (!u) throw new HttpError(404, 'Member not found.');
  const temp = tempPassword();
  await db('users').where({ id: u.id }).update({ password_hash: await pw.hash(temp), must_change: true, updated_at: new Date() });
  await revokeAll('user', u.id);
  await activity.log(me(req), 'member.temporary_password_set', { type: 'user', id: u.id });
  await sendEmail({ to: u.email, name: u.name.split(' ')[0], category: 'security', subject: 'Your Tafiki password was reset', ref: u.id, title: 'Your password was reset',
    lead: 'An administrator has reset your password.',
    blocks: [{ type: 'kv', title: 'Security event', rows: [['Account', u.email], ['Reset', K.when()], ['By', 'Tafiki support']] }],
    next: ['Sign in with the temporary password shared with you privately.', 'Choose a new password straight away when asked.'],
    cta: { label: 'Sign in', url: K.link('login') } });
  res.json({ temporaryPassword: temp });
});
r.post('/:id/status', requirePerm('members'), async (req, res) => {
  const status = req.body && req.body.status; const reason = req.body && req.body.reason ? String(req.body.reason).slice(0, 200) : null;
  if (!['active', 'suspended', 'closed'].includes(status)) throw bad('Status must be active, suspended or closed.');
  const db = getDb(); const u = await db('users').where({ id: req.params.id }).first(); if (!u) throw new HttpError(404, 'Member not found.');
  if (status === 'closed') { await require('../lib/accounts').close(u, me(req), reason, { byAdmin: true }); return res.json({ ok: true }); }
  if (u.status === status) return res.json({ ok: true });
  const reopened = u.status === 'closed';
  if (reopened && u.closed_email) {
    // the email may have been used for a new registration since this account was closed
    const other = await db('users').where({ email: u.closed_email }).whereNot({ id: u.id }).first('name');
    if (other) throw new HttpError(409, `${u.closed_email} now belongs to a newer account (${other.name}). This account cannot be reactivated with that email.`);
    u.email = u.closed_email;
  }
  await db('users').where({ id: u.id }).update({ status, ...(reopened ? { closed_at: null, closed_reason: null, closed_by: null, deleted: false, ...(u.closed_email ? { email: u.closed_email, closed_email: null } : {}) } : {}), updated_at: new Date() }); if (status === 'suspended') await revokeAll('user', u.id);
  await activity.log(me(req), reopened ? 'member.reactivated' : 'member.' + status, { type: 'user', id: u.id }, { reason });
  await require('../lib/accounts').statusChanged(u, status, reason);
  res.json({ ok: true });
});
// Delete an account: it moves to Inactive Accounts with every record kept, and can be reactivated later.
r.post('/:id/delete', requirePerm('members'), async (req, res) => {
  const reason = String((req.body && req.body.reason) || '').trim().slice(0, 200); if (reason.length < 3) throw bad('Give a reason for deleting this account.');
  const u = await getDb()('users').where({ id: req.params.id }).first(); if (!u) throw new HttpError(404, 'Member not found.');
  await require('../lib/accounts').close(u, me(req), reason, { deleted: true, byAdmin: true });
  res.json({ ok: true });
});
module.exports = r;
