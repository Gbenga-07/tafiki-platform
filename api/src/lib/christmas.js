// The Christmas greeting (25 December 2026): every member, mart and CME, and the Tafiki team. One email per address, once.
const { getDb } = require('../db');
const { sendEmail } = require('./mailer');
const marts = require('./marts');
const SUBJECT = 'Merry Christmas from Foodcore by Tafiki';
const usable = (e) => !!e && /@/.test(e) && !/@closed\.tafiki\.invalid$/i.test(e) && !marts.isPlaceholderEmail(e);
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || 'there';
const wish = 'May your home be warm today, your table full, and everyone you love close by.';
const share = 'And if someone on your street has a little less this year, share a plate with them. Good food is always better shared.';
const MESSAGE = {
  member: { lead: 'From all of us at FOODCORE and Tafiki, **Merry Christmas** to you and your family.', paragraphs: ['This year you became part of something we care about deeply: good food, at a fair price, on your way home. You believed in it early, and we do not take that for granted. **Thank you.**', wish, share, 'We open to members on **Monday 4 January 2027**, and we cannot wait to begin the journey with you.', 'Until then, rest, laugh and enjoy your day. You have earned it.'] },
  mart: { lead: 'From all of us at FOODCORE and Tafiki, **Merry Christmas** to you, your family and everyone at your mart.', paragraphs: ['A mart is more than shelves. It is where a tired neighbour stops on the way home and leaves with enough for everyone. Thank you for being that place, and for being part of the FOODCORE family. **We are grateful for you.**', wish, share, 'We look forward to serving your neighbourhood together in 2027. Until then, rest, laugh and enjoy your day.'] },
  cme: { lead: 'From all of us at FOODCORE and Tafiki, **Merry Christmas** to you and your family.', paragraphs: ['As a Company Marketing Executive, you carry our story to people we have not met yet. Thank you for every call, every message and every conversation. **You are helping good food reach more homes.**', wish, share, 'We open to members on **Monday 4 January 2027**, and we are proud to start the new year with you on our side.', 'For today, put the phone down, rest and enjoy your people. You have earned it.'] },
  team: { lead: '**Merry Christmas** to you and your family.', paragraphs: ['Behind every page, every order and every reply is someone on this team who cared enough to get it right. Thank you for the late nights, the patience and the belief that brought FOODCORE and Tafiki this far. **None of this happens without you.**', wish, share, 'We open to members on **Monday 4 January 2027**. For today, rest, laugh and enjoy your people. You have earned it.'] },
};
const mail = (kind, to, name, ref) => ({ to, name: firstName(name), fullName: name, category: 'account', ref, subject: SUBJECT, title: 'Merry Christmas!', tag: "Season's greetings", icon: 'xmas', preheader: 'A warm wish for you and your family, with our thanks.',
  ...MESSAGE[kind], paragraphs: [...MESSAGE[kind].paragraphs], help: false, signoff: 'With love and gratitude', team: 'The FOODCORE and Tafiki family', sig: 'Foodcore, on your way home', footNote: 'You are receiving this greeting because you are part of the FOODCORE and Tafiki family. Tafiki will never ask for your password, PIN or one-time code.' });
// Everyone with an open account and a confirmed email address. A person who is also a CME or on the team gets one email.
async function people() {
  const db = getDb(); const out = [], seen = new Set(); let unconfirmed = 0, already = 0;
  const done = new Set((await db('emails').where({ subject: SUBJECT }).whereNotIn('status', ['failed', 'queued']).select('to_email')).map((e) => String(e.to_email).toLowerCase()));
  const add = (kind, r, ok = true) => { const e = String(r.email || '').toLowerCase(); if (!usable(e) || seen.has(e)) return; if (!ok) { unconfirmed++; return; } seen.add(e); if (done.has(e)) { already++; return; } out.push({ kind, id: r.id, name: r.name, email: r.email }); };
  for (const u of await db('users').where({ status: 'active' }).orderBy('created_at')) add(u.role === 'retailer' ? 'mart' : 'member', u, !!u.email_verified);
  for (const m of await db('marketers').whereIn('status', ['active', 'pending']).orderBy('created_at')) add('cme', m, !!m.email_verified);
  for (const a of await db('admins').where({ status: 'active' })) add('team', a);
  return { list: out, unconfirmed, already };
}
const send = (p) => sendEmail(mail(p.kind, p.email, p.name, p.id));
module.exports = { SUBJECT, MESSAGE, mail, people, send };
