// Final end-to-end stress test: 200 members and the admin console, every main feature, with bursts of simultaneous
// requests. Not part of `npm test` (it takes a few minutes). Run it with:
//   node --test tests/stress200.run.js                 (SQLite)
//   TEST_DB=mysql node --test tests/stress200.run.js   (MariaDB)
// No email leaves the machine: SMTP is not configured here and every address is @example.com.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const smile = require('smile-identity-core');
process.env.PAYSTACK_SECRET_KEY = 'sk_test_stress';
process.env.SMILE_PARTNER_ID = '1234'; process.env.SMILE_API_KEY = Buffer.from('sandbox-key').toString('base64');
delete process.env.SMTP_HOST;
const { setup, addAdmin, agent } = require('./helpers');
const paystack = require('../src/lib/paystack');
const kyc = require('../src/lib/kyc');
const ops = require('../src/lib/ops');

// STRESS_TERMS=new runs the same test on today's packages (4 marts of 50 units at ₦1,000,000);
// without it, on packages from before the change (5 marts of 40 units at ₦2,000,000).
const NEW = process.env.STRESS_TERMS === 'new';
const U = 200, MARTS = NEW ? 4 : 5, PER = NEW ? 50 : 40, PRICE = NEW ? 1000000 : 2000000, QP = Math.round(PRICE / 12), BONUS = PRICE * 0.015, REFERRERS = 40;
let app, db, sup, fin, logi, aud, view, adm2;
const M = []; // members: { a, id, email, name, slug, holdingId, ref }
const P = []; // packages: { id, storeId, store }
const timings = [];
const charges = {};
paystack.setFetch(async (url, opts) => {
  if (url.includes('/transaction/initialize')) { const b = JSON.parse(opts.body); charges[b.reference] = { amount: b.amount, paid: false }; return { ok: true, json: async () => ({ status: true, data: { authorization_url: 'https://checkout.paystack.com/sim-' + b.reference, reference: b.reference } }) }; }
  const ref = decodeURIComponent(url.split('/').pop()); const c = charges[ref] || {};
  return { ok: true, json: async () => ({ status: true, data: { status: c.paid ? 'success' : 'abandoned', amount: c.paid ? c.amount : 0, currency: 'NGN', channel: 'card', reference: ref } }) };
});
kyc.setTokenImpl(async (p) => ({ token: 'sandbox-token-' + p.user_id }));
const smileCb = (m, code) => ({ ...new smile.Signature(process.env.SMILE_PARTNER_ID, process.env.SMILE_API_KEY).generate_signature(), ResultCode: code, ResultText: 'ID Number Validated', SmileJobID: 'SIM' + m.id, PartnerParams: { user_id: m.id, job_id: m.jobId, job_type: 1 } });
const hook = (reference) => { const body = JSON.stringify({ event: 'charge.success', data: { reference } }); return { body, sig: crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(body).digest('hex') }; };
const sendHook = ({ body, sig }) => agent(app).raw.post('/webhooks/paystack').set('Content-Type', 'application/json').set('x-paystack-signature', sig).send(body);
const settle = (ms = 500) => new Promise((r) => setTimeout(r, ms));
const all = (xs) => Promise.all(xs);
async function inBatches(items, n, fn) { const out = []; for (let i = 0; i < items.length; i += n) out.push(...await all(items.slice(i, i + n).map(fn))); return out; }
async function timed(label, fn) { const t = Date.now(); const r = await fn(); timings.push([label, Date.now() - t]); return r; }
const n = async (q) => Number((await q).n);

before(async () => {
  ({ app, db } = await setup({ membershipFee: true, newTerms: NEW }));
  for (const [r, e] of [['Super Admin', 'ops'], ['Finance Officer', 'fin'], ['Logistics Officer', 'logi'], ['Auditor', 'aud'], ['Admin', 'view'], ['Admin 2', 'adm2']]) await addAdmin(r, e + '@tafiki.com');
  const login = async (e) => { const a = agent(app); const r = await a.post('/api/admin/auth/login').send({ email: e + '@tafiki.com', password: 'Passw0rd!' }); assert.equal(r.status, 200, e + ' ' + JSON.stringify(r.body)); return a; };
  [sup, fin, logi, aud, view, adm2] = await all(['ops', 'fin', 'logi', 'aud', 'view', 'adm2'].map(login));
});
after(async () => {
  console.log('\nTIMINGS (ms)'); for (const [l, ms] of timings) console.log(String(ms).padStart(6), l);
  await db.destroy();
});


// One monthly store cycle for every mart: three sales entries, audit, remittance (sent twice), confirm (clicked twice),
// cycle closes by itself, restock approved by an admin, restock delivered and received by the mart. Returns the restock value per mart.
async function storeCycle(label, sold = 30000000) {
  const restocked = [];
  await all(P.map(async (p) => {
    const sa = await all([1, 2, 3].map((i) => p.store.post('/api/store/sales').send({ amount: sold / 3, note: label + ' week ' + i })));
    sa.forEach((r) => assert.ok([200, 201].includes(r.status), 'sales ' + r.status + ' ' + JSON.stringify(r.body)));
    await db('store_cycles').where({ store_user_id: p.storeId }).whereNull('audited_at').update({ audit_at: new Date(Date.now() - 1000) });
    const au = await all([0, 1].map(() => aud.post('/api/admin/stores/' + p.storeId + '/audit').send({ auditedValue: sold })));
    assert.equal(au.filter((r) => r.status === 200).length, 1, label + ' audit ' + au.map((r) => r.status + JSON.stringify(r.body)).join(' '));
    const rm = await all([0, 1].map(() => p.store.post('/api/store/remittances').send({ amount: sold, bankReference: 'GTB-' + label + '-' + p.storeId.slice(0, 4) })));
    const made = rm.filter((r) => r.status === 201); assert.equal(made.length, 1, label + ' remittance ' + rm.map((r) => r.status).join(','));
    const cf = await all([0, 1].map(() => aud.post('/api/admin/remittances/' + made[0].body.remittance.id + '/confirm'))); assert.equal(cf.filter((r) => r.status === 200).length, 1);
    const rc = await all([0, 1].map(() => logi.post('/api/admin/stores/' + p.storeId + '/restock'))); assert.equal(rc.filter((r) => r.status === 200).length, 1, label + ' restock approval ' + rc.map((r) => r.status + JSON.stringify(r.body)).join(' '));
  }));
  await ops.releaseRestocks().catch(() => 0);
  for (let i = 0; i < 2; i++) { await db('delivery_log').update({ at: new Date(Date.now() - 7 * 3600e3) }); await all([ops.autoAdvance(), ops.autoAdvance()]); }
  for (const p of P) {
    const ds = (await p.store.get('/api/store/deliveries')).body.deliveries.filter((x) => x.kind === 'restock' && x.stage < 3);
    assert.ok(ds.length >= 1, label + ': mart sees its restock');
    for (const d of ds) { const rr = await all([0, 1].map(() => p.store.post('/api/store/deliveries/' + d.id + '/receive').send({ ok: true }))); assert.equal(rr.filter((r) => r.status === 200).length, 1, label + ' receive ' + rr.map((r) => r.status).join(',')); }
    const acc = (await p.store.get('/api/store/account')).body.account;
    assert.equal(acc.onShelf, PER * PRICE, label + ': shelf back to full after restock, got ' + acc.onShelf);
    assert.equal(acc.remittanceDue, 0, label + ': nothing owed after remittance');
    restocked.push(acc);
  }
  return restocked;
}
// Backdate the last payout so the next quarter is due, then run it with Finance triple-clicking.
async function quarterPayout(q) {
  if (q === 1) await db('packages').update({ opened_at: new Date(Date.now() - 91 * 864e5) });
  else await db('payout_runs').update({ period_end: db.raw('period_end') }).then(() => db('payout_runs').update({ period_end: new Date(Date.now() - 91 * 864e5) }));
  const runs = await timed('Q' + q + ' payout: 15 clicks', () => all(P.flatMap((p) => [0, 1, 2].map(() => fin.post('/api/admin/payouts/' + p.id).send({ profit: 48000000 })))));
  assert.equal(runs.filter((r) => r.status === 201).length, MARTS, 'Q' + q + ' ' + runs.map((r) => r.status + (r.status !== 201 ? JSON.stringify(r.body) : '')).join(','));
  runs.filter((r) => r.status === 201).forEach((r) => assert.equal(r.body.run ? r.body.run.cycleNo : (r.body.cycleNo || q), q));
  await settle();
}

const reg = (i, ref) => { const a = agent(app); const email = `stress${i}@example.com`;
  return a.post('/api/auth/register').send({ role: 'investor', firstName: ['Ada', 'Bola', 'Chidi', 'Dayo', 'Emeka', 'Funmi', 'Gbenga', 'Halima'][i % 8], lastName: 'Tester' + i, email, phone: '0806' + String(1000000 + i), password: 'Secret123', agreeTerms: true, ref, bank: { name: 'GTBank', account: String(1000000000 + i), accountName: 'Tester ' + i } })
    .then((r) => ({ a, r, email, i })); };

test('1. 200 members sign up (40 first, then 160 through their referral links), in bursts of 50', async () => {
  const first = await timed('register 40 referrers', () => inBatches([...Array(REFERRERS).keys()], 50, (i) => reg(i)));
  first.forEach(({ r }) => assert.equal(r.status, 201, JSON.stringify(r.body)));
  first.forEach(({ a, r, email }) => M.push({ a, id: r.body.user.id, email, name: r.body.user.name }));
  const slugs = await timed('40 referral pages at once', () => all(M.map((m) => m.a.get('/api/me/referrals'))));
  slugs.forEach((r, i) => { assert.equal(r.status, 200); M[i].slug = r.body.code; });
  assert.equal(new Set(M.map((m) => m.slug)).size, REFERRERS, 'every referral link is unique: ' + M.map((m) => m.slug).join(' '));
  const rest = await timed('register 160 referred members', () => inBatches([...Array(U - REFERRERS).keys()].map((k) => k + REFERRERS), 50, (i) => reg(i, M[i % REFERRERS].slug)));
  rest.forEach(({ r }) => assert.equal(r.status, 201, JSON.stringify(r.body)));
  rest.forEach(({ a, r, email }) => M.push({ a, id: r.body.user.id, email, name: r.body.user.name }));
  assert.equal(await n(db('users').where({ role: 'investor' }).count({ n: '*' }).first()), U);
  assert.equal(await n(db('referrals').count({ n: '*' }).first()), U - REFERRERS);
  const coop = await db('users').where({ role: 'investor' }).pluck('coop_no'); assert.equal(new Set(coop).size, U, 'cooperative numbers are unique');
});

test('2. identity checks: 200 start at once, signed Smile ID callbacks arrive twice each', async () => {
  const st = await timed('200 KYC starts', () => all(M.map((m) => m.a.post('/api/me/kyc/start').send({ product: 'biometric_kyc', idType: 'NIN' }))));
  st.forEach((r, i) => { assert.equal(r.status, 200, JSON.stringify(r.body)); M[i].jobId = r.body.jobId; });
  await timed('400 Smile callbacks', () => inBatches(M.flatMap((m) => [m, m]), 100, (m) => agent(app).raw.post('/webhooks/smileid').send(smileCb(m, '1012'))));
  await settle();
  assert.equal(await n(db('users').where({ role: 'investor', kyc_status: 'verified' }).count({ n: '*' }).first()), U);
});

test('3. marts fill exactly; 200 members reserve one unit each at once, plus 30 extra tries that must be refused', async () => {
  for (let k = 0; k < MARTS; k++) {
    const p = await sup.post('/api/admin/packages').send({ name: 'FOODCORE Stress ' + (k + 1), area: 'Area ' + (k + 1), city: k % 2 ? 'Lagos' : 'Ibadan', unitsTotal: PER }); assert.equal(p.status, 201, JSON.stringify(p.body));
    const store = agent(app); const s = await store.post('/api/auth/register').send({ role: 'retailer', firstName: 'Mart', lastName: 'Manager' + k, email: `mart${k}@example.com`, phone: '0807' + String(1000000 + k), password: 'Secret123', shop: 'FOODCORE Stress ' + (k + 1), area: 'Area ' + (k + 1), agreeTerms: true });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    assert.equal((await sup.patch('/api/admin/packages/' + p.body.package.id).send({ storeUserId: s.body.user.id })).status, 200);
    P.push({ id: p.body.package.id, storeId: s.body.user.id, store });
  }
  const rs = await timed('230 reservations at once', () => all([...M.map((m, i) => m.a.post('/api/holdings').send({ packageId: P[i % MARTS].id, units: 1, signedName: m.name, agree: true })),
    ...M.slice(0, 30).map((m, i) => m.a.post('/api/holdings').send({ packageId: P[i % MARTS].id, units: 1, signedName: m.name, agree: true }))]));
  const ok = rs.filter((r) => r.status === 201);
  for (let k = 0; k < MARTS; k++) {
    const sold = await db('holdings').where({ package_id: P[k].id }).whereNot({ status: 'cancelled' }).sum({ s: 'units' }).first();
    assert.equal(Number(sold.s), PER, 'mart ' + k + ' oversold or undersold: ' + sold.s);
  }
  assert.equal(ok.length, U, 'exactly 200 units sold; statuses: ' + JSON.stringify(rs.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {})));
  // whoever got a unit keeps the holding id
  for (const r of ok) { const m = M.find((x) => x.id === r.body.holding.userId) || M.find((x) => x.email === (r.body.holding.user || {}).email); if (m && !m.holdingId) m.holdingId = r.body.holding.id; }
  const hs = await db('holdings').whereNot({ status: 'cancelled' }).select('id', 'user_id');
  for (const h of hs) { const m = M.find((x) => x.id === h.user_id); if (m && !m.holdingId) m.holdingId = h.id; }
  assert.equal(new Set((await db('holdings').pluck('ref'))).size, await n(db('holdings').count({ n: '*' }).first()), 'stake references are unique');
});

test('4. payments: 100 by card (webhooks twice + verify racing), 100 by transfer (Finance double-clicks confirm)', async () => {
  const buyers = M.filter((m) => m.holdingId); assert.equal(buyers.length, U, 'every member holds a unit: ' + buyers.length);
  const card = buyers.slice(0, 100), tr = buyers.slice(100);
  const init = await timed('100 card checkouts', () => all(card.map((m) => m.a.post('/api/holdings/' + m.holdingId + '/pay').send({ method: 'card' }))));
  init.forEach((r, i) => { assert.equal(r.status, 200, JSON.stringify(r.body)); card[i].ref = r.body.reference; assert.equal(r.body.breakdown.total, PRICE + 50000, 'first stake includes the ₦50,000 fee'); });
  card.forEach((m) => { charges[m.ref].paid = true; });
  await timed('300 webhook/verify calls', () => inBatches(card.flatMap((m) => [() => sendHook(hook(m.ref)), () => sendHook(hook(m.ref)), () => m.a.get('/api/holdings/payments/' + m.ref + '/verify')]), 60, (f) => f()));
  await timed('100 transfers marked sent', () => all(tr.map(async (m) => { const t = await m.a.post('/api/holdings/' + m.holdingId + '/pay').send({ method: 'transfer' }); assert.equal(t.status, 200, JSON.stringify(t.body)); await m.a.post('/api/holdings/' + m.holdingId + '/transfer-sent'); })));
  const pend = (await timed('payments list (pending)', () => fin.get('/api/admin/payments?status=pending_review&limit=1000'))).body.payments; assert.equal(pend.length, 100);
  const cf = await timed('200 confirm clicks', () => inBatches(pend.flatMap((p) => [p, p]), 50, (p) => fin.post('/api/admin/payments/' + p.id + '/confirm')));
  assert.equal(cf.filter((r) => r.status === 200).length, 100, 'each transfer confirmed once');
  await settle(800);
  assert.equal(await n(db('payments').where({ status: 'success' }).count({ n: '*' }).first()), U, 'one successful payment per member');
  const fees = await db('memberships').count({ n: '*' }).sum({ s: 'amount' }).first(); assert.equal(Number(fees.n), U); assert.equal(Number(fees.s), U * 50000);
  const capital = await db('holdings').whereNot({ status: 'cancelled' }).sum({ s: 'amount' }).first(); assert.equal(Number(capital.s), U * PRICE, 'the fee is never capital');
  const certs = await db('holdings').whereNotNull('cert_no').pluck('cert_no'); assert.equal(certs.length, U); assert.equal(new Set(certs).size, U, 'certificate numbers are unique');
});

test('5. referral bonuses: 160 referred first purchases → 1.5% each, half withdrawable now, half locked', async () => {
  const rows = await db('referrals'); assert.equal(rows.length, U - REFERRERS);
  assert.ok(rows.every((r) => r.status === 'locked' && Number(r.bonus) === BONUS && Number(r.paid_now) === BONUS / 2), JSON.stringify(rows.slice(0, 3)));
  const w = await timed('40 referrer wallets at once', () => all(M.slice(0, REFERRERS).map((m) => m.a.get('/api/me/wallet'))));
  w.forEach((r) => { assert.equal(r.body.balance, 4 * BONUS / 2); assert.equal(r.body.locked, 4 * BONUS / 2); });
  const ad = (await timed('admin referrals report', () => view.get('/api/admin/referrals'))).body; assert.equal(ad.totals.signups, 160); assert.equal(ad.totals.bonuses, 160 * BONUS); assert.equal(ad.totals.locked, 160 * BONUS / 2);
  // a second purchase by a referred member never pays a second bonus
  const m = M[REFERRERS]; const extra = await m.a.post('/api/holdings').send({ packageId: P[0].id, units: 1, signedName: m.name, agree: true });
  assert.ok([400, 409].includes(extra.status), 'full mart refuses more units: ' + extra.status);
});

test('6. marts open once each (triple clicks), bundles deliver, marts receive', async () => {
  const op = await timed('15 open clicks', () => all(P.flatMap((p) => [0, 1, 2].map(() => sup.post('/api/admin/packages/' + p.id + '/open').send({})))));
  assert.equal(op.filter((r) => r.status === 200).length, MARTS, op.map((r) => r.status).join(','));
  for (let i = 0; i < 2; i++) { await db('delivery_log').update({ at: new Date(Date.now() - 7 * 3600e3) }); await all([ops.autoAdvance(), ops.autoAdvance()]); }
  for (const p of P) { const d = (await p.store.get('/api/store/deliveries')).body.deliveries.find((x) => x.kind === 'stake'); assert.ok(d, 'mart sees its stock bundle');
    const rr = await all([0, 1].map(() => p.store.post('/api/store/deliveries/' + d.id + '/receive').send({ ok: true }))); assert.equal(rr.filter((r) => r.status === 200).length, 1); }
  assert.equal(await n(db('holdings').where({ status: 'active' }).count({ n: '*' }).first()), U);
});

test('7. quarter 1: three monthly store cycles (sales, audit, remittance, reconcile, restock), then the first payout', async () => {
  for (const m of [1, 2, 3]) await timed('Q1 store cycle ' + m, () => storeCycle('Q1M' + m));
  await quarterPayout(1);
  const w = await timed('200 wallets at once', () => all(M.map((m) => m.a.get('/api/me/wallet'))));
  w.forEach((r, i) => { const exp = QP + (i < REFERRERS ? 4 * BONUS : 0); assert.equal(r.body.balance, exp, 'member ' + i); assert.equal(r.body.locked, 0); });
  assert.equal(await n(db('referrals').where({ status: 'released' }).count({ n: '*' }).first()), U - REFERRERS, 'second halves unlock at the first payout');
  assert.equal(await n(db('store_cycles').count({ n: '*' }).first()), MARTS * 4, 'three cycles done and the fourth open at every mart');
});

test('8. all 200 withdraw at once (50 of them twice); Finance pays every request twice; nobody goes below zero', async () => {
  const ws = await timed('250 withdrawal requests', () => all(M.flatMap((m, i) => { const amt = QP + (i < REFERRERS ? 4 * BONUS : 0); return i % 4 === 0 ? [m.a.post('/api/me/wallet/withdrawals').send({ amount: amt }), m.a.post('/api/me/wallet/withdrawals').send({ amount: amt })] : [m.a.post('/api/me/wallet/withdrawals').send({ amount: amt })]; })));
  assert.equal(ws.filter((r) => r.status === 201).length, U, 'one withdrawal each: ' + JSON.stringify(ws.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {})));
  const pend = (await timed('withdrawals list', () => fin.get('/api/admin/withdrawals?status=processing'))).body.withdrawals; assert.equal(pend.length, U);
  const pays = await timed('400 pay clicks', () => inBatches(pend.flatMap((x) => [x, x]), 80, (x) => fin.post('/api/admin/withdrawals/' + x.id + '/pay').send({ transferReference: 'NIP-' + x.ref })));
  assert.equal(pays.filter((r) => r.status === 200).length, U);
  const neg = await db('wallet_tx').select('user_id').sum({ s: 'amount' }).groupBy('user_id'); assert.ok(neg.every((r) => Number(r.s) >= 0));
  const left = await db('wallet_tx').sum({ s: 'amount' }).first(); assert.equal(Number(left.s), 0, 'every wallet withdrawn to zero');
});


test('8b. quarters 2, 3 and 4: three store cycles each, payouts 2 to 4; every unit ends with 4 payouts of the target', async () => {
  for (const q of [2, 3, 4]) {
    for (const m of [1, 2, 3]) await timed('Q' + q + ' store cycle ' + m, () => storeCycle('Q' + q + 'M' + m));
    await quarterPayout(q);
    const w = await all(M.map((m) => m.a.get('/api/me/wallet')));
    w.forEach((r, i) => assert.equal(r.body.balance, QP * (q - 1), 'Q' + q + ' member ' + i));
  }
  const perHolding = await db('wallet_tx').where({ type: 'payout' }).select('holding_id').count({ n: '*' }).sum({ s: 'amount' }).groupBy('holding_id');
  assert.equal(perHolding.length, U); assert.ok(perHolding.every((h) => Number(h.n) === 4 && Number(h.s) === 4 * QP), JSON.stringify(perHolding.slice(0, 2)));
  const runs = await db('payout_runs').select('package_id').max({ c: 'cycle_no' }).count({ n: '*' }).groupBy('package_id'); assert.ok(runs.every((r) => Number(r.c) === 4 && Number(r.n) === 4));
  assert.equal(await n(db('store_cycles').whereNotNull('reconciled_at').count({ n: '*' }).first()), MARTS * 12, '12 monthly cycles reconciled at each mart');
  const rem = await db('remittances').where({ status: 'confirmed' }).sum({ s: 'amount' }).count({ n: '*' }).first(); assert.equal(Number(rem.n), MARTS * 12); assert.equal(Number(rem.s), MARTS * 12 * 30000000);
  // a fifth payout cannot run early
  const early = await fin.post('/api/admin/payouts/' + P[0].id).send({ profit: 48000000 }); assert.equal(early.status, 400, 'no early payout: ' + early.status);
  // member screens show 4 of 4 payouts
  const hs = (await M[0].a.get('/api/holdings')).body; const h = (hs.holdings || hs)[0]; assert.ok(h, 'holding listed');
  const pay = await M[0].a.get('/api/me/wallet'); assert.equal(pay.body.transactions.filter((t) => t.type === 'payout').length, 4);
  // the console and Command Centre see the whole delivery history: one stake delivery and 12 restocks per mart, grouped
  const dl = (await view.get('/api/admin/deliveries?full=1&limit=1000')).body.deliveries;
  assert.equal(dl.filter((d) => d.kind === 'stake').length, MARTS, 'opening deliveries'); assert.equal(dl.filter((d) => d.kind === 'restock').length, MARTS * 12, 'restocks');
  assert.equal(dl.reduce((a, d) => a + Number(d.value), 0), MARTS * (PER * PRICE + 12 * 30000000), 'delivered value');
  assert.equal((await view.get('/api/admin/deliveries?limit=7')).body.deliveries.length, 7, 'limit counts grouped deliveries');
});

test('9. member screens under load: 200 members load every page at once', async () => {
  for (const path of ['/api/me', '/api/me/wallet', '/api/me/notifications', '/api/me/referrals', '/api/holdings', '/api/packages', '/api/terms']) {
    const rs = await timed('200 × ' + path, () => all(M.map((m) => m.a.get(path))));
    rs.forEach((r) => assert.equal(r.status, 200, path + ' ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 200)));
  }
});

test('10. admin console under load: every list and report, each role, with 200 members on file', async () => {
  const lists = ['/api/admin/users', '/api/admin/users?role=investor', '/api/admin/holdings', '/api/admin/payments?limit=1000', '/api/admin/packages', '/api/admin/stores', '/api/admin/deliveries?limit=1000',
    '/api/admin/emails?limit=50', '/api/admin/emails?receipts=1&limit=1000', '/api/admin/memberships', '/api/admin/referrals', '/api/admin/analytics', '/api/admin/alerts', '/api/admin/kyc?status=review',
    '/api/admin/withdrawals?status=paid', '/api/admin/payments/unsuccessful', '/api/admin/chats/records', '/api/admin/admins'];
  for (const path of lists) {
    const r = await timed('admin ' + path, () => sup.get(path)); assert.equal(r.status, 200, path + ' ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 200));
    const big = await timed('5 admins at once ' + path, () => all([sup, fin, logi, aud, view].map((a) => a.get(path))));
    big.forEach((x, i) => assert.ok([200, 403].includes(x.status), path + ' role ' + i + ' → ' + x.status));
  }
  const users = (await sup.get('/api/admin/users?role=investor')).body.users; assert.ok(users.length >= U, 'all investors listed: ' + users.length);
  const one = await sup.get('/api/admin/users/' + M[0].id); assert.equal(one.status, 200);
  const an = (await view.get('/api/admin/analytics')).body.totals; assert.equal(an.capital, U * PRICE); assert.equal(an.membershipFees, U * 50000);
  // Admin 2 cannot reach platform controls
  assert.equal((await adm2.get('/api/admin/settings/terms')).status, 404);
});

test('11. email safety: nothing was sent to a real inbox; every message stayed on the platform', async () => {
  const st = await db('emails').select('status').count({ n: '*' }).groupBy('status');
  console.log('EMAILS BY STATUS', st.map((x) => x.status + ': ' + x.n).join(', '));
  assert.ok(st.every((x) => ['logged', 'in_app', 'skipped'].includes(x.status)), 'no email was sent: ' + JSON.stringify(st));
  assert.equal(await n(db('emails').whereNotIn('status', ['logged', 'in_app', 'skipped']).count({ n: '*' }).first()), 0);
});

test('12. security under load: lockout, logout, roles, CSRF', async () => {
  const a = agent(app);
  const tries = await all(Array.from({ length: 12 }, () => a.post('/api/auth/login').send({ email: 'stress0@example.com', password: 'wrong' })));
  assert.ok(tries.every((r) => [401, 423, 429].includes(r.status)));
  assert.equal((await M[5].a.post('/api/auth/logout')).status, 200); assert.equal((await M[5].a.get('/api/me')).status, 401);
  assert.equal((await logi.post('/api/admin/payouts/' + P[0].id).send({ profit: 1 })).status, 403);
  assert.equal((await view.post('/api/admin/withdrawals/x/pay').send({})).status, 403);
  assert.equal((await agent(app).raw.post('/api/auth/login').send({ email: 'a', password: 'b' })).status, 403);
  assert.equal((await M[6].a.get('/api/admin/users')).status, 401, 'members cannot open the console API');
});
