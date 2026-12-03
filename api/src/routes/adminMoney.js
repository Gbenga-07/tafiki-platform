// Console: payouts per package, withdrawals, redemptions, identity checks, analytics.
const express = require('express');
const { z } = require('zod');
const { getDb } = require('../db');
const { requireAdmin, requirePerm } = require('../lib/auth');
const payouts = require('../lib/payouts');
const r = express.Router();
r.use(requireAdmin);
const me = (req) => ({ type: 'admin', id: req.admin.id });
r.get('/payouts', async (req, res) => { let q = getDb()('payout_runs as r').join('packages as p', 'p.id', 'r.package_id').select('r.*', 'p.name as package_name').orderBy('r.created_at', 'desc'); if (req.query.packageId) q = q.where('r.package_id', req.query.packageId); res.json({ runs: await q }); });
r.get('/payouts/:packageId/preview', async (req, res) => { const c = await payouts.calculate(req.params.packageId, Number(req.query.profit || 0)); const t = await require('../lib/terms').getTerms(); res.json({ preview: c, suggestedProfit: Math.round(c.units * t.unitPrice * 0.2 * 3) }); });
r.post('/payouts/:packageId', requirePerm('payouts'), async (req, res) => { const d = z.object({ profit: z.number().int().min(0), note: z.string().max(200).optional() }).parse(req.body); res.status(201).json({ run: await payouts.run(req.params.packageId, d.profit, me(req), d.note) }); });
r.get('/withdrawals', async (req, res) => { let q = getDb()('withdrawals as w').join('users as u', 'u.id', 'w.user_id').select('w.*', 'u.name as member').orderBy('w.created_at', 'desc').limit(1000); if (req.query.status) q = q.where('w.status', req.query.status); res.json({ withdrawals: await q }); });
r.post('/withdrawals/:id/pay', requirePerm('payouts'), async (req, res) => res.json({ withdrawal: await payouts.decideWithdrawal(req.params.id, true, me(req), { transferReference: String((req.body && req.body.transferReference) || '').trim() }) }));
r.post('/withdrawals/:id/reject', requirePerm('payouts'), async (req, res) => res.json({ withdrawal: await payouts.decideWithdrawal(req.params.id, false, me(req), { reason: String((req.body && req.body.reason) || '').slice(0, 160) }) }));
r.get('/redemptions', async (req, res) => res.json({ redemptions: await getDb()('redemptions as d').join('holdings as h', 'h.id', 'd.holding_id').join('users as u', 'u.id', 'd.user_id').select('d.*', 'h.ref', 'h.units', 'u.name as member').orderBy('d.created_at', 'desc') }));
r.post('/redemptions/:id/settle', requirePerm('payouts'), async (req, res) => res.json({ redemption: await payouts.settleRedemption(req.params.id, me(req)) }));
// Referrals: every referral with both members, the first purchase and the bonus. View-only, for every admin role.
r.get('/referrals', async (req, res) => {
  const db = getDb();
  let q = db('referrals as f').join('users as a', 'a.id', 'f.referrer_id').join('users as b', 'b.id', 'f.referred_id')
    .leftJoin('holdings as h', 'h.id', 'f.holding_id').leftJoin('packages as p', 'p.id', 'h.package_id')
    .select('f.*', 'a.name as a_name', 'a.email as a_email', 'a.closed_email as a_cemail', 'a.coop_no as a_coop', 'a.ref_code as a_code', 'a.ref_slug as a_slug',
      'b.name as b_name', 'b.email as b_email', 'b.closed_email as b_cemail', 'b.coop_no as b_coop', 'b.kyc_status as b_kyc', 'h.ref as h_ref', 'h.units as h_units', 'p.name as p_name')
    .orderBy('f.created_at', 'desc').limit(5000);
  if (req.query.status) q = q.where('f.status', req.query.status);
  if (req.query.referrerId) q = q.where('f.referrer_id', req.query.referrerId);
  const rows = await q; const n = (v) => (v == null ? null : Number(v));
  const referrals = rows.map((x) => ({ id: x.id, status: x.status, joinedAt: x.created_at, creditedAt: x.credited_at, releasedAt: x.released_at, purchase: n(x.purchase), bonus: n(x.bonus), paidNow: n(x.paid_now) || 0,
    holdingRef: x.h_ref || null, units: n(x.h_units), packageName: x.p_name || null,
    referrer: { id: x.referrer_id, name: x.a_name, email: x.a_cemail || x.a_email, coopNo: x.a_coop, code: x.a_slug || x.a_code },
    referred: { id: x.referred_id, name: x.b_name, email: x.b_cemail || x.b_email, coopNo: x.b_coop, kycStatus: x.b_kyc } }));
  const sum = (k, st) => referrals.filter((x) => !st || st.includes(x.status)).reduce((s, x) => s + (x[k] || 0), 0);
  res.json({ bonusPct: require('../lib/referrals').BONUS_PCT * 100, totals: { signups: referrals.length, bought: referrals.filter((x) => x.status !== 'joined').length,
    purchases: sum('purchase'), bonuses: sum('bonus', ['locked', 'released']), locked: sum('bonus', ['locked']) - sum('paidNow', ['locked']), unlocked: sum('bonus', ['locked', 'released']) - (sum('bonus', ['locked']) - sum('paidNow', ['locked'])),
    referrers: new Set(referrals.map((x) => x.referrer.id)).size }, referrals });
});
r.get('/wallet-tx', async (req, res) => { let q = getDb()('wallet_tx').orderBy('created_at', 'desc').limit(Math.min(5000, +(req.query.limit || 2000))); if (req.query.userId) q = q.where({ user_id: req.query.userId }); res.json({ transactions: await q }); });
r.get('/kyc', async (req, res) => { let q = getDb()('kyc_checks as k').join('users as u', 'u.id', 'k.user_id').select('k.id', 'k.user_id', 'u.name', 'u.role', 'k.product', 'k.id_type', 'k.status', 'k.result_code', 'k.result_text', 'k.confidence', 'k.actions', 'k.created_at', 'k.completed_at').orderBy('k.created_at', 'desc').limit(500); if (req.query.status) q = q.where('k.status', req.query.status); res.json({ checks: await q }); });
r.get('/analytics', async (req, res) => {
  const db = getDb(); const months = []; const d = new Date(); d.setUTCDate(1);
  for (let i = 9; i >= 0; i--) { const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)); months.push(m.toISOString().slice(0, 7)); }
  const key = (x) => (x ? new Date(x).toISOString().slice(0, 7) : null);
  const conf = await db('holdings').whereIn('status', ['reserved', 'active', 'redeem']).select('amount', 'units', 'paid_at', 'user_id');
  const delivered = await db('deliveries').where({ status: 3 }).select('value', 'delivered_at', 'kind');
  const rem = await db('remittances').where({ status: 'confirmed' }).select('amount', 'confirmed_at');
  const pay = await db('payout_runs').select('investors_total', 'created_at');
  const series = (rows, dateKey, valKey) => months.map((m) => rows.filter((r) => key(r[dateKey]) === m).reduce((a, r) => a + Number(r[valKey]), 0));
  let run = conf.filter((h) => key(h.paid_at) && key(h.paid_at) < months[0]).reduce((a, h) => a + Number(h.amount), 0);
  const newCap = series(conf, 'paid_at', 'amount'); const capital = newCap.map((v) => (run += v));
  const fees = await db('memberships').select('amount', 'created_at', 'user_id'); // membership fees: separate from unit capital, earn no returns
  const statusRows = await db('holdings').whereNot({ status: 'cancelled' }).select('status').sum({ units: 'units' }).groupBy('status');
  res.json({ months, capitalRaised: capital, newCapital: newCap, stockDelivered: series(delivered, 'delivered_at', 'value'), remittanceConfirmed: series(rem, 'confirmed_at', 'amount'), payoutsToHolders: series(pay, 'created_at', 'investors_total'), membershipFees: series(fees, 'created_at', 'amount'),
    totals: { capital: conf.reduce((a, h) => a + Number(h.amount), 0), units: conf.reduce((a, h) => a + h.units, 0), unitHolders: new Set(conf.map((h) => h.user_id)).size, stockDelivered: delivered.reduce((a, x) => a + Number(x.value), 0), payouts: pay.reduce((a, x) => a + Number(x.investors_total), 0), membershipFees: fees.reduce((a, x) => a + Number(x.amount), 0), paidMembers: new Set(fees.map((x) => x.user_id)).size },
    unitsByStatus: Object.fromEntries(statusRows.map((s) => [s.status, Number(s.units)])) });
});
r.get('/memberships', async (req, res) => res.json({ memberships: await getDb()('memberships as m').join('users as u', 'u.id', 'm.user_id').join('payments as y', 'y.id', 'm.payment_id')
  .select('m.id', 'm.amount', 'm.period_start', 'm.period_end', 'm.created_at', 'u.id as user_id', 'u.name as member', 'u.coop_no', 'y.reference').orderBy('m.created_at', 'desc').limit(2000) }));
module.exports = r;
