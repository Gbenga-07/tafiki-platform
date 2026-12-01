// Fewer emails: the identity result carries the Certificate of Stake and any bank transfer still to make.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
process.env.MANUAL_TRANSFERS = 'on';
const { setup, addAdmin, agent } = require('./helpers');
let app, db, fin, a, uid, pkg;
before(async () => {
  ({ app, db } = await setup({ membershipFee: true }));
  await addAdmin('Super Admin', 'ops@tafiki.com'); fin = agent(app); await fin.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  pkg = (await fin.post('/api/admin/packages').send({ name: 'FOODCORE Mart Agege', area: 'Agege', city: 'Lagos', unitsTotal: 40 })).body.package.id;
  await fin.put('/api/admin/settings/terms').send({ terms: {}, escrow: { bank: 'Zenith Bank', accountNumber: '1234567890', accountName: 'Tafiki Escrow · FOODCORE Units' } });
  a = agent(app); uid = (await a.post('/api/auth/register').send({ role: 'investor', firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '08031234567', password: 'Secret123', agree: true, agreeTerms: true })).body.user.id;
});
after(async () => { await db.destroy(); });
const mails = () => db('emails').where({ to_email: 'ada@example.com' }).whereNot({ status: 'in_app' }).orderBy('created_at');

test('paid before the identity check: receipt now; the verified email carries the certificate and the transfer still owed', async () => {
  const one = (await a.post('/api/holdings').send({ packageId: pkg, units: 2, signedName: 'Ada Obi', agree: true, method: 'transfer' })).body.holding;
  const howTo = (await mails()).find((m) => /^How to pay for /.test(m.subject)); assert.ok(howTo); assert.match(howTo.body_text, /identity check/i);
  await a.post('/api/holdings/' + one.id + '/transfer-sent');
  assert.equal((await mails()).filter((m) => /confirming your transfer/.test(m.subject)).length, 0, 'transfer reported: in the app only');
  const pay = (await fin.get('/api/admin/payments?status=pending_review')).body.payments.find((p) => p.ref === one.ref);
  await fin.post('/api/admin/payments/' + pay.id + '/confirm');
  const two = (await a.post('/api/holdings').send({ packageId: pkg, units: 1, signedName: 'Ada Obi', agree: true, method: 'transfer' })).body.holding; // still to pay
  const before = (await mails()).length;
  assert.equal((await fin.patch('/api/admin/users/' + uid).send({ kycStatus: 'verified' })).status, 200);
  const now = (await mails()).slice(before);
  assert.equal(now.length, 1, 'one email: ' + now.map((m) => m.subject).join(' | '));
  const v = now[0]; assert.match(v.subject, /^Your Tafiki account is verified: Certificate of Stake attached/);
  assert.deepEqual(JSON.parse(v.attach).map((x) => x.kind), ['certificate']);
  assert.equal(JSON.parse(v.attach)[0].data.payRef, pay.reference, 'payment reference on the certificate'); assert.match(v.body_text, new RegExp('Payment reference: ' + pay.reference));
  assert.equal((await a.get('/api/holdings')).body.holdings.find((x) => x.id === one.id).payRef, pay.reference);
  assert.match(v.body_text, new RegExp(two.ref)); assert.match(v.body_text, /1234567890/);
  assert.ok(['reserved', 'active'].includes((await db('holdings').where({ id: one.id }).first()).status));
});
