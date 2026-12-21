// Account lifecycle: welcome on sign-up, active once the email is confirmed, suspended / reactivated, and closure.
const { getDb } = require('../db');
const { sendEmail } = require('./mailer');
const K = require('./emailkit');
const { bad } = require('./util');
const { revokeAll } = require('./auth');
const activity = require('./activity');
const config = require('../config');
const first = (u) => (u.role === 'retailer' && /^mart manager$/i.test(String(u.name || '').trim()) ? 'Mart Manager' : String(u.name || '').split(' ')[0]);
const day = (d) => new Date(d || Date.now()).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const N = (n) => '₦' + Number(n || 0).toLocaleString('en-NG');

async function welcome(u, confirmUrl, inApp) {
  const mart = u.role === 'retailer';
  // with a confirm link: the email carries the link and stays out of Notifications; the app gets the same welcome without the link
  if (confirmUrl) await welcome(u, null, true);
  await sendEmail({ docs: !mart && !inApp ? ['offer'] : undefined, notify: confirmUrl ? false : undefined, inAppOnly: !!inApp, to: u.email, name: first(u), category: 'account', ref: u.id, subject: confirmUrl ? (mart ? `Welcome to Tafiki: confirm your email for ${u.shop}` : 'Welcome to Tafiki: confirm your email') : mart ? `Welcome to Tafiki: ${u.shop} is registered` : 'Welcome to Tafiki: your account is created',
    title: mart ? `Welcome to Tafiki, ${u.shop}` : 'Welcome to Tafiki', preheader: mart ? 'Your FOODCORE Mart account is created' : 'You are now a member of FOODCORE Cooperative Limited',
    lead: mart ? `Your FOODCORE Mart account for **${u.shop}** has been created. We are glad to have you on board.${confirmUrl ? ' Please **confirm your email** with the button below.' : ''}` : 'Your Tafiki account has been created and you are now a member of **FOODCORE Cooperative Limited**, bound by its bye-laws. We are glad to have you.',
    blocks: [confirmUrl ? { type: 'link', title: 'Confirm your email', label: 'Confirm and sign in', url: confirmUrl, sub: 'Works once · expires in 24 hours' } : null, { type: 'kv', title: 'Account details', rows: [['Name', u.name], ['Email', u.email], ['Phone', u.phone || ''], ['Account type', mart ? 'FOODCORE Mart' : 'Cooperative member'], ['Membership number', mart ? '' : u.coop_no || ''], ['Terms accepted', u.terms_version ? 'Version ' + u.terms_version : 'Yes'], ['Joined', day(u.created_at)]] },
      // the Terms accepted at sign-up, to read or keep a copy at any time
      { type: 'link', title: 'Terms and Conditions', label: 'Read or download the Terms', url: `${config.appUrl}/#terms`, sub: (u.terms_version ? 'Version ' + u.terms_version + ' · ' : '') + 'accepted when you signed up' },
      mart ? { type: 'steps', title: 'Getting started', steps: [{ label: 'Account created', state: 'done', sub: K.short(u.created_at) }, { label: 'Email', state: 'now', sub: confirmUrl ? 'Tap the button above' : 'Tap the link we sent' }, { label: 'Mart approved', state: 'todo', sub: 'By Tafiki' }, { label: 'Stock arrives', state: 'todo', sub: 'When a package opens' }] }
        : { type: 'steps', title: 'Getting started', steps: [{ label: 'Account created', state: 'done', sub: K.short(u.created_at) }, { label: 'Email', state: 'now', sub: confirmUrl ? 'Tap the button above' : 'Tap the link we sent' }, ...(require('./kyc').paused() ? [{ label: 'Buy units', state: 'todo', sub: 'Any open mart' }, { label: 'Identity check', state: 'todo', sub: 'Done by the Tafiki team' }] : [{ label: 'Identity check', state: 'todo', sub: 'Smile ID, 2 minutes' }, { label: 'Buy units', state: 'todo', sub: 'Any open mart' }])] },
      mart || inApp ? null : { type: 'note', tone: 'info', title: 'Attached: the FOODCORE Mart Unit Offer', text: 'Your guide to Mart Units is attached as a PDF: the packages from 1 to 50 units, the projected profit sharing every 90 days, the 2% food package at the end of the year, and how your capital comes back.' },
      mart ? null : { type: 'note', tone: 'info', text: `Your first stake each membership year includes the yearly membership fee${(await require('./terms').getTerms()).membershipFee ? ' of **' + K.N((await require('./terms').getTerms()).membershipFee) + '**' : ''}. It is not unit capital: it is non-refundable and earns no returns.` }],
    next: mart ? [confirmUrl ? 'Tap **Confirm and sign in** above to confirm your email.' : 'Confirm your email with the link we sent.', 'Tafiki reviews and approves your mart, then assigns a package to it.', 'When the package is fully funded, stock is delivered to you on consignment.'] : [confirmUrl ? 'Tap **Confirm and sign in** above to confirm your email.' : 'Confirm your email with the link we sent.', ...(require('./kyc').paused() ? ['Buy units in any open FOODCORE Mart and track them from your dashboard.', 'Our team verifies your identity before your units are confirmed.'] : ['Complete your identity check from your dashboard. It takes about two minutes.', 'Then buy units in any open FOODCORE Mart and track them from your dashboard.'])],
    cta: confirmUrl ? { label: 'Confirm my email', url: confirmUrl } : { label: 'Sign in to Tafiki', url: K.link('login') }, help: 'If you did not create this account, reply to this email straight away.' });
}
async function activated(u) {
  await sendEmail({ inAppOnly: true, to: u.email, name: first(u), category: 'account', ref: u.id, subject: 'Your Tafiki account is active', title: 'Your account is active',
    lead: 'Thank you for confirming your email. Your Tafiki account is now **active**.',
    blocks: [{ type: 'kv', title: 'Your account', rows: [['Name', u.name], ['Email', u.email + ' · confirmed'], ['Membership number', u.coop_no || ''], ['Identity check', u.kyc_status === 'verified' ? 'Verified' : u.kyc_status === 'pending' ? (require('./kyc').paused() ? 'With the Tafiki team' : 'Not done yet') : 'Needs attention']] }],
    next: u.role === 'retailer' ? ['Tafiki reviews and approves your mart.', 'You will be emailed when a package is assigned to it.'] : u.kyc_status === 'verified' ? ['Your identity is already verified, so you can buy units straight away.'] : (require('./kyc').paused() ? ['Buy units in any open FOODCORE Mart.', 'Our team verifies your identity before your units are confirmed.'] : ['Complete your **identity check** from your dashboard.', 'Then buy units in any open FOODCORE Mart.']),
    cta: { label: 'Go to my dashboard', url: K.link('login') } });
}
async function statusChanged(u, status, reason) {
  if (status === 'suspended') await sendEmail({ to: u.email, name: first(u), category: 'account', ref: u.id, subject: 'Your Tafiki account has been suspended', title: 'Your account has been suspended',
    lead: `Your Tafiki account was suspended on **${day()}**.`,
    blocks: [{ type: 'kv', title: 'Account', rows: [['Name', u.name], ['Membership number', u.coop_no || ''], ['Suspended', K.when()], ['Reason', reason || 'Not given']] },
      { type: 'note', tone: 'warn', text: 'You cannot sign in while your account is suspended. **Your units and wallet are not affected** and keep their value.' }],
    next: ['Reply to this email or write to support@tafiki.com to resolve this.', 'We will reactivate your account as soon as the issue is cleared.'] });
  if (status === 'active') await sendEmail({ to: u.email, name: first(u), category: 'account', ref: u.id, subject: 'Your Tafiki account is active again', title: 'Your account is active again',
    lead: 'Good news. Your Tafiki account has been **reactivated** and you can sign in again.',
    blocks: [{ type: 'kv', title: 'Account', rows: [['Name', u.name], ['Membership number', u.coop_no || ''], ['Reactivated', K.when()]] }],
    next: u.role === 'retailer' ? ['Sign in to your mart portal with your email and password.', 'Check your orders, sales and remittances, and catch up on anything due.', 'Forgotten your password? Use **Forgot password** on the sign-in page.']
      : ['Sign in to Tafiki with your email and password.', 'Check your dashboard: your units and wallet are as you left them.', 'Forgotten your password? Use **Forgot password** on the sign-in page.'],
    cta: { label: 'Sign in to Tafiki', url: K.link('login') } });
}
// Closing is allowed only when nothing is still owed either way.
async function blockers(u) {
  const db = getDb(); const out = [];
  const held = await db('holdings').where({ user_id: u.id }).whereIn('status', ['reserved', 'active', 'redeem']).count({ n: '*' }).first();
  if (Number(held.n)) out.push('You still hold units. Redeem them first; your account can close once they settle.');
  const bal = Number((await db('wallet_tx').where({ user_id: u.id }).whereNot({ status: 'rejected' }).sum({ s: 'amount' }).first()).s) || 0;
  if (bal > 0) out.push(`Your wallet still holds ${N(bal)}. Withdraw it to your bank first.`);
  const wd = await db('withdrawals').where({ user_id: u.id, status: 'processing' }).first(); if (wd) out.push('A withdrawal is still being paid.');
  const pay = await db('payments').where({ user_id: u.id, status: 'pending_review' }).first(); if (pay) out.push('A bank transfer is still being confirmed.');
  if (u.role === 'retailer') {
    const pk = await db('packages').where({ store_user_id: u.id }).whereNot({ stage: 'closed' }).first(); if (pk) out.push('This mart is assigned to a package. Tafiki must reassign it first.');
  }
  return out;
}
// Closing (or deleting, by an admin) moves the account to Inactive Accounts. Nothing is erased: all records stay.
// the email of a closed account is freed for a new registration; the original is kept in closed_email
const closedEmail = (id) => `closed-${id}@closed.tafiki.invalid`;
async function close(u, actor, reason, opts = {}) {
  const db = getDb(); const why = await blockers(u);
  if (why.length) throw bad(why.join(' ').replace(/\bYou still hold\b/, opts.byAdmin ? 'This member still holds' : 'You still hold').replace(/\bYour wallet\b/, opts.byAdmin ? 'Their wallet' : 'Your wallet'));
  await db('holdings').where({ user_id: u.id, status: 'unpaid' }).update({ status: 'cancelled', cancel_reason: 'Account closed' });
  const by = actor.type === 'admin' ? ((await db('admins').where({ id: actor.id }).first()) || {}).name || 'Tafiki' : 'Member';
  if (!(await db('users').where({ id: u.id }).whereNot({ status: 'closed' }).update({ status: 'closed', closed_at: new Date(), closed_reason: reason || null, closed_by: by, deleted: !!opts.deleted, closed_email: u.email, email: closedEmail(u.id), updated_at: new Date() }))) throw bad('This account is already closed.');
  await revokeAll('user', u.id);
  await require('./push').forgetAll(u.id); // a closed account gets no more phone notifications
  await activity.log(actor, opts.deleted ? 'member.deleted' : 'member.closed', { type: 'user', id: u.id }, { reason: reason || null });
  await sendEmail({ to: u.email, name: first(u), category: 'account', ref: u.id, subject: 'Your Tafiki account is closed', title: 'Your account is closed',
    lead: `Your Tafiki account was closed on **${day()}**${actor.type === 'admin' ? ' by Tafiki' : ' at your request'}. Thank you for being part of FOODCORE.`,
    receipt: { title: 'Closure statement', rows: [['Name', u.name], ['Membership number', u.coop_no || ''], ['Closed', K.when()], ['Units held', 'None'], ['Wallet balance', K.N(0)], ['Reason', reason || '']] },
    paragraphs: ['Your cooperative membership ends with your account. We keep your transaction records for as long as the law requires, then delete them.'],
    blocks: [{ type: 'note', tone: 'warn', title: 'Not you?', text: 'If you did not ask for this, contact **support@tafiki.com** straight away.' }],
    next: ['Nothing more is needed from you, and you can no longer sign in.', 'Keep this email: it is your closure statement.', 'Want to come back later? You can sign up again with this same email at any time.'] });
}
module.exports = { welcome, activated, statusChanged, blockers, close };
