// Console view of live chats: a fallback for answering when WhatsApp is not connected, and a record of every chat.
const express = require('express');
const { z } = require('zod');
const { getDb } = require('../db');
const { requireAdmin, requirePerm, actorOf } = require('../lib/auth');
const { HttpError, bad } = require('../lib/util');
const chat = require('../lib/chat');
const wa = require('../lib/whatsapp');
const { getSetting, putSetting } = require('../lib/settings');
const activity = require('../lib/activity');
const r = express.Router();
r.use('/chats', requireAdmin);
r.use('/livechat', requireAdmin);
const get = async (id) => { const c = await getDb()('chats').where({ id }).first(); if (!c) throw new HttpError(404, 'Chat not found.'); return c; };
const withUser = async (c) => { const u = await getDb()('users').where({ id: c.user_id }).first(); return { ...chat.shape(c), user: u ? { id: u.id, name: chat.who(u), role: chat.roleLabel(u), email: u.email } : null }; };
r.get('/chats', async (req, res) => {
  const db = getDb(); const status = ['open', 'closed'].includes(req.query.status) ? req.query.status : null;
  let q = db('chats'); if (status) q = q.where({ status });
  const cs = await q.orderBy('last_at', 'desc').limit(200);
  const out = []; for (const c of cs) { const last = await db('chat_messages').where({ chat_id: c.id }).whereNot({ sender: 'system' }).orderBy('created_at', 'desc').first(); out.push({ ...(await withUser(c)), last: last ? chat.shapeM(last) : null }); }
  const lc = await chat.liveChat();
  res.json({ chats: out, whatsapp: lc.route === 'relay', route: lc.route, open: out.filter((c) => c.status === 'open').length });
});
// Records: every live chat, with who it was with, how long, how many messages and who answered. Filters: q (name, email,
// mart or chat code), role (member|mart), status, handled (ewaife|team), from/to dates, userId.
r.get('/chats/records', async (req, res) => {
  const db = getDb(); const Q = req.query;
  let q = db('chats as c').join('users as u', 'u.id', 'c.user_id').select('c.*', 'u.name as u_name', 'u.email as u_email', 'u.role as u_role', 'u.shop as u_shop', 'u.phone as u_phone');
  if (['open', 'closed'].includes(Q.status)) q = q.where('c.status', Q.status);
  if (Q.role === 'mart') q = q.where('u.role', 'retailer'); else if (Q.role === 'member') q = q.where('u.role', 'investor');
  if (Q.handled === 'team') q = q.whereNotNull('c.handed_at'); else if (Q.handled === 'ewaife') q = q.whereNull('c.handed_at').whereNot('c.mode', 'human');
  if (Q.userId) q = q.where('c.user_id', String(Q.userId));
  if (Q.from && !isNaN(Date.parse(Q.from))) q = q.where('c.created_at', '>=', new Date(Q.from));
  if (Q.to && !isNaN(Date.parse(Q.to))) q = q.where('c.created_at', '<', new Date(Date.parse(Q.to) + 864e5));
  if (Q.q && String(Q.q).trim()) { const t = '%' + String(Q.q).trim().toLowerCase() + '%'; q = q.where((w) => w.whereRaw('lower(u.name) like ?', [t]).orWhereRaw('lower(u.email) like ?', [t]).orWhereRaw('lower(coalesce(u.shop, \'\')) like ?', [t]).orWhereRaw('lower(c.code) like ?', [t]).orWhereRaw('lower(coalesce(c.topic, \'\')) like ?', [t])); }
  const rows = await q.orderBy('c.created_at', 'desc').limit(Math.min(5000, Number(Q.limit) || 2000));
  const ids = rows.map((r) => r.id); const counts = {};
  for (let i = 0; i < ids.length; i += 500) {
    for (const x of await db('chat_messages').whereIn('chat_id', ids.slice(i, i + 500)).groupBy('chat_id', 'sender').select('chat_id', 'sender').count({ n: '*' })) (counts[x.chat_id] = counts[x.chat_id] || {})[x.sender] = Number(x.n);
  }
  const ms = (d) => (d == null ? null : new Date(typeof d === 'string' && /^\d+$/.test(d) ? Number(d) : d).getTime());
  const records = rows.map((c) => { const k = counts[c.id] || {}; const end = ms(c.closed_at) || ms(c.last_at);
    return { id: c.id, code: c.code, status: c.status, topic: c.topic, startedAt: new Date(ms(c.created_at)).toISOString(), endedAt: c.closed_at ? new Date(ms(c.closed_at)).toISOString() : null, closedBy: c.closed_by,
      minutes: Math.max(1, Math.round((end - ms(c.created_at)) / 60000)), messages: (k.user || 0) + (k.ai || 0) + (k.agent || 0), fromMember: k.user || 0, fromEwaife: k.ai || 0, fromTeam: k.agent || 0,
      handled: c.handed_at ? 'team' : c.mode === 'human' ? 'team' : 'ewaife', handoffReason: c.handoff_reason || null, waPhone: c.wa_phone ? chat.pretty(c.wa_phone) : null, waDirect: !!c.wa_direct, transcriptSent: !!c.transcript_sent,
      user: { id: c.user_id, name: c.u_role === 'retailer' ? c.u_shop || c.u_name : c.u_name, contact: c.u_name, email: c.u_email, role: c.u_role } }; });
  const sum = { total: records.length, open: records.filter((r) => r.status === 'open').length, ewaife: records.filter((r) => r.handled === 'ewaife').length, team: records.filter((r) => r.handled === 'team').length };
  res.json({ records, summary: sum });
});
// the transcript of any chat as a PDF, for the console's records
r.get('/chats/:id/transcript.pdf', async (req, res) => {
  const c = await get(req.params.id); const u = await getDb()('users').where({ id: c.user_id }).first();
  const body = await require('../lib/pdf').transcriptPdf(await chat.transcriptData(c, u));
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="Tafiki-Chat-Transcript-${c.code}.pdf"`, 'Cache-Control': 'private, no-store' }).send(body);
});
r.get('/chats/:id', async (req, res) => { const c = await get(req.params.id); res.json({ chat: await withUser(c), messages: await chat.messages(c.id) }); });
r.post('/chats/:id/reply', requirePerm('members'), async (req, res) => {
  const d = z.object({ body: z.string().trim().min(1).max(2000) }).parse(req.body || {}); const c = await get(req.params.id);
  if (c.status !== 'open') throw bad('This chat has ended.');
  const m = await chat.agentReply(c, d.body, { agentName: req.admin.name.split(' ')[0] + ' · Tafiki Support' });
  res.status(201).json({ message: chat.shapeM(m) });
});
r.post('/chats/:id/close', requirePerm('members'), async (req, res) => {
  const c = await get(req.params.id); await chat.close(c, 'console', actorOf(req));
  res.json({ chat: await withUser(await get(c.id)) });
});
r.post('/chats/:id/resend', requirePerm('members'), async (req, res) => {
  const c = await get(req.params.id); if (c.status !== 'open') throw bad('This chat has ended.');
  const after = await chat.resendHandoff(c);
  if (after.wa_error) return res.status(502).json({ error: after.wa_error });
  res.json({ chat: await withUser(after) });
});
// Live Chat settings: the team's WhatsApp number and how hand-overs reach it
const lcOut = async () => { const lc = await chat.liveChat(); return { agentNumber: lc.agent ? chat.pretty(lc.agent) : '', mode: lc.mode, businessApi: lc.keys, route: lc.route }; };
r.get('/livechat', async (req, res) => res.json(await lcOut()));
r.put('/livechat', requirePerm('settings'), async (req, res) => {
  const d = z.object({ agentNumber: z.string().max(30).optional(), mode: z.enum(['auto', 'relay', 'direct']).optional() }).parse(req.body || {});
  const cur = await getSetting('livechat'); const next = { ...cur };
  if (d.agentNumber !== undefined) { const n = chat.normPhone(d.agentNumber); if (!n) throw bad('Enter your WhatsApp number with its country code, for example +1 470 583 7872.'); next.agentNumber = n; }
  if (d.mode) next.mode = d.mode;
  await putSetting('livechat', next); await activity.log(actorOf(req), 'livechat.settings', null, { mode: next.mode, agentEnding: String(next.agentNumber || '').slice(-4) });
  res.json(await lcOut());
});
r.post('/livechat/test', requirePerm('settings'), async (req, res) => {
  const lc = await chat.liveChat();
  if (!lc.keys) throw bad('Automatic sending needs the WhatsApp Business API keys on the server first. Until then, members continue on WhatsApp with the button.');
  try { await wa.sendText('✅ Tafiki test message. Live chat hand-overs will arrive here. Swipe-reply to a chat message to answer in the member’s chat box.'); }
  catch (e) { throw bad(wa.explain(e)); }
  res.json({ ok: true, to: chat.pretty(lc.agent) });
});
module.exports = r;
