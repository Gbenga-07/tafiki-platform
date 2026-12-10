// Smile ID v3 Biometric KYC: our own NIN + selfie screen, result confirmed with Smile ID before anyone is verified.
const { test } = require('node:test'); const assert = require('node:assert');
const { setup, agent } = require('./helpers');
const px = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 7)]).toString('base64'); const img = 'data:image/jpeg;base64,' + px;
test('v3 biometric KYC', async (t) => {
  const { app, db } = await setup(); const kyc = require('../src/lib/kyc');
  const old = { ...process.env }; Object.assign(process.env, { SMILE_API: 'v3', SMILE_PARTNER_ID: '9663', SMILE_API_KEY: 'k', IDENTITY_CHECKS: 'on', SMILE_LINK_URL: '' });
  t.after(() => { for (const k of ['SMILE_API', 'SMILE_PARTNER_ID', 'SMILE_API_KEY', 'IDENTITY_CHECKS', 'SMILE_LINK_URL']) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } kyc.setV3Impl(null); return db.destroy(); });
  const calls = []; let answer = 'processing'; let n = 0;
  kyc.setV3Impl(async (what, a) => { calls.push([what, a]); if (what === 'biometric_kyc') return { status: 'accepted', job_id: 'job_01h8x9y2z3a4b5c6d7e8f9g0h' + (n++), user_id: a.fields.user_id }; if (what === 'status') return { status: answer, job_id: a.job_id }; return 'tok'; });
  const reg = async (e) => { const m = agent(app); const r = await m.post('/api/auth/register').send({ role: 'investor', firstName: 'Ada', lastName: 'Obi', email: e, phone: '08030000' + String(Math.random()).slice(2, 5), password: 'Secret123', agreeTerms: true }); assert.ok(r.body.user, JSON.stringify(r.body)); return [m, r.body.user.id]; };
  const [m, uid] = await reg('v3a@example.com');
  const st = await m.post('/api/me/kyc/start').send({}); assert.equal(st.body.v3, true); assert.equal(st.body.idType, 'NIN');
  const good = { nin: '12345678901', consent: true, selfie: img, liveness: Array(7).fill(img) };
  assert.equal((await m.post('/api/me/kyc/biometric').send({ ...good, nin: '123' })).status, 400);
  assert.equal((await m.post('/api/me/kyc/biometric').send({ ...good, consent: false })).status, 400);
  assert.equal((await m.post('/api/me/kyc/biometric').send({ ...good, liveness: [img] })).status, 400);
  assert.equal((await m.post('/api/me/kyc/biometric').send({ ...good, selfie: 'data:image/png;base64,AAAA' })).status, 400);
  assert.equal(calls.length, 0, 'nothing is sent to Smile ID until the details are complete');
  const ok = await m.post('/api/me/kyc/biometric').send(good); assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const sent = calls.find((c) => c[0] === 'biometric_kyc')[1]; assert.equal(sent.fields.id_type, 'NIN'); assert.equal(sent.fields.country, 'NG'); assert.equal(sent.live.length, 7); assert.equal(JSON.parse(sent.fields.consent).granted, true); assert.equal(JSON.parse(sent.fields.user_details).last_name, 'Obi');
  const chk = await db('kyc_checks').where({ user_id: uid }).first(); assert.equal(chk.status, 'pending'); assert.ok(!JSON.stringify(chk).includes('12345678901'), 'the NIN is not kept');
  // a forged callback saying "clear" verifies nobody: Smile ID itself still says processing
  const hook = (b) => agent(app).raw.post('/webhooks/smileid').send(b);
  assert.equal((await hook({ status: 'clear', job_id: chk.smile_job_id, user_id: uid })).status, 200);
  await new Promise((r) => setTimeout(r, 150)); assert.notEqual((await db('users').where({ id: uid }).first()).kyc_status, 'verified');
  assert.equal((await hook({ status: 'clear', job_id: 'job_00000000000000000000000000', user_id: uid })).status, 200);
  // Smile ID confirms: the callback now verifies the member
  answer = 'clear'; await hook({ status: 'clear', job_id: chk.smile_job_id }); await new Promise((r) => setTimeout(r, 300));
  assert.equal((await db('users').where({ id: uid }).first()).kyc_status, 'verified');
  assert.equal((await m.post('/api/me/kyc/biometric').send(good)).status, 409);
  // "attention" goes to the team; a lost callback is picked up from the dashboard; three tries a day
  const [m2, u2] = await reg('v3b@example.com'); answer = 'attention';
  assert.equal((await m2.post('/api/me/kyc/biometric').send(good)).status, 200);
  await db('kyc_checks').where({ user_id: u2 }).update({ created_at: new Date(Date.now() - 60000) });
  const k = await m2.get('/api/me/kyc'); assert.equal(k.body.checks[0].status, 'review'); assert.notEqual(k.body.status, 'verified');
  assert.equal((await m2.post('/api/me/kyc/biometric').send(good)).status, 200); assert.equal((await m2.post('/api/me/kyc/biometric').send(good)).status, 200);
  assert.equal((await m2.post('/api/me/kyc/biometric').send(good)).status, 429);
  // an ID name that is not enabled on the account is skipped for the next one; if none is enabled the member is told plainly
  const [m3, u3] = await reg('v3c@example.com'); const tried = [];
  kyc.setV3Impl(async (what, a) => { if (what !== 'biometric_kyc') return 'tok'; tried.push(a.fields.id_type); if (a.fields.id_type === 'NIN') throw Object.assign(new Error('ID type not enabled for this partner.'), { smile: 403 }); return { status: 'accepted', job_id: 'job_01h8x9y2z3a4b5c6d7e8f9g0zz' }; });
  assert.equal((await m3.post('/api/me/kyc/biometric').send(good)).status, 200); assert.deepEqual(tried, ['NIN', 'NIN_V2']); assert.equal((await db('kyc_checks').where({ user_id: u3 }).first()).id_type, 'NIN_V2');
  const [m4] = await reg('v3d@example.com'); kyc.setV3Impl(async (what) => { if (what !== 'biometric_kyc') return 'tok'; throw Object.assign(new Error('ID type not enabled for this partner.'), { smile: 403 }); });
  const no = await m4.post('/api/me/kyc/biometric').send(good); assert.equal(no.status, 503); assert.match(no.body.error, /not switched on/);
  // without v3 the unsigned callback is refused as before
  process.env.SMILE_API = ''; assert.equal((await hook({ status: 'clear', job_id: chk.smile_job_id })).status, 401);
  assert.equal((await m2.post('/api/me/kyc/biometric').send(good)).status, 404);
});
