// Catch-up before members open (4 January 2027): every CME whose email is confirmed and whose identity is verified
// hears what comes next, once.
//   npm run cme-welcome              lists who would get an email (sends nothing)
//   npm run cme-welcome -- --send    sends them
// An approved (active) CME gets the "What next?" email, unless they already had it, or a welcome email that carries it.
// A CME still waiting (pending) with both steps done is opened, exactly as after a Smile ID check; their welcome email
// carries the same "What next?" content until the opening day. Running it twice sends nothing twice.
// Add --since 2026-12-17 to look only at sign-ups from that day.
require('dotenv').config({ quiet: true });
const { getDb } = require('../src/db');
const M = require('../src/lib/marketers');
const send = process.argv.includes('--send');
const si = process.argv.indexOf('--since'); const since = si > 0 ? new Date(process.argv[si + 1]) : null;
if (since && isNaN(since)) { console.error('✖ --since needs a date like 2026-12-17'); process.exit(1); }
const opened = () => { const d = new Date(process.env.CME_MEMBERS_OPEN || '2027-01-04T00:00:00+01:00'); return !isNaN(d) && Date.now() >= d.getTime(); };
(async () => {
  const db = getDb();
  let q = db('marketers').where({ email_verified: true, kyc_status: 'verified' }).whereIn('status', ['active', 'pending']).orderBy('created_at', 'asc');
  if (since) q = q.where('created_at', '>=', since);
  const all = await q; const todo = [];
  for (const m of all) {
    if (m.status === 'pending') { if (!(await M.hadWelcome(m))) todo.push(m); continue; }
    if (opened()) continue; // after the opening day the "What next?" email no longer applies
    if (!(await M.hadWhatNext(m)) && !(await M.hadWelcome(m))) todo.push(m);
  }
  console.log(`${all.length} CME${all.length === 1 ? '' : 's'} with email confirmed and identity verified${since ? ' since ' + since.toISOString().slice(0, 10) : ''}; ${all.length - todo.length} need nothing more.`);
  if (opened()) console.log('Members are open now, so approved CMEs get no "What next?" email.');
  if (!todo.length) { console.log('✔ Nobody is waiting for an email.'); await db.destroy(); return; }
  for (const m of todo) console.log(`  ${send ? '→' : '•'} ${m.name} · ${m.email} · ${M.codeLabel(m.code)} · ${m.status === 'pending' ? 'waiting: will be approved and get the welcome email' : 'approved: will get "What next?"'}`);
  if (!send) { console.log(`\n${todo.length} would get an email. Nothing was sent. Run again with -- --send to send.`); await db.destroy(); return; }
  let wn = 0, wel = 0, held = 0;
  for (const m of todo) {
    if (m.status === 'pending') { if (await M.autoApprove(m.id)) wel++; else { held++; console.log(`  ! ${m.name}: not opened, because automatic approval is off (CME_AUTO_APPROVE). Approve them in Console > CMEs; that sends the welcome email.`); } }
    else if (await M.whatNext(m)) wn++;
  }
  await new Promise((r) => setTimeout(r, 1500)); // let the last emails leave
  console.log(`✔ "What next?" sent to ${wn} approved CME${wn === 1 ? '' : 's'}; welcome email sent to ${wel} newly approved.${held ? ` ${held} left for the team to approve.` : ''}`);
  await db.destroy();
})().catch((e) => { console.error('✖ ' + e.message); process.exit(1); });
