const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent, lastEmail } = require('./helpers');
const ops = require('../src/lib/ops');
let app, db, sup, logi, aud, inv, store, storeId, delivery;
const age = (code) => db("delivery_log").whereIn("delivery_id", db("deliveries").where({ bundle_code: code }).select("id")).update({ at: new Date(Date.now() - 7 * 3600e3) });
before(async () => {
  ({ app, db } = await setup());
  await addAdmin('Super Admin', 'ops@tafiki.com'); await addAdmin('Logistics Officer', 'logi@tafiki.com'); await addAdmin('Auditor', 'aud@tafiki.com');
  sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  logi = agent(app); await logi.post('/api/admin/auth/login').send({ email: 'logi@tafiki.com', password: 'Passw0rd!' });
  aud = agent(app); await aud.post('/api/admin/auth/login').send({ email: 'aud@tafiki.com', password: 'Passw0rd!' });
  inv = agent(app); await inv.post('/api/auth/register').send({ role: 'investor', firstName: 'Ada', lastName: 'Okafor', email: 'ada@example.com', phone: '08030001100', password: 'Secret123', agreeTerms: true });
  store = agent(app); const s = await store.post('/api/auth/register').send({ role: 'retailer', firstName: 'Kemi', lastName: 'Alade', email: 'kemi@example.com', phone: '08030001101', password: 'Secret123', shop: 'FOODCORE Bodija', area: 'Bodija, Ibadan', agreeTerms: true });
  storeId = s.body.user.id;
  const ada = (await sup.get('/api/admin/users?role=investor')).body.users[0]; await sup.patch('/api/admin/users/' + ada.id).send({ kycStatus: 'verified' });
  const p = await sup.post('/api/admin/packages').send({ name: 'FOODCORE Bodija', area: 'Bodija Market', city: 'Ibadan' }); await db('packages').where({ name: 'FOODCORE Bodija' }).update({ units_total: 2 }); // test fixture: a small package
  const h = await inv.post('/api/holdings').send({ packageId: p.body.package.id, units: 2, signedName: 'Ada Okafor', agree: true });
  await inv.post('/api/holdings/' + h.body.holding.id + '/pay').send({ method: 'transfer' }); await inv.post('/api/holdings/' + h.body.holding.id + '/transfer-sent');
  const pay = (await sup.get('/api/admin/payments?status=pending_review')).body.payments[0]; await sup.post('/api/admin/payments/' + pay.id + '/confirm');
  const o = await sup.post('/api/admin/packages/' + p.body.package.id + '/open').send({}); assert.equal(o.status, 200, JSON.stringify(o.body)); assert.deepEqual(o.body.deliveries.length, 1);
});
after(async () => { await db.destroy(); });

test('every stage is automatic: after 6 hours in transit the order is delivered, with emails to the member and the mart', async () => {
  delivery = (await logi.get('/api/admin/deliveries')).body.deliveries[0];
  for (let i = 0; i < 2; i++) { await age(delivery.id); assert.equal(await ops.autoAdvance(), 1); }
  assert.equal(await ops.autoAdvance(), 0, 'not before the window ends');
  await age(delivery.id); assert.equal(await ops.autoAdvance(), 1);
  const ds = await db('deliveries').where({ bundle_code: delivery.id }); assert.ok(ds.every((d) => d.status === 3 && /^Automatic/.test(d.confirmed_by)));
  const m = await db('emails').where({ to_email: 'kemi@example.com' }).where('subject', 'like', '%Delivered%').first(); assert.ok(m, 'mart told: ' + (await db('emails').where({ to_email: 'kemi@example.com' }).pluck('subject')).join(' / ')); assert.match(m.body_text, /automatically/); assert.doesNotMatch(m.body_text, /delivery code/i);
  const a = await db('emails').where({ to_email: 'ada@example.com' }).where('subject', 'like', '%Delivered').first(); assert.ok(a, 'member told'); assert.doesNotMatch(a.body_text, /delivery code/i);
  const t = await db('emails').where({ to_email: 'ada@example.com' }).where('subject', 'like', '%In Transit').first(); assert.match(t.body_text, /expected there by/);
  const acc = (await store.get('/api/store/account')).body.account; assert.equal(acc.stockReceived, 4000000); assert.equal(acc.cycle.k, 1);
  assert.equal(await ops.autoAdvance(), 0);
  // the mart can still report a problem for 48 hours after an automatic delivery
  const r = await store.post('/api/store/deliveries/' + delivery.id + '/receive').send({ issue: { note: '20 bags of Garri short' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const alert = await db('emails').where({ to_email: 'ops@tafiki.com' }).where('subject', 'like', 'Problem reported%').first(); assert.match(alert.body_text, /marked delivered automatically/);
  await db('deliveries').where({ bundle_code: delivery.id }).update({ delivered_at: new Date(Date.now() - 49 * 3600e3) });
  assert.equal((await store.post('/api/store/deliveries/' + delivery.id + '/receive').send({ issue: { note: 'late' } })).status, 400);
});

test('a problem reported in transit stops the automatic delivery', async () => {
  const p = await sup.post('/api/admin/packages').send({ name: 'FOODCORE Bodija 2', area: 'Bodija Market', city: 'Ibadan' }); await db('packages').where({ name: 'FOODCORE Bodija 2' }).update({ units_total: 1 }); // test fixture: a small package
  const h = await inv.post('/api/holdings').send({ packageId: p.body.package.id, units: 1, signedName: 'Ada Okafor', agree: true });
  await inv.post('/api/holdings/' + h.body.holding.id + '/pay').send({ method: 'transfer' }); await inv.post('/api/holdings/' + h.body.holding.id + '/transfer-sent');
  const pay = (await sup.get('/api/admin/payments?status=pending_review')).body.payments[0]; await sup.post('/api/admin/payments/' + pay.id + '/confirm');
  await sup.post('/api/admin/packages/' + p.body.package.id + '/open').send({});
  const d = (await logi.get('/api/admin/deliveries')).body.deliveries.find((x) => x.stage < 3);
  for (let i = 0; i < 2; i++) { await age(d.id); await ops.autoAdvance(); }
  await db('deliveries').where({ bundle_code: d.id }).update({ issue_at: new Date(), issue_note: 'Truck arrived with torn bags' }); // as the mart's report does
  await age(d.id); assert.equal(await ops.autoAdvance(), 0);
  assert.equal((await db('deliveries').where({ bundle_code: d.id }).first()).status, 2, 'held for the team');
});
