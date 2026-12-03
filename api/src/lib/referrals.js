// Referrals. Each investor has a personal link (tafiki.com/?ref=CODE). A new investor who signs up through it is
// linked to the referrer. When that person's FIRST unit purchase is paid, the referrer gets a bonus of 1.5% of the
// unit capital paid (the yearly membership fee is never counted) into their wallet: HALF straight away, ready to withdraw,
// and HALF locked until the first quarterly payout on that purchase is made.
const crypto = require('crypto');
const { getDb } = require('../db');
const { uuid, now } = require('./util');
const config = require('../config');
const { sendEmail } = require('./mailer');
const K = require('./emailkit');
const activity = require('./activity');

const BONUS_PCT = 0.015;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I, so codes read cleanly
const base = () => String(config.appUrl || 'https://tafiki.com').replace(/\/+$/, '');
const linkFor = (slug) => `${base()}/${slug}`;
const cleanCode = (c) => String(c || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
const shortName = (name) => { const p = String(name || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0] || 'Member'; };

// The member's code, created the first time it is needed.
async function codeFor(u) {
  const db = getDb();
  if (u.ref_code) return u.ref_code;
  for (let i = 0; i < 8; i++) {
    const code = 'TF' + Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('');
    try {
      const n = await db('users').where({ id: u.id }).whereNull('ref_code').update({ ref_code: code });
      if (n) return code;
      return (await db('users').where({ id: u.id }).first('ref_code')).ref_code; // set by a parallel request
    } catch (e) { /* code taken: try another */ }
  }
  throw new Error('Could not create a referral code.');
}

// The member's link name: surname.first-initial, lower case (okafor.a), with a number when it is already taken (okafor.a2).
const slugPart = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-+|-+$/g, '');
async function slugFor(u) {
  const db = getDb();
  if (u.ref_slug) return u.ref_slug;
  const parts = String(u.name || '').trim().split(/\s+/);
  const sur = slugPart(parts.length > 1 ? parts[parts.length - 1] : parts[0]) || 'member', ini = (slugPart(parts[0])[0] || 'x');
  const stem = `${sur.slice(0, 40)}.${ini}`;
  for (let i = 1; i < 500; i++) {
    const slug = i === 1 ? stem : stem + i;
    if (await db('users').where({ ref_slug: slug }).first('id')) continue;
    try {
      const n = await db('users').where({ id: u.id }).whereNull('ref_slug').update({ ref_slug: slug });
      if (n) return slug;
      return (await db('users').where({ id: u.id }).first('ref_slug')).ref_slug; // set by a parallel request
    } catch (e) { /* taken in the meantime: try the next number */ }
  }
  throw new Error('Could not create a referral link.');
}
// The member a typed code or link name belongs to: okafor.a (link name) or TF7K2QMX (older code).
async function findReferrer(raw) {
  const v = String(raw || '').trim(); if (!v) return null;
  const q = getDb()('users').where({ role: 'investor' }).whereNot({ status: 'closed' });
  if (v.includes('.')) return q.where({ ref_slug: v.toLowerCase().replace(/^\/+|\/+$/g, '') }).first();
  const c = cleanCode(v); return c ? q.where({ ref_code: c }).first() : null;
}

// At sign-up: link the new investor to the member whose code they arrived with. Unknown codes are ignored.
async function attach(newUser, code) {
  if (newUser.role !== 'investor') return null;
  const db = getDb(); const c = String(code || '').trim();
  const ref = await findReferrer(c);
  if (!ref || ref.id === newUser.id) return null;
  await db('users').where({ id: newUser.id }).update({ referred_by: ref.id });
  await db('referrals').insert({ id: uuid(), referrer_id: ref.id, referred_id: newUser.id, status: 'joined', created_at: now() });
  await activity.log({ type: 'user', id: newUser.id }, 'referral.joined', { type: 'user', id: ref.id }, { code: c });
  return ref;
}

// When a payment is confirmed: if it is the referred member's first purchase, credit the referrer (locked).
async function onPaid(buyer, holding, payment, stakePart) {
  const db = getDb();
  const r = await db('referrals').where({ referred_id: buyer.id, status: 'joined' }).first();
  if (!r || !(stakePart > 0)) return null;
  const bonus = Math.round(stakePart * BONUS_PCT);
  const nowPart = Math.floor(bonus / 2), laterPart = bonus - nowPart; // half now, half at the first payout
  const txId = uuid(), nowTxId = uuid();
  const won = await db.transaction(async (trx) => {
    const n = await trx('referrals').where({ id: r.id, status: 'joined' }).update({ status: 'locked', holding_id: holding.id, payment_id: payment.id, purchase: stakePart, bonus, paid_now: nowPart, wallet_tx_id: txId, now_tx_id: nowTxId, credited_at: now() });
    if (!n) return false; // a parallel confirmation already credited it
    await trx('wallet_tx').insert({ id: nowTxId, user_id: r.referrer_id, type: 'referral', amount: nowPart, status: 'completed', memo: `Referral bonus · ${shortName(buyer.name)} · first half`, ref: holding.ref, holding_id: holding.id, created_at: now() });
    await trx('wallet_tx').insert({ id: txId, user_id: r.referrer_id, type: 'referral', amount: laterPart, status: 'locked', memo: `Referral bonus · ${shortName(buyer.name)} · second half`, ref: holding.ref, holding_id: holding.id, created_at: now() });
    return true;
  });
  if (!won) return null;
  const ref = await db('users').where({ id: r.referrer_id }).first();
  await activity.log({ type: 'system' }, 'referral.credited', { type: 'user', id: ref.id }, { referred: buyer.id, holding: holding.ref, bonus });
  const pkg = await db('packages').where({ id: holding.package_id }).first();
  await sendEmail({ to: ref.email, name: K.first(ref), category: 'wallet', ref: holding.ref, subject: `You earned a ${K.N(bonus)} referral bonus`,
    title: 'You earned a referral bonus', preheader: `${shortName(buyer.name)} made their first purchase on Tafiki`,
    lead: `**${shortName(buyer.name)}**, who joined Tafiki with your referral link, has paid for their first units. Half of your bonus is ready to withdraw now.`,
    hero: { label: 'Referral bonus', value: K.N(bonus), sub: `1.5% of ${K.N(stakePart)} · ${K.N(nowPart)} now, ${K.N(laterPart)} at the first payout`, tone: 'in' },
    blocks: [{ type: 'kv', title: 'Bonus details', rows: [['Referred member', shortName(buyer.name)], ['FOODCORE Mart', pkg ? pkg.name : ''], ['Their purchase', `${K.units(holding.units)} · ${K.N(stakePart)}`], ['Your bonus (1.5%)', K.N(bonus)], ['Ready to withdraw now', K.N(nowPart)], ['Locked until the first payout', K.N(laterPart)]] }],
    next: [`**${K.N(nowPart)}** is in your wallet now and you can withdraw it to your bank.`, `The other **${K.N(laterPart)}** shows as **locked** and unlocks when the first 90-day payout on this purchase is made.`, 'Share your referral link from **Refer and earn** in your account to earn more.'],
    cta: { label: 'See my referrals', url: K.link('me-refer') } });
  return bonus;
}

// After a payout run: bonuses tied to purchases that have now had their first payout become withdrawable.
async function releaseFor(holdingIds) {
  const db = getDb(); if (!holdingIds.length) return 0;
  const rs = await db('referrals').whereIn('holding_id', holdingIds).where({ status: 'locked' });
  let n = 0;
  for (const r of rs) {
    const won = await db.transaction(async (trx) => {
      const k = await trx('referrals').where({ id: r.id, status: 'locked' }).update({ status: 'released', released_at: now() });
      if (!k) return false;
      await trx('wallet_tx').where({ id: r.wallet_tx_id, status: 'locked' }).update({ status: 'completed' });
      return true;
    });
    if (!won) continue; n++;
    const ref = await db('users').where({ id: r.referrer_id }).first(); const buyer = await db('users').where({ id: r.referred_id }).first();
    await activity.log({ type: 'system' }, 'referral.released', { type: 'user', id: r.referrer_id }, { bonus: Number(r.bonus) });
    const later = Number(r.bonus) - Number(r.paid_now || 0);
    if (ref) await sendEmail({ to: ref.email, name: K.first(ref), category: 'wallet', ref: r.id, inAppOnly: true, subject: `The rest of your referral bonus is unlocked: ${K.N(later)}`,
      title: 'The rest of your referral bonus is unlocked', lead: `The first payout on **${shortName(buyer && buyer.name)}**'s purchase has been made, so the locked **${K.N(later)}** of your referral bonus can now be withdrawn.`,
      next: ['Withdraw it to your bank from your wallet whenever you are ready.'], cta: { label: 'Open my wallet', url: K.link('me-wallet') } });
  }
  return n;
}

// What the member sees on their Refer and earn page.
async function summary(u) {
  const db = getDb();
  const code = await slugFor(u);
  const rows = await db('referrals as r').leftJoin('users as x', 'x.id', 'r.referred_id').where('r.referrer_id', u.id).orderBy('r.created_at', 'desc')
    .select('r.id', 'r.status', 'r.purchase', 'r.bonus', 'r.paid_now', 'r.created_at', 'r.credited_at', 'r.released_at', 'x.name');
  const sum = (s) => rows.filter((r) => s.includes(r.status)).reduce((a, r) => a + Number(r.bonus || 0), 0);
  const lockedNow = rows.filter((r) => r.status === 'locked').reduce((a, r) => a + Number(r.bonus || 0) - Number(r.paid_now || 0), 0);
  return {
    code, link: linkFor(code), bonusPct: BONUS_PCT * 100,
    totals: { invited: rows.length, bought: rows.filter((r) => r.status !== 'joined').length, earned: sum(['locked', 'released']), locked: lockedNow, unlocked: sum(['locked', 'released']) - lockedNow },
    referrals: rows.map((r) => ({ id: r.id, name: shortName(r.name), status: r.status, joinedAt: r.created_at, purchase: r.purchase == null ? null : Number(r.purchase), bonus: r.bonus == null ? null : Number(r.bonus), paidNow: Number(r.paid_now || 0), creditedAt: r.credited_at, releasedAt: r.released_at })),
  };
}

async function lockedBalance(userId) {
  const r = await getDb()('wallet_tx').where({ user_id: userId, status: 'locked' }).sum({ s: 'amount' }).first();
  return Number(r.s) || 0;
}

module.exports = { BONUS_PCT, codeFor, slugFor, findReferrer, attach, onPaid, releaseFor, summary, lockedBalance, linkFor, cleanCode, shortName };
