// Console: every tester, their details and all their feedback (only the Tafiki team sees this).
const express = require('express');
const z = require('zod');
const { getDb } = require('../db');
const { HttpError, bad } = require('../lib/util');
const { requireAdmin, requirePerm } = require('../lib/auth');
const { getSetting, putSetting } = require('../lib/settings');
const T = require('../lib/testing');
const r = express.Router();
r.use(requireAdmin);
const iso = (d) => (d == null ? null : new Date(typeof d === 'string' && /^\d+$/.test(d) ? Number(d) : d).toISOString());
async function full(t, withFb) {
  const fb = await getDb()('tester_feedback').where({ tester_id: t.id }).select('task', 'outcome', 'ease', 'notes', 'shot_type', 'updated_at');
  const done = fb.filter((f) => f.outcome).length; const ov = t.overall ? JSON.parse(t.overall) : null;
  const eases = fb.map((f) => f.ease).filter(Boolean);
  return { id: t.id, name: t.name, email: t.email, phone: t.phone, city: t.city, device: t.device, interest: t.interest, status: t.status, joinedAt: iso(t.created_at), lastSeenAt: iso(t.last_seen_at),
    done, of: T.TASKS.length, issues: fb.filter((f) => f.outcome === 'failed' || f.outcome === 'partly').length, avgEase: eases.length ? Math.round((eases.reduce((a, b) => a + b, 0) / eases.length) * 10) / 10 : null,
    overall: ov, overallAt: iso(t.overall_at),
    feedback: withFb ? fb.map((f) => ({ task: f.task, outcome: f.outcome, ease: f.ease, notes: f.notes || '', hasShot: !!f.shot_type, updatedAt: iso(f.updated_at) })) : undefined };
}
r.get('/', async (req, res) => {
  const rows = await getDb()('testers').orderBy('created_at', 'asc');
  const testers = []; for (const t of rows) testers.push(await full(t, true));
  const s = await T.settings(); const act = testers.filter((t) => t.status === 'active');
  res.json({ testers, settings: s, taken: act.length, left: s.spots ? Math.max(0, s.spots - act.length) : null, tasks: T.TASKS, link: `${String(require('../config').appUrl).replace(/\/$/, '')}/testing` });
});
r.get('/:id/shot/:task', async (req, res) => {
  const f = await getDb()('tester_feedback').where({ tester_id: req.params.id, task: String(req.params.task) }).first();
  if (!f || !f.shot_type) throw new HttpError(404, 'No screenshot.');
  res.set({ 'Content-Type': f.shot_type, 'Cache-Control': 'private, no-store', 'Cross-Origin-Resource-Policy': 'cross-origin' }).send(Buffer.from(f.shot));
});
r.put('/settings', requirePerm('members'), async (req, res) => {
  const d = z.object({ open: z.boolean().optional(), spots: z.number().int().min(0).max(1000).optional(), notes: z.string().max(4000).optional() }).parse(req.body || {});
  const cur = await getSetting('testing'); await putSetting('testing', { ...cur, ...d }); res.json({ settings: await T.settings() });
});
// remove a tester (frees their spot; their feedback is kept for the record) or bring them back
r.post('/:id/remove', requirePerm('members'), async (req, res) => { const n = await getDb()('testers').where({ id: req.params.id }).update({ status: 'removed', token_hash: T.hash(T.newToken()) }); if (!n) throw new HttpError(404, 'Tester not found.'); res.json({ ok: true }); });
r.post('/:id/restore', requirePerm('members'), async (req, res) => {
  const s = await T.settings(); if (s.spots && (await T.taken()) >= s.spots) throw bad('The tester group is full. Raise the limit first.');
  const t = await getDb()('testers').where({ id: req.params.id }).first(); if (!t) throw new HttpError(404, 'Tester not found.');
  const tk = T.newToken(); await getDb()('testers').where({ id: t.id }).update({ status: 'active', token_hash: T.hash(tk) }); await T.welcome(t, tk, true); res.json({ ok: true });
});
module.exports = r;
