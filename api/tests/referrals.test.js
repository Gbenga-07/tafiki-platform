const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent, lastEmail } = require('./helpers');
let app, db, sup, fin, ada, bola, pkgId, code, bolaId;
const reg = (a, first, email, extra = {}) => a.post('/api/auth/register').send({ role: 'investor', firstName: first, lastName: 'Test', email, phone: '0803000' + Math.floor(1000 + Math.random() * 8999), password: 'Secret123', agreeTerms: true, bank: { name: 'GTBank', account: '0123456789', accountName: first + ' Test' }, ...extra });
async function buyAndConfirm(a, units, pkg = pkgId) {
  const h = await a.post('/api/holdings').send({ packageId: pkg, units, signedName: 'Bola Test', agree: true }); assert.equal(h.status, 201, JSON.stringify(h.body));
  await a.post('/api/holdings/' + h.body.holding.id + '/pay').send({ method: 'transfer' }); await a.post('/api/holdings/' + h.body.holding.id + '/transfer-sent');
  const pay = (await fin.get('/api/admin/payments?status=pending_review')).body.payments.find((p) => p.holding_id === h.body.holding.id || p.holdingId === h.body.holding.id) || (await fin.get('/api/admin/payments?status=pending_review')).body.payments[0];
  assert.equal((await fin.post('/api/admin/payments/' + pay.id + '/confirm')).status, 200);
  return h.body.holding.id;
}
before(async () => {
  ({ app, db } = await setup({ membershipFee: true }));
  await addAdmin('Super Admin', 'ops@tafiki.com'); await addAdmin('Finance Officer', 'fin@tafiki.com');
  sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  fin = agent(app); await fin.post('/api/admin/auth/login').send({ email: 'fin@tafiki.com', password: 'Passw0rd!' });
  ada = agent(app); await reg(ada, 'Ada', 'ada@example.com');
  pkgId = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Ojoo', area: 'Ojoo terminal', city: 'Ibadan', unitsTotal: 40 })).body.package.id;
});
after(async () => { await db.destroy(); });

test('every investor gets a personal referral link', async () => {
  const r = await ada.get('/api/me/referrals'); assert.equal(r.status, 200);
  code = r.body.code; assert.equal(code, 'test.a'); assert.match(r.body.link, /\/test\.a$/);
  const b2 = agent(app); await reg(b2, 'Abi', 'abi@example.com'); assert.equal((await b2.get('/api/me/referrals')).body.code, 'test.a2'); // same surname and initial
  const old = (await db('users').where({ email: 'ada@example.com' }).first()); assert.ok(old.ref_code === null || /^TF/.test(old.ref_code));
  assert.equal(r.body.bonusPct, 1.5); assert.equal(r.body.referrals.length, 0);
  assert.equal((await ada.get('/api/me/referrals')).body.code, code); // stays the same
});

test('a typed code can be checked before sign-up', async () => {
  const ok = (await agent(app).get('/api/auth/referral?code=' + code.toUpperCase())).body; assert.equal(ok.valid, true); assert.equal(ok.by, 'Ada T.');
  assert.equal((await agent(app).get('/api/auth/referral?code=TFNOPE99')).body.valid, false);
  assert.equal((await agent(app).get('/api/auth/referral')).body.valid, false);
  const legacy = await require('../src/lib/referrals').codeFor(await db('users').where({ email: 'ada@example.com' }).first()); // older ?ref=CODE links still work
  assert.equal((await agent(app).get('/api/auth/referral?code=' + legacy)).body.valid, true);
});

test('signing up through the link links the new member; unknown codes are ignored', async () => {
  bola = agent(app); const b = await reg(bola, 'Bola', 'bola@example.com', { ref: code }); assert.equal(b.status, 201); bolaId = b.body.user.id;
  assert.equal((await db('users').where({ id: bolaId }).first()).referred_by, (await db('users').where({ email: 'ada@example.com' }).first()).id);
  const c = agent(app); const x = await reg(c, 'Chi', 'chi@example.com', { ref: 'TFNOPE99' }); assert.equal(x.status, 201);
  assert.equal((await db('users').where({ email: 'chi@example.com' }).first()).referred_by, null);
  const s = (await ada.get('/api/me/referrals')).body; assert.equal(s.totals.invited, 1); assert.equal(s.referrals[0].name, 'Bola T.'); assert.equal(s.referrals[0].status, 'joined');
});

test('the first paid purchase credits 1.5% of unit capital (never the membership fee): half now, half locked', async () => {
  await db('users').where({ id: bolaId }).update({ kyc_status: 'verified' });
  await buyAndConfirm(bola, 40);
  const pay = await db('payments').where({ status: 'success' }).first(); assert.equal(Number(pay.fee_amount), 50000); // the fee rode on this payment
  const s = (await ada.get('/api/me/referrals')).body;
  assert.equal(s.referrals[0].status, 'locked'); assert.equal(s.referrals[0].purchase, 80000000); assert.equal(s.referrals[0].bonus, 1200000);
  assert.equal(s.referrals[0].paidNow, 600000); assert.equal(s.totals.locked, 600000); assert.equal(s.totals.unlocked, 600000);
  const w = (await ada.get('/api/me/wallet')).body; assert.equal(w.balance, 600000); assert.equal(w.locked, 600000);
  assert.deepEqual(w.transactions.filter((t) => t.type === 'referral').map((t) => t.status).sort(), ['completed', 'locked']);
  assert.match((await lastEmail('ada@example.com')).subject, /referral bonus/);
  await db('users').where({ email: 'ada@example.com' }).update({ kyc_status: 'verified' });
  const no = await ada.post('/api/me/wallet/withdrawals').send({ amount: 700000 }); assert.equal(no.status, 400); assert.doesNotMatch(no.body.error, /identity/); // the locked half cannot be withdrawn
});

test('the bonus unlocks at the first payout on that purchase, and only once', async () => {
  await sup.post('/api/admin/packages/' + pkgId + '/open').send({});
  await db('packages').where({ id: pkgId }).update({ opened_at: new Date(Date.now() - 91 * 864e5) });
  const r = await fin.post('/api/admin/payouts/' + pkgId).send({ profit: 48000000 }); assert.equal(r.status, 201, JSON.stringify(r.body));
  const w = (await ada.get('/api/me/wallet')).body; assert.equal(w.balance, 1200000); assert.equal(w.locked, 0);
  const s = (await ada.get('/api/me/referrals')).body; assert.equal(s.referrals[0].status, 'released'); assert.equal(s.totals.unlocked, 1200000);
  const wd = await ada.post('/api/me/wallet/withdrawals').send({ amount: 1200000 }); assert.equal(wd.status, 201, JSON.stringify(wd.body));
  assert.equal(Number((await db('wallet_tx').where({ type: 'referral' }).count({ n: '*' }).first()).n), 2);
});

test('a member referral pays only on the first purchase: a later purchase earns the referrer nothing (the 2% follow-up is for CMEs only)', async () => {
  const before = await db('wallet_tx').where({ type: 'referral' }).select('id', 'amount');
  const pkg2 = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Bodija', area: 'Bodija market', city: 'Ibadan', unitsTotal: 40 })).body.package.id;
  await buyAndConfirm(bola, 5, pkg2);
  const after = await db('wallet_tx').where({ type: 'referral' }).select('id', 'amount');
  assert.deepEqual(after.map((t) => t.id).sort(), before.map((t) => t.id).sort(), 'no new referral credit for a second purchase');
  assert.equal(Number((await db('referrals').count({ n: '*' }).first()).n), 1);
  assert.equal(Number((await db('marketer_commissions').count({ n: '*' }).first()).n), 0, 'a member referral never creates CME commission');
  const s = (await ada.get('/api/me/referrals')).body; assert.equal(s.referrals.length, 1); assert.equal(s.referrals[0].bonus, 1200000);
});

test('the console lists every referral with both members, the purchase and the bonus', async () => {
  const view = agent(app); await addAdmin('Admin', 'view@tafiki.com'); await view.post('/api/admin/auth/login').send({ email: 'view@tafiki.com', password: 'Passw0rd!' });
  const r = await view.get('/api/admin/referrals'); assert.equal(r.status, 200);
  assert.equal(r.body.totals.signups, 1); assert.equal(r.body.totals.bought, 1); assert.equal(r.body.totals.bonuses, 1200000); assert.equal(r.body.totals.unlocked, 1200000); assert.equal(r.body.totals.locked, 0); assert.equal(r.body.referrals[0].paidNow, 600000);
  const x = r.body.referrals[0]; assert.equal(x.referrer.email, 'ada@example.com'); assert.equal(x.referred.email, 'bola@example.com'); assert.equal(x.packageName, 'FOODCORE Ojoo'); assert.equal(x.units, 40); assert.match(x.holdingRef, /^FC-/);
  assert.equal((await view.get('/api/admin/referrals?status=locked')).body.referrals.length, 0);
  assert.equal((await agent(app).get('/api/admin/referrals')).status, 401);
});
