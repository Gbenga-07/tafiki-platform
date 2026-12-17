// "Finish your identity check": emailed once to a member or a CME who started the Smile ID check and left it
// unfinished for 24 hours. Never to anyone verified, waiting for team review or closed, and never twice.
// Runs every hour from jobs.js. KYC_NUDGE_HOURS changes the wait; KYC_NUDGE=off switches it off.
const { getDb } = require('../db');
const { sendEmail } = require('./mailer');
const K = require('./emailkit');
const marts = require('./marts');
const SUBJECT = 'Finish your identity check';
const hours = () => { const n = Number(process.env.KYC_NUDGE_HOURS); return n > 0 ? n : 24; };
const off = () => /^(off|0|false|no)$/i.test(String(process.env.KYC_NUDGE || '').trim());
const openDay = () => { const d = new Date(process.env.CME_MEMBERS_OPEN || '2027-01-04T00:00:00+01:00'); return !isNaN(d) && Date.now() < d.getTime() ? d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }).replace(',', '') : null; };
const had = async (db, email) => !!(await db('emails').where({ to_email: email, subject: SUBJECT }).first('id'));
const usable = (e) => e && !/@closed\.tafiki\.invalid$/i.test(e) && !marts.isPlaceholderEmail(e);
const STEPS = ['Enter your NIN and take a clear selfie in good light, or choose your bank account.', 'Use your full name exactly as it is on your NIN or bank account. If your name on Tafiki is different, reply to this email and we will correct it first.', 'It takes about two minutes and is checked at once.'];

async function run() {
  if (off()) return { members: 0, cmes: 0 };
  const db = getDb(); const before = new Date(Date.now() - hours() * 3600e3); const day = openDay(); let members = 0, cmes = 0;
  // the latest check decides: still pending, and started at least 24 hours ago
  const users = await db('users').where({ role: 'investor' }).whereNot({ status: 'closed' }).whereNotIn('kyc_status', ['verified', 'review']).select('id', 'name', 'email');
  for (const u of users) {
    if (!usable(u.email)) continue;
    const c = await db('kyc_checks').where({ user_id: u.id }).orderBy('created_at', 'desc').first('status', 'created_at');
    if (!c || c.status !== 'pending' || new Date(c.created_at) > before || (await had(db, u.email))) continue;
    try {
      await sendEmail({ to: u.email, name: K.first(u), category: 'account', ref: u.id, subject: SUBJECT, title: 'Your identity check is not finished',
        lead: `You started your identity check with Smile ID but did not finish it, so your Tafiki account is **not verified yet**.${day ? ` Tafiki opens for members on **${day}**, and you need to be verified to buy FOODCORE Mart Units.` : ' You need to be verified to buy FOODCORE Mart Units.'}`,
        next: ['Sign in and tap **Verify your identity** on your dashboard.', ...STEPS], cta: { label: 'Verify your identity', url: K.link('me') } });
      members++;
    } catch (e) { /* one bad address must not stop the rest */ }
  }
  const M = require('./marketers');
  const ms = await db('marketers').where({ email_verified: true }).whereIn('status', ['pending', 'active']).whereNotIn('kyc_status', ['verified', 'review']).select('id', 'name', 'email', 'code');
  for (const m of ms) {
    if (!usable(m.email)) continue;
    const c = await db('marketer_kyc_checks').where({ marketer_id: m.id }).orderBy('created_at', 'desc').first('status', 'created_at');
    if (!c || c.status !== 'pending' || new Date(c.created_at) > before || (await had(db, m.email))) continue;
    try {
      await sendEmail({ to: m.email, name: K.first(m), category: 'account', team: 'Tafiki Marketing', ref: M.codeLabel(m.code), subject: SUBJECT, title: 'Your identity check is not finished',
        lead: 'You started your identity check with Smile ID but did not finish it, so your Company Marketing Executive account is **not open yet**. Once you are verified, you get your personal link and can start sharing it.',
        next: ['Sign in to your CME portal and tap **Verify my identity**.', ...STEPS], cta: { label: 'Verify my identity', url: M.portalUrl() } });
      cmes++;
    } catch (e) { /* carry on */ }
  }
  return { members, cmes };
}
module.exports = { run, SUBJECT };
