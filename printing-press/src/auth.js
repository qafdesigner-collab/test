import { t } from '../public/i18n.js';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { UserError, html, num, str, oneOf, can, capsOf } from './util.js';
import { field, input, numInput, select } from './layout.js';
import { newToken } from './app.js';

const kdf = promisify(scrypt);
const DAYS = 14;
export const sha = t => createHash('sha256').update(t).digest('hex');

export async function hashPassword(p) {
  if (typeof p !== 'string' || p.length < 8 || p.length > 200) throw new UserError(t('The password must be at least 8 characters'));
  const salt = randomBytes(16);
  return salt.toString('hex') + ':' + (await kdf(p, salt, 32)).toString('hex');
}
async function verify(p, stored) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await kdf(String(p ?? '').slice(0, 200), Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'));
}
const DUMMY = '00'.repeat(16) + ':' + '00'.repeat(32);

const readCookie = req => /(?:^|; )sid=([\w-]+)/.exec(req.get('cookie') || '')?.[1];

export const loadUser = db => (req, res, next) => {
  const t = readCookie(req);
  if (t) req.user = db.get(`SELECT u.id,u.name,u.username,u.role,u.party_id,u.branch_id,u.department_id,u.money,u.lang,u.mutes,u.mails,u.email,(SELECT COUNT(*) FROM notices x WHERE x.user_id=u.id AND x.seen_at IS NULL AND x.over=0) news,(SELECT id FROM employees e WHERE e.user_id=u.id AND (e.left_on='' OR e.left_on>=date('now'))) employee_id FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires>? AND u.active=1`, sha(t), Date.now());
  if (req.user) req.user.caps = capsOf(db, req.user.role);
  next();
};
// Several levels: any one of them is enough.
export const need = (...levels) => (req, res, next) => {
  if (!levels.some(l => can(req.user, l))) throw new UserError(t('You do not have permission for this page'), 403);
  next();
};

export const companyFields = s => html`
  ${field(t('Press name'), input('name', s.name, { required: true }))}
  ${field(t('Phone'), input('phone', s.phone, { dir: 'ltr' }))}
  ${field(t('Address'), input('address', s.address))}
  ${field(t('Tax registration number (TRN)'), input('tax_no', s.tax_no, { dir: 'ltr' }))}
  ${field(t('Currency symbol'), input('currency', s.currency ?? 'AED', { required: true, placeholder: t('Example: AED') }))}
  ${field(t('Currency decimals'), select('decimals', [['2', '2'], ['3', '3'], ['0', '0']], s.decimals ?? '2'))}
  ${field(t('VAT rate %'), numInput('vat', s.vat ?? '5', { required: true }), t('Enter 0 if none'))}
  ${field(t('Time zone'), input('timezone', s.timezone || 'Asia/Dubai', { required: true, dir: 'ltr' }), t('Such as Asia/Riyadh'))}`;

export function saveCompany(db, b) {
  const timezone = str(b.timezone, t('Time zone'));
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { throw new UserError(t('The time zone is not valid')); }
  const v = {
    name: str(b.name, t('Press name')), phone: str(b.phone, t('Phone'), { required: false }),
    address: str(b.address, t('Address'), { required: false }), tax_no: str(b.tax_no, t('TRN'), { required: false }),
    currency: str(b.currency, t('Currency symbol'), { max: 10 }), decimals: oneOf(b.decimals, ['0', '2', '3'], t('Decimals')),
    vat: num(b.vat, t('VAT rate'), { max: 100 }), timezone,
  };
  for (const [k, x] of Object.entries(v)) db.set(k, x);
}

export function authRoutes(app, db) {
  const fails = new Map(); // ip|username -> { count, until }
  const throttle = key => {
    const f = fails.get(key);
    if (f && f.until < Date.now()) fails.delete(key);
    else if (f?.count >= 8) throw new UserError(t('Too many attempts. Wait 15 minutes and try again.'), 429);
  };
  const failed = key => {
    if (fails.size > 10000) fails.clear();
    fails.set(key, { count: (fails.get(key)?.count ?? 0) + 1, until: Date.now() + 15 * 60e3 });
  };
  const signIn = (req, res, id) => {
    const t = newToken();
    db.run('DELETE FROM sessions WHERE expires<?', Date.now());
    db.insert('sessions', { token_hash: sha(t), user_id: id, expires: Date.now() + DAYS * 864e5 });
    req.user ??= { id }; // so that signing in is in the change log
    res.cookie('sid', t, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: DAYS * 864e5 });
  };

  app.get('/setup', (req, res) => {
    if (!app.locals.needsSetup()) return res.redirect('/');
    res.page(t('First-time setup'), html`<form method="post" class="card"><h1>${t('First-time setup')}</h1>
      <div class="grid">${field(t('Setup code'), input('code', '', { required: true, dir: 'ltr', autocomplete: 'off' }), t('Shown in the server log'))}${companyFields(req.s)}
      ${field(t('Admin name'), input('admin', '', { required: true }))}
      ${field(t('Username'), input('username', '', { required: true, dir: 'ltr', autocomplete: 'username' }))}
      ${field(t('Password'), input('password', '', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }), t('At least 8 characters'))}</div>
      <button class="btn">${t('Save and start')}</button></form>`);
  });
  app.post('/setup', async (req, res) => {
    const key = req.ip + '|setup';
    throttle(key);
    if (str(req.body.code, t('Setup code')) !== app.locals.setupCode) { failed(key); throw new UserError(t('The setup code is not correct'), 403); }
    const pass = await hashPassword(req.body.password);
    const id = db.tx(() => {
      if (!app.locals.needsSetup()) throw new UserError(t('Setup has already been done'), 403);
      saveCompany(db, req.body);
      return db.insert('users', { username: str(req.body.username, t('Username'), { max: 50 }), name: str(req.body.admin, t('Admin name')), role: 'admin', pass });
    });
    signIn(req, res, id);
    res.redirect('/');
  });

  const loginPage = (res, error, username = '') => res.page(t('Sign in to your account'), html`<form method="post" action="/login" class="card narrow"><h1>${t('Sign in to your account')}</h1>
    ${error && html`<p class="error" role="alert">${error}</p>`}
    ${field(t('Username'), input('username', username, { required: true, dir: 'ltr', autocomplete: 'username' }))}
    ${field(t('Password'), input('password', '', { type: 'password', required: true, autocomplete: 'current-password' }))}
    <button class="btn">${t('Sign in')}</button></form>`);
  app.get('/login', (req, res) => req.user || app.locals.needsSetup() ? res.redirect(req.user ? '/' : '/setup') : loginPage(res));
  app.post('/login', async (req, res) => {
    const name = str(req.body.username, t('Username')), key = `${req.ip}|${name.toLowerCase()}`;
    throttle(key);
    const u = db.get('SELECT id,pass FROM users WHERE username=? AND active=1', name);
    const ok = await verify(req.body.password, u?.pass ?? DUMMY);
    if (!u || !ok) { failed(key); res.status(401); return loginPage(res, t('Incorrect username or password'), name); }
    fails.delete(key);
    signIn(req, res, u.id);
    res.redirect('/');
  });
  app.post('/logout', (req, res) => {
    const t = readCookie(req);
    if (t) db.run('DELETE FROM sessions WHERE token_hash=?', sha(t));
    res.clearCookie('sid').redirect('/login');
  });
  app.get('/password', (req, res) => req.user ? res.page(t('Password'), html`<form method="post" class="card narrow"><h1>${t('Change password')}</h1>
    ${field(t('Current password'), input('old', '', { type: 'password', required: true, autocomplete: 'current-password' }))}
    ${field(t('New password'), input('password', '', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }), t('At least 8 characters'))}
    <button class="btn">${t('Save')}</button></form>`) : res.redirect('/login'));
  app.post('/password', async (req, res) => {
    if (!req.user) return res.redirect('/login');
    const key = `${req.ip}|pw${req.user.id}`;
    throttle(key);
    const { pass } = db.get('SELECT pass FROM users WHERE id=?', req.user.id);
    if (!await verify(req.body.old, pass)) { failed(key); throw new UserError(t('The current password is not correct')); }
    db.update('users', req.user.id, { pass: await hashPassword(req.body.password) });
    db.run('DELETE FROM sessions WHERE user_id=?', req.user.id);
    signIn(req, res, req.user.id);
    res.redirect('/');
  });
}
