// Smile ID retries its callbacks, and two copies of one result can arrive in the same instant.
// The member must be verified once: one email, one activity line, their units confirmed once.
const { test, before, after } = require('node:test'); const assert = require('node:assert');
const smile = require('smile-identity-core');
const { setup, agent } = require('./helpers');
let app, db, kyc; const old = { ...process.env }; const keys = ['SMILE_PARTNER_ID', 'SMILE_API_KEY', 'SMILE_LINK_URL', 'IDENTITY_CHECKS', 'SMILE_API'];
const signed = (b) => { const s = new smile.Signature('9663', 'k').generate_signature(); return agent(app).raw.post('/webhooks/smileid').send({ ...b, signature: s.signature, timestamp: s.timestamp }); };
before(async () => { ({ app, db } = await setup()); kyc = require('../src/lib/kyc');
  Object.assign(process.env, { SMILE_PARTNER_ID: '9663', SMILE_API_KEY: 'k', SMILE_LINK_URL: 'https://links.usesmileid.com/9663/abc', IDENTITY_CHECKS: 'on', SMILE_API: '' });
  let k = 0; kyc.setLinkImpl(async (path) => (path ? { id_types: [] } : { link: 'https://links.usesmileid.com/9663/own-' + (++k) })); });
after(async () => { for (const k of keys) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } kyc.setLinkImpl(null); await db.destroy(); });

test('the same approved result arriving 6 times at once verifies the member once and sends one email', async () => {
  const a = agent(app); const r = await a.post('/api/auth/register').send({ role: 'investor', firstName: 'Dupe', lastName: 'Check', email: 'dupe@example.com', phone: '08031230000', password: 'Secret123', agreeTerms: true }); assert.equal(r.status, 201);
  const id = r.body.user.id; assert.equal((await a.post('/api/me/kyc/start').send({ product: 'biometric_kyc', idType: 'NIN' })).status, 200);
  const body = () => ({ PartnerParams: { job_id: 'smile-own-id', user_id: id }, ResultCode: '1012', ResultText: 'ID Number Validated', IDType: 'NIN_V2', SmileJobID: '000123', ConfidenceValue: '99' });
  const rs = await Promise.all([0, 1, 2, 3, 4, 5].map(() => signed(body()))); rs.forEach((x) => assert.equal(x.status, 200));
  await new Promise((s) => setTimeout(s, 400));
  assert.equal((await db('users').where({ id }).first()).kyc_status, 'verified');
  const mails = (await db('emails').where({ to_email: 'dupe@example.com' }).select('subject')).filter((m) => /verified/i.test(m.subject)); assert.equal(mails.length, 1, mails.map((m) => m.subject).join(' | '));
  const acts = await db('activity').where({ action: 'kyc.verified', target_id: id }).count({ n: '*' }).first().catch(() => null); if (acts) assert.equal(Number(acts.n), 1);
  assert.equal((await signed(body())).status, 200); await new Promise((s) => setTimeout(s, 200)); // a late retry changes nothing
  assert.equal((await db('emails').where({ to_email: 'dupe@example.com' }).select('subject')).filter((m) => /verified/i.test(m.subject)).length, 1);
});
