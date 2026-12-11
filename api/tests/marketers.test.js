const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent, lastEmail } = require('./helpers');
let app, db, sup, fin, ms, mk, mkId, code, pkgId, pkg2;
const reg = (a, first, email, extra = {}) => a.post('/api/auth/register').send({ role: 'investor', firstName: first, lastName: 'Buyer', email, phone: '0803000' + Math.floor(1000 + Math.random() * 8999), password: 'Secret123', agreeTerms: true, ...extra });
async function buy(a, units, pkg = pkgId, name) {
  const h = await a.post('/api/holdings').send({ packageId: pkg, units, signedName: name, agree: true }); assert.equal(h.status, 201, JSON.stringify(h.body));
  await a.post('/api/holdings/' + h.body.holding.id + '/pay').send({ method: 'transfer' }); await a.post('/api/holdings/' + h.body.holding.id + '/transfer-sent');
  const list = (await fin.get('/api/admin/payments?status=pending_review')).body.payments;
  const pay = list.find((p) => p.ref === h.body.holding.ref);
  assert.equal((await fin.post('/api/admin/payments/' + pay.id + '/confirm')).status, 200);
}
before(async () => {
  ({ app, db } = await setup({ membershipFee: true, newTerms: true }));
  await addAdmin('Super Admin', 'ops@tafiki.com'); await addAdmin('Finance Officer', 'fin@tafiki.com'); await addAdmin('Member Services', 'ms@tafiki.com');
  sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  fin = agent(app); await fin.post('/api/admin/auth/login').send({ email: 'fin@tafiki.com', password: 'Passw0rd!' });
  ms = agent(app); await ms.post('/api/admin/auth/login').send({ email: 'ms@tafiki.com', password: 'Passw0rd!' });
  pkgId = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Bodija', area: 'Bodija market', city: 'Ibadan' })).body.package.id;
  pkg2 = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Ojoo', area: 'Ojoo terminal', city: 'Ibadan' })).body.package.id;
});
after(async () => { await db.destroy(); });

test('a marketer signs up on their own portal and waits for approval', async () => {
  const cfg = (await agent(app).get('/api/marketers/config')).body; assert.equal(cfg.rules.commissionPct, 3); assert.equal(cfg.rules.bonusEvery, 50); assert.equal(cfg.rules.bonusUnits, 0.5);
  mk = agent(app);
  const bad = await mk.post('/api/marketers/auth/register').send({ firstName: 'Tolu', lastName: 'Ade', email: 'tolu@example.com', phone: '08031112222', password: 'Secret123' });
  assert.equal(bad.status, 400); // must agree to the terms
  const r = await mk.post('/api/marketers/auth/register').send({ firstName: 'Tolu', lastName: 'Ade', email: 'tolu@example.com', phone: '08031112222', password: 'Secret123', city: 'Ibadan', state: 'Oyo', how: 'Church and market networks', agreeTerms: true });
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.marketer.status, 'pending'); assert.match(r.body.marketer.code, /^MK[A-Z0-9]{6}$/);
  code = r.body.marketer.code; mkId = r.body.marketer.id; assert.match(r.body.marketer.link, /\?m=MK/);
  assert.equal((await mk.get('/api/marketers/me')).status, 200); // signed in while under review
  assert.match((await lastEmail('tolu@example.com')).subject, /received your Tafiki marketer application/);
  assert.equal((await agent(app).get('/api/marketers/check?code=' + code)).body.valid, false); // not live until approved
  assert.equal((await agent(app).post('/api/marketers/auth/register').send({ firstName: 'T', lastName: 'A', email: 'tolu@example.com', phone: '08031112222', password: 'Secret123', agreeTerms: true })).status, 409);
});

test('only Member Services (or Super Admin) can approve; approval makes the link live', async () => {
  assert.equal((await fin.post('/api/admin/marketers/' + mkId + '/approve')).status, 403);
  const a = await ms.post('/api/admin/marketers/' + mkId + '/approve'); assert.equal(a.status, 200); assert.equal(a.body.marketer.status, 'active');
  assert.match((await lastEmail('tolu@example.com')).subject, /You are now a Tafiki marketer/);
  const c = (await agent(app).get('/api/marketers/check?code=' + code.toLowerCase())).body; assert.equal(c.valid, true); assert.equal(c.name, 'Tolu A.');
  assert.equal((await agent(app).get('/api/auth/referral?code=' + code)).body.marketer, true); // the member sign-up box knows marketer codes too
});

test('members who join through the link are tied to the marketer and see them on their dashboard', async () => {
  const b = agent(app); assert.equal((await reg(b, 'Bisi', 'bisi@example.com', { mref: code })).status, 201);
  const c = agent(app); assert.equal((await reg(c, 'Chuka', 'chuka@example.com', { ref: code })).status, 201); // typed in the referral box
  const d = agent(app); assert.equal((await reg(d, 'Dayo', 'dayo@example.com', { mref: 'MKNOPE99' })).status, 201);
  const ids = await db('users').whereIn('email', ['bisi@example.com', 'chuka@example.com', 'dayo@example.com']).orderBy('email');
  assert.deepEqual(ids.map((x) => x.marketer_id), [mkId, mkId, null]);
  assert.equal((await db('referrals').count({ n: '*' }).first()).n, 0); // a marketer code is not a member referral
  const me = (await b.get('/api/me/marketer')).body; assert.equal(me.marketer.name, 'Tolu Ade'); assert.equal(me.marketer.code, code);
  assert.equal((await d.get('/api/me/marketer')).body.marketer, null);
  const s = (await mk.get('/api/marketers/me')).body; assert.equal(s.totals.members, 2);
  const chukaRow = s.members.find((x) => x.email === 'chuka@example.com'); assert.equal(chukaRow.name, 'Chuka Buyer'); assert.ok(chukaRow.phone); // full contact details, for follow-up
  assert.equal(chukaRow.stage, 'joined'); assert.equal(s.totals.stageJoined, 2);
});

test('every confirmed purchase earns 3% of unit capital (never the membership fee), and 50 units earns a 0.5 unit bonus', async () => {
  const bisi = agent(app); await bisi.post('/api/auth/login').send({ email: 'bisi@example.com', password: 'Secret123' });
  await db('users').whereIn('email', ['bisi@example.com', 'chuka@example.com']).update({ kyc_status: 'verified' });
  await buy(bisi, 30, pkgId, 'Bisi Buyer');
  let s = (await mk.get('/api/marketers/me')).body;
  assert.equal(s.totals.units, 30); assert.equal(s.totals.commission, 900000); assert.equal(s.commissions[0].purchase, 30000000); assert.equal(s.bonuses.length, 0); assert.equal(s.totals.toNext, 20);
  assert.match((await lastEmail('tolu@example.com')).subject, /Commission earned/);
  { // follow-up stages: Bisi paid; Chuka selected units but has not paid yet
    const chuka = agent(app); await chuka.post('/api/auth/login').send({ email: 'chuka@example.com', password: 'Secret123' });
    const h = await chuka.post('/api/holdings').send({ packageId: pkgId, units: 3, signedName: 'Chuka Buyer', agree: true }); assert.equal(h.status, 201);
    let t = (await mk.get('/api/marketers/me')).body; let c = t.members.find((x) => x.email === 'chuka@example.com'), b = t.members.find((x) => x.email === 'bisi@example.com');
    assert.equal(b.stage, 'paid'); assert.equal(b.unitsPaid, 30); assert.equal(b.stakes[0].status, 'paid');
    assert.equal(c.stage, 'selected'); assert.equal(c.unitsOpen, 3); assert.equal(c.stakes[0].status, 'awaiting'); assert.ok(c.stakes[0].payBy);
    await chuka.post('/api/holdings/' + h.body.holding.id + '/pay').send({ method: 'transfer' }); await chuka.post('/api/holdings/' + h.body.holding.id + '/transfer-sent');
    t = (await mk.get('/api/marketers/me')).body; c = t.members.find((x) => x.email === 'chuka@example.com');
    assert.equal(c.stakes[0].status, 'review'); assert.equal(c.inReview, true); assert.deepEqual([t.totals.stagePaid, t.totals.stageSelected, t.totals.stageJoined], [1, 1, 0]);
    await db('holdings').where({ id: h.body.holding.id }).update({ status: 'cancelled' }); await db('payments').where({ holding_id: h.body.holding.id }).update({ status: 'rejected' }); // leave Chuka's real purchases below clean
  }
  const chuka = agent(app); await chuka.post('/api/auth/login').send({ email: 'chuka@example.com', password: 'Secret123' });
  await buy(chuka, 20, pkgId, 'Chuka Buyer'); await buy(bisi, 25, pkg2, 'Bisi Buyer'); await buy(bisi, 25, pkg2, 'Bisi Buyer'); // a second purchase by the same member earns again
  s = (await mk.get('/api/marketers/me')).body;
  assert.equal(s.totals.units, 100); assert.equal(s.totals.commission, 3000000); assert.equal(s.totals.buyers, 2);
  assert.deepEqual(s.bonuses.map((b) => [b.milestone, b.units, b.value]), [[50, 0.5, 500000], [100, 0.5, 500000]]); // 1 unit in all at 100
  assert.equal(s.totals.bonusUnits, 1); assert.equal(s.totals.nextMilestone, 150);
});

test('the marketer chooses units or cash; Finance fulfils', async () => {
  const s = (await mk.get('/api/marketers/me')).body; const [b1, b2] = s.bonuses;
  assert.equal((await fin.post('/api/admin/marketer-bonuses/' + b1.id + '/fulfil')).status, 400); // not chosen yet
  assert.equal((await mk.post('/api/marketers/me/bonuses/' + b1.id + '/choose').send({ choice: 'gold' })).status, 400);
  assert.equal((await mk.post('/api/marketers/me/bonuses/' + b1.id + '/choose').send({ choice: 'cash' })).status, 200);
  assert.equal((await mk.post('/api/marketers/me/bonuses/' + b2.id + '/choose').send({ choice: 'unit' })).status, 200);
  assert.equal((await ms.post('/api/admin/marketer-bonuses/' + b1.id + '/fulfil')).status, 403);
  const f = await fin.post('/api/admin/marketer-bonuses/' + b1.id + '/fulfil').send({ note: 'Paid to GTBank' }); assert.equal(f.status, 200); assert.equal(f.body.bonus.status, 'fulfilled');
  assert.equal((await mk.post('/api/marketers/me/bonuses/' + b1.id + '/choose').send({ choice: 'unit' })).status, 400); // fulfilled is final
});

test('payouts: needs a bank account, then all earned commission is requested and paid with a reference', async () => {
  assert.equal((await mk.post('/api/marketers/me/payouts')).status, 400); // no bank yet
  assert.equal((await mk.patch('/api/marketers/me').send({ bank: { name: 'GTBank', account: '0123456789', accountName: 'Tolu Ade' } })).status, 200);
  const r = await mk.post('/api/marketers/me/payouts'); assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.totals.available, 0); assert.equal(r.body.totals.requested, 3000000); assert.equal(r.body.payouts[0].status, 'requested');
  assert.equal((await mk.post('/api/marketers/me/payouts')).status, 400); // nothing left to request
  const list = (await agent(app).get('/api/admin/marketers')).status; assert.equal(list, 401);
  const L = (await ms.get('/api/admin/marketers')).body; assert.equal(L.totals.units, 100); assert.equal(L.payouts[0].bank.account, '0123456789');
  const pid = L.payouts[0].id;
  assert.equal((await fin.post('/api/admin/marketer-payouts/' + pid + '/pay')).status, 400); // a reference is required
  assert.equal((await fin.post('/api/admin/marketer-payouts/' + pid + '/pay').send({ reference: 'GTB-778812' })).status, 200);
  const s = (await mk.get('/api/marketers/me')).body; assert.equal(s.totals.paid, 3000000); assert.equal(s.totals.requested, 0);
  assert.match((await lastEmail('tolu@example.com')).subject, /Commission paid/);
  assert.equal((await fin.post('/api/admin/marketer-payouts/' + pid + '/pay').send({ reference: 'again' })).status, 400);
});

test('a suspended marketer cannot sign in, and their link stops tying new members', async () => {
  assert.equal((await ms.post('/api/admin/marketers/' + mkId + '/suspend').send({ note: 'Review' })).status, 200);
  assert.equal((await mk.get('/api/marketers/me')).status, 401);
  assert.equal((await agent(app).post('/api/marketers/auth/login').send({ email: 'tolu@example.com', password: 'Secret123' })).status, 401);
  const e = agent(app); await reg(e, 'Efe', 'efe@example.com', { mref: code });
  assert.equal((await db('users').where({ email: 'efe@example.com' }).first()).marketer_id, null);
  assert.equal((await ms.post('/api/admin/marketers/' + mkId + '/reactivate')).status, 200);
  assert.equal((await agent(app).post('/api/marketers/auth/login').send({ email: 'tolu@example.com', password: 'Secret123' })).status, 200);
});

test('commission and bonus rules are set in the console by Settings', async () => {
  assert.equal((await fin.put('/api/admin/settings/marketers').send({ commissionPct: 5, bonusEvery: 50, bonusUnits: 0.5 })).status, 403);
  const r = await sup.put('/api/admin/settings/marketers').send({ commissionPct: 5, bonusEvery: 50, bonusUnits: 0.5, extraAt100: 0.5, minPayout: 20000, open: true });
  assert.equal(r.status, 200); assert.equal(r.body.rules.commissionPct, 5); assert.equal(r.body.rules.extraAt100, 0.5);
  assert.equal((await agent(app).get('/api/marketers/config')).body.rules.commissionPct, 5);
});

test('a marketer can sign up with a full-size passport photograph (150 KB), and it is kept whole', async () => {
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(150 * 1024, 9)]); const photo = 'data:image/jpeg;base64,' + jpg.toString('base64');
  const a = agent(app); const r = await a.post('/api/marketers/auth/register').send({ firstName: 'Bola', lastName: 'Photo', email: 'photo-cme@example.com', phone: '08035559911', password: 'Secret123', photo, agreeTerms: true });
  assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  assert.equal((await a.get('/api/marketers/me/photo')).body.photo.length, photo.length);
});
