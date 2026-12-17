// One-off catch-up: every CME whose email is confirmed and whose identity is verified gets the welcome email, once.
//   npm run cme-welcome              lists who would get it (sends nothing)
//   npm run cme-welcome -- --send    sends it
// An active CME who has not had the welcome email gets it. A CME still waiting (pending) with both steps done is
// opened first, exactly as after a Smile ID check, and that sends the same welcome email. Anyone who already had it
// is skipped, so running it twice sends nothing twice. Add --since 2026-12-17 to look only at sign-ups from that day.
require('dotenv').config({ quiet: true });
const { getDb } = require('../src/db');
const M = require('../src/lib/marketers');
const send = process.argv.includes('--send');
const si = process.argv.indexOf('--since'); const since = si > 0 ? new Date(process.argv[si + 1]) : null;
if (since && isNaN(since)) { console.error('✖ --since needs a date like 2026-12-17'); process.exit(1); }
(async () => {
  const db = getDb();
  let q = db('marketers').where({ email_verified: true, kyc_status: 'verified' }).whereIn('status', ['active', 'pending']).orderBy('created_at', 'asc');
  if (since) q = q.where('created_at', '>=', since);
  const all = await q; const todo = [];
  for (const m of all) if (!(await M.hadWelcome(m))) todo.push(m);
  console.log(`${all.length} CME${all.length === 1 ? '' : 's'} with email confirmed and identity verified${since ? ' since ' + since.toISOString().slice(0, 10) : ''}; ${all.length - todo.length} already had the welcome email.`);
  if (!todo.length) { console.log('✔ Nobody is waiting for a welcome email.'); await db.destroy(); return; }
  for (const m of todo) console.log(`  ${send ? '→' : '•'} ${m.name} · ${m.email} · ${M.codeLabel(m.code)} · ${m.status === 'pending' ? 'waiting, will be opened' : 'active'}`);
  if (!send) { console.log(`\n${todo.length} would get the welcome email. Nothing was sent. Run again with -- --send to send it.`); await db.destroy(); return; }
  let sent = 0, held = 0;
  for (const m of todo) {
    if (m.status === 'pending') { if (await M.autoApprove(m.id)) sent++; else { held++; console.log(`  ! ${m.name}: not opened, because automatic approval is off (CME_AUTO_APPROVE). Approve them in Console > CMEs; that sends the welcome email.`); } }
    else { await M.welcome(m, 'Your account is open and your personal link is ready to share. Welcome aboard.', false); sent++; }
  }
  await new Promise((r) => setTimeout(r, 1500)); // let the last emails leave
  console.log(`✔ Welcome email sent to ${sent} CME${sent === 1 ? '' : 's'}.${held ? ` ${held} left for the team to approve.` : ''}`);
  await db.destroy();
})().catch((e) => { console.error('✖ ' + e.message); process.exit(1); });
