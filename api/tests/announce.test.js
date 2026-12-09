// A new package is announced by email to every member, once: not to marts, the team or closed accounts.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
let app, db, fin; const SUBJ = 'Now open: FOODCORE Mart ';
const reg = (first, email, role) => agent(app).post('/api/auth/register').send({ role: role || 'investor', firstName: first, lastName: 'Obi', email, phone: '0803' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0'), password: 'Secret123', agree: true, agreeTerms: true, ...(role === 'retailer' ? { shop: 'Obi Stores', area: 'Bodija', city: 'Ibadan' } : {}) });
const sentFor = async (name) => (await db('emails').where('subject', 'Now open: ' + name).select('to_email', 'notify', 'audience', 'body_text')).sort((a, b) => a.to_email.localeCompare(b.to_email));
before(async () => {
  ({ app, db } = await setup());
  await addAdmin('Super Admin', 'ops@tafiki.com'); fin = agent(app); await fin.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  for (const [f, e] of [['Ada', 'ada@example.com'], ['Bola', 'bola@example.com'], ['Chi', 'chi@example.com']]) assert.equal((await reg(f, e)).status, 201);
  await db('users').where({ email: 'chi@example.com' }).update({ status: 'closed' });
});
after(async () => { await db.destroy(); });

test('opening a new package emails every member once, and nobody else', async () => {
  const r = await fin.post('/api/admin/packages').send({ name: 'FOODCORE Mart Agege', area: 'Agege market', city: 'Lagos', targetOpen: 'March 2027' });
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.announced, 2, 'two active members; the closed account is left out');
  const mails = await sentFor('FOODCORE Mart Agege'); assert.deepEqual(mails.map((m) => m.to_email), ['ada@example.com', 'bola@example.com']);
  assert.ok(mails.every((m) => m.audience === 'member' && m.notify), 'also shown in each member\'s notifications');
  assert.match(mails[0].body_text, /FOODCORE Mart Agege/); assert.match(mails[0].body_text, /Agege market, Lagos/); assert.match(mails[0].body_text, /40 units/); assert.match(mails[0].body_text, /₦2,000,000/); assert.match(mails[0].body_text, /March 2027/);
  const marts = await db('users').where({ role: 'retailer' }).select('email'); assert.ok(marts.length >= 1, 'the package created its mart account');
  assert.equal(await db('emails').where('subject', 'like', 'Now open:%').whereIn('to_email', marts.map((m) => m.email).concat('ops@tafiki.com')).first(), undefined, 'marts and the team are not emailed');
  const pkg = await db('packages').where({ id: r.body.package.id }).first(); assert.ok(pkg.announced_at); assert.equal(pkg.announced_to, 2);
  const log = await db('activity_log').where({ action: 'package.announced', target_id: pkg.id }).first(); assert.ok(log); assert.equal(JSON.parse(log.detail).sent, 2);
  // suspending and resuming, or asking again, never sends it a second time
  await fin.post('/api/admin/packages/' + pkg.id + '/suspend').send({}); await fin.post('/api/admin/packages/' + pkg.id + '/resume');
  assert.equal(await require('../src/lib/announce').announcePackage(pkg.id), 0); assert.equal((await sentFor('FOODCORE Mart Agege')).length, 2);
});

test('the admin can add a package quietly, and a member who joins later is not sent old announcements', async () => {
  const q = await fin.post('/api/admin/packages').send({ name: 'FOODCORE Mart Yaba', area: 'Yaba bus stop', city: 'Lagos', announce: false });
  assert.equal(q.status, 201); assert.equal(q.body.announced, 0); assert.equal((await sentFor('FOODCORE Mart Yaba')).length, 0);
  assert.equal((await db('packages').where({ id: q.body.package.id }).first()).announced_at, null);
  assert.equal((await reg('Dayo', 'dayo@example.com')).status, 201);
  assert.equal(await db('emails').where({ to_email: 'dayo@example.com' }).where('subject', 'like', 'Now open:%').first(), undefined);
  const n = await fin.post('/api/admin/packages').send({ name: 'FOODCORE Mart Ikeja', area: 'Ikeja under bridge', city: 'Lagos' });
  assert.equal(n.body.announced, 3); assert.deepEqual((await sentFor('FOODCORE Mart Ikeja')).map((m) => m.to_email), ['ada@example.com', 'bola@example.com', 'dayo@example.com']);
});
