// The tester programme: the tasks testers work through, spots, private links and the welcome email.
const crypto = require('crypto');
const { getDb } = require('../db');
const { getSetting } = require('./settings');
const { sendEmail } = require('./mailer');
const config = require('../config');

// Each task: what to do (steps) and what we want to learn (ask). Keys are stored with the feedback; keep them stable.
const TASKS = [
  { key: 'first', for: 'all', title: 'First look at tafiki.com', time: '3 min', ask: 'Within 30 seconds, was it clear what Tafiki is and how it works?',
    steps: ['Open tafiki.com on your phone.', 'Scroll the home page, then open How it works.', 'Don’t sign up yet: just look around and note your first impression.'] },
  { key: 'signup', for: 'member', title: 'Create your member account', time: '4 min', ask: 'Was the sign-up form clear and quick?',
    steps: ['Tap Get started.', 'Create a member account with your real name, email and phone number.', 'Note anything that confused you or felt slow.'] },
  { key: 'confirm', for: 'member', title: 'Confirm your email and sign in', time: '3 min', ask: 'Did the confirmation email arrive quickly, and was signing in easy?',
    steps: ['Open the confirmation email from Tafiki and confirm your address.', 'Sign out, then sign in again.'] },
  { key: 'reset', for: 'member', title: 'Forgot password', time: '3 min', ask: 'Could you reset your password without help?',
    steps: ['Sign out and tap Forgot password.', 'Follow the email to set a new password.', 'Sign in with the new password.'] },
  { key: 'identity', for: 'member', title: 'Identity check', time: '5 min', ask: 'Did the identity check make sense and finish without trouble?',
    steps: ['Start the identity check when your portal asks.', 'Use the test numbers, never your real ones: NIN 00000000000 or BVN 00000000000.', 'Follow the steps on screen, including the selfie.'] },
  { key: 'browse', for: 'member', title: 'Explore the open marts', time: '4 min', ask: 'Could you understand each FOODCORE Mart and how many units are left?',
    steps: ['Open Invest.', 'Look through the open FOODCORE Marts.', 'Open one and read its details.'] },
  { key: 'terms', for: 'all', title: 'Terms, returns and risks', time: '5 min', ask: 'Did you understand how returns work, the membership fee and the risks?',
    steps: ['Read the Protection and risks page and the key points of the Terms.', 'Check you understand the 90-day cycle, the yearly membership fee and that returns are targets, not guarantees.'] },
  { key: 'card', for: 'member', title: 'Buy a unit by card (test money)', time: '6 min', ask: 'Was paying by card clear from start to finish?',
    steps: ['Choose a mart and buy 1 unit, paying by card.', 'TEST MODE: never use your real card. Use only the test card details in the notes from the Tafiki team.', 'Finish checkout and wait for the receipt email.'] },
  { key: 'transfer', for: 'member', title: 'Buy a unit by bank transfer (no real money)', time: '5 min', ask: 'Were the bank transfer steps clear?',
    steps: ['Buy 1 more unit and choose Bank transfer.', 'Read the transfer instructions carefully.', 'DO NOT send any real money. Just tap that you’ve sent it, to see what happens next.'] },
  { key: 'certificate', for: 'member', title: 'Receipt and Certificate of Stake', time: '4 min', ask: 'Could you find and open your receipt and certificate?',
    steps: ['Open My stakes and tap your stake.', 'Find your Certificate of Stake and receipt in the portal and in your email, and open the PDFs.'] },
  { key: 'tracking', for: 'member', title: 'Track your stake and its stock', time: '4 min', ask: 'Could you follow what is happening with your stake and its deliveries?',
    steps: ['On your stake, look at the progress and any stock orders.', 'Open an order and read each stage.'] },
  { key: 'wallet', for: 'member', title: 'Wallet and payout history', time: '3 min', ask: 'Was your wallet balance and history easy to understand?',
    steps: ['Open Wallet.', 'Read your balance and history and open a few items.'] },
  { key: 'withdraw', for: 'member', title: 'Request a withdrawal', time: '4 min', ask: 'Did the withdrawal steps and the email code work smoothly?',
    steps: ['In Wallet, tap Withdraw.', 'Follow the steps, including the code sent to your email (test mode: no money is paid).'] },
  { key: 'profile', for: 'member', title: 'Profile and phone number', time: '3 min', ask: 'Could you find your details and change your phone number?',
    steps: ['Open Profile and check your details.', 'Try changing your phone number and follow the steps.'] },
  { key: 'ewaife', for: 'all', title: 'Ask Ewaife questions', time: '5 min', ask: 'Did Ewaife answer correctly and helpfully?',
    steps: ['Tap the green chat bubble.', 'Ask Ewaife at least three questions about your account or how Tafiki works.', 'Note any answer that was wrong or unhelpful.'] },
  { key: 'handover', for: 'all', title: 'Ask for a person (WhatsApp hand-over)', time: '4 min', ask: 'How did moving from Ewaife to the Tafiki team on WhatsApp feel?',
    steps: ['In the chat, ask to speak to a person.', 'Confirm your WhatsApp number and send the chat as an image or PDF.', 'End the chat and check the transcript email.'] },
  { key: 'notify', for: 'all', title: 'Notifications and emails', time: '3 min', ask: 'Did notifications show the right information and open the right page?',
    steps: ['Tap the bell at the top.', 'Open several notifications and check each opens the right page.', 'Look at the emails Tafiki sent you: are they clear?'] },
  { key: 'app', for: 'all', title: 'Install the app on your phone', time: '3 min', ask: 'Did adding Tafiki to your home screen work, and does it feel like an app?',
    steps: ['iPhone: open tafiki.com in Safari, tap Share, then Add to Home Screen.', 'Android: open tafiki.com in Chrome, tap the menu, then Install app.', 'Open Tafiki from your home screen and move around.'] },
  { key: 'mart-orders', for: 'mart', title: 'Mart portal: orders and stock', time: '6 min', ask: 'Could a mart manager follow orders and confirm deliveries easily?',
    steps: ['Only if the Tafiki team gave you a test mart login: open tafiki.com/mart and sign in.', 'Open Orders, follow an order through its stages and tap All received.', 'Try ordering stock.'] },
  { key: 'mart-remit', for: 'mart', title: 'Mart portal: remittance and audit', time: '5 min', ask: 'Were remittance and the day-28 audit clear for a mart manager?',
    steps: ['In the mart portal, open Remittance.', 'Read what is due and how to pay, and look at the audit section.', 'Report a test remittance (do not send real money).'] },
];
const ALL_KEYS = TASKS.map((t) => t.key);
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const newToken = () => crypto.randomBytes(24).toString('base64url');
// spots: 0 means no limit on the number of testers
async function settings() { const s = await getSetting('testing'); return { open: s.open !== false, spots: Math.max(0, Number(s.spots) || 0), notes: String(s.notes || '') }; }
async function taken() { return Number((await getDb()('testers').where({ status: 'active' }).count({ n: '*' }).first()).n) || 0; }
const link = (token) => `${String(config.appUrl || 'https://tafiki.com').replace(/\/$/, '')}/tester?t=${token}`;
async function welcome(t, token, again) {
  await sendEmail({ to: t.email, name: t.name.split(' ')[0], category: 'account', tag: 'Tafiki testers', team: 'Tafiki Product Team', subject: again ? 'Your Tafiki tester link' : 'Thank you for your Tafiki feedback',
    title: again ? 'Your private tester link' : 'Thank you for testing Tafiki', ref: 'testing',
    lead: again ? 'Here is your private link to your tester feedback. It shows only your own answers, and you can change them or add more.' : `We’ve received your feedback. Thank you! You can come back to your answers at any time with your private link: add more of the ${TASKS.length} processes as you test them, or change what you sent.`,
    blocks: [{ type: 'link', title: 'Your feedback', url: link(token), label: 'View or change my answers', sub: 'Only you and the Tafiki team can see your answers' },
      { type: 'note', text: 'Tafiki is in test mode while you test: never use your real card or send real money. Use only the test details on your tester page.' },
      { type: 'note', text: 'Keep this link private: anyone with it can see and change your answers. Lost it? Ask for a new one on tafiki.com/tester.' }],
    next: ['Open **tafiki.com** in one tab and your tester link in another.', `Work through the ${TASKS.length} processes and add your feedback after each one.`, 'Press **Save my changes** on your tester page whenever you add or change answers.'],
    help: true, notify: false });
}
module.exports = { TASKS, ALL_KEYS, hash, newToken, settings, taken, link, welcome };
