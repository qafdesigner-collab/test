import { t } from '../public/i18n.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { UserError, html, str, num, date, oneOf, toMills, METHODS, EXPENSES, ROLES, can } from './util.js';
import { TYPES, MARGIN } from '../public/calc.js';
import { spawn } from 'node:child_process';
import { MAX_MB } from './files.js';
import { need, hashPassword, companyFields, saveCompany } from './auth.js';
import { options, field, input, numInput, select, table, post, money, cash, n } from './layout.js';
import { receivables, payables } from './parties.js';

// Profit for a period. Cost of materials is what was issued or lost, not what was bought.
export function report(db, from, to) {
  const v = (sql, ...p) => db.get(sql, ...p).v;
  const sum = col => v(`SELECT COALESCE(SUM(${col}),0) v FROM invoices WHERE date BETWEEN ? AND ?`, from, to)
    - v(`SELECT COALESCE(SUM(${col}),0) v FROM invoices WHERE void_date BETWEEN ? AND ?`, from, to);
  const sales = sum('net'), vat = sum('vat');
  const materials = -v("SELECT COALESCE(SUM(value),0) v FROM moves WHERE kind IN ('use','adjust') AND date BETWEEN ? AND ?", from, to);
  const byCat = db.all('SELECT category, SUM(amount) amount FROM expenses WHERE voided=0 AND date BETWEEN ? AND ? GROUP BY category ORDER BY 2 DESC', from, to);
  const expenses = byCat.reduce((sum, e) => sum + e.amount, 0);
  const flow = d => v('SELECT COALESCE(SUM(amount),0) v FROM payments WHERE voided=0 AND direction=? AND date BETWEEN ? AND ?', d, from, to);
  const cashIn = flow('in'), cashOut = flow('out') + expenses;
  return { sales, vat, materials, byCat, expenses, profit: sales - materials - expenses, cashIn, cashOut };
}

const STAFF = Object.fromEntries(Object.entries(ROLES).filter(([k]) => k !== 'customer'));

export function adminRoutes(app, db) {
  const office = need('billing'), admin = need('settings');

  app.get('/expenses', office, (req, res) => {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month) ? req.query.month : req.today.slice(0, 7);
    const rows = db.all("SELECT * FROM expenses WHERE substr(date,1,7)=? ORDER BY date DESC, id DESC", month);
    res.page(t('Expenses'), html`<div class="head"><h1>${t('Expenses')}</h1><dl class="facts"><div><dt>${t('Month total')}</dt><dd>${cash(req, rows.reduce((sum, e) => sum + (e.voided ? 0 : e.amount), 0))}</dd></div></dl></div>
      <section class="card"><h2>${t('New expense')}</h2><form method="post" class="row">${field(t('Type'), select('category', EXPENSES.map(c => [c, t(c)])))}${field(t('Amount'), numInput('amount', '', { required: true }), req.s.currency)}
      ${field(t('Method'), select('method', METHODS.map(m => [m, t(m)])))}${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${field(t('Note'), input('note'))}<button class="btn">${t('Save')}</button></form>
      <p class="sub">${t('Record material purchases on the Stock page, not here.')}</p></section>
      <form class="filter">${input('month', month, { type: 'month', 'aria-label': t('Month') })}<button class="btn ghost">${t('Show')}</button></form>
      ${table([t('Date'), t('Type'), t('Amount'), t('Method'), t('Note'), ''], rows.map(e => html`<tr class="${e.voided ? 'void' : ''}"><td>${n(e.date)}</td><td>${t(e.category)}</td><td>${money(req, e.amount)}</td><td>${t(e.method)}</td><td>${e.note}</td>
      <td>${e.voided ? t('Cancelled') : can(req.user, 'void') && post(`/expenses/${e.id}/void`, t('Void'), { cls: 'link danger', confirm: t('Void this expense?') })}</td></tr>`), t('No expenses this month'))}`);
  });
  app.post('/expenses', office, (req, res) => {
    const b = req.body, amount = toMills(num(b.amount, t('Amount')), req.s.dec);
    if (amount <= 0) throw new UserError(t('The amount must be more than zero'));
    db.insert('expenses', { date: date(b.date, t('Date')), category: oneOf(b.category, EXPENSES, t('Type')), amount, method: oneOf(b.method, METHODS, t('Method')), note: str(b.note, t('Note'), { required: false }), user_id: req.user.id });
    res.redirect('/expenses');
  });
  app.post('/expenses/:id/void', need('void'), (req, res) => { db.run('UPDATE expenses SET voided=1 WHERE id=?', req.params.id); res.redirect('/expenses'); });

  app.get('/reports', need('reports'), (req, res) => {
    const from = req.query.from ? date(req.query.from, t('From')) : req.today.slice(0, 8) + '01', to = req.query.to ? date(req.query.to, t('To')) : req.today;
    const r = report(db, from, to), line = (l, v, c = '') => html`<div class="${c}"><dt>${l}</dt><dd>${money(req, v)}</dd></div>`;
    res.page(t('Reports'), html`<h1>${t('Reports')}</h1><form class="filter">${field(t('From'), input('from', from, { type: 'date' }))}${field(t('To'), input('to', to, { type: 'date' }))}<button class="btn ghost">${t('Show')}</button></form>
      <div class="cols"><section class="card"><h2>${t('Profit and loss')}</h2><dl class="totals wide">${line(t('Sales before VAT'), r.sales)}${line(t('Materials issued'), -r.materials)}${r.byCat.map(e => line(t(e.category), -e.amount))}
      <div class="grand"><dt>${r.profit < 0 ? t('Net loss') : t('Net profit')}</dt><dd>${cash(req, r.profit)}</dd></div></dl><p class="sub">${t('Sales count when the invoice is issued. Materials count when they are issued from stock.')}</p></section>
      <section class="card"><h2>${t('Cash flow')}</h2><dl class="totals wide">${line(t('Received'), r.cashIn)}${line(t('Paid to suppliers, expenses and refunds'), -r.cashOut)}<div class="grand"><dt>${t('Net')}</dt><dd>${cash(req, r.cashIn - r.cashOut)}</dd></div></dl></section>
      <section class="card"><h2>${t('Balances today')}</h2><dl class="totals wide">${line(t('Owed by customers'), receivables(db))}${line(t('Owed to suppliers'), payables(db))}</dl></section>
      <section class="card"><h2>${t('Sales VAT for the period')}</h2><dl class="totals wide">${line(t('VAT charged'), r.vat)}</dl></section></div>`);
  });

  const rateKeys = [...Object.entries(TYPES).flatMap(([type, T]) => T.fields.filter(f => f.rate).map(f => [`rate_${type}_${f.k}`, f, type])), ['rate_all_margin', MARGIN, null]];
  app.get('/settings', admin, (req, res) => res.page(t('Settings'), html`<h1>${t('Settings')}</h1>
    <form method="post" class="card"><h2>${t('Press details')}</h2><div class="grid">${companyFields(req.s)}</div><button class="btn">${t('Save')}</button></form>
    <form method="post" action="/settings/rates" class="card"><h2>${t('Default cost rates')}</h2><p class="sub">${t('Filled in automatically when you add an item. You can change them on each item.')}</p>
    ${[null, ...Object.keys(TYPES)].map(type => { const f = rateKeys.filter(k => k[2] === type); return f.length > 0 && html`<h3>${type ? t(TYPES[type].label) : t('General')}</h3><div class="grid">${f.map(([k, x]) => field(t(x.label), numInput(k, req.s[k]), x.unit ? t(x.unit) : req.s.currency))}</div>`; })}<button class="btn">${t('Save rates')}</button></form>
    <section class="card"><h2>${t('Users')}</h2>${table([t('Name'), t('Username'), t('Role'), t('Status'), ''], db.all('SELECT * FROM users ORDER BY id').map(u => html`<tr><td>${u.name}</td><td>${n(u.username)}</td><td>${t(ROLES[u.role])}</td><td>${u.active ? t('Active') : t('Disabled')}</td>
      <td class="acts">${u.id !== req.user.id && html`<a href="/users/${u.id}">${t('Edit')}</a> ${post(`/users/${u.id}/toggle`, u.active ? t('Disable') : t('Enable'))}`}</td></tr>`))}
      <h3>${t('New user')}</h3><form method="post" action="/users" class="row">${userFields({})}<button class="btn">${t('Add')}</button></form>
      <p class="sub">${t('Designers and salesmen see only their own jobs. Production, designers and die makers never see prices. Customer logins are created on the customer\'s page.')}</p></section>
    <form method="post" action="/settings/uploads" class="card"><h2>${t('Uploads')}</h2><div class="row">${field(t('Largest mockup or die line'), numInput('mockup_mb', req.s.mockup_mb ?? 100, { required: true }), t('MB, up to {0}', MAX_MB))}<button class="btn ghost">${t('Save')}</button></div></form>
    <section class="card"><h2>${t('Backup')}</h2><p>${t('Download a full copy of your data and uploaded files, and keep it somewhere safe.')}</p><a class="btn ghost" href="/backup">${t('Download backup')}</a></section>`));
  const readStaff = req => ({ name: str(req.body.name, t('Name')), role: oneOf(req.body.role, Object.keys(STAFF), t('Role')), commission: num(req.body.commission, t('Commission'), { max: 100, empty: 0 }), target: toMills(num(req.body.target, t('Monthly target'), { empty: 0 }), req.s.dec) });
  const userFields = u => html`${field(t('Name'), input('name', u.name, { required: true }))}${!u.id && field(t('Username'), input('username', '', { required: true, dir: 'ltr', autocomplete: 'off' }))}
    ${field(t('Password'), input('password', '', { type: 'password', required: !u.id, minlength: 8, autocomplete: 'new-password' }), u.id ? t('Leave empty to keep the current one') : t('At least 8 characters'))}${u.role !== 'customer' && html`${field(t('Role'), select('role', options(STAFF), u.role ?? 'production'))}${field(t('Commission'), numInput('commission', u.commission ?? 0), t('% of sales, salesmen only'))}${field(t('Monthly target'), numInput('target', (u.target ?? 0) / 1000), t('Salesmen only'))}`}`;
  app.post('/settings', admin, (req, res) => { db.tx(() => saveCompany(db, req.body)); res.redirect('/settings'); });
  app.post('/settings/rates', admin, (req, res) => {
    db.tx(() => { for (const [k, f] of rateKeys) db.set(k, num(req.body[k], t(f.label), { empty: '' })); });
    res.redirect('/settings');
  });
  app.post('/settings/uploads', admin, (req, res) => { db.set('mockup_mb', Math.floor(num(req.body.mockup_mb, t('Largest mockup or die line'), { min: 1, max: MAX_MB }))); res.redirect('/settings'); });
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
