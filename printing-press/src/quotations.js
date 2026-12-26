import { t } from '../public/i18n.js';
import { randomBytes } from 'node:crypto';
import { UserError, html, str, date, oneOf, can, orderTotals, STAGES } from './util.js';
import { need } from './auth.js';
import { field, input, select, area, table, post, money, cash, badge, n, orderNo, fmt, options, totalsBox } from './layout.js';
import { itemsOf, visible, setStatus, openWork, orderOf, addJob, seesPrices, soNo, quoteNo, activeInvoice, totalOf } from './jobs.js';
import { reserveAll } from './stock.js';
import { ruleOf, asks, ask, asksOf, dropAsks, approvalCard, onApproved } from './approvals.js';
import { reserveDies, unchecked } from './quotes.js';
import { pauseAll, sync } from './work.js';
import { balanceOf } from './parties.js';
import { jobMoney } from './invoices.js';
import { companySnapshot } from './einvoice.js';
import { filesOf, uploadForm, fileCard, logoOf, logoImg } from './files.js';
import { portalUsers } from './portal.js';

/* A quotation is a numbered copy of the prices of every job in an order that is still open. It is never edited: a change makes the next version.
   The customer's yes locks those jobs; then they start if nothing else is missing. */
export const STATES = { waiting: 'Needs approval', denied: 'Approval refused', ready: 'Ready to send', sent: 'Sent', accepted: 'Customer agreed', refused: 'Customer said no', expired: 'Expired', stale: 'Prices changed since', replaced: 'Replaced' };
export const HOW = { told: 'By phone or in person', whatsapp: 'WhatsApp', email: 'Email', signed: 'Signed quotation', po: 'Purchase order', link: 'Online link', portal: 'Customer login' };
const BY_STAFF = Object.keys(HOW).filter(k => !['link', 'portal'].includes(k)); // the others are written by the customer
const SENT = ['whatsapp', 'email', 'link', 'print', 'portal'], SENT_HOW = { ...HOW, print: 'Printed' };

const breaksOf = (db, i) => i.estimate_id ? JSON.parse(db.get('SELECT result FROM estimates WHERE id=?', i.estimate_id).result).breaks : undefined;
const jobData = (db, s, o) => {
  const items = itemsOf(db, o.id);
  return { id: o.id, title: o.title, due: o.due, notes: o.notes, items: items.map(i => ({ description: i.description, qty: i.qty, price: i.price, breaks: breaksOf(db, i) })), discount: o.discount, vat_rate: o.vat_rate, t: orderTotals(items, o.discount, o.vat_rate, s.dec) };
};
const same = (a, b) => JSON.stringify([a.items, a.discount, a.vat_rate]) === JSON.stringify([b.items, b.discount, b.vat_rate]);
// Jobs a new version would contain: not agreed yet, or opened again.
const openJobs = (db, soId) => db.all("SELECT * FROM orders o WHERE so_id=? AND quotation_id IS NULL AND (status='quote' OR (changing<>'' AND status<>'cancelled')) AND EXISTS(SELECT 1 FROM items WHERE order_id=o.id) ORDER BY id", soId).filter(o => !activeInvoice(db, o.id));

export function stateOf(db, s, q, today) {
  if (q.refused_at) return 'refused';
  if (q.accepted_at) return 'accepted';
  if (q.replaced) return 'replaced';
  const jobs = JSON.parse(q.data).jobs, now = openJobs(db, q.so_id);
  if (now.length !== jobs.length || now.some(o => { const j = jobs.find(x => x.id === o.id); return !j || !same(j, JSON.parse(JSON.stringify(jobData(db, s, o)))); })) return 'stale';
  const wait = db.all("SELECT status FROM approvals WHERE quotation_id=? AND kind IN ('discount','margin')", q.id).map(a => a.status);
  if (wait.includes('refused')) return 'denied';
  if (wait.includes('open')) return 'waiting';
  return q.valid_until && q.valid_until < today ? 'expired' : q.sent_at ? 'sent' : 'ready';
}
export const latestOf = (db, soId) => db.get('SELECT * FROM quotations WHERE so_id=? ORDER BY no DESC LIMIT 1', soId);
const covers = (q, id) => JSON.parse(q.data).jobs.some(j => j.id === id);
const byId = (db, id) => db.get('SELECT * FROM quotations WHERE id=?', id);

/* What to do next about the price of a job that is not agreed yet, for people who make orders. */
export function quoteStep(db, s, o, today) {
  const go = q => `/quotations/${q.id}`;
  if (o.alert !== '[]') return { text: t('This job was copied from an old one. Check the notes on it first.'), label: t('I have checked them'), post: `/orders/${o.id}/checked` };
  if (o.quotation_id) {
    const q = byId(db, o.quotation_id);
    return db.get("SELECT 1 FROM approvals WHERE quotation_id=? AND kind='credit' AND status='open'", q.id) ? { text: t('The customer agreed. The credit approval is still open.'), label: t('Open quotation'), href: go(q) } : { text: t('The customer agreed. The job can start.'), label: t('Start the job'), post: `${go(q)}/start` };
  }
  const q = latestOf(db, o.so_id), st = q && covers(q, o.id) ? stateOf(db, s, q, today) : null, agreed = { label: o.changing ? t('Customer agreed to the change') : t('Customer agreed, start the job'), post: `/orders/${o.id}/agreed` };
  if (st === 'waiting') return { text: t('The price waits for approval.'), label: t('Open quotation'), href: go(q) };
  if (st === 'denied') return { text: t('The approval was refused. Change the price.'), label: t('Open quotation'), href: go(q) };
  if (st === 'ready') return { text: t('Send the quotation to the customer.'), label: t('Open quotation'), href: go(q), then: agreed };
  if (st === 'sent') return { text: t('Has the customer agreed to the price?'), label: t('Record the answer'), href: `${go(q)}#answer`, then: agreed };
  return { text: { expired: t('The quotation has expired. Prepare it again.'), stale: t('The prices changed. Prepare the quotation again.'), refused: t('The customer said no. Change the price or cancel the job.') }[st] ?? t('Is everything priced?'), label: t('Prepare quotation'), post: `/sales-orders/${o.so_id}/quotation`, then: ['expired', 'refused'].includes(st) ? undefined : agreed };
}

const dataOf = (db, req, so, jobs) => ({ company: companySnapshot(req.s), customer: db.get('SELECT name,phone,address,tax_no,city,emirate FROM parties WHERE id=?', jobs[0].customer_id), title: so.title, po: so.po, jobs: jobs.map(o => jobData(db, req.s, o)), terms: req.s.quote_terms ?? '' });
export function prepare(db, req, soId) {
  const jobs = openJobs(db, soId), first = jobs[0];
  if (!first) throw new UserError(t('Add at least one item'));
  for (const o of jobs) if (o.alert !== '[]') throw new UserError(t('“{0}” was copied from an old job. Check the notes on it first.', o.title));
  for (const o of jobs) if (totalOf(db, req.s, o).total <= 0) throw new UserError(t('“{0}” has no price yet', o.title));
  const so = db.get('SELECT * FROM sales_orders WHERE id=?', soId), data = dataOf(db, req, so, jobs), list = data.jobs, days = Number(req.s.quote_days ?? 30);
  // Pressed again with nothing changed: the version that is already out stays the one.
  const last = latestOf(db, soId);
  if (last?.data === JSON.stringify(data) && ['waiting', 'ready', 'sent'].includes(stateOf(db, req.s, last, req.today))) return last.id;
  for (const old of db.all('SELECT id FROM quotations WHERE so_id=? AND replaced=0 AND accepted_at IS NULL', soId)) { db.update('quotations', old.id, { replaced: 1 }); dropAsks(db, 'quotation_id=?', old.id); }
  const id = db.insert('quotations', { so_id: soId, no: (latestOf(db, soId)?.no ?? 0) + 1, data: JSON.stringify(data), cost: jobs.reduce((x, o) => x + itemsOf(db, o.id).reduce((a, i) => a + i.cost, 0), 0), total: list.reduce((x, j) => x + j.t.total, 0),
    valid_until: days > 0 ? new Date(Date.parse(req.today) + days * 864e5).toISOString().slice(0, 10) : '', user_id: req.user.id, at: req.now });
  const round = x => Math.round(x * 10) / 10;
  for (const kind of ['discount', 'margin']) {
    if (!asks(req, kind)) continue;
    const limit = ruleOf(req.s, kind).limit, worst = jobs.map((o, i) => { const x = list[i].t, cost = itemsOf(db, o.id).reduce((a, y) => a + y.cost, 0); return { title: o.title, v: kind === 'discount' ? x.discount / x.sub * 100 : (x.net - cost) / x.net * 100 }; }).sort((a, b) => kind === 'discount' ? b.v - a.v : a.v - b.v)[0];
    if (kind === 'discount' ? worst.v > limit + 1e-9 : worst.v < limit - 1e-9) ask(db, req, kind, { quotation_id: id, info: [kind, round(worst.v), worst.title] });
  }
  return id;
}

export function accept(db, s, today, now, q, { jobs, name, how, note = '', by = null }) {
  const st = stateOf(db, s, q, today), all = JSON.parse(q.data).jobs.map(j => j.id), yes = jobs ? all.filter(id => jobs.includes(id)) : all;
  if (st !== 'ready' && st !== 'sent') throw new UserError(st === 'accepted' ? t('The customer has already agreed to this quotation') : t('This quotation cannot be accepted now: {0}', t(STATES[st])));
  if (!yes.length) throw new UserError(t('Choose at least one job'));
  db.update('quotations', q.id, { accepted_at: now, accepted_name: name, accepted_how: how, accepted_note: note, accepted_jobs: JSON.stringify(yes), accepted_by: by });
  for (const id of yes) db.update('orders', id, { quotation_id: q.id });
  for (const l of db.all("SELECT id FROM leads WHERE so_id=? AND stage<>'won'", q.so_id)) db.update('leads', l.id, { stage: 'won' });
}

// One press for "the customer agreed": uses the quotation they have, or freezes today's prices first when there is none.
export function agree(db, req, o) {
  if (o.quotation_id) return byId(db, o.quotation_id);
  let q = latestOf(db, o.so_id);
  const st = q && covers(q, o.id) ? stateOf(db, req.s, q, req.today) : null;
  if (['expired', 'waiting', 'denied'].includes(st)) throw new UserError(t('This quotation cannot be accepted now: {0}', t(STATES[st])));
  if (st !== 'ready' && st !== 'sent') q = byId(db, prepare(db, req, o.so_id));
  if (stateOf(db, req.s, q, req.today) === 'waiting') throw new UserError(t('This price needs approval first. Press “Prepare quotation” to ask for it.'));
  accept(db, req.s, req.today, req.now, q, { jobs: [o.id], name: o.customer, how: 'told', by: req.user.id });
  return byId(db, q.id);
}
export function cancelJob(db, req, o) {
  pauseAll(db, req, o.id);
  setStatus(db, req, o.id, 'cancelled');
  db.update('orders', o.id, { changing: '' });
  reserveDies(db, req, o.id, false);
  dropAsks(db, 'order_id=?', o.id);
  const q = o.quotation_id && byId(db, o.quotation_id);
  if (q && !toStart(db, q).length) dropAsks(db, 'quotation_id=?', q.id);
}

const toStart = (db, q) => JSON.parse(q.accepted_jobs).map(id => db.get('SELECT * FROM orders WHERE id=?', id)).filter(o => o.quotation_id === q.id && (o.status === 'quote' || (o.changing && o.status !== 'cancelled')));
// Why agreed jobs cannot start yet.
export function blockers(db, req, q) {
  const jobs = toStart(db, q), out = jobs.filter(o => unchecked(db, o.id).length).map(o => ({ kind: 'technical', text: t('“{0}” still needs a technical check. Open its cost sheet to see why.', o.title) }));
  if (!jobs.length) return out;
  const c = db.get('SELECT id, name, credit_limit FROM parties WHERE id=?', jobs[0].customer_id), show = x => `${fmt(x, req.s.dec)} ${req.s.currency}`;
  if (c.credit_limit != null && !can(req.user, 'credit') && !db.get("SELECT 1 FROM approvals WHERE quotation_id=? AND kind='credit' AND status='approved'", q.id)) {
    const used = balanceOf(db, c.id) + openWork(db, req.s, c.id, jobs.map(o => o.id)), info = ['credit', c.name, show(used), show(c.credit_limit)];
    if (used > c.credit_limit) out.push({ kind: 'credit', info, text: t('This job takes {0} over the credit limit. Used: {1}, limit: {2}. Ask someone who can approve it.', ...info.slice(1)) });
  }
  return out;
}
// Starts the agreed jobs, or says what is missing. Pressing twice does nothing the second time.
export function start(db, req, q) {
  const list = blockers(db, req, q), credit = list.find(b => b.kind === 'credit');
  if (credit && ruleOf(req.s, 'credit').on) ask(db, req, 'credit', { quotation_id: q.id, info: credit.info });
  if (list.length) return list;
  for (const o of toStart(db, q)) {
    if (o.changing) db.update('orders', o.id, { changing: '' }); else setStatus(db, req, o.id, 'design');
    if (!['ready', 'delivered'].includes(o.status)) reserveDies(db, req, o.id, true);
    if (req.s.auto_reserve === '1' && !o.changing) reserveAll(db, req, o);
    sync(db, req, o.id); // a job that already has a job card goes back to where its steps are
  }
  dropAsks(db, "kind='credit' AND quotation_id=?", q.id); // started by somebody who may go over the limit
  return [];
}

// The customer answers alone, through the link or in their own login. Pressing twice does nothing the second time.
export function answerQuote(db, req, q, how) {
  const st = stateOf(db, req.s, q, req.today), name = str(req.body.name, t('Your name')), note = str(req.body.note, t('Note'), { required: false, max: 1000 });
  if (st === 'accepted' || st === 'refused') return;
  if (st !== 'ready' && st !== 'sent') throw new UserError(t('This quotation is no longer valid. Ask the press for a new one.'), 404);
  const jobs = JSON.parse(q.data).jobs;
  if (!q.sent_at) db.update('quotations', q.id, { sent_at: req.now, sent_how: how });
  if (oneOf(req.body.answer, ['yes', 'no'], t('Your answer')) === 'no') return db.update('quotations', q.id, { refused_at: req.now, refused_why: [name, note].filter(Boolean).join(': '), refused_how: how });
  accept(db, req.s, req.today, req.now, q, { jobs: jobs.length > 1 ? jobs.map(j => j.id).filter(id => req.body[`job_${id}`]) : undefined, name, how, note });
}
export const quoteAnswerForm = (q, st, name = '') => { const jobs = JSON.parse(q.data).jobs; return st === 'accepted' ? html`<p class="stamp ok">${t('Thank you. Your answer is saved.')} ${n(q.accepted_at)}</p>` : st === 'refused' ? html`<p class="stamp">${t('Thank you. Your answer is saved.')} ${n(q.refused_at)}</p>` : html`<section class="tools card"><h2>${t('Your answer')}</h2><form method="post">${field(t('Your name'), input('name', name, { required: true, autocomplete: 'name' }))}
  ${jobs.length > 1 && html`<fieldset class="days"><legend>${t('Which jobs do you want?')}</legend>${jobs.map(j => html`<label><input type="checkbox" name="job_${j.id}" value="1" checked> ${j.title}</label>`)}</fieldset>`}${field(t('Note'), area('note'))}<button class="btn big" name="answer" value="yes">${t('I agree to this quotation')}</button> <button class="btn ghost" name="answer" value="no">${t('No, thank you')}</button></form></section>`; };

// What the customer reads. Only the frozen copy is used, so it cannot show a cost or a newer price.
export const quotePaper = (db, req, q, foot) => {
  const d = JSON.parse(q.data), many = d.jobs.length > 1, sum = d.jobs.reduce((a, j) => ({ sub: a.sub + j.t.sub, discount: a.discount + j.t.discount, vat: a.vat + j.t.vat, total: a.total + j.t.total }), { sub: 0, discount: 0, vat: 0, total: 0 }), customer = db.get('SELECT customer_id v FROM orders WHERE so_id=? LIMIT 1', q.so_id).v;
  return html`<article class="paper"><header><div><h2>${d.company.name}</h2><p>${d.company.address}</p><p>${n(d.company.phone ?? '')}</p>${d.company.tax_no && html`<p>${t('TRN:')} ${n(d.company.tax_no)}</p>`}</div>
    <div><h1>${t('Quotation')}</h1><p>${t('No.')}: ${n(quoteNo(q))}</p><p>${t('Date')}: ${n(q.at.slice(0, 10))}</p>${q.valid_until && html`<p>${t('Valid until')}: ${n(q.valid_until)}</p>`}${d.po && html`<p>${t('Customer PO')}: ${n(d.po)}</p>`}</div></header><i class="bar"></i>
    ${req.user && logoImg(logoOf(db, customer))}<p class="to">${t('To:')} <b>${d.customer.name}</b> ${d.customer.phone && html`· ${n(d.customer.phone)}`}${d.customer.address && html`<br>${d.customer.address}`}${d.customer.tax_no && html`<br>${t('TRN:')} ${n(d.customer.tax_no)}`}</p>
    ${d.jobs.map(j => html`<h3>${j.title}${j.due && html` <small>${t('Due date')} ${n(j.due)}</small>`}</h3><table><thead><tr><th>${t('Item')}</th><th>${t('Quantity')}</th><th>${t('Unit price')}</th><th>${t('Amount')}</th></tr></thead><tbody>${j.items.map(i => html`<tr><td>${i.description}${i.breaks?.length > 1 && html`<br><small>${t('Other quantities')}: ${i.breaks.filter(b => b.qty !== i.qty).map((b, k) => html`${k > 0 && ' · '}${n(b.qty)} = ${money(req, b.price)}`)}</small>`}</td><td>${n(i.qty)}</td><td>${n(fmt(i.price / i.qty, 3))}</td><td>${money(req, i.price)}</td></tr>`)}</tbody></table>
      ${j.notes && html`<p class="pre">${j.notes}</p>`}${many && html`<p class="part">${t('This job with VAT')}: <b>${cash(req, j.t.total)}</b></p>`}`)}
    ${totalsBox(req, sum, d.jobs[0].vat_rate)}${d.terms && html`<p class="pre">${d.terms}</p>`}${foot}</article>`;
};

export function quotationRoutes(app, db) {
  const office = need('orders'), sees = (req, res, next) => { if (!seesPrices(req.user)) throw new UserError(t('You do not have permission for this page'), 403); next(); };
  onApproved.cancel = (req, a) => { const o = db.get('SELECT * FROM orders WHERE id=?', a.order_id); if (o.status !== 'cancelled' && !activeInvoice(db, o.id)) cancelJob(db, req, o); };
  onApproved.credit = (req, a) => { const q = byId(db, a.quotation_id); if (q) start(db, req, q); };
  const find = req => { const q = byId(db, req.params.id); if (!q) throw new UserError(t('Record not found'), 404); return { q, so: orderOf(db, req, q.so_id) }; };
  const stamp = (req, q, st = stateOf(db, req.s, q, req.today)) => html`<span class="badge q-${st}">${t(STATES[st])}</span>`;

  // ---- the whole order ----
  app.get('/sales-orders/:id', (req, res) => {
    const so = orderOf(db, req, req.params.id), u = req.user, prices = seesPrices(u), isOffice = can(u, 'orders'), keys = Object.keys(STAGES), live = so.jobs.filter(o => o.status !== 'cancelled'), done = live.filter(o => keys.indexOf(o.status) >= 3).length;
    const quotes = prices ? db.all('SELECT q.*, u.name who FROM quotations q JOIN users u ON u.id=q.user_id WHERE so_id=? ORDER BY no DESC', so.id) : [], sum = live.reduce((a, o) => { const x = totalOf(db, req.s, o); return { total: a.total + x.total, paid: a.paid + jobMoney(db, req.s, o).paid }; }, { total: 0, paid: 0 });
    const places = db.all('SELECT * FROM addresses WHERE party_id=? AND (active=1 OR id=?) ORDER BY label', so.customer_id, so.address_id ?? 0), place = places.find(a => a.id === so.address_id), last = prices && latestOf(db, so.id), out = last && ['waiting', 'ready', 'sent'].includes(stateOf(db, req.s, last, req.today)), open = isOffice && !out && openJobs(db, so.id).length > 0;
    res.page(so.title, html`<div class="head"><div><h1>${so.title}</h1><p class="sub">${t('Order')} ${n(soNo(so.id))} · ${can(u, 'customers') ? html`<a href="/customers/${so.customer_id}">${so.customer}</a>` : so.customer} · ${n(so.date)}${so.po && html` · ${t('Customer PO')} ${n(so.po)}`}${so.repeat_of && html` · <a href="/sales-orders/${so.repeat_of}">${t('Repeat of {0}', soNo(so.repeat_of))}</a>`}</p></div>
      <div class="actions">${out && html`<a class="btn" href="/quotations/${last.id}">${t('Open quotation')}</a>`}${open && post(`/sales-orders/${so.id}/quotation`, t('Prepare quotation'), { cls: 'btn' })}${isOffice && can(u, 'prices') && post(`/sales-orders/${so.id}/repeat`, t('Order again'), { cls: 'btn ghost', confirm: t('Copy this order into a new one, with today’s prices?') })}</div></div>
      ${live.length > 0 && html`<p><b>${t('{0} of {1} jobs are finished', done, live.length)}</b></p><progress class="bar" max="${live.length * 4}" value="${live.reduce((a, o) => a + Math.min(4, Math.max(0, keys.indexOf(o.status) + (o.status === 'quote' ? 0 : 1))), 0)}"></progress>`}
      <section class="card"><h2>${t('Jobs in this order')}</h2>${table([t('No.'), t('Job'), t('Status'), t('Due'), ...prices ? [t('Total'), t('Paid')] : []], so.jobs.map(o => html`<tr class="${o.status === 'cancelled' ? 'void' : ''}"><td>${n(orderNo(o.id))}</td><td><a href="/orders/${o.id}">${o.title}</a>${o.changing && html` <small class="late">${t('being changed')}</small>`}</td><td>${badge(o.status)}</td><td>${n(o.due)}</td>${prices && html`<td>${money(req, totalOf(db, req.s, o).total)}</td><td>${money(req, jobMoney(db, req.s, o).paid)}</td>`}</tr>`), '')}
        ${prices && html`<dl class="totals"><div class="grand"><dt>${t('Total')}</dt><dd>${cash(req, sum.total)}</dd></div><div><dt>${t('Paid')}</dt><dd>${money(req, sum.paid)}</dd></div></dl>`}
        ${isOffice && html`<form method="post" action="/sales-orders/${so.id}/jobs" class="row">${field(t('Another job for this order'), input('title', '', { required: true, placeholder: t('Example: Paper bags') }))}${field(t('Due date'), input('due', live.at(-1)?.due, { type: 'date' }))}<button class="btn ghost">${t('Add job')}</button></form>`}</section>
      ${prices && html`<section class="card"><h2>${t('Quotations')}</h2>${table([t('No.'), t('Date'), t('User'), t('Total'), t('Valid until'), t('Status')], quotes.map(q => html`<tr><td><a href="/quotations/${q.id}">${n(quoteNo(q))}</a></td><td>${n(q.at)}</td><td>${q.who}</td><td>${money(req, q.total)}</td><td>${n(q.valid_until)}</td><td>${stamp(req, q)}</td></tr>`), t('No quotation prepared yet'))}</section>`}
      ${isOffice ? html`<form method="post" action="/sales-orders/${so.id}" class="card"><h2>${t('Order details')}</h2><div class="grid">${field(t('Order title'), input('title', so.title, { required: true }))}${field(t('Customer PO'), input('po', so.po, { dir: 'ltr' }), t('their order number'))}${field(t('Deliver to'), select('address_id', [['', t('Main address of the customer')], ...places.map(a => [a.id, `${a.label}: ${a.address}`])], so.address_id), can(u, 'customers') && html`<a href="/customers/${so.customer_id}#tab-details">${t('Add address')}</a>`)}</div>
        <label class="tick"><input type="checkbox" name="blind" value="1" ${so.blind && html`checked`}> ${t('Deliver without our name. The receiver must not know who printed it.')}</label><button class="btn">${t('Save')}</button></form>` : html`${place && html`<p class="card">${t('Deliver to')}: <b>${place.label}</b> ${place.address} ${place.city} ${place.person} ${n(place.phone)}</p>`}${so.blind === 1 && html`<p class="card late">${t('Deliver without our name. The receiver must not know who printed it.')}</p>`}`}`);
  });
  app.post('/sales-orders/:id', office, (req, res) => {
    const so = orderOf(db, req, req.params.id), a = req.body.address_id ? db.get('SELECT id FROM addresses WHERE id=? AND party_id=?', Number(req.body.address_id), so.customer_id) : null;
    if (req.body.address_id && !a) throw new UserError(t('Record not found'));
    db.update('sales_orders', so.id, { title: str(req.body.title, t('Order title')), po: str(req.body.po, t('Customer PO'), { required: false, max: 80 }), address_id: a?.id ?? null, blind: req.body.blind ? 1 : 0 });
    res.redirect(`/sales-orders/${so.id}`);
  });
  app.post('/sales-orders/:id/jobs', office, (req, res) => {
    const so = orderOf(db, req, req.params.id), like = so.jobs[0];
    const id = db.tx(() => addJob(db, req, { customer_id: like.customer_id, branch_id: like.branch_id, salesman_id: like.salesman_id, designer_id: like.designer_id, title: str(req.body.title, t('Job title')), due: date(req.body.due, t('Due date'), { required: false }) }, so.id));
    res.redirect(`/orders/${id}`);
  });
  app.post('/sales-orders/:id/quotation', office, (req, res) => { const so = orderOf(db, req, req.params.id); res.redirect(`/quotations/${db.tx(() => prepare(db, req, so.id))}`); });

  // ---- list ----
  app.get('/quotations', sees, (req, res) => {
    const st = Object.hasOwn(STATES, String(req.query.status)) ? req.query.status : '', all = db.all('SELECT q.*, u.name who FROM quotations q JOIN users u ON u.id=q.user_id WHERE q.no=(SELECT MAX(no) FROM quotations x WHERE x.so_id=q.so_id) ORDER BY q.id DESC LIMIT 500')
      .flatMap(q => { try { return [{ ...q, so: orderOf(db, req, q.so_id), st: stateOf(db, req.s, q, req.today) }]; } catch (e) { if (e instanceof UserError) return []; throw e; } });
    const count = k => all.filter(q => q.st === k).length, soon = q => q.st === 'sent' && q.valid_until && Date.parse(q.valid_until) - Date.parse(req.today) <= 3 * 864e5;
    res.page(t('Quotations'), html`<h1>${t('Quotations')}</h1><nav class="pills"><a href="/quotations" ${!st && html`aria-current="page"`}>${t('All')} ${n(all.length)}</a>${Object.entries(STATES).filter(([k]) => count(k)).map(([k, l]) => html`<a href="?status=${k}" ${st === k && html`aria-current="page"`}>${t(l)} ${n(count(k))}</a>`)}</nav>
      ${table([t('No.'), t('Order'), t('Customer'), t('Total'), t('Date'), t('Valid until'), t('Status')], all.filter(q => !st || q.st === st).map(q => html`<tr><td><a href="/quotations/${q.id}">${n(quoteNo(q))}</a></td><td><a href="/sales-orders/${q.so_id}">${q.so.title}</a></td><td>${q.so.customer}</td><td>${money(req, q.total)}</td><td>${n(q.at.slice(0, 10))}</td><td class="${soon(q) ? 'late' : ''}">${n(q.valid_until)}</td><td>${stamp(req, q, q.st)}</td></tr>`), t('No quotations yet'))}`);
  });

  // ---- one version ----
  // The printable quotation of a job: the prepared one, or a draft that says so.
  app.get('/orders/:id/quote', sees, (req, res) => {
    const o = visible(db, req), so = orderOf(db, req, o.so_id), q = o.quotation_id ? byId(db, o.quotation_id) : latestOf(db, so.id);
    if (q && covers(q, o.id) && (o.quotation_id || stateOf(db, req.s, q, req.today) !== 'stale')) return res.redirect(`/quotations/${q.id}/print`);
    res.page(t('Quotation'), html`<div class="tools"><a class="btn" href="/orders/${o.id}">${t('Back')}</a></div><p class="stamp">${t('Draft. Prepare the quotation before you send it.')}</p>${quotePaper(db, req, { so_id: so.id, no: t('Draft'), at: req.today, valid_until: '', data: JSON.stringify(dataOf(db, req, so, [o])) })}`, { print: true });
  });
  const agreedText = q => html`<p class="stamp ok">${t('Agreed by {0}', q.accepted_name)} · ${t(HOW[q.accepted_how])} · ${n(q.accepted_at)}</p>`;
  app.get('/quotations/:id/print', sees, (req, res) => {
    const { q } = find(req), st = stateOf(db, req.s, q, req.today), no = ['waiting', 'denied', 'stale', 'replaced', 'expired'].includes(st);
    res.page(`${t('Quotation')} ${quoteNo(q)}`, html`<div class="tools"><button class="btn" data-print>${t('Print or save PDF')}</button> <a href="/quotations/${q.id}">${t('Back')}</a></div>${no && html`<p class="stamp">${t('Do not send this to the customer')}: ${t(STATES[st])}</p>`}${quotePaper(db, req, q, st === 'accepted' && agreedText(q))}`, { print: true });
  });
  const lines = d => new Map(d.jobs.flatMap(j => [...j.items.map((i, k) => [`${j.title}: ${i.description}#${j.items.slice(0, k).filter(x => x.description === i.description).length}`, i]), ...j.discount ? [[`${j.title}: ${t('Discount')}#0`, { qty: 1, price: -j.discount }]] : []]));
  app.get('/quotations/:id', sees, (req, res) => {
    const { q, so } = find(req), st = stateOf(db, req.s, q, req.today), d = JSON.parse(q.data), go = `/quotations/${q.id}`, isOffice = can(req.user, 'orders'), costs = can(req.user, 'prices'), net = d.jobs.reduce((a, j) => a + j.t.net, 0), who = id => db.get('SELECT name FROM users WHERE id=?', id)?.name;
    const versions = db.all('SELECT * FROM quotations WHERE so_id=? ORDER BY no DESC', so.id), prev = versions.find(v => v.no < q.no), wait = st === 'accepted' ? toStart(db, q) : [], holds = wait.length ? blockers(db, req, q) : [], live = asksOf(db, q.id);
    const a = prev ? lines(JSON.parse(prev.data)) : new Map(), b = lines(d), say = i => i ? html`${i.qty !== 1 && html`${n(i.qty)} · `}${money(req, i.price)}` : '–', diff = prev ? [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k)?.qty !== b.get(k)?.qty || a.get(k)?.price !== b.get(k)?.price) : [];
    const agreed = st === 'accepted' ? JSON.parse(q.accepted_jobs) : [], files = filesOf(db, 'evidence', q.id), box = (small, big, body) => html`<section class="next"><div><small>${small}</small><h2>${big}</h2></div><div class="actions">${body}</div></section>`, again = label => isOffice && post(`/sales-orders/${so.id}/quotation`, label, { cls: 'btn big' }), print = html`<a class="btn ghost" href="${go}/print">${t('View and print')}</a>`;
    res.page(`${t('Quotation')} ${quoteNo(q)}`, html`<p class="sub"><a href="/sales-orders/${so.id}">${so.title}</a></p><div class="head"><div><h1>${t('Quotation')} ${n(quoteNo(q))}</h1><p class="sub">${so.customer} · ${who(q.user_id)} · ${n(q.at)}${q.valid_until && html` · ${t('Valid until')} ${n(q.valid_until)}`}</p></div><div class="actions">${stamp(req, q, st)}${print}</div></div>
      ${st === 'waiting' && box(t('Needs approval'), t('Wait for the approval before you send it.'))}${st === 'denied' && box(t('Approval refused'), t('Change the price, then prepare the quotation again.'), html`<a class="btn big" href="/orders/${d.jobs[0].id}">${t('Open the job')}</a>`)}
      ${st === 'stale' && box(t('Prices changed since'), t('The jobs are not the same as in this quotation any more.'), again(t('Prepare quotation again')))}${st === 'expired' && box(t('Expired'), t('The prices are too old to accept.'), again(t('Prepare quotation again')))}
      ${st === 'replaced' && html`<p class="card late">${t('A newer version replaced this one.')} <a href="/quotations/${versions[0].id}">${n(quoteNo(versions[0]))}</a></p>`}
      ${st === 'refused' && box(`${t('Customer said no')} · ${q.refused_at}`, q.refused_why, openJobs(db, so.id).length > 0 && again(t('Prepare quotation again')))}
      ${st === 'ready' && isOffice && box(t('Next step'), t('How did you send it to the customer?'), html`${print}${post(`/send/quote/${q.id}`, t('Send it now'), { cls: 'btn big' })}<details class="quick"><summary>${t('I have already sent it')}</summary>${SENT.filter(k => k !== 'portal' || portalUsers(db, so.customer_id, true).length).map(k => post(`${go}/sent`, k === 'portal' ? t('Show it in the customer login') : t(SENT_HOW[k]), { cls: 'btn ghost', fields: { how: k } }))}</details>`)}
      ${st === 'accepted' && html`${agreedText(q)}${q.accepted_note && html`<p class="pre card">${q.accepted_note}</p>`}${wait.length > 0 && box(t('Next step'), holds.length ? t('The job cannot start yet.') : t('The customer agreed. The job can start.'), isOffice && (!holds.length || (holds.every(h => h.kind === 'credit') && ruleOf(req.s, 'credit').on && !live.some(x => x.kind === 'credit' && x.status === 'open'))) && post(`${go}/start`, holds.length ? t('Ask for approval') : t('Start the job'), { cls: 'btn big' }))}${holds.map(h => html`<p class="card late">${h.text}</p>`)}`}
      ${live.length > 0 && html`<section><h2>${t('Approvals')}</h2>${live.map(x => approvalCard(req, db, x))}</section>`}
      ${['ready', 'sent'].includes(st) && html`<section class="card" id="answer"><h2>${t('What did the customer say?')}</h2>${isOffice && html`<form method="post" action="${go}/accept"><div class="grid">${field(t('Who agreed'), input('name', '', { required: true, placeholder: d.customer.name }))}${field(t('How'), select('how', options(HOW).filter(([k]) => BY_STAFF.includes(k))))}${field(t('Customer PO'), input('po', so.po, { dir: 'ltr' }), t('if any'))}${field(t('Note'), input('note'))}</div>
          ${d.jobs.length > 1 && html`<fieldset class="days"><legend>${t('Which jobs do they want?')}</legend>${d.jobs.map(j => html`<label><input type="checkbox" name="job_${j.id}" value="1" checked> ${j.title}</label>`)}</fieldset>`}<button class="btn big">${t('Customer agreed, start the job')}</button></form>
        <details><summary>${t('The customer said no')}</summary><form method="post" action="${go}/refuse" class="row">${field(t('Why?'), input('why', '', { required: true, placeholder: t('Example: Too expensive') }))}<button class="btn ghost">${t('Save')}</button></form></details>`}</section>
        ${isOffice && html`<section class="card"><h2>${t('Online link')}</h2><p class="sub">${t('Anyone with this link can read the quotation and answer it. It works only while this version is valid, and only if the customer can reach this system over the internet.')}</p>${q.token ? html`${input('link', `${req.protocol}://${req.get('host')}/q/${q.token}`, { readonly: true, dir: 'ltr', 'aria-label': t('Online link'), 'data-copy': true })}<p class="actions">${post(`${go}/link`, t('Make a new link'), { cls: 'btn ghost' })}${post(`${go}/link`, t('Switch the link off'), { cls: 'link danger', fields: { off: 1 } })}</p>` : post(`${go}/link`, t('Make a link'), { cls: 'btn ghost' })}</section>`}`}
      <section class="card"><h2>${t('Contents')}</h2>${table([t('Job'), t('Item'), t('Quantity'), t('Amount'), ...st === 'accepted' ? [t('Agreed')] : []], d.jobs.flatMap(j => j.items.map((i, k) => html`<tr><td>${!k && html`<a href="/orders/${j.id}">${j.title}</a>`}</td><td>${i.description}</td><td>${n(i.qty)}</td><td>${money(req, i.price)}</td>${st === 'accepted' && html`<td>${!k && (agreed.includes(j.id) ? t('Yes') : t('No'))}</td>`}</tr>`)), '')}
        ${totalsBox(req, d.jobs.reduce((x, j) => ({ sub: x.sub + j.t.sub, discount: x.discount + j.t.discount, vat: x.vat + j.t.vat, total: x.total + j.t.total }), { sub: 0, discount: 0, vat: 0, total: 0 }), d.jobs[0].vat_rate)}${costs && html`<p class="sub">${t('Our cost')}: ${money(req, q.cost)} · ${t('Profit')}: ${money(req, net - q.cost)} (${n(net > 0 ? `${Math.round((net - q.cost) / net * 1000) / 10}%` : '–')})</p>`}</section>
      ${prev && html`<section class="card"><h2>${t('Changed since version {0}', prev.no)}</h2>${table([t('Changed'), t('Before'), t('Now')], diff.map(k => html`<tr><td>${k.replace(/#\d+$/, '')}</td><td>${say(a.get(k))}</td><td>${say(b.get(k))}</td></tr>`), t('Nothing in the prices'))}</section>`}
      ${(st === 'accepted' || files.length > 0) && html`<section class="card"><h2>${t('Proof of the agreement')}</h2><div class="gallery">${files.map(f => fileCard(req, f))}</div>${isOffice && uploadForm(req, 'evidence', q.id)}</section>`}
      <section class="card"><h2>${t('History')}</h2><ul class="list"><li>${t('Prepared')} <span>${who(q.user_id)} · ${n(q.at)}</span></li>${q.sent_at && html`<li>${t('Sent')} <span>${t(SENT_HOW[q.sent_how])} · ${n(q.sent_at)}</span></li>`}${q.accepted_at && html`<li>${t('Customer agreed')} <span>${q.accepted_name} · ${n(q.accepted_at)}${q.accepted_by && html` · ${t('Recorded by')} ${who(q.accepted_by)}`}</span></li>`}${q.refused_at && html`<li>${t('Customer said no')} <span>${n(q.refused_at)}</span></li>`}</ul>
        ${versions.length > 1 && html`<p>${t('Versions')}: ${versions.toReversed().map(v => v.id === q.id ? html` <b>${n(v.no)}</b>` : html` <a href="/quotations/${v.id}">${n(v.no)}</a>`)}</p>`}</section>`);
  });
  const act = (path, fn) => app.post(`/quotations/:id/${path}`, office, (req, res) => { const { q, so } = find(req); db.tx(() => fn(req, byId(db, q.id), so)); res.redirect(`/quotations/${q.id}`); });
  const must = (req, q, ...ok) => { const st = stateOf(db, req.s, q, req.today); if (!ok.includes(st)) throw new UserError(t('This is not possible now: {0}', t(STATES[st]))); };
  act('sent', (req, q) => { must(req, q, 'ready', 'sent'); db.update('quotations', q.id, { sent_at: req.now, sent_how: oneOf(req.body.how, SENT, t('How')), ...req.body.how === 'link' && !q.token ? { token: randomBytes(32).toString('base64url') } : {} }); });
  act('link', (req, q) => { must(req, q, 'ready', 'sent'); db.update('quotations', q.id, { token: req.body.off ? null : randomBytes(32).toString('base64url') }); });
  act('accept', (req, q, so) => {
    const jobs = JSON.parse(q.data).jobs, po = str(req.body.po, t('Customer PO'), { required: false, max: 80 });
    accept(db, req.s, req.today, req.now, q, { jobs: jobs.length > 1 ? jobs.map(j => j.id).filter(id => req.body[`job_${id}`]) : undefined, name: str(req.body.name, t('Who agreed')), how: oneOf(req.body.how, BY_STAFF, t('How')), note: str(req.body.note, t('Note'), { required: false, max: 1000 }), by: req.user.id });
    if (po) db.update('sales_orders', so.id, { po });
    start(db, req, byId(db, q.id));
  });
  act('refuse', (req, q) => { must(req, q, 'ready', 'sent'); db.update('quotations', q.id, { refused_at: req.now, refused_why: str(req.body.why, t('Why?'), { max: 500 }) }); });
  act('start', (req, q) => { must(req, q, 'accepted'); start(db, req, q); });
}

/* The page behind the online link. No login: the long random token is the key, and it shows only what the customer may see. */
export function publicQuoteRoutes(app, db) {
  const find = req => db.get('SELECT * FROM quotations WHERE token=?', String(req.params.token)) ?? (() => { throw new UserError(t('This link does not work any more. Ask the press for a new one.'), 404); })();
  app.get('/q/:token', (req, res) => {
    const q = find(req), st = stateOf(db, req.s, q, req.today);
    if (!['ready', 'sent', 'accepted', 'refused'].includes(st)) throw new UserError(t('This quotation is no longer valid. Ask the press for a new one.'), 404);
    res.page(`${t('Quotation')} ${quoteNo(q)}`, html`<div class="tools"><button class="btn" data-print>${t('Print or save PDF')}</button></div>${quotePaper(db, req, q)}${quoteAnswerForm(q, st)}`, { print: true });
  });
  app.post('/q/:token', (req, res) => {
    const token = find(req).token;
    db.tx(() => answerQuote(db, req, find(req), 'link'));
    res.redirect(`/q/${token}`);
  });
}
