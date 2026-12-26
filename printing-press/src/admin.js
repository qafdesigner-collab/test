import { t } from '../public/i18n.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { UserError, html, str, num, oneOf, toMills, ROLES, CAPS, DEFAULT_CAPS, capsOf, can } from './util.js';
import { TYPES, MARGIN } from '../public/calc.js';
import { spawn } from 'node:child_process';
import { changes } from './db.js';
import { MAX_MB } from './files.js';
import { need, hashPassword, companyFields, saveCompany } from './auth.js';
import { options, field, input, numInput, select, area, table, post, n, tabs } from './layout.js';
import { rateOn, setRate } from './books.js';

export { report } from './ledger.js';

const STAFF = Object.fromEntries(Object.entries(ROLES).filter(([k]) => k !== 'customer'));

export function adminRoutes(app, db) {
  const admin = need('settings');

  const rateKeys = [...Object.entries(TYPES).flatMap(([type, T]) => T.fields.filter(f => f.rate).map(f => [`rate_${type}_${f.k}`, f, type])), ['rate_all_margin', MARGIN, null]];
  app.get('/settings', admin, (req, res) => res.page(t('Settings'), html`<h1>${t('Settings')}</h1>
    ${tabs([['press', t('Press details')], ['users', t('Users')], ['rates', t('Quotation defaults')], ['stock', t('Stock')], ['files', t('Uploads')], ['backup', t('Backup')]])}
    <form method="post" class="card" data-tab="press"><h2>${t('Press details')}</h2><div class="grid">${companyFields(req.s)}</div><button class="btn">${t('Save')}</button></form>
    <form method="post" action="/settings/rates" class="card" data-tab="rates"><h2>${t('Default cost rates')}</h2><p class="sub">${t('Filled in automatically when you add an item. You can change them on each item.')}</p>
    ${[null, ...Object.keys(TYPES)].map(type => { const f = rateKeys.filter(k => k[2] === type); return f.length > 0 && html`<h3>${type ? t(TYPES[type].label) : t('General')}</h3><div class="grid">${f.map(([k, x]) => field(t(x.label), numInput(k, req.s[k]), x.unit ? t(x.unit) : req.s.currency))}</div>`; })}
      <h3>${t('Product templates')}</h3><div class="grid">${field(t('Profit is given as'), select('price_how', [['markup', t('% on top of cost')], ['margin', t('% of the price')]], req.s.price_how))}${field(t('Overhead added to the cost'), numInput('overhead', req.s.overhead), '%')}${field(t('Smallest profit margin without approval'), numInput('min_margin', req.s.min_margin), t('% of the price'))}</div><h3>${t('Quotations')}</h3><div class="grid">${field(t('Quotations stay valid for'), numInput('quote_days', req.s.quote_days ?? 30), t('days. 0 means no end'))}${field(t('Terms printed under every quotation'), area('quote_terms', req.s.quote_terms))}</div><button class="btn">${t('Save rates')}</button></form>
    <section class="card" data-tab="users"><h2>${t('Users')}</h2>${table([t('Name'), t('Username'), t('Role'), t('Status'), ''], db.all('SELECT * FROM users ORDER BY id').map(u => html`<tr><td>${u.name}</td><td>${n(u.username)}</td><td>${t(ROLES[u.role])}</td><td>${u.active ? t('Active') : t('Disabled')}</td>
      <td class="acts">${u.id !== req.user.id && html`<a href="/users/${u.id}">${t('Edit')}</a> ${post(`/users/${u.id}/toggle`, u.active ? t('Disable') : t('Enable'))}`}</td></tr>`))}
      <h3>${t('New user')}</h3><form method="post" action="/users" class="row">${userFields({})}<button class="btn">${t('Add')}</button></form>
      <p class="sub">${t('Designers and salesmen see only their own jobs. Production, designers and die makers never see prices. Customer logins are created on the customer\'s page.')} <a href="/permissions">${t('Change what each role can do')}</a></p></section>
    <form method="post" action="/settings/stock" class="card" data-tab="stock"><h2>${t('Stock')}</h2><label class="tick"><input type="checkbox" name="auto_reserve" value="1" ${req.s.auto_reserve === '1' && html`checked`}> ${t('When a job starts, reserve its materials at once')}</label><p class="sub">${t('Only what is free is reserved. The rest shows as missing on the job.')}</p><button class="btn ghost">${t('Save')}</button></form>
    <form method="post" action="/settings/uploads" class="card" data-tab="files"><h2>${t('Uploads')}</h2><div class="row">${field(t('Largest mockup or die line'), numInput('mockup_mb', req.s.mockup_mb ?? 100, { required: true }), t('MB, up to {0}', MAX_MB))}<button class="btn ghost">${t('Save')}</button></div></form>
    <section class="card" data-tab="backup"><h2>${t('Backup')}</h2><p>${t('Download a full copy of your data and uploaded files, and keep it somewhere safe.')}</p><a class="btn ghost" href="/backup">${t('Download backup')}</a></section>`));
  const pick = (table, v, l) => { if (!v) return null; const x = db.get(`SELECT id FROM ${table} WHERE id=?`, Number(v)); if (!x) throw new UserError(t('Choose “{0}”', l)); return x.id; };
  const lists = (table, id) => db.all(`SELECT id, name FROM ${table} WHERE active=1 OR id=? ORDER BY id`, id ?? 0).map(x => [x.id, t(x.name)]);
  const readStaff = req => ({ branch_id: pick('branches', req.body.branch_id, t('Branch')), department_id: pick('departments', req.body.department_id, t('Department')), name: str(req.body.name, t('Name')), role: oneOf(req.body.role, Object.keys(STAFF), t('Role')), commission: num(req.body.commission, t('Commission'), { max: 100, empty: 0 }), target: toMills(num(req.body.target, t('Monthly target'), { empty: 0 }), req.s.dec) });
  const userFields = u => html`${field(t('Name'), input('name', u.name, { required: true }))}${!u.id && field(t('Username'), input('username', '', { required: true, dir: 'ltr', autocomplete: 'off' }))}
    ${field(t('Password'), input('password', '', { type: 'password', required: !u.id, minlength: 8, autocomplete: 'new-password' }), u.id ? t('Leave empty to keep the current one') : t('At least 8 characters'))}${u.role !== 'customer' && html`${field(t('Role'), select('role', options(STAFF), u.role ?? 'production'))}${field(t('Department'), select('department_id', [['', t('Not set')], ...lists('departments', u.department_id)], u.department_id))}${field(t('Branch'), select('branch_id', [['', t('All branches')], ...lists('branches', u.branch_id)], u.branch_id))}${field(t('Commission'), numInput('commission', u.commission ?? 0), t('% of sales, salesmen only'))}${field(t('Monthly target'), numInput('target', (u.target ?? 0) / 1000), t('Salesmen only'))}`}`;
  app.post('/settings', admin, (req, res) => { db.tx(() => {
    saveCompany(db, req.body); const rate = Number(db.settings().vat);
    if (rate !== (rateOn(db, req.today) ?? Number(req.s.vat))) setRate(db, req.today, rate, '', req.user.id); // a new rate counts from today
  }); res.redirect('/settings'); });
  app.post('/settings/rates', admin, (req, res) => {
    db.tx(() => { for (const [k, f] of rateKeys) db.set(k, num(req.body[k], t(f.label), { empty: '' }));
      if (req.body.quote_days !== undefined) { db.set('quote_days', num(req.body.quote_days, t('Quotations stay valid for'), { max: 365, empty: 30 })); db.set('quote_terms', str(req.body.quote_terms, t('Terms printed under every quotation'), { required: false, max: 3000 })); }
      db.set('price_how', oneOf(req.body.price_how || 'markup', ['markup', 'margin'], t('Profit is given as')));
      db.set('overhead', num(req.body.overhead, t('Overhead added to the cost'), { max: 500, empty: '' }));
      db.set('min_margin', num(req.body.min_margin, t('Smallest profit margin without approval'), { max: 99, empty: '' })); });
    res.redirect('/settings');
  });
  app.post('/settings/stock', admin, (req, res) => { db.set('auto_reserve', req.body.auto_reserve === '1' ? '1' : '0'); res.redirect('/settings'); });
  app.post('/settings/uploads', admin, (req, res) => { db.set('mockup_mb', Math.floor(num(req.body.mockup_mb, t('Largest mockup or die line'), { min: 1, max: MAX_MB }))); res.redirect('/settings'); });
  // ---- permissions ----
  const editable = Object.keys(STAFF).filter(r => r !== 'admin');
  app.get('/permissions', admin, (req, res) => {
    const role = editable.includes(req.query.role) ? req.query.role : editable[0], has = capsOf(db, role), changed = db.get('SELECT 1 FROM role_caps WHERE role=?', role);
    res.page(t('Permissions'), html`<h1>${t('Permissions')}</h1><p class="sub">${t('Choose a role, then tick what it can do. Changes apply at once to everyone with that role. The admin can always do everything.')}</p>
      <div class="pills">${editable.map(r => html`<a href="?role=${r}" ${r === role && html`aria-current="true"`}>${t(ROLES[r])}</a>`)}</div>
      <form method="post" class="card"><h2>${t(ROLES[role])}</h2><input type="hidden" name="role" value="${role}"><div class="checks">${Object.entries(CAPS).map(([k, l]) => html`<label><input type="checkbox" name="${k}" value="1" ${has.includes(k) && html`checked`}> ${t(l)}</label>`)}</div><button class="btn">${t('Save')}</button></form>
      ${changed && post('/permissions/reset', t('Back to the standard permissions'), { cls: 'btn ghost', fields: { role }, confirm: t('Put this role back to its standard permissions?') })}`);
  });
  const setCaps = (role, caps) => {
    const old = capsOf(db, role).join(' ');
    if (caps == null) db.run('DELETE FROM role_caps WHERE role=?', role); else db.run('INSERT INTO role_caps VALUES(?,?) ON CONFLICT(role) DO UPDATE SET caps=excluded.caps', role, caps);
    changes.getStore()?.push({ table: 'permissions', id: role, diff: { can: [old, caps ?? DEFAULT_CAPS[role]] } });
  };
  app.post('/permissions', admin, (req, res) => { const role = oneOf(req.body.role, editable, t('Role')); setCaps(role, Object.keys(CAPS).filter(k => req.body[k]).join(' ')); res.redirect(`/permissions?role=${role}`); });
  app.post('/permissions/reset', admin, (req, res) => { const role = oneOf(req.body.role, editable, t('Role')); setCaps(role, null); res.redirect(`/permissions?role=${role}`); });

  app.post('/users', admin, async (req, res) => {
    const b = req.body, username = str(b.username, t('Username'), { max: 50 }), pass = await hashPassword(b.password);
    if (db.get('SELECT 1 FROM users WHERE username=?', username)) throw new UserError(t('That username is already taken'));
    db.insert('users', { username, ...readStaff(req), pass });
    res.redirect('/settings');
  });
  // Admins cannot change their own role or disable themselves, so at least one admin always remains.
  const other = req => {
    const u = db.get('SELECT * FROM users WHERE id=?', req.params.id);
    if (!u || u.id === req.user.id) throw new UserError(t('This user cannot be changed here'));
    return u;
  };
  app.get('/users/:id', admin, (req, res) => { const u = other(req); res.page(u.name, html`<h1>${t('Edit')} ${u.name}</h1><form method="post" class="card narrow">${userFields(u)}<button class="btn">${t('Save')}</button></form>`); });
  app.post('/users/:id', admin, async (req, res) => {
    const u = other(req), row = u.role === 'customer' ? { name: str(req.body.name, t('Name')) } : readStaff(req);
    if (req.body.password) row.pass = await hashPassword(req.body.password);
    db.update('users', u.id, row);
    if (row.pass) db.run('DELETE FROM sessions WHERE user_id=?', u.id);
    res.redirect('/settings');
  });
  app.post('/users/:id/toggle', admin, (req, res) => {
    const u = other(req);
    db.update('users', u.id, { active: u.active ? 0 : 1 });
    db.run('DELETE FROM sessions WHERE user_id=?', u.id);
    res.redirect('/settings');
  });
  // One tar with the database (press.db) and the files directory. Uploads are already compressed, so it is not gzipped.
  app.get('/backup', admin, (req, res) => {
    const dir = mkdtempSync(join(tmpdir(), 'press-')), files = resolve(app.locals.filesDir);
    db.run('VACUUM INTO ?', join(dir, 'press.db'));
    const tar = spawn('tar', ['-cf', '-', '-C', dir, 'press.db', '-C', dirname(files), basename(files)], { stdio: ['ignore', 'pipe', 'inherit'] });
    const done = () => rmSync(dir, { recursive: true, force: true });
    tar.on('error', e => { console.error(e); done(); res.destroy(); });
    // An incomplete backup must not look like a finished download.
    tar.on('close', code => { done(); if (code) res.destroy(); else res.end(); });
    res.on('close', () => tar.kill());
    res.attachment(`press-${req.today}.tar`);
    tar.stdout.pipe(res, { end: false });
  });
}
