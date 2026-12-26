// Console > CMEs: applications, every CME's sales, commissions, unit bonuses and payout requests.
// Every admin role can view. Approving or suspending CMEs needs Member Services; paying commissions, fulfilling
// bonuses and voiding a commission need Payouts; the commission rate and bonus rules need Settings.
const express = require('express');
const { z } = require('zod');
const { getDb } = require('../db');
const { requireAdmin, requirePerm } = require('../lib/auth');
const { putSetting } = require('../lib/settings');
const M = require('../lib/marketers');
const activity = require('../lib/activity');
const r = express.Router();
r.use(requireAdmin);

r.get('/marketers', async (req, res) => {
  const db = getDb(); const R = await M.rules();
  const ms = await db('marketers').orderBy('created_at', 'desc');
  const members = await db('users').whereNotNull('marketer_id').groupBy('marketer_id').select('marketer_id').count({ n: '*' });
  const comms = await db('marketer_commissions').whereNot({ status: 'void' }).groupBy('marketer_id', 'status').select('marketer_id', 'status').sum({ amount: 'amount', units: 'units', purchase: 'purchase' });
  const buyers = await db('marketer_commissions').whereNot({ status: 'void' }).where({ kind: 'commission' }).groupBy('marketer_id').select('marketer_id').countDistinct({ n: 'user_id' });
  const ovr = await db('marketer_commissions').whereNot({ status: 'void' }).where({ kind: 'override' }).groupBy('marketer_id').select('marketer_id').sum({ a: 'amount' });
  const ownC = await db('marketer_commissions').whereNot({ status: 'void' }).where({ kind: 'commission' }).groupBy('marketer_id').select('marketer_id').sum({ a: 'amount' });
  const bons = await db('marketer_bonuses').groupBy('marketer_id').select('marketer_id').sum({ u: 'bonus_units', v: 'value' });
  const by = (rows, id) => rows.filter((x) => x.marketer_id === id);
  // what Smile ID said on each identity check still waiting, so the team sees the reason beside the name
  const open = ms.filter((m) => m.kyc_status && m.kyc_status !== 'verified').map((m) => m.id); const checks = open.length ? await db('marketer_kyc_checks').whereIn('marketer_id', open).orderBy('created_at', 'desc') : [];
  const latest = (id) => { const c = by(checks, id); return M.idInfoOf(c.find((x) => x.completed_at) || c[0]); };
  const list = ms.map((m) => {
    const c = by(comms, m.id); const s = (st) => c.filter((x) => !st || st.includes(x.status)).reduce((a, x) => a + Number(x.amount), 0);
    const b = by(bons, m.id)[0];
    return { ...M.viewMarketer(m), ...(open.includes(m.id) && latest(m.id) ? { idInfo: latest(m.id) } : {}), how: m.how, members: Number((by(members, m.id)[0] || {}).n || 0), buyers: Number((by(buyers, m.id)[0] || {}).n || 0),
      units: c.reduce((a, x) => a + Number(x.units), 0), sales: c.reduce((a, x) => a + Number(x.purchase), 0), commission: s(), available: s(['earned']), requested: s(['requested']), paid: s(['paid']),
      bonusUnits: b ? Number(b.u) : 0, bonusValue: b ? Number(b.v) : 0,
      own: Number((by(ownC, m.id)[0] || {}).a || 0), override: Number((by(ovr, m.id)[0] || {}).a || 0), recruits: ms.filter((x) => x.recruited_by === m.id).length,
      recruitedBy: (() => { const a = m.recruited_by && ms.find((x) => x.id === m.recruited_by); return a ? { id: a.id, name: a.name, code: M.codeLabel(a.closed_code || a.code) } : null; })() };
  });
  const payouts = await db('marketer_payouts as p').join('marketers as m', 'm.id', 'p.marketer_id').orderBy('p.created_at', 'desc').limit(500)
    .select('p.*', 'm.name', 'm.code', 'm.bank_name', 'm.bank_account', 'm.bank_account_name');
  const bonuses = await db('marketer_bonuses as b').join('marketers as m', 'm.id', 'b.marketer_id').orderBy('b.created_at', 'desc').limit(500).select('b.*', 'm.name', 'm.code');
  const T = (k) => list.reduce((a, x) => a + (x[k] || 0), 0);
  // under every CME not verified by Smile ID: Smile ID's reason, and Tafiki's note when ours held the result
  const why = await require('../lib/idreason').reasons('marketer', list.filter((x) => x.idCheck !== 'verified').map((x) => x.id));
  list.forEach((x) => { if (why[x.id]) x.idReason = why[x.id]; });
  res.json({ rules: R,
    totals: { marketers: list.length, active: list.filter((x) => x.status === 'active').length, pending: list.filter((x) => x.status === 'pending').length, members: T('members'), units: T('units'), sales: T('sales'), commission: T('commission'), own: T('own'), override: T('override'), recruited: list.filter((x) => x.recruitedBy).length, requested: T('requested'), paid: T('paid'), bonusUnits: T('bonusUnits') },
    marketers: list,
    payouts: payouts.map((p) => ({ id: p.id, marketerId: p.marketer_id, name: p.name, code: p.code, amount: Number(p.amount), status: p.status, reference: p.reference, reason: p.reason, at: p.created_at, decidedAt: p.decided_at,
      bank: p.bank_name ? { name: p.bank_name, account: p.bank_account, accountName: p.bank_account_name } : null })),
    bonuses: bonuses.map((b) => ({ id: b.id, marketerId: b.marketer_id, name: b.name, code: b.code, milestone: b.milestone, units: Number(b.bonus_units), value: Number(b.value), choice: b.choice, status: b.status, at: b.created_at, fulfilledAt: b.fulfilled_at })) });
});
r.get('/marketers/:id', async (req, res) => {
  const db = getDb(); const m = await db('marketers').where({ id: req.params.id }).first();
  if (!m) return res.status(404).json({ error: 'CME not found.' });
  const s = await M.summary(m, { full: true });
  res.json({ ...s, marketer: { ...s.marketer, how: m.how, photo: m.photo || null, bank: m.bank_name ? { name: m.bank_name, account: m.bank_account, accountName: m.bank_account_name } : null } });
});
const note = (req) => String((req.body && (req.body.note || req.body.reason)) || '').slice(0, 200);
for (const a of ['approve', 'reject', 'suspend', 'reactivate']) r.post('/marketers/:id/' + a, requirePerm('members'), async (req, res) => res.json({ marketer: M.viewMarketer(await M.decide(req.params.id, a, req.admin, note(req))) }));
// the team confirms a CME's identity by hand (after a call, or when Smile ID sent the check for review)
r.post('/marketers/:id/verify-id', requirePerm('members'), async (req, res) => {
  const db = require('../db').getDb(); const m = await db('marketers').where({ id: req.params.id }).first(); if (!m) return res.status(404).json({ error: 'CME not found.' });
  await db('marketers').where({ id: m.id }).update({ kyc_status: 'verified', ...(m.kyc_status !== 'verified' ? { kyc_by: 'team' } : {}), updated_at: new Date() });
  await require('../lib/activity').log({ type: 'admin', id: req.admin.id }, 'marketer.kyc_verified', { type: 'marketer', id: m.id }, { provider: 'Tafiki team' });
  if (m.kyc_status !== 'verified') { // the review is finished: the CME is told, and a CME still waiting is approved at once (one email says both)
    await db('marketer_kyc_checks').where({ marketer_id: m.id }).whereIn('status', ['pending', 'review']).update({ status: 'verified', completed_at: new Date() });
    const opened = m.status === 'pending' && await M.autoApprove(m.id);
    // not signed in yet because the email was never confirmed: the button confirms it and signs them in
    const enter = !opened && !m.email_verified && ['active', 'pending'].includes(m.status) ? `${M.portalUrl()}#confirm?t=${(await require('../lib/codes').issue('mk_email_link', 'marketer', m.id, { minutes: 3 * 24 * 60, token: true })).value}` : null;
    if (!opened) await require('../lib/mailer').sendEmail({ to: m.email, name: m.name.split(' ')[0], category: 'account', team: 'Tafiki Marketing', ref: m.code, subject: 'Your identity is verified', title: 'Your identity is verified',
      lead: 'Our team has finished reviewing your identity check and confirmed it. Thank you.', blocks: [{ type: 'kv', title: 'Identity check', rows: [['Name', m.name], ['CME code', M.codeLabel(m.code)], ['Approved by', 'Tafiki'], ['Result', 'Verified']] }],
      next: [enter ? 'Tap **Log in to my portal** below. It confirms your email and signs you straight in. It works once, for 3 days; after that, sign in and ask for a new link.' : m.status === 'active' ? 'Nothing more is needed. Keep sharing your link.' : 'Our team completes the review of your application and emails you once you are approved.'], cta: enter ? { label: 'Log in to my portal', url: enter } : { label: 'Open my portal', url: M.portalUrl() } });
  }
  res.json({ marketer: M.viewMarketer(await db('marketers').where({ id: m.id }).first()) });
});
// The welcome call is done: the CME's verified badge turns deep green (it is light green after Smile ID alone)
r.post('/marketers/:id/call-done', requirePerm('members'), async (req, res) => {
  const db = require('../db').getDb(); const m = await db('marketers').where({ id: req.params.id }).first(); if (!m) return res.status(404).json({ error: 'CME not found.' });
  if (!m.called_at) { await db('marketers').where({ id: m.id }).update({ called_at: new Date(), called_by: req.admin.id, updated_at: new Date() });
    await require('../lib/activity').log({ type: 'admin', id: req.admin.id }, 'marketer.call_done', { type: 'marketer', id: m.id }); }
  res.json({ marketer: M.viewMarketer(await db('marketers').where({ id: m.id }).first()) });
});
r.post('/marketer-payouts/:id/pay', requirePerm('payouts'), async (req, res) => res.json({ payout: await M.decidePayout(req.params.id, true, req.admin, { reference: req.body && req.body.reference }) }));
r.post('/marketer-payouts/:id/reject', requirePerm('payouts'), async (req, res) => res.json({ payout: await M.decidePayout(req.params.id, false, req.admin, { reason: note(req) }) }));
r.post('/marketer-bonuses/:id/fulfil', requirePerm('payouts'), async (req, res) => res.json({ bonus: await M.fulfilBonus(req.params.id, req.admin, note(req)) }));
r.post('/marketer-commissions/:id/void', requirePerm('payouts'), async (req, res) => res.json({ commission: await M.voidCommission(req.params.id, req.admin, note(req)) }));
r.get('/settings/marketers', async (req, res) => res.json({ rules: await M.rules() }));
r.put('/settings/marketers', requirePerm('settings'), async (req, res) => {
  const d = z.object({ commissionPct: z.number().min(0).max(20), repeatPct: z.number().min(0).max(20).optional(), overridePct: z.number().min(0).max(5).optional(), overrideRepeatPct: z.number().min(0).max(5).optional(), bonusEvery: z.number().int().min(1).max(10000), bonusUnits: z.number().min(0).max(100), extraAt100: z.number().min(0).max(100).optional(),
    minPayout: z.number().int().min(0).max(100000000).optional(), open: z.boolean().optional() }).parse(req.body);
  await putSetting('marketers', d);
  await activity.log({ type: 'admin', id: req.admin.id }, 'settings.marketers', { type: 'settings', id: 'marketers' }, d);
  res.json({ rules: await M.rules() });
});
module.exports = r;
