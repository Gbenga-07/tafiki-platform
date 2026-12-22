// Checks the server's setup without changing anything: database, settings, and each third-party account.
// Run on the server: npm run check
// It never prints keys or passwords.
require('dotenv').config();
const knexLib = require('knex');
const ok = (m) => console.log('  ✔ ' + m), warn = (m) => console.log('  ! ' + m), bad = (m) => { console.log('  ✘ ' + m); process.exitCode = 1; };
const mask = (v) => (v ? v.slice(0, 8) + '…' : '(empty)');
(async () => {
  const e = process.env;
  console.log('\nTafiki setup check\n');
  console.log('Basics');
  e.NODE_ENV === 'production' ? ok('NODE_ENV is production') : warn(`NODE_ENV is "${e.NODE_ENV || ''}" (use production on the server)`);
  (e.JWT_SECRET || '').length >= 40 && !/replace/.test(e.JWT_SECRET) ? ok('JWT_SECRET is set and long') : bad('JWT_SECRET is missing or too short');
  if (e.SIMULATION === '1') ((e.PAYSTACK_SECRET_KEY || '').startsWith('sk_live_') || (e.FLW_SECRET_KEY || '').startsWith('FLWSECK-') || e.SMILE_ENV === 'production' ? bad('SIMULATION=1 is on with live keys: remove SIMULATION from .env') : warn('SIMULATION=1: the time-travel script is allowed (test data only)'));
  e.APP_URL && e.API_URL ? ok(`Website ${e.APP_URL} · API ${e.API_URL}`) : bad('APP_URL and API_URL must be set');

  console.log('\nDatabase');
  try {
    const db = knexLib(require('../knexfile'));
    await db.raw('select 1');
    const [done] = await db.migrate.list(); ok(`Connected · ${done.length} migrations applied`);
    const admins = await db('admins').where({ role: 'Super Admin', status: 'active' }).count({ n: '*' }).first();
    Number(admins.n) ? ok(`${admins.n} active Super Admin(s)`) : bad('No Super Admin yet: run npm run create-admin');
    await db.destroy();
  } catch (err) { bad('Database: ' + err.message); }

  console.log('\nPaystack (online payment)');
  const pk = e.PAYSTACK_SECRET_KEY || '';
  if (!pk) warn('No PAYSTACK_SECRET_KEY: online payment is off (bank transfer still works)');
  else {
    pk.startsWith('sk_test_') ? ok(`Test key ${mask(pk)} (simulation: no real money)`) : pk.startsWith('sk_live_') ? warn(`LIVE key ${mask(pk)}: real money moves`) : bad('PAYSTACK_SECRET_KEY should start with sk_test_ or sk_live_');
    try { const r = await fetch('https://api.paystack.co/bank?country=nigeria&perPage=1', { headers: { Authorization: 'Bearer ' + pk } }); r.ok ? ok('Paystack accepted the key') : bad('Paystack rejected the key (HTTP ' + r.status + ')'); } catch (err) { bad('Cannot reach Paystack: ' + err.message); }
    console.log('    Set the webhook URL in Paystack (same mode as the key): ' + (e.API_URL || 'https://api.tafiki.com') + '/webhooks/paystack');
  }
  const fk = e.FLW_SECRET_KEY || '';
  if (fk) {
    console.log('\nFlutterwave'); warn('A Flutterwave key is set, so checkout uses Flutterwave instead of Paystack. Empty FLW_SECRET_KEY to use Paystack.');
    fk.startsWith('FLWSECK_TEST') ? ok(`Test key ${mask(fk)} (simulation: no real money)`) : fk.startsWith('FLWSECK-') ? warn(`LIVE key ${mask(fk)}: real money moves`) : bad('FLW_SECRET_KEY should start with FLWSECK_TEST- or FLWSECK-');
    try { const r = await fetch('https://api.flutterwave.com/v3/banks/NG', { headers: { Authorization: 'Bearer ' + fk } }); r.ok ? ok('Flutterwave accepted the key') : bad('Flutterwave rejected the key (HTTP ' + r.status + ')'); } catch (err) { warn('Could not reach Flutterwave: ' + err.message); }
    e.FLW_SECRET_HASH ? ok('Webhook secret hash is set') : bad('FLW_SECRET_HASH is empty: payment confirmations from Flutterwave will be refused');
    console.log('    Set the webhook URL in Flutterwave (Settings > Webhooks): ' + (e.API_URL || 'https://api.tafiki.com') + '/webhooks/flutterwave');
  }
  console.log('\nBank transfer');
  ['0', 'false', 'off'].includes(String(e.MANUAL_TRANSFERS || 'on').toLowerCase()) ? warn('MANUAL_TRANSFERS=off: bank transfer is hidden at checkout') : ok(`Bank transfer is offered; units are held ${e.RELEASE_AFTER_HOURS || 24} hours`);

  console.log('\nSmile ID');
  if (!e.SMILE_PARTNER_ID || !e.SMILE_API_KEY) warn('Smile ID keys are empty: identity checks are off (admins can verify members by hand)');
  else {
    e.SMILE_ENV === 'production' ? warn('SMILE_ENV=production: real ID checks, billed') : ok('SMILE_ENV=sandbox (simulation: use Smile ID test ID numbers)');
    { const t = (e.SMILE_ID_TYPES || 'NIN_V2').trim(); ok(/^all$/i.test(t) ? 'ID types: every type your Smile ID account allows' : 'ID types offered: ' + t.split(',').map((x) => x.trim()).join(', ') + ' (NIN and BVN must be switched on for your Smile ID account)'); }
    try {
      const smile = require('smile-identity-core');
      const conn = new smile.WebApi(e.SMILE_PARTNER_ID, e.SMILE_CALLBACK_URL || (e.API_URL || '') + '/webhooks/smileid', e.SMILE_API_KEY, e.SMILE_ENV === 'production' ? 1 : 0);
      const t = await conn.get_web_token({ user_id: 'setup-check', job_id: 'setup-check-' + Date.now(), product: 'biometric_kyc', callback_url: (e.API_URL || '') + '/webhooks/smileid' });
      t && t.token ? ok('Smile ID issued a web token') : bad('Smile ID did not return a token');
    } catch (err) { bad('Smile ID: ' + (err.message || err)); }
    if (/^(off|0|false|paused|manual)$/i.test((e.IDENTITY_CHECKS || '').trim())) warn('IDENTITY_CHECKS=off: Smile ID is paused. Members see no ID step; verify them in the console');
    if (/^(v3|3)$/i.test((e.SMILE_API || '').trim())) ok('SMILE_API=v3: NIN is checked by Biometric KYC on the Tafiki camera screen (NIN + selfie)' + ((e.SMILE_LINK_URL || '').trim() ? '; bank account goes through your Smile Link' : ''));
    if ((e.SMILE_LINK_URL || '').trim()) ok('Smile Link in use: members verify through their own copy of your link');
    if ((e.SMILE_LINK_URL || '').trim()) { const v = (e.SMILE_LINK_ID_TYPES || 'NIN_V2:biometric_kyc,BANK_ACCOUNT:enhanced_kyc').trim(); const all = v.split(',').map((x) => x.trim()).filter(Boolean); const face = all.filter((x) => !/^PHONE_NUMBER\b/i.test(x)); const used = face.length ? face : all; const left = all.filter((x) => !used.includes(x)); ok(/^(link|portal|template)$/i.test(v) ? 'Members are offered whatever the portal link is set to' : 'Members are offered: ' + used.map((x) => x.replace(':', ' by ').replace(/_/g, ' ')).join(', ') + (left.length ? ' (left out, a phone number shows no identity: ' + left.map((x) => x.split(':')[0].replace(/_/g, ' ')).join(', ') + ')' : '')); }
    console.log('    Register this callback URL in the Smile ID portal: ' + (e.API_URL || 'https://api.tafiki.com') + '/webhooks/smileid');
  }

  console.log('\nSecurity codes');
  ['0', 'false', 'off'].includes(String(e.OTP_REQUIRED || 'on').toLowerCase()) ? warn('OTP_REQUIRED is off: withdrawals and bank changes do not ask for a code') : ok('Withdrawals and bank changes need a 6-digit code sent by email');

  console.log('\nEwaife (live-chat assistant)');
  if (!e.ANTHROPIC_API_KEY) warn('ANTHROPIC_API_KEY is empty: Ewaife is off, so every chat goes straight to the WhatsApp step');
  else if (['off', '0', 'false'].includes(String(e.EWAIFE || '').toLowerCase())) warn('EWAIFE=off: every chat goes straight to the WhatsApp step');
  else ok('Ewaife answers live chats first (model ' + (e.EWAIFE_MODEL || e.ANTHROPIC_MODEL || 'claude-sonnet-5-5') + ')');

  console.log('\nLive chat (WhatsApp)');
  if (!e.WHATSAPP_TOKEN || !e.WHATSAPP_PHONE_NUMBER_ID || !e.WHATSAPP_AGENT_NUMBER) warn('WhatsApp keys are empty: live chat is answered from the console (Live chat page)');
  else {
    ok('WhatsApp relay to the agent number ending ' + String(e.WHATSAPP_AGENT_NUMBER).replace(/\D/g, '').slice(-4));
    try { const w = require('../src/lib/whatsapp'); const acc = await w.account(); ok('WhatsApp account works: business number ' + (acc.display_phone_number || '?')); }
    catch (err) { bad('WhatsApp: ' + require('../src/lib/whatsapp').explain(err)); }
    console.log('    To send yourself a test message: npm run whatsapp:test');
    e.WHATSAPP_VERIFY_TOKEN ? ok('Webhook verify token set') : bad('WHATSAPP_VERIFY_TOKEN is empty: Meta cannot verify the webhook');
    e.WHATSAPP_APP_SECRET ? ok('App secret set: webhook calls are signature-checked') : warn('WHATSAPP_APP_SECRET is empty: webhook calls are not signature-checked');
    e.WHATSAPP_TEMPLATE ? ok('Template fallback: ' + e.WHATSAPP_TEMPLATE) : warn('No WHATSAPP_TEMPLATE: message the business number from your WhatsApp once a day so chats keep reaching you');
    console.log('    Webhook URL for Meta: ' + (e.API_URL || 'https://api.tafiki.com') + '/webhooks/whatsapp (subscribe to "messages")');
  }
  ok('Transcripts go to ' + (e.SUPPORT_EMAIL || 'support@tafiki.com') + ' and the member');

  console.log('\nEmail');
  ok(`Emails are sent from ${require('../src/config').mail.from}`);
  e.SMTP_HOST ? ok(`SMTP ${e.SMTP_HOST}:${e.SMTP_PORT || 587} as ${e.SMTP_USER || '(no user)'}`) : warn('No SMTP: emails are kept in the console (Email Correspondence) and not sent');
  console.log(process.exitCode ? '\nSome checks failed. Fix the ✘ lines above.\n' : '\nAll required checks passed.\n');
})();
