// Paystack calls this when a payment succeeds. The signature proves it came from Paystack.
const express = require('express');
const { getDb } = require('../db');
const paystack = require('../lib/paystack');
const units = require('../lib/units');
const r = express.Router();
r.post('/paystack', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
  if (!paystack.validSignature(raw, req.get('x-paystack-signature'))) return res.status(401).end();
  let ev; try { ev = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).end(); }
  res.status(200).end(); // acknowledge fast, then process
  try {
    if (ev.event !== 'charge.success' || !ev.data) return;
    const pay = await getDb()('payments').where({ reference: ev.data.reference }).first();
    if (!pay || pay.status === 'success') return;
    const v = await paystack.verify(pay.reference); // double-check with Paystack before releasing units
    if (v.status === 'success' && Math.round(v.amount) === Math.round(Number(pay.amount) * 100) && v.currency === 'NGN') await units.markPaymentSuccess(pay, { channel: v.channel, raw: v });
  } catch (e) { console.error('paystack webhook', e.message); }
});
// Flutterwave calls this when a payment completes. The verif-hash header must match FLW_SECRET_HASH, and the payment
// is always re-checked with Flutterwave before units are released.
r.post('/flutterwave', express.json({ limit: '1mb' }), async (req, res) => {
  const flutterwave = require('../lib/flutterwave'); const gateway = require('../lib/gateway');
  if (!flutterwave.validWebhook(req.get('verif-hash'))) return res.status(401).end();
  res.status(200).end();
  try {
    const d = (req.body && req.body.data) || {}; if (!d.tx_ref) return;
    const pay = await getDb()('payments').where({ reference: d.tx_ref, provider: 'flutterwave' }).first();
    if (!pay || pay.status === 'success') return;
    const v = await gateway.check(pay);
    if (v.ok) await units.markPaymentSuccess(pay, { channel: v.channel, raw: v.raw });
    else if (v.failed) await units.closePayments({ id: pay.id }, { source: pay.provider, reason: units.gatewayReason(pay, v) }, ['initialized']);
  } catch (e) { console.error('flutterwave webhook', e.message); }
});
// WhatsApp Cloud API: Meta checks the address once (GET), then posts replies sent from the support phone (POST).
r.get('/whatsapp', (req, res) => {
  const ok = req.query['hub.mode'] === 'subscribe' && process.env.WHATSAPP_VERIFY_TOKEN && req.query['hub.verify_token'] === process.env.WHATSAPP_VERIFY_TOKEN;
  if (!ok) return res.status(403).end();
  res.status(200).type('text/plain').send(String(req.query['hub.challenge'] || ''));
});
r.post('/whatsapp', express.raw({ type: '*/*', limit: '2mb' }), async (req, res) => {
  const wa = require('../lib/whatsapp'); const chat = require('../lib/chat');
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
  if (!wa.validSignature(raw, req.get('x-hub-signature-256'))) return res.status(401).end();
  let ev; try { ev = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).end(); }
  await chat.liveChat(); // loads the team's WhatsApp number set in the console
  for (const m of wa.incoming(ev)) { try { await chat.fromWhatsApp(m); } catch (e) { console.error('whatsapp webhook', e.message); } }
  res.status(200).end(); // quick DB work only; Meta retries if it gets no 200
});
// Smile ID posts identity results here. The signature and timestamp prove they came from Smile ID.
r.post('/smileid', express.json({ limit: '2mb' }), async (req, res) => {
  const kyc = require('../lib/kyc');
  if (!kyc.validCallback(req.body)) {
    // v3 results carry no signature we can check, so the callback is only a nudge: the server asks Smile ID for the result itself
    if (!kyc.v3On()) return res.status(401).end();
    res.status(200).json({ ok: true });
    try { await kyc.handleV3(req.body || {}); } catch (e) { console.error('smileid v3 webhook', e.message); }
    return;
  }
  res.status(200).json({ ok: true });
  try { await kyc.handleResult(req.body); } catch (e) { console.error('smileid webhook', e.message); }
});
module.exports = r;
