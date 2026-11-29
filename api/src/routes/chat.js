// Live chat for signed-in members and marts. The app polls for new messages every few seconds.
const express = require('express');
const { z } = require('zod');
const { getDb } = require('../db');
const { requireUser } = require('../lib/auth');
const { HttpError } = require('../lib/util');
const chat = require('../lib/chat');
const r = express.Router();
r.use(requireUser);
const mine = async (req) => { const c = await getDb()('chats').where({ id: req.params.id, user_id: req.user.id }).first(); if (!c) throw new HttpError(404, 'Chat not found.'); return c; };
// the open chat (if any) with its messages, or the most recent closed one so the member can see it ended
r.get('/', async (req, res) => {
  const c = (await chat.openFor(req.user.id)) || null;
  res.json({ chat: chat.shape(c), messages: c ? await chat.messages(c.id) : [], online: true });
});
r.post('/messages', async (req, res) => {
  const d = z.object({ body: z.string().max(2000), topic: z.string().max(80).optional() }).parse(req.body || {});
  res.status(201).json(await chat.post(req.user, d.body, d.topic));
});
r.get('/:id/messages', async (req, res) => {
  const c = await mine(req); const after = req.query.after && !isNaN(Date.parse(req.query.after)) ? req.query.after : null;
  res.json({ chat: chat.shape(c), messages: await chat.messages(c.id, after) });
});
r.post('/:id/close', async (req, res) => {
  const c = await mine(req);
  if (c.status === 'open') await chat.close(c, 'member');
  res.json({ chat: chat.shape(await getDb()('chats').where({ id: c.id }).first()), messages: await chat.messages(c.id) });
});
module.exports = r;
