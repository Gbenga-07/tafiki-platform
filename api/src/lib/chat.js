// Live chat between members/marts and Tafiki support.
// Each message from a member or mart is relayed to the support WhatsApp number. A reply sent from WhatsApp
// (as a swipe-reply to that message, or starting with the chat code) is posted back into the chat.
// When a chat closes (by the member, from WhatsApp with /close, from the Console, or after 30 quiet minutes)
// a transcript is emailed to the member and to the support inbox.
const { getDb } = require('../db');
const { uuid, bad, HttpError } = require('./util');
const counters = require('./counters');
const { sendEmail } = require('./mailer');
const K = require('./emailkit');
const wa = require('./whatsapp');
const activity = require('./activity');
const IDLE_MIN = () => Number(process.env.CHAT_IDLE_MINUTES || 30);
const supportEmail = () => String(process.env.SUPPORT_EMAIL || 'support@tafiki.com').trim();
const roleLabel = (u) => (u.role === 'retailer' ? 'FOODCORE Mart' : 'Member');
const who = (u) => (u.role === 'retailer' ? u.shop || u.name : u.name);
const shape = (c) => c && { id: c.id, code: c.code, status: c.status, topic: c.topic, createdAt: iso(c.created_at), lastAt: iso(c.last_at), closedAt: iso(c.closed_at), closedBy: c.closed_by };
const iso = (d) => (d == null ? null : new Date(typeof d === 'string' && /^\d+$/.test(d) ? Number(d) : d).toISOString());
const shapeM = (m) => ({ id: m.id, from: m.sender, body: m.body, at: iso(m.created_at), agent: m.sender === 'agent' ? m.agent_name || 'Tafiki Support' : null });

async function openFor(userId) { return getDb()('chats').where({ user_id: userId, status: 'open' }).orderBy('created_at', 'desc').first(); }
async function messages(chatId, after) {
  let q = getDb()('chat_messages').where({ chat_id: chatId });
  if (after) q = q.where('created_at', '>', new Date(after));
  return (await q.orderBy('created_at').orderBy('id')).map(shapeM);
}
async function add(chat, sender, body, extra = {}) {
  const db = getDb(); let at = new Date();
  // keep each chat's messages in strict time order, so polling with ?after= never skips or repeats one
  const prev = await db('chat_messages').where({ chat_id: chat.id }).max({ t: 'created_at' }).first();
  if (prev && prev.t != null) { const p = new Date(typeof prev.t === 'string' && /^\d+$/.test(prev.t) ? Number(prev.t) : prev.t); if (at <= p) at = new Date(p.getTime() + 1); }
  const m = { id: uuid(), chat_id: chat.id, sender, body: String(body).slice(0, 4000), wa_id: extra.waId || null, agent_name: extra.agentName || null, created_at: at };
  await db('chat_messages').insert(m);
  if (sender !== 'system') await db('chats').where({ id: chat.id }).update({ last_at: at });
  return m;
}
async function start(user, topic) {
  const db = getDb(); const open = await openFor(user.id); if (open) return open;
  const code = 'C-' + (await counters.next('chat', 1001));
  const c = { id: uuid(), code, user_id: user.id, status: 'open', topic: topic ? String(topic).slice(0, 80) : null, created_at: new Date(), last_at: new Date() };
  await db('chats').insert(c);
  await add(c, 'system', `Chat ${code} started. A member of the Tafiki team will reply here, usually within a few minutes during working hours.`);
  return db('chats').where({ id: c.id }).first();
}
// relay to WhatsApp; the first message carries who is asking, later ones just the chat code and name
async function relay(chat, user, m, first) {
  if (!wa.configured()) return;
  const head = first
    ? `💬 Tafiki live chat ${chat.code}\n${who(user)} · ${roleLabel(user)}\n${user.email}${user.phone ? ' · ' + user.phone : ''}${chat.topic ? '\nTopic: ' + chat.topic : ''}\n\n`
    : `💬 ${chat.code} · ${who(user)}\n\n`;
  const foot = first ? `\n\nSwipe-reply to answer. Send /close ${chat.code} to end the chat.` : '';
  try {
    const id = await wa.sendText(head + m.body + foot);
    if (id) await getDb()('chat_messages').where({ id: m.id }).update({ wa_id: id });
  } catch (e) { console.error('whatsapp relay', chat.code, e.message); }
}
async function post(user, body, topic) {
  const text = String(body || '').trim(); if (!text) throw bad('Type a message first.');
  if (text.length > 2000) throw bad('Please keep messages under 2,000 characters.');
  const db = getDb();
  const recent = await db('chat_messages').join('chats', 'chats.id', 'chat_messages.chat_id').where('chats.user_id', user.id).where('chat_messages.sender', 'user').where('chat_messages.created_at', '>', new Date(Date.now() - 5 * 60000)).count({ n: '*' }).first();
  if (Number(recent.n) >= 30) throw new HttpError(429, 'You are sending messages very quickly. Please wait a moment.');
  const chat = await start(user, topic);
  const first = !(await db('chat_messages').where({ chat_id: chat.id, sender: 'user' }).first());
  const m = await add(chat, 'user', text);
  await relay(chat, user, m, first);
  return { chat: shape(await db('chats').where({ id: chat.id }).first()), message: shapeM(m) };
}
async function agentReply(chat, text, extra = {}) {
  if (chat.status !== 'open') return null;
  return add(chat, 'agent', text, extra);
}
// Find which chat a WhatsApp reply belongs to: the message it replies to, then a chat code in the text,
// then the only chat that is waiting.
async function chatForReply({ context, text }) {
  const db = getDb();
  if (context) { const m = await db('chat_messages').where({ wa_id: context }).first(); if (m) return db('chats').where({ id: m.chat_id }).first(); }
  const code = /\bC-?(\d{4,})\b/i.exec(text || '');
  if (code) { const c = await db('chats').where({ code: 'C-' + code[1] }).first(); if (c) return c; }
  const open = await db('chats').where({ status: 'open' }).orderBy('last_at', 'desc').limit(2);
  return open.length === 1 ? open[0] : null;
}
async function fromWhatsApp(msg) {
  const db = getDb();
  if (msg.waId && (await db('chat_messages').where({ wa_id: msg.waId }).first())) return; // WhatsApp can deliver twice
  const chat = await chatForReply(msg);
  if (!chat) { await wa.sendText('⚠️ That reply did not reach a chat. Swipe-reply to the member’s message, or start it with the chat code (for example C-1001).').catch(() => {}); return; }
  let text = String(msg.text || '').trim();
  if (/^\/close\b/i.test(text)) { await close(chat, 'support'); await wa.sendText(`✅ ${chat.code} closed. The transcript has been emailed.`).catch(() => {}); return; }
  text = text.replace(new RegExp('^\\s*#?' + chat.code.replace('-', '-?') + '\\b[:\\s-]*', 'i'), '').trim();
  if (!text) return;
  if (chat.status !== 'open') { await wa.sendText(`${chat.code} is already closed, so your reply was not delivered.`).catch(() => {}); return; }
  await agentReply(chat, text, { waId: msg.waId, agentName: 'Tafiki Support' });
}
async function close(chat, by, actor) {
  const db = getDb();
  if (!(await db('chats').where({ id: chat.id, status: 'open' }).update({ status: 'closed', closed_at: new Date(), closed_by: by }))) return false;
  const why = { member: 'You ended the chat.', support: 'Tafiki Support ended the chat.', console: 'Tafiki Support ended the chat.', timeout: `The chat closed after ${IDLE_MIN()} minutes without new messages.` }[by] || 'The chat was closed.';
  await add(chat, 'system', why + ' A transcript has been emailed to you.');
  if (actor) await activity.log(actor, 'chat.closed', { type: 'chat', id: chat.id }, { code: chat.code });
  await sendTranscript(await db('chats').where({ id: chat.id }).first());
  return true;
}
async function sendTranscript(chat) {
  const db = getDb(); const u = await db('users').where({ id: chat.user_id }).first(); if (!u) return;
  const ms = (await db('chat_messages').where({ chat_id: chat.id }).orderBy('created_at').orderBy('id')).filter((m) => m.sender !== 'system' || /ended|closed/.test(m.body));
  const lines = ms.map((m) => ({ who: m.sender === 'user' ? who(u) : m.sender === 'agent' ? m.agent_name || 'Tafiki Support' : 'Tafiki', side: m.sender === 'user' ? 'me' : m.sender === 'agent' ? 'them' : 'sys', at: m.created_at, text: m.body }));
  const rows = [['Chat', chat.code], ['Started', K.when(chat.created_at)], ['Ended', K.when(chat.closed_at)], ['Messages', String(ms.filter((m) => m.sender !== 'system').length)]];
  const base = { category: 'account', ref: chat.code, subject: `Your Tafiki chat transcript · ${chat.code}`, title: 'Chat transcript', blocks: [{ type: 'kv', title: 'Chat details', rows }, { type: 'chat', title: 'Conversation', lines }], help: false };
  await sendEmail({ ...base, to: u.email, name: K.first(u), lead: 'Thanks for chatting with Tafiki. Here is a copy of your conversation for your records. Reply to this email if you need anything else.' });
  await sendEmail({ ...base, to: supportEmail(), name: 'Tafiki Support', subject: `Chat transcript · ${chat.code} · ${who(u)}`, lead: `Transcript of live chat **${chat.code}** with **${who(u)}** (${roleLabel(u)}, ${u.email}).`, notify: false });
  await db('chats').where({ id: chat.id }).update({ transcript_sent: true });
}
async function closeIdle() {
  const db = getDb();
  const idle = await db('chats').where({ status: 'open' }).where('last_at', '<', new Date(Date.now() - IDLE_MIN() * 60000)).limit(50);
  for (const c of idle) { try { await close(c, 'timeout'); } catch (e) { console.error('chat idle close', c.code, e.message); } }
  return idle.length;
}
module.exports = { start, post, messages, close, closeIdle, agentReply, fromWhatsApp, openFor, shape, shapeM, who, roleLabel };
