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
  for (const n of [2, 30, 41]) assert.equal((await sup.patch('/api/admin/packages/' + pid).send({ unitsTotal: n })).status, 400, 'units are fixed at 40');
  assert.equal((await sup.post('/api/admin/packages').send({ name: 'FOODCORE Yaba', area: 'Yaba market', city: 'Lagos', unitsTotal: 30 })).status, 400);
  assert.equal((await db('packages').where({ id: pid }).first()).units_total, 40);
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

test('a store opens only when all 40 units are confirmed', async () => {
  const p = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Ikorodu', area: 'Ikorodu garage', city: 'Lagos' })).body.package; assert.equal(p.unitsTotal, 40);
  const r = await sup.post('/api/admin/packages/' + p.id + '/open').send({}); assert.equal(r.status, 400); assert.match(r.body.error, /0 of 40/);
});

test('a package wrongly left as "full" with units still open lets members buy (it goes back to funding)', async () => {
  const p = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Ojodu', area: 'Ojodu Berger', city: 'Lagos' })).body.package;
  await db('packages').where({ id: p.id }).update({ stage: 'full' });
  const r = await inv.post('/api/holdings').send({ packageId: p.id, units: 2, signedName: 'Ada Okafor', agree: true }); assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await db('packages').where({ id: p.id }).first()).stage, 'funding');
});
