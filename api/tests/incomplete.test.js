// Console > Incomplete registrations: members and CMEs who never finished signing up can be listed and deleted by hand.
// Anyone who has bought, paid, holds money, has members or recruits, or finished both steps can never be deleted here.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
let app, db, sup, fin, ms, aud, pkgId;
const reg = (a, first, last, email, extra = {}) => a.post('/api/auth/register').send({ role: 'investor', firstName: first, lastName: last, email, phone: '0803' + Math.floor(1000000 + Math.random() * 8999999), password: 'Secret123', agreeTerms: true, ...extra });
const applyCme = async (first, last, email, extra = {}) => { const r = await agent(app).post('/api/marketers/auth/register').send({ firstName: first, lastName: last, email, phone: '0803' + Math.floor(1000000 + Math.random() * 8999999), password: 'Secret123', agreeTerms: true, ...extra }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.marketer.id; };
const uid = async (email) => (await db('users').where({ email }).first()).id;
before(async () => {
  ({ app, db } = await setup({ membershipFee: true, newTerms: true }));
  await addAdmin('Super Admin', 'ops@tafiki.com'); await addAdmin('Finance Officer', 'fin@tafiki.com'); await addAdmin('Member Services', 'ms@tafiki.com'); await addAdmin('Auditor', 'aud@tafiki.com');
  for (const [v, e] of [['sup', 'ops'], ['fin', 'fin'], ['ms', 'ms'], ['aud', 'aud']]) { const a = agent(app); await a.post('/api/admin/auth/login').send({ email: e + '@tafiki.com', password: 'Passw0rd!' }); ({ sup, fin, ms, aud } = { sup, fin, ms, aud, [v]: a }); }
  pkgId = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Bodija', area: 'Bodija market', city: 'Ibadan' })).body.package.id;
});
after(async () => { await db.destroy(); });

test('members: everyone who has not confirmed their email or verified their identity is listed, with what is missing', async () => {
  await reg(agent(app), 'Ada', 'Email', 'ada@example.com'); await db('users').where({ email: 'ada@example.com' }).update({ email_verified: false }); // email never confirmed
  await reg(agent(app), 'Ben', 'Started', 'ben@example.com'); await db('users').where({ email: 'ben@example.com' }).update({ email_verified: true, kyc_status: 'pending' });
  await db('kyc_checks').insert({ id: 'k-ben', user_id: await uid('ben@example.com'), job_id: 'j-ben', product: 'smile_link', status: 'pending' });
  // Smile ID could not pass this one: it is the only kind that needs a person
  await reg(agent(app), 'Fay', 'Failed', 'fay@example.com'); await db('users').where({ email: 'fay@example.com' }).update({ email_verified: true, kyc_status: 'pending' });
  await db('kyc_checks').insert({ id: 'k-fay', user_id: await uid('fay@example.com'), job_id: 'j-fay', product: 'smile_link', status: 'review', result_code: '1013', smile_text: 'Unable to validate ID - Result Not Found', completed_at: new Date() });
  await reg(agent(app), 'Nia', 'None', 'nia@example.com'); await db('users').where({ email: 'nia@example.com' }).update({ email_verified: true, kyc_status: 'pending' }); // never opened the check
  await reg(agent(app), 'Cy', 'Review', 'cy@example.com'); await db('users').where({ email: 'cy@example.com' }).update({ email_verified: true, kyc_status: 'review' });
  await reg(agent(app), 'Done', 'Member', 'done@example.com'); await db('users').where({ email: 'done@example.com' }).update({ email_verified: true, kyc_status: 'verified' });
  // registered yesterday, before this list existed: listed too
  await reg(agent(app), 'Old', 'Signup', 'old@example.com'); await db('users').where({ email: 'old@example.com' }).update({ created_at: new Date(Date.now() - 30 * 3600e3) });
  const l = await ms.get('/api/admin/incomplete/members'); assert.equal(l.status, 200);
  const by = Object.fromEntries(l.body.members.map((m) => [m.email, m]));
  assert.equal(by['ada@example.com'].label, 'Email not confirmed'); assert.equal(by['ben@example.com'].label, 'Identity check started, not finished');
  assert.equal(by['ben@example.com'].needsReview, undefined); assert.equal(by['nia@example.com'].label, 'Identity check not started'); assert.equal(by['nia@example.com'].needsReview, undefined);
  assert.equal(by['fay@example.com'].label, 'Smile ID could not verify them'); assert.equal(by['fay@example.com'].needsReview, true);
  assert.equal(by['cy@example.com'], undefined, 'an identity waiting for the team is not incomplete: it is in ID in Review'); assert.ok(by['old@example.com'], 'a registration from yesterday is listed');
  assert.equal((await ms.post('/api/admin/incomplete/members/' + (await uid('cy@example.com')) + '/delete')).status, 409, 'and cannot be deleted here');
  assert.equal(by['done@example.com'], undefined, 'a member who finished both steps is not listed');
  assert.ok(l.body.members.every((m) => m.canDelete && m.registeredAt));
  assert.equal((await aud.get('/api/admin/incomplete/members')).status, 200, 'every admin can see the list');
});

test('members: deleting removes the account for good, with photo, ID checks, codes and sessions; the email can sign up again', async () => {
  const id = await uid('ada@example.com'); await db('user_photos').insert({ user_id: id, mime: 'image/jpeg', data: 'x', created_at: new Date() }).catch(() => {});
  assert.equal((await aud.post('/api/admin/incomplete/members/' + id + '/delete')).status, 403, 'an auditor cannot delete');
  const d = await ms.post('/api/admin/incomplete/members/' + id + '/delete'); assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(await db('users').where({ id }).first(), undefined); assert.equal((await db('user_photos').where({ user_id: id })).length, 0);
  assert.equal((await db('sessions').where({ actor_id: id })).length, 0); assert.equal((await db('codes').where({ subject_id: id })).length, 0);
  const log = await db('activity_log').where({ action: 'member.incomplete_deleted' }).first(); assert.ok(log, 'the delete is in the activity log');
  assert.equal((await reg(agent(app), 'Ada', 'Email', 'ada@example.com')).status, 201, 'the same email can register again');
  assert.equal((await ms.post('/api/admin/incomplete/members/' + id + '/delete')).status, 404);
});

test('members: never deleted here once they finished registering, chose units, paid, or referred someone', async () => {
  const done = await uid('done@example.com'); const r1 = await ms.post('/api/admin/incomplete/members/' + done + '/delete');
  assert.equal(r1.status, 409); assert.match(r1.body.error, /finished registering/);
  // an unverified member who already chose units
  const a = agent(app); await reg(a, 'Uche', 'Units', 'uche@example.com'); const u = await uid('uche@example.com');
  await db('holdings').insert({ id: 'h-uche', ref: 'FC-9001', user_id: u, package_id: pkgId, units: 2, status: 'unpaid', created_at: new Date() }).catch(async () => {
    await db('users').where({ id: u }).update({ email_verified: true, kyc_status: 'verified' }); await a.post('/api/auth/login').send({ email: 'uche@example.com', password: 'Secret123' });
    const me = (await a.get('/api/me')).body; await a.post('/api/holdings').send({ packageId: pkgId, units: 2, signedName: (me.user || me).name, agree: true });
    await db('users').where({ id: u }).update({ kyc_status: 'pending' }); });
  const l = (await ms.get('/api/admin/incomplete/members')).body.members.find((m) => m.id === u);
  assert.equal(l.canDelete, false); assert.match(l.blockedBy.join(' '), /units/);
  const r2 = await ms.post('/api/admin/incomplete/members/' + u + '/delete'); assert.equal(r2.status, 409); assert.ok(await db('users').where({ id: u }).first(), 'still there');
  // someone who joined through an incomplete member's link
  const ref = await db('users').where({ email: 'ben@example.com' }).first();
  await reg(agent(app), 'Kid', 'Referred', 'kid@example.com'); await db('users').where({ email: 'kid@example.com' }).update({ referred_by: ref.id });
  const r3 = await ms.post('/api/admin/incomplete/members/' + ref.id + '/delete'); assert.equal(r3.status, 409); assert.match(r3.body.error, /joined through their link/);
});

test('CMEs: applications with email or identity not done are listed and can be deleted; approved or finished ones never', async () => {
  const e = await applyCme('Emma', 'Noemail', 'emma@cme.test'); await db('marketers').where({ id: e }).update({ email_verified: false }); // email not confirmed
  const s = await applyCme('Sam', 'Started', 'sam@cme.test'); await db('marketers').where({ id: s }).update({ email_verified: true, kyc_status: 'pending' });
  const f = await applyCme('Fin', 'Ished', 'fin@cme.test'); await db('marketers').where({ id: f }).update({ email_verified: true, kyc_status: 'verified' }); // awaiting review, not incomplete
  const ok = await applyCme('Act', 'Ive', 'act@cme.test'); await ms.post('/api/admin/marketers/' + ok + '/approve');
  const l = (await ms.get('/api/admin/incomplete/cmes')).body.cmes; const by = Object.fromEntries(l.map((m) => [m.email, m]));
  assert.equal(by['emma@cme.test'].label, 'Email not confirmed'); assert.equal(by['sam@cme.test'].label, 'Identity check started, not finished');
  assert.equal(by['fin@cme.test'], undefined, 'a finished application waiting for approval is not listed'); assert.equal(by['act@cme.test'], undefined, 'an approved CME is not listed');
  await db('marketer_kyc_checks').insert({ id: 'k-emma', marketer_id: e, job_id: 'j1', id_type: 'NIN_V2', status: 'pending', created_at: new Date() }).catch(() => {});
  const d = await ms.post('/api/admin/incomplete/cmes/' + e + '/delete'); assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(await db('marketers').where({ id: e }).first(), undefined); assert.equal((await db('marketer_kyc_checks').where({ marketer_id: e })).length, 0);
  assert.ok(await db('activity_log').where({ action: 'marketer.incomplete_deleted' }).first());
  assert.equal((await ms.post('/api/admin/incomplete/cmes/' + ok + '/delete')).status, 409, 'an approved CME cannot be deleted here');
  assert.equal((await ms.post('/api/admin/incomplete/cmes/' + f + '/delete')).status, 409, 'a finished application cannot be deleted here');
  // a CME application with a member who already joined through their link
  await reg(agent(app), 'Via', 'Sam', 'via@example.com'); await db('users').where({ email: 'via@example.com' }).update({ marketer_id: s });
  const r = await ms.post('/api/admin/incomplete/cmes/' + s + '/delete'); assert.equal(r.status, 409); assert.match(r.body.error, /Members joined/);
  assert.equal((await agent(app).post('/api/marketers/auth/register').send({ firstName: 'Emma', lastName: 'Noemail', email: 'emma@cme.test', phone: '08039990001', password: 'Secret123', agreeTerms: true })).status, 201, 'the email can apply again');
});

test('CME welcome email: sent once to every confirmed and verified CME, including one whose identity was confirmed before their email', async () => {
  const M = require('../src/lib/marketers');
  // a CME the team opened without the welcome email going out (e.g. before this catch-up existed)
  const a = await applyCme('Wale', 'Welcome', 'wale@cme.test'); await db('marketers').where({ id: a }).update({ email_verified: true, kyc_status: 'verified', status: 'active' });
  let m = await db('marketers').where({ id: a }).first(); assert.equal(await M.hadWelcome(m), false);
  await M.welcome(m, 'Your account is open.', false); assert.equal(await M.hadWelcome(m), true);
  const mail = await db('emails').where({ to_email: 'wale@cme.test', subject: M.WELCOME_SUBJECT }).first();
  assert.match(mail.body_text, /\/cme\/join\/\?r=/, 'the welcome email carries the recruitment link too');
  assert.match(mail.body_text, /opens officially for members on Monday 4 January 2027/); assert.match(mail.body_text, /start your marketing activities now/);
  assert.match(mail.body_text, /FOODCORE Mart Units become available to buy from Monday 4 January 2027/);
  // after the opening day the note is left out
  process.env.CME_MEMBERS_OPEN = '2020-01-01'; await M.welcome({ ...m, email: 'after@cme.test' }, 'Open.', false); delete process.env.CME_MEMBERS_OPEN;
  assert.ok(!/opens officially/.test((await db('emails').where({ to_email: 'after@cme.test' }).first()).body_text));
  // identity verified while the email was still unconfirmed: confirming the email opens the account and welcomes them
  const b = await applyCme('Bisi', 'Later', 'bisi@cme.test'); await db('marketers').where({ id: b }).update({ email_verified: false, kyc_status: 'verified' });
  await agent(app).post('/api/marketers/auth/verify-email/send').send({ email: 'bisi@cme.test' });
  const link = (await db('emails').where({ to_email: 'bisi@cme.test' }).orderBy('created_at', 'desc')).map((e) => /#confirm\?t=([A-Za-z0-9_-]+)/.exec(e.body_text)).find(Boolean);
  assert.ok(link, 'a confirmation link was emailed');
  assert.equal((await agent(app).post('/api/marketers/auth/confirm-email').send({ token: link[1] })).status, 200);
  m = await db('marketers').where({ id: b }).first(); assert.equal(m.status, 'active'); assert.equal(await M.hadWelcome(m), true);
  assert.equal((await db('emails').where({ to_email: 'bisi@cme.test', subject: M.WELCOME_SUBJECT })).length, 1, 'exactly one welcome email');
});

test('a CME who got the old welcome (no 4 January note) is still due the new one, once', async () => {
  const M = require('../src/lib/marketers'); const k = db;
  const m = { email: 'oldwelcome@example.com', name: 'Old Welcome', code: 'OLDW' };
  await k('emails').insert({ id: require('crypto').randomUUID(), to_email: m.email, subject: M.WELCOME_SUBJECT, status: 'sent', category: 'account', body_text: 'Welcome to the Tafiki marketing team. Your account is open.', created_at: new Date() });
  assert.equal(await M.hadWelcome(m), false, 'the old welcome does not count before the opening day');
  await k('emails').insert({ id: require('crypto').randomUUID(), to_email: m.email, subject: M.WELCOME_SUBJECT, status: 'sent', category: 'account', body_text: 'What comes next: Tafiki opens officially for members on Monday 4 January 2027.', created_at: new Date() });
  assert.equal(await M.hadWelcome(m), true, 'the new welcome counts');
});

test('"What next?" email for approved CMEs: the opening note, links, the call line; once; none after the opening day', async () => {
  const M = require('../src/lib/marketers');
  const a = await applyCme('Ade', 'Approved', 'ade.approved@cme.test'); await db('marketers').where({ id: a }).update({ email_verified: true, kyc_status: 'verified', status: 'active' });
  const m = await db('marketers').where({ id: a }).first();
  assert.equal(await M.hadWhatNext(m), false); assert.equal(await M.whatNext(m), true); assert.equal(await M.hadWhatNext(m), true);
  const e = await db('emails').where({ to_email: m.email, subject: 'What next?' }).first(); assert.ok(e, 'subject is "What next?"');
  assert.match(e.body_text, /opens officially for members on Monday 4 January 2027/); assert.match(e.body_text, /start your marketing activities now/);
  assert.match(e.body_text, /Expect a call from one of our team members/); assert.match(e.body_text, /\/cme\/join\/\?r=/);
  // the welcome email for a CME approved before the day carries the same call line, whoever approved them
  await M.welcome({ ...m, email: 'new.cme@cme.test' }, 'Open.', false);
  assert.match((await db('emails').where({ to_email: 'new.cme@cme.test' }).first()).body_text, /Expect a call from one of our team members/);
  // after the opening day: no "What next?", and the welcome is the original one
  process.env.CME_MEMBERS_OPEN = '2020-01-01';
  assert.equal(await M.whatNext({ ...m, email: 'late@cme.test' }), false);
  await M.welcome({ ...m, email: 'late2@cme.test' }, 'Open.', false); delete process.env.CME_MEMBERS_OPEN;
  assert.equal((await db('emails').where({ to_email: 'late@cme.test' })).length, 0);
  const w = (await db('emails').where({ to_email: 'late2@cme.test' }).first()).body_text; assert.ok(!/opens officially|Expect a call/.test(w)); assert.match(w, /Share your link with people who want to co-own/);
});

test('members: a Smile ID pass verifies at once, with no manual check: they leave the incomplete list by themselves', async () => {
  await reg(agent(app), 'Sola', 'Passes', 'sola@example.com'); const id = await uid('sola@example.com');
  await db('users').where({ id }).update({ email_verified: true, kyc_status: 'pending' });
  await db('kyc_checks').insert({ id: 'k-sola', user_id: id, job_id: 'j-sola', product: 'smile_link', status: 'pending' });
  const { handleResult } = require('../src/lib/kyc');
  await handleResult({ PartnerParams: { job_id: 'j-sola', user_id: id }, ResultCode: '1210', ResultText: 'Enroll User', IDType: 'NIN_V2', FullName: 'SOLA PASSES', Actions: { Verify_ID_Number: 'Verified' }, SmileJobID: 's-1' });
  assert.equal((await db('users').where({ id }).first()).kyc_status, 'verified');
  const l = (await ms.get('/api/admin/incomplete/members')).body.members; assert.ok(!l.some((m) => m.id === id), 'not on the incomplete list');
  const seen = (await ms.get('/api/admin/users?role=investor')).body.users.find((u) => u.id === id); assert.equal(seen.kycStatus, 'verified');
});
