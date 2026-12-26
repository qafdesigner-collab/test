import { t } from '../public/i18n.js';
import { UserError, html, raw, str, num, date, oneOf, toMills, orderTotals, STAGES, STATUS, METHODS, can, jobScope, ownOnly } from './util.js';
import { TYPES, MARGIN, readSpec, calc } from '../public/calc.js';
import { randomUUID } from 'node:crypto';
import { need } from './auth.js';
import { REASONS, companySnapshot, invoiceData, missing } from './einvoice.js';
import { options, field, input, numInput, select, area, table, post, money, cash, badge, n, orderNo, fmt, tabs } from './layout.js';
import { stockOf, useStock } from './stock.js';
import { balanceOf } from './parties.js';
import { nextStep, nextButton } from './home.js';
import { designsOf, designsOfOrder, gallery, newDesignForm, dieNo } from './designs.js';
import { filesOf, logoOf, logoImg, thumb } from './files.js';
import { quoteRoutes, templateButtons, reserveDies, unchecked } from './quotes.js';
import { planForm } from './plan.js';

const find = (db, id) => db.get('SELECT o.*, p.name customer FROM orders o JOIN parties p ON p.id=o.customer_id WHERE o.id=?', id)
  ?? (() => { throw new UserError(t('Order not found'), 404); })();
const seesQuotes = u => can(u, 'prices') || ownOnly(u);
// Every order route goes through here, so nobody reaches a job outside their own jobs or branch.
const visible = (db, req) => {
  const o = find(db, req.params.id);
  if (!db.get(`SELECT 1 FROM orders o WHERE id=? ${jobScope(req.user)}`, o.id) || (o.status === 'quote' && !seesQuotes(req.user))) throw new UserError(t('You do not have permission for this page'), 403);
  return o;
};
const itemsOf = (db, id) => db.all('SELECT i.*, m.name material, m.unit FROM items i LEFT JOIN materials m ON m.id=i.material_id WHERE order_id=? ORDER BY i.id', id);
const activeInvoice = (db, id) => db.get('SELECT * FROM invoices WHERE order_id=? AND void_date IS NULL', id);
const editable = (db, o) => {
  if (activeInvoice(db, o.id)) throw new UserError(t('This order has been invoiced. Cancel the invoice first to change it.'));
  if (o.status === 'cancelled') throw new UserError(t('This order is cancelled'));
};
const paidOn = (db, id) => db.get(`SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END),0) v FROM payments WHERE order_id=? AND voided=0`, id).v;
const setStatus = (db, req, id, status) => {
  db.update('orders', id, { status });
  db.insert('status_log', { order_id: id, status, user_id: req.user.id, at: req.now });
};
const due = (req, o) => o.due && html`<span class="${o.due < req.today && !['delivered', 'cancelled', 'quote'].includes(o.status) ? 'late' : ''}">${n(o.due)}</span>`;

// Items priced with a template have type "product"; the others are the quick types in calc.js.
const typeName = i => i.type === 'product' ? t(JSON.parse(i.spec).template) : t(TYPES[i.type].label);

export function orderRoutes(app, db) {
  const office = need('orders'), billing = need('billing');
  const checkDiscount = (req, o) => { if (o.discount > orderTotals(itemsOf(db, o.id), 0, 0, req.s.dec).sub) throw new UserError(t('The order discount is larger than its value. Change the discount first.')); };
  const { partFacts, facts: factList } = quoteRoutes(app, db, { visible, editable, checkDiscount });

  // ---- list ----
  app.get('/orders', (req, res) => {
    const q = String(req.query.q ?? '').trim(), st = STATUS[req.query.status] ? req.query.status : '';
    const isOffice = can(req.user, 'prices');
    const page = Math.max(1, Number.parseInt(req.query.page) || 1), size = 50;
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const rows = db.all(`SELECT o.*, p.name customer, (SELECT COALESCE(SUM(price),0) FROM items WHERE order_id=o.id) sub,
      (SELECT no FROM invoices WHERE order_id=o.id AND void_date IS NULL) inv FROM orders o JOIN parties p ON p.id=o.customer_id
      WHERE (?='' OR status=?) AND (?='' OR title LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\' OR p.phone LIKE ? ESCAPE '\\' OR o.id=?)
      AND (? OR status<>'quote') ${jobScope(req.user)} ORDER BY o.id DESC LIMIT ? OFFSET ?`,
      st, st, q, like, like, like, Number(q) || 0, seesQuotes(req.user) ? 1 : 0, size + 1, (page - 1) * size);
    const more = rows.length > size; if (more) rows.pop();
    const link = p => `/orders?${new URLSearchParams({ q, status: st, page: p })}`;
    res.page(t('Orders'), html`<div class="head"><h1>${t('Orders')}</h1>${can(req.user, 'orders') && html`<a class="btn" href="/orders/new">${t('New order')}</a>`}</div>
      <form class="filter">${input('q', q, { type: 'search', placeholder: t('Search by number, title or customer'), 'aria-label': t('Search') })}
      ${select('status', [['', t('All statuses')], ...options(STATUS)], st)}<button class="btn ghost">${t('Search')}</button></form>
      ${table([t('No.'), t('Job'), t('Customer'), t('Status'), t('Due'), ...isOffice ? [t('Total'), t('Invoice')] : []], rows.map(o => html`<tr><td>${n(orderNo(o.id))}</td>
        <td><a href="/orders/${o.id}">${o.title}</a></td><td>${o.customer}</td><td>${badge(o.status)}</td><td>${due(req, o)}</td>
        ${isOffice && html`<td>${money(req, orderTotals([{ price: o.sub }], o.discount, o.vat_rate, req.s.dec).total)}</td><td>${o.inv && n(o.inv)}</td>`}</tr>`), t('No matching orders'))}
      <p class="pager">${page > 1 && html`<a href="${link(page - 1)}">${t('Newer')}</a>`} ${more && html`<a href="${link(page + 1)}">${t('Older')}</a>`}</p>`);
  });

  // ---- create / edit header ----
  const staff = (role, name, value) => select(name, [['', t('Not set')], ...db.all('SELECT id, name FROM users WHERE role=? AND (active=1 OR id=?) ORDER BY name', role, value ?? 0).map(u => [u.id, u.name])], value);
  const staffId = (v, role) => { if (!v) return null; const u = db.get('SELECT id FROM users WHERE id=? AND role=?', Number(v), role); if (!u) throw new UserError(t('Record not found')); return u.id; };
  const branches = id => db.all('SELECT id, name FROM branches WHERE active=1 OR id=? ORDER BY id', id ?? 0);
  const form = (req, o, action) => html`<form method="post" action="${action}" class="card"><div class="grid">
    ${field(t('Customer'), select('customer_id', [['', t('Choose a customer')], ...db.all("SELECT id,name FROM parties WHERE kind='customer' AND (active=1 OR id=?) ORDER BY name", o.customer_id ?? 0).map(c => [c.id, c.name])], o.customer_id, { required: Boolean(o.id) }))}${!o.id && can(req.user, 'customers') && html`${field(t('Or a new customer'), input('new_customer', '', { placeholder: t('Customer name') }))}${field(t('Phone'), input('new_phone', '', { type: 'tel', dir: 'ltr' }), t('New customer only'))}`}
    ${field(t('Job title'), input('title', o.title, { required: true, placeholder: t('Example: Branch opening brochure') }))}
    ${field(t('Due date'), input('due', o.due, { type: 'date' }))}
    ${!req.user.branch_id && branches(o.branch_id).length > 1 && field(t('Branch'), select('branch_id', branches(o.branch_id).map(b => [b.id, t(b.name)]), o.branch_id))}
    ${field(t('Designer'), staff('designer', 'designer_id', o.designer_id))}${field(t('Salesman'), staff('sales', 'salesman_id', o.salesman_id))}
    ${o.id && field(t('Discount amount'), numInput('discount', o.discount / 1000), req.s.currency)}
    ${field(t('Notes'), area('notes', o.notes))}</div><button class="btn big">${o.id ? t('Save') : t('Next: choose what to print')}</button></form>`;
  const readHeader = (req, old) => {
    const b = req.body, customer = db.get("SELECT id, salesman_id FROM parties WHERE id=? AND kind='customer'", Number(b.customer_id));
    if (!customer) throw new UserError(t('Choose a customer'));
    const branch = req.user.branch_id ?? (Number(b.branch_id) || old?.branch_id || branches()[0].id);
    if (!branches(old?.branch_id).some(x => x.id === branch)) throw new UserError(t('Choose “{0}”', t('Branch')));
    return { branch_id: branch, customer_id: customer.id, designer_id: staffId(b.designer_id, 'designer'), salesman_id: staffId(b.salesman_id, 'sales') ?? (old ? null : customer.salesman_id), title: str(b.title, t('Job title')), due: date(b.due, t('Due date'), { required: false }), notes: str(b.notes, t('Notes'), { required: false, max: 2000 }) };
  };
  app.get('/orders/new', office, (req, res) => res.page(t('New order'), html`<h1>${t('New order')}</h1>${form(req, { customer_id: req.query.customer }, '/orders/new')}`));
  app.post('/orders/new', office, (req, res) => {
    const id = db.tx(() => {
      const name = str(req.body.new_customer, t('Customer name'), { required: false });
      if (!req.body.customer_id && name && can(req.user, 'customers')) req.body.customer_id = db.insert('parties', { kind: 'customer', name, phone: str(req.body.new_phone, t('Phone'), { required: false }), created: req.today });
      const id = db.insert('orders', { ...readHeader(req), date: req.today, vat_rate: Number(req.s.vat) });
      setStatus(db, req, id, 'quote');
      return id;
    });
    res.redirect(`/orders/${id}`);
  });
  app.get('/orders/:id/edit', office, (req, res) => {
    const o = visible(db, req); editable(db, o);
    res.page(t('Edit order'), html`<h1>${t('Edit order')} ${n(orderNo(o.id))}</h1>${form(req, o, `/orders/${o.id}/edit`)}`);
  });
  app.post('/orders/:id/edit', office, (req, res) => {
    const o = visible(db, req); editable(db, o);
    const h = readHeader(req, o);
    if (h.customer_id !== o.customer_id && (db.get('SELECT 1 FROM payments WHERE order_id=? AND voided=0', o.id) || db.get('SELECT 1 FROM order_designs WHERE order_id=?', o.id))) throw new UserError(t('The customer cannot be changed after payments or products are added to the order'));
    const discount = toMills(num(req.body.discount, t('Discount amount'), { empty: 0 }), req.s.dec);
    if (discount > orderTotals(itemsOf(db, o.id), 0, 0, req.s.dec).sub) throw new UserError(t('The discount is larger than the order value'));
    db.update('orders', o.id, { ...h, discount });
    res.redirect(`/orders/${o.id}`);
  });

  // Unlike the rest of the order, these can still change after the invoice is issued.
  app.post('/orders/:id/assign', office, (req, res) => {
    const o = visible(db, req);
    db.update('orders', o.id, { due: date(req.body.due, t('Due date'), { required: false }), designer_id: staffId(req.body.designer_id, 'designer') });
    res.redirect(`/orders/${o.id}`);
  });

  // ---- order page ----
  app.get('/orders/:id', (req, res) => {
    const o = visible(db, req), isOffice = can(req.user, 'orders'), costs = can(req.user, 'prices'), prices = costs || req.user.role === 'sales', bill = can(req.user, 'billing');
    const items = itemsOf(db, o.id), sum = orderTotals(items, o.discount, o.vat_rate, req.s.dec);
    const inv = activeInvoice(db, o.id), paid = paidOn(db, o.id), keys = Object.keys(STAGES), at = keys.indexOf(o.status);
    const open = isOffice && !inv && o.status !== 'cancelled';
    const moves = db.all(`SELECT m.*, x.name, x.unit, EXISTS(SELECT 1 FROM moves r WHERE r.reversal_of=m.id) reversed FROM moves m JOIN materials x ON x.id=m.material_id WHERE order_id=? AND kind='use' AND reversal_of IS NULL ORDER BY m.id`, o.id);
    const used = new Set(moves.filter(m => !m.reversed).map(m => `${m.item_id}/${m.material_id}`)), waiting = isOffice ? unchecked(db, o.id) : [];
    // A priced product can need several materials; a quick item has at most one.
    const needs = items.flatMap(i => i.estimate_id ? JSON.parse(db.get('SELECT result FROM estimates WHERE id=?', i.estimate_id).result).parts.filter(p => !p.own).map(p => ({ i, id: p.material, name: p.material_name, unit: p.unit, qty: p.material_qty })) : i.material_id ? [{ i, id: i.material_id, name: i.material, unit: i.unit, qty: i.material_qty }] : []).filter(x => !used.has(`${x.i.id}/${x.id}`));
    const quick = cls => html`${Object.entries(TYPES).map(([k, x]) => html`<a class="${cls}" href="/orders/${o.id}/items/new?type=${k}">${t(x.label)}</a>`)}`;
    const voided = costs ? db.all('SELECT id,no FROM invoices WHERE order_id=? AND void_date IS NOT NULL', o.id) : [];
    const mats = can(req.user, 'use') ? stockOf(db).filter(m => m.active) : [], designs = designsOfOrder(db, o.id), others = can(req.user, 'mockups') ? designsOf(db, o.customer_id).filter(d => !designs.some(x => x.id === d.id)) : [];
    const ordered = db.all('SELECT s.*, m.name, m.unit FROM stock_orders s JOIN materials m ON m.id=s.material_id WHERE order_id=? ORDER BY s.id', o.id);
    const facts = { ...o, items: items.length, mockups: designs.reduce((x, d) => x + filesOf(db, 'mockup', d.id).length, 0), invoice: inv?.id, unpaid: inv ? inv.total - paid : 0 }, step = nextStep(req.user, facts);
    const log = db.all('SELECT l.*, u.name FROM status_log l JOIN users u ON u.id=l.user_id WHERE order_id=? ORDER BY l.id', o.id), when = s => log.filter(l => l.status === s).at(-1);
    const stamp = (at, who) => html`<small>${at && html`${n(at)}<br>`}${who}</small>`;
    const person = id => id && db.get('SELECT name FROM users WHERE id=?', id).name, stage = can(req.user, 'stage');
    res.page(o.title, html`<div class="head"><div><h1>${o.title}</h1><p class="sub">${t('Order')} ${n(orderNo(o.id))} · ${can(req.user, 'customers') ? html`<a href="/customers/${o.customer_id}">${o.customer}</a>` : o.customer} ${o.due && html`${t('· Due')} ${due(req, o)}`}</p>
      <p class="sub">${o.designer_id && html`${t('Designer')}: ${person(o.designer_id)}`}${o.designer_id && o.salesman_id && ' · '}${o.salesman_id && html`${t('Salesman')}: ${person(o.salesman_id)}`}</p></div>
      <div class="actions">${badge(o.status)}${open && html`<a class="btn ghost" href="/orders/${o.id}/edit">${t('Edit')}</a>`}
      ${prices && items.length > 0 && html`<a class="btn ghost" href="/orders/${o.id}/quote">${t('View quotation')}</a>`}<a class="btn ghost" href="/orders/${o.id}/ticket">${t('Job ticket')}</a></div></div>
      <ol class="line ${prices ? 'eight' : ''}">
        ${prices && html`<li class="done ${at < 0 && o.status !== 'cancelled' ? 'now' : ''}"><b>${t('Quotation')}</b>${stamp(o.date, log[0]?.name)}</li>`}
        ${keys.map((s, i) => { const l = when(s), done = i <= at; return html`<li class="c-${s} ${done ? 'done' : ''} ${i === at ? 'now' : ''}" ${i === at && raw('aria-current="step"')}>${stage && at >= 0 && i !== at ? post(`/orders/${o.id}/status`, t(STAGES[s]), { cls: 'link', fields: { status: s }, confirm: i === at + 1 ? undefined : t('Move this job to “{0}”?', t(STAGES[s])) }) : html`<b>${t(STAGES[s])}</b>`}${done && l && stamp(l.at, l.name)}</li>`; })}
        ${prices && html`<li class="${inv ? 'done' : ''}"><b>${t('Invoice')}</b>${inv && stamp(inv.date, costs ? html`<a href="/invoices/${inv.id}">${n(inv.no)}</a>` : n(inv.no))}</li><li class="${inv && paid >= inv.total ? 'done' : ''}"><b>${t('Payment')}</b>${inv && paid >= inv.total ? stamp('', t('Paid')) : paid > 0 && stamp('', t('Part paid'))}</li>`}</ol>
      ${step && html`<section class="next"><div><small>${t('Next step')}</small><h2>${step.text}</h2></div>
        <div class="actions">${step.pick ? (costs ? templateButtons(db, o.id, 'btn') : quick('btn')) : nextButton(step, 'btn big')}${step.then && nextButton(step.then, 'btn ghost')}
        ${o.status === 'quote' && items.length > 0 && html`<a class="btn ghost" href="/orders/${o.id}/quote">${t('Print quotation')}</a>`}</div></section>`}
      ${waiting.length > 0 && o.status !== 'cancelled' && html`<section class="card warn"><h2>${t('Needs a technical check before the job starts')}</h2>${waiting.map(w => html`<p>${costs ? html`<a href="/estimates/${w.id}">${w.description}</a>` : w.description}</p>`)}</section>`}
      ${!step && o.status !== 'cancelled' && html`<p class="sub">${o.status === 'delivered' && inv && paid >= inv.total ? t('This job is complete.') : t('Nothing for you to do on this job right now.')}</p>`}
      ${tabs([['items', t('Items')], ['design', t('Design')], ['production', t('Production')], ['stock', t('Stock')], ['money', t('Payments')], ['history', t('History')]])}
      ${o.notes && html`<p class="card pre">${o.notes}</p>`}
      <section class="card" data-tab="items"><div class="head"><h2>${t('Items')}</h2></div>
      ${open && html`${costs && html`<div class="actions add"><span>${t('Add item:')}</span>${templateButtons(db, o.id, 'btn small ghost')}</div>`}<details class="quick" ${!costs && html`open`}><summary>${t('Quick price, without a template')}</summary><div class="actions add">${quick('btn small ghost')}</div></details>`}
      ${table([t('Item'), t('Type'), t('Quantity'), ...costs ? [t('Cost')] : [], ...prices ? [t('Price'), ''] : []], items.map(i => html`<tr><td>${i.description}</td><td>${typeName(i)}${costs && i.estimate_id && html` <a href="/estimates/${i.estimate_id}">${t('Cost sheet')}</a>`}</td><td>${n(i.qty)}</td>
        ${costs && html`<td>${money(req, i.cost)}</td>`}${prices && html`<td>${money(req, i.price)}</td><td class="acts">${open && html`${(costs || !i.estimate_id) && html`<a href="/orders/${o.id}/${i.estimate_id ? 'estimate' : 'items'}/${i.id}">${t('Edit')}</a>`} ${post(`/orders/${o.id}/items/${i.id}/delete`, t('Delete'), { cls: 'link danger', confirm: t('Delete this item?') })}`}</td>`}</tr>`), t('No items yet'))}
      ${prices && items.length > 0 && totals(req, sum, o.vat_rate, html`<div><dt>${t('Paid')}</dt><dd>${money(req, paid)}</dd></div><div class="grand"><dt>${t('Remaining')}</dt><dd>${cash(req, sum.total - paid)}</dd></div>`)}
      ${costs && html`<div class="actions">
        ${bill && at >= 0 && o.status !== 'delivered' && !inv && items.length > 0 && post(`/orders/${o.id}/invoice`, t('Issue invoice'), { cls: 'btn ghost', confirm: t('Items cannot be changed after the invoice is issued. Continue?') })}
        ${inv && html`<a class="btn" href="/invoices/${inv.id}">${t('Invoice')} ${n(inv.no)}</a>`}
        ${bill && at >= 0 && !inv && items.length > 0 && req.s.dec === 2 && o.vat_rate > 0 && (gaps => gaps.length > 0 && html`<p class="sub">${t('The e-invoice needs:')} ${gaps.join(t(', '))}</p>`)(missing(snapshot(req, o), req.s))}
        ${voided.map(v => html`<a href="/invoices/${v.id}">${t('Cancelled invoice')} ${n(v.no)}</a>`)}
        ${open && post(`/orders/${o.id}/status`, t('Cancel order'), { cls: 'link danger', confirm: t('Cancel this order?'), fields: { status: 'cancelled' } })}
        ${isOffice && o.status === 'cancelled' && post(`/orders/${o.id}/status`, t('Reopen as quotation'), { cls: 'btn ghost', fields: { status: 'quote' } })}</div>`}</section>
      <section class="card" data-tab="design"><h2>${t('Products and mockups')}</h2>${designs.length ? gallery(req, db, designs) : html`<p class="empty">${t('No mockups yet')}</p>`}
        ${can(req.user, 'mockups') && o.status !== 'cancelled' && html`${others.length > 0 && html`<form method="post" action="/orders/${o.id}/designs" class="row">${field(t('Made before for this customer'), select('design_id', others.map(d => [d.id, d.title])))}<button class="btn ghost">${t('Use for this job')}</button></form>`}${newDesignForm(o.customer_id, o.id)}`}</section>
      ${isOffice && inv && o.status !== 'delivered' && html`<section class="card" data-tab="production"><h2>${t('Due date and designer')}</h2><form method="post" action="/orders/${o.id}/assign" class="row">${field(t('Due date'), input('due', o.due, { type: 'date' }))}${field(t('Designer'), staff('designer', 'designer_id', o.designer_id))}<button class="btn ghost">${t('Save')}</button></form></section>`}
      ${can(req.user, 'plan') && !['cancelled', 'delivered', 'ready'].includes(o.status) && html`<section class="card" data-tab="production"><h2>${t('Time needed')}</h2>${planForm(o)}</section>`}
      ${(ordered.length > 0 || can(req.user, 'purchase')) && can(req.user, 'stock') && html`<section class="card" data-tab="stock"><h2>${t('Stock ordered for this job')}</h2>${table([t('Date'), t('Material'), t('Qty'), t('Expected on'), t('Status')], ordered.map(x => html`<tr><td>${n(x.date)}</td><td>${x.name}</td><td>${n(x.qty)} ${x.unit}</td><td>${n(x.expected ?? '')}</td><td>${{ open: t('On order'), received: t('Received'), cancelled: t('Cancelled') }[x.status]}</td></tr>`), t('Nothing on order'))}
        ${can(req.user, 'purchase') && o.status !== 'cancelled' && html`<a class="btn ghost" href="/purchasing?job=${o.id}">${t('Order stock')}</a>`}</section>`}
      ${bill && o.status !== 'cancelled' && html`<section class="card" data-tab="money"><h2>${t('Record a payment')}</h2><form method="post" action="/payments" class="row">
        <input type="hidden" name="party_id" value="${o.customer_id}"><input type="hidden" name="order_id" value="${o.id}"><input type="hidden" name="direction" value="in">
        ${field(t('Amount'), numInput('amount', '', { required: true }), req.s.currency)}${field(t('Method'), select('method', METHODS.map(m => [m, t(m)])))}
        ${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${field(t('Note'), input('note'))}<button class="btn">${t('Save payment')}</button></form></section>`}
      ${o.status !== 'quote' && can(req.user, 'stock') && html`<section class="card" data-tab="stock"><h2>${t('Materials issued')}</h2>
        ${o.status !== 'cancelled' && needs.map(x => html`<p class="suggest">${x.i.description}: ${x.name}${t(',')} ${n(x.qty)} ${x.unit} ${can(req.user, 'use') && post(`/orders/${o.id}/use`, t('Issue from stock'), { cls: 'btn small', fields: { material_id: x.id, qty: x.qty, item_id: x.i.id } })}</p>`)}
        ${table([t('Date'), t('Material'), t('Qty'), ''], moves.map(m => html`<tr class="${m.reversed ? 'void' : ''}"><td>${n(m.date)}</td><td>${m.name}</td><td>${n(-m.qty)} ${m.unit}</td><td>${m.reversed ? t('Returned') : can(req.user, 'purchase') && post(`/moves/${m.id}/reverse`, t('Return'), { confirm: t('Return this quantity to stock?') })}</td></tr>`), t('No materials issued'))}
        ${costs && moves.some(m => !m.reversed) && html`<p>${t('Cost of materials issued')}: <b>${cash(req, -moves.reduce((x, m) => x + (m.reversed ? 0 : m.value), 0))}</b></p>`}
        ${o.status !== 'cancelled' && mats.length > 0 && html`<form method="post" action="/orders/${o.id}/use" class="row">${field(t('Another material'), select('material_id', mats.map(m => [m.id, `${m.name} (${m.qty} ${m.unit})`])))}${field(t('Qty'), numInput('qty', '', { required: true }))}<button class="btn ghost">${t('Issue')}</button></form>`}</section>`}
      <section class="card" data-tab="history"><h2>${t('Status history')}</h2><ul class="list">${log.toReversed().map(l => html`<li>${badge(l.status)} <span>${l.name} · ${n(l.at)}</span></li>`)}</ul></section>`);
  });

  // Approved work not invoiced yet, plus the job being approved.
  const openWork = (req, customer, id) => db.all(`SELECT * FROM orders o WHERE customer_id=? AND (id=? OR status IN ('design','printing','finishing','ready','delivered')) AND NOT EXISTS(SELECT 1 FROM invoices WHERE order_id=o.id AND void_date IS NULL)`, customer, id)
    .reduce((x, o) => x + orderTotals(itemsOf(db, o.id), o.discount, o.vat_rate, req.s.dec).total, 0);
  app.post('/orders/:id/status', need('stage'), (req, res) => {
    db.tx(() => {
      const o = visible(db, req), to = oneOf(req.body.status, Object.keys(STATUS), t('Status')), isOffice = can(req.user, 'orders');
      if (o.status === to) return;
      if (o.status in STAGES && to in STAGES) { setStatus(db, req, o.id, to); return reserveDies(db, req, o.id, !['ready', 'delivered'].includes(to)); }
      if (!isOffice) throw new UserError(t('You do not have permission for this change'), 403);
      if (o.status === 'quote' && to === 'design') {
        if (!itemsOf(db, o.id).length) throw new UserError(t('Add at least one item'));
        if (unchecked(db, o.id).length) throw new UserError(t('A product on this order still needs a technical check. Open its cost sheet to see why.'));
        const limit = db.get('SELECT credit_limit v FROM parties WHERE id=?', o.customer_id).v;
        if (limit != null && !can(req.user, 'credit')) {
          const used = balanceOf(db, o.customer_id) + openWork(req, o.customer_id, o.id);
          if (used > limit) throw new UserError(t('This job takes {0} over the credit limit. Used: {1}, limit: {2}. Ask someone who can approve it.', o.customer, `${fmt(used, req.s.dec)} ${req.s.currency}`, `${fmt(limit, req.s.dec)} ${req.s.currency}`));
        }
      } else if (to === 'cancelled') editable(db, o);
      else if (!(o.status === 'cancelled' && to === 'quote')) throw new UserError(t('This status change is not allowed'));
      setStatus(db, req, o.id, to);
      if (to === 'design') reserveDies(db, req, o.id, true); else if (to === 'cancelled') reserveDies(db, req, o.id, false);
    });
    res.redirect(req.body.back === '/' ? '/' : `/orders/${req.params.id}`);
  });
  app.post('/orders/:id/use', need('use'), (req, res) => {
    db.tx(() => {
      const o = visible(db, req);
      if (!(o.status in STAGES)) throw new UserError(t('Approve the order first'));
      const item = req.body.item_id ? db.get('SELECT id FROM items WHERE id=? AND order_id=?', Number(req.body.item_id), o.id) : null;
      if (req.body.item_id && (!item || db.get('SELECT 1 FROM moves m WHERE item_id=? AND material_id=? AND NOT EXISTS(SELECT 1 FROM moves r WHERE r.reversal_of=m.id) AND reversal_of IS NULL', item.id, Number(req.body.material_id)))) throw new UserError(t('The material for this item has already been issued'));
      useStock(db, req, Number(req.body.material_id), num(req.body.qty, t('Qty'), { min: 0.001 }), { order_id: o.id, item_id: item?.id ?? null });
    });
    res.redirect(`/orders/${req.params.id}`);
  });

  // ---- items ----
  const itemPage = (req, res, o, type, item) => {
    const T = Object.hasOwn(TYPES, String(type)) && TYPES[type]; if (!T) throw new UserError(t('Unknown type'), 404);
    const spec = item ? JSON.parse(item.spec) : null;
    const val = f => spec ? spec[f.k] : f.rate ? req.s[`rate_${f.k === 'margin' ? 'all' : type}_${f.k}`] ?? '' : f.def ?? '';
    const ctl = f => field(t(f.label), numInput(f.k, val(f), { required: f !== MARGIN }), f.unit ? t(f.unit) : (f.money ? req.s.currency : null));
    const matField = T.fields.find(f => f.material), mats = matField ? stockOf(db).filter(m => m.active || m.id === item?.material_id) : [];
    res.page(t(T.label), html`<p class="sub"><a href="/orders/${o.id}">${o.title}</a></p><h1>${item ? t('Edit item') : t('New item')}: ${t(T.label)}</h1>
      <form method="post" class="calc" data-calc="${type}" data-dec="${req.s.dec}"><input type="hidden" name="type" value="${type}"><div class="card">
      ${field(t('Item description'), input('description', item?.description, { required: true, placeholder: t('Shown on the invoice') }))}
      ${matField && html`${field(t('Material from stock'), select('material_id', [['', t('Not linked to stock')], ...mats.map(m => [m.id, `${m.name} (${m.unit})`, m.qty > 0 ? Number((m.value / m.qty / 1000).toFixed(4)) : ''])], item?.material_id), html`${t('Fills “')}${t(matField.label)}${t('” with the average cost')}`)}<input type="hidden" data-material-target="${matField.k}">`}
      <div class="grid">${T.fields.map(ctl)}</div></div>
      <aside class="card total"><h2>${t('Calculation')}</h2><div id="out" aria-live="polite"><p class="empty">${t('Fill in the numbers to see the cost')}</p></div>
      ${ctl(MARGIN)}${field(t('Selling price before VAT'), numInput('price', item?.manual_price ? item.price / 1000 : ''), t('Leave empty to use the calculated price'))}
      <button class="btn">${t('Save item')}</button></aside></form>`);
  };
  const saveItem = (req, o, id) => {
    const b = req.body, type = oneOf(b.type, Object.keys(TYPES), t('Type'));
    const spec = readSpec(type, b), c = calc(type, spec), manual = String(b.price ?? '').trim() !== '';
    const mat = b.material_id ? db.get('SELECT id FROM materials WHERE id=?', Number(b.material_id)) : null;
    const row = {
      type, description: str(b.description, t('Item description'), { max: 500 }), qty: spec.qty, spec: JSON.stringify(spec),
      material_id: mat?.id ?? null, material_qty: c.materialQty, cost: toMills(c.cost, req.s.dec),
      price: toMills(manual ? num(b.price, t('Selling price')) : c.price, req.s.dec), manual_price: manual ? 1 : 0,
    };
    db.tx(() => {
      editable(db, o);
      if (id) db.update('items', id, row); else db.insert('items', { order_id: o.id, ...row });
      checkDiscount(req, o);
    });
  };
  const itemOf = req => db.get('SELECT * FROM items WHERE id=? AND order_id=?', req.params.item, req.params.id) ??  (() => { throw new UserError(t('Item not found'), 404); })();
  const quickItem = req => { const i = itemOf(req); if (i.estimate_id) throw new UserError(t('Item not found'), 404); return i; };
  app.get('/orders/:id/items/new', office, (req, res) => { const o = visible(db, req); editable(db, o); itemPage(req, res, o, req.query.type); });
  app.post('/orders/:id/items/new', office, (req, res) => { saveItem(req, visible(db, req)); res.redirect(`/orders/${req.params.id}`); });
  app.get('/orders/:id/items/:item', office, (req, res) => { const o = visible(db, req); editable(db, o); const i = quickItem(req); itemPage(req, res, o, i.type, i); });
  app.post('/orders/:id/items/:item', office, (req, res) => { saveItem(req, visible(db, req), quickItem(req).id); res.redirect(`/orders/${req.params.id}`); });
  app.post('/orders/:id/items/:item/delete', office, (req, res) => {
    db.tx(() => {
      const o = visible(db, req); editable(db, o);
      db.remove('items', itemOf(req).id);
      const left = itemsOf(db, o.id);
      if (o.discount > orderTotals(left, 0, 0, req.s.dec).sub) throw new UserError(t('The order discount is larger than the remaining items. Change the discount first.'));
    });
    res.redirect(`/orders/${req.params.id}`);
  });

  // ---- documents ----
  const totals = (req, sum, rate, extra) => html`<dl class="totals"><div><dt>${t('Subtotal')}</dt><dd>${money(req, sum.sub)}</dd></div>
    ${sum.discount > 0 && html`<div><dt>${t('Discount')}</dt><dd>${money(req, -sum.discount)}</dd></div>`}
    ${rate > 0 && html`<div><dt>${t('VAT')} ${n(rate + '%')}</dt><dd>${money(req, sum.vat)}</dd></div>`}
    <div class="grand"><dt>${t('Total')}</dt><dd>${cash(req, sum.total)}</dd></div>${extra}</dl>`;
  const doc = (req, res, title, back, meta, d, extra, foot) => res.page(title, html`<div class="tools"><button class="btn" data-print>${t('Print or save PDF')}</button> <a href="${back}">${t('Back')}</a></div>
    <article class="paper"><header><div><h2>${d.company.name}</h2><p>${d.company.address}</p><p>${n(d.company.phone ?? '')}</p>${d.company.tax_no && html`<p>${t('TRN:')} ${n(d.company.tax_no)}</p>`}</div>
    <div><h1>${title}</h1>${meta.map(([k, v]) => html`<p>${k}: ${n(v)}</p>`)}</div></header><i class="bar"></i>
    ${logoImg(d.logo)}<p class="to">${t('To:')} <b>${d.customer.name}</b> ${d.customer.phone && html`· ${n(d.customer.phone)}`}${d.customer.address && html`<br>${d.customer.address}`}${d.customer.tax_no && html`<br>${t('TRN:')} ${n(d.customer.tax_no)}`}</p>
    <h3>${d.title}</h3><table><thead><tr><th>${t('Item')}</th><th>${t('Quantity')}</th><th>${t('Unit price')}</th><th>${t('Amount')}</th></tr></thead><tbody>${d.items.map(i => html`<tr><td>${i.description}${i.breaks?.length > 1 && html`<br><small>${t('Other quantities')}: ${i.breaks.filter(b => b.qty !== i.qty).map((b, k) => html`${k > 0 && ' · '}${n(b.qty)} = ${money(req, b.price)}`)}</small>`}</td><td>${n(i.qty)}</td><td>${n(fmt(i.price / i.qty, 3))}</td><td>${money(req, i.price)}</td></tr>`)}</tbody></table>
    ${totals(req, d.t, d.vat_rate, extra)}${foot}</article>`, { print: true });
  const snapshot = (req, o) => {
    const items = itemsOf(db, o.id);
    return {
      company: companySnapshot(req.s), customer: db.get('SELECT name,phone,address,tax_no,city,emirate FROM parties WHERE id=?', o.customer_id),
      title: o.title, items: items.map(({ description, qty, price, type }) => ({ description, qty, price, hs: req.s[`e_hs_${type}`] || '' })), vat_rate: o.vat_rate, t: orderTotals(items, o.discount, o.vat_rate, req.s.dec),
    };
  };
  app.get('/orders/:id/quote', (req, res) => {
    const o = visible(db, req);
    if (!can(req.user, 'prices') && req.user.role !== 'sales') throw new UserError(t('You do not have permission for this page'), 403);
    // Only the price of other quantities goes to the customer, never a cost.
    const quoted = snapshot(req, o); itemsOf(db, o.id).forEach((i, k) => { if (i.estimate_id) quoted.items[k].breaks = JSON.parse(db.get('SELECT result FROM estimates WHERE id=?', i.estimate_id).result).breaks; });
    doc(req, res, t('Quotation'), `/orders/${o.id}`, [[t('No.'), orderNo(o.id)], [t('Date'), o.date], ...o.due ? [[t('Due date'), o.due]] : []], { ...quoted, logo: logoOf(db, o.customer_id) }, null, o.notes && html`<p class="pre">${o.notes}</p>`);
  });
  app.post('/orders/:id/invoice', billing, (req, res) => {
    const id = db.tx(() => {
      const o = visible(db, req); editable(db, o);
      if (!(o.status in STAGES)) throw new UserError(t('Approve the order first'));
      const d = snapshot(req, o);
      if (!d.items.length || d.t.total <= 0) throw new UserError(t('There is no amount to invoice'));
      d.prepaid = Math.min(Math.max(paidOn(db, o.id), 0), d.t.total);
      d.due = new Date(Date.parse(req.today) + Number(db.get('SELECT credit_days v FROM parties WHERE id=?', o.customer_id).v ?? (req.s.e_terms || 0)) * 864e5).toISOString().slice(0, 10);
      return db.insert('invoices', { salesman_id: o.salesman_id, commission: o.salesman_id ? toMills(d.t.net / 1000 * db.get('SELECT commission FROM users WHERE id=?', o.salesman_id).commission / 100, req.s.dec) : 0, uuid: randomUUID(), no: db.get('SELECT COALESCE(MAX(no),0)+1 v FROM invoices').v, order_id: o.id, customer_id: o.customer_id, date: req.today, net: d.t.net, vat: d.t.vat, total: d.t.total, snapshot: JSON.stringify(d) });
    });
    res.redirect(`/invoices/${id}`);
  });
  const invoiceOf = req => db.get(`SELECT i.* FROM invoices i JOIN orders o ON o.id=i.order_id WHERE i.id=? ${jobScope(req.user)}`, req.params.id) ?? (() => { throw new UserError(t('Invoice not found'), 404); })();
  app.get('/invoices/:id', need('prices'), (req, res) => {
    const v = invoiceOf(req), d = { ...invoiceData(db, req.s, v), logo: logoOf(db, v.customer_id) }, paid = paidOn(db, v.order_id);
    doc(req, res, v.vat > 0 ? t('Tax Invoice') : t('Sales Invoice'), `/orders/${v.order_id}`, [[t('No.'), String(v.no)], [t('Date'), v.date], ...d.due > v.date ? [[t('Payment due'), d.due]] : [], [t('Order no.'), orderNo(v.order_id)]], d,
      !v.void_date && html`<div><dt>${t('Paid')}</dt><dd>${money(req, paid)}</dd></div><div class="grand"><dt>${t('Remaining')}</dt><dd>${cash(req, v.total - paid)}</dd></div>`,
      v.void_date ? html`<p class="stamp">${t('Cancelled by credit note')} ${n(`CN-${v.no}`)} ${t('on')} ${n(v.void_date)}. ${t(REASONS[v.void_code])}: ${v.void_reason}</p>`
        : can(req.user, 'void') && html`<form method="post" action="/invoices/${v.id}/void" class="tools row" data-confirm="${t('Cancel this invoice permanently?')}">${field(t('Cancellation type'), select('code', options(REASONS)))}${field(t('Reason for cancelling the invoice'), input('reason', '', { required: true }))}<button class="link danger">${t('Cancel invoice')}</button></form>`);
  });
  app.post('/invoices/:id/void', need('void'), (req, res) => {
    const v = invoiceOf(req);
    if (v.void_date) throw new UserError(t('The invoice is already cancelled'));
    db.update('invoices', v.id, { void_date: req.today, void_uuid: randomUUID(), void_code: oneOf(req.body.code, Object.keys(REASONS), t('Cancellation type')), void_reason: str(req.body.reason, t('Reason')) });
    res.redirect(`/orders/${v.order_id}`);
  });
  app.get('/orders/:id/ticket', (req, res) => {
    const o = visible(db, req), designs = designsOfOrder(db, o.id), c = db.get('SELECT * FROM parties WHERE id=?', o.customer_id), dies = can(req.user, 'viewdies') ? designs.filter(d => d.die_id) : [];
    res.page(t('Job ticket'), html`<div class="tools"><button class="btn" data-print>${t('Print')}</button> <a href="/orders/${o.id}">${t('Back')}</a></div>
      <article class="paper"><header><div><h1>${t('Job ticket no.')} ${n(orderNo(o.id))}</h1><p>${o.title}</p></div><div>${logoImg(logoOf(db, o.customer_id))}<p>${t('Customer:')} ${o.customer} ${n(c.phone)}</p>${o.due && html`<p>${t('Due:')} ${n(o.due)}</p>`}</div></header><i class="bar"></i>
      ${itemsOf(db, o.id).map(i => {
        if (i.estimate_id) {
          const e = db.get('SELECT * FROM estimates WHERE id=?', i.estimate_id), r = JSON.parse(e.result), all = [...r.parts.flatMap(p => p.steps.map(s => [p, s])), ...r.steps.map(s => [null, s])];
          return html`<section><h3>${i.description} <small>${typeName(i)} · ${t('Quantity')} ${n(i.qty)}</small></h3>${e.die_id && can(req.user, 'viewdies') && html`<p>${t('Die')}: <b>${n(dieNo(e.die_id))}</b></p>`}${r.parts.map(p => html`<h4>${t(p.name)}</h4>${factList(partFacts(p))}`)}
            <table><thead><tr><th>${t('Work')}</th><th>${t('Done by')}</th><th>${t('Input')}</th><th>${t('Good output')}</th><th>${t('Actual')}</th></tr></thead><tbody>${all.map(([p, s]) => html`<tr><td>${t(s.name)}${p && r.parts.length > 1 && html` <small>${t(p.name)}</small>`}</td><td>${s.who || t('Our press')}</td><td>${s.level !== 'once' && n(s.input)}</td><td>${s.level !== 'once' && n(s.output)}</td><td></td></tr>`)}</tbody></table></section>`;
        }
        const spec = JSON.parse(i.spec), info = calc(i.type, spec).info;
        return html`<section><h3>${i.description} <small>${t(TYPES[i.type].label)}</small></h3><dl class="specs">
          ${TYPES[i.type].fields.filter(f => !f.money).map(f => html`<div><dt>${t(f.label)}</dt><dd>${n(spec[f.k])} ${f.unit && t(f.unit)}</dd></div>`)}
          ${info.map(([k, v]) => html`<div><dt>${k}</dt><dd>${n(v)}</dd></div>`)}${i.material && html`<div><dt>${t('Material')}</dt><dd>${i.material}</dd></div>`}</dl></section>`;
      })}${dies.length > 0 && html`<h3>${t('Dies')}</h3><ul>${dies.map(d => { const x = db.get('SELECT * FROM dies WHERE id=?', d.die_id); return html`<li><b>${n(dieNo(x.id))}</b> ${x.name} · ${n([x.l, x.w, x.h].join(' × '))} ${t('cm')} ${x.location && html`· ${x.location}`}</li>`; })}</ul>`}
      <div class="gallery">${designs.flatMap(d => filesOf(db, 'mockup', d.id).filter(f => f.has_thumb).slice(0, 2).map(f => thumb(f)))}</div>
      ${o.notes && html`<p class="pre">${o.notes}</p>`}
      <div class="signs">${[t('Design'), t('Printing'), t('Finishing'), t('Checked')].map(x => html`<div>${x}</div>`)}</div></article>`, { print: true });
  });
}
