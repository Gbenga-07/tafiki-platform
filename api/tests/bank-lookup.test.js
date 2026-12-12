// The CME bank fields fill the account name from Smile ID (Enhanced KYC, BANK_ACCOUNT). Lookups cost money and the
// apply form is public, so they are cached, capped, and never sent for a bank Smile ID does not list.
const { test } = require('node:test'); const assert = require('node:assert');
const { setup, agent } = require('./helpers');
test('bank account name lookup: filled from Smile ID, cached, capped, and saved as confirmed', async (t) => {
  const { app, db } = await setup(); const B = require('../src/lib/banklookup'); const kyc = require('../src/lib/kyc');
  const keys = ['SMILE_PARTNER_ID', 'SMILE_API_KEY', 'BANK_LOOKUP', 'BANK_LOOKUPS_PER_DAY', 'IDENTITY_CHECKS', 'SMILE_API', 'SMILE_LINK_URL', 'CME_ID_CHECK']; const old = { ...process.env };
  Object.assign(process.env, { SMILE_PARTNER_ID: '9663', SMILE_API_KEY: 'k', BANK_LOOKUP: '', BANK_LOOKUPS_PER_DAY: '4', IDENTITY_CHECKS: 'on' });
  t.after(() => { for (const k of keys) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } B.setImpl(null); B.reset(); kyc.setLinkImpl(null); return db.destroy(); });
  const calls = []; B.reset();
  B.setImpl(async (q) => { calls.push(q); if (q.id_number === '0000000000') return { ResultCode: '1013', ResultText: 'Invalid ID' }; if (q.id_number === '9999999999') throw new Error('down'); return { ResultCode: '1012', FullName: '  GBENGA   EYIOLAWI ' }; });
  const ask = (bank, account) => agent(app).post('/api/marketers/bank/resolve').send({ bank, account });
  let r = await ask('GTBank', '0115807669'); assert.equal(r.status, 200); assert.equal(r.body.name, 'GBENGA EYIOLAWI');
  assert.deepEqual(calls[0], { bank_code: '058', id_number: '0115807669' });
  r = await ask('GTBank', '0115807669'); assert.equal(r.body.name, 'GBENGA EYIOLAWI'); assert.equal(calls.length, 1, 'the same account is not paid for twice');
  // nothing is sent for an incomplete number, or a bank Smile ID does not list
  assert.equal((await ask('GTBank', '01158')).body.why, 'account'); assert.equal((await ask('OPay', '0115807669')).body.why, 'bank'); assert.equal((await ask('Some Other Bank', '0115807669')).body.why, 'bank');
  assert.equal(calls.length, 1);
  // not found is remembered; a failure is not, and the form falls back to typing
  r = await ask('Zenith Bank', '0000000000'); assert.equal(r.body.name, null); assert.equal(r.body.why, 'notfound'); await ask('Zenith Bank', '0000000000'); assert.equal(calls.length, 2);
  r = await ask('Access Bank', '9999999999'); assert.equal(r.status, 200); assert.equal(r.body.why, 'failed');
  // the daily ceiling
  await ask('Access Bank', '1111111111'); r = await ask('Access Bank', '2222222222'); assert.equal(r.body.why, 'busy'); assert.equal(calls.length, 4);
  // what is saved is the name the bank gave, not what the browser sent
  const a = agent(app); const reg = await a.post('/api/marketers/auth/register').send({ firstName: 'Gbenga', lastName: 'Eyi', email: 'bk@example.com', phone: '08031112233', password: 'Secret123', agreeTerms: true, bank: { name: 'GTBank', account: '0115807669', accountName: 'Somebody Else' } });
  assert.equal(reg.status, 201, JSON.stringify(reg.body)); assert.equal((await db('marketers').where({ id: reg.body.marketer.id }).first()).bank_account_name, 'GBENGA EYIOLAWI');
  // switched off: no call, the name is typed by hand
  process.env.BANK_LOOKUP = 'off'; r = await ask('GTBank', '3333333333'); assert.equal(r.body.why, 'off'); assert.equal(calls.length, 4);
  // the CME identity check opens Smile ID's own page even when the member site runs v3, unless CME_ID_CHECK=v3
  Object.assign(process.env, { SMILE_API: 'v3', SMILE_LINK_URL: 'https://links.usesmileid.com/9663/abc', CME_ID_CHECK: '' });
  kyc.setLinkImpl(async (path) => (path ? { id_types: [{ country: 'NG', id_type: 'NIN_V2', verification_method: 'biometric_kyc' }] } : { link: 'https://links.usesmileid.com/9663/own-' + Date.now() }));
  assert.equal(kyc.cmeMode(), 'smile-page');
  const st = await a.post('/api/marketers/me/kyc/start').send({}); assert.equal(st.status, 200, JSON.stringify(st.body)); assert.ok(!st.body.v3); assert.match(st.body.link, /links\.usesmileid\.com/);
  process.env.CME_ID_CHECK = 'v3'; assert.equal(kyc.cmeMode(), 'own-screen'); assert.equal((await a.post('/api/marketers/me/kyc/start').send({})).body.v3, true);
  const h = await agent(app).get('/api/health'); assert.equal(h.body.modes.cmeIdentity, 'own-screen'); assert.equal(h.body.modes.bankLookup, false);
});
