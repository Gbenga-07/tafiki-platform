// Live chat: member and mart messages relay to the support WhatsApp; WhatsApp replies come back into the chat;
// closing (member, /close from WhatsApp, console, idle) emails a transcript to the member and the support inbox.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
delete process.env.ANTHROPIC_API_KEY;
Object.assign(process.env, { WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '111', WHATSAPP_AGENT_NUMBER: '+1 (470) 555-0100', WHATSAPP_VERIFY_TOKEN: 'verify-me', WHATSAPP_APP_SECRET: 'shh', SUPPORT_EMAIL: 'support@tafiki.com' });
const { setup, addAdmin, agent } = require('./helpers');
let app, db, a, m, sup, sent = [], n = 0;
const m0 = () => m || agent(app);
const body = (x) => (x.text ? x.text.body : x.image ? x.image.caption : x.document ? x.document.caption : '');
const realFetch = global.fetch;
global.fetch = async (url, opts) => {
  if (!String(url).includes('graph.facebook.com')) return realFetch(url, opts);
  const body = JSON.parse(opts.body); sent.push(body);
  return { ok: true, json: async () => ({ messages: [{ id: 'wamid.OUT' + (++n) }] }) };
};
const hook = (messages) => {
  const raw = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ profile: { name: 'Gbenga' } }], messages } }] }] });
  const sig = 'sha256=' + crypto.createHmac('sha256', 'shh').update(raw).digest('hex');
  return require('supertest')(app).post('/webhooks/whatsapp').set('Content-Type', 'application/json').set('x-hub-signature-256', sig).send(raw);
};
const reply = (id, text, context) => ({ id, from: '14705550100', type: 'text', text: { body: text }, ...(context ? { context: { id: context } } : {}) });
const mails = (to, like) => db('emails').where({ to_email: to }).where('subject', 'like', like);
async function signUp(role, email, extra = {}) {
  const x = agent(app);
  const r = await x.post('/api/auth/register').send({ role, firstName: 'Ada', lastName: 'Obi', email, phone: '08031112222', password: 'Secret123', agreeTerms: true, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.body)); return x;
}
before(async () => {
  ({ app, db } = await setup());
  await addAdmin('Super Admin', 'ops@tafiki.com'); sup = agent(app); await sup.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  a = await signUp('investor', 'ada@example.com');
});
after(async () => { global.fetch = realFetch; await db.destroy(); });

test('chat needs a signed-in user and starts empty', async () => {
  assert.equal((await agent(app).get('/api/chat')).status, 401);
  const r = await a.get('/api/chat'); assert.equal(r.status, 200); assert.equal(r.body.chat, null);
});
const settle = () => require('../src/lib/chat').settle();
test('with Ewaife off, the first message asks to confirm the WhatsApp number; nothing goes to WhatsApp yet', async () => {
  const r = await a.post('/api/chat/messages').send({ body: 'Hello, when is my payout?', topic: 'Payments' });
  assert.equal(r.status, 201); assert.match(r.body.chat.code, /^C-\d{4}$/); await settle();
  const g = await a.get('/api/chat'); assert.equal(g.body.chat.mode, 'confirm_phone'); assert.equal(g.body.assistant.on, false);
  const ask = g.body.messages.filter((x) => x.from === 'ai'); assert.equal(ask.length, 1); assert.match(ask[0].body, /is \+234 803 111 2222 your WhatsApp number/);
  assert.equal(sent.length, 0, 'nothing sent to WhatsApp before the number is confirmed');
  await a.post('/api/chat/messages').send({ body: 'hmm what?' }); // not yes, not a number: asked again
  assert.match((await a.get('/api/chat')).body.messages.filter((x) => x.from === 'ai').pop().body, /tap “Yes”/);
});
test('confirming the number hands the whole chat to the team’s WhatsApp with the member’s WhatsApp link; later messages are relayed', async () => {
  const id = (await a.get('/api/chat')).body.chat.id;
  assert.notEqual((await m0().post(`/api/chat/${id}/whatsapp`).send({ confirm: true })).status, 200, 'only the owner');
  const r = await a.post(`/api/chat/${id}/whatsapp`).send({ confirm: true }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.chat.mode, 'human'); assert.equal(r.body.chat.waPhone, '+234 803 111 2222');
  assert.equal(sent.length, 2, 'the chat as an image, then as a PDF'); const h = body(sent[0]);
  assert.equal(sent[0].type, 'image'); assert.equal(sent[1].type, 'document'); assert.match(sent[1].document.filename, /^Tafiki-Chat-C-\d{4}\.pdf$/);
  assert.equal(sent[0].to, '14705550100'); assert.match(h, /Tafiki live chat C-\d{4} needs the team/); assert.match(h, /Ada Obi · Member · ada@example.com/);
  assert.match(h, /wa\.me\/2348031112222/); assert.match(h, /Topic: Payments/);
  const st = require('supertest')(app); const img = await st.get(new URL(sent[0].image.link).pathname); assert.equal(img.status, 200); assert.equal(img.type, 'image/jpeg'); assert.equal(img.body[0], 0xFF); assert.equal(img.body[1], 0xD8);
  const pdf = await st.get(new URL(sent[1].document.link).pathname).buffer(true).parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
  assert.equal(pdf.status, 200); assert.equal(pdf.body.slice(0, 4).toString(), '%PDF'); assert.equal((await st.get('/api/chat-share/nottherighttokenatallxx.jpg')).status, 404);
  assert.match(r.body.messages.pop().body, /connected to the Tafiki team/);
  assert.equal((await a.post(`/api/chat/${id}/whatsapp`).send({ confirm: true })).status, 400, 'only once');
  await a.post('/api/chat/messages').send({ body: 'Second message' });
  assert.equal(sent.length, 3); assert.match(body(sent[2]), /C-\d{4} · Ada Obi/); assert.doesNotMatch(body(sent[2]), /ada@example.com/);
});
test('the webhook verifies with Meta and refuses unsigned calls', async () => {
  const st = require('supertest')(app);
  assert.equal((await st.get('/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42')).text, '42');
  assert.equal((await st.get('/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42')).status, 403);
  assert.equal((await st.post('/webhooks/whatsapp').set('Content-Type', 'application/json').send('{}')).status, 401);
});
test('a swipe-reply on WhatsApp lands in the right chat, once, without the chat code', async () => {
  const first = await db('chat_messages').whereNotNull('wa_id').orderBy('created_at').first();
  assert.equal((await hook([reply('wamid.IN1', 'Hi Ada, payouts are on the 28th.', first.wa_id)])).status, 200);
  await hook([reply('wamid.IN1', 'Hi Ada, payouts are on the 28th.', first.wa_id)]); // delivered twice
  const g = await a.get('/api/chat'); const ag = g.body.messages.filter((x) => x.from === 'agent');
  assert.equal(ag.length, 1); assert.equal(ag[0].body, 'Hi Ada, payouts are on the 28th.'); assert.equal(ag[0].agent, 'Tafiki Support');
  const after = await a.get(`/api/chat/${g.body.chat.id}/messages?after=${encodeURIComponent(ag[0].at)}`); assert.equal(after.body.messages.length, 0, 'polling with after returns only newer');
});
test('messages from other WhatsApp numbers are ignored', async () => {
  await hook([{ id: 'wamid.X', from: '2348000000000', type: 'text', text: { body: 'spam' } }]);
  assert.equal(await db('chat_messages').where({ body: 'spam' }).first(), undefined);
});
test('mart chats say FOODCORE Mart, and with two chats open a reply needs the code or a swipe-reply', async () => {
  m = await signUp('retailer', 'mart@example.com', { shop: 'FOODCORE Obi Stores', area: 'Main road', phone: '08035553333' });
  const r = await m.post('/api/chat/messages').send({ body: 'Delivery question' }); assert.equal(r.status, 201); await settle();
  await m.post('/api/chat/messages').send({ body: 'my number is 0812 345 6789' });
  assert.equal((await m.get('/api/chat')).body.chat.waPhone, '+234 812 345 6789');
  const last = body(sent[sent.length - 2]); assert.match(last, /FOODCORE Mart/); assert.doesNotMatch(last, /investor/i);
  const before = sent.length;
  await hook([reply('wamid.IN2', 'Which chat is this?')]);
  assert.equal(await db('chat_messages').where({ body: 'Which chat is this?' }).first(), undefined); assert.equal(sent.length, before + 1); assert.match(body(sent[sent.length - 1]), /did not reach a chat/);
  await hook([reply('wamid.IN3', `${r.body.chat.code}: Your truck leaves at 2pm.`)]);
  const g = await m.get('/api/chat'); assert.equal(g.body.messages.find((x) => x.from === 'agent').body, 'Your truck leaves at 2pm.');
});
test('/close from WhatsApp ends the chat and emails the transcript to the mart and to support', async () => {
  const c = (await m.get('/api/chat')).body.chat;
  await hook([reply('wamid.IN4', `/close ${c.code}`)]);
  const row = await db('chats').where({ id: c.id }).first(); assert.equal(row.status, 'closed'); assert.equal(row.closed_by, 'support'); assert.ok(row.transcript_sent);
  const u = await mails('mart@example.com', 'Your Tafiki chat transcript%'); assert.equal(u.length, 1); assert.match(u[0].body_text, /Your truck leaves at 2pm/); assert.match(u[0].body_text, /Delivery question/);
  assert.doesNotMatch(u[0].body_text, /investor/i);
  const s = await mails('support@tafiki.com', `Chat transcript · ${c.code}%`); assert.equal(s.length, 1);
  assert.equal((await m.get('/api/chat')).body.chat, null, 'next message starts a new chat');
});
test('the member ends the chat: transcript to the member and support; a late WhatsApp reply is not delivered', async () => {
  const c = (await a.get('/api/chat')).body.chat;
  const r = await a.post(`/api/chat/${c.id}/close`); assert.equal(r.status, 200); assert.equal(r.body.chat.status, 'closed');
  assert.match(r.body.messages[r.body.messages.length - 1].body, /transcript has been emailed/);
  const u = await mails('ada@example.com', 'Your Tafiki chat transcript%'); assert.equal(u.length, 1); assert.match(u[0].body_html, /payouts are on the 28th/);
  assert.equal((await mails('support@tafiki.com', `Chat transcript · ${c.code}%`)).length, 1);
  await hook([reply('wamid.IN5', `${c.code} one more thing`)]);
  assert.match(body(sent[sent.length - 1]), /already closed/);
  assert.equal((await m.post(`/api/chat/${c.id}/close`)).status, 404, 'others cannot touch it');
});
test('console inbox lists, replies and closes; idle chats close on their own', async () => {
  await a.post('/api/chat/messages').send({ body: 'New question' });
  const l = await sup.get('/api/admin/chats?status=open'); assert.equal(l.status, 200); assert.equal(l.body.chats.length, 1); assert.equal(l.body.whatsapp, true);
  const id = l.body.chats[0].id;
  assert.equal((await sup.post(`/api/admin/chats/${id}/reply`).send({ body: 'Answered from the console' })).status, 201);
  assert.ok((await a.get('/api/chat')).body.messages.some((x) => x.from === 'agent' && x.body === 'Answered from the console'));
  await db('chats').where({ id }).update({ last_at: new Date(Date.now() - 31 * 60000) });
  assert.equal(await require('../src/lib/chat').closeIdle(), 1);
  const row = await db('chats').where({ id }).first(); assert.equal(row.closed_by, 'timeout');
  assert.equal((await mails('ada@example.com', 'Your Tafiki chat transcript%')).length, 2);
  await a.post('/api/chat/messages').send({ body: 'Third chat' });
  const id2 = (await sup.get('/api/admin/chats?status=open')).body.chats[0].id;
  assert.equal((await sup.post(`/api/admin/chats/${id2}/close`)).status, 200);
  assert.equal((await db('chats').where({ id: id2 }).first()).closed_by, 'console');
});
