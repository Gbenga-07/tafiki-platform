// Live chat between members/marts and Tafiki.
// 1. Ewaife (lib/ewaife.js) answers first, from the website, the Terms and the person's own records.
// 2. Only when she cannot help further does she hand over. The person is asked to confirm that their registered phone
//    number is their WhatsApp number (or to type the one they use).
// 3. The whole chat so far, with that WhatsApp number, is then sent to the Tafiki team's WhatsApp. From then on every
//    message is relayed there, and the team's swipe-replies (or console replies) come back into the chat.
// When a chat closes (by the member, from WhatsApp with /close, from the console, or after 30 quiet minutes) a
// transcript is emailed to the member and to the support inbox.
const { getDb } = require('../db');
const { uuid, bad, HttpError } = require('./util');
const counters = require('./counters');
const { sendEmail } = require('./mailer');
const K = require('./emailkit');
const wa = require('./whatsapp');
const ew = require('./ewaife');
const activity = require('./activity');
const { getSetting } = require('./settings');
const DEFAULT_AGENT = '14705837872';
// How hand-overs reach the team: 'relay' (Business API: the chat goes to the team's WhatsApp and replies come back into the
// chat box), 'direct' (no Business API: the member taps Continue on WhatsApp and messages the team's number themselves).
async function liveChat() {
  const s = await getSetting('livechat');
  wa.setAgent(s.agentNumber || process.env.WHATSAPP_AGENT_NUMBER || DEFAULT_AGENT);
  const mode = ['relay', 'direct', 'auto'].includes(s.mode) ? s.mode : 'auto';
  const agent = wa.agentNumber(); const keys = wa.relayKeys();
  const route = !agent ? 'console' : mode === 'direct' ? 'direct' : mode === 'relay' ? (keys ? 'relay' : 'console') : keys ? 'relay' : 'direct';
  return { agent, mode, keys, route };
}
// what the chat looks like so far (also used for the emailed transcript)
async function transcriptData(chat, u) {
  const ms = (await getDb()('chat_messages').where({ chat_id: chat.id }).orderBy('created_at').orderBy('id')).filter((m) => m.sender !== 'system' || /ended|closed|started/.test(m.body));
  const name = (m) => (m.sender === 'user' ? who(u) : m.sender === 'agent' ? m.agent_name || 'Tafiki Support' : m.sender === 'ai' ? (m.agent_name === ew.NAME ? `${ew.NAME} · Tafiki assistant` : m.agent_name || 'Tafiki') : 'Tafiki');
  const lines = ms.map((m) => ({ who: name(m), side: m.sender === 'user' ? 'me' : m.sender === 'system' ? 'sys' : 'them', at: iso(m.created_at), text: m.body }));
  const answeredBy = chat.handed_at ? `${ew.NAME} and the Tafiki team` : chat.mode === 'human' ? 'The Tafiki team' : `${ew.NAME}, Tafiki’s assistant`;
  return { code: chat.code, who: who(u), role: roleLabel(u), email: u.email, waPhone: chat.wa_phone ? pretty(chat.wa_phone) : null, reason: chat.handoff_reason || null, summary: chat.handoff_summary || null,
    started: iso(chat.created_at), ended: iso(chat.closed_at || new Date()), answeredBy, count: ms.filter((m) => m.sender !== 'system').length, lines };
}
const config = require('../config');
async function shareUrls(chat) {
  let c = (await fresh(chat.id)) || chat; // always the stored token, so links made a moment apart match
  if (!c.share_token || !c.share_expires || toDate(c.share_expires) < new Date()) {
    const token = require('crypto').randomBytes(24).toString('base64url');
    await getDb()('chats').where({ id: c.id }).update({ share_token: token, share_expires: new Date(Date.now() + 30 * 864e5) }); c = await fresh(c.id);
  }
  const base = `${String(config.apiUrl).replace(/\/$/, '')}/api/chat-share/${c.share_token}`;
  return { image: base + '.jpg', pdf: base + '.pdf', pdfName: `Tafiki-Chat-${c.code}.pdf` };
}
// a short, tidy WhatsApp message with a link to the chat as an image or a PDF (WhatsApp links can only carry text)
async function waLink(chat, user, format = 'image') {
  const lc = await liveChat(); if (!lc.agent) return null;
  const u = await shareUrls(chat);
  const text = [`Hi Tafiki, this is ${who(user)} (${user.email}).`, `I’m continuing live chat ${chat.code} from tafiki.com.`, chat.handoff_reason ? `\nWhy: ${chat.handoff_reason}` : '',
    `\nMy chat so far (${format === 'pdf' ? 'PDF' : 'image'}):`, format === 'pdf' ? u.pdf : u.image].filter(Boolean).join('\n');
  return `https://wa.me/${lc.agent}?text=${encodeURIComponent(text)}`;
}
async function waLinks(chat, user) { return { image: await waLink(chat, user, 'image'), pdf: await waLink(chat, user, 'pdf') }; }
async function sharedFile(token, ext) {
  const c = await getDb()('chats').where({ share_token: String(token || '') }).first();
  if (!c || !c.share_expires || toDate(c.share_expires) < new Date()) return null;
  const u = await getDb()('users').where({ id: c.user_id }).first(); if (!u) return null;
  const t = await transcriptData(c, u);
  if (ext === 'pdf') return { type: 'application/pdf', name: `Tafiki-Chat-${c.code}.pdf`, body: await require('./pdf').transcriptPdf({ ...t, answeredBy: t.answeredBy + (c.status === 'open' ? ' (chat still open)' : '') }) };
  return { type: 'image/jpeg', name: `Tafiki-Chat-${c.code}.jpg`, body: require('./chatimage').chatJpeg(t) };
}
const IDLE_MIN = () => Number(process.env.CHAT_IDLE_MINUTES || 30);
const AI_MAX_TURNS = () => Number(process.env.EWAIFE_MAX_TURNS || 40);
const supportEmail = () => String(process.env.SUPPORT_EMAIL || 'support@tafiki.com').trim();
const roleLabel = (u) => (u.role === 'retailer' ? 'FOODCORE Mart' : 'Member');
const who = (u) => (u.role === 'retailer' ? u.shop || u.name : u.name);
const first = (u) => String(u.name || '').split(' ')[0] || 'there';
const toDate = (d) => (d == null ? null : new Date(typeof d === 'string' && /^\d+$/.test(d) ? Number(d) : d));
const iso = (d) => (d == null ? null : toDate(d).toISOString());
const shape = (c) => c && { id: c.id, code: c.code, status: c.status, topic: c.topic, createdAt: iso(c.created_at), lastAt: iso(c.last_at), closedAt: iso(c.closed_at), closedBy: c.closed_by,
  waError: c.wa_error || null, waDirect: !!c.wa_direct, mode: c.mode || 'human', waPhone: c.wa_phone ? pretty(c.wa_phone) : null, aiBusy: !!(c.ai_busy_at && Date.now() - toDate(c.ai_busy_at).getTime() < 90000), handedAt: iso(c.handed_at) };
const shapeM = (m) => ({ id: m.id, from: m.sender, body: m.body, at: iso(m.created_at), agent: m.sender === 'agent' ? m.agent_name || 'Tafiki Support' : m.sender === 'ai' ? m.agent_name || ew.NAME : null });

// Phone numbers: Nigerian numbers written as 0803… become 234803…; numbers written with + keep their country code.
function normPhone(s) {
  const raw = String(s || '').trim(); let d = raw.replace(/\D/g, '');
  if (!d) return null;
  if (raw.startsWith('+')) { /* already international */ } else if (d.startsWith('00')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = '234' + d.slice(1);
  else if (d.length === 10 && /^[789]/.test(d)) d = '234' + d;
  return d.length >= 10 && d.length <= 15 ? d : null;
}
function pretty(d) {
  d = String(d || '');
  if (d.startsWith('234') && d.length === 13) return `+234 ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}`;
  if (d.startsWith('1') && d.length === 11) return `+1 (${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  return '+' + d;
}

// background work (Ewaife's replies). Tests and shutdown can wait for it with settle().
const pending = new Set();
function bg(p) { const q = Promise.resolve(p).catch((e) => console.error('chat background', e.message)); pending.add(q); q.finally(() => pending.delete(q)); return q; }
async function settle() { while (pending.size) await Promise.allSettled([...pending]); }

async function openFor(userId) { return getDb()('chats').where({ user_id: userId, status: 'open' }).orderBy('created_at', 'desc').first(); }
const fresh = (id) => getDb()('chats').where({ id }).first();
async function messages(chatId, after) {
  let q = getDb()('chat_messages').where({ chat_id: chatId });
  if (after) q = q.where('created_at', '>', new Date(after));
  return (await q.orderBy('created_at').orderBy('id')).map(shapeM);
}
async function add(chat, sender, body, extra = {}) {
  const db = getDb(); let at = new Date();
  // keep each chat's messages in strict time order, so polling with ?after= never skips or repeats one
  const prev = await db('chat_messages').where({ chat_id: chat.id }).max({ t: 'created_at' }).first();
  if (prev && prev.t != null) { const p = toDate(prev.t); if (at <= p) at = new Date(p.getTime() + 1); }
  const m = { id: uuid(), chat_id: chat.id, sender, body: String(body).slice(0, 4000), wa_id: extra.waId || null, agent_name: extra.agentName || null, created_at: at };
  await db('chat_messages').insert(m);
  if (sender !== 'system') await db('chats').where({ id: chat.id }).update({ last_at: at });
  return m;
}
async function start(user, topic) {
  const db = getDb(); const open = await openFor(user.id); if (open) return open;
  const code = 'C-' + (await counters.next('chat', 1001));
  const c = { id: uuid(), code, user_id: user.id, status: 'open', mode: 'ai', topic: topic ? String(topic).slice(0, 80) : null, created_at: new Date(), last_at: new Date() };
  await db('chats').insert(c);
  await add(c, 'system', ew.enabled() ? `Chat ${code} started. ${ew.NAME}, Tafiki’s assistant, answers first and brings in the Tafiki team if needed.` : `Chat ${code} started.`);
  return fresh(c.id);
}
// once with the team, each new message goes to the team's WhatsApp
async function relay(chat, user, m) {
  if (chat.mode !== 'human' || chat.wa_direct) return;
  if ((await liveChat()).route !== 'relay') return;
  try { const id = await wa.sendText(`💬 ${chat.code} · ${who(user)}\n\n${m.body}`); if (id) await getDb()('chat_messages').where({ id: m.id }).update({ wa_id: id }); await waOk(chat); }
  catch (e) { await waFail(chat, e, 'relay'); }
}
async function post(user, body, topic) {
  const text = String(body || '').trim(); if (!text) throw bad('Type a message first.');
  if (text.length > 2000) throw bad('Please keep messages under 2,000 characters.');
  const db = getDb();
  const recent = await db('chat_messages').join('chats', 'chats.id', 'chat_messages.chat_id').where('chats.user_id', user.id).where('chat_messages.sender', 'user').where('chat_messages.created_at', '>', new Date(Date.now() - 5 * 60000)).count({ n: '*' }).first();
  if (Number(recent.n) >= 30) throw new HttpError(429, 'You are sending messages very quickly. Please wait a moment.');
  let chat = await start(user, topic);
  const m = await add(chat, 'user', text);
  chat = await fresh(chat.id);
  if (chat.mode === 'human') await relay(chat, user, m);
  else if (chat.mode === 'confirm_phone') await phoneAnswer(chat, user, text);
  else { await db('chats').where({ id: chat.id }).update({ ai_busy_at: new Date() }); bg(aiTurn(chat.id, user)); }
  return { chat: shape(await fresh(chat.id)), message: shapeM(m) };
}

// ---------- Ewaife ----------
async function history(chatId) {
  const ms = await getDb()('chat_messages').where({ chat_id: chatId }).whereIn('sender', ['user', 'ai', 'agent']).orderBy('created_at').orderBy('id');
  return ms.map((m) => ({ role: m.sender === 'user' ? 'user' : 'assistant', content: m.sender === 'agent' ? `[Tafiki team] ${m.body}` : m.body, at: toDate(m.created_at) }));
}
async function aiTurn(chatId, user) {
  const db = getDb();
  try {
    for (let loop = 0; loop < 3; loop++) {
      let chat = await fresh(chatId); if (!chat || chat.status !== 'open' || chat.mode !== 'ai') return;
      if (!ew.enabled()) { await askPhone(chat, user, { reason: 'Ewaife is switched off', summary: '' }); return; }
      const h = await history(chatId); const asked = h.length;
      let r;
      try { r = await ew.reply(user, h); } catch (e) { console.error('ewaife', chat.code, e.message); r = { text: `Sorry ${first(user)}, I’m having trouble answering right now, so I’ll bring in the Tafiki team to help you.`, handover: { reason: 'Ewaife could not answer (' + e.message + ')', summary: '' } }; }
      chat = await fresh(chatId); if (!chat || chat.status !== 'open' || chat.mode !== 'ai') return; // closed or taken over meanwhile
      if (r.text) await add(chat, 'ai', r.text, { agentName: ew.NAME });
      const turns = Number(chat.ai_turns || 0) + 1; await db('chats').where({ id: chatId }).update({ ai_turns: turns });
      if (r.handover || turns >= AI_MAX_TURNS()) { await askPhone(await fresh(chatId), user, r.handover || { reason: 'A long conversation; Ewaife is bringing in the team', summary: '' }); return; }
      const now = await history(chatId); // anything new from the person while she was answering?
      if (!now.slice(asked).some((m) => m.role === 'user')) return;
    }
  } finally { await db('chats').where({ id: chatId }).update({ ai_busy_at: null }); }
}
async function askPhone(chat, user, h) {
  const db = getDb();
  if (!(await db('chats').where({ id: chat.id, status: 'open' }).whereIn('mode', ['ai']).update({ mode: 'confirm_phone', handoff_reason: (h.reason || '').slice(0, 300) || null, handoff_summary: (h.summary || '').slice(0, 600) || null }))) return;
  const p = normPhone(user.phone);
  await add(chat, 'ai', p
    ? `To connect you with the Tafiki team, please confirm: is ${pretty(p)} your WhatsApp number? The team will see this whole chat on WhatsApp and reply to you here.`
    : 'To connect you with the Tafiki team, please type the phone number you use on WhatsApp (for example 0803 123 4567). The team will see this whole chat and reply to you here.', { agentName: ew.enabled() ? ew.NAME : 'Tafiki Support' });
}
// typed answers while waiting for the WhatsApp number: "yes" or a phone number
async function phoneAnswer(chat, user, text) {
  const t = String(text || '').trim(); const reg = normPhone(user.phone);
  if (reg && /^(y|ya|yes|yeah|yep|yup|correct|right|sure|ok(ay)?|it is|that'?s (it|right|correct|my number)|confirm(ed)?)\b/i.test(t)) return confirmPhone(chat, user, reg);
  const d = normPhone(t.replace(/^(my (whatsapp )?(number|line) is|it'?s|use)\s*/i, ''));
  if (d && /^[+\d][\d\s().-]{8,}$/.test(t.replace(/^(my (whatsapp )?(number|line) is|it'?s|use)\s*/i, ''))) return confirmPhone(chat, user, d);
  await add(chat, 'ai', reg ? `Please tap “Yes” if ${pretty(reg)} is your WhatsApp number, or type the number you use on WhatsApp.` : 'Please type the phone number you use on WhatsApp, for example 0803 123 4567.', { agentName: ew.enabled() ? ew.NAME : 'Tafiki Support' });
  return null;
}
async function confirmPhone(chat, user, raw) {
  const p = normPhone(raw); if (!p) throw bad('Enter a valid phone number, for example 0803 123 4567.');
  const db = getDb();
  const lc = await liveChat(); const direct = lc.route === 'direct';
  if (!(await db('chats').where({ id: chat.id, status: 'open', mode: 'confirm_phone' }).update({ mode: 'human', wa_phone: p, handed_at: new Date(), ai_busy_at: null, wa_direct: direct }))) return null;
  if (direct) { await add(chat, 'system', 'Choose how to send your chat to the Tafiki team on WhatsApp: as an image or as a PDF. It keeps the same layout as this chat.'); return fresh(chat.id); }
  const note = await add(chat, 'system', 'You’re now connected to the Tafiki team. They can see this whole chat and will reply to you right here.');
  await handoff(await fresh(chat.id), user, note);
  return fresh(chat.id);
}
// the whole record to the team's WhatsApp, with the person's WhatsApp number so they can be messaged directly
// WhatsApp problems are kept on the chat so the console can show them, and logged for `pm2 logs`
async function waFail(chat, e, what) { const why = wa.explain(e); console.error(`whatsapp ${what}`, chat.code, e.code || '', e.message); await getDb()('chats').where({ id: chat.id }).update({ wa_error: String(why).slice(0, 300) }).catch(() => {}); }
async function waOk(chat) { if (chat.wa_error) await getDb()('chats').where({ id: chat.id }).update({ wa_error: null }).catch(() => {}); }
async function handoff(chat, user, note) {
  if ((await liveChat()).route !== 'relay') { await getDb()('chats').where({ id: chat.id }).update({ wa_error: 'WhatsApp is not set up on the server (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_AGENT_NUMBER in api/.env), so this chat is waiting here in the console.' }); return; }
  const lines = (await getDb()('chat_messages').where({ chat_id: chat.id }).whereNot({ sender: 'system' }).orderBy('created_at').orderBy('id'))
    .map((m) => `[${toDate(m.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })}] ${m.sender === 'user' ? first(user) : m.sender === 'ai' ? (m.agent_name || ew.NAME) : 'Tafiki'}: ${m.body.replace(/\s+/g, ' ').slice(0, 600)}`);
  const head = [`🙋 Tafiki live chat ${chat.code} needs the team`, `${who(user)} · ${roleLabel(user)} · ${user.email}`, `WhatsApp: ${pretty(chat.wa_phone)} · wa.me/${chat.wa_phone}`,
    chat.topic ? `Topic: ${chat.topic}` : '', chat.handoff_reason ? `Why: ${chat.handoff_reason}` : '', chat.handoff_summary ? `${ew.NAME}’s summary: ${chat.handoff_summary}` : ''].filter(Boolean).join('\n');
  const foot = `\n\n↩️ Swipe-reply to this message (or to any of ${first(user)}’s messages) and your reply appears in ${first(user)}’s chat box. With more than one chat open, swipe-reply or start your reply with ${chat.code}. Send /close ${chat.code} to end the chat.`;
  let body = lines.join('\n'); const room = 3900 - head.length - foot.length - 30;
  if (body.length > room) body = '…(earlier messages are in the console)\n' + body.slice(body.length - room + 45).replace(/^[^\n]*\n/, '');
  try {
    let id = null;
    try { // the chat as a picture, laid out like the chat box, plus a PDF copy
      const u = await shareUrls(chat);
      id = await wa.sendMedia('image', u.image, `${head}${foot}`.slice(0, 1024));
      await wa.sendMedia('document', u.pdf, `Chat ${chat.code} as a PDF`, u.pdfName).catch((e) => console.error('whatsapp pdf', chat.code, e.message));
    } catch (e) { if ([190, 10, 200, 131030, 131047, 131026, 100].includes(Number(e.code))) throw e; console.error('whatsapp image', chat.code, e.message); }
    if (!id) id = await wa.sendText(`${head}\n\n— Chat so far —\n${body}${foot}`); // plain-text copy if the picture could not be sent
    if (id && note) await getDb()('chat_messages').where({ id: note.id }).update({ wa_id: id }); await waOk(chat);
  } catch (e) { await waFail(chat, e, 'handoff'); }
}
// a reply from the console takes the chat over from Ewaife
async function agentReply(chat, text, extra = {}) {
  if (chat.status !== 'open') return null;
  if (chat.mode !== 'human') await getDb()('chats').where({ id: chat.id }).update({ mode: 'human', handed_at: chat.handed_at || new Date(), ai_busy_at: null });
  return add(chat, 'agent', text, extra);
}
// Find which chat a WhatsApp reply belongs to: the message it replies to, then a chat code in the text,
// then the only chat that is with the team.
async function chatForReply({ context, text }) {
  const db = getDb();
  if (context) { const m = await db('chat_messages').where({ wa_id: context }).first(); if (m) return db('chats').where({ id: m.chat_id }).first(); }
  const code = /\bC-?(\d{4,})\b/i.exec(text || '');
  if (code) { const c = await db('chats').where({ code: 'C-' + code[1] }).first(); if (c) return c; }
  const open = await db('chats').where({ status: 'open', mode: 'human' }).orderBy('last_at', 'desc').limit(2);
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
  if (!(await db('chats').where({ id: chat.id, status: 'open' }).update({ status: 'closed', closed_at: new Date(), closed_by: by, ai_busy_at: null }))) return false;
  const why = { member: 'You ended the chat.', support: 'Tafiki Support ended the chat.', console: 'Tafiki Support ended the chat.', timeout: `The chat closed after ${IDLE_MIN()} minutes without new messages.` }[by] || 'The chat was closed.';
  await add(chat, 'system', why + ' A transcript has been emailed to you.');
  if (actor) await activity.log(actor, 'chat.closed', { type: 'chat', id: chat.id }, { code: chat.code });
  await sendTranscript(await fresh(chat.id));
  return true;
}
async function sendTranscript(chat) {
  const db = getDb(); const u = await db('users').where({ id: chat.user_id }).first(); if (!u) return;
  const transcript = await transcriptData(chat, u); const lines = transcript.lines.filter((l) => l.side !== 'sys' || /ended|closed/.test(l.text));
  const rows = [['Chat', chat.code], ['Started', K.when(chat.created_at)], ['Ended', K.when(chat.closed_at)], ['Messages', String(transcript.count)], ['Answered by', transcript.answeredBy]];
  if (chat.wa_phone) rows.push(['WhatsApp', pretty(chat.wa_phone)]);
  transcript.lines = lines;
  const base = { category: 'account', ref: chat.code, subject: `Your Tafiki chat transcript · ${chat.code}`, title: 'Chat transcript', blocks: [{ type: 'kv', title: 'Chat details', rows }, { type: 'chat', title: 'Conversation', lines }], transcript, help: false };
  await sendEmail({ ...base, to: u.email, name: K.first(u), lead: 'Thanks for chatting with Tafiki. Here is a copy of your conversation for your records. Reply to this email if you need anything else.',
    next: ['Keep this email for your records.', 'Anything else? Reply to this email, or start a new chat from the chat button in your Tafiki account.'] });
  await sendEmail({ ...base, to: supportEmail(), name: 'Tafiki Support', subject: `Chat transcript · ${chat.code} · ${who(u)}`, lead: `Transcript of live chat **${chat.code}** with **${who(u)}** (${roleLabel(u)}, ${u.email}).`, notify: false });
  await db('chats').where({ id: chat.id }).update({ transcript_sent: true });
}
async function closeIdle() {
  const db = getDb();
  const idle = await db('chats').where({ status: 'open' }).where('last_at', '<', new Date(Date.now() - IDLE_MIN() * 60000)).limit(50);
  for (const c of idle) { try { await close(c, 'timeout'); } catch (e) { console.error('chat idle close', c.code, e.message); } }
  return idle.length;
}
async function resendHandoff(chat) { const u = await getDb()('users').where({ id: chat.user_id }).first(); if (!u || chat.mode !== 'human') throw bad('This chat is not with the team.'); if (chat.wa_direct) throw bad('The member was given the Continue on WhatsApp button for this chat.'); const note = await getDb()('chat_messages').where({ chat_id: chat.id, sender: 'system' }).where('body', 'like', '%connected to the Tafiki team%').orderBy('created_at', 'desc').first(); await handoff(chat, u, note); return fresh(chat.id); }
module.exports = { liveChat, waLink, waLinks, shareUrls, sharedFile, transcriptData, resendHandoff, start, post, messages, close, closeIdle, agentReply, fromWhatsApp, openFor, shape, shapeM, who, roleLabel, confirmPhone, phoneAnswer, normPhone, pretty, settle, aiTurn };
