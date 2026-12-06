// The mark-up shown on the website ("Where the return comes from") is a console setting: the public
// terms carry it, the console can change it, and it never enters the payout maths.
const { test } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
test('mark-up is served with the public terms and set from the console', async () => {
  const { app, db } = await setup();
  await addAdmin('Super Admin', 'ops@tafiki.com');
  const a = agent(app); assert.equal((await a.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' })).status, 200);
  const t0 = (await agent(app).get('/api/terms')).body.terms;
  assert.equal(t0.markup, 0.15); assert.equal(t0.cyclesPerMonth, 1);
  const put = await a.put('/api/admin/settings/terms').send({ terms: { markup: 0.18 } });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  const t1 = (await agent(app).get('/api/terms')).body.terms;
  assert.equal(t1.markup, 0.18);
  for (const k of ['unitPrice', 'unitsPerPackage', 'targetPerCycle', 'cycleDays', 'coverFloor', 'reservePct', 'capPct', 'companyPct', 'citRate', 'devLevy', 'membershipFee']) assert.equal(t1[k], t0[k], k + ' unchanged');
  assert.equal((await a.put('/api/admin/settings/terms').send({ terms: { markup: 0 } })).status, 400);
  await db.destroy();
});
