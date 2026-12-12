if (process.env.MANUAL_TRANSFERS === undefined) process.env.MANUAL_TRANSFERS = 'on'; // older tests use escrow transfers; direct.test.js turns it off
if (process.env.OTP_REQUIRED === undefined) process.env.OTP_REQUIRED = '0'; // the SMS-code test turns it on
process.env.NODE_ENV = 'test';
process.env.DB_CLIENT = 'better-sqlite3';
process.env.DB_FILE = ':memory:';
const knexLib = require('knex');
const request = require('supertest');
const { setDb, getDb } = require('../src/db');
const { createApp } = require('../src/app');
const pw = require('../src/lib/passwords');
const { uuid } = require('../src/lib/util');
// Older suites (stages 1-4, stress) test other rules and run with the membership fee off.
// Pass { membershipFee: true } to keep the real ₦50,000 yearly fee (lifecycle and membership tests do).
async function setup(opts = {}) {
  let k;
  if (process.env.TEST_DB === 'mysql') { // run the same tests against MySQL/MariaDB: TEST_DB=mysql npm run test:mysql
    const conn = { host: process.env.TEST_DB_HOST || '127.0.0.1', port: 3306, user: process.env.TEST_DB_USER || 'tafiki', password: process.env.TEST_DB_PASSWORD || 'testpass' };
    const name = process.env.TEST_DB_NAME || 'tafiki_test';
    const root = knexLib({ client: 'mysql2', connection: conn }); await root.raw('DROP DATABASE IF EXISTS ??', [name]); await root.raw('CREATE DATABASE ?? CHARACTER SET utf8mb4', [name]); await root.destroy();
    k = knexLib({ client: 'mysql2', connection: { ...conn, database: name }, migrations: require('../knexfile').migrations });
  } else k = knexLib({ ...require('../knexfile'), connection: { filename: process.env.TEST_DB_FILE || ':memory:' }, pool: { min: 1, max: 1 } }); // TEST_DB_FILE keeps the result for a look in the browser
  setDb(k); await k.migrate.latest();
  // The suites written before the ₦1,000,000 unit test rules that do not depend on the price, with figures worked out
  // at 40 units of ₦2,000,000. They keep those terms; pass { newTerms: true } for today's 50 units of ₦1,000,000.
  const legacy = opts.newTerms ? {} : { unitPrice: 2000000, unitsPerPackage: 40 };
  const tv = { ...legacy, ...(opts.membershipFee ? {} : { membershipFee: 0 }) };
  if (Object.keys(tv).length) await k('settings').insert({ key: 'terms', value: JSON.stringify(tv) });
  if (!opts.newTerms) await k('settings').insert({ key: 'unit_package', value: JSON.stringify({ items: [{ sku: 'garri-5', name: 'Garri', brand: 'FOODCORE', size: '5 kg', bags: 500, cost: 2000 }, { sku: 'elubo-5', name: 'Elubo (yam flour)', brand: 'FOODCORE', size: '5 kg', bags: 200, cost: 5000 }] }) });
  const app = createApp();
  return { app, db: k };
}
async function addAdmin(role, email, password = 'Passw0rd!') { await getDb()('admins').insert({ id: uuid(), name: role + ' Person', email, role, password_hash: await pw.hash(password) }); return { email, password }; }
// Signing up no longer signs the member in: they tap the link in the welcome email. The test agent does the same,
// so a registered agent is signed in as before. agent(app, { confirm: false }) leaves the link untouched.
function agent(app, opts = {}) {
  const a = request.agent(app); const wrapM = (m) => (url) => a[m](url).set('X-Tafiki-Client', '1');
  const post = (url) => {
    if (url === '/api/marketers/auth/register' && opts.confirm !== false) return { send: async (body) => {
      const r = await wrapM('post')(url).send(body);
      if (r.status === 201) { // the CME taps the link in the email: confirmed and signed in, and the test sees their portal data
        const m = await getDb()('emails').where({ to_email: r.body.email }).where('body_text', 'like', '%#confirm?t=%').orderBy('created_at', 'desc').first();
        const t = m && (m.body_text.match(/#confirm\?t=([A-Za-z0-9_-]+)/) || [])[1];
        if (t) { const c = await wrapM('post')('/api/marketers/auth/confirm-email').send({ token: t }); if (c.status === 200) r.body = c.body; }
      }
      return r;
    } };
    if (url !== '/api/auth/register' || opts.confirm === false) return wrapM('post')(url);
    return { send: async (body) => {
      const r = await wrapM('post')(url).send(body);
      if (r.status === 201) {
        const m = await getDb()('emails').where({ to_email: r.body.user.email }).where('body_text', 'like', '%#confirm?t=%').orderBy('created_at', 'desc').first();
        const t = m && (m.body_text.match(/#confirm\?t=([A-Za-z0-9_-]+)/) || [])[1];
        if (t) await wrapM('post')('/api/auth/confirm-email').send({ token: t });
      }
      return r;
    } };
  };
  return { get: (u) => a.get(u), post, patch: wrapM('patch'), put: wrapM('put'), delete: wrapM('delete'), raw: a };
}
const lastEmail = async (to) => getDb()('emails').where({ to_email: to }).orderBy('created_at', 'desc').first();
module.exports = { setup, addAdmin, agent, lastEmail };
