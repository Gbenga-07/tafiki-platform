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
    assert.equal(calls[0][0], '/abc-ref'); assert.equal(calls[1][1].user_id, uid); assert.equal(calls[1][1].is_single_use, true); assert.deepEqual(calls[1][1].id_types, [{ country: 'NG', id_type: 'NIN_V2', verification_method: 'biometric_kyc' }, { country: 'NG', id_type: 'BANK_ACCOUNT', verification_method: 'enhanced_kyc' }], 'the member is offered NIN by Biometric KYC (number + selfie) or a bank account by Enhanced KYC');
    // Smile ID answers with its own job id: the member is found by user id
    const sig = new smile.Signature(process.env.SMILE_PARTNER_ID, process.env.SMILE_API_KEY).generate_signature();
    const cb = await agent(app).raw.post('/webhooks/smileid').send({ ...sig, ResultCode: '0810', ResultText: 'Enroll User', SmileJobID: '0000999', PartnerParams: { job_id: 'smile-made-this', user_id: uid, job_type: 1 }, Actions: {} });
    assert.equal(cb.status, 200); await new Promise((r) => setTimeout(r, 300));
    assert.equal((await db('users').where({ id: uid }).first()).kyc_status, 'verified');
    // a bank account approved with no account name to compare goes to the team instead of verifying the member
    const mb = agent(app); const rb = await mb.post('/api/auth/register').send({ role: 'investor', firstName: 'Bank', lastName: 'Member', email: 'bank@example.com', phone: '08061234569', password: 'Secret123', agreeTerms: true }); await mb.post('/api/me/kyc/start').send({});
    const sig2 = new smile.Signature(process.env.SMILE_PARTNER_ID, process.env.SMILE_API_KEY).generate_signature();
    await agent(app).raw.post('/webhooks/smileid').send({ ...sig2, ResultCode: '1012', ResultText: 'ID Number Validated', IDType: 'BANK_ACCOUNT', SmileJobID: '0001000', PartnerParams: { job_id: 'x', user_id: rb.body.user.id, job_type: 5 }, Actions: {} }); await new Promise((r) => setTimeout(r, 300));
    assert.notEqual((await db('users').where({ id: rb.body.user.id }).first()).kyc_status, 'verified'); assert.equal((await db('kyc_checks').where({ user_id: rb.body.user.id }).first()).status, 'review');
    // Smile ID's newer result shape: a status word. "clear" verifies, "block" goes to the team
    for (const [em, ph, stt, want] of [['v3a@example.com', '08061234571', 'clear', 'verified'], ['v3b@example.com', '08061234572', 'block', 'review']]) {
      const mv = agent(app); const rv = await mv.post('/api/auth/register').send({ role: 'investor', firstName: 'New', lastName: 'Shape', email: em, phone: ph, password: 'Secret123', agreeTerms: true }); await mv.post('/api/me/kyc/start').send({});
      const sg = new smile.Signature(process.env.SMILE_PARTNER_ID, process.env.SMILE_API_KEY).generate_signature();
      await agent(app).raw.post('/webhooks/smileid').send({ ...sg, status: stt, reasons: stt === 'block' ? ['face_verification_failed'] : [], id_type: 'NIN_V2', user_id: rv.body.user.id, partner_params: { user_id: rv.body.user.id } }); await new Promise((r) => setTimeout(r, 300));
      assert.equal((await db('kyc_checks').where({ user_id: rv.body.user.id }).first()).status, want, stt);
    }
    // if Smile ID refuses our ID options (a type not enabled on the account), the portal link's own settings are used
    calls.length = 0; kyc.setLinkImpl(async (path, body) => { calls.push([path, body]); if (!path && body.id_types.some((i) => i.id_type === 'NIN_V2')) throw new Error('id type not enabled'); return path ? { id_types: [{ country: 'NG', id_type: 'VOTER_ID', verification_method: 'biometric_kyc' }] } : { link: 'https://links.usesmileid.com/0000/personal-2' }; });
    const mf = agent(app); await mf.post('/api/auth/register').send({ role: 'investor', firstName: 'Fall', lastName: 'Back', email: 'fall@example.com', phone: '08061234570', password: 'Secret123', agreeTerms: true });
    const sf = await mf.post('/api/me/kyc/start').send({}); assert.equal(sf.body.link, 'https://links.usesmileid.com/0000/personal-2'); assert.equal(sf.body.personal, true);
    assert.deepEqual(calls[calls.length - 1][1].id_types, [{ country: 'NG', id_type: 'VOTER_ID', verification_method: 'biometric_kyc' }]);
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

test('passport photograph: required at sign-up, stored, and shown to the member and the console', async () => {
  const { app, db } = await setup(); process.env.REGISTER_PHOTO = 'required';
  const jpeg = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(1200, 7)]).toString('base64');
  const base = { role: 'investor', firstName: 'Photo', lastName: 'Member', phone: '08061234570', password: 'Secret123', agreeTerms: true };
  try {
    await addAdmin('Super Admin', 'ops3@tafiki.com'); const a = agent(app); await a.post('/api/admin/auth/login').send({ email: 'ops3@tafiki.com', password: 'Passw0rd!' });
    const none = await agent(app).post('/api/auth/register').send({ ...base, email: 'p1@example.com' }); assert.equal(none.status, 400); assert.match(none.body.error, /passport photograph/i);
    const png = await agent(app).post('/api/auth/register').send({ ...base, email: 'p1@example.com', photo: 'data:image/png;base64,AAAA' }); assert.equal(png.status, 400);
    const fake = await agent(app).post('/api/auth/register').send({ ...base, email: 'p1@example.com', photo: 'data:image/jpeg;base64,' + Buffer.alloc(1200, 1).toString('base64') }); assert.equal(fake.status, 400);
    assert.equal(await db('users').where({ email: 'p1@example.com' }).first(), undefined, 'no account is made when the picture is refused');
    const m = agent(app); const ok = await m.post('/api/auth/register').send({ ...base, email: 'p1@example.com', photo: jpeg }); assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal((await a.get('/api/admin/users/' + ok.body.user.id + '/photo')).body.photo, jpeg);
    assert.equal((await agent(app).get('/api/admin/users/' + ok.body.user.id + '/photo')).status, 401);
    await db('users').where({ id: ok.body.user.id }).update({ email_verified: true }); await m.post('/api/auth/login').send({ email: 'p1@example.com', password: 'Secret123' });
    assert.equal((await m.get('/api/me/photo')).body.photo, jpeg, 'the member sees their own photograph on their profile');
    assert.equal((await agent(app).get('/api/me/photo')).status, 401);
    const mart = await agent(app).post('/api/auth/register').send({ ...base, role: 'retailer', shop: 'FOODCORE Test', area: 'Ikeja', email: 'p2@example.com' }); assert.equal(mart.status, 400);
  } finally { delete process.env.REGISTER_PHOTO; await db.destroy(); }
});
