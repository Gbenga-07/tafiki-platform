// Console > HOB, the AI Head of Business: the conversation, the actions it has prepared (confirmed here by a
// Super Admin), its reports and its pause switch. See lib/hob.js for what HOB may and may not do.
const express = require('express');
const { z } = require('zod');
const { requireAdmin, requirePerm } = require('../lib/auth');
const { bad, HttpError } = require('../lib/util');
const hob = require('../lib/hob');
const r = express.Router();
r.use(requireAdmin);
const superOnly = (req, res, next) => (req.admin.role === 'Super Admin' ? next() : next(new HttpError(403, 'Only a Super Admin can do this.')));
const limit = new Map();
r.post('/hob/ask', async (req, res) => {
  const k = req.admin.id, now = Date.now(), hits = (limit.get(k) || []).filter((t) => now - t < 60000); if (hits.length >= 15) return res.status(429).json({ error: 'Too many questions at once. Wait a minute.' }); hits.push(now); limit.set(k, hits);
  res.json(await hob.ask(req.admin, (req.body && req.body.messages) || []));
});
r.get('/hob/status', async (req, res) => res.json(await hob.status(req.admin)));
r.get('/hob/actions', async (req, res) => res.json({ actions: await hob.listActions(req.query.status ? String(req.query.status).slice(0, 12) : null) }));
r.post('/hob/actions/:id/confirm', superOnly, async (req, res) => res.json({ action: await hob.confirmAction(req.params.id, req.admin) }));
r.post('/hob/actions/:id/decline', superOnly, async (req, res) => res.json({ action: await hob.declineAction(req.params.id, req.admin) }));
// The figures and chart series as they stand now, for the HOB reports page: the last day (7 daily bars) or 7 days (8 weekly bars).
r.get('/hob/figures', async (req, res) => { const f = await hob.figures(String(req.query.days) === '7' ? 7 : 1); res.json({ figures: f, priorities: hob.rulePriorities(f) }); });
r.get('/hob/reports', async (req, res) => res.json({ reports: await hob.listReports() }));
// Send a brief or the weekly report now (it also goes by itself each morning, Lagos time).
r.post('/hob/reports', requirePerm('settings'), async (req, res) => {
  const d = z.object({ kind: z.enum(['daily', 'weekly']) }).parse(req.body || {});
  const out = await hob.sendReport(d.kind, { force: true }); if (out.reason === 'paused') throw bad('The Head of Business is paused. Switch it back on first.');
  res.json(out);
});
// The pause switch stops everything HOB does. Only a Super Admin can use it.
r.put('/hob/settings', superOnly, async (req, res) => {
  const d = z.object({ paused: z.boolean().optional(), dailyBrief: z.boolean().optional(), weeklyReport: z.boolean().optional(), emails: z.string().max(400).optional(), briefHour: z.number().int().min(0).max(23).optional(), monthlyUnitTarget: z.number().int().min(0).max(100000).optional() }).parse(req.body || {});
  if (d.emails !== undefined) { const list = d.emails.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean); if (list.some((x) => !/^\S+@\S+\.\S+$/.test(x))) throw bad('Check the email addresses: one of them is not valid.'); if (list.length > 5) throw bad('Up to 5 email addresses.'); d.emails = list.join(', '); }
  await hob.saveSettings(d, req.admin);
  res.json(await hob.status(req.admin));
});
module.exports = r;
