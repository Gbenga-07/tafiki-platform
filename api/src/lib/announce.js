// "A new mart is open": emailed once when a package opens for funding, to every member and to every approved
// Company Marketing Executive (CME), each with a version written for them. Never to FOODCORE Mart accounts or the
// team; closed accounts and CMEs who are not approved are left out, and a package is never announced twice. Each message also shows in the member's notifications. Sending runs after the console has its
// answer, one member at a time, so a large list cannot slow the console or flood the mail server.
const { getDb } = require('../db');
const { getTerms } = require('./terms');
const { sendEmail } = require('./mailer');
const K = require('./emailkit');
const activity = require('./activity');
const marts = require('./marts');

const cmeRecipients = async (db) => (await db('marketers').where({ status: 'active', email_verified: true }).select('id', 'name', 'email', 'code'))
  .filter((m) => m.email && !/@closed\.tafiki\.invalid$/i.test(m.email));
const recipients = async (db) => (await db('users').where({ role: 'investor' }).whereNot({ status: 'closed' }).select('id', 'name', 'email'))
  .filter((u) => u.email && !/@closed\.tafiki\.invalid$/i.test(u.email) && !marts.isPlaceholderEmail(u.email));

// claims the announcement (so it can only run once), then returns the list to email
async function claim(packageId) {
  const db = getDb(); const p = await db('packages').where({ id: packageId }).first();
  if (!p || p.deleted_at || p.suspended_at || p.stage !== 'funding' || p.announced_at) return null;
  const list = await recipients(db); const cmes = await cmeRecipients(db);
  if (!(await db('packages').where({ id: p.id }).whereNull('announced_at').update({ announced_at: new Date(), announced_to: list.length }))) return null;
  return { p, list, cmes };
}
async function deliver({ p, list, cmes }, actor) {
  const t = await getTerms(); const price = require('./terms').priceOf(p, t); const place = [p.area, p.city].filter(Boolean).join(', '); let sent = 0;
  for (const u of list) {
    try {
      await sendEmail({ to: u.email, name: K.first(u), category: 'units', ref: p.id, subject: `Now open: ${p.name}`, title: 'A new FOODCORE Mart is open',
        lead: `**${p.name}**${place ? ` in ${place}` : ''} is now open for members. There are **${p.units_total} units** at **${K.N(price)}** each, on a first come, first served basis.`,
        hero: { label: 'Now open', value: p.name, sub: `${p.units_total} units · ${K.N(price)} per unit` },
        blocks: [{ type: 'kv', title: 'About this mart', rows: [['FOODCORE Mart', p.name], ['Location', place], ['Units', `${p.units_total}`], ['Price per unit', K.N(price)], ['Planned opening', p.target_open || '']] }],
        next: ['Open the mart on Tafiki to read its details and the terms.', 'Choose your units, sign on screen and pay.', 'Units are held for you only once you start checkout.'],
        cta: { label: 'See open marts', url: K.link('invest') } });
      sent++;
    } catch (e) { /* one bad address must not stop the rest */ }
  }
  // the CME version: the same mart, written for sharing, with their own link and what they earn
  const M = require('./marketers'); const R = await M.rules(); let cmeSent = 0;
  for (const m of cmes || []) {
    try {
      await sendEmail({ to: m.email, name: K.first(m), category: 'account', team: 'Tafiki Marketing', ref: p.id, subject: `New mart to share: ${p.name}`, title: 'A new FOODCORE Mart is open to share',
        lead: `**${p.name}**${place ? ` in ${place}` : ''} is now open. There are **${p.units_total} units** at **${K.N(price)}** each, first come, first served. Share your link now so the people you bring in can get their units before they run out.`,
        hero: { label: 'New mart to share', value: p.name, sub: `${p.units_total} units · ${K.N(price)} per unit` },
        blocks: [{ type: 'kv', title: 'About this mart', rows: [['FOODCORE Mart', p.name], ['Location', place], ['Units', `${p.units_total}`], ['Price per unit', K.N(price)], ['Planned opening', p.target_open || '']] },
          { type: 'link', title: 'Your CME link', label: M.linkFor(m.code), url: M.linkFor(m.code), sub: `Code ${M.codeLabel(m.code)}` }],
        next: ['Share your CME link with people who want to co-own a FOODCORE Mart.', `You earn ${R.commissionPct}% on each member's first stake and ${R.repeatPct}% on every stake after, once their payment is confirmed.`, 'Units go first come, first served, so share early.'],
        cta: { label: 'Open my portal', url: M.portalUrl ? M.portalUrl() : K.link('cme') } });
      cmeSent++;
    } catch (e) { /* one bad address must not stop the rest */ }
  }
  await activity.log(actor || { type: 'system', name: 'Tafiki' }, 'package.announced', { type: 'package', id: p.id }, { name: p.name, members: list.length, sent, cmes: (cmes || []).length, cmeSent });
  return sent;
}
// Returns how many members will be emailed (and, through announceCounts, how many CMEs). In tests the emails are sent before returning so they can be checked.
async function announceCounts(packageId, actor) {
  const job = await claim(packageId); if (!job) return { members: 0, cmes: 0 };
  if (process.env.NODE_ENV === 'test') await deliver(job, actor);
  else setImmediate(() => deliver(job, actor).catch(() => {}));
  return { members: job.list.length, cmes: job.cmes.length };
}
const announcePackage = async (packageId, actor) => (await announceCounts(packageId, actor)).members;
module.exports = { announcePackage, announceCounts, recipients, cmeRecipients };
