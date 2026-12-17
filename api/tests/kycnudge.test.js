// The reminder to finish an abandoned Smile ID check: once, 24 hours after it was started, to the right people only.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');
let db; const id = () => require('crypto').randomUUID(); const ago = (h) => new Date(Date.now() - h * 3600e3);
const user = (n, e, k, st) => ({ id: id(), role: 'investor', name: n, email: e, phone: '0803' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0'), status: st || 'active', kyc_status: k, password_hash: 'x', created_at: ago(72), updated_at: ago(72) });
const cme = (n, e, c, k, st) => ({ id: id(), name: n, email: e, phone: '0809' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0'), code: c, status: st || 'pending', kyc_status: k, email_verified: true, password_hash: 'x', created_at: ago(72), updated_at: ago(72) });
const chk = (uid, status, h) => ({ id: id(), user_id: uid, job_id: 'tf-' + id(), product: 'biometric_kyc', status, created_at: ago(h) });
const got = async () => (await db('emails').where({ subject: 'Finish your identity check' }).select('to_email', 'body_text')).sort((a, b) => a.to_email.localeCompare(b.to_email));
before(async () => { ({ db } = await setup()); });
after(async () => { await db.destroy(); });

test('reminds once, 24 hours after an unfinished check, and nobody else', async () => {
  const a = user('Ade Left', 'ade@n.test', 'pending'), b = user('Bisi Recent', 'bisi@n.test', 'pending'), c = user('Chi Verified', 'chi@n.test', 'verified'), d = user('Dele Never', 'dele@n.test', 'none'),
    e = user('Efe Closed', 'efe@n.test', 'pending', 'closed'), f = user('Femi Review', 'femi@n.test', 'review'), g = user('Gbemi Retried', 'gbemi@n.test', 'pending');
  await db('users').insert([a, b, c, d, e, f, g]);
  await db('kyc_checks').insert([chk(a.id, 'pending', 30), chk(b.id, 'pending', 5), chk(c.id, 'pending', 40), chk(e.id, 'pending', 40), chk(f.id, 'pending', 40), chk(g.id, 'pending', 50), chk(g.id, 'failed', 2)]);
  const m1 = cme('Tolu Left', 'tolu@n.test', 'TOLUL', 'pending'), m2 = cme('Wale Done', 'wale@n.test', 'WALED', 'verified', 'active');
  await db('marketers').insert([m1, m2]);
  await db('marketer_kyc_checks').insert([{ id: id(), marketer_id: m1.id, job_id: 'tf-' + id(), status: 'pending', created_at: ago(26) }, { id: id(), marketer_id: m2.id, job_id: 'tf-' + id(), status: 'pending', created_at: ago(26) }]);
  const N = require('../src/lib/kycnudge'); const r = await N.run(); assert.deepEqual(r, { members: 1, cmes: 1 });
  const mails = await got(); assert.deepEqual(mails.map((x) => x.to_email), ['ade@n.test', 'tolu@n.test']);
  assert.match(mails[0].body_text, /did not finish it/); assert.match(mails[0].body_text, /Monday 4 January 2027/); assert.match(mails[0].body_text, /full name exactly as it is on your NIN/); assert.match(mails[0].body_text, /Verify your identity/);
  assert.match(mails[1].body_text, /Company Marketing Executive account is not open yet/); assert.match(mails[1].body_text, /Verify my identity/); assert.ok(!/investor/i.test(mails[1].body_text));
  assert.deepEqual(await N.run(), { members: 0, cmes: 0 }, 'never twice'); assert.equal((await got()).length, 2);
  // Bisi's check turns 24 hours old later: she is reminded then
  await db('kyc_checks').where({ user_id: b.id }).update({ created_at: ago(25) }); assert.deepEqual(await N.run(), { members: 1, cmes: 0 });
  process.env.KYC_NUDGE = 'off'; await db('emails').where({ to_email: 'bisi@n.test' }).del(); assert.deepEqual(await N.run(), { members: 0, cmes: 0 }); delete process.env.KYC_NUDGE;
});
