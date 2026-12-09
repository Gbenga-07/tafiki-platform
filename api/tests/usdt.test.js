// Paying for units in USDT: off until the console turns it on with a wallet address; the naira price is quoted
// in USDT at the live rate; the member reports the transfer and Finance confirms it like a bank transfer.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
process.env.MANUAL_TRANSFERS = 'on';
const { setup, addAdmin, agent } = require('./helpers');
const usdt = require('../src/lib/usdt');
const TRON = 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE', EVM = '0x' + 'aB12'.repeat(10);
let app, db, fin, a, pkg, feedUp = true, feedCalls = 0;
usdt.setFetchImpl(async () => { feedCalls++; if (!feedUp) throw new Error('down'); return { ok: true, json: async () => ({ tether: { ngn: 1600 } }) }; });
const buy = (n, extra) => a.post('/api/holdings').send({ packageId: pkg, units: n, signedName: 'Ada Obi', agree: true, ...extra });
before(async () => {
  ({ app, db } = await setup({ membershipFee: true }));
  await addAdmin('Super Admin', 'ops@tafiki.com'); fin = agent(app); await fin.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  pkg = (await fin.post('/api/admin/packages').send({ name: 'FOODCORE Mart Agege', area: 'Agege', city: 'Lagos', unitsTotal: 40 })).body.package.id;
  a = agent(app); const uid = (await a.post('/api/auth/register').send({ role: 'investor', firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '08031234567', password: 'Secret123', agree: true, agreeTerms: true })).body.user.id;
  await fin.patch('/api/admin/users/' + uid).send({ kycStatus: 'verified' });
});
after(async () => { await db.destroy(); });

test('USDT is off by default and refused at checkout until the console sets a wallet', async () => {
  assert.deepEqual((await agent(app).get('/api/terms')).body.usdt, { enabled: false, networks: [] });
  const r = await buy(1, { method: 'usdt', network: 'TRC20' }); assert.equal(r.status, 400); assert.match(r.body.error, /USDT payment is not available/);
  assert.equal(await db('holdings').where({ status: 'unpaid' }).first(), undefined, 'units released when checkout cannot start');
  assert.equal((await fin.put('/api/admin/settings/terms').send({ terms: {}, usdt: { enabled: true } })).status, 400, 'cannot turn on with no wallet');
  assert.equal((await fin.put('/api/admin/settings/terms').send({ terms: {}, usdt: { wallets: { TRC20: '0xnot-a-tron-address' } } })).status, 400, 'address format is checked');
  const ok = await fin.put('/api/admin/settings/terms').send({ terms: {}, usdt: { enabled: true, wallets: { TRC20: TRON, BEP20: EVM } } }); assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.usdt.wallets.TRC20, TRON);
  const pub = (await agent(app).get('/api/terms')).body.usdt; assert.equal(pub.enabled, true); assert.deepEqual(pub.networks.map((n) => n.id), ['TRC20', 'BEP20']); assert.ok(!JSON.stringify(pub).includes(TRON), 'addresses are not public before checkout');
});

test('USDT checkout: quoted at the live rate, held 24 hours, reported with a transaction ID and confirmed by Finance', async () => {
  assert.equal((await buy(1, { method: 'usdt' })).status, 400, 'two networks: the member must choose one');
  const r = await buy(2, { method: 'usdt', network: 'TRC20' }); assert.equal(r.status, 201, JSON.stringify(r.body));
  const c = r.body.checkout; assert.equal(c.method, 'usdt'); assert.equal(c.amount, 2050000, 'naira price: 2 units + first-year membership fee');
  assert.equal(c.usdt.rate, 1600); assert.equal(c.usdt.amount, 1281.25); assert.equal(c.usdt.address, TRON); assert.equal(c.usdt.network, 'TRC20'); assert.equal(c.holdHours, 24);
  const h = await db('holdings').where({ id: r.body.holding.id }).first(); assert.equal(Number(h.amount), 2000000, 'unit capital is unchanged by the payment method');
  const pay0 = await db('payments').where({ holding_id: h.id }).first(); assert.equal(pay0.provider, 'transfer'); assert.equal(pay0.asset, 'usdt'); assert.equal(Number(pay0.asset_amount), 1281.25); assert.equal(Number(pay0.fee_amount), 50000);
  const ins = await db('emails').where({ to_email: 'ada@example.com' }).where('subject', 'like', 'How to pay for%in USDT').first(); assert.ok(ins); assert.match(ins.body_text, new RegExp(TRON)); assert.match(ins.body_text, /1,281\.25 USDT/);
  assert.equal((await a.post('/api/holdings/' + h.id + '/transfer-sent').send({ txid: 'not a hash!' })).status, 400);
  const tx = 'a1b2c3d4'.repeat(8);
  assert.equal((await a.post('/api/holdings/' + h.id + '/transfer-sent').send({ txid: tx })).status, 200);
  const pay = (await fin.get('/api/admin/payments?status=pending_review')).body.payments.find((p) => p.ref === h.ref);
  assert.equal(pay.asset, 'usdt'); assert.equal(pay.asset_txid, tx); assert.equal(pay.asset_network, 'TRC20'); assert.equal(Number(pay.amount), 2050000);
  assert.equal((await fin.post('/api/admin/payments/' + pay.id + '/confirm')).status, 200);
  const done = await db('payments').where({ id: pay.id }).first(); assert.equal(done.status, 'success'); assert.equal(done.channel, 'usdt_trc20');
  assert.ok(['reserved', 'active'].includes((await db('holdings').where({ id: h.id }).first()).status));
  const cert = await db('emails').where({ to_email: 'ada@example.com' }).where('subject', 'like', `Receipt and Certificate of Stake for ${h.ref}%`).first(); assert.ok(cert && cert.attach); assert.match(cert.body_text, /USDT \(TRC20\) to the Tafiki wallet/);
  // the console's money-in breakdown by payment method
  const rec = (await fin.get('/api/admin/payments')).body.received;
  assert.deepEqual(rec.usdt, { count: 1, amount: 2050000, fees: 50000, usdt: 1281.25 }); assert.deepEqual(rec.transfer, { count: 0, amount: 0, fees: 0, usdt: 0 }); assert.deepEqual(rec.flutterwave, { count: 0, amount: 0, fees: 0, usdt: 0 });
});

test('USDT rate: rounds up to the cent, uses the last good price when the feed is down, then the console fallback', async () => {
  assert.equal(usdt.quote(2000000, 1600), 1250); assert.equal(usdt.quote(2000000, 1633.33), 1224.5); assert.equal(usdt.quote(100, 3), 33.34);
  feedUp = false; usdt.clearCache();
  const r = await buy(1, { method: 'usdt', network: 'BEP20' }); assert.equal(r.status, 400); assert.match(r.body.error, /could not get the USDT rate/);
  assert.equal((await fin.put('/api/admin/settings/terms').send({ terms: {}, usdt: { fallbackRate: 1500 } })).status, 200);
  const r2 = await buy(1, { method: 'usdt', network: 'BEP20' }); assert.equal(r2.status, 201, JSON.stringify(r2.body));
  assert.equal(r2.body.checkout.usdt.rate, 1500); assert.equal(r2.body.checkout.usdt.rateSource, 'fallback'); assert.equal(r2.body.checkout.usdt.address, EVM); assert.equal(r2.body.checkout.amount, 1000000, 'membership fee already paid this year');
  feedUp = true;
  // switching to bank transfer afterwards works, and the reported payment is the bank one
  const id = r2.body.holding.id; const sw = await a.post('/api/holdings/' + id + '/pay').send({ method: 'transfer' }); assert.equal(sw.status, 200); assert.equal(sw.body.method, 'transfer');
  assert.equal((await a.post('/api/holdings/' + id + '/transfer-sent').send({ reference: sw.body.reference })).status, 200);
  const rows = await db('payments').where({ holding_id: id }).orderBy('created_at', 'asc'); assert.equal(rows.filter((p) => p.status === 'pending_review').length, 1); assert.equal(rows.find((p) => p.status === 'pending_review').asset, null);
});
