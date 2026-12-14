// Stress test of the CME bank-account identity check (Smile ID Enhanced KYC through the Smile Link).
// A bank-account result has no selfie: it passes by itself only when Smile ID approves the account AND the name on the
// account matches the name the CME applied with. Every other shape goes to the team. Duplicates and races change nothing.
const { test, before, after } = require('node:test'); const assert = require('node:assert');
const smile = require('smile-identity-core');
const { setup, addAdmin, agent } = require('./helpers');
let app, db, kyc, ms; const old = { ...process.env }; const keys = ['SMILE_PARTNER_ID', 'SMILE_API_KEY', 'SMILE_LINK_URL', 'IDENTITY_CHECKS', 'SMILE_API', 'CME_ID_CHECK', 'CME_BANK_VERIFY', 'CME_AUTO_APPROVE'];
let n = 0;
const signed = (b) => { const s = new smile.Signature('9663', 'k').generate_signature(); return agent(app).raw.post('/webhooks/smileid').send({ ...b, signature: s.signature, timestamp: s.timestamp }); };
const settle = () => new Promise((r) => setTimeout(r, 250));
const apply = async (first, last) => { const email = `bank${++n}@example.com`; const a = agent(app);
  const r = await a.post('/api/marketers/auth/register').send({ firstName: first, lastName: last, email, phone: '0803777' + String(1000 + n), password: 'Secret123', agreeTerms: true }); assert.equal(r.status, 201, JSON.stringify(r.body));
  const st = await a.post('/api/marketers/me/kyc/start').send({}); assert.equal(st.status, 200, JSON.stringify(st.body)); return { a, id: r.body.marketer.id, email, job: st.body.jobId }; };
const me = async (c) => (await c.a.get('/api/marketers/me')).body.marketer;
const mails = async (c, re) => (await db('emails').where({ to_email: c.email }).select('subject')).filter((x) => re.test(x.subject)).length;
before(async () => { ({ app, db } = await setup()); kyc = require('../src/lib/kyc');
  Object.assign(process.env, { SMILE_PARTNER_ID: '9663', SMILE_API_KEY: 'k', SMILE_LINK_URL: 'https://links.usesmileid.com/9663/abc', IDENTITY_CHECKS: 'on', SMILE_API: '', CME_ID_CHECK: '', CME_BANK_VERIFY: '', CME_AUTO_APPROVE: '' });
  let k = 0; kyc.setLinkImpl(async (path) => (path ? { id_types: [] } : { link: 'https://links.usesmileid.com/9663/own-' + (++k) }));
  await addAdmin('Member Services', 'ms-bank@example.com'); ms = agent(app); await ms.post('/api/admin/auth/login').send({ email: 'ms-bank@example.com', password: 'Passw0rd!' }); });
after(async () => { for (const k of keys) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } kyc.setLinkImpl(null); await db.destroy(); });

test('approved by Smile ID and the name on the account matches: verified, approved and emailed, in every shape Smile ID sends', async () => {
  const shapes = [
    (c) => ({ PartnerParams: { job_id: 'smile-a', user_id: c.id }, ResultCode: '1012', ResultText: 'ID Number Validated', IDType: 'BANK_ACCOUNT', FullName: 'EYIOLAWI GBENGA PETER', SmileJobID: '0000100', Actions: { Verify_ID_Number: 'Verified', Return_Personal_Info: 'Returned' } }),
    (c) => ({ PartnerParams: { job_id: c.job, user_id: c.id }, ResultCode: '1012', IDType: 'BANK_ACCOUNT', FirstName: 'Gbenga', LastName: 'Eyiolawi', OtherName: 'Not Available' }), // names in parts, our own job id
    (c) => ({ partner_params: { job_id: 'smile-c', user_id: c.id }, result_code: '1012', id_type: 'BANK_ACCOUNT', full_name: 'Eyiolawi, Gbenga' }), // lower-case names
    (c) => ({ partner_params: { job_id: 'smile-d', user_id: c.id }, status: 'clear', id_info: { id_type: 'BANK_ACCOUNT', full_name: 'OLUGBENGA EYIOLAWI' } }), // the newer status word, name nested, a longer first name
    (c) => ({ PartnerParams: { job_id: 'smile-e', user_id: c.id }, ResultCode: '1020', IDType: 'bank_account', FullName: '  gbenga   eyiolawi  ' }), // an exact-match code, odd case and spacing
  ];
  for (const [i, shape] of shapes.entries()) {
    const c = await apply('Gbenga', 'Eyiolawi'); assert.equal((await signed(shape(c))).status, 200); await settle();
    const m = await me(c); assert.equal(m.idCheck, 'verified', 'shape ' + i); assert.equal(m.status, 'active', 'shape ' + i + ' is approved at once');
    assert.equal(await mails(c, /You are now a Tafiki Company Marketing Executive/), 1, 'shape ' + i + ': one welcome email');
    const chk = await db('marketer_kyc_checks').where({ marketer_id: c.id }).first(); assert.equal(chk.status, 'verified'); assert.equal(chk.id_type, 'BANK_ACCOUNT'); assert.match(chk.result_text, /at least two names match the account/);
  }
});

test('approved, but the name is different, missing or unusable: it goes to the team, and nobody is approved', async () => {
  const cases = [['a different person', { FullName: 'ADEYEMI TOLULOPE' }, /does not match/], ['only the surname matches', { FullName: 'EYIOLAWI FOLASADE' }, /does not match/],
    ['no name came back', {}, /no account name/], ['a placeholder name', { FullName: 'Not Available' }, /no account name/], ['a name of one word', { FullName: 'EYIOLAWI' }, /does not match/]];
  for (const [what, extra, why] of cases) {
    const c = await apply('Gbenga', 'Eyiolawi'); await signed({ PartnerParams: { job_id: 'x-' + what, user_id: c.id }, ResultCode: '1012', IDType: 'BANK_ACCOUNT', ...extra }); await settle();
    const m = await me(c); assert.equal(m.idCheck, 'review', what); assert.equal(m.status, 'pending', what);
    assert.match((await db('marketer_kyc_checks').where({ marketer_id: c.id }).first()).result_text, why, what); assert.equal(await mails(c, /You are now|identity is verified/), 0, what);
  }
});

test('not approved by Smile ID: a matching name does not rescue it', async () => {
  for (const body of [{ ResultCode: '1013', ResultText: 'Invalid ID' }, { ResultCode: '1015', ResultText: 'Database unavailable' }, { ResultCode: '1022', ResultText: 'No Match' }, { status: 'block' }, { status: 'attention' }, {}]) {
    const c = await apply('Gbenga', 'Eyiolawi'); await signed({ PartnerParams: { job_id: 'n-' + JSON.stringify(body), user_id: c.id }, IDType: 'BANK_ACCOUNT', FullName: 'GBENGA EYIOLAWI', ...body }); await settle();
    const m = await me(c); assert.equal(m.idCheck, 'review', JSON.stringify(body)); assert.equal(m.status, 'pending');
  }
});

test('forged and stray callbacks change nothing', async () => {
  const c = await apply('Gbenga', 'Eyiolawi'); const good = { PartnerParams: { job_id: c.job, user_id: c.id }, ResultCode: '1012', IDType: 'BANK_ACCOUNT', FullName: 'GBENGA EYIOLAWI' };
  assert.equal((await agent(app).raw.post('/webhooks/smileid').send(good)).status, 401, 'no signature');
  assert.equal((await agent(app).raw.post('/webhooks/smileid').send({ ...good, signature: 'abc', timestamp: new Date().toISOString() })).status, 401, 'a wrong signature');
  await signed({ PartnerParams: { job_id: 'nobody-job', user_id: 'nobody' }, ResultCode: '1012', IDType: 'BANK_ACCOUNT', FullName: 'GBENGA EYIOLAWI' }); await settle();
  let m = await me(c); assert.equal(m.idCheck, 'pending'); assert.equal(m.status, 'pending');
  await signed(good); await settle(); m = await me(c); assert.equal(m.idCheck, 'verified'); assert.equal(m.status, 'active');
});

test('the same result arriving many times, at once and later, is counted once', async () => {
  const c = await apply('Gbenga', 'Eyiolawi'); const good = { PartnerParams: { job_id: c.job, user_id: c.id }, ResultCode: '1012', IDType: 'BANK_ACCOUNT', FullName: 'GBENGA EYIOLAWI', SmileJobID: '0000777' };
  const rs = await Promise.all(Array.from({ length: 12 }, () => signed(good))); assert.ok(rs.every((r) => r.status === 200)); await settle(); await settle();
  for (let i = 0; i < 5; i++) await signed(good); await settle();
  // a late doubtful result for the same person never takes the pass back
  await signed({ PartnerParams: { job_id: c.job, user_id: c.id }, ResultCode: '1013', IDType: 'BANK_ACCOUNT' }); await settle();
  const m = await me(c); assert.equal(m.idCheck, 'verified'); assert.equal(m.status, 'active');
  assert.equal(await mails(c, /You are now a Tafiki Company Marketing Executive/), 1, 'one welcome email, however many callbacks');
  assert.equal(Number((await db('marketer_kyc_checks').where({ marketer_id: c.id }).count({ n: '*' }).first()).n), 1);
  assert.equal(Number((await db('activity').where({ action: 'marketer.approve', target_id: c.id }).count({ n: '*' }).first().catch(() => ({ n: 1 }))).n), 1);
});

test('a doubtful result first, then a pass: the same check turns verified. Two people verifying at once do not mix', async () => {
  const c = await apply('Gbenga', 'Eyiolawi');
  await signed({ PartnerParams: { job_id: 'r1', user_id: c.id }, ResultCode: '1012', IDType: 'BANK_ACCOUNT', FullName: 'SOMEONE ELSE' }); await settle(); assert.equal((await me(c)).idCheck, 'review');
  await signed({ PartnerParams: { job_id: 'r1', user_id: c.id }, ResultCode: '1012', IDType: 'BANK_ACCOUNT', FullName: 'GBENGA EYIOLAWI' }); await settle();
  let m = await me(c); assert.equal(m.idCheck, 'verified'); assert.equal(m.status, 'active');
  const people = await Promise.all([apply('Amina', 'Bello'), apply('Chidi', 'Okeke'), apply('Tunde', 'Bakare'), apply('Ngozi', 'Eze')]);
  const names = ['BELLO AMINA', 'OKEKE CHIDI', 'WRONG PERSON', 'EZE NGOZI C'];
  await Promise.all(people.map((p, i) => signed({ PartnerParams: { job_id: 'p' + i, user_id: p.id }, ResultCode: '1012', IDType: 'BANK_ACCOUNT', FullName: names[i] }))); await settle(); await settle();
  const got = []; for (const p of people) { const x = await me(p); got.push(x.idCheck + ':' + x.status); }
  assert.deepEqual(got, ['verified:active', 'verified:active', 'review:pending', 'verified:active']);
});

test('settings: CME_BANK_VERIFY=off sends every bank-account check to the team; CME_AUTO_APPROVE=off verifies without approving; the team can still confirm', async () => {
  process.env.CME_BANK_VERIFY = 'off'; let c = await apply('Gbenga', 'Eyiolawi');
  await signed({ PartnerParams: { job_id: 's1', user_id: c.id }, ResultCode: '1012', IDType: 'BANK_ACCOUNT', FullName: 'GBENGA EYIOLAWI' }); await settle();
  let m = await me(c); assert.equal(m.idCheck, 'review'); assert.equal(m.status, 'pending');
  const v = await ms.post('/api/admin/marketers/' + c.id + '/verify-id'); assert.equal(v.body.marketer.idCheck, 'verified'); assert.equal(v.body.marketer.status, 'active');
  process.env.CME_BANK_VERIFY = ''; process.env.CME_AUTO_APPROVE = 'off'; c = await apply('Gbenga', 'Eyiolawi');
  await signed({ PartnerParams: { job_id: 's2', user_id: c.id }, ResultCode: '1012', IDType: 'BANK_ACCOUNT', FullName: 'GBENGA EYIOLAWI' }); await settle();
  m = await me(c); assert.equal(m.idCheck, 'verified'); assert.equal(m.status, 'pending'); assert.equal(await mails(c, /identity is verified/), 1);
  process.env.CME_AUTO_APPROVE = '';
});

test('the NIN check is unchanged: a pass verifies with no name needed, and a phone-number check still never verifies by itself', async () => {
  let c = await apply('Gbenga', 'Eyiolawi'); await signed({ PartnerParams: { job_id: 'nin1', user_id: c.id }, ResultCode: '1012', IDType: 'NIN_V2' }); await settle();
  let m = await me(c); assert.equal(m.idCheck, 'verified'); assert.equal(m.status, 'active');
  c = await apply('Gbenga', 'Eyiolawi'); await signed({ PartnerParams: { job_id: 'ph1', user_id: c.id }, ResultCode: '1012', IDType: 'PHONE_NUMBER', FullName: 'GBENGA EYIOLAWI' }); await settle();
  m = await me(c); assert.equal(m.idCheck, 'review'); assert.equal(m.status, 'pending');
});

test('a real case: applied as "Favour Promise", the account is in the name "Amenaghawon Favour Oghogho": held for the team, each side told why', async () => {
  const c = await apply('Favour', 'Promise');
  // exactly what the Smile ID dashboard showed: job type 5, Smile ID's own job id, approved 1012, ID type BANK_ACCOUNT
  assert.equal((await signed({ PartnerParams: { job_id: '1000000036', user_id: c.id, job_type: 5 }, ResultCode: '1012', ResultText: 'ID Number Validated', IDType: 'BANK_ACCOUNT', FullName: 'Amenaghawon Favour Oghogho', FirstName: 'Favour', LastName: 'Amenaghawon', OtherName: 'Oghogho', Country: 'NG', SmileJobID: '1000000036', Source: 'Smile Links - 2.0.0', Actions: { Verify_ID_Number: 'Verified', Return_Personal_Info: 'Returned' } })).status, 200); await settle();
  const m = await me(c); assert.equal(m.idCheck, 'review'); assert.equal(m.status, 'pending'); assert.equal(m.idWhy, 'name'); // her screen says the name differs
  const told = await db('emails').where({ to_email: c.email, subject: 'We could not match your name to that bank account' }); assert.equal(told.length, 1, 'she is emailed the reason'); assert.ok(!/Amenaghawon/.test(told[0].body_text + told[0].body_html)); assert.match(told[0].body_text, /Favour Promise/);
  assert.ok(!JSON.stringify(m).includes('Amenaghawon'), 'the name on the account is never sent to the CME screen');
  assert.deepEqual((await c.a.get('/api/marketers/me/id-status')).body, { idCheck: 'review', status: 'pending' });
  const row = (await ms.get('/api/admin/marketers')).body.marketers.find((x) => x.id === c.id); // the team sees the reason in the console list
  assert.equal(row.idInfo.why, 'name'); assert.equal(row.idInfo.idType, 'BANK_ACCOUNT'); assert.match(row.idInfo.text, /name on it \(Amenaghawon Favour Oghogho\) does not match Favour Promise/);
  assert.match((await ms.get('/api/admin/marketers/' + c.id)).body.marketer.idInfo.text, /does not match Favour Promise/);
  // the team is satisfied (say, Promise is a name she goes by) and confirms: verified, approved, one welcome email
  assert.equal((await ms.post('/api/admin/marketers/' + c.id + '/verify-id').send({ note: 'Spoke with her; Promise is her middle name' })).status, 200);
  assert.deepEqual((await c.a.get('/api/marketers/me/id-status')).body, { idCheck: 'verified', status: 'active' });
  const after = await me(c); assert.equal(after.idWhy, undefined); assert.equal(await mails(c, /You are now a Tafiki Company Marketing Executive/), 1);
  assert.equal((await agent(app).get('/api/marketers/me/id-status')).status, 401); // only for the signed-in CME
});

test('the rule: at least two of the names we hold are among the official names', () => {
  const yes = [['Gbenga Eyiolawi', 'EYIOLAWI GBENGA PETER'], ['Gbenga Peter Eyiolawi', 'Eyiolawi Gbenga'], ['Favour Oghogho Promise', 'Amenaghawon Favour Oghogho'], ['Gbenga Eyiolawi', 'Olugbenga Eyiolawi'], ['Chief Tunde Bakare', 'BAKARE, Tunde'], ['Adé Òkáfor', 'OKAFOR ADE JOHN'], ["Chidi O'Neil", 'ONEIL CHIDI']];
  const no = [['Favour Promise', 'Amenaghawon Favour Oghogho'], ['Favour Promise', 'Favour'], ['Favour', 'Favour Promise'], ['Ade Ade', 'Ade Bello'], ['Gbenga Olugbenga', 'Olugbenga Musa'], ['Bola Ahmed', 'TINUBU BOLA'], ['Favour Promise', ''], ['', 'Favour Promise'], ['Mr Dr', 'Mr Dr']];
  for (const [a, b] of yes) assert.equal(kyc.sameName(a, b), true, a + ' / ' + b); for (const [a, b] of no) assert.equal(kyc.sameName(a, b), false, a + ' / ' + b);
});

test('members too: a bank-account result verifies a member when two names match, and goes to the team when they do not', async () => {
  const join = async (first, last, email) => { const a = agent(app); const r = await a.post('/api/auth/register').send({ role: 'investor', firstName: first, lastName: last, email, phone: '0805444' + String(1000 + (++n)), password: 'Secret123', agreeTerms: true }); assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await a.post('/api/me/kyc/start').send({ product: 'biometric_kyc', idType: 'NIN' })).status, 200); return { a, id: r.body.user.id, email }; };
  const bank = (id, name) => signed({ PartnerParams: { job_id: 'smile-m' + (++n), user_id: id, job_type: 5 }, ResultCode: '1012', ResultText: 'ID Number Validated', IDType: 'BANK_ACCOUNT', ...(name ? { FullName: name } : {}), SmileJobID: '10000' + n });
  const st = async (id) => (await db('users').where({ id }).first()).kyc_status; const verifiedMails = async (email) => (await db('emails').where({ to_email: email }).select('subject')).filter((x) => /account is verified/.test(x.subject)).length;
  const ada = await join('Ada', 'Nwosu', 'ada.bank@example.com'); await Promise.all([bank(ada.id, 'NWOSU ADA CHIOMA'), bank(ada.id, 'NWOSU ADA CHIOMA')]); await settle();
  assert.equal(await st(ada.id), 'verified'); assert.equal(await verifiedMails(ada.email), 1, 'one email though the result came twice');
  assert.match((await db('kyc_checks').where({ user_id: ada.id }).first()).result_text, /at least two names match the account/);
  const bola = await join('Bola', 'Ahmed', 'bola.bank@example.com'); await bank(bola.id, 'TINUBU BOLA'); await settle();
  assert.notEqual(await st(bola.id), 'verified'); const chk = await db('kyc_checks').where({ user_id: bola.id }).first(); assert.equal(chk.status, 'review'); assert.match(chk.result_text, /name on it \(TINUBU BOLA\) does not match Bola Ahmed/);
  const mine = (await bola.a.get('/api/me/kyc')).body.checks[0]; assert.equal(mine.why, 'name'); assert.ok(!JSON.stringify(mine).includes('TINUBU'), 'the name on the account is never sent to the member');
  const told = await db('emails').where({ to_email: bola.email, subject: 'We could not match your name to that bank account' }); assert.equal(told.length, 1); assert.ok(!/TINUBU/.test(told[0].body_text + told[0].body_html), 'nor put in the email'); assert.match(told[0].body_text, /fewer than two of your names/); assert.match(told[0].body_text, /NIN and a selfie/);
  await bank(bola.id, 'TINUBU BOLA'); await settle(); assert.equal((await db('emails').where({ to_email: bola.email, subject: 'We could not match your name to that bank account' })).length, 1, 'told once');
  assert.equal((await ms.get('/api/admin/kyc?status=review')).body.checks.some((x) => x.userId === bola.id || (x.user && x.user.id === bola.id) || x.user_id === bola.id || JSON.stringify(x).includes(bola.id)), true, 'the team sees it to review');
  const cy = await join('Chi', 'Obi', 'chi.bank@example.com'); await bank(cy.id, ''); await settle(); assert.notEqual(await st(cy.id), 'verified'); // no name came back
  process.env.MEMBER_BANK_VERIFY = 'off'; const dan = await join('Dan', 'Musa', 'dan.bank@example.com'); await bank(dan.id, 'MUSA DAN'); await settle(); delete process.env.MEMBER_BANK_VERIFY;
  assert.notEqual(await st(dan.id), 'verified', 'switched off: every member bank-account check goes to the team');
});
