// Paying for units in USDT. The member sends USDT to a Tafiki wallet set in the console, reports it, and Finance
// confirms it against the wallet, exactly like a bank transfer. Nothing here moves money or holds a key: wallet
// addresses are public receiving addresses. The naira price is turned into USDT at the live market rate.
const { getSetting, putSetting, DEFAULTS } = require('./settings');
const { bad } = require('./util');
DEFAULTS.usdt = { enabled: false, wallets: { TRC20: '', BEP20: '', ERC20: '' }, fallbackRate: 0 };
const NETWORKS = { TRC20: { name: 'Tron (TRC20)', re: /^T[1-9A-HJ-NP-Za-km-z]{33}$/ }, BEP20: { name: 'BNB Smart Chain (BEP20)', re: /^0x[a-fA-F0-9]{40}$/ }, ERC20: { name: 'Ethereum (ERC20)', re: /^0x[a-fA-F0-9]{40}$/ } };
const settings = async () => { const s = await getSetting('usdt'); return { ...s, wallets: { ...DEFAULTS.usdt.wallets, ...(s.wallets || {}) } }; };
const networksOf = (s) => Object.keys(NETWORKS).filter((k) => (s.wallets[k] || '').trim());
// what the website may show before checkout: whether USDT is offered and on which networks (no addresses)
async function publicInfo() { const s = await settings(); const networks = s.enabled ? networksOf(s) : []; return { enabled: networks.length > 0, networks: networks.map((k) => ({ id: k, name: NETWORKS[k].name })) }; }
async function save(input) {
  const cur = await settings(); const next = { ...cur, wallets: { ...cur.wallets } };
  if (typeof input.enabled === 'boolean') next.enabled = input.enabled;
  if (input.fallbackRate !== undefined) { const r = Number(input.fallbackRate); if (!(r >= 0) || r > 100000) throw bad('Enter the fallback rate as naira per 1 USDT, or 0 for none.'); next.fallbackRate = r; }
  for (const k of Object.keys(NETWORKS)) { if (!input.wallets || input.wallets[k] === undefined) continue; const a = String(input.wallets[k] || '').trim(); if (a && !NETWORKS[k].re.test(a)) throw bad(`That does not look like a ${NETWORKS[k].name} address. Check it and try again.`); next.wallets[k] = a; }
  if (next.enabled && !networksOf(next).length) throw bad('Add at least one wallet address before turning USDT on.');
  await putSetting('usdt', next); return next;
}
// Live naira price of 1 USDT. Cached for 5 minutes; if the feed is down we use the last good price (up to 6 hours old),
// then the fallback rate set in the console. No rate at all: USDT checkout is refused rather than guessed.
let fetchImpl = (...a) => fetch(...a); let cache = null;
const FEED = 'https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=ngn';
async function rate() {
  if (cache && Date.now() - cache.at < 5 * 60000) return { rate: cache.rate, source: 'live', at: cache.at };
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
    const res = await fetchImpl(FEED, { signal: ctl.signal, headers: { accept: 'application/json' } }); clearTimeout(t);
    const j = await res.json(); const v = Number(j && j.tether && j.tether.ngn);
    if (res.ok && v > 100 && v < 100000) { cache = { rate: v, at: Date.now() }; return { rate: v, source: 'live', at: cache.at }; }
  } catch (e) { /* fall through */ }
  if (cache && Date.now() - cache.at < 6 * 3600000) return { rate: cache.rate, source: 'recent', at: cache.at };
  const fb = Number((await settings()).fallbackRate) || 0;
  if (fb > 0) return { rate: fb, source: 'fallback', at: Date.now() };
  throw bad('We could not get the USDT rate just now. Please try again in a few minutes or choose another way to pay.');
}
// USDT to send for a naira amount: rounded up to the cent so the naira price is always covered
const quote = (naira, r) => Math.ceil((Number(naira) / r) * 100 - 1e-9) / 100;
// network, wallet and rate for a checkout; the USDT amount is quote(naira, rate)
async function checkoutQuote(network) {
  const s = await settings(); const nets = s.enabled ? networksOf(s) : [];
  if (!nets.length) throw bad('USDT payment is not available. Please choose another way to pay.');
  const net = network || (nets.length === 1 ? nets[0] : null);
  if (!net || !nets.includes(net)) throw bad('Choose the USDT network you will send on.');
  const r = await rate();
  return { network: net, networkName: NETWORKS[net].name, address: s.wallets[net].trim(), rate: r.rate, rateSource: r.source };
}
const label = (p) => `USDT${p.asset_network ? ' (' + p.asset_network + ')' : ''} to the Tafiki wallet`;
const isUsdt = (p) => !!p && p.asset === 'usdt';
module.exports = { NETWORKS, settings, publicInfo, save, rate, quote, checkoutQuote, label, isUsdt, setFetchImpl: (f) => { fetchImpl = f; cache = null; }, clearCache: () => { cache = null; } };
