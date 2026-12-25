// The Christmas greeting and the 4 January reminder.
//   npm run christmas              counts who would get it (sends nothing)
//   npm run christmas -- --send    sends it to everyone registered, verified or not, and the team
//   npm run christmas -- --test=you@example.com   one test copy to that address only; it does not count as their greeting
//   add --also=Name:email,Name:email   to include people who are not registered (the name is optional)
// Nobody gets it twice: run it again to retry only those that could not be sent.
require('dotenv').config({ quiet: true });
const { getDb } = require('../src/db');
const X = require('../src/lib/christmas');
const go = process.argv.includes('--send'); const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const extra = process.argv.filter((a) => a.startsWith('--also=')).flatMap((a) => a.slice(7).split(',')).map((x) => x.trim()).filter(Boolean).map((x) => { const i = x.indexOf(':'); return i > 0 ? { name: x.slice(0, i).trim(), email: x.slice(i + 1).trim() } : { name: '', email: x }; });
const wrong = extra.filter((x) => !/^[^@\s:]+@[^@\s]+\.[^@\s]+$/.test(x.email)); if (wrong.length) { console.error('✖ Not an email address: ' + wrong.map((x) => x.email).join(', ') + '. Nothing was sent.'); process.exit(1); }
const LABEL = { member: 'Members', mart: 'Marts', cme: 'CMEs', team: 'Tafiki team', friend: 'Added by you' };
const one = (process.argv.find((a) => a.startsWith('--test=')) || '').slice(7).trim();
(async () => {
  const db = getDb();
  if (one) { const r = await X.test(one); console.log(r.status === 'sent' ? `✔ Test sent to ${one} only. Look at it on your phone.` : `✖ The test was not sent (${r.status}).`); await db.destroy(); return; }
  const { list, unverified, already } = await X.people(extra);
  for (const k of Object.keys(LABEL)) console.log(`${LABEL[k].padEnd(12)} ${list.filter((p) => p.kind === k).length}`);
  if (already) console.log(`${already} already have it.`);
  if (unverified) console.log(`${unverified} of these have not finished verifying; their email shows the steps they still need.`);
  if (!list.length) { console.log('✔ Nobody is waiting for it.'); await db.destroy(); return; }
  if (!go) { console.log('\nNothing was sent. Run again with -- --send to send.'); await db.destroy(); return; }
  let sent = 0, logged = 0, bad = 0, row = 0;
  for (const p of list) { let r; try { r = await X.send(p); } catch (e) { r = { status: 'failed' }; }
    if (r.status === 'sent') { sent++; row = 0; } else if (r.status === 'failed') { bad++; row++; } else logged++;
    if (row >= 5) { console.log('! Five in a row could not be sent, so it stopped. The mail service may have reached its daily limit.'); break; }
    await pause(700); }
  console.log(`✔ Merry Christmas! Sent to ${sent}.${logged ? ` ${logged} recorded but not emailed (test addresses, or email sending is off).` : ''}${bad ? ` ${bad} could not be sent; run the same command again later and only those left will get it.` : ''}`);
  await db.destroy();
})().catch((e) => { console.error('✖ ' + e.message); process.exit(1); });
