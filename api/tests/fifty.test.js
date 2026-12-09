const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
let app, db, sup, inv;
before(async () => {
  ({ app, db } = await setup({ defaultTerms: true }));
  await addAdmin('Super Admin', 'ops@tafiki.com');
  sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  inv = agent(app); await inv.post('/api/auth/register').send({ role: 'investor', firstName: 'Ada', lastName: 'Okafor', email: 'ada@example.com', phone: '+2348030001150', password: 'Secret123', agreeTerms: true });
});
after(async () => { await db.destroy(); });

test('default terms: ₦1,000,000 a unit, 50 units a package, and the unit package is worth one unit', async () => {
  const t = (await agent(app).get('/api/terms')).body;
  assert.equal(t.terms.unitPrice, 1000000); assert.equal(t.terms.unitsPerPackage, 50); assert.equal(t.unitPackage.value, 1000000);
});

test('a new package has 50 units, opens only when all 50 are confirmed, and one member can take more than 40', async () => {
  const p = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Ikorodu', area: 'Ikorodu garage', city: 'Lagos' })).body.package;
  assert.equal(p.unitsTotal, 50);
  assert.equal((await sup.post('/api/admin/packages').send({ name: 'FOODCORE Yaba', area: 'Yaba market', city: 'Lagos', unitsTotal: 40 })).status, 400);
  const r = await sup.post('/api/admin/packages/' + p.id + '/open').send({}); assert.equal(r.status, 400); assert.match(r.body.error, /0 of 50/);
  const h = await inv.post('/api/holdings').send({ packageId: p.id, units: 45, signedName: 'Ada Okafor', agree: true });
  assert.equal(h.status, 201, JSON.stringify(h.body)); assert.equal(h.body.holding.units, 45);
  assert.equal((await inv.post('/api/holdings').send({ packageId: p.id, units: 6, signedName: 'Ada Okafor', agree: true })).status, 400, 'only 5 units are left');
});

test('migration 035 moves 40-unit packages still funding (or full) to 50 and leaves trading ones alone', async () => {
  const base = { area: 'Area', city: 'Ibadan', state: 'Oyo', units_total: 40, created_at: new Date() };
  await db('packages').insert([{ ...base, id: 'm-fund', name: 'FOODCORE Old Funding', stage: 'funding' }, { ...base, id: 'm-full', name: 'FOODCORE Old Full', stage: 'full' }, { ...base, id: 'm-trade', name: 'FOODCORE Old Trading', stage: 'trading' }]);
  await require('../migrations/035_fifty_units').up(db);
  const got = Object.fromEntries((await db('packages').whereIn('id', ['m-fund', 'm-full', 'm-trade'])).map((p) => [p.id, [p.units_total, p.stage]]));
  assert.deepEqual(got, { 'm-fund': [50, 'funding'], 'm-full': [50, 'funding'], 'm-trade': [40, 'trading'] });
});
