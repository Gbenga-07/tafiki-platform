// CMEs sell FOODCORE Mart Units for Tafiki. Each one is approved in the console and gets a personal link
// (tafiki.com/?m=ADEYEMIT). Members who join through it are tied to that CME for good (users.marketer_id).
//
// Earnings, set in Console > Terms and Settings > CMEs (key 'marketers'):
// - commission: commissionPct (default 3%) of the UNIT CAPITAL of every confirmed purchase by those members.
//   The yearly membership fee is never counted.
// - unit bonus: every bonusEvery units sold (default 50) earns bonusUnits (default 0.5 unit), so 100 units sold has
//   earned 1 unit in all. extraAt100 adds more at each multiple of 100 if the owner wants the 100-unit bonus to stack.
//   The CME chooses to take each bonus as units or as its cash value; Finance fulfils it in the console.
// Commissions are paid out on request: the CME asks for everything earned, Finance pays and records the reference.
const crypto = require('crypto');
const { getDb } = require('../db');
const { uuid, now, HttpError, bad } = require('./util');
const { getSetting } = require('./settings');
const { getTerms } = require('./terms');
const { sendEmail } = require('./mailer');
const K = require('./emailkit');
const activity = require('./activity');
const config = require('../config');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const portalUrl = () => String(process.env.MARKETERS_URL || (String(config.appUrl || 'https://tafiki.com').replace(/\/+$/, '') + '/cme/')).replace(/\/?$/, '/');
const siteUrl = () => String(config.appUrl || 'https://tafiki.com').replace(/\/+$/, '');
// A CME's link reads tafiki.com/cme/eyiolawi.g: last name, a dot, the first initial (and a number if the code has one).
// The CME page at that address sends the visitor to the member website's own link reader (/?m=CODE), unchanged.
const slugFor = (code) => { const m = /^([A-Z]+?)([A-Z])(\d*)$/.exec(String(code || '')); return (m && !/^MK[A-Z0-9]{6}$/.test(code) ? `${m[1]}.${m[2]}${m[3]}` : String(code || '')).toLowerCase(); };
// how a code is written for people: surname.initial in small letters (eyiolawi.g), the same as the end of their link
const codeLabel = (code) => slugFor(code);
const linkFor = (code) => `${siteUrl()}/cme/${slugFor(code)}`;
// The link a CME shares to recruit other CMEs: it opens the CME application with their code filled in.
const recruitLinkFor = (code) => `${siteUrl()}/cme/join/?r=${slugFor(code)}`;
const cleanCode = (c) => String(c || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
const shortName = (name) => { const p = String(name || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0] || 'Member'; };
const first = (m) => String((m && m.name) || '').split(' ')[0] || 'there';
const TEAM = 'Tafiki Marketing';

async function rules() {
  const s = await getSetting('marketers'); const t = await getTerms();
  // commissionPct: on a member's first stake. repeatPct: on every stake that member buys after it.
  // overridePct / overrideRepeatPct: what a recruiting CME earns on the same two kinds of stake made by members of the CMEs they recruited.
  const pick = (v, d) => (v === undefined || v === null || v === '' ? d : Number(v));
  return { commissionPct: Number(s.commissionPct), repeatPct: pick(s.repeatPct, 2), overridePct: pick(s.overridePct, 0.5), overrideRepeatPct: pick(s.overrideRepeatPct, 0.2), bonusEvery: Number(s.bonusEvery), bonusUnits: Number(s.bonusUnits), extraAt100: Number(s.extraAt100) || 0,
    minPayout: Number(s.minPayout) || 0, open: s.open !== false, unitPrice: Number(t.unitPrice) || 1000000 };
}

// A CME's code is their last name followed by the first letter of their first name: Tolu Adeyemi is ADEYEMIT.
// Letters and digits only, 12 at most, so it works unchanged in the link the member website already reads
// (tafiki.com/?m=CODE). If the code is taken, a number is added: ADEYEMIT2, ADEYEMIT3.
const lettersOf = (v) => String(v || '').normalize('NFKD').replace(/[^\x00-\x7F]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
async function newCode(firstName, lastName) {
  const db = getDb(); const last = lettersOf(lastName), init = lettersOf(firstName).slice(0, 1);
  const taken = async (code) => !!(await db('marketers').where({ code }).first('id')) || !!(await db('users').where({ ref_code: code }).first('id'));
  if (last.length >= 2 && init) {
    for (let n = 1; n <= 99; n++) {
      const tail = n === 1 ? '' : String(n); const code = last.slice(0, 12 - 1 - tail.length) + init + tail;
      if (!/^MK[A-Z0-9]{6}$/.test(code) && !(await taken(code))) return code;
    }
  }
  for (let i = 0; i < 20; i++) { // a name with no usable letters: a random code instead
    const code = 'MK' + Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('');
    if (!(await taken(code))) return code;
  }
  throw new Error('Could not create a CME code.');
}

// Codes of active CMEs, kept in memory so a code typed into the referral box at member sign-up is recognised
// without a database call (isCode is asked synchronously). Refreshed on every approval, suspension and lookup.
const live = new Set(); let liveAt = 0;
async function refreshCodes() { try { const rows = await getDb()('marketers').where({ status: 'active' }).select('code'); live.clear(); rows.forEach((r) => live.add(r.code)); liveAt = Date.now(); } catch (e) { /* tables not there yet */ } }
const isCode = (c) => { const v = cleanCode(c); if (Date.now() - liveAt > 60000) { liveAt = Date.now(); refreshCodes(); } return /^MK[A-Z0-9]{6}$/.test(v) || live.has(v); };
setImmediate(() => { refreshCodes(); });

// An active CME by code. Pending, suspended or rejected CMEs' links do nothing.
async function findActive(raw) {
  const c = cleanCode(raw); if (c.length < 3) return null;
  const m = await getDb()('marketers').where({ code: c, status: 'active' }).first();
  if (m) live.add(m.code); else live.delete(c);
  return m || null;
}

// At member sign-up: tie the new member to the CME whose link they came with. Unknown codes are ignored.
async function attach(user, code) {
  if (!user || user.role !== 'investor') return null;
  const m = await findActive(code); if (!m) return null;
  await getDb()('users').where({ id: user.id }).whereNull('marketer_id').update({ marketer_id: m.id });
  await activity.log({ type: 'user', id: user.id }, 'marketer.member_joined', { type: 'marketer', id: m.id }, { code: m.code });
  return m;
}

// Units sold so far by a CME (every confirmed purchase that is not void).
async function unitsSold(marketerId, trx) {
  const r = await (trx || getDb())('marketer_commissions').where({ marketer_id: marketerId, kind: 'commission' }).whereNot({ status: 'void' }).sum({ s: 'units' }).first();
  return Number(r.s) || 0;
}

// New unit bonuses for every milestone passed and not yet recorded.
async function awardBonuses(m, R, quiet) {
  const db = getDb(); const sold = await unitsSold(m.id);
  if (!(R.bonusEvery > 0)) return [];
  const reached = Math.floor(sold / R.bonusEvery); const made = [];
  for (let k = 1; k <= reached; k++) {
    const milestone = k * R.bonusEvery;
    if (await db('marketer_bonuses').where({ marketer_id: m.id, milestone }).first('id')) continue;
    const units = R.bonusUnits + (milestone % 100 === 0 ? R.extraAt100 : 0);
    if (!(units > 0)) continue;
    const row = { id: uuid(), marketer_id: m.id, milestone, bonus_units: units, value: Math.round(units * R.unitPrice), status: 'earned', created_at: now() };
    try { await db('marketer_bonuses').insert(row); made.push(row); } catch (e) { /* recorded by a parallel confirmation */ }
  }
  for (const b of made) {
    await activity.log({ type: 'system' }, 'marketer.bonus_earned', { type: 'marketer', id: m.id }, { milestone: b.milestone, units: Number(b.bonus_units) });
    if (quiet) continue; // suspended: recorded, no email until the suspension is lifted
    await sendEmail({ to: m.email, name: first(m), category: 'payouts', team: TEAM, ref: m.code, subject: `You reached ${b.milestone} units: ${Number(b.bonus_units)} unit bonus`,
      title: `You reached ${b.milestone} units sold`, lead: `Well done. Your referrals have now bought **${b.milestone} FOODCORE Mart Units**, so you have earned a bonus.`,
      hero: { label: 'Unit bonus', value: `${Number(b.bonus_units)} unit${Number(b.bonus_units) === 1 ? '' : 's'}`, sub: `Worth ${K.N(b.value)} · take it as units or cash`, tone: 'in' },
      next: ['Open your CME portal and choose **units** or **cash** for this bonus.', 'Tafiki Finance then issues the units or pays the cash to your bank account.'],
      cta: { label: 'Choose my bonus', url: portalUrl() + '#bonuses' } });
  }
  return made;
}

// When a payment is confirmed: if the buyer came through a CME, record the commission and check bonuses.
async function onPaid(buyer, holding, payment, stakePart) {
  const db = getDb();
  const u = await db('users').where({ id: buyer.id }).first('marketer_id');
  if (!u || !u.marketer_id || !(stakePart > 0)) return null;
  const m = await db('marketers').where({ id: u.marketer_id }).first();
  // a suspended CME still earns: the commission is credited as usual, but cannot be requested until the suspension is lifted
  if (!m || !['active', 'suspended'].includes(m.status)) return null; const held = m.status === 'suspended';
  const R = await rules();
  // The rate: the member's first stake earns commissionPct, whatever its size; every stake they buy after it earns repeatPct.
  // A stake keeps the rate of its first payment, so a first stake paid in parts earns the first-stake rate on all of it.
  // The decision and the row are made one member at a time (the member's row is locked), and exactly one stake per member
  // earns the first-stake rate, even when two stakes are confirmed at the same moment:
  // - a stake already paid in part keeps the rate of its first payment;
  // - if another stake has already claimed the first-stake rate (first_stake), this one is a later stake;
  // - otherwise this stake is the first one if it is the member's earliest paid stake (by first payment; a stake paid
  //   without a payment row, or before the member joined through a CME, counts as earlier).
  const units = Math.max(1, Math.round(Number(holding.units) || 0));
  let pct, repeat;
  try {
    ({ pct, repeat } = await db.transaction(async (trx) => {
      await trx('users').where({ id: buyer.id }).forUpdate().first('id');
      const same = await trx('marketer_commissions').where({ holding_id: holding.id, user_id: buyer.id, marketer_id: m.id, kind: 'commission' }).orderBy('created_at', 'asc').first('pct', 'first_stake');
      let first;
      if (same) first = !!same.first_stake;
      else if (await trx('marketer_commissions').where({ user_id: buyer.id, kind: 'commission', first_stake: true }).whereNot({ holding_id: holding.id }).whereNot({ status: 'void' }).first('id')) first = false;
      else {
        const mine = await trx('payments').where({ holding_id: holding.id, status: 'success' }).orderBy([{ column: 'created_at' }, { column: 'id' }]).first('created_at', 'id');
        const at = mine ? mine.created_at : (payment.created_at || new Date()), atId = mine ? mine.id : payment.id;
        const before = await trx('holdings as h').where('h.user_id', buyer.id).whereNot('h.id', holding.id)
          .where((q) => q.whereIn('h.status', PAID).orWhere('h.payment_verified', true))
          .where((q) => q.whereNotExists(function () { this.select('*').from('payments as p').whereRaw('p.holding_id = h.id').where('p.status', 'success'); })
            .orWhereExists(function () { this.select('*').from('payments as p').whereRaw('p.holding_id = h.id').where('p.status', 'success').where((w) => w.where('p.created_at', '<', at).orWhere((x) => x.where('p.created_at', at).where('p.id', '<', atId))); }))
          .first('h.id');
        first = !before;
      }
      const p = same ? Number(same.pct) : first ? R.commissionPct : R.repeatPct;
      await trx('marketer_commissions').insert({ id: uuid(), marketer_id: m.id, user_id: buyer.id, holding_id: holding.id, holding_ref: holding.ref, payment_id: payment.id,
        units, purchase: stakePart, pct: p, amount: Math.round(stakePart * p / 100), status: 'earned', first_stake: first, created_at: now() });
      return { pct: p, repeat: !first };
    }));
  } catch (e) { return null; } // this payment already earned its commission
  const amount = Math.round(stakePart * pct / 100);
  await activity.log({ type: 'system' }, 'marketer.commission', { type: 'marketer', id: m.id }, { member: buyer.id, holding: holding.ref, units, amount });
  const pkg = await db('packages').where({ id: holding.package_id }).first();
  if (!held) await sendEmail({ to: m.email, name: first(m), category: 'payouts', team: TEAM, ref: holding.ref, subject: `Commission earned: ${K.N(amount)}`,
    title: 'You earned a commission', preheader: `${shortName(buyer.name)} bought ${K.units(units)}`,
    lead: `**${shortName(buyer.name)}**, who joined with your CME link, has paid for **${K.units(units)}**.`,
    hero: { label: 'Commission', value: K.N(amount), sub: `${pct}% of ${K.N(stakePart)} unit capital · ${pct === R.commissionPct && !repeat ? 'their first stake' : 'a later stake'}`, tone: 'in' },
    blocks: [{ type: 'kv', title: 'Sale', rows: [['Member', shortName(buyer.name)], ['FOODCORE Mart', pkg ? pkg.name : ''], ['Units', K.units(units)], ['Unit capital', K.N(stakePart)], ['Your commission', K.N(amount)]].filter((r) => r[1]) }],
    next: ['The commission is in your portal now. Request a payout whenever you are ready.'], cta: { label: 'Open my portal', url: portalUrl() } });
  await awardBonuses(m, R, held);
  await overrideFor(m, buyer, holding, payment, stakePart, R, repeat, pkg);
  return amount;
}

// The recruiter's override: when a member of a CME someone recruited pays, the recruiter earns overridePct on that
// member's first stake (whatever its size) and overrideRepeatPct on every later stake. One level only: the recruiter's
// own recruiter earns nothing from it. FOODCORE pays it; the selling CME's commission is unchanged.
// A stake keeps the rate of its first payment, so a first stake paid in parts earns the first-stake rate on all of it.
async function overrideFor(m, buyer, holding, payment, stakePart, R, later, pkg) {
  const db = getDb();
  if (!m.recruited_by || m.recruited_by === m.id) return null;
  const a = await db('marketers').where({ id: m.recruited_by }).first();
  if (!a || !['active', 'suspended'].includes(a.status)) return null; // a closed or rejected recruiter earns nothing
  const same = await db('marketer_commissions').where({ holding_id: holding.id, user_id: buyer.id, marketer_id: a.id, kind: 'override' }).orderBy('created_at', 'asc').first('pct', 'first_stake');
  const pct = same ? Number(same.pct) : later ? R.overrideRepeatPct : R.overridePct;
  const amount = Math.round(stakePart * pct / 100);
  if (!(amount > 0)) return null;
  try {
    await db('marketer_commissions').insert({ id: uuid(), marketer_id: a.id, kind: 'override', via_marketer_id: m.id, user_id: buyer.id, holding_id: holding.id, holding_ref: holding.ref, payment_id: payment.id,
      units: 0, purchase: 0, base: stakePart, pct, amount, status: 'earned', first_stake: same ? !!same.first_stake : !later, created_at: now() });
  } catch (e) { return null; } // this payment already earned its override
  await activity.log({ type: 'system' }, 'marketer.override', { type: 'marketer', id: a.id }, { via: m.id, member: buyer.id, holding: holding.ref, amount });
  if (a.status === 'active') await sendEmail({ to: a.email, name: first(a), category: 'payouts', team: TEAM, ref: holding.ref, subject: `Override earned: ${K.N(amount)}`,
    title: 'You earned an override', preheader: `A member of ${shortName(m.name)} bought units`,
    lead: `**${shortName(m.name)}**, the CME you recruited, made a sale: **${shortName(buyer.name)}** has paid for **${K.units(holding.units)}**.`,
    hero: { label: 'Override', value: K.N(amount), sub: `${pct}% of ${K.N(stakePart)} unit capital · ${later && !same ? 'a later stake' : 'their first stake'}`, tone: 'in' },
    blocks: [{ type: 'kv', title: 'Sale', rows: [['Recruited CME', shortName(m.name)], ['Member', shortName(buyer.name)], ['FOODCORE Mart', pkg ? pkg.name : ''], ['Unit capital', K.N(stakePart)], ['Your override', K.N(amount)]].filter((r) => r[1]) }],
    next: ['The override is in your portal now, beside your commission. Request a payout whenever you are ready.', `${shortName(m.name)} keeps their full commission: FOODCORE pays your override.`], cta: { label: 'Open my portal', url: portalUrl() } });
  return amount;
}

const n = (v) => (v == null ? null : Number(v));
const stageCounts = (members, stakes) => { const by = (id) => stakes.filter((h) => h.user_id === id);
  const paid = members.filter((x) => by(x.id).some((h) => PAID.includes(h.status) || h.payment_verified)).length;
  const selected = members.filter((x) => { const hs = by(x.id); return hs.length && !hs.some((h) => PAID.includes(h.status) || h.payment_verified); }).length;
  return { stagePaid: paid, stageSelected: selected, stageJoined: members.length - paid - selected }; };
const viewMarketer = (m) => m && ({ id: m.id, name: m.name, email: m.closed_email || m.email, phone: m.phone, city: m.city, state: m.state, code: m.closed_code || m.code, status: m.status, link: linkFor(m.closed_code || m.code),
  bank: m.bank_name ? { name: m.bank_name, accountLast4: String(m.bank_account || '').slice(-4), accountName: m.bank_account_name } : null,
  hasPhoto: !!m.photo, idCheck: m.kyc_status || 'none', idBy: m.kyc_status === 'verified' ? m.kyc_by || null : null, calledAt: m.called_at || null, autoApprove: autoApproveOn(), termsVersion: m.terms_version || null, agreedAt: m.agreed_at || null, createdAt: m.created_at, decidedAt: m.decided_at, decisionNote: m.decision_note });

// The latest Smile ID result on a CME's identity check, for the team: what was checked and what Smile ID said.
// why: the plain reason a result is waiting for the team. 'name' = fewer than two names match the ID or bank account; 'noselfie' = a phone number check.
const idWhy = (c) => (!c || c.status !== 'review' ? '' : /does not match/i.test(c.result_text || '') ? 'name' : /(selfie|NIN or bank account) check is needed/i.test(c.result_text || '') ? 'noselfie' : 'other');
const idInfoOf = (c) => (c ? { status: c.status, idType: c.id_type || null, code: c.result_code || null, text: c.result_text || null, smile: c.smile_text || null, at: c.completed_at || c.created_at, why: idWhy(c) } : null);
async function idAt(marketerId) { const r = await getDb()('marketer_kyc_checks').where({ marketer_id: marketerId }).whereNotNull('completed_at').max({ at: 'completed_at' }).first(); return r && r.at ? new Date(r.at).toISOString() : null; }
async function idInfo(marketerId) { const db = getDb(); // the newest check that has a result, else the newest one opened
  const c = await db('marketer_kyc_checks').where({ marketer_id: marketerId }).whereNotNull('completed_at').orderBy('completed_at', 'desc').first() || await db('marketer_kyc_checks').where({ marketer_id: marketerId }).orderBy('created_at', 'desc').first();
  return idInfoOf(c); }

// One referred member as the CME sees them, with full contact details and every stake, for follow-up.
// stage: paid (at least one paid stake) · selected (units chosen, payment not made or not yet confirmed) · joined (no units chosen yet)
const PAID = ['reserved', 'active', 'redeem', 'closed']; // or any stake whose payment is verified ('confirming' alone means a transfer waiting for Finance)
function memberView(x, hs, inReview, earned, R) {
  const stakeOf = (h) => {
    const paid = PAID.includes(h.status) || !!h.payment_verified;
    const st = paid ? 'paid' : h.status === 'confirming' || inReview.has(h.id) ? 'review' : h.status === 'unpaid' ? ( h.reserved_until && new Date(h.reserved_until) < new Date() ? 'lapsed' : 'awaiting') : h.status === 'cancelled' ? 'cancelled' : h.status;
    const price = Number(h.unit_price) > 0 ? Number(h.unit_price) : R.unitPrice;
    return { ref: h.ref, mart: h.package_name || 'FOODCORE', units: Number(h.units), amount: Number(h.amount) || Number(h.units) * price, status: st, selectedAt: h.created_at, paidAt: h.paid_at || null, payBy: st === 'awaiting' ? h.reserved_until : null };
  };
  const stakes = hs.map(stakeOf);
  const paid = stakes.filter((s) => s.status === 'paid'), open = stakes.filter((s) => ['awaiting', 'review'].includes(s.status));
  const stage = paid.length ? 'paid' : open.length || stakes.some((s) => ['lapsed', 'cancelled'].includes(s.status)) ? 'selected' : 'joined';
  const last = [x.created_at, ...hs.map((h) => h.paid_at || h.created_at)].filter(Boolean).map((d) => new Date(d)).sort((a, b) => b - a)[0];
  // a CME sees only a member's name, phone, email and unit details: no address, city or identity-check status
  return { id: x.id, name: x.name, email: x.email, phone: x.phone, joinedAt: x.created_at,
    stage, unitsPaid: paid.reduce((a, s) => a + s.units, 0), amountPaid: paid.reduce((a, s) => a + s.amount, 0), unitsOpen: open.reduce((a, s) => a + s.units, 0), amountOpen: open.reduce((a, s) => a + s.amount, 0),
    inReview: stakes.some((s) => s.status === 'review'), lastActivity: last || null, stakes,
    units: earned ? earned.units : 0, purchase: earned ? earned.purchase : 0, commission: earned ? earned.commission : 0 };
}

// Everything one CME's portal shows.
async function summary(m, opts = {}) {
  const db = getDb(); const R = await rules();
  const members = await db('users').where({ marketer_id: m.id }).orderBy('created_at', 'desc').select('id', 'name', 'email', 'phone', 'created_at', 'status');
  // every stake each member has started, so the CME can follow up: selected but not paid, paid, or never selected
  const ids = members.map((x) => x.id);
  const stakes = ids.length ? await db('holdings as h').leftJoin('packages as p', 'p.id', 'h.package_id').whereIn('h.user_id', ids).orderBy('h.created_at', 'desc')
    .select('h.id', 'h.user_id', 'h.ref', 'h.units', 'h.amount', 'h.status', 'h.payment_verified', 'h.reserved_until', 'h.paid_at', 'h.created_at', 'p.name as package_name', 'p.unit_price') : [];
  const review = ids.length ? await db('payments').whereIn('holding_id', stakes.map((h) => h.id)).where({ status: 'pending_review' }).select('holding_id') : [];
  const inReview = new Set(review.map((x) => x.holding_id));
  const comms = await db('marketer_commissions').where({ marketer_id: m.id }).orderBy('created_at', 'desc');
  const bonuses = await db('marketer_bonuses').where({ marketer_id: m.id }).orderBy('milestone', 'asc');
  const payouts = await db('marketer_payouts').where({ marketer_id: m.id }).orderBy('created_at', 'desc');
  const live = comms.filter((c) => c.status !== 'void');
  const sum = (st) => live.filter((c) => !st || st.includes(c.status)).reduce((a, c) => a + Number(c.amount), 0);
  const sold = live.filter((c) => (c.kind || 'commission') === 'commission').reduce((a, c) => a + Number(c.units), 0);
  const byMember = {}; live.filter((c) => (c.kind || 'commission') === 'commission').forEach((c) => { const x = byMember[c.user_id] || (byMember[c.user_id] = { units: 0, purchase: 0, commission: 0 }); x.units += Number(c.units); x.purchase += Number(c.purchase); x.commission += Number(c.amount); });
  const step = R.bonusEvery || 50, next = (Math.floor(sold / step) + 1) * step;
  const idc = m.kyc_status && m.kyc_status !== 'verified' ? await idInfo(m.id) : null;
  // CMEs this CME recruited, with the sales their members made and the override earned on them
  const recruits = await db('marketers').where({ recruited_by: m.id }).orderBy('recruited_at', 'desc').select('id', 'name', 'email', 'phone', 'code', 'closed_code', 'status', 'recruited_at', 'created_at');
  const ovr = live.filter((c) => c.kind === 'override');
  const rIds = recruits.map((x) => x.id);
  const rSales = rIds.length ? await db('marketer_commissions').whereIn('marketer_id', rIds).where({ kind: 'commission' }).whereNot({ status: 'void' }).groupBy('marketer_id').select('marketer_id').sum({ units: 'units', purchase: 'purchase' }).countDistinct({ buyers: 'user_id' }) : [];
  const rMembers = rIds.length ? await db('users').whereIn('marketer_id', rIds).groupBy('marketer_id').select('marketer_id').count({ n: '*' }) : [];
  const recruitView = recruits.map((x) => { const sl = rSales.find((y) => y.marketer_id === x.id) || {}; const mm = rMembers.find((y) => y.marketer_id === x.id) || {};
    const o = ovr.filter((c) => c.via_marketer_id === x.id);
    // the console (full) sees who the recruit is; the recruiter's own portal sees only a shortened name
    return { ...(opts.full ? { id: x.id, name: x.name, email: x.email, phone: x.phone } : { name: shortName(x.name) }), code: codeLabel(x.closed_code || x.code), status: x.status, joinedAt: x.recruited_at || x.created_at, members: Number(mm.n || 0), buyers: Number(sl.buyers || 0),
      units: Number(sl.units || 0), sales: Number(sl.purchase || 0), override: o.reduce((a, c) => a + Number(c.amount), 0) }; });
  // the units of each stake an override came from (an override row itself carries no units)
  const ovrRefs = [...new Set(comms.filter((c) => c.kind === 'override' && c.holding_ref).map((c) => c.holding_ref))];
  const ovrUnits = ovrRefs.length ? Object.fromEntries((await db('holdings').whereIn('ref', ovrRefs).select('ref', 'units')).map((h) => [h.ref, Number(h.units)])) : {};
  const ovrBuyers = ovr.length ? await db('users').whereIn('id', [...new Set(ovr.map((c) => c.user_id))]).select('id', 'name') : [];
  const viaName = (id) => { const x = recruits.find((y) => y.id === id); return x ? (opts.full ? x.name : shortName(x.name)) : 'a recruited CME'; };
  const recruiter = m.recruited_by ? await db('marketers').where({ id: m.recruited_by }).first('id', 'name', 'code', 'closed_code', 'status') : null;
  return {
    // idWhy tells the CME's own screen why a result is waiting (never the name on the account); idInfo is the full note, for the console only
    marketer: { ...viewMarketer(m), recruitLink: recruitLinkFor(m.closed_code || m.code), recruitedBy: recruiter ? { name: opts.full ? recruiter.name : shortName(recruiter.name), code: codeLabel(recruiter.closed_code || recruiter.code), ...(opts.full ? { id: recruiter.id, status: recruiter.status, at: m.recruited_at } : {}) } : null, idAt: await idAt(m.id), ...(m.kyc_status === 'review' && idc ? { idWhy: idc.why } : {}), ...(opts.full && idc ? { idInfo: idc } : {}) }, rules: R,
    totals: { members: members.length, buyers: Object.keys(byMember).length, ...stageCounts(members, stakes), units: sold, commission: sum(), available: sum(['earned']), requested: sum(['requested']), paid: sum(['paid']),
      own: live.filter((c) => (c.kind || 'commission') === 'commission').reduce((a, c) => a + Number(c.amount), 0), override: ovr.reduce((a, c) => a + Number(c.amount), 0), recruits: recruits.length, bonusUnits: bonuses.reduce((a, b) => a + Number(b.bonus_units), 0), bonusValue: bonuses.reduce((a, b) => a + Number(b.value), 0), nextMilestone: next, toNext: next - sold },
    members: members.map((x) => memberView(x, stakes.filter((h) => h.user_id === x.id), inReview, byMember[x.id], R)),
    recruits: recruitView,
    commissions: comms.map((c) => { const who = members.find((x) => x.id === c.user_id); const ob = c.kind === 'override' ? ovrBuyers.find((x) => x.id === c.user_id) : null;
      return { id: c.id, at: c.created_at, kind: c.kind || 'commission', member: c.kind === 'bonus' ? 'Unit bonus taken as cash' : c.kind === 'override' ? (ob ? (opts.full ? ob.name : shortName(ob.name)) : 'Member') : who ? who.name : 'Member', via: c.kind === 'override' ? viaName(c.via_marketer_id) : undefined, ...(opts.full && c.kind === 'override' ? { viaId: c.via_marketer_id } : {}), first: !!c.first_stake, holdingRef: c.holding_ref, units: Number(c.units), stakeUnits: c.kind === 'override' ? (ovrUnits[c.holding_ref] || 0) : Number(c.units), purchase: c.kind === 'override' ? Number(c.base || 0) : Number(c.purchase), pct: Number(c.pct), amount: Number(c.amount), status: c.status, payoutId: c.payout_id }; }),
    bonuses: bonuses.map((b) => ({ id: b.id, milestone: b.milestone, units: Number(b.bonus_units), value: Number(b.value), choice: b.choice, status: b.status, at: b.created_at, chosenAt: b.chosen_at, fulfilledAt: b.fulfilled_at, note: b.note })),
    payouts: payouts.map((p) => ({ id: p.id, amount: Number(p.amount), status: p.status, reference: p.reference, reason: p.reason, at: p.created_at, decidedAt: p.decided_at })),
  };
}

// A bonus taken as cash is added to the CME's wallet at once: one line, kind 'bonus', paid out with their next payout.
async function creditBonusCash(trx, b) {
  const pid = 'bn-' + String(b.id).replace(/-/g, '').slice(0, 32); // fits the 36-character column (MariaDB refuses anything longer)
  if (await trx('marketer_commissions').where({ payment_id: pid }).first()) return false;
  await trx('marketer_commissions').insert({ id: uuid(), marketer_id: b.marketer_id, user_id: '', holding_id: b.id, holding_ref: `${b.milestone}-unit bonus`, payment_id: pid, units: 0, purchase: 0, pct: 0, amount: Number(b.value), status: 'earned', kind: 'bonus', created_at: now() });
  return true;
}
async function chooseBonus(m, id, choice) {
  if (!['unit', 'cash'].includes(choice)) throw bad('Choose units or cash.');
  const db = getDb();
  if (choice === 'cash') {
    const b = await db.transaction(async (trx) => {
      const k = await trx('marketer_bonuses').where({ id, marketer_id: m.id }).whereIn('status', ['earned', 'chosen']).update({ choice, status: 'fulfilled', chosen_at: now(), fulfilled_at: now(), note: 'Added to your wallet' });
      if (!k) throw bad('This bonus has already been fulfilled.');
      const row = await trx('marketer_bonuses').where({ id }).first(); await creditBonusCash(trx, row); return row;
    });
    await activity.log({ type: 'marketer', id: m.id }, 'marketer.bonus_chosen', { type: 'marketer', id: m.id }, { bonus: id, choice, credited: Number(b.value) });
    await sendEmail({ to: m.email, name: first(m), category: 'payouts', team: 'Tafiki Finance', ref: id, subject: `Your ${b.milestone}-unit bonus is in your wallet`, title: 'Your bonus was added to your wallet',
      lead: `You took your ${b.milestone}-unit bonus as cash. **${K.N(b.value)}** has been added to your wallet.`, next: ['It shows in your history, and you can request it with your next payout.'], cta: { label: 'Open my portal', url: portalUrl() + '#payouts' } });
    return b;
  }
  const k = await db('marketer_bonuses').where({ id, marketer_id: m.id }).whereIn('status', ['earned', 'chosen']).update({ choice, status: 'chosen', chosen_at: now() });
  if (!k) throw bad('This bonus has already been fulfilled.');
  await activity.log({ type: 'marketer', id: m.id }, 'marketer.bonus_chosen', { type: 'marketer', id: m.id }, { bonus: id, choice });
  return db('marketer_bonuses').where({ id }).first();
}
async function requestPayout(m, opts = {}) { // opts.final: the last payout when a CME closes their account (any amount)
  if (m.status !== 'active') throw new HttpError(403, 'Your CME account is not active yet.');
  if (!m.bank_account) throw bad('Add your bank account in Profile before requesting a payout.');
  const db = getDb(); const R = await rules(); const id = uuid();
  const amount = await db.transaction(async (trx) => {
    const rows = await trx('marketer_commissions').where({ marketer_id: m.id, status: 'earned' }).select('id', 'amount');
    const total = rows.reduce((a, c) => a + Number(c.amount), 0);
    if (!(total > 0)) throw bad('There is no commission to pay out yet.');
    if (total < R.minPayout && !opts.final) throw bad(`The minimum payout is ${K.N(R.minPayout)}.`);
    await trx('marketer_payouts').insert({ id, marketer_id: m.id, amount: total, status: 'requested', created_at: now() });
    const k = await trx('marketer_commissions').whereIn('id', rows.map((c) => c.id)).where({ status: 'earned' }).update({ status: 'requested', payout_id: id });
    if (k !== rows.length) throw new HttpError(409, 'Your balance changed. Please try again.');
    return total;
  });
  await activity.log({ type: 'marketer', id: m.id }, 'marketer.payout_requested', { type: 'marketer', id: m.id }, { payout: id, amount });
  await require('./alerts').send('purchases', { ref: m.code, subject: `CME payout requested: ${m.name} · ${K.N(amount)}`, title: 'A CME asked for a payout',
    lead: `**${m.name}** (${codeLabel(m.code)}) has asked for their commission of **${K.N(amount)}**.`, next: ['Pay it to their bank account, then mark it paid in Console > Marketers.'] });
  return db('marketer_payouts').where({ id }).first();
}

// Console decisions --------------------------------------------------------------------------------------------
async function decide(id, action, admin, note) {
  const db = getDb(); const m = await db('marketers').where({ id }).first();
  if (!m) throw new HttpError(404, 'CME not found.');
  const to = { approve: 'active', reactivate: 'active', suspend: 'suspended', reject: 'rejected' }[action];
  const from = { approve: ['pending', 'rejected'], reactivate: ['suspended', 'closed'], suspend: ['active', 'pending'], reject: ['pending'] }[action];
  if (!to) throw bad('Unknown action.');
  if (!from.includes(m.status)) throw bad(`This CME is ${m.status}.`);
  if (m.status === 'closed' && m.closed_email) { // reopening: the email and code come back, unless the person has since opened a new account with them
    if (await db('marketers').where({ email: m.closed_email }).whereNot({ id }).first('id')) throw bad('This person has opened a new CME account with the same email. Use that account instead.');
    const codeFree = m.closed_code && !(await db('marketers').where({ code: m.closed_code }).whereNot({ id }).first('id'));
    m.email = m.closed_email; m.code = codeFree ? m.closed_code : await newCode(...String(m.name).split(/\s+(?=\S+$)/));
    await db('marketers').where({ id }).update({ email: m.email, code: m.code, closed_email: null, closed_code: null });
  }
  await db('marketers').where({ id }).update({ status: to, decided_by: admin.id, decided_at: now(), decision_note: note ? String(note).slice(0, 200) : null, updated_at: now() });
  if (to === 'active') live.add(m.code); else live.delete(m.code);
  if (to !== 'active') await db('sessions').where({ actor_type: 'marketer', actor_id: id }).whereNull('revoked_at').update({ revoked_at: now() });
  await activity.log({ type: 'admin', id: admin.id }, 'marketer.' + action, { type: 'marketer', id }, note ? { note } : null);
  const fresh = await db('marketers').where({ id }).first();
  if (action === 'approve') await welcome(m, 'Your application has been approved. Your personal link is ready to share.', false);
  if (action === 'reject') await sendEmail({ to: m.email, name: first(m), category: 'account', team: TEAM, ref: m.code, subject: 'Your Company Marketing Executive application', title: 'About your application',
    lead: 'Thank you for applying to market FOODCORE Mart Units. We are not able to approve your application at this time.', next: note ? [String(note)] : ['Write to info@tafiki.com if you have any questions.'] });
  if (action === 'suspend') await sendEmail({ to: m.email, name: first(m), category: 'account', team: TEAM, ref: m.code, subject: 'Your Tafiki CME account is suspended', title: 'Your CME account is suspended',
    lead: 'Your CME link is paused, so it does not bring in new members while the account is suspended. Commission on payments by your existing members is still credited to you, and you can request it once the suspension is lifted.', next: ['Write to info@tafiki.com to discuss it.'] });
  return fresh;
}

// A CME closes their own account (clause 20: they may stop at any time). Their link stops at once and nothing is earned
// after the end date. What they have earned up to then is still theirs: any balance goes into a final payout request for
// Finance, whatever the amount. The team can reopen the account from the console.
async function closeOwn(m, reason) {
  const db = getDb(); if (!['active', 'pending'].includes(m.status)) throw bad('This account cannot be closed from here. Write to info@tafiki.com.');
  const rows = await db('marketer_commissions').where({ marketer_id: m.id, status: 'earned' }).select('amount'); const due = rows.reduce((a, c) => a + Number(c.amount), 0);
  if (due > 0 && !m.bank_account) throw bad(`You have ${K.N(due)} in your wallet. Add your bank account in Profile first, so we can pay it to you when you close.`);
  let payout = null; if (due > 0 && m.status === 'active') payout = await requestPayout(m, { final: true });
  const why = String(reason || '').trim().slice(0, 150);
  // the email and the code are let go, so the same person can apply again with them; what they were is kept on the record
  await db('marketers').where({ id: m.id }).update({ status: 'closed', decided_by: null, decided_at: now(), decision_note: ('Closed by the CME' + (why ? ': ' + why : '')).slice(0, 200), updated_at: now(),
    closed_email: m.email, closed_code: m.code, email: `closed-${m.id}@closed.invalid`, code: 'ZZ' + require('crypto').randomBytes(8).toString('hex').toUpperCase().slice(0, 10) });
  live.delete(m.code);
  await db('sessions').where({ actor_type: 'marketer', actor_id: m.id }).whereNull('revoked_at').update({ revoked_at: now() });
  await activity.log({ type: 'marketer', id: m.id }, 'marketer.closed', { type: 'marketer', id: m.id }, { reason: why || null, finalPayout: payout ? Number(payout.amount) : 0 });
  const pending = await db('marketer_payouts').where({ marketer_id: m.id, status: 'requested' }).select('amount'); const owed = pending.reduce((a, p) => a + Number(p.amount), 0);
  await sendEmail({ to: m.email, name: first(m), category: 'account', team: TEAM, ref: m.code, subject: 'Your Tafiki CME account is closed', title: 'Your CME account is closed',
    lead: 'You closed your Company Marketing Executive account. Your personal link no longer works and no new commission is earned from today.',
    blocks: owed > 0 ? [{ type: 'kv', title: 'Still to be paid to you', rows: [['Amount', K.N(owed)], ['Paid to', `${m.bank_name || ''} •••• ${String(m.bank_account || '').slice(-4)}`]] }] : [],
    next: [owed > 0 ? 'Tafiki Finance will pay the amount above to your bank account.' : 'There is nothing left to pay out.', 'Changed your mind? You can apply again with the same email at any time, or write to info@tafiki.com and we can reopen this account.'], help: false });
  try { await require('./alerts').send('registrations', { ref: m.code, subject: `CME closed their account: ${m.name}`, title: 'A CME closed their account',
    lead: `**${m.name}** (${codeLabel(m.code)}) closed their CME account.${why ? ' Reason given: ' + why : ''}`, next: [owed > 0 ? `Finance: ${K.N(owed)} is waiting to be paid to them in Console > CMEs.` : 'Nothing is owed to them.', 'You can reopen the account with Reactivate in Console > CMEs.'] }); } catch (e) { console.error(e); }
  return { ok: true, finalPayout: owed };
}
// The welcome email every CME gets once their account is open (approved, automatically or by the team).
const WELCOME_SUBJECT = 'You are now a Tafiki Company Marketing Executive';
// Launch (owner, 17 Dec 2026): Tafiki opens to members on 4 January 2027. Until then the welcome email says so: CMEs
// market now, units can be bought from that day. CME_MEMBERS_OPEN=YYYY-MM-DD changes the date; after it the note is left out.
const membersOpen = () => { const d = new Date((process.env.CME_MEMBERS_OPEN || '2027-01-04') + 'T00:00:00+01:00'); return isNaN(d) ? null : d; };
const openDay = (d) => d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }).replace(',', '');
const CALL_LINE = 'Expect a call from one of our team members, who will welcome you and walk you through FOODCORE Mart Units.';
// Before the members-open date: what a CME does now, and what changes on the day. Shared by the welcome email and the "What next?" email.
async function launchContent(m) {
  const open = membersOpen(); if (!open || Date.now() >= open.getTime()) return null; const day = openDay(open); const R = await rules();
  return { note: { type: 'note', tone: 'info', title: 'What comes next', text: `Tafiki opens officially for members on **${day}**. You can start your marketing activities now. FOODCORE Mart Units become available to buy from **${day}**, and you earn commission when your members' payments are confirmed from then on.` },
    next: ['Start now: share your link and tell people about FOODCORE Mart Units.', `People can sign up through your link and get verified before ${day}, so they are ready to buy on the day.`, `From ${day}, every first stake your members buy earns you ${R.commissionPct}%, and every stake after earns you ${R.repeatPct}%.`, CALL_LINE] };
}
const linkBlocks = (m) => [{ type: 'link', title: 'Your CME link', label: linkFor(m.code), url: linkFor(m.code), sub: `Code ${codeLabel(m.code)}` },
  { type: 'link', title: 'Your recruitment link', label: recruitLinkFor(m.code), url: recruitLinkFor(m.code), sub: 'For people who want to become CMEs themselves' }];
// The welcome email. Until the members-open date it carries the "What next?" content; after that it is the original welcome.
async function welcome(m, lead, callNext) {
  const L = await launchContent(m); const blocks = linkBlocks(m); if (L) blocks.unshift(L.note);
  const next = L ? L.next
    : ['Share your link with people who want to co-own a FOODCORE Mart.', 'Everyone who joins through it is tied to you, and every unit they buy earns you commission.', callNext ? 'A member of our team will still call to welcome you and walk you through FOODCORE Mart Units.' : 'Track your sales, bonuses and payouts in your portal.'];
  await sendEmail({ to: m.email, name: first(m), category: 'account', team: TEAM, ref: codeLabel(m.code), subject: WELCOME_SUBJECT, title: 'Welcome to the Tafiki marketing team',
    lead: lead || 'Your account is open. Your personal link is ready to share.', blocks, next, cta: { label: 'Open my portal', url: portalUrl() } });
  try { await packEmail(m); } catch (e) { console.error('cme pack email', e.message); }
}
// The CME's working documents, as their own email: the remuneration package and the Mart Unit offer they share with
// members. Sent once, right after the welcome, and by npm run send-brochures to CMEs approved earlier.
const PACK_SUBJECT = 'Your CME Remuneration Package and the FOODCORE Mart Unit Offer';
const hadPack = async (m) => !!(await getDb()('emails').where({ to_email: m.email, subject: PACK_SUBJECT }).whereNot({ status: 'failed' }).first('id'));
async function packEmail(m) {
  if (await hadPack(m)) return false; const R = await rules();
  await sendEmail({ to: m.email, name: first(m), category: 'account', team: TEAM, ref: codeLabel(m.code), subject: PACK_SUBJECT, title: 'Your two working documents', docs: ['cme', 'offer'],
    lead: 'Attached are the two documents you need as a Tafiki Company Marketing Executive: one shows **what you earn**, the other is **what you share** with the people you bring in.',
    blocks: [{ type: 'kv', title: 'Attached (PDF)', rows: [['CME Remuneration Package', `Your commission (${R.commissionPct}% on a first stake, ${R.repeatPct}% on every later stake), unit bonuses and second-level commission, with worked examples`], ['FOODCORE Mart Unit Offer', 'The member brochure: packages from 1 to 50 units, projected profit sharing every 90 days, the 2% food package and capital back']] },
      { type: 'link', title: 'Your CME link', label: linkFor(m.code), url: linkFor(m.code), sub: `Code ${codeLabel(m.code)}` },
      { type: 'note', tone: 'info', text: 'The CME Remuneration Package is for you only. Please share only the **Mart Unit Offer** with members. The full rules are in the CME Terms and Conditions.' }],
    next: ['Read the CME Remuneration Package so you know exactly what each sale earns you.', 'Send the Mart Unit Offer to people who want to co-own a FOODCORE Mart, together with your CME link.', 'Members who join through your link are tied to you.'],
    cta: { label: 'Open my portal', url: portalUrl() } });
  return true;
}
// "What next?": for CMEs approved before this content was in the welcome email. Only before the members-open date.
const WHATNEXT_SUBJECT = 'What next?';
async function whatNext(m) {
  const L = await launchContent(m); if (!L) return false;
  await sendEmail({ to: m.email, name: first(m), category: 'account', team: TEAM, ref: codeLabel(m.code), subject: WHATNEXT_SUBJECT, title: 'What next?',
    lead: 'Thank you for joining the Tafiki marketing team. Here is what happens between now and the official opening.', blocks: [L.note, ...linkBlocks(m)], next: L.next, cta: { label: 'Open my portal', url: portalUrl() } });
  return true;
}
const hadWhatNext = async (m) => !!(await getDb()('emails').where({ to_email: m.email, subject: WHATNEXT_SUBJECT }).whereNot({ status: 'failed' }).first('id'));
// Has this CME already had the welcome email? (sent, or waiting in the outbox)
// Before the members-open date only a welcome that carries the opening note counts, so CMEs welcomed before the note existed get it too
const hadWelcome = async (m) => { const open = membersOpen(); const q = getDb()('emails').where({ to_email: m.email, subject: WELCOME_SUBJECT }).whereNot({ status: 'failed' });
  if (open && Date.now() < open.getTime()) q.where('body_text', 'like', '%opens officially for members%');
  return !!(await q.first('id')); };
// A pending CME whose identity Smile ID has verified is approved at once, so they can start before the welcome call.
// CME_AUTO_APPROVE=off keeps approval with the team. A result that needs review never approves.
const autoApproveOn = () => !/^(off|0|false|no|manual)$/i.test((process.env.CME_AUTO_APPROVE || '').trim());
async function autoApprove(id) {
  if (!autoApproveOn()) return false; const db = getDb();
  const who = await db('marketers').where({ id }).first('kyc_by'); const team = !!who && who.kyc_by === 'team'; // identity approved by Tafiki, not by Smile ID
  const k = await db('marketers').where({ id, status: 'pending', kyc_status: 'verified', email_verified: true }).update({ status: 'active', decided_by: null, decided_at: now(), decision_note: team ? 'Approved by Tafiki: identity confirmed by the team' : 'Approved automatically: identity verified by Smile ID', updated_at: now() });
  if (!k) return false; const m = await db('marketers').where({ id }).first(); live.add(m.code);
  await activity.log({ type: 'system' }, 'marketer.approve', { type: 'marketer', id }, { auto: true, reason: team ? 'Identity approved by Tafiki' : 'Identity verified by Smile ID' });
  await welcome(m, (team ? 'Tafiki has approved' : 'Smile ID has confirmed') + ' your identity and your account is open. Your personal link is ready to share.', true);
  try { await require('./alerts').send('registrations', { ref: m.code, subject: `CME approved${team ? '' : ' automatically'}: ${m.name}`, title: 'A CME was approved after their identity check',
    lead: `**${m.name}** (${codeLabel(m.code)}) ${team ? 'was approved by Tafiki' : 'passed the Smile ID identity check'} and is now active.`, next: ['Call them to welcome them. You can suspend the account in Console > CMEs if anything is wrong.'] }); } catch (e) { console.error(e); }
  return true;
}
async function decidePayout(id, pay, admin, info = {}) {
  const db = getDb();
  const p = await db('marketer_payouts').where({ id }).first(); if (!p) throw new HttpError(404, 'Payout not found.');
  if (p.status !== 'requested') throw bad('This payout has already been decided.');
  if (pay && !String(info.reference || '').trim()) throw bad('Enter the bank transfer reference.');
  await db.transaction(async (trx) => {
    const k = await trx('marketer_payouts').where({ id, status: 'requested' }).update({ status: pay ? 'paid' : 'rejected', reference: pay ? String(info.reference).trim().slice(0, 80) : null, reason: pay ? null : String(info.reason || '').slice(0, 200) || null, decided_by: admin.id, decided_at: now() });
    if (!k) throw bad('This payout has already been decided.');
    await trx('marketer_commissions').where({ payout_id: id, status: 'requested' }).update(pay ? { status: 'paid' } : { status: 'earned', payout_id: null });
  });
  await activity.log({ type: 'admin', id: admin.id }, pay ? 'marketer.payout_paid' : 'marketer.payout_rejected', { type: 'marketer', id: p.marketer_id }, { payout: id, amount: Number(p.amount) });
  const m = await db('marketers').where({ id: p.marketer_id }).first();
  if (m) await sendEmail({ to: m.email, name: first(m), category: 'payouts', team: 'Tafiki Finance', ref: id, subject: pay ? `Commission paid: ${K.N(p.amount)}` : 'Your payout request was not paid',
    title: pay ? 'Your commission has been paid' : 'Your payout request was not paid', lead: pay ? `We have sent **${K.N(p.amount)}** to your bank account.` : 'Your commission is back in your available balance.',
    ...(pay ? { hero: { label: 'Paid to you', value: K.N(p.amount), sub: `Reference ${String(info.reference).trim()}`, tone: 'in' } } : {}), next: pay ? ['It can take a few hours to show in your account.'] : [info.reason ? String(info.reason) : 'Write to info@tafiki.com for details.'], cta: { label: 'Open my portal', url: portalUrl() + '#payouts' } });
  return db('marketer_payouts').where({ id }).first();
}

async function fulfilBonus(id, admin, note) {
  const db = getDb();
  const b = await db('marketer_bonuses').where({ id }).first(); if (!b) throw new HttpError(404, 'Bonus not found.');
  if (b.status !== 'chosen') throw bad(b.status === 'fulfilled' ? 'This bonus has already been fulfilled.' : 'The CME has not chosen units or cash yet.');
  await db.transaction(async (trx) => {
    const k = await trx('marketer_bonuses').where({ id, status: 'chosen' }).update({ status: 'fulfilled', fulfilled_by: admin.id, fulfilled_at: now(), note: note ? String(note).slice(0, 200) : null });
    if (k && b.choice === 'cash') await creditBonusCash(trx, b);
  });
  await activity.log({ type: 'admin', id: admin.id }, 'marketer.bonus_fulfilled', { type: 'marketer', id: b.marketer_id }, { bonus: id, choice: b.choice });
  const m = await db('marketers').where({ id: b.marketer_id }).first();
  if (m) await sendEmail({ to: m.email, name: first(m), category: 'payouts', team: 'Tafiki Finance', ref: id, subject: `Your ${b.milestone}-unit bonus is ready`, title: 'Your bonus has been fulfilled',
    lead: b.choice === 'cash' ? `**${K.N(b.value)}** has been added to your wallet for your ${b.milestone}-unit milestone. Request it with your next payout.` : `Your **${Number(b.bonus_units)} unit bonus** for reaching ${b.milestone} units has been issued.`,
    next: note ? [String(note)] : ['Thank you for growing FOODCORE.'], cta: { label: 'Open my portal', url: portalUrl() + '#bonuses' } });
  return db('marketer_bonuses').where({ id }).first();
}

async function voidCommission(id, admin, reason) {
  const db = getDb();
  const c = await db('marketer_commissions').where({ id }).first(); if (!c) throw new HttpError(404, 'Commission not found.');
  if (c.status !== 'earned') throw bad('Only a commission that has not been requested or paid can be voided.');
  await db('marketer_commissions').where({ id, status: 'earned' }).update({ status: 'void' });
  if ((c.kind || 'commission') === 'commission') await db('marketer_commissions').where({ payment_id: c.payment_id, kind: 'override', status: 'earned' }).update({ status: 'void' });
  await activity.log({ type: 'admin', id: admin.id }, 'marketer.commission_void', { type: 'marketer', id: c.marketer_id }, { commission: id, reason: reason || null });
  return db('marketer_commissions').where({ id }).first();
}

// The member's own CME, for the member dashboard.
async function forMember(userId) {
  const db = getDb(); const u = await db('users').where({ id: userId }).first('marketer_id');
  if (!u || !u.marketer_id) return null;
  const m = await db('marketers').where({ id: u.marketer_id }).first();
  return m && m.status === 'active' ? { name: m.name, phone: m.phone, email: m.email, code: m.code, verified: m.kyc_status === 'verified', called: !!m.called_at } : null;
}

module.exports = { linkFor, portalUrl, recruitLinkFor, overrideFor, idAt, idInfo, idInfoOf, rules, newCode, slugFor, codeLabel, autoApprove, welcome, hadWelcome, WELCOME_SUBJECT, whatNext, hadWhatNext, WHATNEXT_SUBJECT, packEmail, hadPack, PACK_SUBJECT, autoApproveOn, closeOwn, findActive, attach, onPaid, awardBonuses, unitsSold, summary, chooseBonus, requestPayout, decide, decidePayout, fulfilBonus, voidCommission, forMember, viewMarketer, linkFor, portalUrl, cleanCode, isCode, shortName };
