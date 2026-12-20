// Where a new member came from. The website notes it when someone arrives (the advert link tafiki.com/membership, campaign
// tags on a link, a CME's link) and sends it with the sign-up. The console shows it on the member list and profile.
// Nothing here is personal data: only the kind of link and the campaign names the advertiser put on it.
const txt = (v) => { const s = String(v == null ? '' : v).replace(/[^\w .\-+%]/g, '').trim().slice(0, 60); return s || undefined; };
const VIA = ['membership', 'site', 'cme', 'referral', 'direct'];
function clean(src, extra = {}) {
  const s = src && typeof src === 'object' ? src : {};
  const o = { via: VIA.includes(s.via) ? s.via : 'direct', source: txt(s.source), medium: txt(s.medium), campaign: txt(s.campaign), content: txt(s.content), click: ['meta', 'google'].includes(s.click) ? s.click : undefined };
  if (o.via === 'direct' && (o.source || o.campaign || o.click)) o.via = 'site';
  if (o.via === 'direct' && extra.cme) o.via = 'cme';
  if (o.via === 'direct' && extra.referral) o.via = 'referral';
  return JSON.stringify(o);
}
function parse(v) { if (!v) return null; try { const o = typeof v === 'string' ? JSON.parse(v) : v; return o && typeof o === 'object' ? o : null; } catch (e) { return null; } }
const NAMES = { membership: 'Membership advert link', site: 'Campaign link', cme: "A CME's link", referral: "A member's invite", direct: 'Direct visit' };
// "Membership advert link · campaign jan-launch · facebook" in plain words
function label(v) {
  const o = parse(v); if (!o) return null;
  const bits = [NAMES[o.via] || NAMES.direct];
  if (o.campaign) bits.push('campaign ' + o.campaign);
  if (o.source) bits.push(o.source + (o.medium ? ' (' + o.medium + ')' : '')); else if (o.click) bits.push(o.click === 'meta' ? 'Meta ad click' : 'Google ad click');
  return bits.join(' · ');
}
// Sign-up analytics for the console: how many members each source brought in, and how far they went
// (email confirmed, identity verified, bought units, capital confirmed). Only members whose source was recorded count.
async function analytics(db, days) {
  const since = days ? new Date(Date.now() - days * 864e5) : null;
  // dates are compared here, not in the query, so the answer is the same on MariaDB and on the test database
  const when = (v) => new Date(typeof v === 'string' && !/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v.replace(' ', 'T') + 'Z' : v);
  const rows = (await db('users').where({ role: 'investor' }).whereNotNull('signup_source').select('id', 'signup_source', 'email_verified', 'kyc_status', 'created_at', 'status'))
    .filter((u) => u.status !== 'closed' && (!since || when(u.created_at) >= since));
  const cap = {}; const ids = rows.map((u) => u.id);
  for (let i = 0; i < ids.length; i += 400) for (const h of await db('holdings').whereIn('user_id', ids.slice(i, i + 400)).whereIn('status', ['reserved', 'active', 'redeem']).select('user_id', 'amount')) cap[h.user_id] = (cap[h.user_id] || 0) + Number(h.amount || 0);
  const blank = () => ({ signups: 0, confirmed: 0, verified: 0, buyers: 0, capital: 0 });
  const add = (o, u) => { o.signups++; if (u.email_verified) o.confirmed++; if (u.kyc_status === 'verified') o.verified++; if (cap[u.id]) { o.buyers++; o.capital += cap[u.id]; } };
  const by = {}; const camp = {}; const daily = {}; const total = blank();
  for (const u of rows) {
    const o = parse(u.signup_source) || { via: 'direct' }; const via = NAMES[o.via] ? o.via : 'direct';
    add(total, u); add(by[via] = by[via] || { via, name: NAMES[via], ...blank() }, u);
    if (o.campaign) { const k = o.campaign + '|' + (o.source || '') + '|' + via; add(camp[k] = camp[k] || { campaign: o.campaign, platform: o.source || (o.click === 'meta' ? 'Meta' : o.click === 'google' ? 'Google' : ''), via, from: NAMES[via], ...blank() }, u); }
    const d = new Date(when(u.created_at).getTime() + 3600e3).toISOString().slice(0, 10); daily[d] = (daily[d] || 0) + 1; // Lagos day
  }
  const span = Math.min(days || 30, 30); const dayList = [];
  for (let i = span - 1; i >= 0; i--) { const d = new Date(Date.now() + 3600e3 - i * 864e5).toISOString().slice(0, 10); dayList.push({ day: d, signups: daily[d] || 0 }); }
  const order = ['membership', 'site', 'cme', 'referral', 'direct'];
  const earlier = Number(((await db('users').where({ role: 'investor' }).whereNull('signup_source').count({ n: '*' }).first()) || {}).n || 0);
  return { days: days || 0, total, adverts: (by.membership ? by.membership.signups : 0) + (by.site ? by.site.signups : 0),
    sources: order.filter((v) => by[v]).map((v) => by[v]), campaigns: Object.values(camp).sort((a, b) => b.signups - a.signups).slice(0, 50), daily: dayList, earlier };
}
module.exports = { clean, parse, label, analytics };
