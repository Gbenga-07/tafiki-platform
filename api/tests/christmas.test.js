// The Christmas greeting reaches everyone with an open, confirmed account once, in the right words.
const { test, before, after } = require('node:test'); const assert = require('node:assert'); const { setup } = require('./helpers');
let db; const id = () => require('crypto').randomUUID(), t = new Date(); before(async () => { ({ db } = await setup()); }); after(async () => { await db.destroy(); });
test('one greeting each, once, and verified or not; nobody closed or suspended', async () => {
  const X = require('../src/lib/christmas'); const U = (o) => ({ id: id(), role: 'investor', phone: '0803' + Math.floor(Math.random() * 1e7), status: 'active', email_verified: true, password_hash: 'x', created_at: t, updated_at: t, ...o });
  await db('users').insert(U({ name: 'Ada Obi', email: 'ada@xm.test' })); await db('users').insert(U({ name: 'Bola Ade', email: 'bola@xm.test', role: 'retailer', shop: 'Bodija Mart' }));
  await db('users').insert(U({ name: 'Not Yet', email: 'notyet@xm.test', email_verified: false })); await db('users').insert(U({ name: 'Gone', email: 'gone@xm.test', status: 'closed' })); await db('users').insert(U({ name: 'Held', email: 'held@xm.test', status: 'suspended' }));
  const C = (o) => ({ id: id(), phone: '08030000000', status: 'active', kyc_status: 'verified', email_verified: true, password_hash: 'x', created_at: t, updated_at: t, ...o });
  await db('marketers').insert(C({ name: 'Tolu Adeyemi', email: 'tolu@xm.test', code: 'ADEYEMIT' })); await db('marketers').insert(C({ name: 'Ada Obi', email: 'ADA@xm.test', code: 'OBIA' }));
  await db('admins').insert({ id: id(), name: 'Gbenga E', email: 'boss@xm.test', role: 'Super Admin', password_hash: 'x', status: 'active', created_at: t });
  const { list, unverified } = await X.people(); const mine = list.filter((p) => /@xm\.test$/i.test(p.email));
  assert.deepEqual(mine.map((p) => p.kind + ':' + p.name).sort(), ['cme:Tolu Adeyemi', 'mart:Bola Ade', 'member:Ada Obi', 'member:Not Yet', 'team:Gbenga E']); assert.ok(unverified >= 1); assert.ok(list.some((p) => p.kind === 'team'), 'the admin gets it too');
  for (const p of list) await X.send(p);
  const mails = await db('emails').where({ subject: X.SUBJECT }); assert.equal(mails.length, list.length);
  for (const m of mails) { assert.match(m.body_html, /email-logo-xmas\.png/); assert.match(m.body_html, /mail\/xmas\.gif/); assert.match(m.body_text, /Merry Christmas/); assert.match(m.body_text, /Monday 4 January 2027/); assert.match(m.body_text, /BE READY FOR 4 JANUARY/); assert.ok(!/internal alert/.test(m.body_html)); assert.equal(m.attach, null); }
  const by = (e) => mails.find((m) => m.to_email === e).body_text; assert.match(by('notyet@xm.test'), /Confirm your email address/); assert.match(by('notyet@xm.test'), /Verify your identity/); assert.ok(!/Confirm your email address|Verify your identity/.test(by('tolu@xm.test')), 'nothing they have already done');
  assert.ok(!/investor/i.test(mails.find((m) => m.to_email === 'bola@xm.test').body_html));
  assert.equal((await X.people()).list.length, 0, 'never twice');
  const more = (await X.people([{ name: 'Ada', email: 'Ada@XM.test' }, { name: '', email: 'friend@xm.test' }])).list; assert.deepEqual(more.map((p) => p.kind + ':' + p.email), ['friend:friend@xm.test'], 'added people, unless they already have it');
  await X.send(more[0]); assert.match((await db('emails').where({ to_email: 'friend@xm.test' }).first()).body_text, /Hello there,[\s\S]*Thank you for standing with us/); assert.equal((await X.people([{ name: '', email: 'friend@xm.test' }])).list.length, 0);
});
test('other emails keep their usual logo and closing', () => { const h = require('../src/lib/mailer').layout({ category: 'account', subject: 'Welcome', name: 'Ada' }); assert.match(h, /email-logo-light\.png/); assert.match(h, /Kind regards,/); assert.ok(!/xmas/.test(h)); });
test('dark mode: every word on the green sits in the Gmail layers, and no picture does', () => { const h = require('../src/lib/mailer').layout({ category: 'receipts', subject: 'Payment received', name: 'Ada' }); assert.match(h, /u \+ \.tk-b \.tk-s\{background:#000;mix-blend-mode:screen\}/); assert.match(h, /<body class="tk-b"/); const layers = h.match(/<div class="tk-s">[\s\S]*?<\/div><\/div>/g); assert.ok(layers.length >= 5); for (const l of layers) assert.ok(!/<img/.test(l)); });
test('a test copy does not use up the greeting', async () => { const X = require('../src/lib/christmas'); await X.test('friend2@xm.test'); assert.equal((await X.people([{ name: '', email: 'friend2@xm.test' }])).list.filter((p) => p.email === 'friend2@xm.test').length, 1); });
