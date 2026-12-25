// The Christmas greeting and the 4 January reminder.
//   npm run christmas              counts who would get it (sends nothing)
//   npm run christmas -- --send    sends it to everyone registered, verified or not, and the team
// Nobody gets it twice: run it again to retry only those that could not be sent.
require('dotenv').config({ quiet: true });
const { getDb } = require('../src/db');
const X = require('../src/lib/christmas');
const go = process.argv.includes('--send'); const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const LABEL = { member: 'Members', mart: 'Marts', cme: 'CMEs', team: 'Tafiki team' };
(async () => {
  const db = getDb(); const { list, unverified, already } = await X.people();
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
