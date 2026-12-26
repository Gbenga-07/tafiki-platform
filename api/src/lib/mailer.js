// Every email is written to the outbox table first, then sent through SMTP if configured.
// Without SMTP settings emails are recorded with status "logged" (same as the prototype).
const nodemailer = require('nodemailer');
const config = require('../config');
const { getDb } = require('../db');
const { uuid } = require('./util');
let transport = null;
// MAIL_SEND=off in .env keeps every email on the platform (outbox and notifications) and sends nothing, for test runs.
// Test addresses (.test, .example, .invalid, example.com/org/net) are never sent to, so they cannot bounce.
const mailOff = () => /^(off|0|false|no)$/i.test(String(process.env.MAIL_SEND || ''));
const testAddress = (to) => /@([^@\s]+\.)?(example\.(com|org|net)|[^@\s]+\.(test|example|invalid|localhost))$/i.test(String(to || ''));
function getTransport() {
  if (!config.mail.host || mailOff()) return null;
  if (!transport) transport = nodemailer.createTransport({ host: config.mail.host, port: config.mail.port, secure: config.mail.port === 465, auth: config.mail.user ? { user: config.mail.user, pass: config.mail.pass } : undefined });
  return transport;
}
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// **bold** in message text becomes bold in the email; everything else is escaped.
const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b style="color:#1D4107">$1</b>');
const plain = (s) => String(s == null ? '' : s).replace(/\*\*(.+?)\*\*/g, '$1');
const fmtN = (n) => '₦' + Number(n || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (d) => new Date(d || Date.now()).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' }) + ' WAT';

/* ---------------------------------------------------------------------------------------------
   The Tafiki email. Same look as the console preview: green header with the Tafiki logo and the
   category, a greeting, the message, detail panels, a progress tracker where it helps, what happens
   next, a help line quoting the reference, a signature with the logo, and the cooperative footer.
   Built with tables and inline styles so Gmail, Outlook and phone mail apps all show it the same.
   --------------------------------------------------------------------------------------------- */
const CAT_LABEL = { receipts: 'Receipt', payouts: 'Payment to you', wallet: 'Wallet', units: 'Your units', account: 'Account', security: 'Security', delivery: 'Delivery update', remittance: 'Remittance', audit: 'Audit and cycle', operations: 'Operations' };
const C = { ink: '#24361A', dark: '#1D4107', mid: '#4A5C40', mute: '#7A8770', line: '#E6EEDD', soft: '#F6FAF1', page: '#EEF3E8', ok: '#2B5A12', warn: '#8A5A00', warnBg: '#FFF7E6', bad: '#9B2C1F', badBg: '#FDF0EE' };
const asset = (f) => String(config.appUrl || 'https://tafiki.com').replace(/\/+$/, '') + '/img/' + f;
const T = 'border-collapse:collapse;width:100%';
const FONT = "'Figtree','Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const panel = (title, inner) => `<table role="presentation" style="${T};border:1px solid ${C.line};border-radius:12px;margin:0 0 14px;overflow:hidden" cellpadding="0" cellspacing="0"><tr><td style="background:${C.soft};padding:8px 14px;font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${C.mid};border-bottom:1px solid ${C.line}">${esc(title)}</td></tr><tr><td style="padding:0">${inner}</td></tr></table>`;
const kvRows = (rows) => rows.filter((r) => r && r[1] !== undefined && r[1] !== null && r[1] !== '').map(([k, v], i) => `<tr><td style="padding:8px 14px;color:${C.mute};width:40%;vertical-align:top;text-transform:capitalize;${i ? `border-top:1px solid #F0F4EA` : ''}">${esc(k)}</td><td style="padding:8px 14px;color:${C.dark};font-weight:600;vertical-align:top;${i ? `border-top:1px solid #F0F4EA` : ''}">${rich(v)}</td></tr>`).join('');
const BLOCK = {
  kv: (b) => panel(b.title || 'Details', `<table role="presentation" style="${T};font-size:13.5px">${kvRows(b.rows || [])}</table>`),
  items: (b) => { const right = (i) => (b.right || []).includes(i);
    const head = `<tr>${(b.head || []).map((h, i) => `<th style="padding:8px 14px;font-size:10.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:${C.mute};background:#F2F7EC;text-align:${right(i) ? 'right' : 'left'}">${esc(h)}</th>`).join('')}</tr>`;
    const row = (r, tot) => `<tr>${r.map((c, i) => `<td style="padding:8px 14px;border-top:1px solid #F0F4EA;text-align:${right(i) ? 'right' : 'left'};${tot ? `font-weight:700;color:${C.dark};background:#FAFCF7` : `color:${C.ink}`}">${i === 0 && !tot && Array.isArray(c) ? `<b>${esc(c[0])}</b> <span style="color:${C.mute};font-size:12px">${esc(c[1] || '')}</span>` : rich(c)}</td>`).join('')}</tr>`;
    return panel(b.title || 'Items', `<table role="presentation" style="${T};font-size:13.5px">${head}${(b.rows || []).map((r) => row(r)).join('')}${b.total ? row(b.total, true) : ''}</table>`); },
  steps: (b) => { const n = b.steps.length;
    const cell = (s, i) => { const on = s.state === 'done' || s.state === 'now'; return `<td style="width:${Math.floor(100 / n)}%;text-align:center;vertical-align:top;padding:12px 4px"><div style="width:24px;height:24px;line-height:24px;border-radius:12px;margin:0 auto 5px;font-size:11px;font-weight:700;background:${on ? C.ok : '#EEF2E8'};color:${on ? '#fff' : C.mute};${s.state === 'now' ? 'box-shadow:0 0 0 3px #CFE3BB' : ''}">${on ? '&#10003;' : i + 1}</div><div style="font-size:11.5px;font-weight:700;color:${C.dark}">${esc(s.label)}</div><div style="font-size:10.5px;color:${C.mute};line-height:1.35;margin-top:2px">${esc(s.sub || (s.state === 'done' ? 'Completed' : s.state === 'now' ? 'Now' : 'Pending'))}</div></td>`; };
    return panel(b.title || 'Progress', `<table role="presentation" style="${T}"><tr>${b.steps.map(cell).join('')}</tr></table>`); },
  list: (b) => panel(b.title || 'What Happens Next', `<ul style="margin:0;padding:10px 14px 10px 32px;font-size:13.5px;color:${C.ink};line-height:1.55">${(b.items || []).map((x) => `<li style="margin:3px 0">${rich(x)}</li>`).join('')}</ul>`),
  code: (b) => `<table role="presentation" style="${T};margin:4px 0 16px"><tr><td style="text-align:center;background:${C.soft};border:1px dashed #BFD3A8;border-radius:12px;padding:16px"><div style="font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${C.mid}">${esc(b.title || 'Your code')}</div><div style="font:700 30px/1.2 'Courier New',monospace;letter-spacing:.28em;color:${C.dark};margin:6px 0 4px">${esc(b.code)}</div>${b.sub ? `<div style="font-size:12px;color:${C.mute}">${esc(b.sub)}</div>` : ''}</td></tr></table>`,
  chat: (b) => panel(b.title || 'Conversation', (b.lines || []).map((l) => {
    const t = new Date(l.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
    if (l.side === 'sys') return `<div style="text-align:center;font-size:11.5px;color:${C.mute};margin:8px 0">${esc(l.text)}</div>`;
    const me = l.side === 'me';
    return `<table role="presentation" style="${T};margin:0 0 8px"><tr><td style="text-align:${me ? 'right' : 'left'}"><div style="display:inline-block;max-width:82%;text-align:left;background:${me ? C.dark : '#F1F5EC'};color:${me ? '#ffffff' : C.ink};border-radius:${me ? '14px 14px 4px 14px' : '14px 14px 14px 4px'};padding:9px 13px;font-size:13.5px;line-height:1.5">${esc(l.text).replace(/\n/g, '<br>')}</div><div style="font-size:10.5px;color:${C.mute};margin-top:3px">${esc(l.who)} · ${esc(t)}</div></td></tr></table>`;
  }).join('')),
  note: (b) => { const t = { warn: ['#FFF8EB', '#E2B85C', C.warn], bad: ['#FDF3F1', '#DE9A8D', C.bad], info: ['#FAFCF7', '#A5C783', C.mid], ok: ['#FAFCF7', '#A5C783', C.mid] }[b.tone || 'info'];
    return `<table role="presentation" style="${T};margin:0 0 14px"><tr><td style="background:${t[0]};border-left:3px solid ${t[1]};border-radius:0 8px 8px 0;padding:9px 13px;font-size:12.5px;color:${t[2]};line-height:1.55">${b.title ? `<b>${esc(b.title)}${/[.?!:]$/.test(b.title) ? '' : '.'}</b> ` : ''}${rich(b.text)}</td></tr></table>`; },
  link: (b) => `<table role="presentation" style="${T};margin:4px 0 16px"><tr><td style="text-align:center;background:${C.soft};border:1px dashed #BFD3A8;border-radius:12px;padding:18px 16px"><div style="font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${C.mid}">${esc(b.title || 'Your link')}</div><div style="margin:8px 0 6px"><a href="${esc(b.url)}" style="display:inline-block;background:${C.dark};color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;border-radius:999px;padding:12px 26px">${esc(b.label)}</a></div>${b.sub ? `<div style="font-size:12px;color:${C.mute}">${esc(b.sub)}</div>` : ''}</td></tr></table>`,
  // Charts that show in every email app: plain table cells with a background colour, no pictures and no scripts.
  // bars: rows [{ label, value (the words at the right), pct 0-100, sub? }]. A bar is a filled cell beside an empty one.
  bars: (b) => panel(b.title || 'Chart', `<table role="presentation" style="${T};font-size:13px" cellpadding="0" cellspacing="0">${(b.rows || []).map((r, i) => { const pct = Math.max(0, Math.min(100, Math.round(Number(r.pct) || 0)));
    return `<tr><td style="padding:${i ? 9 : 11}px 14px 0;color:${C.ink};${i ? `border-top:1px solid #F0F4EA` : ''}"><b style="color:${C.dark}">${esc(r.label)}</b>${r.sub ? ` <span style="color:${C.mute};font-size:12px">${esc(r.sub)}</span>` : ''}</td><td style="padding:${i ? 9 : 11}px 14px 0;text-align:right;white-space:nowrap;font-weight:700;color:${C.dark};${i ? `border-top:1px solid #F0F4EA` : ''}">${esc(r.value)}</td></tr>`
      + `<tr><td colspan="2" style="padding:6px 14px 11px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%"><tr>${pct ? `<td width="${pct}%" height="10" bgcolor="${r.tone === 'gold' ? '#C9982A' : '#3B7419'}" style="height:10px;line-height:10px;font-size:1px;background:${r.tone === 'gold' ? '#C9982A' : '#3B7419'};border-radius:${pct === 100 ? '5px' : '5px 0 0 5px'}">&nbsp;</td>` : ''}${pct < 100 ? `<td width="${100 - pct}%" height="10" bgcolor="#E6EEDD" style="height:10px;line-height:10px;font-size:1px;background:#E6EEDD;border-radius:${pct ? '0 5px 5px 0' : '5px'}">&nbsp;</td>` : ''}</tr></table></td></tr>`; }).join('')}</table>${b.note ? `<div style="padding:0 14px 11px;font-size:12px;color:${C.mute}">${esc(b.note)}</div>` : ''}`),
  // columns: cols [{ label, n }]. Upright bars for a short run of days or weeks; the tallest is 72px.
  columns: (b) => { const cols = b.cols || []; const max = Math.max(1, ...cols.map((c) => Number(c.n) || 0)); const w = Math.floor(100 / Math.max(1, cols.length));
    return panel(b.title || 'Chart', `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%"><tr>${cols.map((c) => { const n = Number(c.n) || 0; const h = n ? Math.max(4, Math.round((n / max) * 72)) : 2;
      return `<td width="${w}%" valign="bottom" style="vertical-align:bottom;text-align:center;padding:12px 3px 0"><div style="font-size:12px;font-weight:700;color:${n ? C.dark : C.mute};padding-bottom:4px">${esc(n)}</div><table role="presentation" align="center" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 auto"><tr><td width="22" height="${h}" bgcolor="${n ? '#3B7419' : '#E6EEDD'}" style="width:22px;height:${h}px;line-height:${h}px;font-size:1px;background:${n ? '#3B7419' : '#E6EEDD'};border-radius:4px 4px 0 0">&nbsp;</td></tr></table></td>`; }).join('')}</tr><tr>${cols.map((c) => `<td style="text-align:center;padding:5px 2px 11px;font-size:11px;color:${C.mute};border-top:1px solid ${C.line}">${esc(c.label)}</td>`).join('')}</tr></table>${b.note ? `<div style="padding:0 14px 11px;font-size:12px;color:${C.mute}">${esc(b.note)}</div>` : ''}`); },
  button: (b) => `<p style="margin:2px 0 14px;font-size:14px"><a href="${esc(b.url)}" style="color:${C.dark};font-weight:700;text-decoration:underline">${esc(b.label)} &rarr;</a></p>`,
};
function heroHtml(h) {
  return panel(h.label, `<table role="presentation" style="${T}"><tr><td style="padding:12px 14px"><div style="font:700 22px/1.25 ${FONT};color:${C.dark}">${esc(h.value)}</div>${h.sub ? `<div style="font-size:12.5px;color:${C.mute};margin-top:2px">${rich(h.sub)}</div>` : ''}</td></tr></table>`);
}
function receiptBlock(r) {
  const rows = [['Receipt number', r.number], ['Date', fmtDate(r.date)], ...(r.rows || [])];
  const inner = `<table role="presentation" style="${T};font-size:13.5px">${kvRows(rows)}${r.total ? `<tr><td style="padding:10px 14px;border-top:2px solid ${C.line};color:${C.dark};font-weight:700;text-transform:capitalize">${esc(r.total[0])}</td><td style="padding:10px 14px;border-top:2px solid ${C.line};color:${C.dark};font-weight:800;font-size:16px">${esc(r.total[1])}</td></tr>` : ''}</table>${r.note ? `<div style="padding:0 14px 12px;font-size:12px;color:${C.mute};line-height:1.5">${rich(r.note)}</div>` : ''}`;
  return panel(r.title, inner);
}
const SIG = { 'Tafiki Operations': 'Tafiki Distribution Centre · tafiki.com', 'Tafiki Finance': 'Payments and Collections · tafiki.com', 'Tafiki Member Services': 'FOODCORE Cooperative Limited · tafiki.com', 'Tafiki Security': 'Account protection · tafiki.com' };
const TEAM_BY_CAT = { receipts: 'Tafiki Finance', payouts: 'Tafiki Finance', wallet: 'Tafiki Finance', remittance: 'Tafiki Finance', units: 'Tafiki Member Services', account: 'Tafiki Member Services', security: 'Tafiki Security', delivery: 'Tafiki Operations', audit: 'Tafiki Operations', operations: 'Tafiki Operations' };
// The top and bottom of every email: emerald and gold, with a moving icon chosen from what the email is about.
// The pictures live in web/img/mail (nine icons, plus the background for the top and for the bottom).
const LUX = { green: '#295214', deep: '#1F4410', gold: '#C9982A', goldLight: '#F7DB7E', sage: '#D2E4BF' };
const ICONS = ['party', 'mail', 'shield', 'clock', 'coin', 'store', 'mega', 'lock', 'truck', 'xmas']; // xmas: only the Christmas greeting asks for it
function iconFor(m) {
  if (ICONS.includes(m.icon)) return m.icon;
  const s = `${m.subject || ''} ${m.title || ''}`.toLowerCase(); const cat = m.category;
  if (/new cme application|what next|to share|share with/.test(s)) return 'mega';
  if (/new member registered|new mart registered/.test(s)) return 'party';
  if (/could not|couldn't|was not|not completed|not paid|suspended|account is closed|closed their account|problem|refund needed|is due|due:|reviewing|please verify|finish your|reminder|expire/.test(s)) return 'clock';
  if (/confirm your email|confirmation link|tester link|transcript|feedback|details were updated/.test(s)) return 'mail';
  if (cat === 'security' || /password|security code|verification code|your code|bank account was changed|data was (reset|restored)/.test(s)) return 'lock';
  if (cat === 'receipts') return 'coin';
  if (/verified|approved|active again|is active|reconciled|audit recorded|certificate of stake/.test(s)) return 'shield';
  if (/welcome|you are now|you now manage|added to the tafiki console/.test(s)) return 'party';
  if (/now open|is open|fully subscribed|released|new mart/.test(s)) return 'store';
  if (cat === 'delivery' || /order #|restock|opening stock|on its way/.test(s)) return 'truck';
  if (['payouts', 'wallet', 'remittance'].includes(cat) || /payment|payout|paid|bonus|commission|override|withdrawal|redemption|units bought|how to pay|transfer|receipt/.test(s)) return 'coin';
  if (cat === 'units') return 'store';
  if (cat === 'audit') return 'shield';
  return 'mail';
}
const headline = (m) => String(m.title || String(m.subject || 'Tafiki').replace(/^Welcome to Tafiki:\s*/i, '').replace(/\s*·\s*\S+$/, '')).replace(/^([a-z])/, (c) => c.toUpperCase());
// Dark mode: the Gmail app turns pale words dark but leaves the green picture alone, so the words on the green would vanish.
// Two blend layers, switched on only inside Gmail ("u + .tk-b"), turn them back to white. Words only: a picture inside would change colour.
// Lines are drawn as gradients because Gmail recolours borders and plain backgrounds. Outlook's apps get the last rule.
const DARK_CSS = '<style>u + .tk-b .tk-s{background:#000;mix-blend-mode:screen}u + .tk-b .tk-d{background:#000;mix-blend-mode:difference}'
  + 'u + .tk-b .tk-w{color:#ffffff !important;border-color:#ffffff !important}'
  + '[data-ogsc] .tk-w{color:#E6F0DA !important}</style>';
const keep = (inner) => `<div class="tk-s"><div class="tk-d">${inner}</div></div>`;
const goldLine = (h) => `height:${h}px;font-size:0;line-height:0;background-color:${LUX.gold};background-image:linear-gradient(${LUX.gold},${LUX.gold})`;
function headHtml(m, label) {
  const bg = asset('mail/head.jpg');
  return `<tr><td bgcolor="${LUX.deep}" style="background:${LUX.deep} url('${bg}') center bottom / 600px auto no-repeat;border-radius:13px 13px 22px 22px;padding:16px 18px 12px">`
    + `<table role="presentation" style="${T}" cellpadding="0" cellspacing="0"><tr><td style="vertical-align:middle">${m.icon === 'xmas' ? `<img src="${asset('email-logo-xmas.png')}" width="111" height="41" alt="Tafiki" style="display:block;border:0;width:111px;height:41px;color:#fff;font-weight:800;font-size:22px">` : `<img src="${asset('email-logo-light.png')}" width="105" height="30" alt="Tafiki" style="display:block;border:0;height:30px;width:auto;color:#fff;font-weight:800;font-size:22px">`}</td><td style="text-align:right;vertical-align:middle">${keep(`<span class="tk-w" style="display:inline-block;border:1px solid ${LUX.goldLight};border-radius:20px;padding:4px 11px;font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${LUX.goldLight}">${esc(label)}</span>`)}</td></tr></table>`
    + `<table role="presentation" style="${T}" cellpadding="0" cellspacing="0"><tr><td style="vertical-align:middle;padding:8px 8px 6px 0">${keep(`<div class="tk-w" style="font:800 24px/1.2 ${FONT};color:${LUX.sage}">${esc(headline(m))}</div>`)}</td><td width="112" style="width:112px;text-align:right;vertical-align:middle;padding:4px 0 2px"><img src="${asset('mail/' + iconFor(m) + '.gif')}" width="110" height="110" alt="" style="display:block;border:0;width:110px;height:110px;margin-left:auto"></td></tr></table></td></tr><tr><td style="${goldLine(3)}">&nbsp;</td></tr>`;
}
function footHtml(m) {
  const bg = asset('mail/foot.jpg'); const a = `color:${LUX.sage};font-weight:700;text-decoration:none`; const p = `margin:0 0 9px;color:${LUX.sage}`;
  const first = m.footNote ? m.footNote : m.audience === 'team' ? 'This is an internal alert from the Tafiki Console. Do not forward it outside the team.'
    : `This is an automated ${({ receipts: 'receipt', payouts: 'payment advice', delivery: 'delivery update' })[m.category] || String(CAT_LABEL[m.category] || 'account').toLowerCase().replace(/^your /, '') + ' update'} from Tafiki. Tafiki will never ask for your password, PIN or one-time code.`;
  const terms = m.audience === 'team' ? '' : ` If you are unsure which organisation provides your service, please see our <a href="${esc(require('./emailkit').link('terms'))}" class="tk-w" style="color:${LUX.sage};font-weight:700">Terms and Conditions</a> or write to <a href="mailto:support@tafiki.com" class="tk-w" style="color:${LUX.sage};text-decoration:none">support@tafiki.com</a>.`;
  return `<tr><td style="${goldLine(3)}">&nbsp;</td></tr><tr><td bgcolor="${LUX.deep}" style="background:${LUX.deep} url('${bg}') center bottom / 600px auto no-repeat;border-radius:22px 22px 13px 13px;padding:16px 18px 12px;font-size:11.5px;color:${LUX.sage};line-height:1.6">`
    + keep(`<p class="tk-w" style="margin:0 0 4px;text-align:center;font-size:12.5px;font-weight:700;color:${LUX.goldLight}">&copy; ${new Date().getFullYear()} Tafiki. All Rights Reserved</p>`)
    + `<table role="presentation" align="center" style="border-collapse:collapse;margin:0 auto 10px" cellpadding="0" cellspacing="0"><tr><td style="font-size:11.5px;line-height:1.6;white-space:nowrap">${keep(`<span class="tk-w" style="color:${LUX.sage}"><a href="https://tafiki.com" class="tk-w" style="${a}">tafiki.com</a> &nbsp;&middot;&nbsp; <a href="https://foodcore.co" class="tk-w" style="${a}">foodcore.co</a> &nbsp;&middot;&nbsp;</span>`)}</td>`
    + `<td style="padding:0 4px 0 5px"><a href="https://www.instagram.com/foodcorebytafiki/"><img src="${asset('ig.png')}" width="14" height="14" alt="Instagram" style="display:block;border:0"></a></td><td style="font-size:11.5px;line-height:1.6;white-space:nowrap">${keep(`<a href="https://www.instagram.com/foodcorebytafiki/" class="tk-w" style="${a}">@foodcorebytafiki</a>`)}</td></tr></table>`
    + `<div style="${goldLine(1)};margin:0 0 10px">&nbsp;</div>`
    + keep(`<p class="tk-w" style="${p}">${esc(first)}${terms}</p>`
    + `<p class="tk-w" style="${p}">FOODCORE is a product of FOODCORE Cooperative Limited, registered with and licensed by the Lagos State Ministry of Commerce, Cooperatives, Trade and Investment and with the Oyo State Ministry of Trade, Industry, Investment and Cooperatives.${m.audience === 'mart' || m.audience === 'team' ? '' : ' FOODCORE stock units are issued by the cooperative.'}</p>`
    + `<p class="tk-w" style="${p}">FOODCORE products are produced and packaged by Hybrid Foods &amp; Mart Limited, the packaging and manufacturing factory for the FOODCORE brand, a company duly registered with the Corporate Affairs Commission (CAC) under registration number 7550808.</p>`
    + `<p class="tk-w" style="${p}">FOODCORE Marts Limited operates the distribution outlets: the FOODCORE Marts where FOODCORE products reach members and customers.</p>`
    + `<p class="tk-w" style="margin:0;color:${LUX.sage}">Each of these organisations is independently responsible for the services it provides and complies with local regulatory requirements.</p>`) + '</td></tr>';
}
function layout(m) {
  const label = m.tag || CAT_LABEL[m.category] || 'Tafiki';
  const team = m.team || TEAM_BY_CAT[m.category] || 'Tafiki Operations';
  const paras = (m.paragraphs || []).map((x) => `<p style="margin:0 0 10px">${rich(x)}</p>`).join('');
  const blocks = (m.blocks || []).filter(Boolean).map((b) => (BLOCK[b.type] || BLOCK.kv)(b)).join('');
  const next = m.next && m.next.length ? BLOCK.list({ title: 'What Happens Next', items: m.next }) : '';
  const help = m.help !== false ? `<table role="presentation" style="${T};margin:0 0 14px"><tr><td style="background:#FAFCF7;border-left:3px solid #A5C783;border-radius:0 8px 8px 0;padding:8px 12px;font-size:12.5px;color:${C.mid};line-height:1.5">${rich(m.help || `Questions? Reply to this email${m.ref && !/^[0-9a-f-]{30,}$/.test(m.ref) ? ` quoting **${m.ref}**` : ''}, or contact ${team} at **support@tafiki.com**.`)}</td></tr></table>` : '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(m.subject || 'Tafiki')}</title>${DARK_CSS}</head>`
    + `<body class="tk-b" style="margin:0;padding:0;background:#F4F7F0">${m.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(m.preheader)}</div>` : ''}`
    + `<table role="presentation" style="${T};background:#F4F7F0" cellpadding="0" cellspacing="0"><tr><td style="padding:20px 10px">`
    + `<table role="presentation" style="border-collapse:collapse;width:100%;max-width:600px;margin:0 auto;background:#fff;border:1px solid #E3EBD9;border-radius:14px;overflow:hidden;font-family:${FONT}" cellpadding="0" cellspacing="0">`
    + headHtml(m, label)
    + `<tr><td style="padding:16px 18px 4px;color:${C.ink};font-size:14px;line-height:1.55">`
    + `<p style="margin:0 0 10px">Hello ${esc(m.name || 'there')},</p>${m.lead ? `<p style="margin:0 0 12px">${rich(m.lead)}</p>` : ''}${paras}${m.hero ? heroHtml(m.hero) : ''}${blocks}${m.receipt ? receiptBlock(m.receipt) : ''}${next}${m.cta ? BLOCK.button(m.cta) : ''}${help}`
    + `<table role="presentation" style="${T};border-top:1px solid #EEF2E8;margin-top:4px"><tr><td style="padding:12px 0 16px;font-size:14px;color:${C.ink}"><p style="margin:0 0 8px">${esc(m.signoff || 'Kind regards')},</p><img src="${asset('email-logo.png')}" width="91" height="26" alt="Tafiki" style="display:block;border:0;height:26px;width:auto;margin:0 0 6px"><b style="display:block;color:${C.dark}">${esc(team)}</b><span style="display:block;font-size:12px;color:${C.mute}">${esc(m.sig || SIG[team] || 'tafiki.com')}</span></td></tr></table>`
    + `</td></tr>`
    + footHtml(m)
    + `</table></td></tr></table></body></html>`;
}
function textVersion(m) {
  const out = [m.title || '', `Hello ${m.name || 'there'},`, plain(m.lead || ''), m.hero ? `${m.hero.label}: ${m.hero.value}${m.hero.sub ? ' (' + plain(m.hero.sub) + ')' : ''}` : '', ...(m.paragraphs || []).map(plain)];
  for (const b of (m.blocks || []).filter(Boolean)) {
    if (b.type === 'link') out.push(`${(b.title || 'Your link').toUpperCase()}: ${b.url}${b.sub ? ' (' + b.sub + ')' : ''}`);
    else if (b.type === 'code') out.push(`${(b.title || 'Your code').toUpperCase()}: ${b.code}${b.sub ? ' (' + b.sub + ')' : ''}`);
    else if (b.type === 'note') out.push((b.title ? b.title + ': ' : '') + plain(b.text));
    else if (b.type === 'chat') out.push([(b.title || 'Conversation').toUpperCase(), ...(b.lines || []).map((l) => (l.side === 'sys' ? `-- ${l.text} --` : `[${new Date(l.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })}] ${l.who}: ${l.text}`))].join('\n'));
    else if (b.type === 'button') out.push(`${b.label}: ${b.url}`);
    else if (b.type === 'items') out.push([(b.title || 'Items').toUpperCase(), ...(b.rows || []).map((r) => r.map((c) => (Array.isArray(c) ? c.join(' ') : plain(c))).join(' | ')), ...(b.total ? [b.total.map(plain).join(' | ')] : [])].join('\n'));
    else if (b.type === 'steps') out.push([(b.title || 'Progress').toUpperCase(), ...b.steps.map((s) => `${s.state === 'done' || s.state === 'now' ? '[x]' : '[ ]'} ${s.label}${s.sub ? ' - ' + s.sub : ''}`)].join('\n'));
    else if (b.type === 'bars') out.push([(b.title || 'Chart').toUpperCase(), ...(b.rows || []).map((r) => `${r.label}: ${r.value}`)].join('\n'));
    else if (b.type === 'columns') out.push([(b.title || 'Chart').toUpperCase(), ...(b.cols || []).map((c) => `${c.label}: ${c.n}`)].join('\n'));
    else if (b.type === 'list') out.push([(b.title || 'What happens next').toUpperCase(), ...(b.items || []).map((x, i) => `${i + 1}. ${plain(x)}`)].join('\n'));
    else out.push([(b.title || 'Details').toUpperCase(), ...(b.rows || []).filter((r) => r && r[1] !== undefined && r[1] !== null && r[1] !== '').map(([k, v]) => `${k}: ${plain(v)}`)].join('\n'));
  }
  if (m.receipt) { const r = m.receipt; out.push([r.title.toUpperCase(), `Receipt number: ${r.number}`, `Date: ${fmtDate(r.date)}`, ...(r.rows || []).filter((x) => x && x[1] !== undefined && x[1] !== null && x[1] !== '').map(([k, v]) => `${k}: ${plain(v)}`), ...(r.total ? [`${r.total[0]}: ${r.total[1]}`] : []), r.note ? plain(r.note) : ''].filter(Boolean).join('\n')); }
  if (m.next && m.next.length) out.push(['WHAT HAPPENS NEXT', ...m.next.map((x, i) => `${i + 1}. ${plain(x)}`)].join('\n'));
  if (m.cta) out.push(`${m.cta.label}: ${m.cta.url}`);
  out.push(`Questions? Reply to this email${m.ref && !/^[0-9a-f-]{30,}$/.test(m.ref) ? ' quoting ' + m.ref : ''}, or write to support@tafiki.com.`, 'Kind regards,', m.team || TEAM_BY_CAT[m.category] || 'Tafiki Operations', 'tafiki.com');
  return out.filter((x) => x && String(x).trim()).join('\n\n');
}
// Documents sent as they are (assets/docs): m.docs = ['offer'] or ['cme', 'offer']
const DOCS = { offer: 'FOODCORE-Mart-Unit-Offer.pdf', cme: 'FOODCORE-CME-Remuneration-Package.pdf' };
// PDF attachments. spec: [{ kind: 'receipt', data, to, issuer } | { kind: 'certificate', data }]
const slug = (x) => String(x || '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
async function buildAttachments(spec) {
  const pdf = require('./pdf'); const out = [];
  for (const a of spec || []) {
    try {
      if (a.kind === 'doc' && DOCS[a.name]) out.push({ filename: DOCS[a.name], content: require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'assets', 'docs', DOCS[a.name])), contentType: 'application/pdf' });
      if (a.kind === 'receipt') out.push({ filename: `Tafiki-${slug(a.data.title.replace(/\b\w/g, (c) => c.toUpperCase()))}-${a.data.number}.pdf`, content: await pdf.receiptPdf(a.data, a.to, a.issuer), contentType: 'application/pdf' });
      if (a.kind === 'transcript') out.push({ filename: `Tafiki-Chat-Transcript-${slug(a.data.code)}.pdf`, content: await pdf.transcriptPdf(a.data), contentType: 'application/pdf' });
      if (a.kind === 'certificate') { const d = { ...a.data }; const items = d.pack || []; d.packLine = items.length ? (n) => items.map((i) => `${(i.bags * n).toLocaleString()} bags of ${i.size} ${i.name}`).join(' + ') : null; out.push({ filename: `Certificate-of-Stake-${d.certNo}.pdf`, content: await pdf.certificatePdf(d), contentType: 'application/pdf' }); }
    } catch (e) { console.error('PDF attachment failed:', e.message); }
  }
  return out;
}
const attachNames = (spec) => (spec || []).map((a) => (a.kind === 'doc' ? DOCS[a.name] : a.kind === 'transcript' ? `Tafiki-Chat-Transcript-${slug(a.data.code)}.pdf` : a.kind === 'receipt' ? `Tafiki-${slug(a.data.title.replace(/\b\w/g, (c) => c.toUpperCase()))}-${a.data.number}.pdf` : `Certificate-of-Stake-${a.data.certNo}.pdf`));
async function nextReceiptNo(db) { const y = new Date().getFullYear(); const n = await require('./counters').next('receipt:' + y, 1); return `TFK-${y}-${String(n).padStart(6, '0')}`; }
// receipt: { title, rows: [[label, value]], total: [label, value], note, amount, direction: 'in' (paid to Tafiki) | 'out' (paid by Tafiki) }
// m: { to, name, category, subject, ref, title, lead, hero:{label,value,sub,tone}, paragraphs:[], blocks:[{type:'kv'|'items'|'steps'|'list'|'code'|'note'|'button',...}],
//      receipt:{ title, rows, total, note, amount, direction }, next:[], cta:{label,url}, help, team, preheader }
async function sendEmail(m) {
  const { to, name, category, subject, ref, receipt } = m; m.paragraphs = m.paragraphs || [];
  if (m.extraBlocks) m.blocks = [...(m.blocks || []), ...m.extraBlocks.filter(Boolean)]; // blocks added after the main ones (e.g. a certificate riding along)
  const db = getDb();
  const id = uuid();
  if (receipt && !receipt.number) receipt.number = await nextReceiptNo(db);
  if (receipt && !receipt.date) receipt.date = new Date();
  const who = await db('users').where({ email: String(to).toLowerCase() }).first('id', 'role', 'name', 'shop') || (await db('users').where({ email: to }).first('id', 'role', 'name', 'shop'));
  if (!m.fullName && who) m.fullName = who.role === 'retailer' ? who.shop || who.name : who.name;
  const audience = m.audience === 'team' ? 'team' : who ? (who.role === 'retailer' ? 'mart' : 'member') : (await db('admins').where({ email: String(to).toLowerCase() }).first('id')) ? 'team' : null;
  m.audience = audience;
  const spec = [];
  if (receipt) spec.push({ kind: 'receipt', data: { title: receipt.title, number: receipt.number, date: receipt.date, rows: receipt.rows, total: receipt.total, note: receipt.note, direction: receipt.direction }, to: { name: m.fullName || name, email: to }, issuer: m.team || TEAM_BY_CAT[category] || 'Tafiki Finance' });
  for (const c of [].concat(m.certificate || [], m.certificates || [])) spec.push({ kind: 'certificate', data: c });
  if (m.transcript) spec.push({ kind: 'transcript', data: m.transcript });
  if (spec.length) m.blocks = [...(m.blocks || []), { type: 'note', tone: 'info', title: 'Attached', text: attachNames(spec).join(', ') + ' (PDF). Keep it for your records.' }];
  for (const d of m.docs || []) if (DOCS[d]) spec.push({ kind: 'doc', name: d }); // these emails describe their own attachments
  const text = textVersion(m);
  const html = layout(m);
  if (process.env.EMAIL_CATALOG) { // builds the console's template library from real sends during the test run (npm run email-templates)
    const site = (new Error().stack.split('\n').slice(1).find((l) => !l.includes('mailer.js')) || '').replace(/^\s*at\s+/, '').replace(/.*[\\/](src[\\/].*?):(\d+):\d+\)?$/, '$1:$2');
    require('fs').appendFileSync(process.env.EMAIL_CATALOG, JSON.stringify({ site, category, audience, team: m.team || TEAM_BY_CAT[category] || '', subject, title: m.title || '', html, attachments: attachNames(spec) }) + '\n');
  }
  // members and marts also see it in their Notifications screen, except one-time codes and sign-in/reset links
  const notify = (audience === 'member' || audience === 'mart') && (m.notify !== undefined ? !!m.notify : !(category === 'security' && /code|reset your/i.test(subject)) && !/confirm your email/i.test(subject));
  const lead = String(m.lead || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 480) || null;
  await db('emails').insert({ notify, lead, id, to_email: to, to_name: name || null, category, subject: receipt ? `${subject} · ${receipt.number}` : subject, body_text: text, body_html: html, ref: ref || null, status: 'queued', created_at: new Date(),
    attach: spec.length ? JSON.stringify(spec) : null, receipt_no: receipt ? receipt.number : null, amount: receipt && receipt.amount != null ? receipt.amount : null, direction: receipt ? receipt.direction || null : null, audience });
  // the same notice goes to the member's or mart's phone when they have the Tafiki Foodcore app: the subject only, never a code or a link
  if (notify && (audience === 'member' || audience === 'mart') && who && !process.env.EMAIL_CATALOG) require('./push').sendToUser(who.id, { title: 'Tafiki', body: String(subject || '').slice(0, 180) }).catch(() => {});
  if (/@closed\.tafiki\.invalid$/i.test(String(to))) { await db('emails').where({ id }).update({ status: 'skipped', error: 'Account closed' }); return { id, status: 'skipped' }; }
  if (require('./marts').isPlaceholderEmail(to)) { await db('emails').where({ id }).update({ status: 'skipped', error: 'Mart manager email not set yet' }); return { id, status: 'skipped' }; }
  if (m.inAppOnly) { await db('emails').where({ id }).update({ status: 'in_app' }); return { id, status: 'in_app' }; } // shown in the member's notifications only, not emailed
  const t = testAddress(to) ? null : getTransport();
  if (!t) { await db('emails').where({ id }).update({ status: 'logged' }); return { id, status: 'logged' }; }
  try {
    const info = await t.sendMail({ from: config.mail.from, replyTo: config.mail.replyTo, to: name ? `"${name}" <${to}>` : to, subject: receipt ? `${subject} · ${receipt.number}` : subject, text, html, attachments: await buildAttachments(spec) });
    await db('emails').where({ id }).update({ status: 'sent', provider_id: String(info.messageId || ''), sent_at: new Date() });
    return { id, status: 'sent' };
  } catch (e) {
    await db('emails').where({ id }).update({ status: 'failed', error: String(e.message).slice(0, 250) });
    return { id, status: 'failed' };
  }
}
async function resend(e) {
  const db = getDb(); const t = testAddress(e.to_email) ? null : getTransport();
  if (!t) return { status: 'logged' };
  try { const info = await t.sendMail({ from: config.mail.from, replyTo: config.mail.replyTo, to: e.to_name ? `"${e.to_name}" <${e.to_email}>` : e.to_email, subject: e.subject, text: e.body_text, html: e.body_html, attachments: e.attach ? await buildAttachments(JSON.parse(e.attach)) : [] }); await db('emails').where({ id: e.id }).update({ status: 'sent', error: null, provider_id: String(info.messageId || ''), sent_at: new Date() }); return { status: 'sent' }; }
  catch (err) { await db('emails').where({ id: e.id }).update({ status: 'failed', error: String(err.message).slice(0, 250) }); return { status: 'failed' }; }
}
module.exports = { buildAttachments, attachNames, sendEmail, resend, fmtN, fmtDate, CAT_LABEL, layout, textVersion };
