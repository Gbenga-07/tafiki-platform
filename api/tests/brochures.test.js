// The brochures: the Mart Unit Offer rides on a member's welcome email; a CME gets both documents in their own email.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');
let db; const id = () => require('crypto').randomUUID(), t = new Date();
before(async () => { ({ db } = await setup()); });
after(async () => { await db.destroy(); });
test('member welcome carries the Mart Unit Offer; a mart account and the in-app copy do not', async () => {
  const A = require('../src/lib/accounts');
  const u = { id: id(), role: 'investor', name: 'Ada Obi', email: 'ada@b.test', phone: '08031112222', status: 'active', password_hash: 'x', created_at: t, updated_at: t }; await db('users').insert(u);
  await A.welcome(u, 'https://tafiki.com/#confirm=abc');
  const rows = await db('emails').where({ to_email: u.email }); const mail = rows.find((e) => e.status !== 'in_app'), app = rows.find((e) => e.status === 'in_app');
  assert.deepEqual(JSON.parse(mail.attach), [{ kind: 'doc', name: 'offer' }]); assert.match(mail.body_text, /Attached: the FOODCORE Mart Unit Offer/i); assert.match(mail.body_text, /2% food package/);
  assert.equal(app.attach, null); assert.ok(!/Attached: the FOODCORE Mart Unit Offer/i.test(app.body_text));
  const s = { id: id(), role: 'retailer', name: 'Shop Owner', shop: 'Bodija Mart', email: 'shop@b.test', phone: '08031113333', status: 'active', password_hash: 'x', created_at: t, updated_at: t }; await db('users').insert(s);
  await A.welcome(s, null); const sm = await db('emails').where({ to_email: s.email }).first(); assert.equal(sm.attach, null); assert.ok(!/Mart Unit Offer|investor/i.test(sm.body_text));
});
test('the attachments are the real PDFs', async () => {
  const { buildAttachments } = require('../src/lib/mailer'); const a = await buildAttachments([{ kind: 'doc', name: 'cme' }, { kind: 'doc', name: 'offer' }, { kind: 'doc', name: 'nope' }]);
  assert.deepEqual(a.map((x) => x.filename), ['FOODCORE-CME-Remuneration-Package.pdf', 'FOODCORE-Mart-Unit-Offer.pdf']);
  for (const x of a) { assert.equal(x.content.slice(0, 5).toString(), '%PDF-'); assert.ok(x.content.length > 500000 && x.content.length < 3000000); }
});
test('a CME gets both documents in a separate email, once, right after the welcome', async () => {
  const M = require('../src/lib/marketers');
  const m = { id: id(), name: 'Tolu Adeyemi', email: 'tolu@b.test', phone: '08030000000', code: 'ADEYEMIT', status: 'active', kyc_status: 'verified', email_verified: true, password_hash: 'x', created_at: t, updated_at: t }; await db('marketers').insert(m);
  await M.welcome(m, 'Open.', true);
  const mails = await db('emails').where({ to_email: m.email }).orderBy('created_at'); assert.deepEqual(mails.map((e) => e.subject).sort(), [M.PACK_SUBJECT, M.WELCOME_SUBJECT].sort());
  const p = mails.find((e) => e.subject === M.PACK_SUBJECT); assert.deepEqual(JSON.parse(p.attach), [{ kind: 'doc', name: 'cme' }, { kind: 'doc', name: 'offer' }]);
  assert.match(p.body_text, /3% on a first stake, 2% on every later stake/); assert.match(p.body_text, /share only the Mart Unit Offer with members/); assert.ok(!/investor/i.test(p.body_text));
  assert.equal(mails.find((e) => e.subject === M.WELCOME_SUBJECT).attach, null);
  assert.equal(await M.packEmail(m), false, 'never twice'); assert.equal((await db('emails').where({ to_email: m.email, subject: M.PACK_SUBJECT })).length, 1);
});
