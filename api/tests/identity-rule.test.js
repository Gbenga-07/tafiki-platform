// Who is verified automatically (the owner's rule, Dec 2026): ID NUMBER + SELFIE + NAMES.
// Smile ID must approve a check that includes a selfie, and at least two of the names we hold must be on the ID.
// A bank account alone never verifies. When the names do not match, the person is told why and an admin can verify them by hand.
// The same rule for CMEs and members. Duplicates, races and forgeries change nothing.
const { test, before, after } = require('node:test'); const assert = require('node:assert');
const smile = require('smile-identity-core');
const { setup, addAdmin, agent } = require('./helpers');
let app, db, kyc, ms; const old = { ...process.env }; const keys = ['SMILE_PARTNER_ID', 'SMILE_API_KEY', 'SMILE_LINK_URL', 'SMILE_LINK_ID_TYPES', 'IDENTITY_CHECKS', 'SMILE_API', 'CME_ID_CHECK', 'CME_AUTO_APPROVE', 'ID_NAME_MATCH'];
let n = 0; const asked = [];
const signed = (b) => { const s = new smile.Signature('9663', 'k').generate_signature(); return agent(app).raw.post('/webhooks/smileid').send({ ...b, signature: s.signature, timestamp: s.timestamp }); };
const settle = () => new Promise((r) => setTimeout(r, 250));
// what Smile ID sends for a NIN + selfie check (Biometric KYC) it approves
const nin = (id, name, extra = {}) => ({ PartnerParams: { job_id: 'smile-' + (++n), user_id: id, job_type: 1 }, ResultCode: '1210', ResultText: 'Enroll User', IDType: 'NIN_V2', ...(name ? { FullName: name } : {}), SmileJobID: '10000' + n, ConfidenceValue: '99.9', Actions: { Verify_ID_Number: 'Verified', Selfie_To_ID_Authority_Compare: 'Completed', Return_Personal_Info: 'Returned', Liveness_Check: 'Passed' }, ...extra });
const bank = (id, name) => ({ PartnerParams: { job_id: '1000000036', user_id: id, job_type: 5 }, ResultCode: '1012', ResultText: 'ID Number Validated', IDType: 'BANK_ACCOUNT', FullName: name, SmileJobID: '1000000036', Actions: { Verify_ID_Number: 'Verified', Return_Personal_Info: 'Returned' } });
const apply = async (first, last) => { const email = `rule${++n}@example.com`; const a = agent(app);
  const r = await a.post('/api/marketers/auth/register').send({ firstName: first, lastName: last, email, phone: '0803777' + String(1000 + n), password: 'Secret123', agreeTerms: true }); assert.equal(r.status, 201, JSON.stringify(r.body));
  const st = await a.post('/api/marketers/me/kyc/start').send({}); assert.equal(st.status, 200, JSON.stringify(st.body)); return { a, id: r.body.marketer.id, email, job: st.body.jobId, name: first + ' ' + last }; };
const join = async (first, last) => { const email = `rulem${++n}@example.com`; const a = agent(app); const r = await a.post('/api/auth/register').send({ role: 'investor', firstName: first, lastName: last, email, phone: '0805444' + String(1000 + n), password: 'Secret123', agreeTerms: true }); assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await a.post('/api/me/kyc/start').send({ product: 'biometric_kyc', idType: 'NIN' })).status, 200); return { a, id: r.body.user.id, email, name: first + ' ' + last }; };
const me = async (c) => (await c.a.get('/api/marketers/me')).body.marketer;
const kst = async (id) => (await db('users').where({ id }).first()).kyc_status;
const mails = async (c, re) => (await db('emails').where({ to_email: c.email }).select('subject', 'body_text', 'body_html')).filter((x) => re.test(x.subject));
const WELCOME = /You are now a Tafiki Company Marketing Executive/, NAMES = /We could not match your name to your ID/, SELFIE = /Please verify with your NIN or bank account/, VERIFIED = /account is verified/;
before(async () => { ({ app, db } = await setup()); kyc = require('../src/lib/kyc');
  Object.assign(process.env, { SMILE_PARTNER_ID: '9663', SMILE_API_KEY: 'k', SMILE_LINK_URL: 'https://links.usesmileid.com/9663/abc', IDENTITY_CHECKS: 'on', SMILE_API: '', CME_ID_CHECK: '', CME_AUTO_APPROVE: '', ID_NAME_MATCH: '', SMILE_LINK_ID_TYPES: 'NIN_V2:biometric_kyc,BANK_ACCOUNT:enhanced_kyc' });
  let k = 0; kyc.setLinkImpl(async (path, body) => { if (path) return { id_types: [{ country: 'NG', id_type: 'BANK_ACCOUNT', verification_method: 'enhanced_kyc' }, { country: 'NG', id_type: 'NIN_V2', verification_method: 'biometric_kyc' }] }; asked.push(body); return { link: 'https://links.usesmileid.com/9663/own-' + (++k) }; });
  await addAdmin('Member Services', 'ms-rule@example.com'); ms = agent(app); await ms.post('/api/admin/auth/login').send({ email: 'ms-rule@example.com', password: 'Passw0rd!' }); });
after(async () => { for (const k of keys) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } kyc.setLinkImpl(null); await db.destroy(); });

test('the names rule: at least two of the names we hold are among the names on the ID', () => {
  const yes = [['Gbenga Eyiolawi', 'EYIOLAWI GBENGA PETER'], ['Gbenga Peter Eyiolawi', 'Eyiolawi Gbenga'], ['Favour Oghogho Promise', 'Amenaghawon Favour Oghogho'], ['Gbenga Eyiolawi', 'Olugbenga Eyiolawi'], ['Chief Tunde Bakare', 'BAKARE, Tunde'], ['Adé Òkáfor', 'OKAFOR ADE JOHN'], ["Chidi O'Neil", 'ONEIL CHIDI']];
  const no = [['Favour Promise', 'Amenaghawon Favour Oghogho'], ['Favour Promise', 'Favour'], ['Favour', 'Favour Promise'], ['Ade Ade', 'Ade Bello'], ['Gbenga Olugbenga', 'Olugbenga Musa'], ['Bola Ahmed', 'TINUBU BOLA'], ['Favour Promise', ''], ['', 'Favour Promise'], ['Mr Dr', 'Mr Dr']];
  for (const [a, b] of yes) assert.equal(kyc.sameName(a, b), true, a + ' / ' + b); for (const [a, b] of no) assert.equal(kyc.sameName(a, b), false, a + ' / ' + b);
});

test('the Smile ID page offers NIN with a selfie or a bank account; a phone number is never offered', async () => {
  const c = await apply('Tolu', 'Ade'); const sent = asked[asked.length - 1];
  assert.deepEqual(sent.id_types.map((i) => i.id_type + ':' + i.verification_method), ['NIN_V2:biometric_kyc', 'BANK_ACCOUNT:enhanced_kyc']); assert.equal(sent.user_id, c.id);
  process.env.SMILE_LINK_ID_TYPES = 'link'; await apply('Tolu', 'Bee'); // "use the portal link's own list": both of its options
  assert.deepEqual(asked[asked.length - 1].id_types.map((i) => i.id_type).sort(), ['BANK_ACCOUNT', 'NIN_V2']);
  process.env.SMILE_LINK_ID_TYPES = 'NIN_V2:biometric_kyc,PHONE_NUMBER:enhanced_kyc'; await apply('Tolu', 'Cee');
  assert.deepEqual(asked[asked.length - 1].id_types.map((i) => i.id_type), ['NIN_V2'], 'a phone number is left out'); process.env.SMILE_LINK_ID_TYPES = 'NIN_V2:biometric_kyc,BANK_ACCOUNT:enhanced_kyc';
});

test('CME: number + selfie approved and two names match, in every shape Smile ID sends: verified, approved, one welcome email', async () => {
  const shapes = [
    (c) => nin(c.id, 'EYIOLAWI GBENGA PETER'),
    (c) => ({ ...nin(c.id, ''), PartnerParams: { job_id: c.job, user_id: c.id }, FirstName: 'Gbenga', LastName: 'Eyiolawi', OtherName: 'Not Available' }), // names in parts, our own job id
    (c) => ({ partner_params: { job_id: 'smile-c' + (++n), user_id: c.id }, result_code: '1210', id_type: 'NIN_V2', full_name: 'Eyiolawi, Gbenga' }), // lower-case names
    (c) => ({ partner_params: { job_id: 'smile-d' + (++n), user_id: c.id }, status: 'clear', id_info: { id_type: 'NIN_V2', full_name: 'OLUGBENGA EYIOLAWI' } }), // the newer status word, name nested, a longer first name
    (c) => nin(c.id, '  gbenga   eyiolawi  ', { ResultCode: '0810' }), // another approved code, odd case and spacing
  ];
  for (const [i, shape] of shapes.entries()) { const c = await apply('Gbenga', 'Eyiolawi'); assert.equal((await signed(shape(c))).status, 200); await settle();
    const m = await me(c); assert.equal(m.idCheck, 'verified', 'shape ' + i); assert.equal(m.status, 'active', 'shape ' + i); assert.equal((await mails(c, WELCOME)).length, 1, 'shape ' + i);
    const chk = await db('marketer_kyc_checks').where({ marketer_id: c.id }).first(); assert.equal(chk.status, 'verified'); assert.match(chk.result_text, /ID number, selfie and at least two names match/); }
});

test('CME: number + selfie approved but fewer than two names match: held, told why on screen and by email once, never shown the name on the ID', async () => {
  const c = await apply('Favour', 'Promise'); await Promise.all([signed(nin(c.id, 'Amenaghawon Favour Oghogho')), signed(nin(c.id, 'Amenaghawon Favour Oghogho'))]); await settle();
  const m = await me(c); assert.equal(m.idCheck, 'review'); assert.equal(m.status, 'pending'); assert.equal(m.idWhy, 'name'); assert.ok(!JSON.stringify(m).includes('Amenaghawon'));
  const told = await mails(c, NAMES); assert.equal(told.length, 1); assert.ok(!/Amenaghawon/.test(told[0].body_text + told[0].body_html)); assert.match(told[0].body_text, /fewer than two of your names/); assert.match(told[0].body_text, /Favour Promise/);
  assert.equal((await mails(c, WELCOME)).length, 0);
  // the team sees Smile ID's note with the name, beside the CME, and in the CME's own page in the console
  const row = (await ms.get('/api/admin/marketers')).body.marketers.find((x) => x.id === c.id); assert.equal(row.idInfo.why, 'name'); assert.match(row.idInfo.text, /name on the ID \(Amenaghawon Favour Oghogho\) does not match Favour Promise/);
  assert.match((await ms.get('/api/admin/marketers/' + c.id)).body.marketer.idInfo.text, /does not match Favour Promise/);
  // "if the names do not match, an admin can verify": Confirm ID verifies, approves and emails
  assert.equal((await ms.post('/api/admin/marketers/' + c.id + '/verify-id').send({ note: 'Spoke with her; Promise is a name she goes by' })).status, 200);
  const ids = (await c.a.get('/api/marketers/me/id-status')).body; assert.equal(ids.idCheck, 'verified'); assert.equal(ids.status, 'active'); assert.equal(ids.at, (await me(c)).idAt, 'the page compares this stamp to know a new result has arrived'); const after = await me(c); assert.equal(after.idWhy, undefined); assert.equal((await mails(c, WELCOME)).length, 1);
  assert.equal((await agent(app).get('/api/marketers/me/id-status')).status, 401);
});

test('CME: a bank account Smile ID approves verifies when two names match the account; a wrong name goes to the team; then NIN and selfie verify', async () => {
  const g = await apply('Gbenga', 'Eyiolawi'); assert.equal((await signed(bank(g.id, 'EYIOLAWI GBENGA PETER'))).status, 200); await settle();
  let gm = await me(g); assert.equal(gm.idCheck, 'verified'); assert.equal(gm.status, 'active', 'approved at once, like a NIN pass'); assert.equal((await mails(g, WELCOME)).length, 1);
  assert.match((await db('marketer_kyc_checks').where({ marketer_id: g.id }).first()).result_text, /Bank account approved by Smile ID and at least two names match/);
  const c = await apply('Gbenga', 'Eyiolawi'); await signed(bank(c.id, 'ADEBAYO TUNDE')); await settle();
  let m = await me(c); assert.equal(m.idCheck, 'review'); assert.equal(m.status, 'pending'); assert.equal(m.idWhy, 'name');
  const told = await mails(c, NAMES); assert.equal(told.length, 1); assert.match(told[0].body_text, /bank account/); assert.ok(!/ADEBAYO/.test(told[0].body_text), 'the name on the account is never emailed');
  assert.match((await db('marketer_kyc_checks').where({ marketer_id: c.id }).first()).result_text, /name on the account \(ADEBAYO TUNDE\) does not match/);
  const at1 = (await c.a.get('/api/marketers/me/id-status')).body.at; assert.ok(at1); await new Promise((r) => setTimeout(r, 1100));
  const again = await c.a.post('/api/marketers/me/kyc/start').send({}); assert.equal(again.status, 200); await signed(nin(c.id, 'SOMEBODY ELSE')); await settle();
  const mid = (await c.a.get('/api/marketers/me/id-status')).body; assert.equal(mid.idCheck, 'review'); assert.notEqual(mid.at, at1, 'a second result that is also a review still changes the stamp'); assert.equal((await me(c)).idWhy, 'name');
  assert.equal((await mails(c, NAMES)).length, 1, 'told once about names');
  await c.a.post('/api/marketers/me/kyc/start').send({}); assert.equal((await signed(nin(c.id, 'Eyiolawi Gbenga'))).status, 200); await settle();
  m = await me(c); assert.equal(m.idCheck, 'verified'); assert.equal(m.status, 'active'); assert.equal((await mails(c, WELCOME)).length, 1);
  const p = await apply('Ada', 'Phone'); await signed({ ...nin(p.id, 'PHONE ADA'), IDType: 'PHONE_NUMBER', ResultCode: '1012', ResultText: 'ID Number Validated' }); await settle(); assert.equal((await me(p)).idCheck, 'review'); assert.equal((await me(p)).idWhy, 'noselfie'); // a phone number never verifies
  assert.equal((await mails(p, SELFIE)).length, 1);
});

test('edges: no name sent back, number not verified, not approved, names switched off', async () => {
  const a = await apply('Kemi', 'Bello'); await signed(nin(a.id, '')); await settle(); assert.equal((await me(a)).idCheck, 'verified'); // Smile ID approved number + selfie but sent no name: verified, and the note says so
  assert.match((await db('marketer_kyc_checks').where({ marketer_id: a.id }).first()).result_text, /sent no name to compare/);
  const b = await apply('Kemi', 'Cole'); await signed(nin(b.id, 'COLE KEMI', { Actions: { Verify_ID_Number: 'Not Verified', Selfie_To_ID_Authority_Compare: 'Completed' } })); await settle(); assert.equal((await me(b)).idCheck, 'review'); // the number itself did not verify
  const c = await apply('Kemi', 'Dada'); await signed(nin(c.id, 'DADA KEMI', { ResultCode: '1016', ResultText: 'Machine Judgement - FAIL' })); await settle(); const mc = await me(c); assert.equal(mc.idCheck, 'review'); assert.equal(mc.status, 'pending');
  assert.equal((await mails(c, NAMES)).length + (await mails(c, SELFIE)).length, 0, 'a plain doubt sends neither of the two reason emails');
  process.env.ID_NAME_MATCH = 'off'; const d = await apply('Favour', 'Promise'); await signed(nin(d.id, 'Amenaghawon Favour Oghogho')); await settle(); process.env.ID_NAME_MATCH = '';
  assert.equal((await me(d)).idCheck, 'verified', 'with names switched off, number + selfie is enough');
});

test('forged, repeated and racing results', async () => {
  const c = await apply('Musa', 'Garba');
  assert.equal((await agent(app).raw.post('/webhooks/smileid').send({ ...nin(c.id, 'GARBA MUSA'), signature: 'forged', timestamp: new Date().toISOString() })).status, 401); await settle(); assert.equal((await me(c)).idCheck, 'pending');
  const rs = await Promise.all(Array.from({ length: 8 }, () => signed(nin(c.id, 'GARBA MUSA')))); rs.forEach((r) => assert.equal(r.status, 200)); await settle();
  assert.equal((await me(c)).status, 'active'); assert.equal((await mails(c, WELCOME)).length, 1, 'eight copies at once: one welcome email');
  await signed(nin(c.id, 'SOMEONE ELSE ENTIRELY')); await settle(); assert.equal((await me(c)).idCheck, 'verified', 'a later doubtful result never takes back a pass'); assert.equal((await mails(c, NAMES)).length, 0);
  const d = await apply('Sade', 'Okoro'), e = await apply('Sade', 'Okoye'); // a doubt first, then a pass; two people at once do not mix
  await signed(nin(d.id, 'OKORO SADE', { ResultCode: '1016' })); await settle(); assert.equal((await me(d)).idCheck, 'review');
  await Promise.all([signed(nin(d.id, 'OKORO SADE')), signed(nin(e.id, 'OKOYE SADE'))]); await settle(); assert.equal((await me(d)).idCheck, 'verified'); assert.equal((await me(e)).idCheck, 'verified');
  process.env.CME_AUTO_APPROVE = 'off'; const f = await apply('Uche', 'Eze'); await signed(nin(f.id, 'EZE UCHE')); await settle(); process.env.CME_AUTO_APPROVE = '';
  const mf = await me(f); assert.equal(mf.idCheck, 'verified'); assert.equal(mf.status, 'pending', 'auto-approval off: verified, still waits for the team');
});

test('members follow the same rule, and an admin can verify a member whose names do not match', async () => {
  const ada = await join('Ada', 'Nwosu'); await Promise.all([signed(nin(ada.id, 'NWOSU ADA CHIOMA')), signed(nin(ada.id, 'NWOSU ADA CHIOMA'))]); await settle();
  assert.equal(await kst(ada.id), 'verified'); assert.equal((await mails(ada, VERIFIED)).length, 1); assert.match((await db('kyc_checks').where({ user_id: ada.id }).first()).result_text, /ID number, selfie and at least two names match/);
  // fewer than two names: held, told on screen (why) and by email once; the name on the ID is not sent to the member
  const fav = await join('Favour', 'Promise'); await signed(nin(fav.id, 'Amenaghawon Favour Oghogho')); await settle(); await signed(nin(fav.id, 'Amenaghawon Favour Oghogho')); await settle();
  assert.notEqual(await kst(fav.id), 'verified'); const mine = (await fav.a.get('/api/me/kyc')).body.checks[0]; assert.equal(mine.status, 'review'); assert.equal(mine.why, 'name'); assert.ok(!JSON.stringify(mine).includes('Amenaghawon'));
  const told = await mails(fav, NAMES); assert.equal(told.length, 1); assert.ok(!/Amenaghawon/.test(told[0].body_text + told[0].body_html)); assert.match(told[0].body_text, /Favour Promise/);
  const seen = (await ms.get('/api/admin/kyc?status=review')).body.checks.find((x) => x.user_id === fav.id); assert.match(seen.result_text, /name on the ID \(Amenaghawon Favour Oghogho\) does not match Favour Promise/); // the team sees the name and the reason
  assert.equal((await ms.patch('/api/admin/users/' + fav.id).send({ kycStatus: 'verified' })).status, 200); await settle(); // the admin approves
  assert.equal(await kst(fav.id), 'verified'); assert.equal((await mails(fav, VERIFIED)).length, 1, 'verified by the admin, and emailed');
  // a bank account Smile ID approves, with two names matching: verified; with another name: the team checks it
  const ben = await join('Ben', 'Okafor'); await signed(bank(ben.id, 'OKAFOR BEN')); await settle(); assert.equal(await kst(ben.id), 'verified'); assert.equal((await mails(ben, VERIFIED)).length, 1);
  const bo = await join('Bola', 'Ige'); await signed(bank(bo.id, 'SOMEONE ELSE')); await settle(); assert.notEqual(await kst(bo.id), 'verified');
  assert.equal((await bo.a.get('/api/me/kyc')).body.checks[0].why, 'name'); assert.equal((await mails(bo, NAMES)).length, 1);
  const cy = await join('Chi', 'Obi'); await signed(nin(cy.id, '')); await settle(); assert.equal(await kst(cy.id), 'verified'); // approved with no name sent back
});

test('the console always shows why someone is not verified: Smile ID\'s own reason, and Tafiki\'s note when our rule held it', async () => {
  // a CME whose names do not match: Smile ID approved, Tafiki held it
  const c = await apply('Kola', 'Adisa'); await signed(nin(c.id, 'OKON EMEKA')); await settle();
  const ck = await db('marketer_kyc_checks').where({ marketer_id: c.id }).orderBy('created_at', 'desc').first();
  assert.equal(ck.smile_text, 'Enroll User', "Smile ID's own words are kept"); assert.match(ck.result_text, /does not match/, "Tafiki's note is kept apart");
  // a member Smile ID turned down
  const m = await join('Tade', 'Ogun'); await signed({ ...nin(m.id, 'TADE OGUN'), ResultCode: '1022', ResultText: 'No Face Match', Actions: { Selfie_To_ID_Authority_Compare: 'Failed' } }); await settle();
  assert.notEqual(await kst(m.id), 'verified');
  // someone who never took the check
  const n2 = await join('Never', 'Started');
  const admin = ms;
  const users = (await admin.get('/api/admin/users?role=investor')).body.users;
  const um = users.find((u) => u.id === m.id), un = users.find((u) => u.id === n2.id);
  assert.equal(um.idReason.smile, 'No Face Match'); assert.equal(um.idReason.code, '1022');
  assert.match(un.idReason.said, /Has not taken the Smile ID check yet|Started the Smile ID check/);
  assert.ok(!users.filter((u) => u.kycStatus === 'verified').some((u) => u.idReason), 'verified members carry no reason');
  const cm = (await admin.get('/api/admin/marketers')).body.marketers.find((x) => x.id === c.id);
  assert.equal(cm.idReason.smile, 'Enroll User'); assert.match(cm.idReason.ours, /does not match/);
  const det = (await admin.get('/api/admin/marketers/' + c.id)).body.marketer; assert.equal(det.idInfo.smile, 'Enroll User');
});

test('console "Re-run check" asks Smile ID for the latest and never invents a result', async () => {
  const m = await join('Rerun', 'Member');
  let r = await ms.post('/api/admin/users/' + m.id + '/kyc/refresh').send({}); assert.equal(r.status, 200); assert.ok(['none', 'pending'].includes(r.body.state), r.body.state); assert.match(r.body.message, /has not taken the Smile ID check yet|still working on this check/);
  await signed(nin(m.id, 'RERUN MEMBER')); await settle();
  r = await ms.post('/api/admin/users/' + m.id + '/kyc/refresh').send({}); assert.equal(r.body.state, 'final'); assert.match(r.body.message, /final result on .*takes the check again/);
  const before = await db('kyc_checks').where({ user_id: m.id }).count({ n: '*' }).first();
  r = await ms.post('/api/admin/users/' + m.id + '/kyc/refresh').send({}); const after = await db('kyc_checks').where({ user_id: m.id }).count({ n: '*' }).first();
  assert.equal(Number(after.n), Number(before.n), 'no check is created or changed');
  assert.equal((await ms.post('/api/admin/users/nope/kyc/refresh').send({})).status, 404);
});

// ---- Approved by the Tafiki team: the same email as an automatic pass, saying Tafiki approved it, and straight into the account ----
const linkIn = (mail) => { const x = /#confirm\?t=([A-Za-z0-9_-]+)/.exec(mail.body_html); return x && x[1]; };
test('a member approved by hand gets the verified email, marked Approved by Tafiki, and its button signs them in even if their email was never confirmed', async () => {
  const u = await join('Ngozi', 'Bello'); await signed(nin(u.id, 'SOMEBODY ELSE')); await settle(); assert.notEqual(await kst(u.id), 'verified');
  await db('users').where({ id: u.id }).update({ email_verified: false });
  const raw = agent(app, { confirm: false }); assert.equal((await raw.post('/api/auth/login').send({ email: u.email, password: 'Secret123' })).status, 403, 'cannot sign in yet');
  assert.equal((await ms.patch('/api/admin/users/' + u.id).send({ kycStatus: 'verified' })).status, 200); await settle();
  const [mail, ...more] = await mails(u, VERIFIED); assert.equal(more.length, 0, 'one email'); assert.match(mail.subject, /^Your Tafiki account is verified/); assert.match(mail.body_text, /Approved by[:\s]+Tafiki/i); assert.ok(!/Smile ID/.test(mail.body_text));
  assert.ok(!(await db('users').where({ id: u.id }).first()).email_verified, 'the address is confirmed by using the link, not by the approval');
  const t = linkIn(mail); assert.ok(t, 'the button signs them in'); const c = await raw.post('/api/auth/confirm-email').send({ token: t }); assert.equal(c.status, 200, JSON.stringify(c.body)); assert.equal(c.body.user.kycStatus, 'verified'); assert.equal(c.body.user.kycBy, 'team');
  assert.equal((await raw.post('/api/auth/login').send({ email: u.email, password: 'Secret123' })).status, 200, 'and with their password from then on');
  assert.equal((await raw.post('/api/auth/confirm-email').send({ token: t })).status, 400, 'the link works once');
  // already confirmed: the ordinary button, no sign-in link
  const v = await join('Musa', 'Garba'); await db('users').where({ id: v.id }).update({ email_verified: true }); await ms.patch('/api/admin/users/' + v.id).send({ kycStatus: 'verified' }); await settle();
  const [m2] = await mails(v, VERIFIED); assert.match(m2.body_text, /Approved by[:\s]+Tafiki/i); assert.equal(linkIn(m2), null);
  // an automatic pass is still credited to Smile ID, also when an admin saves other details later
  const w = await join('Ada', 'Eze'); await signed(nin(w.id, 'EZE ADA')); await settle(); await ms.patch('/api/admin/users/' + w.id).send({ kycStatus: 'verified', city: 'Enugu' });
  const row = await db('users').where({ id: w.id }).first(); assert.equal(row.kyc_by, 'smile'); assert.match((await mails(w, VERIFIED))[0].body_text, /Smile ID \(automatic\)/); assert.equal((await mails(w, VERIFIED)).length, 1);
});
test('a CME approved by hand is told Tafiki approved them, never Smile ID; with an unconfirmed email the button opens the portal', async () => {
  const c = await apply('Kemi', 'Lawal'); await db('marketers').where({ id: c.id }).update({ email_verified: true }); assert.equal((await ms.post('/api/admin/marketers/' + c.id + '/verify-id')).body.marketer.idBy, 'team'); await settle();
  const [w] = await mails(c, WELCOME); assert.match(w.body_text, /Tafiki has approved your identity and your account is open/); assert.ok(!/Smile ID has confirmed/.test(w.body_text)); assert.equal((await me(c)).status, 'active');
  const d = await apply('Dayo', 'Peters'); await db('marketers').where({ id: d.id }).update({ email_verified: false }); await ms.post('/api/admin/marketers/' + d.id + '/verify-id'); await settle();
  const [v] = await mails(d, /^Your identity is verified$/); assert.match(v.body_text, /Approved by[:\s]+Tafiki/i); const raw = agent(app, { confirm: false }); const t = linkIn(v); assert.ok(t);
  const r = await raw.post('/api/marketers/auth/confirm-email').send({ token: t }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.marketer.status, 'active'); assert.equal(r.body.marketer.idBy, 'team');
  assert.match((await mails(d, WELCOME))[0].body_text, /Tafiki has approved your identity/); assert.equal((await raw.post('/api/marketers/auth/login').send({ email: d.email, password: 'Secret123' })).status, 200);
});
test('people verified before this are credited correctly by the update', async () => {
  const a = await join('Old', 'Smile'); await signed(nin(a.id, 'OLD SMILE')); const b = await join('Old', 'Team'); await ms.patch('/api/admin/users/' + b.id).send({ kycStatus: 'verified' }); await settle();
  const c = await apply('Old', 'Hand'); await ms.post('/api/admin/marketers/' + c.id + '/verify-id'); const d = await apply('Old', 'Auto'); await signed(nin(d.id, 'OLD AUTO')); await settle();
  await db('users').update({ kyc_by: null }); await db('marketers').update({ kyc_by: null }); await require('../migrations/048_kyc_by').up(db);
  const of = async (t, id) => (await db(t).where({ id }).first()).kyc_by; assert.equal(await of('users', a.id), 'smile'); assert.equal(await of('users', b.id), 'team'); assert.equal(await of('marketers', c.id), 'team'); assert.equal(await of('marketers', d.id), 'smile');
});
