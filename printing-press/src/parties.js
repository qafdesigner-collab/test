import { t, LANGS } from '../public/i18n.js';
import { UserError, html, str, num, date, oneOf, toMills, MOVES, can, jobScope } from './util.js';
import { need, hashPassword } from './auth.js';
import { designsOf, gallery, newDesignForm } from './designs.js';
import { logoOf, logoImg, uploadForm } from './files.js';
import { MASTERS, masterFields, readMaster, csvTools, historyOf } from './masters.js';
import { EMIRATES } from './einvoice.js';
import { crmPanel } from './crm.js';
import { settle } from './settle.js';
import { partyMessages } from './messages.js';
import { options, field, input, numInput, select, area, table, post, money, cash, badge, n, orderNo, tabs } from './layout.js';

// Customer balance: what the customer owes us. Supplier balance: what we owe the supplier.
const BALANCE = {
  customer: `p.opening + (SELECT COALESCE(SUM(total),0) FROM invoices WHERE customer_id=p.id AND void_date IS NULL) - (SELECT COALESCE(SUM(total),0) FROM credit_notes WHERE customer_id=p.id)
    - (SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END),0) FROM payments WHERE party_id=p.id AND voided=0)`,
  supplier: `p.opening + (SELECT COALESCE(SUM(payable+vat),0) FROM moves WHERE supplier_id=p.id) + (SELECT COALESCE(SUM(vat+CASE WHEN outwork_id IS NULL THEN 0 ELSE amount END),0) FROM bills WHERE supplier_id=p.id AND void_at IS NULL)
    - (SELECT COALESCE(SUM(CASE direction WHEN 'out' THEN amount ELSE -amount END),0) FROM payments WHERE party_id=p.id AND voided=0)`,
};
// Customers in credit (advances) must not hide what others owe, so only positive balances are summed.
export const receivables = db => db.get(`SELECT COALESCE(SUM(b),0) v FROM (SELECT ${BALANCE.customer} b FROM parties p WHERE kind='customer') WHERE b>0`).v;
export const owingCustomers = db => db.all(`SELECT id FROM (SELECT p.id, ${BALANCE.customer} b FROM parties p WHERE kind='customer') WHERE b>0`).map(r => r.id);
export const payables = db => db.get(`SELECT COALESCE(SUM(b),0) v FROM (SELECT ${BALANCE.supplier} b FROM parties p WHERE kind='supplier') WHERE b>0`).v;

export const balanceOf = (db, id) => db.get(`SELECT ${BALANCE.customer} b FROM parties p WHERE id=?`, id).b;

export function ledger(db, p) {
  const cust = p.kind === 'customer', rows = [];
  if (p.opening) rows.push({ date: p.created, text: t('Opening balance'), amount: p.opening });
  if (cust) for (const v of db.all('SELECT * FROM invoices WHERE customer_id=?', p.id)) {
    rows.push({ date: v.date, text: t('Invoice {0}', v.no), href: `/invoices/${v.id}`, amount: v.total });
    if (v.void_date) rows.push({ date: v.void_date, text: t('Credit note CN-{0}', v.no), amount: -v.total });
    for (const c of db.all('SELECT * FROM credit_notes WHERE invoice_id=?', v.id)) rows.push({ date: c.date, text: t('Credit note CN-{0}', `${v.no}-${c.no}`), href: `/credit-notes/${c.id}`, amount: -c.total });
  } else {
    for (const m of db.all('SELECT m.*, x.name, l.po_id FROM moves m JOIN materials x ON x.id=m.material_id LEFT JOIN stock_orders l ON l.id=m.line_id WHERE m.supplier_id=? AND (payable<>0 OR m.vat<>0)', p.id))
      rows.push({ date: m.date, text: `${m.kind === 'bill' || m.kind === 'sendback' ? t(MOVES[m.kind]) : m.reversal_of ? t('Purchase reversal') : t('Purchase')} ${m.name}`, href: m.po_id ? `/purchasing/${m.po_id}` : `/stock/${m.material_id}`, amount: m.payable + m.vat });
    for (const b of db.all('SELECT b.*, w.what FROM bills b LEFT JOIN outwork w ON w.id=b.outwork_id WHERE b.supplier_id=? AND (b.outwork_id IS NOT NULL OR b.vat<>0)', p.id)) {
      const row = { date: b.date, text: b.outwork_id ? `${t('Outside work')} ${b.what} (${b.no})` : t('VAT on invoice {0}', b.no), href: b.outwork_id ? `/outwork/${b.outwork_id}` : `/purchasing/${b.po_id}`, amount: b.vat + (b.outwork_id ? b.amount : 0) };
      rows.push(row); if (b.void_at) rows.push({ ...row, date: b.void_at.slice(0, 10), text: `${t('Cancelled')}: ${row.text}`, amount: -row.amount });
    }
  }
  for (const y of db.all('SELECT * FROM payments WHERE party_id=?', p.id)) {
    const settles = (y.direction === 'in') === cust, row = { date: y.date, href: `/payments/${y.id}`, text: `${settles ? t('Payment') : t('Refund')} ${t(y.method)}${y.note ? ` (${y.note})` : ''}`, amount: settles ? -y.amount : y.amount };
    rows.push(row); if (y.voided) rows.push({ ...row, date: y.void_date ?? y.date, text: `${t('Cancelled')}: ${row.text}`, amount: -row.amount });
  }
  rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  let bal = 0;
  for (const r of rows) r.balance = bal += r.amount;
  return rows;
}

// The printed statement of a customer or supplier.
export function statementPage(db, req, res, p, back) {
  const from = req.query.from ? date(req.query.from, t('From')) : '', to = req.query.to ? date(req.query.to, t('To')) : req.today, all = ledger(db, p).filter(r => r.date <= to), before = all.filter(r => from && r.date < from), rows = all.slice(before.length), end = all.at(-1)?.balance ?? 0;
  res.page(t('Account statement'), html`<div class="tools"><button class="btn" data-print>${t('Print or save PDF')}</button> <a href="${back}">${t('Back')}</a><form class="filter">${field(t('From'), input('from', from, { type: 'date' }))}${field(t('To'), input('to', to, { type: 'date' }))}<button class="btn ghost">${t('Show')}</button></form></div>
    <article class="paper"><header><div><h2>${req.s.name}</h2><p>${req.s.address}</p><p>${n(req.s.phone ?? '')}</p>${req.s.tax_no && html`<p>${t('TRN:')} ${n(req.s.tax_no)}</p>`}</div><div><h1>${t('Account statement')}</h1><p>${from && html`${n(from)} – `}${n(to)}</p></div></header><i class="bar"></i><p class="to">${t('To:')} <b>${p.name}</b>${p.address && html`<br>${p.address}`}</p>
    <table><thead><tr><th>${t('Date')}</th><th>${t('Details')}</th><th>${t('Amount')}</th><th>${t('Balance')}</th></tr></thead><tbody>${before.length > 0 && html`<tr><td>${n(from)}</td><td>${t('Balance before')}</td><td></td><td>${money(req, before.at(-1).balance)}</td></tr>`}${rows.map(r => html`<tr><td>${n(r.date)}</td><td>${r.text}</td><td>${money(req, r.amount)}</td><td>${money(req, r.balance)}</td></tr>`)}</tbody></table>
    <dl class="totals"><div class="grand"><dt>${p.kind === 'customer' ? t('You owe us') : t('We owe you')}</dt><dd>${cash(req, end)}</dd></div></dl></article>`, { print: true });
}

export function partyRoutes(app, db) {
  const openList = (req, p) => {
    const st = settle(db, p.id), open = st.invoices.filter(v => v.open > 0), kept = [...st.deposits.values()].reduce((a, v) => a + v, 0) + st.unused;
    return html`${open.length > 0 && html`<h3>${t('Invoices not paid yet')}</h3>${table([t('No.'), t('Date'), t('Payment due'), t('Remaining'), ''], open.map(v => html`<tr><td><a href="/invoices/${v.id}">${n(v.no)}</a></td><td>${n(v.date)}</td><td class="${v.due < req.today ? 'late' : ''}">${n(v.due)}</td><td>${money(req, v.open)}</td><td><a class="btn small ghost" href="/payments/new?invoice=${v.id}">${t('Record a payment')}</a></td></tr>`))}`}
      ${kept > 0 && html`<p>${t('Paid in advance')}: <b>${cash(req, kept)}</b></p>`}`;
  };
  const EXTRA = ['type', 'email', 'credit_limit', 'credit_days', 'salesman_id', 'profit', 'services', 'lead_days'];
  const form = (req, p, action) => html`<form method="post" action="${action}" class="card" ${p.id ? html`data-tab="details"` : html`id="add"`}><h2>${p.id ? t('Edit details') : t('Add new')}</h2><div class="grid">
    ${field(t('Name'), input('name', p.name, { required: true }))}${field(t('Phone'), input('phone', p.phone, { dir: 'ltr', type: 'tel' }))}
    ${field(t('Address'), input('address', p.address), t('Street and building'))}${field(t('City'), input('city', p.city))}${field(t('Emirate'), select('emirate', [['', t('Not set')], ...options(EMIRATES)], p.emirate))}${field(t('Tax registration number (TRN)'), input('tax_no', p.tax_no, { dir: 'ltr' }))}
    ${masterFields(db, req, MASTERS[`${p.kind}s`], p, EXTRA)}
    ${!p.id && can(req.user, 'billing') && field(t('Previous balance'), numInput('opening'), p.kind === 'customer' ? t('Owed to you before this system') : t('Owed to them before this system'))}
    ${field(t('Notes'), area('notes', p.notes))}</div>${p.kind === 'customer' && html`<input type="hidden" name="kind_customer" value="1"><label class="tick"><input type="checkbox" name="blind" value="1" ${p.blind === 1 && html`checked`}> ${t('Trade customer: deliver without our name')}</label><h3>${t('Automatic messages')}</h3><p class="sub">${t('Tick only what the customer has agreed to.')}</p><label class="tick"><input type="checkbox" name="msg_email" value="1" ${p.msg_email === 1 && html`checked`}> ${t('Email')}</label><label class="tick"><input type="checkbox" name="msg_whatsapp" value="1" ${p.msg_whatsapp === 1 && html`checked`}> ${t('WhatsApp')}</label>${field(t('Language of messages'), select('lang', Object.entries(LANGS), p.lang ?? 'en'))}`}<button class="btn">${t('Save')}</button></form>`;
  const read = b => ({
    name: str(b.name, t('Name')), phone: str(b.phone, t('Phone'), { required: false }), address: str(b.address, t('Address'), { required: false }),
    city: str(b.city, t('City'), { required: false }), emirate: b.emirate ? oneOf(b.emirate, Object.keys(EMIRATES), t('Emirate')) : '',
    tax_no: str(b.tax_no, t('TRN'), { required: false }), ...b.kind_customer ? { blind: b.blind ? 1 : 0, msg_email: b.msg_email ? 1 : 0, msg_whatsapp: b.msg_whatsapp ? 1 : 0, lang: b.lang === 'ar' ? 'ar' : 'en' } : {}, notes: str(b.notes, t('Notes'), { required: false, max: 2000 }),
  });

  for (const [kind, base, title, balLabel] of [['customer', '/customers', 'Customers', 'Owes you'], ['supplier', '/suppliers', 'Suppliers', 'You owe']]) {
    const office = need(kind === 'customer' ? 'customers' : 'suppliers'), spec = MASTERS[`${kind}s`];
    const find = id => db.get(`SELECT p.*, ${BALANCE[kind]} balance FROM parties p WHERE id=? AND kind=?`, id, kind) ?? (() => { throw new UserError(t('Record not found'), 404); })();
    app.get(base, office, (req, res) => {
      const q = String(req.query.q ?? '').trim(), off = req.query.off === '1', like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      const rows = db.all(`SELECT p.*, ${BALANCE[kind]} balance FROM parties p WHERE kind=? AND active=? AND (name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\') ORDER BY name`, kind, off ? 0 : 1, like, like);
      res.page(t(title), html`<div class="head"><h1>${t(title)}</h1><a class="btn" href="#add">${t('Add new')}</a></div><form class="filter">${input('q', q, { type: 'search', placeholder: t('Search by name or phone'), 'aria-label': t('Search') })}<button class="btn ghost">${t('Search')}</button><a href="${base}${off ? '' : '?off=1'}">${off ? t('Show active') : t('Show switched off')}</a></form>
        ${table([t('Name'), t('Phone'), ...can(req.user, 'prices') ? [t(balLabel)] : []], rows.map(p => html`<tr><td><a href="${base}/${p.id}">${p.name}</a></td><td>${n(p.phone)}</td>${can(req.user, 'prices') && html`<td>${money(req, p.balance)}</td>`}</tr>`), t('No records'))}
        ${form(req, { kind }, base)}${csvTools(req, `${kind}s`)}`);
    });
    app.post(base, office, (req, res) => {
      const id = db.insert('parties', { kind, ...read(req.body), ...readMaster(db, req, spec, req.body, EXTRA), opening: can(req.user, 'billing') ? toMills(num(req.body.opening, t('Previous balance'), { min: -1e9, empty: 0 }), req.s.dec) : 0, created: req.today });
      res.redirect(`${base}/${id}`);
    });
    app.get(`${base}/:id`, office, (req, res) => {
      const p = find(req.params.id);
      const orders = kind === 'customer' ? db.all(`SELECT * FROM orders o WHERE customer_id=? ${jobScope(req.user)} ORDER BY id DESC LIMIT 20`, p.id) : [];
      const people = db.all('SELECT * FROM contacts WHERE party_id=? ORDER BY name', p.id);
      const places = db.all('SELECT * FROM addresses WHERE party_id=? AND active=1 ORDER BY label', p.id), cust = kind === 'customer', logins = cust && can(req.user, 'logins') ? db.all('SELECT * FROM users WHERE party_id=?', p.id) : [], designs = cust ? designsOf(db, p.id) : [];
      res.page(p.name, html`<div class="head"><div class="profile">${cust && logoImg(logoOf(db, p.id))}<div><h1>${p.name}</h1><p class="sub">${n(p.phone)} ${p.address && html`· ${p.address}`} ${p.city}</p></div></div>${can(req.user, 'prices') && html`<dl class="facts"><div><dt>${t(balLabel)}</dt><dd>${cash(req, p.balance)}</dd></div></dl>`}</div>
        ${cust && can(req.user, 'orders') && html`<div class="actions add"><a class="btn" href="/orders/new?customer=${p.id}">${t('New order')}</a></div>`}
        ${tabs([['work', t('Products and jobs')], ['crm', t('Follow-ups')], ['money', t('Account')], ['details', t('Details')], ['messages', t('Messages')], ['login', t('Customer login')]])}
        ${cust && html`<section class="card" data-tab="work"><h2>${t('Made for this customer')}</h2>${designs.length ? gallery(req, db, designs) : html`<p class="empty">${t('Nothing added yet')}</p>`}${can(req.user, 'mockups') && newDesignForm(p.id)}</section>`}
        ${can(req.user, 'billing') && html`
        <section class="card" data-tab="money"><div class="head"><h2>${t('Account statement')}</h2><div class="actions"><a class="btn" href="/payments/new?party=${p.id}">${t('Record a payment')}</a><a class="btn ghost" href="${base}/${p.id}/statement">${t('Print statement')}</a></div></div>
          ${cust && openList(req, p)}${table([t('Date'), t('Details'), t('Amount'), t('Balance')], ledger(db, p).map(r => html`<tr><td>${n(r.date)}</td><td>${r.href ? html`<a href="${r.href}">${r.text}</a>` : r.text}</td><td>${money(req, r.amount)}</td><td>${money(req, r.balance)}</td></tr>`), t('No transactions'))}</section>`}
        ${orders.length > 0 && html`<section class="card" data-tab="work"><h2>${t('Recent orders')}</h2>${table([t('No.'), t('Job'), t('Status')], orders.map(o => html`<tr><td>${n(orderNo(o.id))}</td><td><a href="/orders/${o.id}">${o.title}</a></td><td>${badge(o.status)}</td></tr>`))}</section>`}
        ${cust && html`<section class="card" data-tab="details"><h2>${t('Logo')}</h2>${uploadForm(req, 'logo', p.id)}<p class="sub">${t('Printed on quotations, invoices and job tickets.')}</p></section>`}
        ${cust && can(req.user, 'crm') && html`<div data-tab="crm">${crmPanel(db, req, { party_id: p.id })}</div>`}
        ${cust && html`<section class="card" data-tab="details"><h2>${t('Delivery addresses')}</h2>${places.length > 0 && html`<ul class="list">${places.map(a => html`<li><b>${a.label}</b> <span>${[a.address, a.city, a.person].filter(Boolean).join(' · ')} ${n(a.phone)}</span> ${post(`${base}/${p.id}/addresses/${a.id}/delete`, t('Delete'), { cls: 'link danger', confirm: t('Remove this address from the list?') })}</li>`)}</ul>`}
          <form method="post" action="${base}/${p.id}/addresses" class="row">${field(t('Name of the place'), input('label', '', { required: true, placeholder: t('Example: Warehouse') }))}${field(t('Address'), input('address', '', { required: true }))}${field(t('City'), input('city'))}${field(t('Who receives'), input('person'))}${field(t('Phone'), input('phone', '', { type: 'tel', dir: 'ltr' }))}<button class="btn ghost">${t('Add')}</button></form></section>`}
        <section class="card" data-tab="details"><h2>${t('Contact people')}</h2>${people.length > 0 && html`<ul class="list">${people.map(c => html`<li><b>${c.name}</b> <span>${[c.job, c.email].filter(Boolean).join(' · ')} ${n(c.phone)}</span> ${post(`${base}/${p.id}/contacts/${c.id}/delete`, t('Delete'), { cls: 'link danger', confirm: t('Delete this contact?') })}</li>`)}</ul>`}
          <form method="post" action="${base}/${p.id}/contacts" class="row">${field(t('Name'), input('name', '', { required: true }))}${field(t('Position'), input('job'))}${field(t('Phone'), input('phone', '', { type: 'tel', dir: 'ltr' }))}${field(t('Email'), input('email', '', { type: 'email', dir: 'ltr' }))}<button class="btn ghost">${t('Add')}</button></form></section>
        ${form(req, p, `${base}/${p.id}`)}
        <div data-tab="details">${post(`${base}/${p.id}/active`, p.active ? t('Switch off') : t('Switch on'), { cls: 'btn ghost', confirm: p.active ? t('Hide this name from new orders and lists? Its history stays.') : undefined })}</div>
        ${cust && html`<div data-tab="messages">${partyMessages(db, req, p)}</div>`}
        <div data-tab="details">${historyOf(db, req, `${base}/${p.id}`)}</div>
        ${cust && can(req.user, 'logins') && html`<section class="card" data-tab="login"><h2>${t('Customer login')}</h2><p class="sub">${t('The customer sees their own jobs, stages, mockups and delivery notes, answers artwork, asks for prices and writes to you. Die lines are never shown.')}</p>
          ${logins.length > 0 && html`<ul class="list">${logins.map(u => html`<li>${n(u.username)} <span>${u.active ? t('Active') : t('Disabled')} · ${u.money ? t('Sees quotations, invoices and the statement') : t('No prices')}</span> ${post(`/customers/${p.id}/logins/${u.id}/money`, u.money ? t('Hide prices') : t('Show prices'), { confirm: u.money ? undefined : t('This person will see the quotations, invoices and statement of the customer. Continue?') })} ${post(`/customers/${p.id}/logins/${u.id}/toggle`, u.active ? t('Disable') : t('Enable'))}</li>`)}</ul>`}
          <form method="post" action="/customers/${p.id}/logins" class="row">${field(t('Username'), input('username', logins[0]?.username, { required: true, dir: 'ltr', autocomplete: 'off' }))}${field(t('Password'), input('password', '', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }), t('At least 8 characters'))}<label class="tick"><input type="checkbox" name="money" value="1"> ${t('May see quotations, invoices and the statement')}</label><button class="btn ghost">${logins.length ? t('Save login') : t('Create login')}</button></form></section>`}`);
    });
    app.get(`${base}/:id/statement`, need('billing'), (req, res) => {
      const p = find(req.params.id); statementPage(db, req, res, p, `${base}/${p.id}#tab-money`);
    });
    app.post(`${base}/:id`, office, (req, res) => { const p = find(req.params.id); db.update('parties', p.id, { ...read(req.body), ...readMaster(db, req, spec, req.body, EXTRA) }); res.redirect(`${base}/${p.id}`); });
    app.post(`${base}/:id/active`, office, (req, res) => { const p = find(req.params.id); db.update('parties', p.id, { active: p.active ? 0 : 1 }); res.redirect(`${base}/${p.id}`); });
    app.post(`${base}/:id/contacts`, office, (req, res) => {
      const p = find(req.params.id), b = req.body, opt = (k, l) => str(b[k], l, { required: false });
      db.insert('contacts', { party_id: p.id, name: str(b.name, t('Name')), job: opt('job', t('Position')), phone: opt('phone', t('Phone')), email: opt('email', t('Email')) });
      res.redirect(`${base}/${p.id}`);
    });
    app.post(`${base}/:id/contacts/:contact/delete`, office, (req, res) => { const p = find(req.params.id); const c = db.get('SELECT id FROM contacts WHERE id=? AND party_id=?', req.params.contact, p.id); if (c) db.remove('contacts', c.id); res.redirect(`${base}/${p.id}`); });
  }

  const custOf = id => db.get("SELECT id FROM parties WHERE id=? AND kind='customer'", id) ?? (() => { throw new UserError(t('Record not found'), 404); })();
  app.post('/customers/:id/addresses', need('customers'), (req, res) => {
    const p = custOf(req.params.id), b = req.body, opt = (k, l) => str(b[k], l, { required: false });
    db.insert('addresses', { party_id: p.id, label: str(b.label, t('Name of the place')), address: str(b.address, t('Address'), { max: 400 }), city: opt('city', t('City')), person: opt('person', t('Who receives')), phone: opt('phone', t('Phone')) });
    res.redirect(`/customers/${p.id}`);
  });
  // Orders may already point to it, so it is hidden and not removed.
  app.post('/customers/:id/addresses/:address/delete', need('customers'), (req, res) => { const p = custOf(req.params.id), a = db.get('SELECT id FROM addresses WHERE id=? AND party_id=?', req.params.address, p.id); if (a) db.update('addresses', a.id, { active: 0 }); res.redirect(`/customers/${p.id}`); });

  // An existing username of the same customer gets the new password; any other existing username is refused.
  app.post('/customers/:id/logins', need('logins'), async (req, res) => {
    const p = db.get("SELECT id, name FROM parties WHERE id=? AND kind='customer'", req.params.id), username = str(req.body.username, t('Username'), { max: 50 });
    if (!p) throw new UserError(t('Record not found'), 404);
    const pass = await hashPassword(req.body.password), u = db.get('SELECT * FROM users WHERE username=?', username);
    if (u && u.party_id !== p.id) throw new UserError(t('That username is already taken'));
    const money = req.body.money === '1' ? 1 : 0;
    if (u) { db.update('users', u.id, { pass, ...money ? { money } : {} }); db.run('DELETE FROM sessions WHERE user_id=?', u.id); } else db.insert('users', { username, name: p.name, role: 'customer', party_id: p.id, pass, money });
    res.redirect(`/customers/${p.id}`);
  });
  app.post('/customers/:id/logins/:user/money', need('logins'), (req, res) => {
    const u = db.get("SELECT * FROM users WHERE id=? AND party_id=? AND role='customer'", req.params.user, req.params.id); if (!u) throw new UserError(t('Record not found'), 404);
    db.update('users', u.id, { money: u.money ? 0 : 1 }); res.redirect(`/customers/${u.party_id}#tab-login`);
  });
  app.post('/customers/:id/logins/:user/toggle', need('logins'), (req, res) => {
    const u = db.get("SELECT * FROM users WHERE id=? AND party_id=? AND role='customer'", req.params.user, req.params.id);
    if (!u) throw new UserError(t('Record not found'), 404);
    db.update('users', u.id, { active: u.active ? 0 : 1 });
    db.run('DELETE FROM sessions WHERE user_id=?', u.id);
    res.redirect(`/customers/${u.party_id}`);
  });

}
