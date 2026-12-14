// One person can be both a member (link tafiki.com/eyiolawi.g) and a CME (link tafiki.com/cme/eyiolawi.g).
// Each link must credit the right account: the member's link their member referrals, the CME's link their CME portal.
const { test, before, after } = require('node:test'); const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
let app, db, ms, gb, mkId, gbId;
const reg = (a, first, email, extra = {}) => a.post('/api/auth/register').send({ role: 'investor', firstName: first, lastName: 'Newcomer', email, phone: '0803000' + Math.floor(1000 + Math.random() * 8999), password: 'Secret123', agreeTerms: true, ...extra });
const row = (email) => db('users').where({ email }).first();
before(async () => { ({ app, db } = await setup({ membershipFee: true, newTerms: true })); await addAdmin('Member Services', 'ms@tafiki.com');
  ms = agent(app); await ms.post('/api/admin/auth/login').send({ email: 'ms@tafiki.com', password: 'Passw0rd!' });
  gb = agent(app); const r = await gb.post('/api/auth/register').send({ role: 'investor', firstName: 'Gbenga', lastName: 'Eyiolawi', email: 'gb@example.com', phone: '08031110000', password: 'Secret123', agreeTerms: true }); gbId = r.body.user.id;
  assert.equal((await gb.get('/api/me/referrals')).body.code, 'eyiolawi.g');
  const mk = agent(app); const m = await mk.post('/api/marketers/auth/register').send({ firstName: 'Gbenga', lastName: 'Eyiolawi', email: 'gb.cme@example.com', phone: '08031110001', password: 'Secret123', city: 'Ibadan', state: 'Oyo', agreeTerms: true });
  assert.equal(m.body.marketer.code, 'EYIOLAWIG'); mkId = (await db('marketers').where({ code: 'EYIOLAWIG' }).first()).id;
  assert.equal((await ms.post('/api/admin/marketers/' + mkId + '/approve')).status, 200); });
after(async () => { await db.destroy(); });

test('the member link credits the member, even though a CME has the same letters', async () => {
  const chk = (await agent(app).get('/api/auth/referral?code=eyiolawi.g&kind=member')).body; assert.equal(chk.valid, true); assert.ok(!chk.marketer);
  assert.equal((await reg(agent(app), 'Ada', 'ada@example.com', { ref: 'eyiolawi.g', refMember: true })).status, 201);
  const u = await row('ada@example.com'); assert.equal(u.referred_by, gbId); assert.equal(u.marketer_id, null);
  const mine = (await gb.get('/api/me/referrals')).body; assert.equal(mine.referrals.length, 1); assert.match(JSON.stringify(mine.referrals[0]), /Ada/); // shows on the member's own page straight away
});
test('the CME link credits the CME, and the new member appears in the CME portal straight away', async () => {
  assert.equal((await reg(agent(app), 'Bisi', 'bisi@example.com', { mref: 'EYIOLAWIG' })).status, 201);
  const u = await row('bisi@example.com'); assert.equal(u.marketer_id, mkId); assert.equal(u.referred_by, null);
  const v = (await ms.get('/api/admin/marketers/' + mkId)).body; assert.deepEqual(v.members.map((x) => x.name), ['Bisi Newcomer']);
  assert.equal((await gb.get('/api/me/referrals')).body.referrals.length, 1); // the member account gained nothing from the CME link
});
test('a code typed by hand is read as the CME first, and the check says so before sign-up', async () => {
  const chk = (await agent(app).get('/api/auth/referral?code=eyiolawi.g')).body; assert.equal(chk.valid, true); assert.equal(chk.marketer, true);
  assert.equal((await reg(agent(app), 'Chuka', 'chuka@example.com', { ref: 'eyiolawi.g' })).status, 201);
  const u = await row('chuka@example.com'); assert.equal(u.marketer_id, mkId); assert.equal(u.referred_by, null);
});
test('a member link for a name no CME has still works with or without the flag', async () => {
  const z = agent(app); await z.post('/api/auth/register').send({ role: 'investor', firstName: 'Zainab', lastName: 'Musa', email: 'z@example.com', phone: '08031110009', password: 'Secret123', agreeTerms: true }); assert.equal((await z.get('/api/me/referrals')).body.code, 'musa.z');
  assert.equal((await reg(agent(app), 'Dayo', 'dayo@example.com', { ref: 'musa.z' })).status, 201); assert.equal((await reg(agent(app), 'Efe', 'efe@example.com', { ref: 'musa.z', refMember: true })).status, 201);
  const zid = (await row('z@example.com')).id; assert.equal((await row('dayo@example.com')).referred_by, zid); assert.equal((await row('efe@example.com')).referred_by, zid);
});
