// tafiki.com/testing: join the tester group, then read and update only your own feedback with your private token.
const express = require('express');
const z = require('zod');
const { getDb } = require('../db');
const { uuid, bad, HttpError } = require('../lib/util');
const T = require('../lib/testing');
const r = express.Router();
const tokenOf = (req) => String(req.get('X-Tester-Token') || req.query.t || '').trim();
async function me(req) {
  const tk = tokenOf(req); if (!tk || tk.length < 20) throw new HttpError(401, 'Open your private tester link to continue.');
  const t = await getDb()('testers').where({ token_hash: T.hash(tk), status: 'active' }).first();
  if (!t) throw new HttpError(401, 'This tester link is no longer active. Ask for a new link on tafiki.com/testing.');
  return t;
}
const shapeFb = (f) => ({ task: f.task, outcome: f.outcome, ease: f.ease, notes: f.notes || '', hasShot: !!f.shot_type, updatedAt: new Date(f.updated_at).toISOString() });
async function mine(t) {
  const fb = await getDb()('tester_feedback').where({ tester_id: t.id }).select('task', 'outcome', 'ease', 'notes', 'shot_type', 'updated_at');
  return { tester: { name: t.name, email: t.email, phone: t.phone, city: t.city, device: t.device, interest: t.interest, joinedAt: new Date(t.created_at).toISOString() }, feedback: fb.map(shapeFb), overall: t.overall ? JSON.parse(t.overall) : null };
}
r.get('/info', async (req, res) => { const s = await T.settings(); const n = await T.taken(); res.json({ open: s.open, spots: s.spots, taken: n, left: s.spots ? Math.max(0, s.spots - n) : null, notes: s.notes, tasks: T.TASKS }); });
r.post('/join', async (req, res) => {
  const d = z.object({ name: z.string().trim().min(2).max(120), email: z.string().trim().toLowerCase().email().max(190), phone: z.string().trim().min(7).max(40), city: z.string().trim().max(80).optional().default(''),
    device: z.string().trim().max(60).optional().default(''), interest: z.enum(['member', 'mart', 'both']).optional().default('member'), consent: z.literal(true, { errorMap: () => ({ message: 'Please tick the box to agree.' }) }) }).parse(req.body || {});
  const db = getDb(); const s = await T.settings();
  const ex = await db('testers').where({ email: d.email }).first();
  if (ex && ex.status === 'active') { const tk = T.newToken(); await db('testers').where({ id: ex.id }).update({ token_hash: T.hash(tk) }); await T.welcome(ex, tk, true); return res.status(200).json({ already: true, message: 'You are already a tester. We have emailed you a new private link.' }); }
  if (!s.open) throw new HttpError(409, 'Tester sign-up is closed at the moment.');
  if (s.spots && (await T.taken()) >= s.spots) throw new HttpError(409, 'The tester group is full. Thank you for your interest!');
  const tk = T.newToken(); const row = { name: d.name, phone: d.phone, city: d.city, device: d.device, interest: d.interest, token_hash: T.hash(tk), status: 'active', created_at: new Date(), last_seen_at: new Date() };
  if (ex) await db('testers').where({ id: ex.id }).update({ ...row, overall: null, overall_at: null }); else await db('testers').insert({ id: uuid(), email: d.email, ...row });
  const t = await db('testers').where({ email: d.email }).first();
  await T.welcome(t, tk, false);
  res.status(201).json({ token: tk, ...(await mine(t)) });
});
// lost link: a new one by email (same answer whether or not the email is a tester, so emails cannot be fished)
r.post('/link', async (req, res) => {
  const email = String((req.body || {}).email || '').trim().toLowerCase();
  const t = email && (await getDb()('testers').where({ email, status: 'active' }).first());
  if (t) { const tk = T.newToken(); await getDb()('testers').where({ id: t.id }).update({ token_hash: T.hash(tk) }); await T.welcome(t, tk, true); }
  res.json({ message: 'If that email belongs to a tester, a new private link is on its way.' });
});
// The whole form in one go: tester details, feedback on any of the 20 processes, and final thoughts.
// A first submission creates the tester; sending it again with the private token updates it. If the email has
// already been used without the token, nothing is overwritten: a link to edit the earlier answers is emailed instead.
const FB = z.object({ task: z.string().max(30), outcome: z.enum(['worked', 'partly', 'failed', 'skipped']).nullable().optional(), ease: z.number().int().min(1).max(5).nullable().optional(), notes: z.string().max(4000).optional().default(''), shot: z.string().max(4_500_000).nullable().optional() });
const OVERALL = z.object({ rating: z.number().int().min(1).max(5).nullable().optional(), recommend: z.number().int().min(0).max(10).nullable().optional(), liked: z.string().max(3000).optional().default(''), confusing: z.string().max(3000).optional().default(''), bugs: z.string().max(3000).optional().default(''), ideas: z.string().max(3000).optional().default(''), invest: z.enum(['yes', 'maybe', 'no']).nullable().optional() });
r.post('/submit', async (req, res) => {
  const d = z.object({ name: z.string().trim().min(2).max(120), email: z.string().trim().toLowerCase().email().max(190), phone: z.string().trim().min(7).max(40), city: z.string().trim().max(80).optional().default(''),
    device: z.string().trim().max(60).optional().default(''), interest: z.enum(['member', 'mart', 'both']).optional().default('member'), consent: z.literal(true, { errorMap: () => ({ message: 'Please tick the box to agree.' }) }),
    feedback: z.array(FB).max(40).optional().default([]), overall: OVERALL.optional() }).parse(req.body || {});
  const answered = d.feedback.filter((f) => f.outcome && T.ALL_KEYS.includes(f.task));
  if (!answered.length && !(d.overall && d.overall.rating)) throw bad('Please give feedback on at least one process before you submit.');
  const db = getDb(); const s = await T.settings(); const tk0 = tokenOf(req);
  let t = await db('testers').where({ email: d.email }).first();
  if (t && t.status === 'active' && !(tk0 && T.hash(tk0) === t.token_hash)) { const tk = T.newToken(); await db('testers').where({ id: t.id }).update({ token_hash: T.hash(tk) }); await T.welcome(t, tk, true); throw new HttpError(409, 'Feedback from this email was already sent. We’ve emailed you a link to view and change it.'); }
  if (!t || t.status !== 'active') { if (!s.open) throw new HttpError(409, 'Tester feedback is closed at the moment.'); if (s.spots && (await T.taken()) >= s.spots) throw new HttpError(409, 'The tester group is full. Thank you for your interest!'); }
  const tk = (t && t.status === 'active' && tk0) ? tk0 : T.newToken(); const fresh = !t || t.status !== 'active';
  const row = { name: d.name, phone: d.phone, city: d.city, device: d.device, interest: d.interest, token_hash: T.hash(tk), status: 'active', last_seen_at: new Date() };
  if (!t) { await db('testers').insert({ id: uuid(), email: d.email, created_at: new Date(), ...row }); } else await db('testers').where({ id: t.id }).update({ ...row, ...(fresh ? { created_at: new Date() } : {}) });
  t = await db('testers').where({ email: d.email }).first();
  for (const f of d.feedback) {
    if (!T.ALL_KEYS.includes(f.task)) continue;
    const up = { outcome: f.outcome || null, ease: f.ease || null, notes: f.notes || '', updated_at: new Date() };
    if (f.shot === null) { up.shot = null; up.shot_type = null; }
    else if (f.shot) { const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(f.shot); if (!m) throw bad('Screenshots must be JPEG, PNG or WebP images.'); const buf = Buffer.from(m[2], 'base64'); if (buf.length > 3 * 1024 * 1024) throw bad('Please use smaller screenshots (under 3 MB each).'); up.shot = buf; up.shot_type = m[1]; }
    if (!up.outcome && !up.notes && !f.shot && f.shot !== null) { await db('tester_feedback').where({ tester_id: t.id, task: f.task }).whereNull('shot_type').del(); continue; }
    const ex = await db('tester_feedback').where({ tester_id: t.id, task: f.task }).first();
    if (ex) await db('tester_feedback').where({ id: ex.id }).update(up); else await db('tester_feedback').insert({ id: uuid(), tester_id: t.id, task: f.task, ...up });
  }
  if (d.overall && (d.overall.rating || d.overall.liked || d.overall.bugs || d.overall.ideas || d.overall.confusing)) await db('testers').where({ id: t.id }).update({ overall: JSON.stringify(d.overall), overall_at: new Date() });
  if (fresh) await T.welcome(t, tk, false);
  res.status(fresh ? 201 : 200).json({ token: tk, ...(await mine(await db('testers').where({ id: t.id }).first())) });
});
r.get('/me', async (req, res) => { const t = await me(req); await getDb()('testers').where({ id: t.id }).update({ last_seen_at: new Date() }); const s = await T.settings(); res.json({ ...(await mine(t)), notes: s.notes, tasks: T.TASKS }); });
r.put('/me/feedback/:task', async (req, res) => {
  const t = await me(req); const task = String(req.params.task); if (!T.ALL_KEYS.includes(task)) throw bad('Unknown task.');
  const d = z.object({ outcome: z.enum(['worked', 'partly', 'failed', 'skipped']), ease: z.number().int().min(1).max(5).nullable().optional(), notes: z.string().max(4000).optional().default(''), shot: z.string().max(4_500_000).nullable().optional() }).parse(req.body || {});
  const up = { outcome: d.outcome, ease: d.ease || null, notes: d.notes, updated_at: new Date() };
  if (d.shot === null) { up.shot = null; up.shot_type = null; }
  else if (d.shot) { const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(d.shot); if (!m) throw bad('The screenshot must be a JPEG, PNG or WebP image.'); const buf = Buffer.from(m[2], 'base64'); if (buf.length > 3 * 1024 * 1024) throw bad('Please use a smaller screenshot (under 3 MB).'); up.shot = buf; up.shot_type = m[1]; }
  const db = getDb(); const ex = await db('tester_feedback').where({ tester_id: t.id, task }).first();
  if (ex) await db('tester_feedback').where({ id: ex.id }).update(up); else await db('tester_feedback').insert({ id: uuid(), tester_id: t.id, task, ...up });
  res.json(await mine(t));
});
r.get('/me/feedback/:task/shot', async (req, res) => {
  const t = await me(req); const f = await getDb()('tester_feedback').where({ tester_id: t.id, task: String(req.params.task) }).first();
  if (!f || !f.shot_type) throw new HttpError(404, 'No screenshot.');
  res.set({ 'Content-Type': f.shot_type, 'Cache-Control': 'private, no-store', 'Cross-Origin-Resource-Policy': 'cross-origin' }).send(Buffer.from(f.shot));
});
r.put('/me/overall', async (req, res) => {
  const t = await me(req);
  const d = z.object({ rating: z.number().int().min(1).max(5), recommend: z.number().int().min(0).max(10), liked: z.string().max(3000).optional().default(''), confusing: z.string().max(3000).optional().default(''), bugs: z.string().max(3000).optional().default(''), ideas: z.string().max(3000).optional().default(''), invest: z.enum(['yes', 'maybe', 'no']).optional() }).parse(req.body || {});
  await getDb()('testers').where({ id: t.id }).update({ overall: JSON.stringify(d), overall_at: new Date() });
  res.json(await mine(await getDb()('testers').where({ id: t.id }).first()));
});
module.exports = r;
