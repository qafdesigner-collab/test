import { t } from '../public/i18n.js';
import { randomUUID } from 'node:crypto';
import { UserError, html, str, num, date, oneOf, toMills, roundMills, can, jobScope, STAGES, readVat } from './util.js';
import { need } from './auth.js';
import { BASES, currentRates, charge } from './masters.js';
import { visible, itemsOf } from './jobs.js';
import { stepsOf, lookAt, isCounted, act, correct, canWork } from './work.js';
import { dieNo } from './designs.js';
import { plusDays } from './schedule.js';
import { orderNo, field, input, numInput, select, table, post, money, cash, n, fmt } from './layout.js';

/* Work another shop does for us: one step of a job card, or a whole job. What went out must come back as good, bad or lost, so "there" is always known.
   For a step of a job card the count goes to the step too, by the same rules as our own work. */
export const OUT = { open: 'Not sent yet', out: 'Sent out', done: 'Finished', cancelled: 'Cancelled' };
export const PER = { job: 'For the whole work', piece: 'For one', kpiece: 'For 1,000' };
export const outNo = id => `W-${String(id).padStart(4, '0')}`;
const unitName = u => t({ pcs: 'pcs', sheets: 'sheets', m: 'm' }[u] ?? 'pcs');
const SQL = `SELECT w.*, p.name supplier, p.phone, o.title job, o.customer_id, s.name step, u.name who, x.sent, x.good, x.bad, x.lost FROM outwork w JOIN parties p ON p.id=w.supplier_id JOIN orders o ON o.id=w.order_id JOIN users u ON u.id=w.user_id LEFT JOIN job_steps s ON s.id=w.step_id
  LEFT JOIN (SELECT outwork_id, SUM(qty) sent, SUM(good) good, SUM(bad) bad, SUM(lost) lost FROM outwork_moves WHERE void=0 GROUP BY outwork_id) x ON x.outwork_id=w.id`;
const full = w => { const v = { ...w, sent: w.sent ?? 0, good: w.good ?? 0, bad: w.bad ?? 0, lost: w.lost ?? 0 }; v.there = v.sent - v.good - v.bad - v.lost; v.state = v.status === 'open' && v.sent > 0 ? 'out' : v.status; return v; };
export const outworkOf = (db, order) => db.all(`${SQL} WHERE w.order_id=? ORDER BY w.id`, order).map(full);
export const outworkAt = (db, step) => { const w = db.get(`${SQL} WHERE w.step_id=? AND w.status='open'`, step); return w && full(w); };
export const outworkOpen = (db, u) => db.all(`${SQL} WHERE w.status='open' ${jobScope(u)} ORDER BY w.due='', w.due, w.id`).map(full);
export const outworkCost = (db, order) => db.get('SELECT COALESCE(SUM(b.amount),0) v FROM bills b JOIN outwork w ON w.id=b.outwork_id WHERE w.order_id=? AND b.void_at IS NULL', order).v;
const agreed = (w, dec) => w.price == null ? null : roundMills(w.price / 1000 * (w.basis === 'job' ? 1 : w.good / (w.basis === 'kpiece' ? 1000 : 1)), dec); // the price is in millionths, so that a small price for one piece stays exact
export const seesOutwork = u => can(u, 'outwork') || can(u, 'purchase');

export function outworkRoutes(app, db) {
  const gate = need('outwork', 'purchase'), stage = need('outwork', 'purchase', 'store'), prices = u => can(u, 'prices') || can(u, 'purchase');
  const find = req => { const w = db.get(`${SQL} WHERE w.id=?`, req.params.id); if (!w) throw new UserError(t('Record not found'), 404); visible(db, req, w.order_id); return full(w); };
  const badge = w => html`<span class="badge o-${w.state}">${t(OUT[w.state])}</span>`;
  const whole = (v, l, o = {}) => { const x = num(v, l, { empty: 0, ...o }); if (!Number.isInteger(x)) throw new UserError(t('“{0}” must be a whole number', l)); return x; };
  const key = () => html`<input type="hidden" name="key" value="${randomUUID()}">`;

  app.get('/outwork', stage, (req, res) => {
    const open = outworkOpen(db, req.user), old = db.all(`${SQL} WHERE w.status<>'open' ${jobScope(req.user)} ORDER BY w.id DESC LIMIT 50`).map(full), billed = new Set(db.all('SELECT DISTINCT outwork_id v FROM bills WHERE outwork_id IS NOT NULL AND void_at IS NULL').map(x => x.v));
    const row = w => html`<tr><td><a href="/outwork/${w.id}"><b>${n(outNo(w.id))}</b></a><br>${badge(w)}</td><td>${w.what}<br><span class="sub">${n(orderNo(w.order_id))} ${w.job}</span></td><td>${w.supplier}</td><td>${n(w.sent)} / ${n(w.qty)} ${unitName(w.unit)}</td><td>${n(w.good)}${w.bad + w.lost > 0 && html` <span class="late">+ ${n(w.bad + w.lost)}</span>`}</td><td><b>${n(w.there)}</b></td><td class="${w.status === 'open' && w.due && w.due < req.today ? 'late' : ''}">${n(w.due)}</td><td><a class="btn small ${w.status === 'open' ? '' : 'ghost'}" href="/outwork/${w.id}">${w.status !== 'open' ? billed.has(w.id) || w.status === 'cancelled' || !prices(req.user) ? t('Open') : t('Enter the invoice') : w.there > 0 ? t('It came back') : t('Send out')}</a></td></tr>`;
    const head = [t('Number'), t('Work'), t('Supplier'), t('Sent'), t('Back'), t('Still there'), t('Promised for'), ''];
    res.page(t('Outside work'), html`<div class="head"><h1>${t('Outside work')}</h1></div><p class="sub">${t('Start it from the job: open the job and press “Send work outside”.')}</p>
      ${table(head, open.map(row), t('Nothing is outside now'))}${old.length > 0 && html`<h2>${t('Finished')}</h2>${table(head, old.map(row))}`}`);
  });

  // ---- a new one, from a step of the job card or for the whole job ----
  app.get('/orders/:id/outwork', gate, (req, res) => {
    const o = visible(db, req), all = stepsOf(db, o.id), s = all.find(x => x.id === Number(req.query.step)), items = itemsOf(db, o.id), may = o.route === 'released' ? all.filter(x => x.kind === 'work' && !['done', 'skipped'].includes(x.status) && !outworkAt(db, x.id)) : [];
    if (!(o.status in STAGES) || o.status === 'delivered') throw new UserError(t('This job is not in production'));
    if (may.length && !s && req.query.step === undefined) return res.page(t('Send work outside'), html`<p class="sub"><a href="/orders/${o.id}">${o.title}</a></p><h1>${t('Which work goes out?')}</h1><div class="card"><div class="actions">${may.map(x => html`<a class="btn ghost" href="?step=${x.id}">${t(x.name)}${items.length > 1 && x.item && ` · ${x.item}`}</a>`)}<a class="btn ghost" href="?step=0">${t('Something else, or the whole job')}</a></div></div>`);
    const l = s && lookAt(all, s), q = s ? isCounted(s) ? Math.max(l.left, 0) || s.plan_in : 1 : items[0]?.qty, sups = db.all("SELECT id, name, lead_days FROM parties WHERE kind='supplier' AND active=1 ORDER BY name"), chosen = sups.find(x => x.id === s?.supplier_id);
    // What each place would charge for this amount, where a rate is charged by something we can count here.
    const count = { job: 1, piece: q, kpiece: q, sheet: s?.unit === 'sheets' ? q : undefined, ksheet: s?.unit === 'sheets' ? q : undefined }, rates = s?.operation_id && prices(req.user) ? currentRates(db, req.today).filter(r => r.operation_id === s.operation_id && count[r.basis] !== undefined && r.from_qty <= count[r.basis]) : [];
    const costs = [...new Set(rates.map(r => r.supplier ?? r.machine ?? t('Our press')))].map(name => { const mine = rates.filter(r => (r.supplier ?? r.machine ?? t('Our press')) === name), best = [...new Set(mine.map(r => r.basis))].map(b => mine.filter(r => r.basis === b).sort((a, c) => c.from_qty - a.from_qty)[0]); return { name, sum: best.reduce((a, r) => a + charge(r, count[r.basis]), 0), how: best.map(r => t(BASES[r.basis][0])).join(' + ') }; }).sort((a, b) => a.sum - b.sum);
    res.page(t('Send work outside'), html`<p class="sub"><a href="/orders/${o.id}">${n(orderNo(o.id))} · ${o.title}</a></p><h1>${t('Send work outside')}</h1>
      ${costs.length > 0 && html`<section class="card"><h2>${t('What it costs, by your rates')}</h2>${table([t('Done by'), t('Charged'), t('Cost for {0}', q)], costs.map((c, i) => html`<tr><td>${c.name}</td><td>${c.how}</td><td>${cash(req, c.sum)} ${i === 0 && costs.length > 1 && html`<b class="good">${t('cheapest')}</b>`}</td></tr>`))}</section>`}
      <form method="post" class="card">${s && html`<input type="hidden" name="step" value="${s.id}">`}<div class="grid">${field(t('What should they do?'), input('what', s ? t(s.name) : '', { required: true, placeholder: t('Example: Hot foil on the logo') }))}${field(t('Supplier'), select('supplier_id', [['', t('Choose a supplier')], ...sups.map(x => [x.id, x.name])], chosen?.id, { required: true }), html`<a href="/suppliers#add">${t('Add supplier')}</a>`)}
        ${field(t('Quantity'), numInput('qty', q, { required: true }))}${s ? html`<input type="hidden" name="unit" value="${s.unit}">` : field(t('Unit'), select('unit', [['pcs', t('pcs')], ['sheets', t('sheets')], ['m', t('m')]]))}${field(t('Promised for'), input('due', chosen?.lead_days != null ? plusDays(req.today, chosen.lead_days) : '', { type: 'date' }))}
        ${prices(req.user) && html`${field(t('Agreed price'), numInput('price'), `${req.s.currency}, ${t('before VAT')}`)}${field(t('The price is'), select('basis', Object.entries(PER).map(([k, v]) => [k, t(v)])))}`}${field(t('What goes with it'), input('goods', s?.die_id && can(req.user, 'viewdies') ? `${t('Die')} ${dieNo(s.die_id)}` : '', { placeholder: t('Example: printed sheets, die, film') }))}</div><button class="btn big">${t('Next: send it')}</button></form>`);
  });
  app.post('/orders/:id/outwork', gate, (req, res) => {
    const id = db.tx(() => {
      const b = req.body, o = visible(db, req), all = stepsOf(db, o.id), s = b.step ? all.find(x => x.id === Number(b.step)) ?? (() => { throw new UserError(t('Record not found'), 404); })() : null, sup = db.get("SELECT * FROM parties WHERE id=? AND kind='supplier'", Number(b.supplier_id));
      if (!sup) throw new UserError(t('Choose a supplier'));
      if (!(o.status in STAGES) || o.status === 'delivered') throw new UserError(t('This job is not in production'));
      if (s) {
        if (o.route !== 'released' || s.kind !== 'work' || ['done', 'skipped'].includes(s.status)) throw new UserError(t('This step is already finished'));
        const was = outworkAt(db, s.id); if (was) return was.id; // pressed twice
        if (s.status === 'running') throw new UserError(t('Pause this step first, or finish it'));
        if (s.supplier_id !== sup.id) db.update('job_steps', s.id, { supplier_id: sup.id, machine_id: null });
      }
      const price = prices(req.user) ? num(b.price, t('Agreed price'), { empty: null }) : null;
      return db.insert('outwork', { order_id: o.id, step_id: s?.id ?? null, supplier_id: sup.id, what: str(b.what, t('What should they do?')), qty: whole(b.qty, t('Quantity'), { min: 1, empty: undefined }), unit: s?.unit ?? oneOf(b.unit, ['pcs', 'sheets', 'm'], t('Unit')), basis: b.basis ? oneOf(b.basis, Object.keys(PER), t('The price is')) : 'job', price: price == null ? null : Math.round(price * 1e6),
        due: date(b.due, t('Promised for'), { required: false }) || (sup.lead_days == null ? '' : plusDays(req.today, sup.lead_days)), goods: str(b.goods, t('What goes with it'), { required: false, max: 500 }), user_id: req.user.id, at: req.now });
    });
    res.redirect(`/outwork/${id}`);
  });

  app.get('/outwork/:id', stage, (req, res) => {
    const w = find(req), sees = prices(req.user), go = `/outwork/${w.id}`, moves = db.all('SELECT m.*, u.name who FROM outwork_moves m JOIN users u ON u.id=m.user_id WHERE outwork_id=? ORDER BY m.id', w.id), bills = sees ? db.all('SELECT * FROM bills WHERE outwork_id=? ORDER BY id', w.id) : [], live = bills.some(b => !b.void_at), open = w.status === 'open', to = Math.max(0, w.qty - w.sent), sum = agreed(w, req.s.dec), o = db.get('SELECT * FROM orders WHERE id=?', w.order_id), stop = w.step_id ? canWork(o) : o.status === 'cancelled' ? t('This job is not in production') : null;
    const one = w.step_id && !isCounted(stepsOf(db, w.order_id).find(s => s.id === w.step_id));
    res.page(outNo(w.id), html`<div class="head"><div><p class="sub"><a href="/orders/${w.order_id}#tab-production">${n(orderNo(w.order_id))} · ${w.job}</a></p><h1>${w.what} · ${w.supplier}</h1><p class="sub">${n(outNo(w.id))}${w.phone && html` · ${n(w.phone)}`}${w.due && html` · ${t('Promised for')} <span class="${open && w.due < req.today ? 'late' : ''}">${n(w.due)}</span>`}</p></div><div class="actions">${badge(w)}<a class="btn ghost" href="${go}/print">${t('Print the slip')}</a></div></div>
      ${stop && open && html`<p class="stamp">${stop}</p>`}
      <dl class="facts"><div><dt>${t('To do')}</dt><dd>${n(w.qty)} ${unitName(w.unit)}</dd></div><div><dt>${t('Sent')}</dt><dd>${n(w.sent)}</dd></div><div><dt>${t('Good')}</dt><dd>${n(w.good)}</dd></div><div class="${w.bad ? 'late' : ''}"><dt>${t('Bad')}</dt><dd>${n(w.bad)}</dd></div><div class="${w.lost ? 'late' : ''}"><dt>${t('Lost')}</dt><dd>${n(w.lost)}</dd></div><div><dt>${t('Still there')}</dt><dd>${n(w.there)}</dd></div></dl>
      ${w.goods && html`<p class="card">${t('What goes with it')}: ${w.goods}</p>`}
      ${open && w.there > 0 && html`<form method="post" action="${go}/back" class="card counting"><h2>${t('It came back')}</h2>${key()}${one ? html`<input type="hidden" name="good" value="${w.there}">` : html`<div class="grid">${field(t('Good'), numInput('good', w.there, { class: 'huge' }), unitName(w.unit))}${field(t('Bad'), numInput('bad', '', { class: 'huge' }), unitName(w.unit))}${field(t('Lost'), numInput('lost', '', { class: 'huge' }), unitName(w.unit))}</div>`}<div class="grid">${field(t('Why bad or lost'), input('reason'))}${field(t('Their delivery note'), input('doc'))}</div><button class="btn huge go">${t('Save what came back')}</button></form>`}
      ${open && to > 0 && html`<form method="post" action="${go}/send" class="card ${w.there > 0 ? '' : 'counting'}"><h2>${w.sent ? t('Send more') : t('Send out')}</h2>${key()}<div class="row">${one ? html`<input type="hidden" name="qty" value="1">` : field(t('Quantity that goes out'), numInput('qty', to, { required: true }), unitName(w.unit))}${field(t('Driver or note'), input('doc'))}<button class="btn ${w.there > 0 ? 'ghost' : 'big go'}">${t('It has left')}</button></div></form>`}
      ${open && w.sent > 0 && w.there === 0 && html`<section class="card"><p>${t('Everything that went out is accounted for.')}</p>${post(`${go}/finish`, t('Finish this work'), { cls: 'btn' })}</section>`}
      ${sees && w.status !== 'cancelled' && html`<section class="card" id="bill"><h2>${t('Price and supplier invoice')}</h2><p>${t('Agreed price')}: <b>${w.price == null ? t('price not known') : html`${n(w.price / 1e6)} ${req.s.currency}`}</b> ${w.price != null && html`<span class="sub">${t(PER[w.basis])}</span>`}${sum != null && w.basis !== 'job' && w.good > 0 && html` · ${t('for the good ones')}: <b>${cash(req, sum)}</b>`}</p>
        ${bills.length > 0 && table([t('No.'), t('Date'), t('Amount'), t('VAT'), t('Difference'), t('Note'), ''], bills.map(b => html`<tr class="${b.void_at ? 'void' : ''}"><td>${n(b.no)}</td><td>${n(b.date)}</td><td>${money(req, b.amount)}</td><td>${b.vat > 0 && money(req, b.vat)}</td><td>${b.diff !== 0 && money(req, b.diff)}</td><td>${b.note}</td><td>${b.void_at ? t('Cancelled') : can(req.user, 'purchase') && post(`/bills/${b.id}/void`, t('Cancel'), { cls: 'link danger', confirm: t('Cancel this supplier invoice?') })}</td></tr>`))}
        ${can(req.user, 'purchase') && w.sent > 0 && html`<details class="quick" ${!live && w.good > 0 && html`open`}><summary>${t('Enter the invoice')}</summary><form method="post" action="${go}/bill" class="row">${field(t('Supplier invoice number'), input('no', '', { required: true }))}${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${field(t('Total before VAT'), numInput('amount', !live && sum != null ? sum / 1000 : '', { required: true }), req.s.currency)}${field(t('VAT on it'), numInput('vat'), t('Empty means none'))}${field(t('Note'), input('note'), t('needed when the amount is different'))}<button class="btn">${t('Save the invoice')}</button></form><p class="sub">${t('It is added to the supplier’s account and to the cost of this job. Do not enter it again under Expenses.')}</p></details>`}</section>`}
      ${moves.length > 0 && html`<section class="card"><h2>${t('What happened')}</h2>${table([t('Date'), t('What happened'), t('Sent'), t('Good'), t('Bad'), t('Lost'), t('Note'), t('User'), ''], moves.map(m => html`<tr class="${m.void ? 'void' : ''}"><td>${n(m.date)}</td><td>${m.kind === 'sent' ? t('Sent out') : t('Came back')}</td><td>${m.qty > 0 && n(m.qty)}</td><td>${m.good > 0 && n(m.good)}</td><td>${m.bad > 0 && n(m.bad)}</td><td>${m.lost > 0 && n(m.lost)}</td><td>${[m.reason, m.doc].filter(Boolean).join(' · ')}</td><td>${m.who}</td><td>${open && !m.void && gate_(req.user) && post(`/outwork/moves/${m.id}/void`, t('Undo'), { confirm: t('Take this line back?') })}</td></tr>`))}</section>`}
      ${open && w.sent === 0 && gate_(req.user) && post(`${go}/cancel`, t('Cancel this outside work'), { cls: 'link danger', confirm: t('Cancel this outside work?') })}`);
  });
  const gate_ = u => seesOutwork(u);
  const once = (req, fn) => db.tx(() => { const k = str(req.body.key, 'key', { required: false, max: 60 }) || null, w = find(req); if (k && db.get('SELECT 1 FROM outwork_moves WHERE key=?', k)) return; if (w.status !== 'open') throw new UserError(t('This outside work is already closed')); fn(w, k); });
  const stepOf = w => w.step_id && stepsOf(db, w.order_id).find(s => s.id === w.step_id);

  app.post('/outwork/:id/send', stage, (req, res) => {
    once(req, (w, k) => {
      const q = whole(req.body.qty, t('Quantity that goes out'), { min: 1, empty: undefined }), s = stepOf(w);
      if (q > w.qty - w.sent) throw new UserError(t('Only {0} are left to send', w.qty - w.sent));
      if (s) {
        const left = lookAt(stepsOf(db, w.order_id), s).left;
        if (isCounted(s) && q + w.there > left) throw new UserError(t('Only {0} have arrived at this step and are not sent yet', Math.max(0, left - w.there)));
        act(db, req, s.id, 'start', { reason: outNo(w.id) });
      } else if (!(db.get('SELECT status v FROM orders WHERE id=?', w.order_id).v in STAGES)) throw new UserError(t('This job is not in production'));
      db.insert('outwork_moves', { outwork_id: w.id, kind: 'sent', qty: q, doc: str(req.body.doc, t('Note'), { required: false }), key: k, date: req.today, user_id: req.user.id, at: req.now });
    });
    res.redirect(`/outwork/${req.params.id}`);
  });
  // The step is finished as soon as nothing is left of it, here or there.
  const close = (req, w) => {
    const s = stepOf(w), l = s && lookAt(stepsOf(db, w.order_id), s);
    db.update('outwork', w.id, { status: 'done' });
    if (s && !['done', 'skipped'].includes(s.status) && l.ended && l.left <= 0) act(db, req, s.id, 'done', {});
  };
  app.post('/outwork/:id/back', stage, (req, res) => {
    once(req, (w, k) => {
      const b = req.body, good = whole(b.good, t('Good')), bad = whole(b.bad, t('Bad')), lost = whole(b.lost, t('Lost')), reason = str(b.reason, t('Why bad or lost'), { required: false }), sum = good + bad + lost, s = stepOf(w);
      if (!sum) throw new UserError(t('Enter how many came back'));
      if (sum > w.there) throw new UserError(t('Only {0} are still there. More cannot come back.', w.there));
      if (bad + lost && !reason) throw new UserError(t('Write why pieces are bad or lost'));
      db.insert('outwork_moves', { outwork_id: w.id, kind: 'back', good, bad, lost, reason, doc: str(b.doc, t('Their delivery note'), { required: false }), key: k, date: req.today, user_id: req.user.id, at: req.now });
      if (s && isCounted(s)) act(db, req, s.id, 'report', { good, bad: bad + lost, reason: reason && `${outNo(w.id)}: ${reason}` });
      if (sum === w.there && w.sent >= w.qty) close(req, w);
    });
    res.redirect(`/outwork/${req.params.id}`);
  });
  app.post('/outwork/:id/finish', stage, (req, res) => { once(req, w => { if (!w.sent || w.there) throw new UserError(t('{0} are still there', w.there)); close(req, w); }); res.redirect(`/outwork/${req.params.id}`); });
  app.post('/outwork/:id/cancel', gate, (req, res) => { once(req, w => { if (w.sent) throw new UserError(t('Something has already been sent')); db.update('outwork', w.id, { status: 'cancelled' }); }); res.redirect(`/orders/${find(req).order_id}#tab-production`); });
  app.post('/outwork/moves/:id/void', gate, (req, res) => {
    const id = db.tx(() => {
      const m = db.get('SELECT * FROM outwork_moves WHERE id=? AND void=0', req.params.id) ?? (() => { throw new UserError(t('Record not found'), 404); })();
      req.params.id = m.outwork_id; const w = find(req), s = stepOf(w);
      if (w.status !== 'open') throw new UserError(t('This outside work is already closed'));
      if (m.qty > w.there) throw new UserError(t('Part of it has already come back'));
      if (m.kind === 'back' && s && isCounted(s)) correct(db, req, s.id, s.good - m.good, s.bad - m.bad - m.lost, t('Line taken back on {0}', outNo(w.id)));
      db.update('outwork_moves', m.id, { void: 1 });
      return w.id;
    });
    res.redirect(`/outwork/${id}`);
  });
  app.post('/outwork/:id/bill', need('purchase'), (req, res) => {
    db.tx(() => {
      const b = req.body, w = find(req), amount = toMills(num(b.amount, t('Total before VAT')), req.s.dec), before = db.get('SELECT COALESCE(SUM(amount),0) v FROM bills WHERE outwork_id=? AND void_at IS NULL', w.id).v, sum = agreed(w, req.s.dec), diff = sum == null ? 0 : amount + before - sum, note = str(b.note, t('Note'), { required: false });
      if (w.status === 'cancelled' || !w.sent) throw new UserError(t('Nothing was sent yet'));
      if (diff && !note) throw new UserError(t('The invoice is {0} {1} different from the agreed price. Write why, or ask the supplier to correct it.', fmt(diff, req.s.dec), req.s.currency));
      try { db.insert('bills', { supplier_id: w.supplier_id, outwork_id: w.id, no: str(b.no, t('Supplier invoice number')), date: date(b.date, t('Date')), amount, vat: readVat(b, req, amount), diff, note, user_id: req.user.id, at: req.now }); } catch (e) { if (/UNIQUE/.test(e.message)) throw new UserError(t('Invoice {0} of this supplier is already entered', b.no)); throw e; }
    });
    res.redirect(`/outwork/${req.params.id}`);
  });
  // The supplier must not learn who the customer is, so only our own numbers are on it.
  app.get('/outwork/:id/print', stage, (req, res) => {
    const w = find(req), s = stepOf(w);
    res.page(outNo(w.id), html`<div class="tools"><button class="btn" data-print>${t('Print')}</button> <a href="/outwork/${w.id}">${t('Back')}</a></div><article class="paper"><header><div><h2>${req.s.name}</h2><p>${req.s.address}</p><p>${n(req.s.phone ?? '')}</p></div><div><h1>${t('Work order')}</h1><p>${t('No.')}: ${n(outNo(w.id))}</p><p>${t('Date')}: ${n(req.today)}</p><p>${t('Our job number')}: ${n(orderNo(w.order_id))}</p></div></header><i class="bar"></i>
      <p class="to">${t('To:')} <b>${w.supplier}</b> ${n(w.phone)}</p><table><thead><tr><th>${t('Work')}</th><th>${t('Quantity')}</th><th>${t('Needed back on')}</th></tr></thead><tbody><tr><td>${w.what}${s?.note && html`<br><small>${s.note}</small>`}</td><td>${n(w.qty)} ${unitName(w.unit)}</td><td>${n(w.due)}</td></tr></tbody></table>
      ${w.goods && html`<p>${t('What goes with it')}: <b>${w.goods}</b></p>`}<p>${t('Please return everything: good pieces, bad pieces and leftovers. Count them when they arrive and tell us at once if something is missing.')}</p><div class="signs"><div>${t('Handed over by')}</div><div>${t('Received by')}</div></div></article>`, { print: true });
  });
}
// On the page of a job.
export function outworkPanel(req, db, o) {
  const list = outworkOf(db, o.id), may = seesOutwork(req.user) && ['design', 'printing', 'finishing', 'ready'].includes(o.status) && o.route !== 'draft';
  return (list.length > 0 || may) && html`<section class="card" data-tab="production"><div class="head"><h2>${t('Work done outside')}</h2>${may && html`<a class="btn ghost" href="/orders/${o.id}/outwork">${t('Send work outside')}</a>`}</div>
    ${table([t('Number'), t('Work'), t('Supplier'), t('Good'), t('Still there'), t('Promised for')], list.map(w => html`<tr><td>${seesOutwork(req.user) || can(req.user, 'store') ? html`<a href="/outwork/${w.id}">${n(outNo(w.id))}</a>` : n(outNo(w.id))}</td><td>${w.what}</td><td>${w.supplier}</td><td>${n(w.good)}</td><td>${n(w.there)}</td><td class="${w.status === 'open' && w.due && w.due < req.today ? 'late' : ''}">${n(w.due)}</td></tr>`), t('Nothing is outside now'))}</section>`;
}
