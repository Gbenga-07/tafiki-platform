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
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.marketer.status, 'pending'); assert.equal(r.body.marketer.code, 'ADET');
  code = r.body.marketer.code; mkId = r.body.marketer.id; assert.match(r.body.marketer.link, /\/cme\/ade\.t$/);
  assert.equal((await mk.get('/api/marketers/me')).status, 200); // signed in (by the emailed link) while under review
  assert.match((await lastEmail('tolu@example.com')).subject, /Confirm your email for your Tafiki CME account/);
  { // as for members: signing up does not sign in. The emailed link confirms the address and signs in, once.
    const raw = agent(app, { confirm: false }); const r2 = await raw.post('/api/marketers/auth/register').send({ firstName: 'Kemi', lastName: 'Wait', email: 'kemi-wait@example.com', phone: '08034445566', password: 'Secret123', agreeTerms: true });
    assert.equal(r2.status, 201); assert.equal(r2.body.confirmEmail, true); assert.equal(r2.body.email, 'kemi-wait@example.com'); assert.equal((await raw.get('/api/marketers/me')).status, 401, 'no session until the email is confirmed');
    const li = await agent(app).post('/api/marketers/auth/login').send({ email: 'kemi-wait@example.com', password: 'Secret123' }); assert.equal(li.status, 403); assert.equal(li.body.code, 'email_unconfirmed');
    const { getDb } = require('../src/db'); const tok = async () => ((await getDb()('emails').where({ to_email: 'kemi-wait@example.com' }).where('body_text', 'like', '%#confirm?t=%').orderBy('created_at', 'desc').first()).body_text.match(/\/cme\/#confirm\?t=([A-Za-z0-9_-]+)/) || [])[1];
    const t1 = await tok(); assert.ok(t1, 'the link opens the CME portal');
    assert.equal((await agent(app).post('/api/marketers/auth/verify-email/send').send({ email: 'kemi-wait@example.com' })).status, 200); assert.equal((await agent(app).post('/api/marketers/auth/verify-email/send').send({ email: 'nobody@example.com' })).status, 200);
    const t2 = await tok(); assert.notEqual(t2, t1); assert.equal((await raw.post('/api/marketers/auth/confirm-email').send({ token: t1 })).status, 400, 'an older link stops working');
    const c = await raw.post('/api/marketers/auth/confirm-email').send({ token: t2 }); assert.equal(c.status, 200, JSON.stringify(c.body)); assert.equal(c.body.marketer.status, 'pending'); assert.equal((await raw.get('/api/marketers/me')).status, 200);
    assert.equal((await agent(app).post('/api/marketers/auth/confirm-email').send({ token: t2 })).status, 400, 'works once');
    assert.equal((await agent(app).post('/api/marketers/auth/login').send({ email: 'kemi-wait@example.com', password: 'Secret123' })).status, 200);
  }
  assert.equal((await agent(app).get('/api/marketers/check?code=' + code)).body.valid, false); // not live until approved
  assert.equal((await agent(app).post('/api/marketers/auth/register').send({ firstName: 'T', lastName: 'A', email: 'tolu@example.com', phone: '08031112222', password: 'Secret123', agreeTerms: true })).status, 409);
});

test('the CME code is the last name plus the first initial; a taken code gets a number; odd names still get a code', async () => {
  assert.equal(code, 'ADET', 'Tolu Ade');
  const M = require('../src/lib/marketers');
  assert.equal(await M.newCode('Tola', 'Ade'), 'ADET2');
  assert.equal(M.slugFor('EYIOLAWIG'), 'eyiolawi.g'); assert.equal(M.slugFor('ADET2'), 'ade.t2'); assert.equal(M.slugFor('MK7K2QMX'), 'mk7k2qmx');
  assert.equal(await M.newCode('Chidi', "O'Brien-Okonkwo-Adeleke"), 'OBRIENOKONKC'); assert.equal((await M.newCode('Chidi', "O'Brien-Okonkwo-Adeleke")).length, 12);
  assert.equal(await M.newCode('Zoë', 'Ñandú'), 'NANDUZ');
  assert.match(await M.newCode('李', '王'), /^MK[A-Z0-9]{6}$/);
});

test('only Member Services (or Super Admin) can approve; approval makes the link live', async () => {
  assert.equal((await fin.post('/api/admin/marketers/' + mkId + '/approve')).status, 403);
  const a = await ms.post('/api/admin/marketers/' + mkId + '/approve'); assert.equal(a.status, 200); assert.equal(a.body.marketer.status, 'active');
  assert.ok(await db('emails').where({ to_email: 'tolu@example.com', subject: 'You are now a Tafiki Company Marketing Executive' }).first(), 'welcome sent'); assert.match((await lastEmail('tolu@example.com')).subject, /Your CME Remuneration Package/); // the documents follow the welcome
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
  const me = (await b.get('/api/me/marketer')).body; assert.equal(me.marketer.name, 'Tolu Ade'); assert.equal(me.marketer.code, code); assert.equal(me.marketer.verified, false, 'no badge before the identity check passes');
  assert.equal((await d.get('/api/me/marketer')).body.marketer, null);
  const s = (await mk.get('/api/marketers/me')).body; assert.equal(s.totals.members, 2);
  const chukaRow = s.members.find((x) => x.email === 'chuka@example.com'); assert.equal(chukaRow.name, 'Chuka Buyer'); assert.ok(chukaRow.phone); // full contact details, for follow-up
  assert.equal(chukaRow.stage, 'joined'); assert.equal(s.totals.stageJoined, 2);
});

test('a CME sees only name, phone, email and unit details for their members', async () => {
  const d = (await mk.get('/api/marketers/me')).body; assert.ok(d.members.length > 0);
  for (const x of d.members) { for (const k of ['city', 'idCheck', 'verified', 'emailConfirmed', 'address', 'kyc_status', 'dob', 'bank']) assert.equal(x[k], undefined, k + ' is not shown to a CME'); assert.ok(x.name && x.email && x.phone); assert.ok(Array.isArray(x.stakes)); }
});

test('a member\'s first stake earns 3% of unit capital and every later stake 2% (never the membership fee), and 50 units earns a 0.5 unit bonus', async () => {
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
  await buy(chuka, 20, pkgId, 'Chuka Buyer'); await buy(bisi, 25, pkg2, 'Bisi Buyer'); await buy(bisi, 25, pkg2, 'Bisi Buyer'); // later stakes by the same member earn again, at the lower rate
  s = (await mk.get('/api/marketers/me')).body;
  { // Bisi: first stake of 30 units at 3%, then two later stakes of 25 at 2%. Chuka: first stake of 20 at 3% (his cancelled, unpaid selection is not a stake).
    const rows = s.commissions.filter((c) => c.kind !== 'bonus').map((c) => [c.member.split(' ')[0], c.units, c.pct, c.amount]).sort((a, b) => a[0].localeCompare(b[0]) || b[1] - a[1]);
    assert.deepEqual(rows, [['Bisi', 30, 3, 900000], ['Bisi', 25, 2, 500000], ['Bisi', 25, 2, 500000], ['Chuka', 20, 3, 600000]]);
    assert.match((await lastEmail('tolu@example.com')).subject, /Commission earned|You reached/); }
  assert.equal(s.totals.units, 100); assert.equal(s.totals.commission, 2500000); assert.equal(s.totals.buyers, 2);
  assert.deepEqual(s.bonuses.map((b) => [b.milestone, b.units, b.value]), [[50, 0.5, 500000], [100, 0.5, 500000]]); // 1 unit in all at 100
  assert.equal(s.totals.bonusUnits, 1); assert.equal(s.totals.nextMilestone, 150);
});

test('the marketer chooses units or cash; cash goes straight into the wallet and history, units are issued by Finance', async () => {
  const s = (await mk.get('/api/marketers/me')).body; const [b1, b2] = s.bonuses;
  assert.equal((await fin.post('/api/admin/marketer-bonuses/' + b1.id + '/fulfil')).status, 400); // not chosen yet
  assert.equal((await mk.post('/api/marketers/me/bonuses/' + b1.id + '/choose').send({ choice: 'gold' })).status, 400);
  const before = s.totals;
  const c = await mk.post('/api/marketers/me/bonuses/' + b1.id + '/choose').send({ choice: 'cash' }); assert.equal(c.status, 200);
  const cb = c.body.bonuses.find((x) => x.id === b1.id); assert.equal(cb.status, 'fulfilled'); assert.equal(cb.choice, 'cash');
  assert.equal(c.body.totals.available, before.available + b1.value, 'the cash value is in the wallet');
  assert.equal(c.body.totals.units, before.units, 'a bonus is not a sale'); assert.equal(c.body.totals.buyers, before.buyers);
  const line = c.body.commissions.find((x) => x.kind === 'bonus'); assert.ok(line, 'it shows in the history'); assert.equal(line.amount, b1.value); assert.equal(line.status, 'earned');
  assert.match((await lastEmail('tolu@example.com')).subject, /bonus is in your wallet/);
  assert.equal((await mk.post('/api/marketers/me/bonuses/' + b1.id + '/choose').send({ choice: 'cash' })).status, 400, 'credited once only');
  assert.equal((await mk.post('/api/marketers/me/bonuses/' + b1.id + '/choose').send({ choice: 'unit' })).status, 400); // fulfilled is final
  assert.equal((await mk.get('/api/marketers/me')).body.commissions.filter((x) => x.kind === 'bonus').length, 1);
  assert.equal((await mk.post('/api/marketers/me/bonuses/' + b2.id + '/choose').send({ choice: 'unit' })).status, 200);
  assert.equal((await ms.post('/api/admin/marketer-bonuses/' + b2.id + '/fulfil')).status, 403);
  const f = await fin.post('/api/admin/marketer-bonuses/' + b2.id + '/fulfil').send({ note: 'Issued in FOODCORE Bodija' }); assert.equal(f.status, 200); assert.equal(f.body.bonus.status, 'fulfilled');
  assert.equal((await mk.get('/api/marketers/me')).body.commissions.filter((x) => x.kind === 'bonus').length, 1, 'units add nothing to the wallet');
});

test('payouts: needs a bank account, then all earned commission is requested and paid with a reference', async () => {
  assert.equal((await mk.post('/api/marketers/me/payouts')).status, 400); // no bank yet
  // the bank account is saved only with the 6-digit code emailed to the CME
  const bank = { name: 'GTBank', account: '0123456789', accountName: 'Tolu Ade' };
  assert.equal((await mk.patch('/api/marketers/me').send({ bank })).status, 400);
  assert.equal((await mk.post('/api/marketers/me/bank/code').send({})).status, 200);
  const codeMail = await db('emails').where({ to_email: 'tolu@example.com', subject: 'Your code to change your bank account' }).orderBy('created_at', 'desc').first();
  const emailed = codeMail.body_text.match(/\b(\d{6})\b/)[1];
  assert.equal((await mk.patch('/api/marketers/me').send({ bank, code: emailed === '000000' ? '111111' : '000000' })).status, 400);
  assert.equal((await mk.patch('/api/marketers/me').send({ bank, code: emailed })).status, 200);
  assert.equal((await mk.patch('/api/marketers/me').send({ bank, code: emailed })).status, 400, 'a code works once');
  assert.match((await lastEmail('tolu@example.com')).subject, /bank account was changed/);
  assert.equal((await mk.patch('/api/marketers/me').send({ phone: '08030001111' })).status, 200, 'other details need no code');
  const r = await mk.post('/api/marketers/me/payouts'); assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.totals.available, 0); assert.equal(r.body.totals.requested, 3000000, 'commission plus the bonus taken as cash'); assert.equal(r.body.payouts[0].status, 'requested');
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

test('the console opens one CME in full: details, bank, terms and every member with their units', async () => {
  const r = await ms.get('/api/admin/marketers/' + mkId); assert.equal(r.status, 200);
  assert.equal(r.body.marketer.id, mkId); assert.ok(r.body.marketer.code); assert.ok(r.body.marketer.link.includes('/cme/'));
  assert.ok(r.body.marketer.bank && r.body.marketer.bank.account, 'the team sees the full bank account to pay');
  assert.ok(r.body.marketer.termsVersion);
  assert.ok(r.body.members.length >= 1); const m = r.body.members[0];
  for (const k of ['name', 'email', 'phone', 'joinedAt', 'stage']) assert.ok(k in m, k);
  assert.ok(r.body.members.some((x) => x.unitsPaid > 0 && x.commission > 0));
  assert.ok(r.body.commissions.length >= 1); assert.ok(Array.isArray(r.body.payouts));
  assert.equal((await ms.get('/api/admin/marketers/nope')).status, 404);
  assert.equal((await agent(app).get('/api/admin/marketers/' + mkId)).status, 401);
});
test('the welcome call: the team marks it done and the CME and their members see it', async () => {
  assert.equal((await mk.get('/api/marketers/me')).body.marketer.calledAt, null);
  assert.equal((await fin.post('/api/admin/marketers/' + mkId + '/call-done')).status, 403);
  const r = await ms.post('/api/admin/marketers/' + mkId + '/call-done'); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.ok(r.body.marketer.calledAt);
  const again = await ms.post('/api/admin/marketers/' + mkId + '/call-done'); assert.equal(String(again.body.marketer.calledAt), String(r.body.marketer.calledAt), 'marked once');
  assert.ok((await mk.get('/api/marketers/me')).body.marketer.calledAt);
  assert.equal((await ms.post('/api/admin/marketers/nope/call-done')).status, 404);
});
test('a suspended CME cannot sign in and their link stops tying new members, but earnings continue and unlock when the suspension is lifted', async () => {
  assert.equal((await ms.post('/api/admin/marketers/' + mkId + '/suspend').send({ note: 'Review' })).status, 200);
  assert.equal((await mk.get('/api/marketers/me')).status, 401);
  assert.equal((await agent(app).post('/api/marketers/auth/login').send({ email: 'tolu@example.com', password: 'Secret123' })).status, 401);
  const e = agent(app); await reg(e, 'Efe', 'efe@example.com', { mref: code });
  assert.equal((await db('users').where({ email: 'efe@example.com' }).first()).marketer_id, null);
  // earnings continue during a suspension: an existing member's payment is still credited, quietly, but cannot be withdrawn yet
  const pkg3 = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Challenge', area: 'Challenge', city: 'Ibadan' })).body.package.id;
  const chuka = agent(app); await chuka.post('/api/auth/login').send({ email: 'chuka@example.com', password: 'Secret123' });
  const mailsBefore = Number((await db('emails').where({ to_email: 'tolu@example.com' }).count({ n: '*' }).first()).n);
  await buy(chuka, 2, pkg3, 'Chuka Buyer');
  const held = await db('marketer_commissions').where({ marketer_id: mkId }).orderBy('created_at', 'desc').first();
  assert.equal(held.units, 2); assert.equal(Number(held.pct), 2, 'a later stake by a member who already bought'); assert.equal(Number(held.amount), 40000); assert.equal(held.status, 'earned');
  assert.equal(Number((await db('emails').where({ to_email: 'tolu@example.com' }).count({ n: '*' }).first()).n), mailsBefore, 'no commission email while suspended');
  assert.equal((await mk.post('/api/marketers/me/payouts').send({})).status, 401, 'nothing can be requested while suspended');
  assert.equal((await ms.post('/api/admin/marketers/' + mkId + '/reactivate')).status, 200);
  const back = agent(app); const li = await back.post('/api/marketers/auth/login').send({ email: 'tolu@example.com', password: 'Secret123' }); assert.equal(li.status, 200);
  assert.ok(li.body.commissions.some((c) => c.id === held.id || (c.units === 2 && c.amount === 40000)), 'the held commission is in the portal once the suspension is lifted');
  const po = await back.post('/api/marketers/me/payouts').send({}); assert.equal(po.status, 201, JSON.stringify(po.body).slice(0, 200));
  assert.ok(po.body.payouts.some((x) => x.status === 'requested' && x.amount >= 40000));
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

test('identity: a marketer takes the same Smile ID check (NIN and selfie); a pass verifies them, a doubt goes to the team, the team can confirm by hand', async () => {
  const kyc = require('../src/lib/kyc'); const smile = require('smile-identity-core');
  const keys = ['SMILE_PARTNER_ID', 'SMILE_API_KEY', 'IDENTITY_CHECKS', 'SMILE_LINK_URL', 'SMILE_LINK_ID_TYPES', 'SMILE_API']; const old = {}; keys.forEach((k) => { old[k] = process.env[k]; });
  Object.assign(process.env, { SMILE_PARTNER_ID: '9663', SMILE_API_KEY: 'k', IDENTITY_CHECKS: 'on', SMILE_LINK_URL: 'https://links.usesmileid.com/9663/ref-x', SMILE_API: '' }); delete process.env.SMILE_LINK_ID_TYPES;
  try {
    const asked = []; let n = 0;
    kyc.setLinkImpl(async (path, body) => { if (path) return { id_types: [] }; asked.push(body); return { link: 'https://links.usesmileid.com/9663/own-' + (++n) }; });
    const signed = (b) => { const s = new smile.Signature('9663', 'k').generate_signature(); return agent(app).raw.post('/webhooks/smileid').send({ ...b, signature: s.signature, timestamp: s.timestamp }); };
    const apply = async (email) => { const a = agent(app); const r = await a.post('/api/marketers/auth/register').send({ firstName: 'Ngozi', lastName: 'Check', email, phone: '08035550' + String(Math.random()).slice(2, 5), password: 'Secret123', agreeTerms: true }); assert.equal(r.status, 201); return [a, r.body.marketer]; };
    const [a, m] = await apply('id1-cme@example.com'); assert.equal(m.idCheck, 'none');
    assert.equal((await agent(app).post('/api/marketers/me/kyc/start').send({})).status, 401);
    const st = await a.post('/api/marketers/me/kyc/start').send({}); assert.equal(st.status, 200, JSON.stringify(st.body)); assert.match(st.body.link, /own-1$/);
    const sent = asked[0]; assert.deepEqual(sent.id_types.map((i) => i.id_type + ':' + i.verification_method), ['NIN_V2:biometric_kyc', 'BANK_ACCOUNT:enhanced_kyc'], 'NIN with a selfie or a bank account, the same as members get');
    assert.match(sent.redirect_url, /\/cme\/\?kyc-done$/); assert.equal(sent.user_id, m.id);
    assert.equal((await a.get('/api/marketers/me')).body.marketer.idCheck, 'pending');
    // an unsigned callback is refused; a signed pass verifies the marketer and no member record is touched
    assert.equal((await agent(app).raw.post('/webhooks/smileid').send({ PartnerParams: { job_id: st.body.jobId, user_id: m.id }, ResultCode: '1012' })).status, 401);
    await signed({ PartnerParams: { job_id: 'smile-own-id', user_id: m.id }, ResultCode: '1012', ResultText: 'Enroll User', IDType: 'NIN_V2', SmileJobID: '0000001' }); await new Promise((r) => setTimeout(r, 300));
    { // verified by Smile ID: approved at once, before the call, with one email; the link is live
      const me = (await a.get('/api/marketers/me')).body.marketer; assert.equal(me.idCheck, 'verified'); assert.equal(me.status, 'active');
      assert.ok(await db('emails').where({ to_email: 'id1-cme@example.com', subject: 'You are now a Tafiki Company Marketing Executive' }).first(), 'welcome sent'); assert.match((await lastEmail('id1-cme@example.com')).subject, /Your CME Remuneration Package/); // the documents follow the welcome
      assert.equal((await agent(app).get('/api/marketers/check?code=' + me.code)).body.valid, true);
      assert.match((await db('marketers').where({ id: m.id }).first()).decision_note, /automatically/); }
    assert.equal(await db('kyc_checks').where({ user_id: m.id }).first(), undefined);
    assert.equal((await a.post('/api/marketers/me/kyc/start').send({})).status, 409);
    // a result Smile ID is not sure of goes to the team, who can confirm it in the console (Member Services, not Finance)
    const [b, m2] = await apply('id2-cme@example.com'); const s2 = await b.post('/api/marketers/me/kyc/start').send({});
    await signed({ PartnerParams: { job_id: s2.body.jobId, user_id: m2.id }, ResultCode: '1013', ResultText: 'Partial match' }); await new Promise((r) => setTimeout(r, 300));
    { const me = (await b.get('/api/marketers/me')).body.marketer; assert.equal(me.idCheck, 'review'); assert.equal(me.status, 'pending', 'a doubtful result approves nobody'); }
    assert.equal((await fin.post('/api/admin/marketers/' + m2.id + '/verify-id')).status, 403);
    { // the team finishes the review: the CME is verified, approved at once and emailed
      const v = (await ms.post('/api/admin/marketers/' + m2.id + '/verify-id')).body.marketer; assert.equal(v.idCheck, 'verified'); assert.equal(v.status, 'active');
      assert.ok(await db('emails').where({ to_email: 'id2-cme@example.com', subject: 'You are now a Tafiki Company Marketing Executive' }).first(), 'welcome sent');
      assert.equal((await b.get('/api/marketers/me')).body.marketer.idCheck, 'verified'); }
    { // Smile ID itself finishes a review later: the same check turns verified, the CME is approved and emailed
      const [r5, m5] = await apply('id5-cme@example.com'); const s5 = await r5.post('/api/marketers/me/kyc/start').send({});
      await signed({ PartnerParams: { job_id: 'smile-job-5', user_id: m5.id }, ResultCode: '1021', ResultText: 'Under review', IDType: 'NIN_V2', SmileJobID: '0000005' }); await new Promise((r) => setTimeout(r, 300));
      let me = (await r5.get('/api/marketers/me')).body.marketer; assert.equal(me.idCheck, 'review'); assert.equal(me.status, 'pending');
      await signed({ PartnerParams: { job_id: 'smile-job-5', user_id: m5.id }, ResultCode: '1012', ResultText: 'Enroll User', IDType: 'NIN_V2', SmileJobID: '0000005' }); await new Promise((r) => setTimeout(r, 300));
      me = (await r5.get('/api/marketers/me')).body.marketer; assert.equal(me.idCheck, 'verified'); assert.equal(me.status, 'active');
      assert.ok(await db('emails').where({ to_email: 'id5-cme@example.com', subject: 'You are now a Tafiki Company Marketing Executive' }).first(), 'welcome sent');
      assert.equal(await db('marketer_kyc_checks').where({ marketer_id: m5.id }).count({ n: '*' }).first().then((x) => Number(x.n)), 1, 'one check, updated');
      assert.ok(s5.body.link); }
    // a bank-account result with no account name to compare goes to the team
    const [c, m3] = await apply('id3-cme@example.com'); const s3 = await c.post('/api/marketers/me/kyc/start').send({});
    await signed({ PartnerParams: { job_id: s3.body.jobId, user_id: m3.id }, ResultCode: '1012', IDType: 'BANK_ACCOUNT' }); await new Promise((r) => setTimeout(r, 300));
    { const me = (await c.get('/api/marketers/me')).body.marketer; assert.equal(me.idCheck, 'review'); assert.equal(me.status, 'pending', 'a bank account with no name to compare approves nobody'); }
    // CME_AUTO_APPROVE=off: a pass verifies but the team still approves
    process.env.CME_AUTO_APPROVE = 'off'; const [d4, m4] = await apply('id4-cme@example.com'); const s4 = await d4.post('/api/marketers/me/kyc/start').send({});
    await signed({ PartnerParams: { job_id: s4.body.jobId, user_id: m4.id }, ResultCode: '1012', IDType: 'NIN_V2' }); await new Promise((r) => setTimeout(r, 300));
    { const me = (await d4.get('/api/marketers/me')).body.marketer; assert.equal(me.idCheck, 'verified'); assert.equal(me.status, 'pending'); } delete process.env.CME_AUTO_APPROVE;
    process.env.IDENTITY_CHECKS = 'off'; assert.equal((await c.post('/api/marketers/me/kyc/start').send({})).status, 503);
  } finally { keys.forEach((k) => { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; }); kyc.setLinkImpl(null); }
});

test('a CME can close their own account: password needed, the link stops, the balance becomes a final payout, the team can reopen it', async () => {
  const ms2 = ms;
  const a = agent(app); const r = await a.post('/api/marketers/auth/register').send({ firstName: 'Kunle', lastName: 'Close', email: 'close-cme@example.com', phone: '08036667788', password: 'Secret123', agreeTerms: true });
  const id = r.body.marketer.id; await ms2.post('/api/admin/marketers/' + id + '/approve'); assert.equal((await agent(app).get('/api/marketers/check?code=' + r.body.marketer.code)).body.valid, true);
  // ₦4,000 in the wallet (below the usual minimum) and no bank account yet
  await db('marketer_commissions').insert({ id: 'cmc1', marketer_id: id, user_id: 'u-x', holding_id: 'h-x', holding_ref: 'FC-1', payment_id: 'p-x', units: 1, purchase: 133333, pct: 3, amount: 4000, status: 'earned', kind: 'commission', created_at: new Date() });
  assert.equal((await a.post('/api/marketers/me/close').send({ password: 'wrong' })).status, 400);
  const nb = await a.post('/api/marketers/me/close').send({ password: 'Secret123' }); assert.equal(nb.status, 400); assert.match(nb.body.error, /bank account/i);
  await db('marketers').where({ id }).update({ bank_name: 'GTBank', bank_account: '0123456789', bank_account_name: 'Kunle Close' });
  const c = await a.post('/api/marketers/me/close').send({ password: 'Secret123', reason: 'Moving abroad' }); assert.equal(c.status, 200, JSON.stringify(c.body)); assert.equal(c.body.finalPayout, 4000);
  const row = await db('marketers').where({ id }).first(); assert.equal(row.status, 'closed'); assert.match(row.decision_note, /Closed by the CME: Moving abroad/);
  assert.equal((await a.get('/api/marketers/me')).status, 401, 'signed out');
  assert.equal((await agent(app).get('/api/marketers/check?code=' + row.code)).body.valid, false, 'the link stops');
  const p = await db('marketer_payouts').where({ marketer_id: id }).first(); assert.equal(Number(p.amount), 4000); assert.equal(p.status, 'requested');
  const li = await agent(app).post('/api/marketers/auth/login').send({ email: 'close-cme@example.com', password: 'Secret123' }); assert.equal(li.status, 401); assert.match(li.body.error, /closed/i);
  assert.match((await db('emails').where({ to_email: 'close-cme@example.com' }).orderBy('created_at', 'desc').first()).subject, /account is closed/);
  // the closed account let go of its email and code, but the console still shows what they were
  assert.notEqual(row.email, 'close-cme@example.com'); assert.equal(row.closed_email, 'close-cme@example.com'); assert.equal(row.closed_code, 'CLOSEK');
  { const v = (await ms2.get('/api/admin/marketers/' + id)).body.marketer; assert.equal(v.email, 'close-cme@example.com'); assert.equal(v.code, 'CLOSEK'); assert.equal(v.status, 'closed'); }
  // the team reopens it: email and code come back
  assert.equal((await ms2.post('/api/admin/marketers/' + id + '/reactivate')).status, 200); assert.equal((await agent(app).post('/api/marketers/auth/login').send({ email: 'close-cme@example.com', password: 'Secret123' })).status, 200);
  { const back = await db('marketers').where({ id }).first(); assert.equal(back.email, 'close-cme@example.com'); assert.equal(back.code, 'CLOSEK'); assert.equal(back.closed_email, null); }
  // closed again, the same person applies afresh with the same email: a new account, with their code again
  const again = agent(app); await again.post('/api/marketers/auth/login').send({ email: 'close-cme@example.com', password: 'Secret123' }); assert.equal((await again.post('/api/marketers/me/close').send({ password: 'Secret123' })).status, 200);
  const fresh = agent(app); const r2 = await fresh.post('/api/marketers/auth/register').send({ firstName: 'Kunle', lastName: 'Close', email: 'close-cme@example.com', phone: '08036667788', password: 'NewSecret123', agreeTerms: true });
  assert.equal(r2.status, 201, JSON.stringify(r2.body)); assert.notEqual(r2.body.marketer.id, id); assert.equal(r2.body.marketer.code, 'CLOSEK'); assert.equal(r2.body.marketer.status, 'pending');
  assert.equal((await agent(app).post('/api/marketers/auth/login').send({ email: 'close-cme@example.com', password: 'NewSecret123' })).status, 200, 'the new account signs in');
  // the old one can no longer be reopened over the new one
  const no = await ms2.post('/api/admin/marketers/' + id + '/reactivate'); assert.equal(no.status, 400); assert.match(no.body.error, /new CME account/);
});

test('the two rates are settings: a change applies to later sales and never to commission already earned', async () => {
  const before = (await agent(app).get('/api/marketers/config')).body.rules; assert.equal(before.repeatPct, 2, 'the second rate is 2% unless it is set');
  const earned = await db('marketer_commissions').whereNot({ kind: 'bonus' }).select('id', 'pct', 'amount');
  const put = await sup.put('/api/admin/settings/marketers').send({ commissionPct: 4, repeatPct: 1.5, bonusEvery: 50, bonusUnits: 0.5 }); assert.equal(put.status, 200, JSON.stringify(put.body)); assert.equal(put.body.rules.repeatPct, 1.5);
  const after = await db('marketer_commissions').whereNot({ kind: 'bonus' }).select('id', 'pct', 'amount'); assert.deepEqual(after.map((c) => [c.id, Number(c.pct), Number(c.amount)]).sort(), earned.map((c) => [c.id, Number(c.pct), Number(c.amount)]).sort());
  // saved without the second rate (an older console): it falls back to 2%
  assert.equal((await sup.put('/api/admin/settings/marketers').send({ commissionPct: 3, bonusEvery: 50, bonusUnits: 0.5 })).body.rules.repeatPct, 2);
});
