// Owner alerts: gbenga@tafiki.com (by default) is emailed when someone registers and when someone buys units.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
process.env.MANUAL_TRANSFERS = 'on';
const { setup, addAdmin, agent } = require('./helpers');
let app, db, fin, a, uid, pkg;
const alerts = (like) => db('emails').where({ to_email: 'gbenga@tafiki.com' }).where('subject', 'like', like);
before(async () => {
  ({ app, db } = await setup({ membershipFee: true }));
  await addAdmin('Super Admin', 'ops@tafiki.com'); fin = agent(app); await fin.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  pkg = (await fin.post('/api/admin/packages').send({ name: 'FOODCORE Mart Agege', area: 'Agege', city: 'Lagos', unitsTotal: 40 })).body.package.id;
  await fin.put('/api/admin/settings/terms').send({ terms: {}, escrow: { bank: 'Zenith Bank', accountNumber: '1234567890', accountName: 'Tafiki Escrow · FOODCORE Units' } });
});
after(async () => { await db.destroy(); });

test('a new registration emails the owner alert', async () => {
  a = agent(app); uid = (await a.post('/api/auth/register').send({ role: 'investor', firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '08031234567', password: 'Secret123', agree: true, agreeTerms: true })).body.user.id;
  const m = await alerts('New member registered: Ada Obi').first(); assert.ok(m, 'registration alert');
  assert.match(m.body_text, /ada@example\.com/); assert.match(m.body_text, /08031234567/); assert.ok(!m.notify, 'not in any member notifications');
});

test('a confirmed unit purchase emails the owner alert; alerts follow the console settings', async () => {
  await fin.patch('/api/admin/users/' + uid).send({ kycStatus: 'verified' });
  const r = await a.post('/api/holdings').send({ packageId: pkg, units: 2, signedName: 'Ada Obi', agree: true, method: 'transfer' }); assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await alerts('Units bought:%').first()), undefined, 'no alert before the money is confirmed');
  await a.post('/api/holdings/' + r.body.holding.id + '/transfer-sent');
  const pay = (await fin.get('/api/admin/payments?status=pending_review')).body.payments.find((p) => p.ref === r.body.holding.ref);
  assert.equal((await fin.post('/api/admin/payments/' + pay.id + '/confirm')).status, 200);
  const m = await alerts('Units bought: Ada Obi · 2 units%').first(); assert.ok(m, 'purchase alert'); assert.match(m.body_text, new RegExp(r.body.holding.ref));

  // settings: change the address, turn registrations off
  assert.equal((await fin.get('/api/admin/alerts')).body.emails, 'gbenga@tafiki.com');
  assert.equal((await fin.put('/api/admin/alerts').send({ emails: 'not-an-email', registrations: true, purchases: true })).status, 400);
  assert.equal((await fin.put('/api/admin/alerts').send({ emails: 'gbenga@tafiki.com, ops2@tafiki.com', registrations: false, purchases: true })).status, 200);
  await agent(app).post('/api/auth/register').send({ role: 'investor', firstName: 'Bayo', lastName: 'Ade', email: 'bayo@example.com', phone: '08031234568', password: 'Secret123', agree: true, agreeTerms: true });
  assert.equal(await alerts('New member registered: Bayo Ade').first(), undefined, 'registration alerts off');
});
