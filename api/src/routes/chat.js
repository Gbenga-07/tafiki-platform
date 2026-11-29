// Live chat for signed-in members and marts. The app polls for new messages every few seconds.
const express = require('express');
const { z } = require('zod');
const { getDb } = require('../db');
const { requireUser } = require('../lib/auth');
const { HttpError } = require('../lib/util');
const chat = require('../lib/chat');
const ew = require('../lib/ewaife');
const r = express.Router();
r.use(requireUser);
const mine = async (req) => { const c = await getDb()('chats').where({ id: req.params.id, user_id: req.user.id }).first(); if (!c) throw new HttpError(404, 'Chat not found.'); return c; };
// the open chat (if any) with its messages, or the most recent closed one so the member can see it ended
r.get('/', async (req, res) => {
  const c = (await chat.openFor(req.user.id)) || null;
  res.json({ chat: chat.shape(c), waContinue: c && c.wa_direct ? await chat.waLinks(c, req.user) : null, messages: c ? await chat.messages(c.id) : [], online: true, assistant: { name: ew.NAME, on: ew.enabled() }, phone: req.user.phone ? chat.pretty(chat.normPhone(req.user.phone) || '') : null });
});
r.post('/messages', async (req, res) => {
  const d = z.object({ body: z.string().max(2000), topic: z.string().max(80).optional() }).parse(req.body || {});
  res.status(201).json(await chat.post(req.user, d.body, d.topic));
});
// a past chat by its code (C-1007), for the member's own transcript, with a PDF copy
const byCode = async (req) => { const c = await getDb()('chats').where({ code: String(req.params.code || '').toUpperCase(), user_id: req.user.id }).first(); if (!c) throw new HttpError(404, 'Chat not found.'); return c; };
r.get('/history/:code', async (req, res) => { const c = await byCode(req); const t = await chat.transcriptData(c, req.user); res.json({ chat: chat.shape(c), answeredBy: t.answeredBy, messages: await chat.messages(c.id) }); });
r.get('/history/:code/transcript.pdf', async (req, res) => {
  const c = await byCode(req); const body = await require('../lib/pdf').transcriptPdf(await chat.transcriptData(c, req.user));
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="Tafiki-Chat-Transcript-${c.code}.pdf"`, 'Cache-Control': 'private, no-store' }).send(body);
});
r.get('/:id/messages', async (req, res) => {
  const c = await mine(req); const after = req.query.after && !isNaN(Date.parse(req.query.after)) ? req.query.after : null;
  res.json({ chat: chat.shape(c), waContinue: c.wa_direct && c.status === 'open' ? await chat.waLinks(c, req.user) : null, messages: await chat.messages(c.id, after) });
});
r.post('/:id/close', async (req, res) => {
  const c = await mine(req);
  if (c.status === 'open') await chat.close(c, 'member');
  res.json({ chat: chat.shape(await getDb()('chats').where({ id: c.id }).first()), messages: await chat.messages(c.id) });
});
// confirm the WhatsApp number before the chat goes to the Tafiki team: { confirm: true } for the registered phone, or { phone }
r.post('/:id/whatsapp', async (req, res) => {
  const d = z.object({ confirm: z.boolean().optional(), phone: z.string().max(30).optional() }).parse(req.body || {});
  const c = await mine(req);
  if (c.status !== 'open' || c.mode !== 'confirm_phone') throw new HttpError(400, 'This chat is not waiting for a WhatsApp number.');
  const raw = d.phone && d.phone.trim() ? d.phone : d.confirm ? req.user.phone : null;
  if (!raw || !chat.normPhone(raw)) throw new HttpError(400, 'Enter a valid WhatsApp number, for example 0803 123 4567.');
  await chat.confirmPhone(c, req.user, raw);
  const c2 = await getDb()('chats').where({ id: c.id }).first();
  res.json({ chat: chat.shape(c2), waContinue: c2.wa_direct ? await chat.waLinks(c2, req.user) : null, messages: await chat.messages(c.id) });
});
module.exports = r;
