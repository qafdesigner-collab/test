import { t, LANGS } from '../public/i18n.js';
import express from 'express';
import { randomBytes, randomInt } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UserError, html } from './util.js';
import { inLang } from './lang.js';
import { CalcError } from '../public/calc.js';
import { layout } from './layout.js';
import { authRoutes, loadUser } from './auth.js';
import { orderRoutes } from './orders.js';
import { partyRoutes } from './parties.js';
import { stockRoutes } from './stock.js';
import { adminRoutes } from './admin.js';
import { einvoiceRoutes } from './einvoice.js';
import { fileRoutes } from './files.js';
import { designRoutes } from './designs.js';
import { templateRoutes } from './templates.js';
import { planRoutes } from './plan.js';
import { salesRoutes } from './sales.js';
import { masterRoutes, rateRoutes } from './masters.js';
import { homeRoutes } from './home.js';
import { changes, PRIVATE } from './db.js';
import { portalRoutes } from './portal.js';
import { approvalRoutes } from './approvals.js';
import { quotationRoutes, publicQuoteRoutes } from './quotations.js';
import { crmRoutes } from './crm.js';
import { artworkRoutes, publicArtworkRoutes } from './artwork.js';
import { floorRoutes } from './floor.js';
import { workflowRoutes } from './workflows.js';
import { purchasingRoutes } from './purchasing.js';
import { outworkRoutes } from './outwork.js';
import { deliveryRoutes } from './delivery.js';
import { offcutRoutes } from './offcuts.js';
import { repairRoutes } from './repairs.js';
import { invoiceRoutes } from './invoices.js';
import { paymentRoutes } from './payments.js';
import { bookRoutes, rateOn } from './books.js';
import { profitRoutes } from './profit.js';
import { commissionRoutes } from './commission.js';
import { staffRoutes } from './staff.js';
import { attendanceRoutes } from './attendance.js';
import { payrollRoutes } from './payroll.js';
import { inboxRoutes } from './inbox.js';
import { noticeRoutes, scan, mailNews } from './notices.js';
import { messageRoutes, autoMessages } from './messages.js';
import { createPost } from './post.js';
import { reportRoutes } from './reports.js';
import { dashboardRoutes } from './dashboard.js';
import { apiRoutes, keyRoutes } from './api.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function createApp(db, { setupCode, trustProxy, filesDir = 'data/files', env = process.env, fetch } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', Number(trustProxy) || trustProxy);
  app.locals.setupCode = setupCode || Array.from({ length: 8 }, () => randomInt(10)).join('');
  app.locals.needsSetup = () => !db.get('SELECT 1 FROM users LIMIT 1');

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
    });
    next();
  });
  app.get('/healthz', (req, res) => res.send('ok'));
  app.use('/static', express.static(join(root, 'public')));
  app.use('/fonts', express.static(join(root, 'node_modules/@fontsource/ibm-plex-sans-arabic/files'), { maxAge: '30d' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  // Language is a per-browser choice kept in a cookie; t() reads it for the request being handled.
  app.use((req, res, next) => inLang(/(?:^|; )lang=(\w+)/.exec(req.get('cookie') || '')?.[1] ?? 'en', next));

  // CSRF: browsers label cross-site requests; refuse any state change that did not come from our own pages.
  app.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    const site = req.get('sec-fetch-site'), origin = req.get('origin');
    let ok = true;
    if (site) ok = site === 'same-origin' || site === 'none';
    else if (origin) ok = URL.canParse(origin) && new URL(origin).host === req.get('host');
    if (!ok) throw new UserError(t('Request refused'), 403);
    req.body ??= {};
    next();
  });

  const clock = s => ({ today: new Intl.DateTimeFormat('en-CA', { timeZone: s.timezone || 'Asia/Dubai' }).format(), now: new Intl.DateTimeFormat('sv-SE', { timeZone: s.timezone || 'Asia/Dubai', dateStyle: 'short', timeStyle: 'short' }).format() });
  /* The work of every minute: look for new alerts, write the messages that are due, send what is waiting. The server calls it (server.js); nothing here depends on a visitor.
     Sending is started and not waited for, except in tests. */
  app.locals.post = createPost(db, env, fetch);
  app.locals.tick = () => {
    if (app.locals.needsSetup()) return Promise.resolve();
    const s = db.settings(), at = clock(s), url = s.public_url ?? '';
    // One part that fails must not stop the others.
    for (const part of [() => mailNews(db, scan(db, at), { ...at, url }), () => autoMessages(db, { ...at, url, ready: app.locals.post.ready })]) try { inLang('en', part); } catch (e) { console.error(e); }
    return app.locals.post.flush(Date.now(), at.now).catch(e => console.error(e));
  };
  app.use((req, res, next) => {
    const s = req.s = db.settings();
    s.dec = Number(s.decimals ?? 2);
    Object.assign(req, clock(s));
    s.vat = String(rateOn(db, req.today) ?? s.vat ?? ''); // a rate with a start date wins over the one from the settings
    res.set('Cache-Control', 'no-store');
    res.page = (title, body, opts) => res.send(String(layout(req, title, body, opts)));
    next();
  });
  app.get('/lang/:lang', (req, res) => {
    if (Object.hasOwn(LANGS, req.params.lang)) res.cookie('lang', req.params.lang, { sameSite: 'lax', secure: req.secure, maxAge: 365 * 864e5 });
    // Only a path on this site: "//host" and "/\\host" would leave it.
    const back = String(req.query.back ?? '');
    res.redirect(/^\/(?![/\\])/.test(back) ? back : '/');
  });
  app.get('/theme/:theme', (req, res) => {
    res.cookie('theme', req.params.theme === 'dark' ? 'dark' : 'light', { sameSite: 'lax', secure: req.secure, maxAge: 365 * 864e5 });
    const back = String(req.query.back ?? '');
    res.redirect(/^\/(?![/\\])/.test(back) ? back : '/');
  });
  apiRoutes(app, db); // has its own keys, never a login
  app.use(loadUser(db));
  // Change log: every successful change ends in a redirect, so that is where it is written.
  app.use((req, res, next) => {
    if (req.method !== 'POST') return next();
    const log = [], redirect = res.redirect.bind(res);
    res.redirect = (...a) => {
      const body = req.path === '/setup' ? {} : Object.fromEntries(Object.entries(req.body ?? {}).filter(([k]) => !['password', 'old'].includes(k)));
      if (req.user?.id && res.statusCode < 400) db.insert('audit', { at: req.now, user_id: req.user.id, path: req.path.replace(/^\/([qa])\/.*/, '/$1/…'), body: log.some(x => PRIVATE.includes(x.table)) ? '{}' : JSON.stringify(body).replace(/\/([qa])\/[\w-]{43}/g, '/$1/…').slice(0, 5000), changes: JSON.stringify(log) });
      return redirect(...a);
    };
    changes.run(log, next);
  });
  authRoutes(app, db);
  publicQuoteRoutes(app, db);
  publicArtworkRoutes(app, db);
  // Everything registered below needs a signed-in user.
  app.use((req, res, next) => req.user ? next() : res.redirect(app.locals.needsSetup() ? '/setup' : '/login'));
  app.locals.filesDir = filesDir;
  portalRoutes(app, db); // also keeps customers out of every route below except their own files
  fileRoutes(app, db, filesDir);
  designRoutes(app, db);
  planRoutes(app, db);
  artworkRoutes(app, db);
  floorRoutes(app, db);
  workflowRoutes(app, db);
  repairRoutes(app, db);
  salesRoutes(app, db);
  homeRoutes(app, db);
  approvalRoutes(app, db);
  quotationRoutes(app, db);
  crmRoutes(app, db);
  orderRoutes(app, db);
  partyRoutes(app, db);
  stockRoutes(app, db);
  offcutRoutes(app, db);
  purchasingRoutes(app, db);
  outworkRoutes(app, db);
  deliveryRoutes(app, db);
  templateRoutes(app, db);
  masterRoutes(app, db, filesDir);
  rateRoutes(app, db);
  invoiceRoutes(app, db);
  paymentRoutes(app, db);
  reportRoutes(app, db);
  bookRoutes(app, db);
  profitRoutes(app, db);
  commissionRoutes(app, db);
  staffRoutes(app, db);
  attendanceRoutes(app, db, filesDir);
  payrollRoutes(app, db);
  adminRoutes(app, db);
  einvoiceRoutes(app, db);
  inboxRoutes(app, db);
  noticeRoutes(app, db);
  messageRoutes(app, db);
  dashboardRoutes(app, db);
  keyRoutes(app, db);

  app.use(() => { throw new UserError(t('Page not found'), 404); });
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const known = err instanceof UserError || err instanceof CalcError;
    const status = known ? err.status ?? 400 : err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(err);
    const message = known ? err.message : t('Something went wrong');
    res.status(status);
    if (!res.page) return res.type('text').send(message);
    res.page(t('Notice'), html`<div class="card notice"><h1>${message}</h1>
      <p>${status === 400 ? t('Nothing was saved. Go back, correct the details and try again.') : ''}</p>
      <a class="btn" href="/" data-back>${t('Back')}</a></div>`);
  });
  return app;
}

export const newToken = () => randomBytes(32).toString('base64url');
