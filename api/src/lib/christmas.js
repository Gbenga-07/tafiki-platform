// The Christmas greeting (25 December 2026), with a reminder of the 4 January opening: everyone registered (member, mart or CME,
// verified or not, email confirmed or not) and the Tafiki team. One email per address, once. Only closed, suspended and rejected accounts are left out.
const { getDb } = require('../db');
const { sendEmail } = require('./mailer');
const K = require('./emailkit');
const M = require('./marketers');
const marts = require('./marts');
const SUBJECT = 'Merry Christmas from Foodcore by Tafiki';
const usable = (e) => !!e && /@/.test(e) && !/@closed\.tafiki\.invalid$/i.test(e) && !marts.isPlaceholderEmail(e);
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || 'there';
const wish = 'May your home be warm today, your table full, and everyone you love close by.';
const share = 'And if someone on your street has a little less this year, share a plate with them. Good food is always better shared.';
const MESSAGE = {
  member: { lead: 'From all of us at FOODCORE and Tafiki, **Merry Christmas** to you and your family.', paragraphs: ['This year you became part of something we care about deeply: good food, at a fair price, on your way home. You believed in it early, and we do not take that for granted. **Thank you.**', wish, share, 'Enjoy your day. When you are ready, here is a small reminder for the new year.'] },
  mart: { lead: 'From all of us at FOODCORE and Tafiki, **Merry Christmas** to you, your family and everyone at your mart.', paragraphs: ['A mart is more than shelves. It is where a tired neighbour stops on the way home and leaves with enough for everyone. Thank you for being that place, and for being part of the FOODCORE family. **We are grateful for you.**', wish, share, 'Enjoy your day. When you are ready, here is a small reminder for the new year.'] },
  cme: { lead: 'From all of us at FOODCORE and Tafiki, **Merry Christmas** to you and your family.', paragraphs: ['As a Company Marketing Executive, you carry our story to people we have not met yet. Thank you for every call, every message and every conversation. **You are helping good food reach more homes.**', wish, share, 'For today, rest and enjoy your people. When you are ready, here is a small reminder for the new year.'] },
  friend: { lead: 'From all of us at FOODCORE and Tafiki, **Merry Christmas** to you and your family.', paragraphs: ['This year we set out to bring good food, at a fair price, to people on their way home. We did not do it alone. **Thank you for standing with us.**', wish, share, 'Enjoy your day. When you are ready, here is a small reminder for the new year.'] },
  team: { lead: '**Merry Christmas** to you and your family.', paragraphs: ['Behind every page, every order and every reply is someone on this team who cared enough to get it right. Thank you for the late nights, the patience and the belief that brought FOODCORE and Tafiki this far. **None of this happens without you.**', wish, share, 'For today, rest and enjoy your people. When you are back, here is a small reminder.'] },
};
const DAY = 'Monday 4 January 2027';
// The reminder: the date, then only the steps this person still has to take.
function ready(kind, r = {}) {
  const email = r.email_verified ? [] : ['**Confirm your email address.** Tap the link we sent you when you registered. If it has expired, sign in and ask for a new one.'];
  const idc = r.kyc_status === 'verified' || r.kyc_status === 'review' ? [] : ['**Verify your identity** from your dashboard. Use your full name exactly as it is on your NIN or bank account.'];
  if (kind === 'member') return { text: `FOODCORE Mart Units open to members on **${DAY}**. Units go first come, first served, so please be prepared.`, items: [...email, ...idc, '**Choose your package** ahead of time, from 1 unit to 50 units.', '**Plan your payment.** Each unit is ₦1,000,000. Your first stake also carries the yearly cooperative membership fee.', `**Sign in on ${DAY}** and choose your units.`], cta: { label: 'Sign in and get ready', url: K.link('login') } };
  if (kind === 'mart') return { text: `Tafiki opens to members on **${DAY}**. Please be prepared for the new season.`, items: [...email, '**Sign in to your mart portal** and check that your phone number and mart details are correct.', '**Make sure the right people can be reached** at your mart from that day.'], cta: { label: 'Open my mart portal', url: K.link('login') } };
  if (kind === 'cme') return { text: `Tafiki opens to members on **${DAY}**. Units go first come, first served, so please prepare yourself and the people you are bringing in.`, items: [...email, ...idc, '**Share your CME link** with people who want to co-own a FOODCORE Mart.', `**Help them sign up and get verified before ${DAY}**, so they are ready to buy on the day.`], cta: { label: 'Open my CME portal', url: M.portalUrl() } };
  if (kind === 'friend') return { text: `FOODCORE Mart Units open to members on **${DAY}**. Units go first come, first served, so please be prepared.`, items: ['**Sign in, or create your account**, and verify your identity before the day. Use your full name exactly as it is on your NIN or bank account.', '**Choose your package** ahead of time, from 1 unit to 50 units.', '**Plan your payment.** Each unit is ₦1,000,000. Your first stake also carries the yearly cooperative membership fee.', `**Sign in on ${DAY}** and choose your units.`], cta: { label: 'Get ready on tafiki.com', url: K.link('login') } };
  return { text: `Tafiki opens to members on **${DAY}**. Let us be ready for them.`, items: ['**Clear waiting identity checks and incomplete registrations** in the console before the day.', '**Be available on the day** to answer members, marts and CMEs quickly.'], cta: { label: 'Open the console', url: K.consoleLink('') } };
}
const mail = (kind, r) => { const R = ready(kind, r);
  return { to: r.email, name: firstName(r.name), fullName: r.name, category: 'account', ref: r.id, subject: SUBJECT, title: 'Merry Christmas!', tag: "Season's greetings", icon: 'xmas', preheader: `A warm wish for you and your family, and a reminder: we open on ${DAY}.`,
    ...MESSAGE[kind], paragraphs: [...MESSAGE[kind].paragraphs], blocks: [{ type: 'note', tone: 'warn', title: 'Save the date', text: R.text }, { type: 'list', title: 'Be ready for 4 January', items: R.items }], cta: R.cta,
    help: false, signoff: 'With love and gratitude', team: 'The FOODCORE and Tafiki family', sig: 'Foodcore, on your way home', footNote: 'You are receiving this because you registered with Tafiki, work with us or are a friend of FOODCORE. Tafiki will never ask for your password, PIN or one-time code.' }; };
// Everyone registered whose account is open. A person who is also a CME or on the team gets one email.
// extra: more people named on the command line, [{ name, email }]. Anyone already registered gets their own version instead.
async function people(extra = []) {
  const db = getDb(); const out = [], seen = new Set(); let already = 0;
  const done = new Set((await db('emails').where({ subject: SUBJECT }).whereNotIn('status', ['failed', 'queued']).select('to_email')).map((e) => String(e.to_email).toLowerCase()));
  const add = (kind, r) => { const e = String(r.email || '').toLowerCase(); if (!usable(e) || seen.has(e)) return; seen.add(e); if (done.has(e)) { already++; return; } out.push({ kind, id: r.id, name: r.name, email: r.email, row: r }); };
  for (const u of await db('users').where({ status: 'active' }).orderBy('created_at')) add(u.role === 'retailer' ? 'mart' : 'member', u);
  for (const m of await db('marketers').whereIn('status', ['active', 'pending']).orderBy('created_at')) add('cme', m);
  for (const a of await db('admins').where({ status: 'active' })) add('team', a);
  extra.forEach((x) => add('friend', { id: null, name: x.name, email: x.email }));
  return { list: out, already, unverified: out.filter((p) => !['team', 'friend'].includes(p.kind) && !(p.row.email_verified && (p.kind === 'mart' || p.row.kyc_status === 'verified'))).length };
}
const send = (p) => sendEmail(mail(p.kind, p.row));
const test = (email) => sendEmail({ ...mail('friend', { id: null, name: '', email }), subject: 'Test: ' + SUBJECT, notify: false });
module.exports = { test, SUBJECT, MESSAGE, mail, people, send };
