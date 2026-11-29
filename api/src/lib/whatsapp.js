// WhatsApp Cloud API (Meta). Sends chat messages to the support WhatsApp number and checks incoming webhooks.
// Settings (api/.env): WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID (the business number that sends), WHATSAPP_AGENT_NUMBER
// (the support phone that receives, digits with country code), WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET,
// optional WHATSAPP_TEMPLATE (an approved template with one body variable, used when the 24-hour window has closed).
// With no token set, chats still work in the app and in the Console; nothing is sent to WhatsApp.
const crypto = require('crypto');
const E = (k) => String(process.env[k] || '').trim();
const digits = (s) => String(s || '').replace(/\D/g, '');
// The team's WhatsApp number comes from the console (Live Chat > settings), then WHATSAPP_AGENT_NUMBER, then the default.
let agentOverride = null;
const setAgent = (n) => { agentOverride = digits(n) || null; };
const agentNumber = () => agentOverride || digits(E('WHATSAPP_AGENT_NUMBER'));
const relayKeys = () => !!(E('WHATSAPP_TOKEN') && E('WHATSAPP_PHONE_NUMBER_ID'));
const configured = () => relayKeys() && !!agentNumber();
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
// an image or a PDF by link (Meta fetches it), with a caption
async function sendMedia(kind, link, caption, filename) {
  if (!configured()) return null;
  const m = kind === 'document' ? { link, caption: caption || undefined, filename: filename || undefined } : { link, caption: caption || undefined };
  return call({ type: kind, [kind]: m });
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
// Meta's error codes in plain words, so the console and `npm run whatsapp:test` can say what to fix.
function explain(e) {
  const c = Number(e && e.code), m = String((e && e.message) || '');
  const why = {
    131030: 'Your WhatsApp number is not on the allowed list. While the Meta app uses a test number, open Meta for Developers > WhatsApp > API Setup, and add your number under "To" (it sends you a code to confirm).',
    131047: 'WhatsApp’s 24-hour rule: send any message (for example "hi") from your phone to the business number, then try again. To avoid this, set up an approved template in WHATSAPP_TEMPLATE.',
    131026: 'WhatsApp could not deliver to your number. Check WHATSAPP_AGENT_NUMBER is the number your WhatsApp uses, with country code (for example 14705837872).',
    190: 'The access token is invalid or has expired. Create a permanent System User token in Meta Business Settings and put it in WHATSAPP_TOKEN.',
    100: 'Meta did not accept the request. Check WHATSAPP_PHONE_NUMBER_ID is the Phone number ID from WhatsApp > API Setup (not the phone number itself).',
    10: 'The token does not have WhatsApp permission. Give the System User the whatsapp_business_messaging permission and create a new token.',
    200: 'The token does not have WhatsApp permission. Give the System User the whatsapp_business_messaging permission and create a new token.',
    131031: 'The WhatsApp Business account is locked or restricted. Check Meta Business Manager for alerts.',
    132001: 'The template in WHATSAPP_TEMPLATE does not exist or is not approved yet.',
    131056: 'Too many messages in a short time. Wait a minute and try again.',
    133010: 'The business phone number is not registered with the Cloud API yet. Finish registering it in WhatsApp > API Setup.',
  }[c];
  return why || (m ? `WhatsApp said: ${m}${c ? ' (code ' + c + ')' : ''}` : 'WhatsApp did not accept the message.');
}
// Reads the business number's details: proves the token and Phone number ID work, without sending anything.
async function account() {
  const r = await fetch(`https://graph.facebook.com/${E('WHATSAPP_API_VERSION') || 'v21.0'}/${E('WHATSAPP_PHONE_NUMBER_ID')}?fields=display_phone_number,verified_name,quality_rating`, { headers: { Authorization: 'Bearer ' + E('WHATSAPP_TOKEN') } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || 'WhatsApp check failed'); e.code = j.error && j.error.code; throw e; }
  return j;
}
module.exports = { sendMedia, setAgent, relayKeys, digits, configured, sendText, validSignature, incoming, agentNumber, explain, account };
