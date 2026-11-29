// Ewaife answers live chats first, reading only the signed-in person's records; she hands over to the team only when
// she cannot help, after the person confirms their WhatsApp number; the team then gets the whole chat on WhatsApp.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
Object.assign(process.env, { ANTHROPIC_API_KEY: 'test-key', WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '111', WHATSAPP_AGENT_NUMBER: '14705550100', WHATSAPP_APP_SECRET: 'shh' });
const { setup, addAdmin, agent } = require('./helpers');
let app, db, a, b, mart, sup, wa = [], calls = [], script = [], waFail = null;
const body = (x) => (x.text ? x.text.body : x.image ? x.image.caption : x.document ? x.document.caption : '');
const realFetch = global.fetch;
// script: queue of functions (requestBody) => response body for the AI service
global.fetch = async (url, opts) => {
  if (String(url).includes('graph.facebook.com') && waFail) return { ok: false, json: async () => ({ error: waFail }) };
  if (String(url).includes('graph.facebook.com')) { wa.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({ messages: [{ id: 'wamid.H' + wa.length }] }) }; }
  if (String(url).includes('api.anthropic.com')) {
    const body = JSON.parse(opts.body); calls.push(body); const f = script.shift();
    if (!f) return { ok: false, status: 500, json: async () => ({ error: { message: 'no script' } }) };
    const out = f(body); if (out && out.status) return { ok: false, status: out.status, json: async () => ({}) };
    return { ok: true, json: async () => out };
  }
  return realFetch(url, opts);
};
const say = (text) => () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
const use = (name, input = {}) => () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu_' + name + calls.length, name, input }] });
const settle = () => require('../src/lib/chat').settle();
const lastTool = () => { const m = calls[calls.length - 1].messages; return JSON.parse(m[m.length - 1].content[0].content); };
async function signUp(role, email, extra = {}) {
  const x = agent(app);
  const r = await x.post('/api/auth/register').send({ role, firstName: 'Ada', lastName: 'Obi', email, phone: '08031112222', password: 'Secret123', agreeTerms: true, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.body)); return [x, r.body.user.id];
}
before(async () => {
  ({ app, db } = await setup());
  await addAdmin('Super Admin', 'ops@tafiki.com'); sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  let ida, idb; [a, ida] = await signUp('investor', 'ada@example.com'); [b, idb] = await signUp('investor', 'bayo@example.com', { firstName: 'Bayo', phone: '08039998888' });
  const pkg = (await sup.post('/api/admin/packages').send({ name: 'FOODCORE Mart Agege', area: 'Agege', city: 'Lagos', unitsTotal: 40 })).body.package.id;
  for (const [x, id] of [[a, ida], [b, idb]]) { await sup.patch('/api/admin/users/' + id).send({ kycStatus: 'verified' }); await x.post('/api/holdings').send({ packageId: pkg, units: x === a ? 2 : 3, signedName: 'Ada Obi', agree: true, method: 'transfer' }); }
  await db('users').where({ id: idb }).update({ phone: null });
  [mart] = await signUp('retailer', 'mart@example.com', { shop: 'FOODCORE Obi Stores', area: 'Main road', phone: '08035553333' });
});
after(async () => { global.fetch = realFetch; await db.destroy(); });

test('Ewaife answers from the member’s own records; nothing goes to WhatsApp', async () => {
  script.push(use('get_my_stakes'), say('Hi Ada! You have 2 units in FOODCORE Mart Agege, awaiting payment.'));
  assert.equal((await a.post('/api/chat/messages').send({ body: 'How many units do I have?' })).status, 201); await settle();
  const g = await a.get('/api/chat'); assert.equal(g.body.assistant.on, true); assert.equal(g.body.assistant.name, 'Ewaife'); assert.equal(g.body.chat.mode, 'ai'); assert.equal(g.body.chat.aiBusy, false);
  const ai = g.body.messages.filter((x) => x.from === 'ai'); assert.equal(ai.length, 1); assert.equal(ai[0].agent, 'Ewaife'); assert.match(ai[0].body, /2 units/);
  const stakes = lastTool(); assert.equal(stakes.length, 1); assert.equal(stakes[0].units, 2, 'only Ada’s stake, not Bayo’s');
  const sys = calls[0].system; assert.equal(sys[0].cache_control.type, 'ephemeral'); assert.match(sys[0].text, /You are Ewaife/); assert.match(sys[0].text, /Terms and Conditions/); assert.match(sys[1].text, /Ada Obi/);
  assert.ok(calls[0].tools.some((t) => t.name === 'get_my_wallet')); assert.ok(!calls[0].tools.some((t) => t.name === 'get_my_mart_account'));
  assert.equal(wa.length, 0);
});
test('she keeps the conversation: the next turn carries the earlier messages', async () => {
  script.push(say('Payouts are every 90 days, into your Tafiki wallet.'));
  await a.post('/api/chat/messages').send({ body: 'And when are payouts?' }); await settle();
  const msgs = calls[calls.length - 1].messages; assert.equal(msgs[0].role, 'user'); assert.match(JSON.stringify(msgs), /How many units do I have\?/); assert.match(JSON.stringify(msgs), /2 units in FOODCORE Mart Agege/);
});
test('when she cannot help she hands over: confirm WhatsApp, then the team gets the whole chat with the reason and summary', async () => {
  script.push(use('hand_over_to_team', { reason: 'Ada wants a refund decision', summary: 'Ada paid twice for FC stake; records show one payment.' }), say('I’ll bring in the Tafiki team to sort this out for you.'));
  await a.post('/api/chat/messages').send({ body: 'I paid twice, I want a refund' }); await settle();
  let g = await a.get('/api/chat'); assert.equal(g.body.chat.mode, 'confirm_phone');
  const ai = g.body.messages.filter((x) => x.from === 'ai'); assert.match(ai[ai.length - 2].body, /bring in the Tafiki team/); assert.match(ai[ai.length - 1].body, /is \+234 803 111 2222 your WhatsApp number/);
  assert.equal(wa.length, 0, 'not sent before confirming');
  await a.post('/api/chat/messages').send({ body: 'Yes' });
  g = await a.get('/api/chat'); assert.equal(g.body.chat.mode, 'human'); assert.equal(g.body.chat.waPhone, '+234 803 111 2222');
  assert.equal(wa.length, 2); const h = body(wa[0]); assert.equal(wa[0].type, 'image');
  assert.match(h, /needs the team/); assert.match(h, /wa\.me\/2348031112222/); assert.match(h, /Why: Ada wants a refund decision/); assert.match(h, /Ewaife’s summary: Ada paid twice/);
  const tr = await require('../src/lib/chat').transcriptData(await db('chats').where({ status: 'open', mode: 'human' }).first(), await db('users').where({ email: 'ada@example.com' }).first());
  assert.ok(tr.lines.some((l) => l.side === 'me' && /How many units do I have\?/.test(l.text))); assert.ok(tr.lines.some((l) => /^Ewaife/.test(l.who) && /2 units/.test(l.text)));
  const n = calls.length; await a.post('/api/chat/messages').send({ body: 'Thanks, waiting' }); await settle();
  assert.equal(calls.length, n, 'Ewaife stays quiet once the team has it'); assert.equal(wa.length, 3);
  const t = await db('chats').where({ status: 'open' }).first(); assert.equal(t.handoff_reason, 'Ada wants a refund decision');
});
test('no phone on file: she asks for the WhatsApp number and a typed number is accepted', async () => {
  script.push(use('hand_over_to_team', { reason: 'Needs a person', summary: '' }), say('Let me bring in the team.'));
  await b.post('/api/chat/messages').send({ body: 'I need a person please' }); await settle();
  let g = await b.get('/api/chat'); assert.equal(g.body.chat.mode, 'confirm_phone'); assert.match(g.body.messages.pop().body, /type the phone number you use on WhatsApp/);
  assert.equal((await b.post(`/api/chat/${g.body.chat.id}/whatsapp`).send({ phone: '12' })).status, 400);
  const r = await b.post(`/api/chat/${g.body.chat.id}/whatsapp`).send({ phone: '+44 7700 900123' }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.chat.waPhone, '+447700900123'); assert.match(body(wa[wa.length - 2]), /wa\.me\/447700900123/);
});
test('marts: mart tools only, and the word "investor" never reaches them', async () => {
  script.push(use('get_my_mart_account'), say('Hello! Your investors are paid from sales, and each investor sees reports.'));
  await mart.post('/api/chat/messages').send({ body: 'How does remittance work?' }); await settle();
  const c = calls[calls.length - 2]; assert.ok(c.tools.some((t) => t.name === 'get_my_mart_account')); assert.ok(!c.tools.some((t) => t.name === 'get_my_wallet' || t.name === 'get_my_stakes'));
  assert.match(c.system[1].text, /never use the words "investor"/); assert.equal(lastTool().mart, 'FOODCORE Obi Stores');
  const ai = (await mart.get('/api/chat')).body.messages.filter((x) => x.from === 'ai').pop().body; assert.doesNotMatch(ai, /investor/i); assert.match(ai, /Your members are paid/);
});
test('if the AI service fails she apologises and moves to the WhatsApp step; a console reply takes over a chat', async () => {
  script.push(() => ({ status: 529 }));
  await mart.post('/api/chat/messages').send({ body: 'Another question' }); await settle();
  let g = await mart.get('/api/chat'); assert.equal(g.body.chat.mode, 'confirm_phone'); assert.ok(g.body.messages.some((x) => x.from === 'ai' && /having trouble answering/.test(x.body)));
  const id = g.body.chat.id; assert.equal((await sup.post(`/api/admin/chats/${id}/reply`).send({ body: 'Hi, Tafiki team here' })).status, 201);
  g = await mart.get('/api/chat'); assert.equal(g.body.chat.mode, 'human');
  const l = await sup.get('/api/admin/chats?status=open'); assert.ok(l.body.chats.every((c) => c.mode));
});
test('if WhatsApp refuses the hand-over, the console sees why in plain words and can send it again', async () => {
  const [c] = await signUp('investor', 'cee@example.com', { firstName: 'Cee', phone: '08037776666' });
  script.push(use('hand_over_to_team', { reason: 'Needs a person', summary: '' }), say('Let me bring in the team.'));
  await c.post('/api/chat/messages').send({ body: 'Help please' }); await settle();
  waFail = { code: 131030, message: 'Recipient phone number not in allowed list' };
  await c.post('/api/chat/messages').send({ body: 'yes' });
  const id = (await c.get('/api/chat')).body.chat.id;
  let x = (await sup.get('/api/admin/chats/' + id)).body.chat; assert.equal(x.mode, 'human'); assert.match(x.waError, /not on the allowed list/);
  assert.equal((await sup.post(`/api/admin/chats/${id}/resend`)).status, 502);
  waFail = null; const before = wa.length;
  const r = await sup.post(`/api/admin/chats/${id}/resend`); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.chat.waError, null);
  assert.equal(wa.length, before + 2); assert.match(body(wa[wa.length - 2]), /Cee Obi/);
  assert.match(require('../src/lib/whatsapp').explain({ code: 131047 }), /24-hour rule/);
});
test('Live Chat settings: the team number and "member continues on WhatsApp" mode give a ready-filled wa.me link', async () => {
  assert.equal((await sup.put('/api/admin/livechat').send({ agentNumber: '12' })).status, 400);
  let s = await sup.put('/api/admin/livechat').send({ agentNumber: '+1 (470) 583-7872', mode: 'direct' }); assert.equal(s.status, 200);
  assert.equal(s.body.agentNumber, '+1 (470) 583-7872'); assert.equal(s.body.route, 'direct'); assert.equal(s.body.businessApi, true);
  const [d] = await signUp('investor', 'dee@example.com', { firstName: 'Dee', phone: '08034445555' });
  script.push(use('hand_over_to_team', { reason: 'Needs a person', summary: 'Dee wants to change her bank.' }), say('Let me bring in the team.'));
  await d.post('/api/chat/messages').send({ body: 'Change my bank please' }); await settle();
  const n = wa.length; await d.post('/api/chat/messages').send({ body: 'yes' });
  const g = await d.get('/api/chat'); assert.equal(g.body.chat.mode, 'human'); assert.equal(g.body.chat.waDirect, true); assert.equal(wa.length, n, 'nothing sent by the server');
  assert.match(g.body.waContinue.image, /^https:\/\/wa\.me\/14705837872\?text=/); const txt = decodeURIComponent(g.body.waContinue.image.split('text=')[1]);
  assert.match(txt, /continuing live chat C-\d{4}/); assert.match(txt, /Why: Needs a person/); assert.match(txt, /My chat so far \(image\):\n\S+\/api\/chat-share\/[\w-]+\.jpg$/);
  assert.match(decodeURIComponent(g.body.waContinue.pdf.split('text=')[1]), /\(PDF\):\n\S+\.pdf$/);
  const img = await require('supertest')(app).get(new URL(txt.split('\n').pop()).pathname); assert.equal(img.type, 'image/jpeg');
  assert.match(g.body.messages.pop().body, /as an image or as a PDF/);
  s = await sup.put('/api/admin/livechat').send({ mode: 'auto' }); assert.equal(s.body.route, 'relay', 'with the Business API keys, automatic relays');
  assert.equal((await sup.get('/api/admin/livechat')).body.agentNumber, '+1 (470) 583-7872');
});
test('closing emails a transcript that names Ewaife', async () => {
  const id = (await a.get('/api/chat')).body.chat.id; await a.post(`/api/chat/${id}/close`);
  const e = await db('emails').where({ to_email: 'ada@example.com' }).where('subject', 'like', 'Your Tafiki chat transcript%').first();
  const spec = JSON.parse(e.attach); assert.equal(spec[0].kind, 'transcript');
  const nt = (await a.get('/api/me/notifications')).body.notes.find((n) => /chat transcript/i.test(n.title)); assert.match(nt.chat, /^C-\d{4}$/); assert.equal(nt.ref, nt.chat);
  const all = (await a.get('/api/me/notifications')).body.notes; assert.ok(all.every((n) => !n.ref || !/^[0-9a-f-]{30,}$/i.test(n.ref)), 'no internal ids as refs');
  const h = await a.get('/api/chat/history/' + nt.chat); assert.equal(h.status, 200); assert.equal(h.body.chat.status, 'closed'); assert.ok(h.body.messages.length > 3); assert.match(h.body.answeredBy, /Ewaife/);
  const pd = await a.get('/api/chat/history/' + nt.chat + '/transcript.pdf').buffer(true).parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
  assert.equal(pd.status, 200); assert.equal(pd.body.slice(0, 4).toString(), '%PDF');
  assert.equal((await mart.get('/api/chat/history/' + nt.chat)).status, 404, 'only the member’s own chats');
  const files = await require('../src/lib/mailer').buildAttachments(spec); assert.equal(files.length, 1);
  assert.match(files[0].filename, /^Tafiki-Chat-Transcript-C-\d{4}\.pdf$/); assert.equal(files[0].content.slice(0, 4).toString(), '%PDF'); assert.ok(files[0].content.length > 5000);
  assert.match(e.body_text, /Tafiki-Chat-Transcript-C-\d{4}\.pdf \(PDF\)/);
  const s2 = await db('emails').where({ to_email: 'support@tafiki.com' }).where('subject', 'like', 'Chat transcript%').first(); assert.equal(JSON.parse(s2.attach)[0].kind, 'transcript');
  assert.match(e.body_text, /Ewaife · Tafiki assistant/); assert.match(e.body_text, /WhatsApp: \+234 803 111 2222/); assert.match(e.body_text, /Ewaife and the Tafiki team/);
});
test('console records: every chat with counts, who answered, filters, and a PDF of any transcript', async () => {
  const r = await sup.get('/api/admin/chats/records'); assert.equal(r.status, 200);
  const recs = r.body.records; assert.ok(recs.length >= 5); assert.equal(r.body.summary.total, recs.length);
  const ada = recs.find((x) => x.user.email === 'ada@example.com'); assert.equal(ada.status, 'closed'); assert.equal(ada.handled, 'team'); assert.ok(ada.fromMember >= 3 && ada.fromEwaife >= 2); assert.equal(ada.messages, ada.fromMember + ada.fromEwaife + ada.fromTeam);
  assert.equal(ada.waPhone, '+234 803 111 2222'); assert.match(ada.handoffReason, /refund/); assert.ok(ada.minutes >= 1); assert.equal(ada.transcriptSent, true);
  const marts = (await sup.get('/api/admin/chats/records?role=mart')).body.records; assert.ok(marts.length >= 1); assert.ok(marts.every((x) => x.user.role === 'retailer')); assert.equal(marts[0].user.name, 'FOODCORE Obi Stores');
  assert.ok((await sup.get('/api/admin/chats/records?role=member')).body.records.every((x) => x.user.role === 'investor'));
  const q = (await sup.get('/api/admin/chats/records?q=' + ada.code)).body.records; assert.equal(q.length, 1); assert.equal(q[0].id, ada.id);
  assert.equal((await sup.get('/api/admin/chats/records?q=bayo')).body.records[0].user.email, 'bayo@example.com');
  assert.ok((await sup.get('/api/admin/chats/records?status=open')).body.records.every((x) => x.status === 'open'));
  assert.equal((await sup.get('/api/admin/chats/records?userId=' + ada.user.id)).body.records.length, recs.filter((x) => x.user.id === ada.user.id).length);
  assert.equal((await sup.get('/api/admin/chats/records?from=2000-01-01&to=2000-01-02')).body.records.length, 0);
  const pdf = await sup.get(`/api/admin/chats/${ada.id}/transcript.pdf`); assert.equal(pdf.status, 200); assert.equal(pdf.type, 'application/pdf');
  assert.equal((await a.get('/api/admin/chats/records')).status, 401, 'members cannot see records');
});
