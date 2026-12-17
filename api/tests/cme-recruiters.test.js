// A CME recruits another CME with their recruitment link. The recruiter then earns an override on the sales of the
// recruited CME's members: 0.5% on a member's first stake (whatever its size) and 0.2% on every later stake.
// One level only, paid by FOODCORE, never taken from the recruited CME's own 3% / 2%, never counted as the recruiter's own sales.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
let app, db, sup, fin, ms, M, pkgId, pkg2, A, B, C;
const reg = (a, first, email, extra = {}) => a.post('/api/auth/register').send({ role: 'investor', firstName: first, lastName: 'Buyer', email, phone: '0803000' + Math.floor(1000 + Math.random() * 8999), password: 'Secret123', agreeTerms: true, ...extra });
async function buy(a, units, pkg) {
  const me = (await a.get('/api/me')).body; const nm = (me.user || me).name;
  const h = await a.post('/api/holdings').send({ packageId: pkg, units, signedName: nm, agree: true }); assert.equal(h.status, 201, JSON.stringify(h.body));
  await a.post('/api/holdings/' + h.body.holding.id + '/pay').send({ method: 'transfer' }); await a.post('/api/holdings/' + h.body.holding.id + '/transfer-sent');
  const pay = (await fin.get('/api/admin/payments?status=pending_review')).body.payments.find((p) => p.ref === h.body.holding.ref);
  assert.equal((await fin.post('/api/admin/payments/' + pay.id + '/confirm')).status, 200);
  return pay.id;
}
async function cme(first, last, email, extra = {}) {
  const r = await agent(app).post('/api/marketers/auth/register').send({ firstName: first, lastName: last, email, phone: '0803' + Math.floor(1000000 + Math.random() * 8999999), password: 'Secret123', agreeTerms: true, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await ms.post('/api/admin/marketers/' + r.body.marketer.id + '/approve')).status, 200);
  return db('marketers').where({ id: r.body.marketer.id }).first();
}
const rows = (where) => db('marketer_commissions').where(where).orderBy('created_at', 'asc');
before(async () => {
  ({ app, db } = await setup({ membershipFee: true, newTerms: true }));
  await addAdmin('Super Admin', 'ops@tafiki.com'); await addAdmin('Finance Officer', 'fin@tafiki.com'); await addAdmin('Member Services', 'ms@tafiki.com');
  sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  fin = agent(app); await fin.post('/api/admin/auth/login').send({ email: 'fin@tafiki.com', password: 'Passw0rd!' });
  ms = agent(app); await ms.post('/api/admin/auth/login').send({ email: 'ms@tafiki.com', password: 'Passw0rd!' });
  pkgId = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Bodija', area: 'Bodija market', city: 'Ibadan' })).body.package.id;
  pkg2 = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Ojoo', area: 'Ojoo terminal', city: 'Ibadan' })).body.package.id;
  M = require('../src/lib/marketers');
});
after(async () => { await db.destroy(); });

test('the rates are 0.5% and 0.2% unless the console sets them, and each CME has a recruitment link', async () => {
  const R = (await agent(app).get('/api/marketers/config')).body.rules; assert.equal(R.overridePct, 0.5); assert.equal(R.overrideRepeatPct, 0.2);
  A = await cme('Tolu', 'Ade', 'tolu@example.com');
  const s = await M.summary(A); assert.match(s.marketer.recruitLink, /\/cme\/join\/\?r=ade\.t$/); assert.equal(s.marketer.recruitedBy, null);
});

test('a CME who applies through the link (code or link name) is recorded as recruited; an unknown code is ignored', async () => {
  B = await cme('Bola', 'Oke', 'bola@example.com', { recruiter: 'ade.t' });
  assert.equal(B.recruited_by, A.id); assert.ok(B.recruited_at);
  C = await cme('Chidi', 'Eze', 'chidi@example.com', { recruiter: 'NOSUCHCODE' }); assert.equal(C.recruited_by, null);
  const sb = await M.summary(B); assert.deepEqual(sb.marketer.recruitedBy, { name: 'Tolu A.', code: 'ade.t' });
});

test("a recruited CME's member buys: B earns 3% then 2%, A earns 0.5% then 0.2% on the same stakes", async () => {
  const m1 = agent(app); assert.equal((await reg(m1, 'Musa', 'musa@example.com', { mref: B.code })).status, 201);
  const p1 = await buy(m1, 3, pkgId); // first stake: ₦3,000,000 of unit capital
  const b1 = await rows({ payment_id: p1, kind: 'commission' }); const a1 = await rows({ payment_id: p1, kind: 'override' });
  assert.equal(b1.length, 1); assert.equal(b1[0].marketer_id, B.id); assert.equal(Number(b1[0].pct), 3); assert.equal(Number(b1[0].amount), 90000);
  assert.equal(a1.length, 1); assert.equal(a1[0].marketer_id, A.id); assert.equal(a1[0].via_marketer_id, B.id); assert.equal(Number(a1[0].pct), 0.5); assert.equal(Number(a1[0].amount), 15000);
  assert.equal(Number(a1[0].units), 0); assert.equal(Number(a1[0].purchase), 0); assert.equal(Number(a1[0].base), 3000000);
  const p2 = await buy(m1, 2, pkg2); // a later stake: ₦2,000,000
  assert.equal(Number((await rows({ payment_id: p2, kind: 'commission' }))[0].amount), 40000);
  const a2 = (await rows({ payment_id: p2, kind: 'override' }))[0]; assert.equal(Number(a2.pct), 0.2); assert.equal(Number(a2.amount), 4000);
});

test("one level only, and A's own members earn A only the normal commission", async () => {
  const D = await cme('Dayo', 'Ola', 'dayo@example.com', { recruiter: 'oke.b' }); assert.equal(D.recruited_by, B.id); // recruited by B
  const m2 = agent(app); await reg(m2, 'Ngozi', 'ngozi@example.com', { mref: D.code }); const p = await buy(m2, 1, pkgId);
  const all = await rows({ payment_id: p }); // D's commission and B's override; nothing for A
  assert.deepEqual(all.map((x) => [x.kind, x.marketer_id]).sort(), [['commission', D.id], ['override', B.id]].sort());
  const m3 = agent(app); await reg(m3, 'Ife', 'ife@example.com', { mref: A.code }); const q = await buy(m3, 1, pkgId);
  assert.deepEqual((await rows({ payment_id: q })).map((x) => [x.kind, x.marketer_id, Number(x.pct)]), [['commission', A.id, 3]]);
});

test('the recruiter sees recruits and overrides; overrides are not their own sales and do not count towards unit bonuses', async () => {
  const s = await M.summary(await db('marketers').where({ id: A.id }).first());
  assert.equal(s.totals.override, 19000); assert.equal(s.totals.recruits, 1); assert.equal(s.totals.units, 1, 'only the unit A sold to their own member');
  assert.equal(s.totals.buyers, 1); assert.equal(s.totals.available, 19000 + 30000);
  assert.equal(s.recruits.length, 1); assert.deepEqual([s.recruits[0].name, s.recruits[0].members, s.recruits[0].buyers, s.recruits[0].units, s.recruits[0].override], ['Bola O.', 1, 1, 5, 19000]);
  const o = s.commissions.filter((c) => c.kind === 'override'); assert.equal(o.length, 2); assert.equal(o[0].via, 'Bola O.'); assert.equal(o[0].member, 'Musa B.');
  assert.ok(o.every((c) => !/@/.test(JSON.stringify(c))), "no contact details of another CME's member");
  assert.equal(await M.unitsSold(A.id), 1);
  const list = (await sup.get('/api/admin/marketers')).body.marketers; const a = list.find((x) => x.id === A.id), b = list.find((x) => x.id === B.id);
  assert.equal(a.override, 19000); assert.equal(a.recruits, 1); assert.equal(a.units, 1); assert.equal(a.buyers, 1); assert.equal(b.recruitedBy.name, 'Tolu Ade');
});

test('overrides are paid out with the commission; voiding a sale voids the override on it too', async () => {
  const m4 = agent(app); await reg(m4, 'Kemi', 'kemi@example.com', { mref: B.code }); const p = await buy(m4, 1, pkg2);
  const bc = (await rows({ payment_id: p, kind: 'commission' }))[0];
  assert.equal((await fin.post('/api/admin/marketer-commissions/' + bc.id + '/void').send({ reason: 'payment reversed' })).status, 200);
  assert.equal((await rows({ payment_id: p, kind: 'override' }))[0].status, 'void');
  await db('marketers').where({ id: A.id }).update({ bank_name: 'GTBank', bank_account: '0123456789', bank_account_name: 'TOLU ADE', kyc_status: 'verified' });
  const req = await M.requestPayout(await db('marketers').where({ id: A.id }).first());
  assert.equal(Number(req.amount), 49000); // ₦30,000 commission + ₦19,000 overrides
});

test('a closed recruiter earns nothing more; the console can change the two rates', async () => {
  const put = await sup.put('/api/admin/settings/marketers').send({ commissionPct: 3, repeatPct: 2, overridePct: 1, overrideRepeatPct: 0.25, bonusEvery: 50, bonusUnits: 0.5 });
  assert.equal(put.status, 200); assert.equal(put.body.rules.overridePct, 1); assert.equal(put.body.rules.overrideRepeatPct, 0.25);
  const m5 = agent(app); await reg(m5, 'Lara', 'lara@example.com', { mref: B.code }); const p = await buy(m5, 1, pkgId);
  assert.equal(Number((await rows({ payment_id: p, kind: 'override' }))[0].amount), 10000); // 1% of ₦1,000,000
  await db('marketers').where({ id: A.id }).update({ status: 'closed' });
  const m6 = agent(app); await reg(m6, 'Tade', 'tade@example.com', { mref: B.code }); const q = await buy(m6, 1, pkg2);
  assert.equal((await rows({ payment_id: q, kind: 'override' })).length, 0); assert.equal((await rows({ payment_id: q, kind: 'commission' })).length, 1);
});

test('two first stakes confirmed at the same moment: exactly one earns 3% (and 0.5%), the other 2% (and 0.2%), in either order', async () => {
  assert.equal((await sup.put('/api/admin/settings/marketers').send({ commissionPct: 3, repeatPct: 2, overridePct: 0.5, overrideRepeatPct: 0.2, bonusEvery: 50, bonusUnits: 0.5 })).status, 200);
  const RA = await cme('Rachel', 'Uno', 'rachel@example.com'); const RB = await cme('Remi', 'Duo', 'remi@example.com', { recruiter: RA.code });
  for (const order of ['together', 'reverse']) {
    const m = agent(app); assert.equal((await reg(m, 'Race', 'race-' + order + '@example.com', { mref: RB.code })).status, 201);
    const me = (await m.get('/api/me')).body; const nm = (me.user || me).name; const ids = [];
    for (const [u, p] of [[4, pkgId], [6, pkg2]]) { const h = await m.post('/api/holdings').send({ packageId: p, units: u, signedName: nm, agree: true }); assert.equal(h.status, 201);
      await m.post('/api/holdings/' + h.body.holding.id + '/pay').send({ method: 'transfer' }); await m.post('/api/holdings/' + h.body.holding.id + '/transfer-sent'); ids.push(h.body.holding.ref); }
    const list = (await fin.get('/api/admin/payments?status=pending_review')).body.payments.filter((p) => ids.includes(p.ref));
    assert.equal(list.length, 2, 'pending ' + JSON.stringify((await fin.get('/api/admin/payments?status=pending_review')).body.payments.map((p) => p.ref)) + ' want ' + ids); if (order === 'reverse') list.reverse();
    const r = await Promise.all(list.map((p) => fin.post('/api/admin/payments/' + p.id + '/confirm'))); assert.ok(r.every((x) => x.status === 200));
    const u = await db('users').where({ email: 'race-' + order + '@example.com' }).first();
    const com = await rows({ user_id: u.id, kind: 'commission' }); const ovr = await rows({ user_id: u.id, kind: 'override' });
    assert.equal(com.length, 2); assert.deepEqual(com.map((x) => Number(x.pct)).sort(), [2, 3]); assert.equal(com.filter((x) => x.first_stake).length, 1);
    assert.equal(Number(com.find((x) => x.first_stake).pct), 3);
    assert.equal(ovr.length, 2); assert.ok(ovr.every((o) => o.marketer_id === RA.id)); for (const o of ovr) assert.equal(Number(o.pct), Number(com.find((x) => x.payment_id === o.payment_id).pct) === 3 ? 0.5 : 0.2);
  }
});

test('the console shows each CME in full: recruiter, recruits with contacts, overrides labelled, own commission apart', async () => {
  const RA = await db('marketers').where({ email: 'rachel@example.com' }).first(), RB = await db('marketers').where({ email: 'remi@example.com' }).first();
  const a = (await ms.get('/api/admin/marketers/' + RA.id)).body;
  assert.equal(a.recruits.length, 1); assert.equal(a.recruits[0].id, RB.id); assert.equal(a.recruits[0].name, 'Remi Duo'); assert.equal(a.recruits[0].email, 'remi@example.com');
  assert.ok(a.recruits[0].override > 0); assert.equal(a.totals.override, a.recruits[0].override); assert.equal(a.totals.own, 0);
  const o = a.commissions.filter((c) => c.kind === 'override'); assert.equal(o.length, 4); assert.ok(o.every((c) => c.viaId === RB.id && c.via === 'Remi Duo' && / /.test(c.member)));
  assert.equal(o.filter((c) => c.first).length, 2);
  assert.match(a.marketer.recruitLink, /\/cme\/join\/\?r=/);
  const b = (await ms.get('/api/admin/marketers/' + RB.id)).body;
  assert.equal(b.marketer.recruitedBy.id, RA.id); assert.equal(b.marketer.recruitedBy.name, 'Rachel Uno'); assert.ok(b.marketer.recruitedBy.at);
  assert.equal(b.totals.own, b.commissions.filter((c) => c.kind === 'commission' && c.status !== 'void').reduce((x, c) => x + c.amount, 0));
  // the recruiter's own portal still sees only a short name and no contacts
  const own = await M.summary(RA); assert.equal(own.recruits[0].name, 'Remi D.'); assert.equal(own.recruits[0].email, undefined); assert.equal(own.recruits[0].id, undefined);
  const l = (await ms.get('/api/admin/marketers')).body; const la = l.marketers.find((x) => x.id === RA.id);
  assert.equal(la.own, 0); assert.equal(la.override, a.totals.override); assert.ok(l.totals.override >= la.override); assert.ok(l.totals.recruited >= 1);
});

test('each override line says which stake it came from: its units, first or later, and the unit capital', async () => {
  const RA = await db('marketers').where({ email: 'rachel@example.com' }).first();
  const s = await M.summary(RA); const o = s.commissions.filter((c) => c.kind === 'override');
  assert.ok(o.length >= 2);
  for (const c of o) { const h = await db('holdings').where({ ref: c.holdingRef }).first(); assert.equal(c.stakeUnits, Number(h.units)); assert.equal(c.purchase, Number(h.units) * 1000000); assert.equal(typeof c.first, 'boolean'); }
  assert.equal(s.totals.commission, s.commissions.filter((c) => c.status !== 'void').reduce((a, c) => a + c.amount, 0));
});
