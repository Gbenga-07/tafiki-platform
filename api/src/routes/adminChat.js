// Console view of live chats: a fallback for answering when WhatsApp is not connected, and a record of every chat.
const express = require('express');
const { z } = require('zod');
const { getDb } = require('../db');
const { requireAdmin, requirePerm, actorOf } = require('../lib/auth');
const { HttpError, bad } = require('../lib/util');
const chat = require('../lib/chat');
const wa = require('../lib/whatsapp');
const r = express.Router();
r.use('/chats', requireAdmin);
const get = async (id) => { const c = await getDb()('chats').where({ id }).first(); if (!c) throw new HttpError(404, 'Chat not found.'); return c; };
const withUser = async (c) => { const u = await getDb()('users').where({ id: c.user_id }).first(); return { ...chat.shape(c), user: u ? { id: u.id, name: chat.who(u), role: chat.roleLabel(u), email: u.email } : null }; };
r.get('/chats', async (req, res) => {
  const db = getDb(); const status = ['open', 'closed'].includes(req.query.status) ? req.query.status : null;
  let q = db('chats'); if (status) q = q.where({ status });
  const cs = await q.orderBy('last_at', 'desc').limit(200);
  const out = []; for (const c of cs) { const last = await db('chat_messages').where({ chat_id: c.id }).whereNot({ sender: 'system' }).orderBy('created_at', 'desc').first(); out.push({ ...(await withUser(c)), last: last ? chat.shapeM(last) : null }); }
  res.json({ chats: out, whatsapp: wa.configured(), open: out.filter((c) => c.status === 'open').length });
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
module.exports = r;
