// Record of payments that did not go through: rejected by Finance (with reason and who), failed at Flutterwave
// (with Flutterwave's reason), and never completed (reservation expired). Each is kept with its time and reason.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
process.env.MANUAL_TRANSFERS = 'on';
process.env.FLW_SECRET_KEY = 'FLWSECK_TEST-abc123';
process.env.FLW_SECRET_HASH = 'tafiki-hash-123';
const { setup, addAdmin, agent } = require('./helpers');
const flutterwave = require('../src/lib/flutterwave');
const units = require('../src/lib/units');
const txs = {};
flutterwave.setFetch(async (url, opts) => {
  if (url.endsWith('/payments')) { const b = JSON.parse(opts.body); txs[b.tx_ref] = { amount: b.amount, st: 'pending' }; return { ok: true, json: async () => ({ status: 'success', data: { link: 'https://checkout.flutterwave.com/x' } }) }; }
  const ref = decodeURIComponent(url.split('tx_ref=')[1]); const t = txs[ref];
  if (!t) return { ok: false, json: async () => ({ status: 'error', message: 'No transaction was found for this id' }) };
  return { ok: true, json: async () => ({ status: 'success', data: { status: t.st, amount: t.amount, currency: 'NGN', payment_type: 'card', tx_ref: ref, processor_response: t.why } }) };
});
let app, db, fin, a, uid, pkg;
const buy = (n, method) => a.post('/api/holdings').send({ packageId: pkg, units: n, signedName: 'Ada Obi', agree: true, method });
const rec = (q = '') => fin.get('/api/admin/payments/unsuccessful' + q);
before(async () => {
  ({ app, db } = await setup());
  await addAdmin('Super Admin', 'ops@tafiki.com'); fin = agent(app); await fin.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  pkg = (await fin.post('/api/admin/packages').send({ name: 'FOODCORE Mart Agege', area: 'Agege', city: 'Lagos', unitsTotal: 40 })).body.package.id;
  a = agent(app); uid = (await a.post('/api/auth/register').send({ role: 'investor', firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '08031234567', password: 'Secret123', agree: true, agreeTerms: true })).body.user.id;
  await fin.patch('/api/admin/users/' + uid).send({ kycStatus: 'verified' });
});
after(async () => { await db.destroy(); });

test('only the console can see the record, and it starts empty', async () => {
  assert.equal((await a.get('/api/admin/payments/unsuccessful')).status, 401);
  const r = await rec(); assert.equal(r.status, 200); assert.equal(r.body.payments.length, 0); assert.equal(r.body.totals.rejected.count, 0);
});
test('a payment Flutterwave declines is kept with Flutterwave’s reason', async () => {
  const c = (await buy(1, 'flutterwave')).body.checkout; txs[c.reference].st = 'failed'; txs[c.reference].why = 'Insufficient funds';
  assert.equal((await agent(app).post('/webhooks/flutterwave').set('verif-hash', 'tafiki-hash-123').send({ data: { tx_ref: c.reference } })).status, 200);
  await new Promise((x) => setTimeout(x, 300));
  const p = (await rec('?kind=gateway')).body.payments; assert.equal(p.length, 1);
  assert.equal(p[0].reference, c.reference); assert.equal(p[0].outcome, 'gateway'); assert.equal(p[0].closed_source, 'flutterwave');
  assert.match(p[0].closed_reason, /Flutterwave reported the payment as failed: Insufficient funds/); assert.ok(p[0].closed_at); assert.equal(p[0].member, 'Ada Obi'); assert.equal(p[0].package_name, 'FOODCORE Mart Agege');
});
test('a bank transfer Finance cannot find is rejected with the reason and who rejected it, once', async () => {
  const r = await buy(2, 'transfer'); const h = r.body.holding;
  await a.post('/api/holdings/' + h.id + '/transfer-sent');
  const pay = (await fin.get('/api/admin/payments?status=pending_review')).body.payments.find((x) => x.ref === h.ref);
  assert.equal((await fin.post('/api/admin/payments/' + pay.id + '/reject').send({ reason: 'Amount received does not match' })).status, 200);
  assert.equal((await fin.post('/api/admin/payments/' + pay.id + '/reject').send({})).status, 400, 'already rejected');
  const p = (await rec('?kind=rejected')).body.payments; assert.equal(p.length, 1);
  assert.equal(p[0].outcome, 'rejected'); assert.equal(p[0].closed_reason, 'Amount received does not match'); assert.equal(p[0].closed_by_name, 'Super Admin Person'); assert.equal(p[0].holding_ref, h.ref);
  const m = await db('emails').where({ to_email: 'ada@example.com' }).where('subject', 'like', 'We could not confirm the payment%').first(); assert.match(m.body_text, /Amount received does not match/);
});
test('a reservation that expires unpaid is kept as not completed', async () => {
  const r = await buy(1, 'transfer'); const id = r.body.holding.id;
  await db('holdings').where({ id }).update({ reserved_until: new Date(Date.now() - 60000) });
  await db('payments').where({ holding_id: id }).update({ created_at: new Date(Date.now() - 2 * 3600000) });
  await units.expireReservations();
  const p = (await rec('?kind=lapsed')).body.payments; assert.equal(p.length, 1);
  assert.equal(p[0].closed_source, 'expired'); assert.match(p[0].closed_reason, /Reservation expired/);
  const all = await rec(); assert.equal(all.body.payments.length, 3);
  assert.deepEqual([all.body.totals.rejected.count, all.body.totals.gateway.count, all.body.totals.lapsed.count], [1, 1, 1]);
  assert.equal(all.body.totals.rejected.amount, 2000000);
});
