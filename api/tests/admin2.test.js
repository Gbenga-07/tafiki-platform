// Admin 2 (testing access): can change everything except Settings, and cannot see Terms and Settings at all.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
let app, db, sup, a2;
before(async () => {
  ({ app, db } = await setup());
  await addAdmin('Super Admin', 'ops@tafiki.com');
  sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
});
after(async () => { await db.destroy(); });

test('a Super Admin can create an Admin 2; Admin 2 can work but cannot see or change Terms and Settings', async () => {
  const c = await sup.post('/api/admin/admins').send({ name: 'Test Admin', email: 'tester@tafiki.com', role: 'Admin 2' });
  assert.equal(c.status, 201); assert.equal(c.body.admin.role, 'Admin 2');
  a2 = agent(app);
  const l = await a2.post('/api/admin/auth/login').send({ email: 'tester@tafiki.com', password: c.body.temporaryPassword });
  assert.equal(l.status, 200);
  assert.ok(l.body.permissions.includes('payments') && l.body.permissions.includes('packages') && !l.body.permissions.includes('settings'));

  // works everywhere else
  assert.equal((await a2.get('/api/admin/users')).status, 200);
  assert.equal((await a2.get('/api/admin/packages')).status, 200);
  const p = await a2.post('/api/admin/packages').send({ name: 'FOODCORE Mart Test', area: 'Bodija', city: 'Ibadan', unitsTotal: 40 });
  assert.equal(p.status, 201);

  // cannot see Terms and Settings
  for (const u of ['/api/admin/settings/terms', '/api/admin/admins', '/api/admin/admins/roles', '/api/admin/admins/security', '/api/admin/admins/login-events', '/api/admin/livechat', '/api/admin/data/export', '/api/admin/data/backups']) {
    assert.equal((await a2.get(u)).status, 403, u);
  }
  // cannot change them either
  assert.equal((await a2.put('/api/admin/settings/terms').send({})).status, 403);
  assert.equal((await a2.post('/api/admin/admins').send({ name: 'Another One', email: 'x@tafiki.com', role: 'Super Admin' })).status, 403);
  assert.equal((await a2.put('/api/admin/livechat').send({ agentNumber: '+14700000000', mode: 'auto' })).status, 403);

  // the Super Admin still sees everything
  assert.equal((await sup.get('/api/admin/settings/terms')).status, 200);
  assert.equal((await sup.get('/api/admin/admins')).status, 200);
});
