const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
let app, db, sup, logi, inv, pid;
before(async () => {
  ({ app, db } = await setup());
  await addAdmin('Super Admin', 'ops@tafiki.com'); await addAdmin('Logistics Officer', 'logi@tafiki.com');
  sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  logi = agent(app); await logi.post('/api/admin/auth/login').send({ email: 'logi@tafiki.com', password: 'Passw0rd!' });
  inv = agent(app); await inv.post('/api/auth/register').send({ role: 'investor', firstName: 'Ada', lastName: 'Okafor', email: 'ada@example.com', phone: '+2348030001100', password: 'Secret123', agreeTerms: true });
  pid = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Ojota', area: 'Ojota Bus stop', city: 'Lagos Mainland', unitsTotal: 40 })).body.package.id;
});
after(async () => { await db.destroy(); });

test('edit a package: details change; units cannot go below those taken; other roles cannot', async () => {
  const e = await sup.patch('/api/admin/packages/' + pid).send({ area: 'Ojota Interchange', targetOpen: 'Jan 2027' }); assert.equal(e.status, 200); assert.equal(e.body.package.area, 'Ojota Interchange'); assert.equal(e.body.package.targetOpen, 'Jan 2027');
  assert.equal((await logi.patch('/api/admin/packages/' + pid).send({ area: 'Nope area' })).status, 403);
  await inv.post('/api/holdings').send({ packageId: pid, units: 3, signedName: 'Ada Okafor', agree: true });
  assert.equal((await sup.patch('/api/admin/packages/' + pid).send({ unitsTotal: 2 })).status, 400);
  assert.equal((await sup.patch('/api/admin/packages/' + pid).send({ unitsTotal: 41 })).status, 400, 'standard 40 is the most');
  const lower = await sup.patch('/api/admin/packages/' + pid).send({ unitsTotal: 30 }); assert.equal(lower.status, 200); assert.equal(lower.body.package.unitsTotal, 30); assert.equal(lower.body.package.unitsOpen, 27);
});

test('suspend stops new units, shows on the public list, and resume opens it again', async () => {
  assert.equal((await logi.post('/api/admin/packages/' + pid + '/suspend').send({})).status, 403);
  const s = await sup.post('/api/admin/packages/' + pid + '/suspend').send({ reason: 'Site lease under review' }); assert.equal(s.status, 200); assert.equal(s.body.package.suspended, true);
  assert.equal((await sup.post('/api/admin/packages/' + pid + '/suspend').send({})).status, 400);
  const pub = (await agent(app).get('/api/packages')).body.packages.find((p) => p.id === pid); assert.equal(pub.suspended, true);
  const r = await inv.post('/api/holdings').send({ packageId: pid, units: 1, signedName: 'Ada Okafor', agree: true }); assert.equal(r.status, 400); assert.match(r.body.error, /paused/);
  assert.equal((await sup.post('/api/admin/packages/' + pid + '/open').send({})).status, 400);
  assert.equal((await sup.post('/api/admin/packages/' + pid + '/resume')).status, 200);
  assert.equal((await inv.post('/api/holdings').send({ packageId: pid, units: 1, signedName: 'Ada Okafor', agree: true })).status, 201);
});

test('delete is refused while units are held; an empty package is soft-deleted, hidden, kept, and can be restored', async () => {
  const d = await sup.delete('/api/admin/packages/' + pid).send({}); assert.equal(d.status, 400); assert.match(d.body.error, /Suspend it instead/);
  const empty = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Ketu', area: 'Ketu Market', city: 'Lagos' })).body.package.id;
  assert.equal((await logi.delete('/api/admin/packages/' + empty).send({})).status, 403);
  assert.equal((await sup.delete('/api/admin/packages/' + empty).send({ reason: 'Created by mistake' })).status, 200);
  assert.ok(!(await agent(app).get('/api/packages')).body.packages.some((p) => p.id === empty), 'hidden from the public');
  assert.equal((await agent(app).get('/api/packages/' + empty)).status, 404);
  const row = await db('packages').where({ id: empty }).first(); assert.ok(row && row.deleted_at, 'record kept');
  const adm = (await sup.get('/api/admin/packages')).body.packages.find((p) => p.id === empty); assert.equal(adm.deleted, true);
  assert.equal((await sup.patch('/api/admin/packages/' + empty).send({ area: 'Other area' })).status, 400);
  assert.equal((await inv.post('/api/holdings').send({ packageId: empty, units: 1, signedName: 'Ada Okafor', agree: true })).status, 400);
  const rs = await sup.post('/api/admin/packages/' + empty + '/restore'); assert.equal(rs.status, 200); assert.equal(rs.body.package.deleted, false); assert.equal(rs.body.package.suspended, true, 'comes back suspended');
  const acts = await db('activity_log').whereIn('action', ['package.suspended', 'package.resumed', 'package.deleted', 'package.restored']); assert.equal(acts.length, 4);
});

test('released units count as 100%: lowering a package to its confirmed units makes it full, and it opens', async () => {
  const p = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Ikorodu', area: 'Ikorodu garage', city: 'Lagos' })).body.package; assert.equal(p.unitsTotal, 40, 'standard is 40');
  const ada = (await sup.get('/api/admin/users?role=investor')).body.users[0]; await sup.patch('/api/admin/users/' + ada.id).send({ kycStatus: 'verified' });
  const h = await inv.post('/api/holdings').send({ packageId: p.id, units: 2, signedName: 'Ada Okafor', agree: true }); assert.equal(h.status, 201, JSON.stringify(h.body));
  await inv.post('/api/holdings/' + h.body.holding.id + '/pay').send({ method: 'transfer' }); await inv.post('/api/holdings/' + h.body.holding.id + '/transfer-sent');
  const pay = (await sup.get('/api/admin/payments?status=pending_review')).body.payments.find((x) => x.ref === h.body.holding.ref) || (await sup.get('/api/admin/payments?status=pending_review')).body.payments[0];
  assert.equal((await sup.post('/api/admin/payments/' + pay.id + '/confirm')).status, 200);
  assert.equal((await sup.post('/api/admin/packages/' + p.id + '/open').send({})).status, 400, '2 of 40 is not full');
  const e = await sup.patch('/api/admin/packages/' + p.id).send({ unitsTotal: 2 }); assert.equal(e.status, 200);
  assert.equal((await db('packages').where({ id: p.id }).first()).stage, 'full');
  assert.ok(await db('emails').where('subject', 'like', '%FOODCORE Ikorodu is fully subscribed%').first(), 'team told it is ready');
  const o = await sup.post('/api/admin/packages/' + p.id + '/open').send({}); assert.equal(o.status, 200, JSON.stringify(o.body)); assert.equal(o.body.package.stage, 'trading');
});
