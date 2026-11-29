// Draws a live chat as a tidy image (JPEG), laid out like the chat box: member on the right in green, Ewaife and the
// Tafiki team on the left, with the chat details on top. Used to share a chat to WhatsApp without losing its layout.
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { Resvg } = require('@resvg/resvg-js');
const jpeg = require('jpeg-js');
const A = (f) => path.join(__dirname, '..', '..', 'assets', f);
const FONTS = { R: A('fonts/FiraSans-Regular.ttf'), M: A('fonts/FiraSans-Medium.ttf'), S: A('fonts/FiraSans-SemiBold.ttf'), H: A('fonts/Poppins-Bold.ttf') };
const FAMILY = { R: ['Fira Sans', 400], M: ['Fira Sans', 500], S: ['Fira Sans', 600], H: ['Poppins', 700] };
const G = '#1D4107', INK = '#16260C', MU = '#5C6A55', SOFT = '#F3F8EC', LINE = '#E0E8D5', BG = '#F6F8F1';
let meter = null;
const measure = (font, size, s) => { if (!meter) { meter = new PDFDocument({ size: 'A4' }); for (const [k, f] of Object.entries(FONTS)) meter.registerFont(k, f); } return meter.font(font).fontSize(size).widthOfString(s); };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const noEmoji = (s) => String(s == null ? '' : s).replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '').replace(/[ \t]{2,}/g, ' ').trim();
function wrap(text, font, size, width) {
  const out = [];
  for (const para of noEmoji(text).split(/\n/)) {
    if (!para.trim()) { out.push(''); continue; }
    let line = '';
    for (const word of para.split(/\s+/)) {
      const t = line ? line + ' ' + word : word;
      if (measure(font, size, t) <= width) { line = t; continue; }
      if (line) out.push(line);
      if (measure(font, size, word) <= width) { line = word; continue; }
      let part = ''; for (const ch of word) { if (measure(font, size, part + ch) > width) { out.push(part); part = ch; } else part += ch; } line = part;
    }
    out.push(line);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out;
}
const T = (x, y, s, font, size, fill, anchor = 'start') => `<text x="${x}" y="${y}" font-family="${FAMILY[font][0]}" font-weight="${FAMILY[font][1]}" font-size="${size}" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`;
const tm = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
const dy = (d) => new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' });

// t: { code, who, role, email, waPhone, reason, summary, lines: [{ who, side: 'me'|'them'|'sys', at, text }] }
function chatSvg(t) {
  const W = 720, X = 28, CW = W - 56, BW = CW * 0.78, PAD = 14, FS = 15.5, LH = 22;
  const parts = []; let y = 0;
  // header
  const logo = 'data:image/png;base64,' + fs.readFileSync(A('logo-light.png')).toString('base64');
  parts.push(`<rect x="0" y="0" width="${W}" height="122" fill="${G}"/><rect x="0" y="122" width="${W}" height="4" fill="#EC7C27"/>`);
  parts.push(`<image href="${logo}" x="${X}" y="26" height="30" width="120" preserveAspectRatio="xMinYMid meet"/>`);
  parts.push(T(W - X, 44, `Live chat ${t.code}`, 'H', 18, '#FFFFFF', 'end'));
  parts.push(T(X, 86, `${noEmoji(t.who)} · ${t.role}`, 'S', 15.5, '#FFFFFF'));
  parts.push(T(X, 107, [t.email, t.waPhone ? 'WhatsApp ' + t.waPhone : ''].filter(Boolean).join('  ·  '), 'R', 13.5, '#BFD8A4'));
  y = 150;
  // reason / summary
  const note = [t.reason ? ['Why the team is needed', t.reason] : null, t.summary ? ['Ewaife’s summary', t.summary] : null].filter(Boolean);
  if (note.length) {
    const blocks = note.map(([k, v]) => [k, wrap(v, 'R', 14, CW - 32)]);
    const h = 18 + blocks.reduce((a, [, ls]) => a + 20 + ls.length * 20 + 6, 0);
    parts.push(`<rect x="${X}" y="${y}" width="${CW}" height="${h}" rx="14" fill="${SOFT}"/>`);
    let yy = y + 30;
    for (const [k, ls] of blocks) { parts.push(T(X + 16, yy, k.toUpperCase(), 'S', 11, MU)); yy += 20; for (const l of ls) { parts.push(T(X + 16, yy, l, 'R', 14, INK)); yy += 20; } yy += 6; }
    y += h + 22;
  }
  // messages
  let lastDay = '';
  for (const l of t.lines) {
    const d = dy(l.at);
    if (d !== lastDay) { const w = measure('S', 12, d) + 24; parts.push(`<rect x="${(W - w) / 2}" y="${y}" width="${w}" height="24" rx="12" fill="#E7EEDD"/>`, T(W / 2, y + 16.5, d, 'S', 12, MU, 'middle')); y += 38; lastDay = d; }
    if (l.side === 'sys') { for (const s of wrap(l.text, 'R', 13, CW - 80)) { parts.push(T(W / 2, y + 13, s, 'R', 13, MU, 'middle')); y += 19; } y += 10; continue; }
    const me = l.side === 'me'; const lines = wrap(l.text, 'R', FS, BW - PAD * 2);
    const tw = Math.max(60, ...lines.map((s) => measure('R', FS, s)));
    const w = Math.min(BW, tw + PAD * 2), h = lines.length * LH + PAD * 2 - 4;
    const label = `${noEmoji(l.who)}  ·  ${tm(l.at)}`;
    parts.push(T(me ? X + CW - 2 : X + 2, y + 12, label, 'S', 12, me ? G : MU, me ? 'end' : 'start')); y += 20;
    const bx = me ? X + CW - w : X;
    parts.push(`<rect x="${bx}" y="${y}" width="${w}" height="${h}" rx="16" fill="${me ? G : '#FFFFFF'}" ${me ? '' : `stroke="${LINE}" stroke-width="1.2"`}/>`);
    lines.forEach((s, i) => parts.push(T(bx + PAD, y + PAD + 13 + i * LH, s, 'R', FS, me ? '#FFFFFF' : INK)));
    y += h + 14;
  }
  y += 8;
  parts.push(`<line x1="${X}" y1="${y}" x2="${W - X}" y2="${y}" stroke="${LINE}" stroke-width="1"/>`);
  parts.push(T(X, y + 24, `Shared from the Tafiki live chat · ${new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })} WAT`, 'R', 12, MU));
  parts.push(T(W - X, y + 24, 'tafiki.com', 'S', 12, G, 'end'));
  const H = Math.ceil(y + 44);
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${BG}"/>${parts.join('')}</svg>`, width: W, height: H };
}
// Long chats keep their newest messages so the picture stays readable; the PDF always has the whole chat.
function chatJpeg(t, { maxHeight = 9000, quality = 86 } = {}) {
  let lines = t.lines.slice(); let out = chatSvg({ ...t, lines }); let cut = 0;
  while (out.height > maxHeight && lines.length > 4) { const n = Math.ceil(lines.length * 0.15); lines = lines.slice(n); cut += n; out = chatSvg({ ...t, lines: [{ who: 'Tafiki', side: 'sys', at: lines[0].at, text: `${cut} earlier message${cut > 1 ? 's are' : ' is'} in the PDF copy of this chat.` }, ...lines] }); }
  const r = new Resvg(out.svg, { fitTo: { mode: 'width', value: 1080 }, font: { fontFiles: Object.values(FONTS), loadSystemFonts: false, defaultFontFamily: 'Fira Sans' } }).render();
  return jpeg.encode({ data: r.pixels, width: r.width, height: r.height }, quality).data;
}
module.exports = { chatSvg, chatJpeg, wrap };
