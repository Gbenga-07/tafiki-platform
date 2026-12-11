// Owner alerts: an email to the Tafiki team (default gbenga@tafiki.com) when someone registers and when someone buys units.
// Addresses and on/off switches are in Console > Terms and Settings > Owner alerts. An alert never stops the member's own action.
const { getSetting } = require('./settings');
const { sendEmail } = require('./mailer');
const K = require('./emailkit');
const emails = (s) => [...new Set(String(s.emails || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^\S+@\S+\.\S+$/.test(x)))].slice(0, 5);
async function send(kind, msg) {
  try {
    const s = await getSetting('alerts'); if (!s[kind]) return 0;
    const to = emails(s);
    for (const t of to) await sendEmail({ to: t, name: 'Tafiki team', audience: 'team', category: 'operations', team: 'Tafiki Console', notify: false,
      cta: { label: 'Open the Tafiki Console', url: K.consoleLink() }, help: 'This is an automatic owner alert. Change who gets it, or turn it off, in Console > Terms and Settings > Owner alerts.', ...msg });
    return to.length;
  } catch (e) { console.error('owner alert failed:', e.message); return 0; }
}
async function registered(u) {
  const mart = u.role === 'retailer';
  return send('registrations', { ref: u.id, subject: mart ? `New mart registered: ${u.shop || u.name}` : `New member registered: ${u.name}`, title: mart ? 'A new mart has registered' : 'A new member has registered',
    lead: mart ? `**${u.shop || u.name}** has just registered as a FOODCORE Mart on Tafiki.` : `**${u.name}** has just registered on Tafiki.`,
    blocks: [{ type: 'kv', title: mart ? 'Mart' : 'Member', rows: [['Name', u.name], ['Mart', mart ? (u.shop || '') : ''], ['Area', mart ? (u.area || '') : ''], ['Email', u.email], ['Phone', u.phone || ''], ['City', u.city || ''], ['Membership number', u.coop_no || ''], ['Registered', K.when(u.created_at)]].filter((r) => r[1]) }],
    next: mart ? ['Review and approve the mart in the console.', 'Assign a package to it when one is ready.'] : ['The member confirms their email, then completes the identity check.', 'They can then buy units from the open FOODCORE Mart packages.'] });
}
async function purchased(u, h, pkg, payment) {
  const fee = Number(payment.fee_amount) || 0; const stake = Number(payment.amount) - fee;
  const how = payment.asset === 'usdt' ? require('./usdt').label(payment) : payment.provider === 'transfer' ? 'Bank transfer to escrow' : payment.provider === 'flutterwave' ? 'Flutterwave' : 'Paystack';
  return send('purchases', { ref: h.ref, subject: `Units bought: ${u.name} · ${K.units(h.units)} · ${K.N(payment.amount)}`, title: 'Units bought',
    lead: `**${u.name}** has paid for **${K.units(h.units)}** in **${pkg ? pkg.name : 'FOODCORE'}**.`,
    hero: { label: 'Amount received', value: K.N(payment.amount), sub: `${how}${payment.channel ? ' · ' + payment.channel : ''}`, tone: 'in' },
    blocks: [{ type: 'kv', title: 'Purchase', rows: [['Member', `${u.name}${u.coop_no ? ' · ' + u.coop_no : ''}`], ['Email', u.email], ['Phone', u.phone || ''], ['FOODCORE Mart', pkg ? pkg.name : ''], ['Stake reference', h.ref], ['Units', K.units(h.units)], ['Unit capital', K.N(stake)], ['Membership fee', fee ? K.N(fee) : ''], ['Payment reference', payment.reference || ''], ['Identity check', u.kyc_status === 'verified' ? 'Verified' : 'Not yet verified'], ['Paid', K.when()]].filter((r) => r[1]) }],
    next: [u.kyc_status === 'verified' ? 'The units are confirmed and the member gets their Certificate of Stake.' : 'The units are confirmed once the member passes the identity check.', 'Track the package in Console > Packages.'] });
}
module.exports = { registered, purchased, emails, send };
