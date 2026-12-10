// Account emails: welcome on sign-up, active on email confirmation, suspended / reactivated, closure (by the member or Tafiki).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
let app, db, a, uid, sup;
const mails = (to, like) => db('emails').where({ to_email: to }).where('subject', 'like', like);
before(async () => {
  ({ app, db } = await setup());
  await addAdmin('Super Admin', 'ops@tafiki.com'); sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  a = agent(app, { confirm: false });
  const r = await a.post('/api/auth/register').send({ role: 'investor', firstName: 'Bola', lastName: 'Ade', email: 'bola@example.com', phone: '08031112222', password: 'Secret123', agreeTerms: true, bank: { name: 'GTBank', account: '0123456789', accountName: 'Bola Ade' } });
  assert.equal(r.status, 201); uid = r.body.user.id;
});
after(async () => { await db.destroy(); });

test('sign-up sends ONE email: welcome, account details, membership number and the confirm button', async () => {
  const w = await mails('bola@example.com', 'Welcome to Tafiki: confirm your email'); assert.equal(w.length, 1);
  const sent = (await db('emails').where({ to_email: 'bola@example.com' })).filter((e) => e.status !== 'in_app');
  assert.equal(sent.length, 1, 'no other email at sign-up');
  const u = await db('users').where({ id: uid }).first();
  assert.match(w[0].body_text, new RegExp('Membership number: ' + u.coop_no)); assert.equal(w[0].category, 'account');
});
test('the confirmation link confirms the email and signs the member in once; "account is active" is shown in the app, not emailed', async () => {
  const m = await mails('bola@example.com', 'Welcome to Tafiki: confirm your email'); assert.equal(m.length, 1);
  const t = m[0].body_text.match(/#confirm\?t=([\w-]+)/)[1]; assert.ok(t.length > 20); assert.doesNotMatch(m[0].body_text, /CONFIRMATION CODE/); assert.match(m[0].body_text, /#terms/, 'the welcome email links to the Terms the member accepted');
  assert.equal((await a.get('/api/me')).status, 401, 'signing up does not sign in');
  const blocked = await agent(app).post('/api/auth/login').send({ email: 'bola@example.com', password: 'Secret123' });
  assert.equal(blocked.status, 403); assert.equal(blocked.body.code, 'email_unconfirmed');
  const rs = await agent(app).post('/api/auth/verify-email/send').send({ email: 'bola@example.com' }); assert.equal(rs.status, 200);
  const again = (await mails('bola@example.com', 'Your new Tafiki confirmation link')); assert.equal(again.length, 1, 'new link sent');
  await agent(app).post('/api/auth/verify-email/send').send({ email: 'bola@example.com' });
  assert.equal((await mails('bola@example.com', 'Your new Tafiki confirmation link')).length, 1, 'not twice within a minute');
  assert.equal((await agent(app).post('/api/auth/verify-email/send').send({ email: 'nobody@example.com' })).status, 200);
  const fresh = agent(app); assert.equal((await fresh.get('/api/me')).status, 401);
  assert.equal((await fresh.post('/api/auth/confirm-email').send({ token: t })).status, 400, 'the first link stopped working when a new one was sent');
  const t2 = (await mails('bola@example.com', 'Your new Tafiki confirmation link'))[0].body_text.match(/#confirm\?t=([\w-]+)/)[1];
  const c = await fresh.post('/api/auth/confirm-email').send({ token: t2 }); assert.equal(c.status, 200, JSON.stringify(c.body)); assert.equal(c.body.user.emailVerified, true);
  assert.equal((await fresh.get('/api/me')).status, 200, 'signed in by the link');
  assert.equal((await agent(app).post('/api/auth/confirm-email').send({ token: t2 })).status, 400, 'works once');
  assert.equal((await agent(app).post('/api/auth/login').send({ email: 'bola@example.com', password: 'Secret123' })).status, 200, 'password sign-in works once confirmed');
  assert.equal((await agent(app).post('/api/auth/confirm-email').send({ token: 'nope' })).status, 400);
  const act = await mails('bola@example.com', 'Your Tafiki account is active'); assert.equal(act.length, 1); assert.equal(act[0].status, 'in_app'); assert.ok(act[0].notify);
  assert.equal((await fresh.post('/api/auth/verify-email/resend')).body.alreadyConfirmed, true);
  a = fresh; // signed in from here on
});
test('suspend and reactivate each send an email; a suspended member cannot sign in', async () => {
  assert.equal((await sup.post('/api/admin/users/' + uid + '/status').send({ status: 'suspended', reason: 'Checking a document' })).status, 200);
  const s = await mails('bola@example.com', '%suspended'); assert.equal(s.length, 1); assert.match(s[0].body_text, /Checking a document/);
  assert.match((await agent(app).post('/api/auth/login').send({ email: 'bola@example.com', password: 'Secret123' })).body.error, /suspended/);
  await sup.post('/api/admin/users/' + uid + '/status').send({ status: 'active' });
  assert.equal((await mails('bola@example.com', '%active again')).length, 1);
});
test('closing is refused while money is owed, then closes with a statement email and blocks sign-in', async () => {
  a = agent(app); await a.post('/api/auth/login').send({ email: 'bola@example.com', password: 'Secret123' });
  await db('wallet_tx').insert({ id: 'cl1', user_id: uid, type: 'payout', amount: 5000, status: 'completed', memo: 't', created_at: new Date() });
  const chk = await a.get('/api/me/close'); assert.equal(chk.body.canClose, false); assert.match(chk.body.blockers[0], /wallet/);
  assert.equal((await a.post('/api/me/close').send({ password: 'Secret123' })).status, 400);
  await db('wallet_tx').where({ id: 'cl1' }).del();
  assert.equal((await a.post('/api/me/close').send({ password: 'wrong' })).status, 400);
  assert.equal((await a.post('/api/me/close').send({ password: 'Secret123', reason: 'Moving abroad' })).status, 200);
  const c = await mails('bola@example.com', '%account is closed%'); assert.equal(c.length, 1); assert.match(c[0].body_text, /closure statement/i); assert.ok(c[0].receipt_no);
  assert.equal((await a.get('/api/me')).status, 401, 'signed out everywhere');
  assert.match((await agent(app).post('/api/auth/login').send({ email: 'bola@example.com', password: 'Secret123' })).body.error, /closed/);
});

test('admin deletes an account: it moves to Inactive Accounts with all data kept, and can be reactivated', async () => {
  const s = agent(app); const r = await s.post('/api/auth/register').send({ role: 'investor', firstName: 'Dayo', lastName: 'Ige', email: 'dayo@example.com', phone: '08031119999', password: 'Secret123', agreeTerms: true });
  const id = r.body.user.id;
  assert.equal((await sup.post('/api/admin/users/' + id + '/delete').send({ reason: '' })).status, 400, 'reason needed');
  const ed = await sup.patch('/api/admin/users/' + id).send({ phone: '08030000000', city: 'Ibadan' }); assert.equal(ed.status, 200); assert.deepEqual(ed.body.changed.sort(), ['city', 'phone']);
  const d = await sup.post('/api/admin/users/' + id + '/delete').send({ reason: 'Duplicate account' }); assert.equal(d.status, 200, JSON.stringify(d.body));
  const u = (await sup.get('/api/admin/users/' + id)).body.user;
  assert.equal(u.status, 'closed'); assert.equal(u.deleted, true); assert.equal(u.closedReason, 'Duplicate account'); assert.ok(u.closedAt); assert.ok(u.closedBy);
  assert.equal(u.email, 'dayo@example.com'); assert.equal(u.phone, '08030000000'); assert.ok(await db('users').where({ id }).first(), 'record kept');
  assert.equal((await agent(app).post('/api/auth/login').send({ email: 'dayo@example.com', password: 'Secret123' })).status, 401, 'cannot sign in');
  assert.ok((await sup.get('/api/admin/users')).body.users.some((x) => x.id === id && x.deleted), 'still listed for the console');
  assert.equal((await sup.post('/api/admin/users/' + id + '/status').send({ status: 'active' })).status, 200);
  const back = (await sup.get('/api/admin/users/' + id)).body.user; assert.equal(back.status, 'active'); assert.equal(back.deleted, false); assert.equal(back.closedAt, null);
  assert.equal((await agent(app).post('/api/auth/login').send({ email: 'dayo@example.com', password: 'Secret123' })).status, 200);
  assert.equal((await mails('dayo@example.com', 'Your Tafiki account is active again')).length, 1);
});

test('a closed or deleted account frees its email for a new registration; it cannot then be reactivated with that email', async () => {
  const r1 = await agent(app).post('/api/auth/register').send({ role: 'investor', firstName: 'Kemi', lastName: 'Ade', email: 'kemi@example.com', phone: '08031117777', password: 'Secret123', agreeTerms: true });
  const old = r1.body.user.id;
  assert.equal((await agent(app).post('/api/auth/register').send({ role: 'investor', firstName: 'Kemi', lastName: 'Ade', email: 'kemi@example.com', phone: '08031117777', password: 'Secret123', agreeTerms: true })).status, 409, 'taken while open');
  assert.equal((await sup.post('/api/admin/users/' + old + '/delete').send({ reason: 'Wants a fresh start' })).status, 200);
  assert.equal((await sup.get('/api/admin/users/' + old)).body.user.email, 'kemi@example.com', 'the console still shows the old address');
  assert.equal((await sup.get('/api/admin/users?q=kemi@')).body.users.filter((x) => x.id === old).length, 1, 'found by the old address');
  const r2 = await agent(app).post('/api/auth/register').send({ role: 'investor', firstName: 'Kemi', lastName: 'Adeyemi', email: 'Kemi@example.com', phone: '08031117777', password: 'Secret456', agreeTerms: true });
  assert.equal(r2.status, 201, JSON.stringify(r2.body)); assert.notEqual(r2.body.user.id, old);
  assert.equal((await agent(app).post('/api/auth/login').send({ email: 'kemi@example.com', password: 'Secret456' })).status, 200, 'the new account signs in');
  const re = await sup.post('/api/admin/users/' + old + '/status').send({ status: 'active' }); assert.equal(re.status, 409); assert.match(re.body.error, /newer account/);
  assert.equal((await db('users').where({ id: old }).first()).status, 'closed');
});

test('an account that still holds units or money cannot be deleted', async () => {
  const id = (await db('users').where({ email: 'dayo@example.com' }).first()).id;
  await db('wallet_tx').insert({ id: 'wt-del-1', user_id: id, type: 'adjustment', amount: 5000, status: 'completed', memo: 'test' }); // test database only
  const d = await sup.post('/api/admin/users/' + id + '/delete').send({ reason: 'Test' }); assert.equal(d.status, 400); assert.match(d.body.error, /Their wallet/);
  assert.equal((await db('users').where({ id }).first()).status, 'active');
  await db('wallet_tx').where({ id: 'wt-del-1' }).del();
});
