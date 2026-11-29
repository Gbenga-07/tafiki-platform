// tafiki.com/testing: join, private link, own feedback only, screenshots, final survey; console sees everyone.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
let app, db, sup, st, tokA, tokB;
const PNG = 'data:image/png;base64,' + Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5f0000000049454e44ae426082', 'hex').toString('base64');
const T = (tok) => ({ 'X-Tester-Token': tok, 'X-Tafiki-Client': '1' });
before(async () => { ({ app, db } = await setup()); st = require('supertest')(app); await addAdmin('Super Admin', 'ops@tafiki.com'); sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' }); });
after(async () => { await db.destroy(); });
const join = (o) => st.post('/api/testing/join').set('X-Tafiki-Client', '1').send({ name: 'Ada Obi', email: 'ada@example.com', phone: '08031112222', city: 'Lagos', device: 'iPhone', interest: 'member', consent: true, ...o });

test('the page lists 20 processes and the group is open with no limit by default', async () => {
  const r = await st.get('/api/testing/info'); assert.equal(r.status, 200); assert.equal(r.body.tasks.length, 20); assert.equal(r.body.open, true); assert.equal(r.body.spots, 0); assert.equal(r.body.left, null);
  assert.ok(r.body.tasks.every((t) => t.key && t.title && t.steps.length && t.ask));
});
test('joining needs consent, emails a private link and returns only the tester’s own record', async () => {
  assert.equal((await join({ consent: false })).status, 400);
  const r = await join(); assert.equal(r.status, 201, JSON.stringify(r.body)); tokA = r.body.token; assert.ok(tokA.length >= 30);
  assert.equal(r.body.tester.name, 'Ada Obi'); assert.deepEqual(r.body.feedback, []);
  const e = await db('emails').where({ to_email: 'ada@example.com' }).where('subject', 'Thank you for your Tafiki feedback').first(); assert.ok(e); assert.match(e.body_text, /\/tester\?t=/); assert.match(e.body_text, /20 processes/);
  const t = await db('testers').first(); assert.notEqual(t.token_hash, tokA, 'only a hash of the token is stored');
  tokB = (await join({ name: 'Bayo Ade', email: 'bayo@example.com' })).body.token;
});
test('each tester reads and writes only their own feedback; screenshots stay private', async () => {
  assert.equal((await st.get('/api/testing/me')).status, 401);
  assert.equal((await st.get('/api/testing/me').set(T('not-a-real-token-at-all-xx'))).status, 401);
  let r = await st.put('/api/testing/me/feedback/signup').set(T(tokA)).send({ outcome: 'partly', ease: 3, notes: 'The phone field rejected my +44 number', shot: PNG }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.feedback[0].hasShot, true);
  assert.equal((await st.put('/api/testing/me/feedback/nope').set(T(tokA)).send({ outcome: 'worked' })).status, 400);
  assert.equal((await st.put('/api/testing/me/feedback/first').set(T(tokA)).send({ outcome: 'worked', shot: 'data:text/html;base64,AAAA' })).status, 400);
  await st.put('/api/testing/me/feedback/first').set(T(tokA)).send({ outcome: 'worked', ease: 5, notes: 'Clear' });
  await st.put('/api/testing/me/feedback/first').set(T(tokB)).send({ outcome: 'failed', ease: 1, notes: 'Bayo private note' });
  const a = (await st.get('/api/testing/me').set(T(tokA))).body; assert.equal(a.feedback.length, 2); assert.ok(!JSON.stringify(a).includes('Bayo'));
  const b = (await st.get('/api/testing/me').set(T(tokB))).body; assert.equal(b.feedback.length, 1); assert.ok(!JSON.stringify(b).includes('+44'));
  const img = await st.get('/api/testing/me/feedback/signup/shot?t=' + tokA); assert.equal(img.status, 200); assert.equal(img.type, 'image/png');
  assert.equal((await st.get('/api/testing/me/feedback/signup/shot?t=' + tokB)).status, 404, 'Bayo cannot open Ada’s screenshot');
  r = await st.put('/api/testing/me/feedback/signup').set(T(tokA)).send({ outcome: 'worked', ease: 4, notes: 'Fine now', shot: null }); assert.equal(r.body.feedback.find((f) => f.task === 'signup').hasShot, false);
});
test('the final survey is saved; joining again with the same email sends a new link and the old one stops working', async () => {
  const r = await st.put('/api/testing/me/overall').set(T(tokA)).send({ rating: 4, recommend: 9, liked: 'Ewaife', confusing: 'Fee', bugs: '', ideas: 'Dark mode', invest: 'yes' }); assert.equal(r.status, 200); assert.equal(r.body.overall.recommend, 9);
  const again = await join(); assert.equal(again.status, 200); assert.equal(again.body.already, true); assert.equal(again.body.token, undefined);
  assert.equal((await st.get('/api/testing/me').set(T(tokA))).status, 401, 'old link replaced');
  assert.equal((await st.post('/api/testing/link').set('X-Tafiki-Client', '1').send({ email: 'nobody@example.com' })).status, 200);
});
test('console sees every tester with progress and feedback; members cannot; limit and closing work', async () => {
  const r = await sup.get('/api/admin/testers'); assert.equal(r.status, 200); assert.equal(r.body.testers.length, 2);
  const b = r.body.testers.find((t) => t.email === 'bayo@example.com'); assert.equal(b.done, 1); assert.equal(b.issues, 1); assert.equal(b.of, 20); assert.equal(b.feedback[0].notes, 'Bayo private note');
  const a = r.body.testers.find((t) => t.email === 'ada@example.com'); assert.equal(a.overall.ideas, 'Dark mode'); assert.equal(a.avgEase, 4.5); assert.equal(a.phone, '08031112222');
  assert.equal((await st.get('/api/admin/testers')).status, 401);
  await sup.put('/api/admin/testers/settings').send({ spots: 2, notes: 'Test card: use the one on the checkout page' });
  assert.equal((await join({ email: 'cee@example.com', name: 'Cee Obi' })).status, 409);
  assert.equal((await st.get('/api/testing/me').set(T(tokB))).body.notes, 'Test card: use the one on the checkout page');
  await sup.post(`/api/admin/testers/${b.id}/remove`); assert.equal((await st.get('/api/testing/me').set(T(tokB))).status, 401, 'removed tester’s link stops');
  assert.equal((await join({ email: 'cee@example.com', name: 'Cee Obi' })).status, 201, 'a place opened up');
  await sup.put('/api/admin/testers/settings').send({ open: false, spots: 0 }); assert.equal((await join({ email: 'dee@example.com', name: 'Dee' })).status, 409);
  assert.equal((await sup.get(`/api/admin/testers/${a.id}/shot/signup`)).status, 404);
});

test('the one-page form: submit details and feedback together; resubmit with the link updates; same email without the link is refused', async () => {
  await sup.put('/api/admin/testers/settings').send({ open: true, spots: 0 });
  const form = { name: 'Efe Musa', email: 'efe@example.com', phone: '08035556666', city: 'Abuja', device: 'Android phone', interest: 'both', consent: true,
    feedback: [{ task: 'first', outcome: 'worked', ease: 5, notes: 'Lovely' }, { task: 'card', outcome: 'failed', ease: 2, notes: 'Checkout spun forever', shot: PNG }, { task: 'browse' }],
    overall: { rating: 4, recommend: 8, liked: 'Clean design', confusing: '', bugs: 'Checkout', ideas: '', invest: 'maybe' } };
  const p = (b, tok) => { const q = st.post('/api/testing/submit').set('X-Tafiki-Client', '1'); if (tok) q.set('X-Tester-Token', tok); return q.send(b); };
  assert.equal((await p({ ...form, feedback: [], overall: undefined })).status, 400, 'needs at least one answer');
  assert.equal((await p({ ...form, consent: false })).status, 400);
  const r = await p(form); assert.equal(r.status, 201, JSON.stringify(r.body)); const tok = r.body.token;
  assert.equal(r.body.feedback.length, 2, 'blank processes are not stored'); assert.equal(r.body.feedback.find((f) => f.task === 'card').hasShot, true); assert.equal(r.body.overall.recommend, 8);
  assert.ok(await db('emails').where({ to_email: 'efe@example.com', subject: 'Thank you for your Tafiki feedback' }).first());
  const again = await p({ ...form, feedback: [{ task: 'first', outcome: 'failed', notes: 'Overwritten by someone else' }] }); assert.equal(again.status, 409);
  assert.equal((await db('tester_feedback').join('testers', 'testers.id', 'tester_feedback.tester_id').where({ email: 'efe@example.com', task: 'first' }).first()).outcome, 'worked', 'not overwritten without the link');
  const fresh = (await db('emails').where({ to_email: 'efe@example.com', subject: 'Your Tafiki tester link' }).first()); assert.ok(fresh, 'a link to edit was emailed');
  const tok2 = /\/tester\?t=([\w-]+)/.exec(fresh.body_text)[1];
  const up = await p({ ...form, feedback: [{ task: 'card', outcome: 'worked', ease: 4, notes: 'Works now' }, { task: 'ewaife', outcome: 'partly', notes: 'Slow' }] }, tok2); assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal(up.body.feedback.length, 3); assert.equal(up.body.feedback.find((f) => f.task === 'card').outcome, 'worked'); assert.equal(up.body.feedback.find((f) => f.task === 'card').hasShot, true, 'screenshot kept when not resent');
  const c = (await sup.get('/api/admin/testers')).body; const efe = c.testers.find((t) => t.email === 'efe@example.com'); assert.equal(efe.done, 3); assert.equal(efe.overall.liked, 'Clean design'); assert.match(c.link, /\/tester$/);
  assert.equal((await st.get('/api/testing/me').set(T(tok))).status, 401, 'the first link was replaced when a new one was emailed');
});
