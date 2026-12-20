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
module.exports = { clean, parse, label };
