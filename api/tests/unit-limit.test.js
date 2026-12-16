// A member can buy a whole mart (50 units) in one purchase, never more than the mart has open.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
let app, db, sup, inv, p50, p50b;
before(async () => {
  ({ app, db } = await setup({ newTerms: true }));
  await addAdmin('Super Admin', 'ops@tafiki.com');
  sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  inv = agent(app); await inv.post('/api/auth/register').send({ role: 'investor', firstName: 'Ada', lastName: 'Okafor', email: 'ada@example.com', phone: '08030001100', password: 'Secret123', agreeTerms: true });
  p50 = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Bodija', area: 'Bodija market', city: 'Ibadan' })).body.package.id;
  p50b = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Ojoo', area: 'Ojoo terminal', city: 'Ibadan' })).body.package.id;
});
after(async () => { await db.destroy(); });

test('a member can buy all 50 units of a mart in one purchase', async () => {
  const r = await inv.post('/api/holdings').send({ packageId: p50, units: 50, signedName: 'Ada Okafor', agree: true });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  assert.strictEqual(r.body.holding.units, 50);
});

test('more than 50 units, or more than the mart has open, is refused', async () => {
  const r = await inv.post('/api/holdings').send({ packageId: p50b, units: 51, signedName: 'Ada Okafor', agree: true });
  assert.strictEqual(r.status, 400);
  await inv.post('/api/holdings').send({ packageId: p50b, units: 45, signedName: 'Ada Okafor', agree: true });
  const r2 = await inv.post('/api/holdings').send({ packageId: p50b, units: 6, signedName: 'Ada Okafor', agree: true });
  assert.strictEqual(r2.status, 400); assert.match(r2.body.error || '', /Only 5 units/);
});
