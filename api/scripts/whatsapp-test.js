// Sends one test message to your WhatsApp (WHATSAPP_AGENT_NUMBER) and says in plain words what to fix if it fails.
// Run on the server: npm run whatsapp:test     It never prints keys.
require('dotenv').config();
const wa = require('../src/lib/whatsapp');
(async () => {
  const e = process.env, end = (m, code = 1) => { console.log(m + '\n'); process.exit(code); };
  console.log('\nWhatsApp test\n');
  for (const k of ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_AGENT_NUMBER']) if (!String(e[k] || '').trim()) end(`  ✘ ${k} is empty in api/.env. Add it with nano, then run pm2 restart tafiki-api and try again.`);
  try { const a = await wa.account(); console.log(`  ✔ Token and Phone number ID work: business number ${a.display_phone_number || '?'}${a.verified_name ? ' (' + a.verified_name + ')' : ''}`); }
  catch (err) { end('  ✘ ' + wa.explain(err)); }
  const to = wa.agentNumber(); console.log(`  … Sending a test message to your number ending ${to.slice(-4)}`);
  try { const id = await wa.sendText(`✅ Tafiki test message. Live chat hand-overs will arrive here. Swipe-reply to a chat message to answer in the member's chat box.`); console.log('  ✔ Sent. Check your WhatsApp' + (id ? '' : ' (no message id returned)') + '.'); }
  catch (err) { end('  ✘ ' + wa.explain(err)); }
  end('Done.', 0);
})();
