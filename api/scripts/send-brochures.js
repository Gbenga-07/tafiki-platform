// Catch-up for people already on the platform when the brochures were added (18 Dec 2026).
//   npm run send-brochures              lists who would get what (sends nothing)
//   npm run send-brochures -- --send    sends
// Verified CMEs (approved, identity verified): one email with the CME Remuneration Package and the Mart Unit Offer.
// Every member, verified or not: one email with the Mart Unit Offer. New members get it in their welcome email, and new CMEs
// get theirs right after approval, so this is only for those who joined before. Nobody gets either twice.
require('dotenv').config({ quiet: true });
const { getDb } = require('../src/db');
const { sendEmail } = require('../src/lib/mailer');
const K = require('../src/lib/emailkit');
const M = require('../src/lib/marketers');
const marts = require('../src/lib/marts');
const send = process.argv.includes('--send');
const MEMBER_SUBJECT = 'Your FOODCORE Mart Unit Offer';
const usable = (e) => e && !/@closed\.tafiki\.invalid$/i.test(e) && !marts.isPlaceholderEmail(e);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const db = getDb();
  const cmes = []; for (const m of await db('marketers').where({ status: 'active', kyc_status: 'verified', email_verified: true }).orderBy('created_at', 'asc')) if (usable(m.email) && !(await M.hadPack(m))) cmes.push(m);
  const members = []; for (const u of await db('users').where({ role: 'investor' }).whereNot({ status: 'closed' }).orderBy('created_at', 'asc'))
    if (usable(u.email) && !(await db('emails').where({ to_email: u.email }).where('attach', 'like', '%"name":"offer"%').whereNot({ status: 'failed' }).first('id'))) members.push(u);
  console.log(`CMEs to get the CME Remuneration Package and the Mart Unit Offer: ${cmes.length}`); for (const m of cmes) console.log(`  ${send ? '→' : '•'} ${m.name} · ${m.email}`);
  console.log(`Members to get the Mart Unit Offer: ${members.length}`); for (const u of members) console.log(`  ${send ? '→' : '•'} ${u.name} · ${u.email} · ${u.kyc_status === 'verified' ? 'verified' : 'not verified yet'}`);
  if (!cmes.length && !members.length) { console.log('✔ Everyone already has their documents.'); await db.destroy(); return; }
  if (!send) { console.log('\nNothing was sent. Run again with -- --send to send.'); await db.destroy(); return; }
  let c = 0, n = 0, bad = 0; const day = (() => { const d = new Date(process.env.CME_MEMBERS_OPEN || '2027-01-04T00:00:00+01:00'); return !isNaN(d) && Date.now() < d.getTime() ? d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }).replace(',', '') : null; })();
  for (const m of cmes) { try { if (await M.packEmail(m)) c++; } catch (e) { bad++; } await pause(700); }
  for (const u of members) { const ok = u.kyc_status === 'verified';
    const r = await sendEmail({ to: u.email, name: K.first(u), category: 'account', ref: u.id, subject: MEMBER_SUBJECT, title: 'Your guide to FOODCORE Mart Units', docs: ['offer'],
      lead: `Attached is the **FOODCORE Mart Unit Offer**, your guide to co-owning a FOODCORE Mart.${day ? ` Units go on sale on **${day}**.` : ''}`,
      blocks: [{ type: 'kv', title: 'Inside the brochure (PDF attached)', rows: [['Packages', 'From 1 unit to 50 units, at ₦1,000,000 per unit'], ['Profit sharing', 'Projected 8.33% every 90 days, four times a year'], ['Food package', '2% in FOODCORE staples at the end of the year'], ['Your capital', 'Returned at the end of the one-year term']] },
        { type: 'note', tone: 'info', text: 'Profit sharing is projected from store trading. Terms and conditions apply. The yearly membership fee is separate and earns no profit share.' }],
      next: ['Read the brochure and choose the package that suits you.', ...(ok ? [] : ['Complete your identity check from your dashboard so you are ready to buy. Use your full name exactly as it is on your NIN or bank account.']), day ? `Sign in on ${day} and choose your units. They go first come, first served.` : 'Sign in and choose your units in any open mart.'], cta: { label: 'Sign in to Tafiki', url: K.link('login') } });
    if (r && r.status === 'failed') bad++; else n++; await pause(700);
  }
  console.log(`✔ Sent to ${c} CME${c === 1 ? '' : 's'} and ${n} member${n === 1 ? '' : 's'}.${bad ? ` ${bad} could not be sent; run again to retry them.` : ''}`);
  await db.destroy();
})().catch((e) => { console.error('✖ ' + e.message); process.exit(1); });
