// Console > Incomplete registrations: members and CMEs who started signing up but never finished (email not
// confirmed, or identity not started, not finished or failed), so the team can delete them by hand. Someone whose
// identity result is waiting for the team's review has done their part and is not listed (they are in 'ID in Review'). A delete removes the account for good,
// with its photo, identity checks, sign-in codes and sessions. It is refused for anyone who has bought or paid for
// anything, holds money, has members or recruits, or has finished both steps: those accounts are never "incomplete".
// Needs Member Services. Every delete is written to the activity log with the name and email.
const express = require('express');
const { getDb } = require('../db');
const { requireAdmin, requirePerm } = require('../lib/auth');
const activity = require('../lib/activity');
const r = express.Router();
r.use(requireAdmin);
const me = (req) => ({ type: 'admin', id: req.admin.id });
const { HttpError } = require('../lib/util');
const yes = (v) => v === true || v === 1 || v === '1';

// what is still missing, in plain words
function memberStep(u) {
  if (!yes(u.email_verified)) return { step: 'email', label: 'Email not confirmed' };
  const k = u.kyc_status || 'none';
  if (k === 'review') return { step: 'review', label: 'Identity waiting for the team' };
  if (k === 'pending') return { step: 'started', label: 'Identity check started, not finished' };
  if (k === 'failed' || k === 'rejected') return { step: 'failed', label: 'Identity check failed' };
  return { step: 'identity', label: 'Identity check not started' };
}
// A member stays 'pending' until verified, so what is missing is read from their latest Smile ID check. A pass verifies
// them at once and they leave this list; only a result Smile ID could not pass needs the team (needsReview).
function memberMissing(u, why) {
  const s = memberStep(u), st = why && why.state; if (s.step !== 'started') return s;
  if (st === 'none') return { step: 'identity', label: 'Identity check not started' };
  if (st && st !== 'pending') return { step: 'check', label: 'Smile ID could not verify them', needsReview: true };
  return s;
}
const cmeStep = (m) => !yes(m.email_verified) ? { step: 'email', label: 'Email not confirmed' }
  : m.kyc_status === 'review' ? { step: 'review', label: 'Identity waiting for the team' }
  : m.kyc_status === 'pending' ? { step: 'started', label: 'Identity check started, not finished' }
  : { step: 'identity', label: 'Identity check not started' };

// reasons a member cannot be deleted from here (empty = can be deleted)
async function memberBlocks(db, u) {
  const out = []; const has = async (t, w) => !!(await db(t).where(w).first());
  if (yes(u.email_verified) && u.kyc_status === 'verified') out.push('This member finished registering.');
  else if (yes(u.email_verified) && u.kyc_status === 'review') out.push('Their identity check is waiting for your review.');
  if (await has('holdings', { user_id: u.id })) out.push('They have chosen or bought units.');
  if (await has('payments', { user_id: u.id })) out.push('They have made a payment.');
  if (await has('wallet_tx', { user_id: u.id })) out.push('They have wallet history.');
  if (await has('withdrawals', { user_id: u.id })) out.push('They have a withdrawal.');
  if (await has('redemptions', { user_id: u.id })) out.push('They have a redemption.');
  if (await has('memberships', { user_id: u.id })) out.push('They have paid a membership fee.');
  if (await has('referrals', { referrer_id: u.id }) || await has('users', { referred_by: u.id })) out.push('Other members joined through their link.');
  return out;
}
async function cmeBlocks(db, m) {
  const out = []; const has = async (t, w) => !!(await db(t).where(w).first());
  if (m.status !== 'pending') out.push('This CME is no longer an application (' + m.status + ').');
  if (yes(m.email_verified) && m.kyc_status === 'verified') out.push('This CME finished registering and is waiting for approval.');
  else if (yes(m.email_verified) && m.kyc_status === 'review') out.push('Their identity check is waiting for your review.');
  if (await has('users', { marketer_id: m.id })) out.push('Members joined through their link.');
  if (await has('marketer_commissions', { marketer_id: m.id })) out.push('They have commission.');
  if (await has('marketer_payouts', { marketer_id: m.id }) || await has('marketer_bonuses', { marketer_id: m.id })) out.push('They have payouts or bonuses.');
  if (await has('marketers', { recruited_by: m.id })) out.push('Other CMEs joined through their recruitment link.');
  return out;
}

r.get('/incomplete/members', async (req, res) => {
  const db = getDb();
  const rows = await db('users').where({ role: 'investor' }).whereNot({ status: 'closed' })
    .where((q) => q.where((w) => w.whereNull('email_verified').orWhere('email_verified', false)).orWhere((w) => w.whereNull('kyc_status').orWhereNotIn('kyc_status', ['verified', 'review'])))
    .orderBy('created_at', 'desc').limit(1000)
    .select('id', 'name', 'email', 'phone', 'city', 'email_verified', 'kyc_status', 'created_at', 'marketer_id');
  const cmes = rows.some((u) => u.marketer_id) ? Object.fromEntries((await db('marketers').whereIn('id', [...new Set(rows.map((u) => u.marketer_id).filter(Boolean))]).select('id', 'name')).map((m) => [m.id, m.name])) : {};
  const out = []; const why = await require('../lib/idreason').reasons('user', rows.map((u) => u.id));
  for (const u of rows) { const b = await memberBlocks(db, u);
    out.push({ id: u.id, name: u.name, email: u.email, phone: u.phone, city: u.city, registeredAt: u.created_at, ...memberMissing(u, why[u.id]), idReason: why[u.id], via: u.marketer_id ? cmes[u.marketer_id] || null : null, canDelete: !b.length, blockedBy: b }); }
  res.json({ members: out });
});
r.post('/incomplete/members/:id/delete', requirePerm('members'), async (req, res) => {
  const db = getDb(); const u = await db('users').where({ id: req.params.id, role: 'investor' }).first();
  if (!u) throw new HttpError(404, 'Member not found. They may already have been deleted.');
  const b = await memberBlocks(db, u); if (b.length) throw new HttpError(409, 'This account cannot be deleted here. ' + b.join(' '));
  await db.transaction(async (trx) => {
    const chats = await trx('chats').where({ user_id: u.id }).pluck('id');
    if (chats.length) { await trx('chat_messages').whereIn('chat_id', chats).del(); await trx('chats').whereIn('id', chats).del(); }
    await trx('referrals').where({ referred_id: u.id }).del();
    for (const [t, w] of [['kyc_checks', { user_id: u.id }], ['user_photos', { user_id: u.id }], ['codes', { subject_id: u.id }], ['sessions', { actor_id: u.id }]]) await trx(t).where(w).del();
    await trx('users').where({ id: u.id }).del();
  });
  await activity.log(me(req), 'member.incomplete_deleted', { type: 'user', id: u.id }, { name: u.name, email: u.email, step: memberStep(u).label });
  res.json({ ok: true });
});

r.get('/incomplete/cmes', async (req, res) => {
  const db = getDb();
  const rows = await db('marketers').where({ status: 'pending' })
    .where((q) => q.where((w) => w.whereNull('email_verified').orWhere('email_verified', false)).orWhere((w) => w.whereNull('kyc_status').orWhereNotIn('kyc_status', ['verified', 'review'])))
    .orderBy('created_at', 'desc').limit(1000)
    .select('id', 'name', 'email', 'phone', 'city', 'state', 'code', 'status', 'email_verified', 'kyc_status', 'created_at', 'recruited_by');
  const recs = rows.some((m) => m.recruited_by) ? Object.fromEntries((await db('marketers').whereIn('id', [...new Set(rows.map((m) => m.recruited_by).filter(Boolean))]).select('id', 'name')).map((m) => [m.id, m.name])) : {};
  const out = []; const why = await require('../lib/idreason').reasons('marketer', rows.map((m) => m.id));
  for (const m of rows) { const b = await cmeBlocks(db, m);
    out.push({ id: m.id, name: m.name, email: m.email, phone: m.phone, city: [m.city, m.state].filter(Boolean).join(', ') || null, code: m.code, registeredAt: m.created_at, ...cmeStep(m), idReason: why[m.id], via: m.recruited_by ? recs[m.recruited_by] || null : null, canDelete: !b.length, blockedBy: b }); }
  res.json({ cmes: out });
});
r.post('/incomplete/cmes/:id/delete', requirePerm('members'), async (req, res) => {
  const db = getDb(); const m = await db('marketers').where({ id: req.params.id }).first();
  if (!m) throw new HttpError(404, 'CME not found. They may already have been deleted.');
  const b = await cmeBlocks(db, m); if (b.length) throw new HttpError(409, 'This CME cannot be deleted here. ' + b.join(' '));
  await db.transaction(async (trx) => {
    for (const [t, w] of [['marketer_kyc_checks', { marketer_id: m.id }], ['codes', { subject_id: m.id }], ['sessions', { actor_id: m.id }]]) await trx(t).where(w).del();
    await trx('marketers').where({ id: m.id }).del();
  });
  await activity.log(me(req), 'marketer.incomplete_deleted', { type: 'marketer', id: m.id }, { name: m.name, email: m.email, step: cmeStep(m).label });
  res.json({ ok: true });
});
module.exports = r;
