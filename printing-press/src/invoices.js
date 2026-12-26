import { t } from '../public/i18n.js';
import { randomUUID } from 'node:crypto';
import { UserError, html, str, num, oneOf, toMills, roundMills, orderTotals, share, STAGES, can, jobScope } from './util.js';
import { need } from './auth.js';
import { REASONS, companySnapshot, invoiceData } from './einvoice.js';
import { options, field, input, numInput, select, table, money, cash, n, orderNo, fmt, totalsBox } from './layout.js';
import { visible, itemsOf, orderOf } from './jobs.js';
import { logoOf, logoImg } from './files.js';
import { ruleFor } from './commission.js';
import { settle, LEFT_SQL } from './settle.js';
import { ask, asksAbove, onApproved } from './approvals.js';

/* Invoices and credit notes. One invoice can bill a job completely, a share of it, some pieces, or several jobs of one order; charges on top are "extra".
   What is left of a job is always worked out from the invoices that are not cancelled. */
export const cnNo = (v, c) => `CN-${v.no}${c ? `-${c.no}` : ''}`;
export const PAID = { paid: 'Paid', part: 'Part paid', unpaid: 'Not paid', late: 'Overdue', cancelled: 'Cancelled' };
export const invoicesOf = (db, orderId) => db.all('SELECT v.*, j.sub, j.net job_net, j.extra, j.total job_total FROM invoices v JOIN invoice_jobs j ON j.invoice_id=v.id WHERE j.order_id=? ORDER BY v.id', orderId);
export const stateOf = (v, today) => v.void_date ? 'cancelled' : v.open <= 0 ? 'paid' : v.due < today ? 'late' : v.open < v.total - v.credited ? 'part' : 'unpaid';

// What is still to be invoiced on a job, for each item and in total.
export function leftOf(db, o) {
  const items = itemsOf(db, o.id), done = db.all('SELECT l.item_id, SUM(l.price) price, SUM(l.qty) qty, MIN(l.qty) least FROM invoice_lines l JOIN invoices v ON v.id=l.invoice_id WHERE l.order_id=? AND v.void_date IS NULL GROUP BY l.item_id', o.id);
  const sums = db.get('SELECT COALESCE(SUM(j.discount),0) discount, COALESCE(SUM(j.net),0) net, COUNT(*) c FROM invoice_jobs j JOIN invoices v ON v.id=j.invoice_id WHERE j.order_id=? AND v.void_date IS NULL', o.id);
  const rows = items.map(i => { const d = done.find(x => x.item_id === i.id); return { ...i, left: i.price - (d?.price ?? 0), pieces: i.qty - (d?.qty ?? 0), shares: d ? d.least === 0 : false, touched: Boolean(d) }; });
  const sub = rows.reduce((a, r) => a + r.left, 0), discount = o.discount - sums.discount;
  return { rows, sub, discount, net: sub - discount, billed: sums.net, count: sums.c, agreed: items.reduce((a, i) => a + i.price, 0) - o.discount };
}
// Money of one job for its page: agreed total, invoiced, paid and what is still open.
export function jobMoney(db, s, o) {
  const st = settle(db, o.customer_id), mine = st.invoices.filter(v => v.jobs.some(j => j.order_id === o.id)), part = v => v.jobs.find(j => j.order_id === o.id).total / (v.total || 1), l = leftOf(db, o);
  const open = Math.round(mine.reduce((a, v) => a + v.open * part(v), 0)), paid = Math.round(mine.reduce((a, v) => a + v.paid * part(v), 0)), deposit = st.deposits.get(o.id) ?? 0, rest = l.net + roundMills(l.net * o.vat_rate / 100, s.dec);
  return { invoices: mine, open, paid: paid + deposit, deposit, left: l.net, remaining: open + rest - deposit, whole: l.count > 0 && l.net <= 0 };
}

/* One job on an invoice. how: all, percent (of the agreed price), amount (before VAT), qty (pieces of each item) or none (only a charge on top). */
function billJob(db, s, o, { how = 'all', percent, amount, pieces }) {
  if (!(o.status in STAGES)) throw new UserError(t('Approve the order first'));
  if (o.changing) throw new UserError(t('This job is being changed. The customer has to agree to the new price first.'));
  if (how === 'none') return { lines: [], sub: 0, discount: 0, net: 0 };
  const l = leftOf(db, o), hs = type => s[`e_hs_${type}`] || '', line = (r, qty, price, text) => ({ item_id: r.id, qty: text ? 0 : qty, price, show: { description: text ?? r.description, qty: text ? 1 : qty, price, hs: hs(r.type), job: o.id } });
  if (l.net <= 0) throw new UserError(l.count ? t('“{0}” is already invoiced completely', o.title) : t('There is no amount to invoice'));
  const tooMuch = () => { throw new UserError(t('Only {0} {1} before VAT is left to invoice on “{2}”', fmt(l.net, s.dec), s.currency, o.title)); };
  const rest = () => ({ lines: l.rows.filter(r => r.left > 0 || !l.count).map(r => r.touched && r.shares ? line(r, 0, r.left, t('Rest of: {0} ({1})', r.description, r.qty.toLocaleString('en-US'))) : line(r, r.touched ? Math.max(r.pieces, 1) : r.qty, r.left)), sub: l.sub, discount: l.discount, net: l.net });
  if (how === 'all') return rest();
  if (how === 'qty') {
    const lines = l.rows.map(r => { const q = pieces[r.id] ?? 0; if (q > r.pieces) throw new UserError(t('“{0}”: only {1} are not invoiced yet', r.description, r.pieces)); return q > 0 && line(r, q, q === r.pieces && !r.shares ? r.left : roundMills(r.price * q / r.qty, s.dec)); }).filter(Boolean), sub = lines.reduce((a, x) => a + x.price, 0);
    if (!lines.length) throw new UserError(t('Enter how many pieces to invoice'));
    const last = l.rows.every(r => r.left === (lines.find(x => x.item_id === r.id)?.price ?? 0)), discount = last ? l.discount : roundMills(o.discount * sub / (l.agreed + o.discount), s.dec);
    if (sub - discount > l.net || lines.some(x => x.price > l.rows.find(r => r.id === x.item_id).left)) tooMuch();
    return { lines, sub, discount, net: sub - discount };
  }
  const net = how === 'percent' ? roundMills(l.agreed * percent / 100, s.dec) : amount;
  if (net <= 0) throw new UserError(t('The amount must be more than zero'));
  if (net > l.net) tooMuch();
  if (net === l.net) return rest();
  const sub = roundMills(l.sub * net / l.net, s.dec), rows = l.rows.filter(r => r.left > 0), prices = share(sub, rows.map(r => r.left), s.dec);
  return { lines: rows.map((r, i) => line(r, 0, prices[i], how === 'percent' ? t('{0}% of: {1} ({2})', percent, r.description, r.qty.toLocaleString('en-US')) : t('Part of: {0} ({1})', r.description, r.qty.toLocaleString('en-US')))).filter(x => x.price > 0), sub, discount: sub - net, net };
}

// Something typed under one choice while another is ticked would bill the wrong amount without a word.
const oneWay = (b, how) => { for (const [k, on] of [['percent', b.percent], ['amount', b.amount], ['qty', Object.keys(b).some(x => /^q_\d+$/.test(x) && Number(b[x]) > 0)]]) if (on && k !== how) throw new UserError(t('You filled in a field that belongs to another choice. Tick that choice or empty the field.')); };

export function makeInvoice(db, req, asked, { extra, key = null } = {}) {
  if (key) { const same = db.get('SELECT id FROM invoices WHERE key=?', key); if (same) return same.id; } // pressed twice
  const first = asked[0].o, s = req.s, rate = first.vat_rate;
  if (asked.some(a => a.o.vat_rate !== rate)) throw new UserError(t('Jobs with different VAT rates need separate invoices'));
  const jobs = asked.map(a => ({ o: a.o, extra: 0, ...billJob(db, s, a.o, a) }));
  if (extra) jobs[0].extra = extra.amount;
  const base = jobs.map(j => j.net + j.extra), net = base.reduce((a, v) => a + v, 0), vat = roundMills(net * rate / 100, s.dec), vats = share(vat, base, s.dec), total = net + vat, discount = jobs.reduce((a, j) => a + j.discount, 0);
  if (total <= 0) throw new UserError(t('There is no amount to invoice'));
  const st = settle(db, first.customer_id), so = db.get('SELECT title, po FROM sales_orders WHERE id=?', first.so_id), days = db.get('SELECT credit_days v FROM parties WHERE id=?', first.customer_id).v ?? (s.e_terms || 0);
  const d = { company: companySnapshot(s), customer: db.get('SELECT name,phone,address,tax_no,city,emirate FROM parties WHERE id=?', first.customer_id), title: jobs.length > 1 ? so.title : first.title, po: so.po,
    items: [...jobs.flatMap(j => j.lines.map(x => x.show)), ...extra ? [{ description: extra.text, qty: 1, price: extra.amount, hs: '', job: first.id }] : []], vat_rate: rate, t: { sub: net + discount, discount, net, vat, total },
    prepaid: Math.min(jobs.reduce((a, j) => a + (st.deposits.get(j.o.id) ?? 0), 0), total), due: new Date(Date.parse(req.today) + Number(days) * 864e5).toISOString().slice(0, 10) };
  const percent = first.salesman_id && !ruleFor(db, first.salesman_id, req.today) ? db.get('SELECT commission v FROM users WHERE id=?', first.salesman_id).v : 0; // with a rule it is worked out in commission.js
  const id = db.insert('invoices', { salesman_id: first.salesman_id, commission: toMills(net / 1000 * percent / 100, s.dec), uuid: randomUUID(), no: db.get('SELECT COALESCE(MAX(no),0)+1 v FROM invoices').v, order_id: first.id, customer_id: first.customer_id, date: req.today, net, vat, total, snapshot: JSON.stringify(d), key });
  jobs.forEach((j, i) => {
    db.insert('invoice_jobs', { invoice_id: id, order_id: j.o.id, sub: j.sub, discount: j.discount, net: j.net, extra: j.extra, vat: vats[i], total: base[i] + vats[i] });
    for (const x of j.lines) db.insert('invoice_lines', { invoice_id: id, order_id: j.o.id, item_id: x.item_id, qty: x.qty, price: x.price });
  });
  return id;
}

/* A credit note for a part of an invoice. The invoice stays; the customer owes less. how: rest, amount (before VAT) or qty (pieces of its lines). */
function planCredit(db, req, v, { how, amount, pieces, code, reason }) {
  if (v.void_date) throw new UserError(t('The invoice is already cancelled'));
  const d = JSON.parse(v.snapshot), dec = req.s.dec, had = db.get('SELECT COALESCE(SUM(net),0) net, COALESCE(SUM(vat),0) vat, COALESCE(SUM(commission),0) commission, COALESCE(MAX(no),0) no FROM credit_notes WHERE invoice_id=?', v.id), left = v.net - had.net;
  let items, sub, discount = 0;
  if (how === 'qty') {
    items = d.items.map((x, i) => { const q = pieces[i] ?? 0; if (q > x.qty) throw new UserError(t('“{0}”: the invoice has only {1}', x.description, x.qty)); return q > 0 && { ...x, qty: q, price: q === x.qty ? x.price : roundMills(x.price * q / x.qty, dec) }; }).filter(Boolean);
    if (!items.length) throw new UserError(t('Enter how many pieces are credited'));
    sub = items.reduce((a, x) => a + x.price, 0); discount = roundMills(d.t.discount * sub / d.t.sub, dec);
  } else if (how === 'rest' && !had.no) { items = d.items; sub = d.t.sub; discount = d.t.discount; }
  else { sub = how === 'rest' ? left : amount; items = [{ description: reason, qty: 1, price: sub, hs: '' }]; }
  const net = sub - discount;
  if (net <= 0) throw new UserError(t('The amount must be more than zero'));
  if (net > left) throw new UserError(t('Only {0} {1} before VAT is left to credit on this invoice', fmt(left, dec), req.s.currency));
  const last = net === left, vat = last ? v.vat - had.vat : Math.min(roundMills(net * d.vat_rate / 100, dec), v.vat - had.vat), jobs = db.all('SELECT order_id, net+extra v FROM invoice_jobs WHERE invoice_id=?', v.id);
  const by = how === 'qty' && items.every(x => x.job) ? jobs.map(j => items.filter(x => x.job === j.order_id).reduce((a, x) => a + x.price, 0)) : jobs.map(j => j.v), parts = share(net, by, dec);
  return { invoice_id: v.id, no: had.no + 1, customer_id: v.customer_id, date: req.today, net, vat, total: net + vat, commission: last ? v.commission - had.commission : roundMills(v.commission * net / v.net, dec), code, reason,
    snapshot: JSON.stringify({ ...d, items, t: { sub, discount, net, vat, total: net + vat }, prepaid: 0 }), jobs: JSON.stringify(Object.fromEntries(jobs.map((j, i) => [j.order_id, parts[i]]))), uuid: randomUUID() };
}
const saveCredit = (db, req, row, key) => db.insert('credit_notes', { ...row, key, user_id: req.user.id, at: req.now });
export const creditsOfJob = (db, orderId) => db.all('SELECT c.jobs FROM credit_notes c JOIN invoice_jobs j ON j.invoice_id=c.invoice_id WHERE j.order_id=?', orderId).reduce((a, c) => a + (JSON.parse(c.jobs)[orderId] ?? 0), 0);

export const keyField = () => html`<input type="hidden" name="key" value="${randomUUID()}">`;
export const readKey = b => str(b.key, 'key', { required: false, max: 60 }) || null;
const whole = (v, l) => { const x = num(v, l, { empty: 0 }); if (!Number.isInteger(x)) throw new UserError(t('“{0}” must be a whole number', l)); return x; };

// The printed page of an invoice, a credit note or a proforma.
const paper = (req, res, title, back, meta, d, extra, foot, tools) => res.page(title, html`<div class="tools"><button class="btn" data-print>${t('Print or save PDF')}</button> <a href="${back}">${t('Back')}</a>${tools}</div>
  <article class="paper"><header><div><h2>${d.company.name}</h2><p>${d.company.address}</p><p>${n(d.company.phone ?? '')}</p>${d.company.tax_no && html`<p>${t('TRN:')} ${n(d.company.tax_no)}</p>`}</div>
  <div><h1>${title}</h1>${meta.map(([k, v]) => html`<p>${k}: ${n(v)}</p>`)}</div></header><i class="bar"></i>
  ${logoImg(d.logo)}<p class="to">${t('To:')} <b>${d.customer.name}</b> ${d.customer.phone && html`· ${n(d.customer.phone)}`}${d.customer.address && html`<br>${d.customer.address}`}${d.customer.tax_no && html`<br>${t('TRN:')} ${n(d.customer.tax_no)}`}</p>
  <h3>${d.title}</h3><table><thead><tr><th>${t('Item')}</th><th>${t('Quantity')}</th><th>${t('Unit price')}</th><th>${t('Amount')}</th></tr></thead><tbody>${d.items.map(i => html`<tr><td>${i.description}</td><td>${n(i.qty)}</td><td>${n(fmt(i.price / i.qty, 3))}</td><td>${money(req, i.price)}</td></tr>`)}</tbody></table>
  ${totalsBox(req, d.t, d.vat_rate, extra)}${foot}</article>`, { print: true });
// Invoices and credit notes as the customer reads them, for staff and for the customer's own login.
export function billPage(db, req, res, v, { back, credit = null, extra = '', tools = '' }) {
  const note = c => `/credit-notes/${c.id}`;
  if (credit) {
    const d = { ...invoiceData(db, req.s, { ...v, snapshot: credit.snapshot }), logo: logoOf(db, v.customer_id) };
    return paper(req, res, v.vat > 0 ? t('Tax Credit Note') : t('Credit note'), back, [[t('No.'), cnNo(v, credit)], [t('Date'), credit.date], [t('For invoice'), `${v.no} (${v.date})`]], d, null, html`<p>${t(REASONS[credit.code])}: ${credit.reason}</p>`);
  }
  const d = { ...invoiceData(db, req.s, v), logo: logoOf(db, v.customer_id) }, x = v.void_date ? null : settled(db, v), notes = db.all('SELECT * FROM credit_notes WHERE invoice_id=? ORDER BY no', v.id), own = req.user.role === 'customer' ? '/portal' : '';
  paper(req, res, v.vat > 0 ? t('Tax Invoice') : t('Sales Invoice'), back, [[t('No.'), String(v.no)], [t('Date'), v.date], ...d.due > v.date ? [[t('Payment due'), d.due]] : [], [t('Order no.'), db.all('SELECT order_id v FROM invoice_jobs WHERE invoice_id=?', v.id).map(j => orderNo(j.v)).join(', ')], ...d.po ? [[t('Customer PO'), d.po]] : []], d,
    x && html`${x.credited > 0 && html`<div><dt>${t('Credited')}</dt><dd>${money(req, -x.credited)}</dd></div>`}<div><dt>${t('Paid')}</dt><dd>${money(req, x.paid)}</dd></div><div class="grand"><dt>${t('Remaining')}</dt><dd>${cash(req, x.open)}</dd></div>`,
    html`${v.void_date && html`<p class="stamp">${t('Cancelled by credit note')} ${n(cnNo(v))} ${t('on')} ${n(v.void_date)}. ${t(REASONS[v.void_code])}: ${v.void_reason}</p>`}
      ${notes.length > 0 && html`<div class="tools"><h3>${t('Credit notes')}</h3><ul>${notes.map(c => html`<li><a href="${own}${note(c)}">${n(cnNo(v, c))}</a> ${n(c.date)} · ${cash(req, c.total)} · ${c.reason}</li>`)}</ul></div>`}${extra}`, tools);
}
const settled = (db, v) => settle(db, v.customer_id).invoices.find(x => x.id === v.id);

export function invoiceRoutes(app, db) {
  const billing = need('billing'), SCOPED = 'FROM invoices i JOIN orders o ON o.id=i.order_id';
  const invoiceOf = req => db.get(`SELECT i.* ${SCOPED} WHERE i.id=? ${jobScope(req.user)}`, req.params.id) ?? (() => { throw new UserError(t('Invoice not found'), 404); })();
  const stateBadge = k => html`<span class="badge p-${k}">${t(PAID[k])}</span>`;

  app.get('/invoices', billing, (req, res) => {
    const show = Object.hasOwn(PAID, req.query.show) || req.query.show === 'all' ? req.query.show : 'open', q = String(req.query.q ?? '').trim(), like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const rows = db.all(`SELECT i.id, i.customer_id, i.no, i.date, i.total, i.void_date, i.snapshot, p.name customer ${SCOPED} JOIN parties p ON p.id=i.customer_id WHERE (?='' OR p.name LIKE ? ESCAPE '\\' OR i.no=?) ${jobScope(req.user)} ORDER BY i.id DESC`, q, like, Number(q) || 0), books = new Map();
    for (const c of new Set(rows.map(r => r.customer_id))) for (const v of settle(db, c).invoices) books.set(v.id, v);
    const list = rows.map(r => { const v = books.get(r.id) ?? { ...r, open: 0, due: JSON.parse(r.snapshot).due ?? r.date }; return { ...r, open: v.open, due: v.due, credited: v.credited ?? 0, state: stateOf(v, req.today) }; });
    const seen = list.filter(r => show === 'all' || (show === 'open' ? r.open > 0 : r.state === show)), open = list.reduce((a, r) => a + r.open, 0), late = list.filter(r => r.state === 'late').reduce((a, r) => a + r.open, 0);
    const ready = db.all(`SELECT o.id, o.title, o.status, p.name customer, ${LEFT_SQL} unbilled FROM orders o JOIN parties p ON p.id=o.customer_id WHERE status IN ('ready','delivered') AND changing='' ${jobScope(req.user)} ORDER BY status='ready', o.id`).filter(o => o.unbilled > 0);
    res.page(t('Invoices'), html`<div class="head"><h1>${t('Invoices')}</h1><dl class="facts"><div><dt>${t('Not paid yet')}</dt><dd>${cash(req, open)}</dd></div><div class="${late > 0 ? 'late' : ''}"><dt>${t('Overdue')}</dt><dd>${cash(req, late)}</dd></div></dl></div>
      ${ready.length > 0 && html`<section><h2>${t('Ready to invoice')} <span class="count">${n(ready.length)}</span></h2>${ready.slice(0, 20).map(o => html`<article class="todo"><div><a href="/orders/${o.id}"><b>${o.title}</b></a><br><span class="sub">${n(orderNo(o.id))} · ${o.customer} · ${t(STAGES[o.status])}</span></div><div class="do"><span class="sub">${cash(req, o.unbilled)} ${t('before VAT')}</span><a class="btn" href="/orders/${o.id}/invoice">${t('Make the invoice')}</a></div></article>`)}</section>`}
      <nav class="pills" aria-label="${t('Show')}">${[['open', t('Not paid yet')], ['late', t('Overdue')], ['paid', t('Paid')], ['cancelled', t('Cancelled')], ['all', t('All')]].map(([k, l]) => html`<a href="?show=${k}" ${k === show && html`aria-current="true"`}>${l}</a>`)}</nav>
      <form class="filter"><input type="hidden" name="show" value="${show}">${input('q', q, { type: 'search', placeholder: t('Customer or number'), 'aria-label': t('Search') })}<button class="btn ghost">${t('Search')}</button></form>
      ${table([t('No.'), t('Date'), t('Customer'), t('Total'), t('Remaining'), t('Payment due'), t('Status'), ''], seen.slice(0, 200).map(r => html`<tr class="${r.void_date ? 'void' : ''}"><td><a href="/invoices/${r.id}">${n(r.no)}</a></td><td>${n(r.date)}</td><td>${r.customer}</td><td>${money(req, r.total)}</td><td>${r.open > 0 && money(req, r.open)}</td><td class="${r.state === 'late' ? 'late' : ''}">${r.open > 0 && n(r.due)}</td><td>${stateBadge(r.state)}</td><td>${r.open > 0 && html`<a class="btn small ghost" href="/payments/new?invoice=${r.id}">${t('Record a payment')}</a>`}</td></tr>`), t('No invoices here'))}`);
  });

  // ---- a new invoice ----
  const family = (req, o) => orderOf(db, req, o.so_id).jobs.filter(j => j.status in STAGES && !j.changing).map(j => ({ ...j, l: leftOf(db, j) })).filter(j => j.l.net > 0 || j.id === o.id);
  app.get('/orders/:id/invoice', billing, (req, res) => {
    const o = visible(db, req), l = leftOf(db, o), others = family(req, o).filter(j => j.id !== o.id), old = invoicesOf(db, o.id).filter(v => !v.void_date), sent = id => db.get("SELECT COALESCE(SUM(l.qty),0) v FROM delivery_lines l JOIN deliveries d ON d.id=l.delivery_id WHERE l.item_id=? AND d.status='delivered'", id).v;
    if (!(o.status in STAGES)) throw new UserError(t('Approve the order first'));
    const how = (k, title, body, on) => html`<fieldset class="way"><label class="tick"><input type="radio" name="how" value="${k}" ${on && html`checked`}> <b>${title}</b></label>${body}</fieldset>`;
    res.page(t('New invoice'), html`<h1>${t('New invoice')}</h1><p class="sub">${o.customer} · <a href="/orders/${o.id}">${o.title}</a></p>
      <dl class="facts"><div><dt>${t('Agreed price before VAT')}</dt><dd>${cash(req, l.agreed)}</dd></div><div><dt>${t('Invoiced already')}</dt><dd>${cash(req, l.billed)}</dd></div><div><dt>${t('Left to invoice')}</dt><dd>${cash(req, l.net)}</dd></div></dl>
      ${old.length > 0 && html`<p class="sub">${t('Invoices of this job')}: ${old.map((v, i) => html`${i > 0 && ', '}<a href="/invoices/${v.id}">${n(v.no)}</a>`)}</p>`}
      <form method="post" class="card">${keyField()}${l.net > 0 ? html`<h2>${t('What do you want to invoice?')}</h2>
        ${how('all', t('Everything that is left'), html`<p class="sub">${cash(req, l.net)} ${t('before VAT')}</p>`, true)}
        ${how('percent', t('A percentage of the agreed price'), html`<div class="row">${field('%', numInput('percent', '', { placeholder: '50' }), t('For example a deposit'))}</div>`)}
        ${how('amount', t('An amount'), html`<div class="row">${field(t('Amount'), numInput('amount'), `${req.s.currency}, ${t('before VAT')}`)}</div>`)}
        ${how('qty', t('Some of the pieces'), table([t('Item'), t('Quantity'), t('Delivered'), t('Not invoiced yet'), t('Invoice now')], l.rows.map(r => html`<tr><td>${r.description}</td><td>${n(r.qty)}</td><td>${n(sent(r.id))}</td><td>${n(r.pieces)}</td><td>${numInput(`q_${r.id}`, '', { class: 'small', 'aria-label': t('Invoice now') })}</td></tr>`)))}` : html`<p>${t('The agreed price is invoiced completely. You can still add a charge on top.')}</p><input type="hidden" name="how" value="none">`}
        ${others.length > 0 && l.net > 0 && html`<h3>${t('Put other jobs of this order on the same invoice')}</h3>${others.map(j => html`<label class="tick"><input type="checkbox" name="j_${j.id}" value="1"> ${j.title} · ${cash(req, j.l.net)}</label>`)}<p class="sub">${t('Ticked jobs are invoiced with everything that is left on them.')}</p>`}
        <h3>${t('Extra charge')}</h3><div class="row">${field(t('What for'), input('extra', '', { placeholder: t('Example: Urgent delivery') }), t('Optional'))}${field(t('Amount'), numInput('extra_amount'), `${req.s.currency}, ${t('before VAT')}`)}</div>
        <p class="sub">${t('VAT {0}% is added. The agreed job cannot be changed after an invoice is issued.', o.vat_rate)}${o.vat_rate !== Number(req.s.vat) && html` <b class="late">${t('The VAT rate today is {0}%. Ask your accountant which one applies.', req.s.vat)}</b>`}</p><button class="btn big">${t('Issue invoice')}</button> <a class="btn ghost" href="/orders/${o.id}/proforma">${t('Print a proforma first')}</a></form>`);
  });
  app.post('/orders/:id/invoice', billing, (req, res) => {
    const b = req.body, id = db.tx(() => {
      const o = visible(db, req), how = oneOf(b.how || 'all', ['all', 'percent', 'amount', 'qty', 'none'], t('What do you want to invoice?')), text = str(b.extra, t('What for'), { required: false }), extra = toMills(num(b.extra_amount, t('Amount'), { empty: 0 }), req.s.dec);
      if (Boolean(text) !== extra > 0) throw new UserError(t('Enter both the amount and what the extra charge is for'));
      const more = extra ? { text, amount: extra } : undefined, key = readKey(b);
      oneWay(b, how);
      const pieces = Object.fromEntries(itemsOf(db, o.id).map(i => [i.id, how === 'qty' ? whole(b[`q_${i.id}`], i.description) : 0]));
      const own = { o, how, pieces, percent: how === 'percent' ? num(b.percent, '%', { max: 100 }) : 0, amount: how === 'amount' ? toMills(num(b.amount, t('Amount')), req.s.dec) : 0 };
      return makeInvoice(db, req, [own, ...family(req, o).filter(j => j.id !== o.id && b[`j_${j.id}`] === '1').map(j => ({ o: j }))], { extra: more, key });
    });
    res.redirect(`/invoices/${id}`);
  });

  app.get('/orders/:id/proforma', need('prices'), (req, res) => {
    const o = visible(db, req), items = itemsOf(db, o.id), percent = num(req.query.percent, '%', { max: 100, empty: 100 });
    if (!items.length) throw new UserError(t('Add at least one item'));
    const sum = orderTotals(items, o.discount, o.vat_rate, req.s.dec), ask = roundMills(sum.total * percent / 100, req.s.dec);
    paper(req, res, t('Proforma invoice'), `/orders/${o.id}`, [[t('Date'), req.today], [t('Order no.'), orderNo(o.id)]], { company: companySnapshot(req.s), customer: db.get('SELECT * FROM parties WHERE id=?', o.customer_id), logo: logoOf(db, o.customer_id), title: o.title, items, vat_rate: o.vat_rate, t: sum },
      percent < 100 && html`<div class="grand"><dt>${t('To pay now')} ${n(`${percent}%`)}</dt><dd>${cash(req, ask)}</dd></div>`, html`${req.s.e_iban && html`<p>${t('IBAN')}: <b>${n(req.s.e_iban)}</b></p>`}<p class="stamp">${t('This is not a tax invoice')}</p>`,
      html`<form class="filter">${field(t('Ask for a deposit of'), numInput('percent', percent), '%')}<button class="btn ghost">${t('Show')}</button></form>`);
  });

  // ---- one invoice ----
  app.get('/invoices/:id', need('prices'), (req, res) => {
    const v = invoiceOf(req), x = v.void_date ? null : settled(db, v), bills = can(req.user, 'billing');
    billPage(db, req, res, v, { back: `/orders/${v.order_id}`,
      extra: !v.void_date && !db.get('SELECT 1 FROM credit_notes WHERE invoice_id=?', v.id) && can(req.user, 'void') && html`<details class="tools"><summary>${t('Cancel the whole invoice')}</summary><p class="sub">${t('For a wrong invoice. The job can be invoiced again afterwards.')}</p><form method="post" action="/invoices/${v.id}/void" class="row" data-confirm="${t('Cancel this invoice permanently?')}">${field(t('Cancellation type'), select('code', options(REASONS)))}${field(t('Reason for cancelling the invoice'), input('reason', '', { required: true }))}<button class="link danger">${t('Cancel invoice')}</button></form></details>`,
      tools: !v.void_date && html`${bills && x.open > 0 && html` <a class="btn" href="/payments/new?invoice=${v.id}">${t('Record a payment')}</a>`}${bills && html` <a class="btn ghost" href="/send/invoice/${v.id}">${t('Send to the customer')}</a>`}${bills && x.credited < v.total && html` <a class="btn ghost" href="/invoices/${v.id}/credit">${t('Credit note')}</a>`}` });
  });
  app.post('/invoices/:id/void', need('void'), (req, res) => {
    const v = invoiceOf(req);
    db.tx(() => {
      if (db.get('SELECT void_date FROM invoices WHERE id=?', v.id).void_date) throw new UserError(t('The invoice is already cancelled'));
      if (db.get('SELECT 1 FROM credit_notes WHERE invoice_id=?', v.id)) throw new UserError(t('A part of this invoice is already credited. Make a credit note for the rest.'));
      db.update('invoices', v.id, { void_date: req.today, void_uuid: randomUUID(), void_code: oneOf(req.body.code, Object.keys(REASONS), t('Cancellation type')), void_reason: str(req.body.reason, t('Reason')) });
    });
    res.redirect(`/orders/${v.order_id}`);
  });
  app.get('/invoices/:id/credit', billing, (req, res) => {
    const v = invoiceOf(req), d = JSON.parse(v.snapshot), had = db.get('SELECT COALESCE(SUM(net),0) v FROM credit_notes WHERE invoice_id=?', v.id).v;
    if (v.void_date) throw new UserError(t('The invoice is already cancelled'));
    res.page(t('New credit note'), html`<h1>${t('New credit note')}</h1><p class="sub">${d.customer.name} · <a href="/invoices/${v.id}">${t('Invoice')} ${n(v.no)}</a></p><dl class="facts"><div><dt>${t('Invoice before VAT')}</dt><dd>${cash(req, v.net)}</dd></div><div><dt>${t('Can still be credited')}</dt><dd>${cash(req, v.net - had)}</dd></div></dl>
      <form method="post" class="card" data-confirm="${t('Issue this credit note? It cannot be changed afterwards.')}">${keyField()}<fieldset class="way"><label class="tick"><input type="radio" name="how" value="amount" checked> <b>${t('An amount')}</b></label><div class="row">${field(t('Amount'), numInput('amount'), `${req.s.currency}, ${t('before VAT')}`)}</div></fieldset>
        <fieldset class="way"><label class="tick"><input type="radio" name="how" value="qty"> <b>${t('Some of the pieces')}</b></label>${table([t('Item'), t('Quantity'), t('Amount'), t('Credit now')], d.items.map((x, i) => html`<tr><td>${x.description}</td><td>${n(x.qty)}</td><td>${money(req, x.price)}</td><td>${numInput(`q_${i}`, '', { class: 'small', 'aria-label': t('Credit now') })}</td></tr>`))}</fieldset>
        <fieldset class="way"><label class="tick"><input type="radio" name="how" value="rest"> <b>${t('Everything that is left')}</b></label></fieldset>
        <div class="grid">${field(t('Type'), select('code', options(REASONS), 'DL8.61.1.C'))}${field(t('Reason'), input('reason', '', { required: true }), t('The customer sees it'))}</div>${!can(req.user, 'void') && html`<p class="sub">${t('Somebody has to approve it before it is issued.')}</p>`}<p class="sub">${t('The invoice stays and the customer owes less. If the whole invoice is wrong, cancel it on its own page instead.')}</p><button class="btn big">${t('Issue credit note')}</button></form>`);
  });
  app.post('/invoices/:id/credit', billing, (req, res) => {
    const b = req.body, v = invoiceOf(req), how = oneOf(b.how, ['amount', 'qty', 'rest'], t('Type')); oneWay(b, how);
    const key = readKey(b), go = db.tx(() => {
      const same = key && db.get('SELECT id FROM credit_notes WHERE key=?', key); if (same) return `/credit-notes/${same.id}`;
      const plan = { how, amount: how === 'amount' ? toMills(num(b.amount, t('Amount')), req.s.dec) : 0, pieces: how === 'qty' ? JSON.parse(v.snapshot).items.map((x, i) => whole(b[`q_${i}`], x.description)) : [], code: oneOf(b.code, Object.keys(REASONS), t('Type')), reason: str(b.reason, t('Reason')) }, row = planCredit(db, req, v, plan);
      // Whoever may not cancel invoices always asks; the others only when the rule says so.
      if (!can(req.user, 'void') || asksAbove(req, 'creditnote', row.net)) {
        if (db.get("SELECT 1 FROM approvals WHERE status='open' AND kind='creditnote' AND json_extract(data,'$.invoice')=?", v.id)) throw new UserError(t('A credit note for this invoice already waits for approval'));
        ask(db, req, 'creditnote', { info: ['creditnote', v.no, `${fmt(row.net, req.s.dec)} ${req.s.currency}`], reason: plan.reason, data: { ...plan, invoice: v.id, link: `/invoices/${v.id}` } }); return '/approvals';
      }
      return `/credit-notes/${saveCredit(db, req, row, key)}`;
    });
    res.redirect(go);
  });
  onApproved.creditnote = (req, a) => { const d = JSON.parse(a.data); saveCredit(db, req, planCredit(db, req, db.get('SELECT * FROM invoices WHERE id=?', d.invoice), d), null); };
  app.get('/credit-notes/:id', need('prices'), (req, res) => {
    const c = db.get(`SELECT c.* FROM credit_notes c JOIN invoices i ON i.id=c.invoice_id JOIN orders o ON o.id=i.order_id WHERE c.id=? ${jobScope(req.user)}`, req.params.id); if (!c) throw new UserError(t('Record not found'), 404);
    const v = db.get('SELECT * FROM invoices WHERE id=?', c.invoice_id); billPage(db, req, res, v, { back: `/invoices/${v.id}`, credit: c });
  });
}
