// One-time catch-up after the console fix (17 Dec 2026): for existing accounts, get Smile ID's real answers.
//   npm run kyc-recheck              lists what it would do (asks Smile ID nothing, changes nothing)
//   npm run kyc-recheck -- --fetch   asks Smile ID for the latest on every unverified member and CME whose check
//                                    is still waiting, and records the real result (as if the callback had arrived)
// It also lists members and CMEs who are marked verified without a Smile ID "verified" result: they were approved
// by hand, possibly from the old console card that showed made-up results. It never changes those: review them.
require('dotenv').config({ quiet: true });
const { getDb } = require('../src/db');
const kyc = require('../src/lib/kyc');
const fetchNow = process.argv.includes('--fetch');
const when = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
(async () => {
  const db = getDb();
  // 1. waiting checks of people not yet verified (latest check each)
  const mem = await db('kyc_checks as k').join('users as u', 'u.id', 'k.user_id').where('k.status', 'pending').whereNotNull('k.smile_job_id')
    .whereNot('u.kyc_status', 'verified').whereNot('u.status', 'closed').select('k.*', 'u.name', 'u.email').orderBy('k.created_at', 'desc');
  const cme = await db('marketer_kyc_checks as k').join('marketers as m', 'm.id', 'k.marketer_id').where('k.status', 'pending').whereNotNull('k.smile_job_id')
    .whereNot('m.kyc_status', 'verified').whereNot('m.status', 'closed').select('k.*', 'm.name', 'm.email').orderBy('k.created_at', 'desc');
  const latest = (rows, key) => { const seen = new Set(); return rows.filter((r) => !seen.has(r[key]) && seen.add(r[key])); };
  const waitM = latest(mem, 'user_id'), waitC = latest(cme, 'marketer_id');
  console.log(`Waiting for Smile ID: ${waitM.length} member${waitM.length === 1 ? '' : 's'} and ${waitC.length} CME${waitC.length === 1 ? '' : 's'} not yet verified.`);
  for (const c of waitM) console.log(`  • member ${c.name} · ${c.email} · check started ${when(c.created_at)}`);
  for (const c of waitC) console.log(`  • CME ${c.name} · ${c.email} · check started ${when(c.created_at)}`);
  if (fetchNow && (waitM.length || waitC.length)) {
    if (!kyc.v3On()) console.log('  ! Smile ID checks are not switched on in this server\'s settings, so nothing was asked.');
    else {
      let done = 0, still = 0, err = 0;
      for (const c of waitM) { try { await kyc.settleV3(c); const n = await db('kyc_checks').where({ id: c.id }).first(); if (n.status === 'pending') still++; else { done++; console.log(`  → ${c.name}: ${n.status}${n.smile_text ? ' (Smile ID: ' + n.smile_text + ')' : ''}`); } } catch (e) { err++; } }
      for (const c of waitC) { try { await kyc.settleV3Marketer(c); const n = await db('marketer_kyc_checks').where({ id: c.id }).first(); if (n.status === 'pending') still++; else { done++; console.log(`  → ${c.name} (CME): ${n.status}${n.smile_text ? ' (Smile ID: ' + n.smile_text + ')' : ''}`); } } catch (e) { err++; } }
      console.log(`✔ Smile ID answered ${done}; ${still} still processing at Smile ID${err ? `; ${err} could not be reached (run again later)` : ''}.`);
    }
  } else if (!fetchNow && (waitM.length || waitC.length)) console.log('Run again with -- --fetch to ask Smile ID for these results.');
  // 2. verified by hand, without a Smile ID verified result: review these
  const okM = (await db('kyc_checks').where({ status: 'verified' }).distinct('user_id')).map((r) => r.user_id);
  const handM = await db('users').where({ role: 'investor', kyc_status: 'verified' }).whereNot('status', 'closed').whereNotIn('id', okM.length ? okM : ['-']).select('name', 'email', 'created_at');
  const okC = (await db('marketer_kyc_checks').where({ status: 'verified' }).distinct('marketer_id')).map((r) => r.marketer_id);
  const handC = await db('marketers').where({ kyc_status: 'verified' }).whereNot('status', 'closed').whereNotIn('id', okC.length ? okC : ['-']).select('name', 'email', 'created_at');
  console.log(`\nVerified by hand, with no Smile ID "verified" result: ${handM.length} member${handM.length === 1 ? '' : 's'} and ${handC.length} CME${handC.length === 1 ? '' : 's'}. Please review each in the console.`);
  for (const u of handM) console.log(`  • member ${u.name} · ${u.email} · joined ${when(u.created_at)}`);
  for (const m of handC) console.log(`  • CME ${m.name} · ${m.email} · joined ${when(m.created_at)}`);
  await db.destroy();
})().catch((e) => { console.error('✖ ' + e.message); process.exit(1); });
