// Phone notifications for the Tafiki Foodcore app (App Store / Play Store).
// Android goes through Firebase Cloud Messaging, iPhone straight to Apple. Both stay off until their keys are set:
//   FCM_SERVICE_ACCOUNT_FILE  path to the Firebase service-account JSON file on the server (Android)
//   APNS_KEY_FILE, APNS_KEY_ID, APNS_TEAM_ID  Apple's .p8 key file and its two IDs (iPhone)
// The key files are read from disk and never logged. A send never throws: a failed notification must not stop the
// email or the payment that caused it.
const fs = require('fs');
const https = require('https');
const http2 = require('http2');
const jwt = require('jsonwebtoken');
const { uuid } = require('./util');
const { getDb } = require('../db');

const BUNDLE = () => process.env.APNS_BUNDLE_ID || 'com.tafiki.member';
const readFile = (p) => { try { return p && fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; } catch (e) { return null; } };
let fcmAcct; const fcmAccount = () => { if (fcmAcct === undefined) { try { const j = JSON.parse(readFile(process.env.FCM_SERVICE_ACCOUNT_FILE) || 'null'); fcmAcct = j && j.client_email && j.private_key && j.project_id ? j : null; } catch (e) { fcmAcct = null; } } return fcmAcct; };
let apnsK; const apnsKey = () => { if (apnsK === undefined) apnsK = process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID ? readFile(process.env.APNS_KEY_FILE) : null; return apnsK; };
const enabled = () => ({ android: !!fcmAccount(), ios: !!apnsKey() });

const post = (url, headers, body) => new Promise((ok) => {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  const req = https.request(url, { method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(data) }, timeout: 8000 }, (res) => { let s = ''; res.on('data', (c) => { s += c; }); res.on('end', () => ok({ status: res.statusCode, body: s })); });
  req.on('error', () => ok({ status: 0, body: '' })); req.on('timeout', () => { req.destroy(); ok({ status: 0, body: '' }); });
  req.end(data);
});

let fcmTok = null;
async function fcmAccess() {
  if (fcmTok && fcmTok.exp > Date.now() + 60000) return fcmTok.token;
  const a = fcmAccount(); const now = Math.floor(Date.now() / 1000);
  const assertion = jwt.sign({ iss: a.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3000 }, a.private_key, { algorithm: 'RS256' });
  const r = await post('https://oauth2.googleapis.com/token', { 'Content-Type': 'application/x-www-form-urlencoded' }, 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + assertion);
  const j = JSON.parse(r.body || '{}'); if (!j.access_token) return null;
  fcmTok = { token: j.access_token, exp: Date.now() + (j.expires_in || 3000) * 1000 }; return fcmTok.token;
}
// returns 'ok', 'gone' (the phone no longer has the app: forget the device) or 'fail'
async function sendAndroid(token, n) {
  const access = await fcmAccess(); if (!access) return 'fail';
  const r = await post(`https://fcm.googleapis.com/v1/projects/${fcmAccount().project_id}/messages:send`, { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
    { message: { token, notification: { title: n.title, body: n.body }, data: { route: n.route || 'me-notifications' }, android: { priority: 'HIGH' } } });
  if (r.status === 200) return 'ok';
  return r.status === 404 || /UNREGISTERED|registration-token-not-registered/i.test(r.body) ? 'gone' : 'fail';
}
let apnsJwt = null;
function sendIos(token, n) {
  return new Promise((ok) => {
    try {
      if (!apnsJwt || Date.now() - apnsJwt.at > 40 * 60000) apnsJwt = { at: Date.now(), token: jwt.sign({ iss: process.env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) }, apnsKey(), { algorithm: 'ES256', header: { alg: 'ES256', kid: process.env.APNS_KEY_ID } }) };
      const host = process.env.APNS_ENV === 'sandbox' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
      const c = http2.connect(host); let done = false; const end = (v) => { if (done) return; done = true; try { c.close(); } catch (e) { /* closed */ } ok(v); };
      c.on('error', () => end('fail')); c.setTimeout(8000, () => end('fail'));
      const req = c.request({ ':method': 'POST', ':path': '/3/device/' + token, authorization: 'bearer ' + apnsJwt.token, 'apns-topic': BUNDLE(), 'apns-push-type': 'alert', 'apns-priority': '10' });
      let status = 0, body = ''; req.on('response', (h) => { status = h[':status']; }); req.on('data', (d) => { body += d; });
      req.on('end', () => end(status === 200 ? 'ok' : status === 410 || /BadDeviceToken|Unregistered/.test(body) ? 'gone' : 'fail')); req.on('error', () => end('fail'));
      req.end(JSON.stringify({ aps: { alert: { title: n.title, body: n.body }, sound: 'default' }, route: n.route || 'me-notifications' }));
    } catch (e) { ok('fail'); }
  });
}

let transport = null; // tests replace the real senders
const _setTransport = (fn) => { transport = fn; fcmAcct = undefined; apnsK = undefined; };

async function register(userId, platform, token) {
  const db = getDb(); const now = new Date();
  const row = await db('push_devices').where({ token }).first('id');
  if (row) await db('push_devices').where({ id: row.id }).update({ user_id: userId, platform, last_seen_at: now }); // a phone belongs to whoever signed in on it last
  else await db('push_devices').insert({ id: uuid(), user_id: userId, platform, token, created_at: now, last_seen_at: now });
}
const forget = (userId, token) => getDb()('push_devices').where({ user_id: userId, token }).del();
const forgetAll = (userId) => getDb()('push_devices').where({ user_id: userId }).del();

async function sendToUser(userId, n) {
  try {
    const on = transport ? { android: true, ios: true } : enabled();
    if (!userId || (!on.android && !on.ios)) return { sent: 0 };
    const db = getDb(); const devices = await db('push_devices').where({ user_id: userId }).select('id', 'platform', 'token');
    const note = { title: String(n.title || 'Tafiki').slice(0, 80), body: String(n.body || '').slice(0, 180), route: n.route };
    let sent = 0;
    for (const d of devices) {
      if (!on[d.platform]) continue;
      const r = transport ? await transport(d, note) : d.platform === 'ios' ? await sendIos(d.token, note) : await sendAndroid(d.token, note);
      if (r === 'ok') sent++; else if (r === 'gone') await db('push_devices').where({ id: d.id }).del();
    }
    return { sent };
  } catch (e) { return { sent: 0 }; }
}
module.exports = { enabled, register, forget, forgetAll, sendToUser, _setTransport };
