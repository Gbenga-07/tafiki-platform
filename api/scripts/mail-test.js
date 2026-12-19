// Sends one real test email from the configured sender, to prove sending works.
//   npm run mail-test -- you@example.com
require('dotenv').config({ quiet: true });
const config = require('../src/config');
const to = process.argv[2];
if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) { console.error('✖ Give the address to send to: npm run mail-test -- you@example.com'); process.exit(1); }
if (!config.mail.host) { console.error('✖ SMTP_HOST is empty, so emails are not sent from this server.'); process.exit(1); }
(async () => {
  const nodemailer = require('nodemailer'); const m = config.mail;
  const t = nodemailer.createTransport({ host: m.host, port: m.port || 587, secure: (m.port || 587) === 465, auth: m.user ? { user: m.user, pass: m.pass } : undefined });
  const info = await t.sendMail({ from: m.from, replyTo: m.replyTo, to, subject: 'Tafiki test email', text: `This is a test from the Tafiki platform.\n\nSent from: ${m.from}\nIf you can read this, emails from that address are being delivered.` });
  console.log(`✔ Accepted by the mail service. From ${m.from} to ${to}.`); if (info.rejected && info.rejected.length) console.log('  ! Rejected: ' + info.rejected.join(', '));
  console.log('  Check that inbox (and Spam) for "Tafiki test email".');
})().catch((e) => { console.error('✖ Not sent: ' + (e.response || e.message)); process.exit(1); });
