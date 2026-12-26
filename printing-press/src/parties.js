import { t } from '../public/i18n.js';
import { UserError, html, str, num, date, oneOf, toMills, METHODS } from './util.js';
import { need } from './auth.js';
import { EMIRATES } from './einvoice.js';
import { options, field, input, numInput, select, area, table, post, money, cash, badge, n, orderNo } from './layout.js';

// Customer balance: what the customer owes us. Supplier balance: what we owe the supplier.
const BALANCE = {
  customer: `p.opening + (SELECT COALESCE(SUM(total),0) FROM invoices WHERE customer_id=p.id AND void_date IS NULL)
    - (SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END),0) FROM payments WHERE party_id=p.id AND voided=0)`,
  supplier: `p.opening + (SELECT COALESCE(SUM(payable),0) FROM moves WHERE supplier_id=p.id)
    - (SELECT COALESCE(SUM(CASE direction WHEN 'out' THEN amount ELSE -amount END),0) FROM payments WHERE party_id=p.id AND voided=0)`,
};
// Customers in credit (advances) must not hide what others owe, so only positive balances are summed.
export const receivables = db => db.get(`SELECT COALESCE(SUM(b),0) v FROM (SELECT ${BALANCE.customer} b FROM parties p WHERE kind='customer') WHERE b>0`).v;
export const payables = db => db.get(`SELECT COALESCE(SUM(b),0) v FROM (SELECT ${BALANCE.supplier} b FROM parties p WHERE kind='supplier') WHERE b>0`).v;

export function ledger(db, p) {
  const cust = p.kind === 'customer', rows = [];
  if (p.opening) rows.push({ date: p.created, text: t('Opening balance'), amount: p.opening });
  if (cust) for (const v of db.all('SELECT * FROM invoices WHERE customer_id=?', p.id)) {
    rows.push({ date: v.date, text: t('Invoice {0}', v.no), href: `/invoices/${v.id}`, amount: v.total });
    if (v.void_date) rows.push({ date: v.void_date, text: t('Credit note CN-{0}', v.no), amount: -v.total });
  } else for (const m of db.all('SELECT m.*, x.name FROM moves m JOIN materials x ON x.id=m.material_id WHERE supplier_id=? AND payable<>0', p.id)) {
    rows.push({ date: m.date, text: `${m.reversal_of ? t('Purchase reversal') : t('Purchase')} ${m.name}`, href: `/stock/${m.material_id}`, amount: m.payable });
  }
  for (const y of db.all('SELECT * FROM payments WHERE party_id=? AND voided=0', p.id)) {
    const settles = (y.direction === 'in') === cust;
    rows.push({ date: y.date, payment: y.id, text: `${settles ? t('Payment') : t('Refund')} ${t(y.method)}${y.note ? ` (${y.note})` : ''}`, amount: settles ? -y.amount : y.amount });
  }
  rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  let bal = 0;
  for (const r of rows) r.balance = bal += r.amount;
  return rows;
}

export function partyRoutes(app, db) {
  const office = need('office');
  const form = (req, p, action) => html`<form method="post" action="${action}" class="card"><h2>${p.id ? t('Edit details') : t('Add new')}</h2><div class="grid">
    ${field(t('Name'), input('name', p.name, { required: true }))}${field(t('Phone'), input('phone', p.phone, { dir: 'ltr', type: 'tel' }))}
    ${field(t('Address'), input('address', p.address), t('Street and building'))}${field(t('City'), input('city', p.city))}${field(t('Emirate'), select('emirate', [['', t('Not set')], ...options(EMIRATES)], p.emirate))}${field(t('Tax registration number (TRN)'), input('tax_no', p.tax_no, { dir: 'ltr' }))}
    ${!p.id && field(t('Previous balance'), numInput('opening'), p.kind === 'customer' ? t('Owed to you before this system') : t('Owed to them before this system'))}
    ${field(t('Notes'), area('notes', p.notes))}</div><button class="btn">${t('Save')}</button></form>`;
  const read = b => ({
    name: str(b.name, t('Name')), phone: str(b.phone, t('Phone'), { required: false }), address: str(b.address, t('Address'), { required: false }),
    city: str(b.city, t('City'), { required: false }), emirate: b.emirate ? oneOf(b.emirate, Object.keys(EMIRATES), t('Emirate')) : '',
    tax_no: str(b.tax_no, t('TRN'), { required: false }), notes: str(b.notes, t('Notes'), { required: false, max: 2000 }),
  });

  for (const [kind, base, title, balLabel] of [['customer', '/customers', 'Customers', 'Owes you'], ['supplier', '/suppliers', 'Suppliers', 'You owe']]) {
    const find = id => db.get(`SELECT p.*, ${BALANCE[kind]} balance FROM parties p WHERE id=? AND kind=?`, id, kind) ?? (() => { throw new UserError(t('Record not found'), 404); })();
    app.get(base, office, (req, res) => {
      const q = String(req.query.q ?? '').trim(), like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      const rows = db.all(`SELECT p.*, ${BALANCE[kind]} balance FROM parties p WHERE kind=? AND (name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\') ORDER BY name`, kind, like, like);
      res.page(t(title), html`<h1>${t(title)}</h1><form class="filter">${input('q', q, { type: 'search', placeholder: t('Search by name or phone'), 'aria-label': t('Search') })}<button class="btn ghost">${t('Search')}</button></form>
        ${table([t('Name'), t('Phone'), t(balLabel)], rows.map(p => html`<tr><td><a href="${base}/${p.id}">${p.name}</a></td><td>${n(p.phone)}</td><td>${money(req, p.balance)}</td></tr>`), t('No records'))}
        ${form(req, { kind }, base)}`);
    });
    app.post(base, office, (req, res) => {
      const id = db.insert('parties', { kind, ...read(req.body), opening: toMills(num(req.body.opening, t('Previous balance'), { min: -1e9, empty: 0 }), req.s.dec), created: req.today });
      res.redirect(`${base}/${id}`);
    });
    app.get(`${base}/:id`, office, (req, res) => {
      const p = find(req.params.id);
      const orders = kind === 'customer' ? db.all('SELECT * FROM orders WHERE customer_id=? ORDER BY id DESC LIMIT 20', p.id) : [];
      res.page(p.name, html`<div class="head"><div><h1>${p.name}</h1><p class="sub">${n(p.phone)}</p></div><dl class="facts"><div><dt>${t(balLabel)}</dt><dd>${cash(req, p.balance)}</dd></div></dl></div>
        ${kind === 'customer' && html`<div class="actions"><a class="btn" href="/orders/new?customer=${p.id}">${t('New order')}</a></div>`}
        <section class="card"><h2>${t('Account statement')}</h2>${table([t('Date'), t('Details'), t('Amount'), t('Balance'), ''], ledger(db, p).map(r => html`<tr><td>${n(r.date)}</td><td>${r.href ? html`<a href="${r.href}">${r.text}</a>` : r.text}</td><td>${money(req, r.amount)}</td><td>${money(req, r.balance)}</td>
          <td>${r.payment && req.user.role === 'admin' && post(`/payments/${r.payment}/void`, t('Void'), { cls: 'link danger', confirm: t('Void this payment?') })}</td></tr>`), t('No transactions'))}</section>
        <section class="card"><h2>${t('Record a payment')}</h2><form method="post" action="/payments" class="row"><input type="hidden" name="party_id" value="${p.id}">
          ${field(t('Type'), select('direction', kind === 'customer' ? [['in', t('Received from customer')], ['out', t('Refund to customer')]] : [['out', t('Paid to supplier')], ['in', t('Refund from supplier')]]))}
          ${field(t('Amount'), numInput('amount', '', { required: true }), req.s.currency)}${field(t('Method'), select('method', METHODS.map(m => [m, t(m)])))}
          ${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${field(t('Note'), input('note'))}<button class="btn">${t('Save payment')}</button></form></section>
        ${orders.length > 0 && html`<section class="card"><h2>${t('Recent orders')}</h2>${table([t('No.'), t('Job'), t('Status')], orders.map(o => html`<tr><td>${n(orderNo(o.id))}</td><td><a href="/orders/${o.id}">${o.title}</a></td><td>${badge(o.status)}</td></tr>`))}</section>`}
        ${form(req, p, `${base}/${p.id}`)}`);
    });
    app.post(`${base}/:id`, office, (req, res) => { const p = find(req.params.id); db.update('parties', p.id, read(req.body)); res.redirect(`${base}/${p.id}`); });
  }

  app.post('/payments', office, (req, res) => {
    const b = req.body, p = db.get('SELECT * FROM parties WHERE id=?', Number(b.party_id));
    if (!p) throw new UserError(t('Account not found'));
    const order = b.order_id ? db.get('SELECT id FROM orders WHERE id=? AND customer_id=?', Number(b.order_id), p.id) : null;
    if (b.order_id && !order) throw new UserError(t('Order not found'));
    const amount = toMills(num(b.amount, t('Amount')), req.s.dec);
    if (amount <= 0) throw new UserError(t('The amount must be more than zero'));
    db.insert('payments', { party_id: p.id, order_id: order?.id ?? null, direction: oneOf(b.direction, ['in', 'out'], t('Type')), amount, method: oneOf(b.method, METHODS, t('Method')), date: date(b.date, t('Date')), note: str(b.note, t('Note'), { required: false }), user_id: req.user.id });
    res.redirect(order ? `/orders/${order.id}` : `/${p.kind}s/${p.id}`);
  });
  app.post('/payments/:id/void', need('admin'), (req, res) => {
    const y = db.get('SELECT y.id, y.party_id, p.kind FROM payments y JOIN parties p ON p.id=y.party_id WHERE y.id=?', req.params.id);
    if (!y) throw new UserError(t('Payment not found'), 404);
    db.run('UPDATE payments SET voided=1 WHERE id=?', y.id);
    res.redirect(`/${y.kind}s/${y.party_id}`);
  });
}
