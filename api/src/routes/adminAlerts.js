// Owner alerts: who gets an email when someone registers or buys units (Console > Terms and Settings > Owner alerts).
const express = require('express');
const { z } = require('zod');
const { requireAdmin, requirePerm, actorOf } = require('../lib/auth');
const { bad } = require('../lib/util');
const { getSetting, putSetting } = require('../lib/settings');
const { emails } = require('../lib/alerts');
const activity = require('../lib/activity');
const r = express.Router();
r.use(requireAdmin);
const out = (s) => ({ emails: emails(s).join(', '), registrations: !!s.registrations, purchases: !!s.purchases });
r.get('/', async (req, res) => res.json(out(await getSetting('alerts'))));
r.put('/', requirePerm('settings'), async (req, res) => {
  const d = z.object({ emails: z.string().max(400), registrations: z.boolean(), purchases: z.boolean() }).parse(req.body || {});
  const list = String(d.emails).split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  if (list.some((x) => !/^\S+@\S+\.\S+$/.test(x))) throw bad('Check the email addresses: one of them is not valid.');
  if (list.length > 5) throw bad('Up to 5 email addresses.');
  if ((d.registrations || d.purchases) && !list.length) throw bad('Add at least one email address, or turn both alerts off.');
  await putSetting('alerts', { emails: list.join(', '), registrations: d.registrations, purchases: d.purchases });
  await activity.log(actorOf(req), 'settings.alerts_updated', { type: 'settings', id: 'alerts' }, { emails: list.length, registrations: d.registrations, purchases: d.purchases });
  res.json(out(await getSetting('alerts')));
});
module.exports = r;
