const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { ZodError } = require('zod');
const config = require('./config');
const { loader, HttpError } = { ...require('./lib/auth'), ...require('./lib/util') };

function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: (o, cb) => cb(null, !o || config.corsOrigins.includes(o) || !config.isProd), credentials: true }));
  app.use('/webhooks', require('./routes/webhooks')); // raw body, before JSON parsing
  app.use('/api/testing', express.json({ limit: '25mb' })); // the tester form, with screenshots
  app.use(['/api/auth/register', '/api/me/photo', '/api/marketers/auth/register', '/api/marketers/me'], express.json({ limit: '500kb' })); // sign-up carries the passport photograph // sign-up carries the passport photograph
  app.use('/api/admin/settings/unit-package', express.json({ limit: '4mb' })); // up to 20 products, each with a small picture
  app.use(['/api/me/kyc/biometric', '/api/marketers/me/kyc/biometric'], express.json({ limit: '3mb' })); // the selfie and liveness frames (members and CMEs)
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());
  // Simple CSRF protection: browsers cannot send this header cross-site without passing CORS.
  app.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.path.startsWith('/webhooks/')) return next();
    if (req.get('X-Tafiki-Client') !== '1') return next(new HttpError(403, 'Missing client header.'));
    next();
  });
  const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.isProd ? 30 : 1000, standardHeaders: true, legacyHeaders: false });
  app.use(loader('user'));
  app.use(loader('admin'));
  app.use(loader('marketer'));
  const wrap = (router) => { // pass async errors to the error handler
    router.stack.forEach((l) => { if (l.route) l.route.stack.forEach((h) => { const fn = h.handle; if (fn.length < 4) h.handle = (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next); }); });
    return router;
  };
  // modes tell the website whether it is running against test (simulation) or live third-party accounts
  const modes = () => { const fk = process.env.FLW_SECRET_KEY || '', pk = process.env.PAYSTACK_SECRET_KEY || ''; return {
    payments: fk ? (fk.startsWith('FLWSECK_TEST') ? 'test' : 'live') : !pk ? 'off' : pk.startsWith('sk_live_') ? 'live' : 'test',
    gateway: fk ? 'flutterwave' : pk ? 'paystack' : 'none', bankTransfer: !['0', 'false', 'off'].includes(String(process.env.MANUAL_TRANSFERS || 'on').toLowerCase()),
    identity: require('./lib/kyc').paused() ? 'paused' : !process.env.SMILE_PARTNER_ID ? 'off' : process.env.SMILE_ENV === 'production' ? 'live' : 'sandbox', identityLink: !!(process.env.SMILE_LINK_URL || '').trim() && !require('./lib/kyc').v3On(), identityV3: require('./lib/kyc').v3On(), cmeIdentity: require('./lib/kyc').cmeMode(), bankLookup: require('./lib/banklookup').on(), cmeAutoApprove: require('./lib/marketers').autoApproveOn(),
    email: process.env.SMTP_HOST ? 'live' : 'outbox', whatsapp: require('./lib/whatsapp').configured() ? 'live' : 'off' }; };
  app.get('/api/health', (req, res) => res.json({ ok: true, service: 'tafiki-api', time: new Date().toISOString(), modes: modes() }));
  app.use('/api/auth', authLimit, wrap(require('./routes/auth')));
  app.use('/api/me', wrap(require('./routes/me')));
  app.use('/api/marketers/auth', authLimit); // the CME portal (marketers.tafiki.com)
  // account-name lookups are charged by Smile ID: a few per visitor
  app.use('/api/marketers/bank/resolve', rateLimit({ windowMs: 15 * 60 * 1000, limit: config.isProd ? 8 : 1000, standardHeaders: true, legacyHeaders: false, message: { name: null, why: 'busy' } }));
  app.use('/api/marketers', wrap(require('./routes/marketers')));
  const testLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.isProd ? 300 : 5000, standardHeaders: true, legacyHeaders: false });
  app.use('/api/testing', testLimit, wrap(require('./routes/testing')));
  // Admin 2 (testing access) cannot see or reach Terms and Settings.
  { const { hidesSettings, HIDDEN } = require('./lib/permissions');
    app.use('/api/admin', (req, res, next) => (req.admin && hidesSettings(req.admin.role) && HIDDEN.some((x) => x.test(req.path))
      ? next(new HttpError(404, 'Not found.')) : next())); }
  app.use('/api/admin/testers', wrap(require('./routes/adminTesters')));
  app.use('/api/admin/alerts', wrap(require('./routes/adminAlerts')));
  app.use('/api/admin/auth', authLimit, wrap(require('./routes/adminAuth')));
  app.use('/api/admin/admins', wrap(require('./routes/admins')));
  app.use('/api/admin/users', wrap(require('./routes/adminUsers')));
  app.use('/api', wrap(require('./routes/packages').router));
  app.use('/api/holdings', wrap(require('./routes/holdings')));
  app.use('/api/admin', wrap(require('./routes/adminUnits')));
  app.use('/api/me', wrap(require('./routes/money')));
  app.use('/api/store', wrap(require('./routes/store')));
  app.use('/api/driver', authLimit, wrap(require('./routes/driver')));
  app.use('/api/admin', wrap(require('./routes/adminOps')));
  app.use('/api/admin', wrap(require('./routes/adminMoney')));
  app.use('/api/admin', wrap(require('./routes/adminMisc')));
  app.use('/api/admin', wrap(require('./routes/adminData')));
  app.use('/api/admin', wrap(require('./routes/adminMarketers')));
  app.use('/api/admin', wrap(require('./routes/adminHob')));
  app.use('/api/admin', wrap(require('./routes/adminIncomplete')));
  app.use('/api/chat-share', wrap(require('./routes/chatShare')));
  app.use('/api/chat', wrap(require('./routes/chat')));
  app.use('/api/admin', wrap(require('./routes/adminChat')));
  app.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0] ? err.issues[0].message : 'Invalid request.', fields: err.issues.map((i) => i.path.join('.')) });
    if (err && (err.code === 'ER_DUP_ENTRY' || /UNIQUE constraint failed/.test(err.message || ''))) return res.status(409).json({ error: 'This has already been done.' });
    const status = err.status || 500;
    if (status >= 500 && !err.expose) console.error(err);
    res.status(status).json({ error: status >= 500 && !err.expose ? 'Something went wrong. Please try again.' : err.message, ...(err.extra || {}) });
  });
  return app;
}
module.exports = { createApp };
