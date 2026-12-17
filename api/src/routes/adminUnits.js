// Console: packages, unit holdings, transfer confirmations, investment terms and the unit package.
const express = require('express');
const { z } = require('zod');
const { getDb } = require('../db');
const { uuid, bad, HttpError } = require('../lib/util');
const { requireAdmin, requirePerm } = require('../lib/auth');
const { getTerms, getUnitPackage, packValue, putSetting, getSetting } = require('../lib/terms');
const units = require('../lib/units');
const { shape } = require('./packages');
const activity = require('../lib/activity');
const { sendEmail } = require('../lib/mailer');
const K = require('../lib/emailkit');
const r = express.Router();
r.use(requireAdmin);
const me = (req) => ({ type: 'admin', id: req.admin.id });

r.get('/packages', async (req, res) => { const ps = await getDb()('packages').orderBy('created_at'); res.json({ packages: await Promise.all(ps.map(async (p) => ({ ...(await shape(p)), storeUserId: p.store_user_id }))) }); });
const Pkg = z.object({ name: z.string().trim().regex(/^FOODCORE\s+\S/i, 'Package names start with FOODCORE.').max(120), area: z.string().trim().min(3).max(160), city: z.string().trim().min(2).max(80), state: z.string().trim().max(40).optional(), route: z.string().trim().max(80).optional(), targetOpen: z.string().trim().max(40).optional(), unitsTotal: z.number().int().optional(), announce: z.boolean().optional(), storeUserId: z.string().max(36).optional() });
r.post('/packages', requirePerm('packages'), async (req, res) => {
  const d = Pkg.parse(req.body); const t = await getTerms(); const id = uuid();
  if (d.unitsTotal !== undefined && d.unitsTotal !== t.unitsPerPackage) throw bad(`Every package has ${t.unitsPerPackage} units.`);
  if (d.storeUserId) { // a mart chosen from the list: it must be open and not already funding or trading a package
    const st = await getDb()('users').where({ id: d.storeUserId, role: 'retailer' }).first();
    if (!st || st.status === 'closed' || st.deleted) throw bad('That FOODCORE Mart account was not found.');
    const busy = await getDb()('packages').where({ store_user_id: st.id }).whereNull('deleted_at').whereIn('stage', ['funding', 'full', 'trading']).first();
    if (busy) throw bad(`${st.shop || 'This mart'} already has a package (${busy.name}) in ${busy.stage === 'trading' ? 'trading' : 'funding'}.`);
  }
  await getDb()('packages').insert({ id, name: d.name, area: d.area, city: d.city, state: d.state || 'Oyo', route: d.route || null, target_open: d.targetOpen || null, units_total: t.unitsPerPackage, unit_price: t.unitPrice, store_user_id: d.storeUserId || null });
  await activity.log(me(req), 'package.created', { type: 'package', id }, { name: d.name });
  const made = await require('../lib/marts').ensureMart(getDb(), await getDb()('packages').where({ id }).first());
  if (made.created) await activity.log(me(req), 'mart.auto_created', { type: 'user', id: made.store.id }, { package: id, shop: made.store.shop });
  // a new package is open for funding straight away: tell every member once, unless the admin unticked it
  const told = req.body && req.body.announce === false ? { members: 0, cmes: 0 } : await require('../lib/announce').announceCounts(id, me(req)); const announced = told.members;
  const pkg = await getDb()('packages').where({ id }).first();
  res.status(201).json({ package: { ...(await shape(pkg)), storeUserId: pkg.store_user_id }, mart: { id: made.store.id, name: made.store.shop, created: made.created }, announced, announcedCmes: told.cmes });
});
r.patch('/packages/:id', requirePerm('packages'), async (req, res) => {
  const d = Pkg.partial().parse(req.body); const db = getDb(); const p = await db('packages').where({ id: req.params.id }).first(); if (!p) throw new HttpError(404, 'Package not found.');
  if (p.deleted_at) throw bad('Restore this package before editing it.');
  const upd = {}; for (const [k, c] of [['name', 'name'], ['area', 'area'], ['city', 'city'], ['state', 'state'], ['route', 'route'], ['targetOpen', 'target_open']]) if (d[k] !== undefined) upd[c] = d[k];
  if (d.unitsTotal !== undefined && d.unitsTotal !== p.units_total) throw bad(`Every package has ${p.units_total} units. Stores open only when all of them are confirmed.`);
  if (d.storeUserId !== undefined) { // assign the FOODCORE Mart that will receive this package's stock
    const st = await db('users').where({ id: d.storeUserId, role: 'retailer' }).first(); if (!st) throw bad('That FOODCORE Mart account was not found.');
    if (p.stage === 'trading' && p.store_user_id && p.store_user_id !== st.id) throw bad('This package is already trading with another mart.');
    upd.store_user_id = st.id;
  }
  if (Object.keys(upd).length) await db('packages').where({ id: p.id }).update(upd);
  if (upd.store_user_id && p.store_user_id && p.store_user_id !== upd.store_user_id && await require('../lib/marts').retirePlaceholder(db, p.store_user_id, req.admin.name))
    await activity.log(me(req), 'mart.placeholder_retired', { type: 'user', id: p.store_user_id }, { package: p.name, replacedBy: upd.store_user_id });
  await activity.log(me(req), 'package.updated', { type: 'package', id: p.id }, upd);
  res.json({ package: await shape(await db('packages').where({ id: p.id }).first()) });
});
// Suspend: no new units are sold; existing stakes, deliveries and payouts carry on. Resume undoes it.
const pkgOr404 = async (id) => { const p = await getDb()('packages').where({ id }).first(); if (!p) throw new HttpError(404, 'Package not found.'); return p; };
const Reason = z.object({ reason: z.string().trim().max(300).optional() });
r.post('/packages/:id/suspend', requirePerm('packages'), async (req, res) => {
  const d = Reason.parse(req.body || {}); const p = await pkgOr404(req.params.id); const db = getDb();
  if (p.deleted_at) throw bad('This package has been deleted.');
  if (!(await db('packages').where({ id: p.id }).whereNull('suspended_at').update({ suspended_at: new Date(), suspended_by: req.admin.name, suspend_reason: d.reason || null }))) throw bad('This package is already suspended.');
  await activity.log(me(req), 'package.suspended', { type: 'package', id: p.id }, { name: p.name, reason: d.reason || null });
  res.json({ package: await shape(await db('packages').where({ id: p.id }).first()) });
});
r.post('/packages/:id/resume', requirePerm('packages'), async (req, res) => {
  const p = await pkgOr404(req.params.id); const db = getDb();
  if (p.deleted_at) throw bad('Restore this package first.');
  if (!(await db('packages').where({ id: p.id }).whereNotNull('suspended_at').update({ suspended_at: null, suspended_by: null, suspend_reason: null }))) throw bad('This package is not suspended.');
  await activity.log(me(req), 'package.resumed', { type: 'package', id: p.id }, { name: p.name });
  res.json({ package: await shape(await db('packages').where({ id: p.id }).first()) });
});
// Delete is soft: the package is hidden everywhere and every record is kept. Only a package nobody holds units in can be deleted.
r.delete('/packages/:id', requirePerm('packages'), async (req, res) => {
  const d = Reason.parse(req.body || {}); const p = await pkgOr404(req.params.id); const db = getDb();
  if (p.deleted_at) throw bad('This package is already deleted.');
  if (p.stage === 'trading') throw bad('A trading package cannot be deleted. Suspend it instead.');
  const held = await units.unitsTaken(p.id);
  if (held) throw bad(`${held} unit${held > 1 ? 's are' : ' is'} held or being paid for in this package. Suspend it instead, or wait until they are released.`);
  if (!(await db('packages').where({ id: p.id }).whereNull('deleted_at').update({ deleted_at: new Date(), deleted_by: req.admin.name, delete_reason: d.reason || null, suspended_at: p.suspended_at || new Date() }))) throw bad('This package is already deleted.');
  await activity.log(me(req), 'package.deleted', { type: 'package', id: p.id }, { name: p.name, reason: d.reason || null });
  res.json({ ok: true });
});
r.post('/packages/:id/restore', requirePerm('packages'), async (req, res) => {
  const p = await pkgOr404(req.params.id); const db = getDb();
  if (!(await db('packages').where({ id: p.id }).whereNotNull('deleted_at').update({ deleted_at: null, deleted_by: null, delete_reason: null }))) throw bad('This package is not deleted.');
  await activity.log(me(req), 'package.restored', { type: 'package', id: p.id }, { name: p.name });
  res.json({ package: await shape(await db('packages').where({ id: p.id }).first()) }); // comes back suspended, so nothing is sold until it is resumed
});
r.post('/packages/:id/open', requirePerm('packages'), async (req, res) => { const p = await units.openPackage(req.params.id, req.body && req.body.storeUserId, me(req)); const ds = await require('../lib/ops').deliveriesForPackage(p.id, me(req)); res.json({ package: await shape(p), deliveries: ds.map((d) => d.code) }); });

r.get('/holdings', async (req, res) => {
  let q = getDb()('holdings as h').join('users as u', 'u.id', 'h.user_id').join('packages as p', 'p.id', 'h.package_id')
    .select('h.*', 'u.name as holder', 'u.email as holder_email', 'u.kyc_status', 'p.name as package_name',
      getDb().raw("(select coalesce(max(y.fee_amount), 0) from payments y where y.holding_id = h.id and y.status in ('success', 'pending_review', 'refund_due')) as membership_fee"),
      getDb().raw('(select max(y.created_at) from payments y where y.holding_id = h.id) as last_payment_at'),
      getDb().raw("(select max(y.reference) from payments y where y.holding_id = h.id and y.status in ('success', 'refund_due')) as pay_ref")).orderBy('h.created_at', 'desc').limit(1000);
  if (req.query.status) q = q.where('h.status', req.query.status);
  if (req.query.packageId) q = q.where('h.package_id', req.query.packageId);
  res.json({ holdings: await q, releaseAfterHours: units.releaseAfterHours() });
});
r.post('/holdings/:id/release', requirePerm('payments'), async (req, res) => {
  const h = await units.releaseUnconfirmed(req.params.id, me(req));
  res.json({ holding: { id: h.id, ref: h.ref, status: h.status } });
});
// Money that has come in, by how it was paid: Flutterwave, bank transfer to escrow, or USDT. Counts payments that were
// confirmed (including any now waiting to be refunded). The membership fee part is shown apart from unit capital.
async function receivedByMethod() {
  const rows = await getDb()('payments').whereIn('status', ['success', 'refund_due']).groupBy('provider', 'asset')
    .select('provider', 'asset').count({ n: '*' }).sum({ amount: 'amount', fees: 'fee_amount', usdt: 'asset_amount' });
  const out = {}; const add = (k, r) => { const o = out[k] || (out[k] = { count: 0, amount: 0, fees: 0, usdt: 0 }); o.count += Number(r.n) || 0; o.amount += Number(r.amount) || 0; o.fees += Number(r.fees) || 0; o.usdt += Number(r.usdt) || 0; };
  for (const k of ['flutterwave', 'transfer', 'usdt']) out[k] = { count: 0, amount: 0, fees: 0, usdt: 0 };
  for (const r of rows) add(r.asset === 'usdt' ? 'usdt' : r.provider, r);
  return out;
}
r.get('/payments', async (req, res) => {
  let q = getDb()('payments as y').join('holdings as h', 'h.id', 'y.holding_id').join('users as u', 'u.id', 'y.user_id').select('y.id', 'y.reference', 'y.provider', 'y.amount', 'y.fee_amount', 'y.fee_status', 'y.status', 'y.channel', 'y.created_at', 'y.verified_at', 'y.asset', 'y.asset_amount', 'y.asset_rate', 'y.asset_network', 'y.asset_txid', 'h.ref', 'h.units', 'u.name as payer').orderBy('y.created_at', 'desc').limit(1000);
  if (req.query.status) q = q.where('y.status', req.query.status);
  res.json({ payments: await q, received: await receivedByMethod() });
});
// Record of payments that did not go through: rejected by Finance in the console, failed at Flutterwave or Paystack,
// or never completed (reservation expired, units released after the waiting time, checkout could not start).
r.get('/payments/unsuccessful', async (req, res) => {
  const db = getDb();
  let q = db('payments as y').join('holdings as h', 'h.id', 'y.holding_id').join('users as u', 'u.id', 'y.user_id').leftJoin('packages as p', 'p.id', 'h.package_id')
    .whereIn('y.status', ['rejected', 'failed'])
    .select('y.id', 'y.reference', 'y.provider', 'y.amount', 'y.fee_amount', 'y.status', 'y.created_at', 'y.closed_source', 'y.closed_reason', 'y.closed_by_name', 'y.closed_at',
      'h.id as holding_id', 'h.ref as holding_ref', 'h.units', 'h.status as holding_status', 'u.id as user_id', 'u.name as member', 'u.email as member_email', 'p.name as package_name')
    .orderByRaw('coalesce(y.closed_at, y.created_at) desc').limit(Math.min(5000, Number(req.query.limit) || 2000));
  const kind = req.query.kind;
  if (kind === 'rejected') q = q.where('y.status', 'rejected');
  else if (kind === 'gateway') q = q.whereIn('y.closed_source', ['flutterwave', 'paystack']);
  else if (kind === 'lapsed') q = q.where('y.status', 'failed').where((w) => w.whereNotIn('y.closed_source', ['flutterwave', 'paystack']).orWhereNull('y.closed_source'));
  const rows = await q;
  const outcome = (r) => (r.status === 'rejected' ? 'rejected' : ['flutterwave', 'paystack'].includes(r.closed_source) ? 'gateway' : 'lapsed');
  const payments = rows.map((r) => ({ ...r, outcome: outcome(r) }));
  const all = await db('payments').whereIn('status', ['rejected', 'failed']).select('status', 'closed_source', 'amount');
  const sum = (f) => { const x = all.filter(f); return { count: x.length, amount: x.reduce((a, r) => a + Number(r.amount), 0) }; };
  res.json({ payments, totals: { rejected: sum((r) => r.status === 'rejected'), gateway: sum((r) => r.status === 'failed' && ['flutterwave', 'paystack'].includes(r.closed_source)), lapsed: sum((r) => r.status === 'failed' && !['flutterwave', 'paystack'].includes(r.closed_source)) } });
});
r.post('/payments/:id/confirm', requirePerm('payments'), async (req, res) => {
  const pay = await getDb()('payments').where({ id: req.params.id }).first(); if (!pay) throw new HttpError(404, 'Payment not found.');
  if (pay.provider !== 'transfer' || !['pending_review', 'initialized'].includes(pay.status)) throw bad('Only bank transfers and USDT payments waiting for review can be confirmed here.');
  const h = await units.markPaymentSuccess(pay, { channel: pay.asset === 'usdt' ? `usdt_${String(pay.asset_network || '').toLowerCase()}` : 'bank_transfer', by: req.admin.id, mustWin: true });
  await activity.log(me(req), 'payment.confirmed', { type: 'payment', id: pay.id }, { reference: pay.reference });
  res.json({ holding: { id: h.id, ref: h.ref, status: h.status } });
});
r.post('/payments/:id/reject', requirePerm('payments'), async (req, res) => {
  const db = getDb(); const pay = await db('payments').where({ id: req.params.id }).first(); if (!pay) throw new HttpError(404, 'Payment not found.');
  if (pay.status === 'success') throw bad('A successful payment cannot be rejected here.');
  if (pay.status === 'rejected') throw bad('This payment has already been rejected.');
  const reason = String((req.body && req.body.reason) || '').trim().slice(0, 200) || (pay.asset === 'usdt' ? 'USDT not found in the Tafiki wallet' : 'Transfer not found in the escrow account');
  await db('payments').where({ id: pay.id }).update({ status: 'rejected', confirmed_by: req.admin.id, closed_source: 'console', closed_reason: reason, closed_by_name: req.admin.name, closed_at: new Date() });
  await db('holdings').where({ id: pay.holding_id }).update({ status: 'cancelled', cancel_reason: reason });
  const h = await db('holdings').where({ id: pay.holding_id }).first(); const u = await db('users').where({ id: h.user_id }).first();
  await sendEmail({ to: u.email, name: u.name.split(' ')[0], category: 'units', ref: h.ref, subject: `We could not confirm the payment for ${h.ref}`, title: 'We could not confirm your payment',
    lead: `We could not find your payment for **${h.ref}** in the ${pay.asset === 'usdt' ? 'Tafiki USDT wallet' : 'escrow account'}, so the purchase has been cancelled.`,
    blocks: [{ type: 'kv', title: 'Payment', rows: [['Stake reference', h.ref], ['Units', K.units(h.units)], ['Amount', K.N(pay.amount)], ['Payment reference', pay.reference], ['Reason', reason], ['Checked', K.when()]] },
      { type: 'note', tone: 'warn', title: 'Did you send the money?', text: pay.asset === 'usdt' ? 'Reply to this email with the **transaction ID** from your wallet or exchange. We will check again and either confirm your units or refund you.' : 'Reply to this email with your **proof of transfer** (bank receipt or slip). We will check again and either confirm your units or refund you in full.' }],
    next: ['If you made the transfer, reply to this email with your proof of transfer quoting **' + h.ref + '**.', 'We check again and email you once your units are confirmed or your money is refunded.', 'If you did not pay, nothing more is needed. You can buy units again from your Tafiki account while units are open.'] });
  await activity.log(me(req), 'payment.rejected', { type: 'payment', id: pay.id }, { reason });
  res.json({ ok: true });
});

r.get('/settings/terms', async (req, res) => res.json({ terms: await getTerms(), escrow: require('../lib/terms').escrowView(await getSetting('escrow')), usdt: await require('../lib/usdt').settings() }));
const Terms = z.object({ unitPrice: z.number().int().min(10000), unitsPerPackage: z.number().int().min(1).max(200), targetPerCycle: z.number().min(0).max(0.5), cycleDays: z.number().int().min(7).max(365), coverFloor: z.number().min(1).max(3), reservePct: z.number().min(0).max(0.5), capPct: z.number().min(0).max(1), minHoldMonths: z.number().int().min(0).max(60), reservationHours: z.number().int().min(1).max(168), membershipFee: z.number().int().min(0).max(1000000), membershipMonths: z.number().int().min(1).max(36), markup: z.number().min(0.01).max(1), cyclesPerMonth: z.number().min(0.1).max(10) }).partial();
r.put('/settings/terms', requirePerm('settings'), async (req, res) => {
  const d = Terms.parse(req.body.terms || {}); const t = await putSetting('terms', { ...(await getTerms()), ...d });
  if (req.body.escrow) await putSetting('escrow', { ...(await getSetting('escrow')), ...z.object({ bank: z.string().max(80), accountNumber: z.string().max(20), accountName: z.string().max(120), logo: z.string().max(60000).regex(/^(data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+)?$/, 'The bank logo must be a small PNG, JPG or WebP picture.') }).partial().parse(req.body.escrow) });
  const U = require('../lib/usdt'); if (req.body.usdt) { const s = await U.save(z.object({ enabled: z.boolean(), fallbackRate: z.number(), wallets: z.object({ TRC20: z.string().max(80), BEP20: z.string().max(80), ERC20: z.string().max(80) }).partial() }).partial().parse(req.body.usdt)); await activity.log(me(req), 'settings.usdt_updated', null, { enabled: s.enabled, networks: Object.keys(s.wallets).filter((k) => s.wallets[k]) }); }
  await activity.log(me(req), 'settings.terms_updated', null, d);
  res.json({ terms: t, escrow: require('../lib/terms').escrowView(await getSetting('escrow')), usdt: await U.settings() });
});
r.get('/settings/unit-package', async (req, res) => { const p = await getUnitPackage(); res.json({ unitPackage: { ...p, value: packValue(p) } }); });
const Item = z.object({ sku: z.string().trim().min(1).max(40), name: z.string().trim().min(2).max(80), brand: z.string().trim().max(40), size: z.string().trim().max(20), bags: z.number().int().min(1), cost: z.number().int().min(1),
  // an optional product picture, shrunk in the browser before it is sent
  img: z.string().max(160000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'The picture must be a PNG, JPG or WebP image.').optional() });
r.put('/settings/unit-package', requirePerm('packages'), async (req, res) => {
  const items = z.array(Item).min(1).max(20).parse(req.body.items); const t = await getTerms();
  const value = items.reduce((a, i) => a + i.bags * i.cost, 0);
  if (value !== t.unitPrice) throw bad(`The stock adds up to ₦${value.toLocaleString('en-NG')}. It must equal the unit price of ₦${t.unitPrice.toLocaleString('en-NG')}.`);
  await putSetting('unit_package', { items, updatedAt: new Date().toISOString() });
  await activity.log(me(req), 'settings.unit_package_updated', null, { items: items.length, value });
  res.json({ unitPackage: { items, value } });
});
module.exports = r;
