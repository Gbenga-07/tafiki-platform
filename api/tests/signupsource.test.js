// Where a new member came from is saved at sign-up and shown to the console.
const { test, before, after } = require('node:test'); const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
const SS = require('../src/lib/signupsource');
let app, db, sup;
before(async () => { ({ app, db } = await setup()); await addAdmin('Super Admin', 'ops@tafiki.com'); sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' }); });
after(async () => { await db.destroy(); });
const join = (email, extra) => agent(app, { confirm: false }).post('/api/auth/register').send({ role: 'investor', firstName: 'Ada', lastName: 'Obi', email, phone: '08031112222', password: 'Secret123', agreeTerms: true, ...extra });

test('labels read in plain words and unknown input is made safe', () => {
  assert.strictEqual(SS.label(SS.clean({ via: 'membership', source: 'facebook', medium: 'paid', campaign: 'jan-launch' })), 'Membership advert link · campaign jan-launch · facebook (paid)');
  assert.strictEqual(SS.label(SS.clean({ via: 'membership', click: 'meta' })), 'Membership advert link · Meta ad click');
  assert.strictEqual(SS.label(SS.clean(undefined)), 'Direct visit');
  assert.strictEqual(SS.label(SS.clean(undefined, { cme: true })), "A CME's link");
  assert.strictEqual(SS.label(SS.clean({ campaign: 'x' })), 'Campaign link · campaign x');
  assert.strictEqual(SS.label(SS.clean({ via: '<script>', source: '<b>evil</b>"' })), 'Campaign link · bevilb');
  assert.strictEqual(SS.label(null), null);
});

test('the console sees where each new member came from; earlier members show nothing', async () => {
  assert.equal((await join('ad@example.com', { source: { via: 'membership', source: 'facebook', campaign: 'jan-launch', click: 'meta' } })).status, 201);
  assert.equal((await join('plain@example.com')).status, 201);
  assert.equal((await join('bad@example.com', { source: { via: 'x'.repeat(40) } })).status, 400, 'over-long input is refused');
  await db('users').insert({ id: 'old-1', role: 'investor', name: 'Old Member', email: 'old@example.com', phone: '0803', password_hash: 'x' });
  const list = (await sup.get('/api/admin/users')).body.users; const by = (e) => list.find((u) => u.email === e);
  assert.equal(by('ad@example.com').cameFrom, 'Membership advert link · campaign jan-launch · facebook');
  assert.equal(by('plain@example.com').cameFrom, 'Direct visit');
  assert.equal(by('old@example.com').cameFrom, undefined);
  const one = (await sup.get('/api/admin/users/' + by('ad@example.com').id)).body.user;
  assert.equal(one.cameFrom, 'Membership advert link · campaign jan-launch · facebook');
});

test('analytics count each source and how far its members went', async () => {
  const u = await db('users').where({ email: 'ad@example.com' }).first();
  await db('users').where({ id: u.id }).update({ email_verified: true, kyc_status: 'verified' });
  const pkg = await db('packages').first();
  if (pkg) await db('holdings').insert({ id: 'h-src-1', ref: 'FC-9901', user_id: u.id, package_id: pkg.id, units: 2, amount: 2000000, status: 'active', signed_name: 'Ada Obi', signed_at: new Date(), agreement_version: 'x' });
  const a = (await sup.get('/api/admin/users/sources?days=30')).body;
  assert.equal(a.total.signups, 2); assert.equal(a.adverts, 1); assert.equal(a.earlier, 1);
  const m = a.sources.find((s) => s.via === 'membership'); assert.deepEqual([m.signups, m.confirmed, m.verified], [1, 1, 1]);
  if (pkg) assert.deepEqual([m.buyers, m.capital], [1, 2000000]);
  assert.equal(a.sources.find((s) => s.via === 'direct').signups, 1);
  assert.deepEqual([a.campaigns[0].campaign, a.campaigns[0].platform, a.campaigns[0].signups], ['jan-launch', 'facebook', 1]);
  assert.equal(a.daily.length, 30); assert.equal(a.daily[29].signups + a.daily[28].signups, 2);
  assert.equal((await agent(app).get('/api/admin/users/sources')).status, 401, 'console only');
});
