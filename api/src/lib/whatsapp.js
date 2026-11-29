// WhatsApp Cloud API (Meta). Sends chat messages to the support WhatsApp number and checks incoming webhooks.
// Settings (api/.env): WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID (the business number that sends), WHATSAPP_AGENT_NUMBER
// (the support phone that receives, digits with country code), WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET,
// optional WHATSAPP_TEMPLATE (an approved template with one body variable, used when the 24-hour window has closed).
// With no token set, chats still work in the app and in the Console; nothing is sent to WhatsApp.
const crypto = require('crypto');
const E = (k) => String(process.env[k] || '').trim();
const digits = (s) => String(s || '').replace(/\D/g, '');
const configured = () => !!(E('WHATSAPP_TOKEN') && E('WHATSAPP_PHONE_NUMBER_ID') && digits(E('WHATSAPP_AGENT_NUMBER')));
const agentNumber = () => digits(E('WHATSAPP_AGENT_NUMBER'));
const API = () => `https://graph.facebook.com/${E('WHATSAPP_API_VERSION') || 'v21.0'}/${E('WHATSAPP_PHONE_NUMBER_ID')}/messages`;
async function call(body) {
  const r = await fetch(API(), { method: 'POST', headers: { Authorization: 'Bearer ' + E('WHATSAPP_TOKEN'), 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to: agentNumber(), ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || 'WhatsApp send failed'); e.code = j.error && j.error.code; throw e; }
  return j.messages && j.messages[0] && j.messages[0].id;
}
// Free text works inside WhatsApp's 24-hour window (after the support phone last messaged the business number).
// Outside it, Meta requires an approved template, so the message is sent through WHATSAPP_TEMPLATE if one is set.
async function sendText(text, replyTo) {
  if (!configured()) return null;
  try { return await call({ type: 'text', text: { body: text.slice(0, 4000), preview_url: false }, ...(replyTo ? { context: { message_id: replyTo } } : {}) }); }
  catch (e) {
    const tpl = E('WHATSAPP_TEMPLATE');
    if (!tpl || ![131047, 131026].includes(Number(e.code))) throw e;
    return call({ type: 'template', template: { name: tpl, language: { code: E('WHATSAPP_TEMPLATE_LANG') || 'en' }, components: [{ type: 'body', parameters: [{ type: 'text', text: text.replace(/\s*\n+\s*/g, ' · ').slice(0, 1000) }] }] } });
  }
}
function validSignature(raw, header) {
  const secret = E('WHATSAPP_APP_SECRET'); if (!secret || !header) return false;
  const want = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(want), b = Buffer.from(String(header));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// Pulls the support phone's text messages out of a webhook payload.
function incoming(ev) {
  const out = [];
  for (const en of (ev && ev.entry) || []) for (const ch of en.changes || []) for (const m of (ch.value && ch.value.messages) || []) {
    if (digits(m.from) !== agentNumber()) continue;
    const text = m.type === 'text' ? m.text && m.text.body : m.type === 'button' ? m.button && m.button.text : m.type === 'interactive' ? (m.interactive && ((m.interactive.button_reply && m.interactive.button_reply.title) || (m.interactive.list_reply && m.interactive.list_reply.title))) : null;
    out.push({ waId: m.id, text: text || (m.type ? `[${m.type} received on WhatsApp]` : ''), context: m.context && m.context.id, name: (ch.value.contacts && ch.value.contacts[0] && ch.value.contacts[0].profile && ch.value.contacts[0].profile.name) || null });
  }
  return out;
}
module.exports = { configured, sendText, validSignature, incoming, agentNumber };
