// The mark-up shown on the website ("Where the return comes from") is a console setting: the public
// terms carry it, the console can change it, and it never enters the payout maths.
const { test } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
test('mark-up is served with the public terms and set from the console', async () => {
  const { app, db } = await setup();
  await addAdmin('Super Admin', 'ops@tafiki.com');
  const a = agent(app); assert.equal((await a.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' })).status, 200);
  const t0 = (await agent(app).get('/api/terms')).body.terms;
  assert.equal(t0.markup, 0.15); assert.equal(t0.cyclesPerMonth, 1);
  const put = await a.put('/api/admin/settings/terms').send({ terms: { markup: 0.18 } });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  const t1 = (await agent(app).get('/api/terms')).body.terms;
  assert.equal(t1.markup, 0.18);
  for (const k of ['unitPrice', 'unitsPerPackage', 'targetPerCycle', 'cycleDays', 'coverFloor', 'reservePct', 'capPct', 'companyPct', 'citRate', 'devLevy', 'membershipFee']) assert.equal(t1[k], t0[k], k + ' unchanged');
  assert.equal((await a.put('/api/admin/settings/terms').send({ terms: { markup: 0 } })).status, 400);
  await db.destroy();
});

// Smile Link: each member gets a single-use copy of the owner's link, and the result finds its way back to them
test('Smile Link: personal link is issued and its callback verifies the member', async () => {
  const smile = require('smile-identity-core'); const kyc = require('../src/lib/kyc');
  process.env.SMILE_PARTNER_ID = process.env.SMILE_PARTNER_ID || '0000'; process.env.SMILE_API_KEY = process.env.SMILE_API_KEY || 'test-key';
  const { app, db } = await setup();
  process.env.SMILE_LINK_URL = 'https://links.usesmileid.com/0000/abc-ref';
  const calls = [];
  kyc.setLinkImpl(async (path, body) => { calls.push([path, body]); return path ? { id_types: [{ country: 'NG', id_type: 'VOTER_ID', verification_method: 'biometric_kyc' }], company_name: 'Tafiki' } : { link: 'https://links.usesmileid.com/0000/personal-1', ref_id: 'personal-1' }; });
  try {
    const m = agent(app); const reg = await m.post('/api/auth/register').send({ role: 'investor', firstName: 'Link', lastName: 'Member', email: 'link@example.com', phone: '08061234567', password: 'Secret123', agreeTerms: true });
    assert.equal(reg.status, 201, JSON.stringify(reg.body)); const uid = reg.body.user.id;
    assert.equal((await agent(app).get('/api/health')).body.modes.identityLink, true);
    const st = await m.post('/api/me/kyc/start').send({}); assert.equal(st.status, 200, JSON.stringify(st.body));
    assert.equal(st.body.link, 'https://links.usesmileid.com/0000/personal-1'); assert.equal(st.body.personal, true);
    assert.equal(calls[0][0], '/abc-ref'); assert.equal(calls[1][1].user_id, uid); assert.equal(calls[1][1].is_single_use, true); assert.deepEqual(calls[1][1].id_types, [{ country: 'NG', id_type: 'VOTER_ID', verification_method: 'biometric_kyc' }]);
    // Smile ID answers with its own job id: the member is found by user id
    const sig = new smile.Signature(process.env.SMILE_PARTNER_ID, process.env.SMILE_API_KEY).generate_signature();
    const cb = await agent(app).raw.post('/webhooks/smileid').send({ ...sig, ResultCode: '0810', ResultText: 'Enroll User', SmileJobID: '0000999', PartnerParams: { job_id: 'smile-made-this', user_id: uid, job_type: 1 }, Actions: {} });
    assert.equal(cb.status, 200); await new Promise((r) => setTimeout(r, 300));
    assert.equal((await db('users').where({ id: uid }).first()).kyc_status, 'verified');
    // if Smile ID refuses to make the copy, the member still gets the shared link
    kyc.setLinkImpl(async () => { throw new Error('nope'); });
    const m2 = agent(app); await m2.post('/api/auth/register').send({ role: 'investor', firstName: 'Other', lastName: 'Member', email: 'other@example.com', phone: '08061234568', password: 'Secret123', agreeTerms: true });
    const st2 = await m2.post('/api/me/kyc/start').send({}); assert.equal(st2.body.link, 'https://links.usesmileid.com/0000/abc-ref'); assert.equal(st2.body.personal, false);
  } finally { delete process.env.SMILE_LINK_URL; kyc.setLinkImpl(null); await db.destroy(); }
});

test('IDENTITY_CHECKS=off pauses Smile ID: no check can start, keys untouched, console still verifies', async () => {
  process.env.SMILE_PARTNER_ID = process.env.SMILE_PARTNER_ID || '0000'; process.env.SMILE_API_KEY = process.env.SMILE_API_KEY || 'test-key';
  const { app, db } = await setup(); process.env.IDENTITY_CHECKS = 'off';
  try {
    await addAdmin('Super Admin', 'ops2@tafiki.com'); const a = agent(app); await a.post('/api/admin/auth/login').send({ email: 'ops2@tafiki.com', password: 'Passw0rd!' });
    assert.equal((await agent(app).get('/api/health')).body.modes.identity, 'paused');
    const m = agent(app); const reg = await m.post('/api/auth/register').send({ role: 'investor', firstName: 'Paused', lastName: 'Member', email: 'paused@example.com', phone: '08061234569', password: 'Secret123', agreeTerms: true });
    assert.equal(reg.status, 201); assert.equal((await m.post('/api/me/kyc/start').send({})).status, 503);
    const ok = await a.patch('/api/admin/users/' + reg.body.user.id).send({ kycStatus: 'verified' }); assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal((await db('users').where({ id: reg.body.user.id }).first()).kyc_status, 'verified');
    delete process.env.IDENTITY_CHECKS; assert.notEqual((await agent(app).get('/api/health')).body.modes.identity, 'paused');
  } finally { delete process.env.IDENTITY_CHECKS; await db.destroy(); }
});
