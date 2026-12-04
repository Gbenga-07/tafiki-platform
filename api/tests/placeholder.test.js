// A placeholder mart account made when a package is created is retired once the package is handed to the
// mart manager's own account, so the mart is never listed twice (console and Command Centre).
const { test } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
test('placeholder mart is retired when the real mart account takes the package', async () => {
  const { app, db } = await setup();
  await addAdmin('Super Admin', 'ops@tafiki.com');
  const a = agent(app); assert.equal((await a.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' })).status, 200);
  const p = await a.post('/api/admin/packages').send({ name: 'FOODCORE Placeholder Test', area: 'Test area', city: 'Ibadan' });
  assert.ok([200, 201].includes(p.status), JSON.stringify(p.body));
  const pkg = await db('packages').where({ id: p.body.package.id }).first();
  assert.ok(pkg.store_user_id, 'placeholder linked');
  const ph = await db('users').where({ id: pkg.store_user_id }).first(); assert.match(ph.email, /marts\.tafiki\.invalid$/);
  const s = await agent(app).post('/api/auth/register').send({ role: 'retailer', firstName: 'Real', lastName: 'Manager', email: 'realmart@example.com', phone: '08079990001', password: 'Secret123', shop: 'FOODCORE Placeholder Test', area: 'Test area', agreeTerms: true });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  assert.equal((await a.patch('/api/admin/packages/' + pkg.id).send({ storeUserId: s.body.user.id })).status, 200);
  const after = await db('users').where({ id: ph.id }).first();
  assert.equal(after.status, 'closed'); assert.ok(after.deleted);
  const live = await db('users').where({ role: 'retailer' }).whereNot({ status: 'closed' }).pluck('id');
  assert.deepEqual(live, [s.body.user.id]);
  const n = await db('emails').where({ to_email: ph.email }).count('* as n').first(); assert.equal(Number(n.n), 0, 'no email to the placeholder');
  await db.destroy();
});
test('a package made for a chosen mart links it; a mart already funding or trading cannot take a second one', async () => {
  const { app, db } = await setup();
  await addAdmin('Super Admin', 'ops@tafiki.com');
  const a = agent(app); assert.equal((await a.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' })).status, 200);
  const s = await agent(app).post('/api/auth/register').send({ role: 'retailer', firstName: 'Ada', lastName: 'Manager', email: 'ojota@example.com', phone: '08079990002', password: 'Secret123', shop: 'FOODCORE Ojota', area: 'Ojota bus stop', agreeTerms: true });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  const p = await a.post('/api/admin/packages').send({ name: 'FOODCORE Ojota', area: 'Ojota bus stop', city: 'Lagos', storeUserId: s.body.user.id });
  assert.equal(p.status, 201, JSON.stringify(p.body)); assert.equal(p.body.package.storeUserId, s.body.user.id); assert.equal(p.body.mart.created, false);
  const again = await a.post('/api/admin/packages').send({ name: 'FOODCORE Ojota Two', area: 'Ojota bus stop', city: 'Lagos', storeUserId: s.body.user.id });
  assert.equal(again.status, 400); assert.match(again.body.error, /already has a package/);
  assert.equal((await a.post('/api/admin/packages').send({ name: 'FOODCORE Nowhere', area: 'Somewhere', city: 'Lagos', storeUserId: 'no-such-id' })).status, 400);
  assert.equal(Number((await db('users').where({ role: 'retailer' }).count('* as n').first()).n), 1, 'no placeholder made for a chosen mart');
  await db.destroy();
});
