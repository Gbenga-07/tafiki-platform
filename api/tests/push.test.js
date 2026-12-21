// Phone notifications for the Tafiki Foodcore app: devices are saved per member, notices follow the member's
// Notifications screen, codes and links never go to a phone, and nothing is sent until keys are set.
const { test, before, after } = require('node:test'); const assert = require('node:assert');
const { setup, agent } = require('./helpers');
const push = require('../src/lib/push'); const { sendEmail } = require('../src/lib/mailer');
let app, db, a, uid; const sent = [];
const TOKEN = 'fcm-token-' + 'a'.repeat(40);
before(async () => { ({ app, db } = await setup()); a = agent(app);
  assert.equal((await a.post('/api/auth/register').send({ role: 'investor', firstName: 'Ada', lastName: 'Obi', email: 'ada.push@example.com', phone: '08031112222', password: 'Secret123', agreeTerms: true })).status, 201);
  uid = (await db('users').where({ email: 'ada.push@example.com' }).first('id')).id; });
after(async () => { push._setTransport(null); await db.destroy(); });
const tick = () => new Promise((r) => setTimeout(r, 60));

test('off until keys are set: the app is told so and nothing is sent', async () => {
  assert.deepEqual((await a.get('/api/me/push')).body.enabled, { android: false, ios: false });
  assert.equal((await a.post('/api/me/push').send({ token: TOKEN, platform: 'android' })).status, 200);
  assert.deepEqual(await push.sendToUser(uid, { title: 'Tafiki', body: 'Hello' }), { sent: 0 });
});

test('a device is saved once, bad input is refused, and signed-out visitors cannot register', async () => {
  await a.post('/api/me/push').send({ token: TOKEN, platform: 'android' });
  assert.equal((await db('push_devices').where({ user_id: uid })).length, 1, 'the same phone is not saved twice');
  assert.equal((await a.post('/api/me/push').send({ token: 'short', platform: 'android' })).status, 400);
  assert.equal((await a.post('/api/me/push').send({ token: TOKEN, platform: 'windows' })).status, 400);
  assert.equal((await agent(app).post('/api/me/push').send({ token: TOKEN, platform: 'android' })).status, 401);
});

test('a member notice reaches the phone with its subject; a code or sign-in link never does', async () => {
  push._setTransport(async (d, n) => { sent.push({ d, n }); return 'ok'; });
  await sendEmail({ to: 'ada.push@example.com', name: 'Ada', category: 'payouts', subject: 'Payout 1 from FOODCORE Bodija: ₦416,665', lead: 'Your payout is in your wallet.' }); await tick();
  assert.equal(sent.length, 1); assert.equal(sent[0].n.title, 'Tafiki'); assert.match(sent[0].n.body, /^Payout 1 from FOODCORE Bodija/); assert.equal(sent[0].d.token, TOKEN);
  await sendEmail({ to: 'ada.push@example.com', name: 'Ada', category: 'security', subject: 'Your Tafiki sign-in code', lead: '123456' }); await tick();
  await sendEmail({ to: 'ada.push@example.com', name: 'Ada', category: 'account', subject: 'Confirm your email', lead: 'x' }); await tick();
  assert.equal(sent.length, 1, 'codes and confirmation links stay in email');
});

test('a phone that removed the app is forgotten; signing out or closing the account stops notices', async () => {
  push._setTransport(async () => 'gone');
  await push.sendToUser(uid, { body: 'x' });
  assert.equal((await db('push_devices').where({ user_id: uid })).length, 0);
  await a.post('/api/me/push').send({ token: TOKEN, platform: 'ios' });
  assert.equal((await a.delete('/api/me/push').send({ token: TOKEN })).status, 200);
  assert.equal((await db('push_devices').where({ user_id: uid })).length, 0);
  await a.post('/api/me/push').send({ token: TOKEN, platform: 'ios' }); await push.forgetAll(uid);
  assert.equal((await db('push_devices').where({ user_id: uid })).length, 0);
});

test('a mart also gets its notices on the phone, since the app serves marts too', async () => {
  await db('users').insert({ id: 'mart-1', role: 'retailer', name: 'Kemi Ade', shop: 'FOODCORE Mokola', email: 'mart.push@example.com', phone: '0803', password_hash: 'x' });
  await push.register('mart-1', 'ios', 'apns-' + 'b'.repeat(40));
  const got = []; push._setTransport(async (d, n) => { got.push(n); return 'ok'; });
  await sendEmail({ to: 'mart.push@example.com', name: 'Kemi', category: 'delivery', subject: 'Your stock delivery is on the way', lead: 'A delivery is coming.' }); await tick();
  assert.equal(got.length, 1); assert.equal(got[0].body, 'Your stock delivery is on the way'); assert.doesNotMatch(got[0].title + got[0].body, /investor/i);
});
