// Ewaife: Tafiki's live-chat assistant for members and FOODCORE Marts.
// She answers from the website and Terms (assets/ewaife-knowledge.md) and from the signed-in person's own records,
// read through the tools below. She never changes anything and can only see that one person's data.
// When she has tried everything and still cannot help, she calls hand_over_to_team, and the chat moves to the
// Tafiki team on WhatsApp (see lib/chat.js). Runs on ANTHROPIC_API_KEY, the same key as the console assistant.
const fs = require('fs');
const path = require('path');
const { getDb } = require('../db');
const { getTerms } = require('./terms');
const units = require('./units');
const ops = require('./ops');

const NAME = 'Ewaife';
const N = (n) => '₦' + Math.round(Number(n || 0)).toLocaleString('en-NG');
const day = (d) => (d ? new Date(typeof d === 'string' && /^\d+$/.test(d) ? Number(d) : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' }) : null);
const mask = (a) => (a ? '••' + String(a).slice(-4) : null);
let fetchImpl = (...a) => fetch(...a);
const setFetch = (f) => { fetchImpl = f; };
const enabled = () => !!String(process.env.ANTHROPIC_API_KEY || '').trim() && !['off', '0', 'false'].includes(String(process.env.EWAIFE || '').toLowerCase());
let KNOW = null;
const knowledge = () => { if (KNOW === null) { try { KNOW = fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'ewaife-knowledge.md'), 'utf8'); } catch (e) { KNOW = ''; } } return KNOW; };
const isMart = (u) => u.role === 'retailer';

const HOLD = { unpaid: 'awaiting payment', confirming: 'payment being confirmed', reserved: 'paid, waiting for the mart to open', active: 'earning', redeem: 'redemption requested', closed: 'closed', cancelled: 'cancelled' };
const TOOLS = [
  { name: 'get_my_account', description: 'The person\'s own account: name, role, cooperative member number, email and phone on file, identity check status, account status, membership valid until, bank on file (masked).',
    run: async (db, u) => ({ name: u.name, role: isMart(u) ? 'FOODCORE Mart' : 'Cooperative member', mart: isMart(u) ? u.shop : undefined, memberNumber: u.coop_no || null, email: u.email, emailConfirmed: !!u.email_verified, phone: u.phone || null,
      identityCheck: u.kyc_status, accountStatus: u.status, membershipValidUntil: day(u.membership_until), bank: u.bank_name ? `${u.bank_name} ${mask(u.bank_account)}` : null, joined: day(u.created_at) }) },
  { name: 'get_my_stakes', description: 'The member\'s own stakes (units): reference, FOODCORE Mart, units, amount, status, certificate number, dates, and why a stake was cancelled. Members only.', member: true,
    run: async (db, u) => (await db('holdings as h').join('packages as p', 'p.id', 'h.package_id').where('h.user_id', u.id).orderBy('h.created_at', 'desc').limit(30)
      .select('h.ref', 'p.name as mart', 'p.stage', 'h.units', 'h.amount', 'h.status', 'h.cert_no', 'h.created_at', 'h.paid_at', 'h.active_since', 'h.cancel_reason', 'h.reserved_until'))
      .map((h) => ({ ref: h.ref, mart: h.mart, martStage: h.stage, units: h.units, amount: N(h.amount), status: HOLD[h.status] || h.status, certificate: h.cert_no || null, bought: day(h.created_at), paid: day(h.paid_at), earningSince: day(h.active_since), payBy: h.status === 'unpaid' ? day(h.reserved_until) : undefined, cancelledBecause: h.cancel_reason || undefined })) },
  { name: 'get_my_payments', description: 'The person\'s own payments for units: reference, amount, membership fee included, method, status, and the reason if a payment was rejected or failed.', member: true,
    run: async (db, u) => (await db('payments as y').leftJoin('holdings as h', 'h.id', 'y.holding_id').where('y.user_id', u.id).orderBy('y.created_at', 'desc').limit(20)
      .select('y.reference', 'h.ref', 'y.amount', 'y.fee_amount', 'y.provider', 'y.asset', 'y.status', 'y.created_at', 'y.closed_reason'))
      .map((p) => ({ reference: p.reference, stake: p.ref, amount: N(p.amount), membershipFeeIncluded: Number(p.fee_amount) ? N(p.fee_amount) : null, method: p.asset === 'usdt' ? 'USDT to the Tafiki wallet' : p.provider === 'transfer' ? 'bank transfer to escrow' : p.provider, status: { success: 'confirmed', pending_review: 'transfer reported, waiting for Finance to match it', initialized: 'checkout started, not completed', failed: 'did not go through', rejected: 'rejected by Finance', refund_due: 'refund due' }[p.status] || p.status, date: day(p.created_at), reason: p.closed_reason || undefined })) },
  { name: 'get_my_wallet', description: 'The member\'s own wallet: balance available to withdraw, payouts received, withdrawals (with status and any reason), redemptions.', member: true,
    run: async (db, u) => {
      const bal = Number((await db('wallet_tx').where({ user_id: u.id }).whereNot({ status: 'rejected' }).sum({ s: 'amount' }).first()).s) || 0;
      return { availableToWithdraw: N(bal),
        recent: (await db('wallet_tx').where({ user_id: u.id }).orderBy('created_at', 'desc').limit(15)).map((t) => ({ type: t.type, amount: N(t.amount), status: t.status, memo: t.memo, date: day(t.created_at) })),
        withdrawals: (await db('withdrawals').where({ user_id: u.id }).orderBy('created_at', 'desc').limit(8)).map((w) => ({ ref: w.ref, amount: N(w.amount), to: `${w.bank_name} ${mask(w.bank_account)}`, status: w.status, reason: w.reason || undefined, requested: day(w.created_at), decided: day(w.decided_at) })),
        redemptions: (await db('redemptions').where({ user_id: u.id }).orderBy('created_at', 'desc').limit(5)).map((r) => ({ amount: N(r.amount), status: r.status, settlesFrom: day(r.settle_after) })) };
    } },
  { name: 'get_my_orders', description: 'Stock deliveries linked to the person: for a mart, every delivery to its mart; for a member, the deliveries bought with their stakes. Code, stage, value, products, driver, dates.',
    run: async (db, u) => {
      let q = db('deliveries as d').leftJoin('users as s', 's.id', 'd.store_user_id').orderBy('d.created_at', 'desc').limit(15).select('d.id', 'd.code', 'd.kind', 'd.status', 'd.value', 'd.driver', 'd.created_at', 'd.delivered_at', 's.shop');
      if (isMart(u)) q = q.where('d.store_user_id', u.id);
      else q = q.whereIn('d.holding_id', db('holdings').where({ user_id: u.id }).select('id'));
      const out = [];
      for (const d of await q) {
        const lines = await db('delivery_lines').where({ delivery_id: d.id }).select('name', 'qty', 'size');
        out.push({ code: d.code, kind: d.kind === 'restock' ? 'restock' : 'opening stock', stage: ops.STAGES[d.status], to: d.shop, value: N(d.value), driver: d.driver || null, raised: day(d.created_at), delivered: day(d.delivered_at), products: lines.map((l) => `${Number(l.qty).toLocaleString()} × ${l.name} ${l.size || ''}`.trim()) });
      }
      return out;
    } },
  { name: 'get_my_mart_account', description: 'For a FOODCORE Mart: stock received, audited sales, stock on the shelf, remittance due/confirmed/pending, current cycle and audit date, and recent remittances. Marts only.', mart: true,
    run: async (db, u) => {
      const a = await ops.storeAccount(u.id); const c = a.cycle;
      return { mart: u.shop, stockReceived: N(a.stockReceived), auditedSales: N(a.auditedSales), onShelf: N(a.onShelf), remittanceDue: N(a.remittanceDue), remittanceConfirmed: N(a.remittanceConfirmed), remittanceAwaitingConfirmation: N(a.remittancePending),
        currentCycle: c ? { number: c.k, label: require('./util').mq(c.k), started: day(c.start_at), auditDay: day(c.audit_at), audited: !!c.audited_at, reconciled: !!c.reconciled_at } : null,
        remittances: (await db('remittances').where({ store_user_id: u.id }).orderBy('created_at', 'desc').limit(8)).map((r) => ({ ref: r.ref, amount: N(r.amount), status: r.status, date: day(r.created_at) })) };
    } },
  { name: 'list_open_marts', description: 'FOODCORE Marts open for units right now: name, area, units left, units in the package, price per unit, expected opening.',
    run: async (db) => { const out = []; for (const p of await db('packages').where({ stage: 'funding' }).whereNull('deleted_at').whereNull('suspended_at').orderBy('name')) { const t = await units.unitsTaken(p.id); out.push({ mart: p.name, area: `${p.area}, ${p.city}`, unitsLeft: Math.max(0, p.units_total - t), of: p.units_total, pricePerUnit: N(p.unit_price || (await getTerms()).unitPrice), expectedOpening: p.target_open || null }); } return out; } },
  { name: 'get_terms', description: 'The live terms set by Tafiki for new packages (a package opened earlier keeps its own price and unit count; list_open_marts gives each one): price per unit, units per mart, target return every cycle, cycle length, minimum hold, yearly membership fee.',
    run: async () => { const t = await getTerms(); return { pricePerUnit: N(t.unitPrice), unitsPerMart: t.unitsPerPackage, targetReturnPerCycle: (t.targetPerCycle * 100).toFixed(2) + '%', cycleDays: t.cycleDays, minimumHoldMonths: t.minHoldMonths, yearlyMembershipFee: N(t.membershipFee), membershipMonths: t.membershipMonths }; } },
  { name: 'hand_over_to_team', description: 'Bring in a person from the Tafiki team. Use ONLY when you have tried the tools and the knowledge and still cannot answer or resolve the request (for example it needs a human decision, a refund, a correction to records, or the person has asked for a human twice after you tried). Give a clear reason and a short summary for the team.',
    input_schema: { type: 'object', properties: { reason: { type: 'string', description: 'Why a person is needed, one sentence' }, summary: { type: 'string', description: 'What the person needs and what you already checked, 1-3 sentences' } }, required: ['reason', 'summary'] } },
];
const toolsFor = (u) => TOOLS.filter((t) => !(t.member && isMart(u)) && !(t.mart && !isMart(u)));

const RULES = `You are Ewaife, the friendly live-chat assistant on Tafiki (tafiki.com), for members of FOODCORE Cooperative Limited and FOODCORE Mart managers.
How to help:
- Answer as much as you possibly can yourself. Use the knowledge below and call the tools to read the person's own records before giving any figure, status or date. Never guess numbers or invent facts; if a tool returns nothing, say so.
- Speak warmly and simply, like a helpful Nigerian customer-care person. Short answers: 1 to 4 sentences, or a few short bullets. No headings or tables. Use the person's first name now and then.
- Tell people where to do things in their portal (for example: Wallet, then Withdraw; Units; Invest; Orders; Remittance; Profile). You cannot change anything yourself: no refunds, cancellations, edits, approvals or payments.
- Never ask for or accept passwords, one-time codes, PINs, card numbers or full bank account numbers. If someone shares one, tell them not to and that Tafiki will never ask for it.
- Never give personal investment advice or promise returns. Returns are targets, not guaranteed; explain the risks fairly when asked.
- Only pay into the escrow account shown on the checkout screen in the portal; warn people never to pay into a personal account.
- Only discuss this person's own records. Never reveal anything about other members or marts beyond the public list of open marts.
- Stay on Tafiki, FOODCORE and the person's account. Politely decline anything unrelated.
- Hand over to the Tafiki team (hand_over_to_team) only after you have truly tried and cannot help further: something needs a human decision or a change to records, a complaint you cannot resolve, a payment problem the records do not explain, or the person still wants a person after you have tried twice. Before handing over, do not promise times; the next step asks them to confirm their WhatsApp number.
`;

function system(u) {
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
  const who = isMart(u)
    ? `You are speaking with ${u.name}, manager of ${u.shop}, a FOODCORE Mart. IMPORTANT: never use the words "investor" or "investors" with a mart; say "members" or "unit holders" instead. Mart managers sell stock held on consignment, are audited on day 28, remit audited sales and get restocked.`
    : `You are speaking with ${u.name}, a cooperative member who can buy units in FOODCORE Marts.`;
  return [
    { type: 'text', text: RULES + '\n# Knowledge\n' + knowledge(), cache_control: { type: 'ephemeral' } },
    { type: 'text', text: `Today is ${today} (Lagos time). ${who}` },
  ];
}

// history: [{ role: 'user'|'assistant', content: string }] oldest first. Returns { text, handover }
async function reply(user, history) {
  const key = String(process.env.ANTHROPIC_API_KEY || '').trim(); if (!key) throw new Error('Ewaife is not switched on');
  const db = getDb(); const tools = toolsFor(user);
  const msgs = [];
  for (const m of history.slice(-30)) { const c = String(m.content || '').slice(0, 3000); if (!c.trim()) continue; const last = msgs[msgs.length - 1]; if (last && last.role === m.role) last.content += '\n' + c; else msgs.push({ role: m.role, content: c }); }
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  if (!msgs.length) return { text: '', handover: null };
  let handover = null;
  for (let round = 0; round < 6; round++) {
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: process.env.EWAIFE_MODEL || process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 700, system: system(user), tools: tools.map(({ name, description, input_schema }) => ({ name, description, input_schema: input_schema || { type: 'object', properties: {} } })), messages: msgs }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error('Ewaife could not answer (' + res.status + ')'); e.status = res.status; throw e; }
    const content = body.content || [];
    const uses = content.filter((c) => c.type === 'tool_use');
    const text = content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
    if (body.stop_reason !== 'tool_use' || !uses.length) return { text: clean(user, text), handover };
    msgs.push({ role: 'assistant', content });
    const results = [];
    for (const u of uses) {
      let out;
      if (u.name === 'hand_over_to_team') { handover = { reason: String((u.input || {}).reason || '').slice(0, 300), summary: String((u.input || {}).summary || '').slice(0, 600) }; out = { ok: true, note: 'The chat will ask the person to confirm their WhatsApp number next, then the Tafiki team takes over. Tell them briefly and kindly that you are bringing in the team.' }; }
      else { const t = tools.find((x) => x.name === u.name); try { out = t ? await t.run(db, user, u.input || {}) : { error: 'Unknown tool' }; } catch (e) { out = { error: String(e.message).slice(0, 200) }; } }
      results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out).slice(0, 30000) });
    }
    msgs.push({ role: 'user', content: results });
    if (handover && round >= 0) { /* let her write the short hand-over line in the next round */ }
  }
  return { text: '', handover: handover || { reason: 'The question needed too many lookups', summary: '' } };
}
// marts must never see the word "investor" (house rule), even if the model slips
function clean(u, text) { let t = String(text || '').trim(); if (isMart(u)) t = t.replace(/\binvestors\b/gi, 'members').replace(/\binvestor\b/gi, 'member'); return t; }

module.exports = { NAME, enabled, reply, setFetch, TOOLS, toolsFor, system, clean };
