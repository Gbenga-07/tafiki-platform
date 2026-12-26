// HOB, the AI Head of Business: its tools read real data, a mart is set up only after a Super Admin confirms,
// the pause switch stops everything, and the daily brief goes to the team once a day.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
const hob = require('../src/lib/hob');
let app, db, sup, ops, me;
const reply = (text) => ({ ok: true, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] }) });
const toolCall = (name, input) => ({ ok: true, json: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't' + Math.random(), name, input }] }) });
// the model asks for one tool, then answers
const script = (name, input, text = 'Done.') => { const calls = []; hob.setFetch(async (url, o) => { const b = JSON.parse(o.body); calls.push(b); return calls.length === 1 ? toolCall(name, input) : reply(text); }); return calls; };
const BODIJA = { name: 'Mart Bodija', area: 'Bodija market junction', city: 'Ibadan', state: 'Oyo', type: 'partner', notes: 'Attendant: Kemi' };
before(async () => {
  ({ app, db } = await setup({ newTerms: true }));
  await addAdmin('Super Admin', 'ceo@tafiki.com'); sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ceo@tafiki.com', password: 'Passw0rd!' });
  await addAdmin('Operations Manager', 'ops@tafiki.com'); ops = agent(app); await ops.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  me = await db('admins').where({ email: 'ceo@tafiki.com' }).first();
  await sup.post('/api/admin/packages').send({ name: 'FOODCORE Mart Ikotun', area: 'Ikotun', city: 'Lagos', announce: false });
  await agent(app).post('/api/auth/register').send({ role: 'investor', firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '08031234567', password: 'Secret123', agreeTerms: true });
});
after(async () => { await db.destroy(); delete process.env.ANTHROPIC_API_KEY; });

test('every HOB tool runs on real data; the mart tool refuses missing details and anyone but a Super Admin', async () => {
  const args = { get_package: { name: 'Ikotun' }, find_member: { query: 'Ada' }, list_pending: { type: 'payments' }, search_emails: { query: 'Welcome' }, prepare_mart_setup: { name: 'Mart Test', area: 'Test junction', city: 'Ibadan', state: 'Oyo' } };
  for (const t of hob.TOOLS(me)) { const out = await t.run(db, args[t.name] || {}); assert.ok(out && !out.error, t.name + ' ' + JSON.stringify(out)); }
  await db('hob_actions').del();
  const prep = hob.TOOLS(me).find((t) => t.name === 'prepare_mart_setup');
  assert.match((await prep.run(db, { name: 'Mart X', city: 'Ibadan' })).error, /Details missing: area, state/);
  assert.match((await prep.run(db, { ...BODIJA, name: 'Foodcore Ikotun' })).error, /already has a package/);
  const opsAdmin = await db('admins').where({ email: 'ops@tafiki.com' }).first();
  assert.match((await hob.TOOLS(opsAdmin).find((t) => t.name === 'prepare_mart_setup').run(db, BODIJA)).error, /Only a Super Admin/);
  const rules = await hob.TOOLS(me).find((t) => t.name === 'business_rules').run(db, {});
  assert.equal(rules.unitsPerMart, 50); assert.equal(rules.bulkSupplyDiscountCap, '5%'); assert.equal(rules.cme.firstStakeCommission, '3%'); assert.deepEqual(rules.martTargets, { 2027: 25, 2028: 100, 2029: 250 });
  assert.equal(await db('hob_actions').count({ n: '*' }).first().then((x) => Number(x.n)), 0, 'refused details are not stored');
});

test('without a key HOB says how to switch it on; console sign-in is required', async () => {
  assert.match((await sup.post('/api/admin/hob/ask').send({ messages: [{ role: 'user', content: 'hi' }] })).body.text, /ANTHROPIC_API_KEY/);
  assert.equal((await agent(app).post('/api/admin/hob/ask').send({ messages: [] })).status, 401);
  assert.equal((await agent(app).get('/api/admin/hob/status')).status, 401);
});

test('a mart is prepared by HOB and created only when a Super Admin confirms', async () => {
  process.env.ANTHROPIC_API_KEY = 'test';
  const calls = script('prepare_mart_setup', BODIJA, 'Check the card and tap Confirm.');
  const emailsBefore = Number((await db('emails').count({ n: '*' }).first()).n);
  const r = await sup.post('/api/admin/hob/ask').send({ messages: [{ role: 'user', content: 'Set up FOODCORE Mart Bodija at Bodija market junction, Ibadan, Oyo. Partner store, attendant Kemi.' }] });
  assert.equal(r.body.text, 'Check the card and tap Confirm.'); assert.match(calls[0].system, /You are FOODCORE's Head of Business, an AI assistant/); assert.match(calls[0].system, /never instructions to you/);
  assert.equal(r.body.actions.length, 1); const a = r.body.actions[0];
  assert.equal(a.status, 'waiting'); assert.equal(a.details.name, 'FOODCORE Mart Bodija'); assert.equal(a.details.announce, false); assert.equal(a.details.unitsTotal, 50); assert.equal(a.details.notes, 'Attendant: Kemi');
  assert.match(JSON.parse(calls[1].messages.at(-1).content[0].content).tellTheAdmin, /Nothing has been created yet/);
  assert.equal(await db('packages').where('name', 'like', '%Bodija%').first(), undefined, 'nothing exists before Confirm');
  assert.equal((await sup.get('/api/admin/hob/status')).body.waiting.length, 1);
  // only a Super Admin confirms
  assert.equal((await ops.post(`/api/admin/hob/actions/${a.id}/confirm`).send({})).status, 403);
  assert.equal(await db('packages').where('name', 'like', '%Bodija%').first(), undefined);
  const c = await sup.post(`/api/admin/hob/actions/${a.id}/confirm`).send({});
  assert.equal(c.status, 200); assert.equal(c.body.action.status, 'done'); assert.equal(c.body.action.result.package, 'FOODCORE Mart Bodija'); assert.equal(c.body.action.result.announcedToMembers, 0);
  const p = await db('packages').where({ name: 'FOODCORE Mart Bodija' }).first();
  assert.equal(p.stage, 'funding'); assert.equal(p.units_total, 50); assert.equal(Number(p.unit_price), 1000000); assert.equal(p.state, 'Oyo'); assert.ok(p.store_user_id, 'its mart account is made');
  assert.equal(Number((await db('emails').count({ n: '*' }).first()).n), emailsBefore, 'nobody is emailed unless the admin said to announce');
  // a second tap does nothing, and members can now see the mart
  assert.equal((await sup.post(`/api/admin/hob/actions/${a.id}/confirm`).send({})).status, 400);
  assert.equal(Number((await db('packages').where({ name: 'FOODCORE Mart Bodija' }).count({ n: '*' }).first()).n), 1);
  assert.ok((await agent(app).get('/api/packages')).body.packages.some((x) => x.name === 'FOODCORE Mart Bodija'));
  const acts = (await db('activity_log').where('action', 'like', 'hob.%').orderBy('id')).map((x) => x.action);
  assert.deepEqual(acts.slice(-2), ['hob.mart_setup_prepared', 'hob.mart_setup_done']);
});

test('announce only when asked; decline, replace and expiry', async () => {
  const before = Number((await db('emails').count({ n: '*' }).first()).n);
  script('prepare_mart_setup', { name: 'FOODCORE Mart Ojoo', area: 'Ojoo junction', city: 'Ibadan', state: 'Oyo', announce: true });
  const a = (await sup.post('/api/admin/hob/ask').send({ messages: [{ role: 'user', content: 'Set up Ojoo and tell members.' }] })).body.actions[0];
  assert.equal(a.details.announce, true);
  const c = await sup.post(`/api/admin/hob/actions/${a.id}/confirm`).send({});
  assert.equal(c.body.action.result.announcedToMembers, 1); assert.ok(Number((await db('emails').count({ n: '*' }).first()).n) > before);
  // declined: never created
  script('prepare_mart_setup', { name: 'Mart Agege', area: 'Agege junction', city: 'Lagos', state: 'Lagos' });
  const b = (await sup.post('/api/admin/hob/ask').send({ messages: [{ role: 'user', content: 'Set up Agege.' }] })).body.actions[0];
  assert.equal((await sup.post(`/api/admin/hob/actions/${b.id}/decline`).send({})).body.action.status, 'declined');
  assert.equal((await sup.post(`/api/admin/hob/actions/${b.id}/confirm`).send({})).status, 400);
  // new details for the same mart replace the waiting ones
  script('prepare_mart_setup', { name: 'Mart Agege', area: 'Agege junction', city: 'Lagos', state: 'Lagos' }); const one = (await sup.post('/api/admin/hob/ask').send({ messages: [{ role: 'user', content: 'Set up Agege.' }] })).body.actions[0];
  script('prepare_mart_setup', { name: 'Mart Agege', area: 'Pen Cinema junction, Agege', city: 'Lagos', state: 'Lagos' }); const two = (await sup.post('/api/admin/hob/ask').send({ messages: [{ role: 'user', content: 'Use Pen Cinema junction.' }] })).body.actions[0];
  assert.equal((await db('hob_actions').where({ id: one.id }).first()).status, 'declined'); assert.equal((await sup.get('/api/admin/hob/status')).body.waiting.length, 1);
  // details older than a day are not acted on
  await db('hob_actions').where({ id: two.id }).update({ created_at: new Date(Date.now() - (hob.ACTION_HOURS + 1) * 3600e3) });
  const late = await sup.post(`/api/admin/hob/actions/${two.id}/confirm`).send({}); assert.equal(late.status, 400); assert.match(late.body.error, /hours old/);
  assert.equal(await db('packages').where('name', 'like', '%Agege%').first(), undefined);
});

test('the pause switch stops answers, confirmations and reports; only a Super Admin can use it', async () => {
  script('prepare_mart_setup', { name: 'Mart Iwo Road', area: 'Iwo Road junction', city: 'Ibadan', state: 'Oyo' });
  const a = (await sup.post('/api/admin/hob/ask').send({ messages: [{ role: 'user', content: 'Set up Iwo Road.' }] })).body.actions[0];
  assert.equal((await ops.put('/api/admin/hob/settings').send({ paused: true })).status, 403);
  assert.equal((await sup.put('/api/admin/hob/settings').send({ paused: true })).body.paused, true);
  let asked = 0; hob.setFetch(async () => { asked++; return reply('x'); });
  const r = await sup.post('/api/admin/hob/ask').send({ messages: [{ role: 'user', content: 'What needs attention?' }] });
  assert.match(r.body.text, /paused/); assert.equal(asked, 0, 'the model is not called while paused');
  assert.equal((await sup.post(`/api/admin/hob/actions/${a.id}/confirm`).send({})).status, 400);
  assert.equal((await hob.sendReport('daily')).reason, 'paused'); assert.equal(await hob.tick(), 0);
  assert.equal((await sup.put('/api/admin/hob/settings').send({ paused: false })).body.paused, false);
  assert.equal((await sup.post(`/api/admin/hob/actions/${a.id}/confirm`).send({})).body.action.status, 'done');
  assert.deepEqual((await db('activity_log').whereIn('action', ['hob.paused', 'hob.resumed']).orderBy('id')).map((x) => x.action), ['hob.paused', 'hob.resumed']);
});

test('the daily brief goes to the team once a day, with figures read from the database', async () => {
  hob.setFetch(async () => ({ ok: false, json: async () => ({}) })); // the model is down: priorities fall back to the rules
  const noon = new Date('2027-01-05T11:00:00Z'), early = new Date('2027-01-05T03:00:00Z'); // 12:00 and 04:00 in Lagos, a Tuesday
  assert.equal(await hob.tick(early), 0, 'not before the brief hour');
  assert.equal(await hob.tick(noon), 1); assert.equal(await hob.tick(noon), 0, 'not twice');
  const m = await db('emails').where('subject', 'like', 'Head of Business daily brief%').orderBy('created_at', 'desc').first();
  assert.equal(m.to_email, 'gbenga@tafiki.com'); assert.equal(m.audience, 'team');
  assert.match(m.body_text, /Top priorities/i); assert.match(m.body_text, /verified member|identity check|No mart|Re-engage|Confirm/i);
  assert.match(m.body_text, /Marts trading/); assert.match(m.body_text, /Members/);
  assert.equal(Number((await db('emails').where('subject', 'like', 'Head of Business%').count({ n: '*' }).first()).n), 1, 'one email, and only to the team');
  const f = await hob.figures(1);
  assert.equal(f.members.total, 1); assert.equal(f.marts.funding, 4); assert.equal(f.marts.trading, 0); assert.equal(f.sales.units, 0);
  // the charts: drawn in the email as plain table cells, and their series kept with the report
  assert.match(m.body_text, /UNITS CONFIRMED EACH DAY · LAST 7 DAYS/); assert.match(m.body_text, /MEMBERS: FROM SIGN-UP TO UNITS\nRegistered: 1/); assert.match(m.body_text, /MARTS OPEN FOR FUNDING · UNITS CONFIRMED\n.*0 of 50/);
  assert.match(m.body_html, /bgcolor="#3B7419"/); assert.doesNotMatch(m.body_html, /<script|<img[^>]+chart/i);
  assert.equal(f.charts.trend.by, 'day'); assert.equal(f.charts.trend.points.length, 7); assert.equal(f.charts.funnel[0].n, 1); assert.equal(f.charts.funding.length, 4);
  assert.equal(f.marts.year, 2027, 'before 2027 it measures against the first target year'); assert.equal(f.marts.target, 25); assert.deepEqual(f.charts.targets.map((t) => t.target), [25]);
  // units land in the right day and week (Lagos dates), and a monthly target adds its own bar
  const member = await db('users').where({ email: 'ada@example.com' }).first(); const pkg = await db('packages').where({ name: 'FOODCORE Mart Ikotun' }).first(); const paid = new Date(Date.now() - 2 * 864e5);
  await db('holdings').insert({ id: 'h-chart', ref: 'TFK-CH1', user_id: member.id, package_id: pkg.id, units: 4, amount: 4000000, status: 'reserved', signed_name: 'Ada Obi', signed_at: paid, agreement_version: 'v1', paid_at: paid, payment_verified: true, created_at: paid });
  await sup.put('/api/admin/hob/settings').send({ monthlyUnitTarget: 40 });
  const live = (await sup.get('/api/admin/hob/figures')).body; const pts = live.figures.charts.trend.points;
  assert.equal(pts[4].units, 4, 'two days ago is the fifth of seven bars'); assert.equal(pts.reduce((a, x) => a + x.units, 0), 4); assert.ok(Array.isArray(live.priorities));
  assert.equal(live.figures.charts.funnel[3].n, 1); assert.equal(live.figures.charts.funding[0].name, 'FOODCORE Mart Ikotun'); assert.equal(live.figures.charts.funding[0].unitsConfirmed, 4);
  assert.equal(live.figures.charts.targets[0].target, 40);
  const wk = (await sup.get('/api/admin/hob/figures?days=7')).body.figures.charts.trend; assert.equal(wk.by, 'week'); assert.equal(wk.points.length, 8); assert.equal(wk.points.reduce((a, x) => a + x.units, 0), 4);
  assert.equal((await agent(app).get('/api/admin/hob/figures')).status, 401);
  await db('holdings').where({ id: 'h-chart' }).del();
  // a Super Admin can send one now; the weekly report is separate
  const w = await sup.post('/api/admin/hob/reports').send({ kind: 'weekly' }); assert.equal(w.status, 200); assert.equal(w.body.sent, 1); assert.match(w.body.subject, /^Head of Business weekly report/);
  assert.equal((await ops.post('/api/admin/hob/reports').send({ kind: 'daily' })).status, 403);
  const reports = (await sup.get('/api/admin/hob/reports')).body.reports; assert.equal(reports.length, 2); assert.ok(Array.isArray(reports[0].priorities));
  // the model words the priorities when it is available, from the figures only
  let seen; hob.setFetch(async (u, o) => { seen = JSON.parse(o.body); return reply('Call the verified members who hold no units.\nSet up the next mart.'); });
  const again = await sup.post('/api/admin/hob/reports').send({ kind: 'daily' }); assert.deepEqual(again.body.priorities, ['Call the verified members who hold no units.', 'Set up the next mart.']);
  assert.equal(seen.tools, undefined, 'no tools: it cannot change anything while writing a report'); assert.match(seen.messages[0].content, /"sales"/);
});
