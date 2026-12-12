// With CME_ID_CHECK=v3 (or no Smile Link set), CMEs verify on our own screen with Smile ID v3: NIN and selfie,
// and the result is confirmed with Smile ID itself before anyone is verified.
const { test } = require('node:test'); const assert = require('node:assert');
const { setup, agent } = require('./helpers');
const px = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 7)]).toString('base64'); const img = 'data:image/jpeg;base64,' + px;
test('CME identity: Smile ID v3 NIN and selfie, as on the main website', async (t) => {
  const { app, db } = await setup(); const kyc = require('../src/lib/kyc');
  const keys = ['SMILE_API', 'SMILE_PARTNER_ID', 'SMILE_API_KEY', 'IDENTITY_CHECKS', 'SMILE_LINK_URL']; const old = { ...process.env };
  Object.assign(process.env, { SMILE_API: 'v3', SMILE_PARTNER_ID: '9663', SMILE_API_KEY: 'k', IDENTITY_CHECKS: 'on', SMILE_LINK_URL: '' });
  t.after(() => { for (const k of keys) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } kyc.setV3Impl(null); return db.destroy(); });
  const calls = []; let answer = 'processing'; let n = 0;
  kyc.setV3Impl(async (what, a) => { calls.push([what, a]); if (what === 'biometric_kyc') return { status: 'accepted', job_id: 'job_01h8x9y2z3a4b5c6d7e8f9cme' + (n++) }; if (what === 'status') return { status: answer, job_id: a.job_id }; return 'tok'; });
  const apply = async (email) => { const a = agent(app); const r = await a.post('/api/marketers/auth/register').send({ firstName: 'Tolu', lastName: 'Ade', email, phone: '0803111' + String(Math.random()).slice(2, 6), password: 'Secret123', agreeTerms: true }); assert.equal(r.status, 201, JSON.stringify(r.body)); return [a, r.body.marketer.id]; };
  const [a, mid] = await apply('cme-v3@example.com');
  const st = await a.post('/api/marketers/me/kyc/start').send({}); assert.equal(st.status, 200, JSON.stringify(st.body)); assert.equal(st.body.v3, true); assert.equal(st.body.idType, 'NIN');
  const good = { nin: '12345678901', consent: true, selfie: img, liveness: Array(7).fill(img) };
  assert.equal((await a.post('/api/marketers/me/kyc/biometric').send({ ...good, nin: '12' })).status, 400);
  assert.equal((await a.post('/api/marketers/me/kyc/biometric').send({ ...good, consent: false })).status, 400);
  assert.equal(calls.length, 0, 'nothing reaches Smile ID until the details are complete');
  const ok = await a.post('/api/marketers/me/kyc/biometric').send(good); assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const sent = calls.find((c) => c[0] === 'biometric_kyc')[1]; assert.equal(sent.fields.id_type, 'NIN'); assert.equal(sent.fields.user_id, mid); assert.equal(JSON.parse(sent.fields.partner_params).cme, true);
  const chk = await db('marketer_kyc_checks').where({ marketer_id: mid }).first(); assert.equal(chk.status, 'pending'); assert.ok(!JSON.stringify(chk).includes('12345678901'), 'the NIN is not kept');
  assert.equal(await db('kyc_checks').count({ n: '*' }).first().then((r) => Number(r.n)), 0, 'nothing is written to the members\' checks');
  // a forged "clear" verifies nobody while Smile ID itself still says processing
  const hook = (b) => agent(app).raw.post('/webhooks/smileid').send(b);
  assert.equal((await hook({ status: 'clear', job_id: chk.smile_job_id })).status, 200); await new Promise((r) => setTimeout(r, 150));
  assert.notEqual((await db('marketers').where({ id: mid }).first()).kyc_status, 'verified');
  // Smile ID confirms: the CME is verified and emailed
  answer = 'clear'; await hook({ status: 'clear', job_id: chk.smile_job_id }); await new Promise((r) => setTimeout(r, 300));
  assert.equal((await db('marketers').where({ id: mid }).first()).kyc_status, 'verified');
  assert.equal((await a.post('/api/marketers/me/kyc/biometric').send(good)).status, 409);
  // a lost callback is picked up when the CME opens the portal; "attention" goes to the team
  const [b, mid2] = await apply('cme-v3b@example.com'); answer = 'attention';
  assert.equal((await b.post('/api/marketers/me/kyc/biometric').send(good)).status, 200);
  await db('marketer_kyc_checks').where({ marketer_id: mid2 }).update({ created_at: new Date(Date.now() - 60000) });
  assert.equal((await b.get('/api/marketers/me')).status, 200);
  assert.equal((await db('marketer_kyc_checks').where({ marketer_id: mid2 }).first()).status, 'review');
  assert.notEqual((await db('marketers').where({ id: mid2 }).first()).kyc_status, 'verified');
  // three tries a day, as for members
  assert.equal((await b.post('/api/marketers/me/kyc/biometric').send(good)).status, 200); assert.equal((await b.post('/api/marketers/me/kyc/biometric').send(good)).status, 200);
  assert.equal((await b.post('/api/marketers/me/kyc/biometric').send(good)).status, 429);
  // a member's session cannot use the CME check
  assert.equal((await agent(app).post('/api/marketers/me/kyc/biometric').send(good)).status, 401);
});
