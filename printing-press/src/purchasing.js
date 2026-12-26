import { t } from '../public/i18n.js';
import { randomUUID } from 'node:crypto';
import { UserError, html, str, num, date, toMills, roundMills, can, jobScope, readVat } from './util.js';
import { need } from './auth.js';
import { unitSelect, toBase } from './masters.js';
import { asksAbove, ask, onApproved, onRefused, dropAsks, approvalCard } from './approvals.js';
import { stockOf, materialOf, placesOf, placeField, readPlace, round, trim, keeps } from './stock.js';
import { plusDays, daysBetween } from './schedule.js';
import { orderNo, field, input, numInput, select, table, post, money, cash, n, fmt } from './layout.js';

/* Buying: somebody asks, suppliers give prices (offers), an order goes out, goods arrive in one or more parts, the supplier's invoice is compared with them.
   Goods are owed for from the day they arrive, at the price of the order; the invoice then only changes that by the difference. */
export const PO = { draft: 'Draft', waiting: 'Waiting for approval', open: 'Ordered', closed: 'Arrived', cancelled: 'Cancelled' };
export const poNo = id => `PO-${String(id).padStart(4, '0')}`;
const amountOf = l => l.price == null ? null : l.price * l.qty / 1000;
const LINES = `SELECT l.*, m.name material, m.unit, o.title job, o.due FROM stock_orders l JOIN materials m ON m.id=l.material_id LEFT JOIN orders o ON o.id=l.order_id WHERE po_id=? ORDER BY l.id`;
const suppliersOf = (db, id) => db.all("SELECT id, name FROM parties WHERE kind='supplier' AND (active=1 OR id=?) ORDER BY name", id ?? 0);
const pickSupplier = (db, v) => db.get("SELECT * FROM parties WHERE id=? AND kind='supplier'", Number(v)) ?? (() => { throw new UserError(t('Choose a supplier')); })();
export const offersOf = (db, material, today) => db.all("SELECT f.*, p.name supplier, p.lead_days usual FROM offers f JOIN parties p ON p.id=f.supplier_id WHERE material_id=? AND (until='' OR until>=?) AND p.active=1 ORDER BY price, f.id DESC", material, today);
const bestOffer = (db, material, q, today) => offersOf(db, material, today).find(f => f.qty <= q);

export function purchasingRoutes(app, db) {
  const office = need('purchase'), store = need('purchase', 'store'), maker = need('purchase', 'use');
  const find = id => db.get('SELECT x.*, p.name supplier, p.phone, p.email, p.lead_days, u.name who FROM purchase_orders x JOIN parties p ON p.id=x.supplier_id JOIN users u ON u.id=x.user_id WHERE x.id=?', id) ?? (() => { throw new UserError(t('Record not found'), 404); })();
  const lines = id => db.all(LINES, id), total = list => list.some(l => l.price == null) ? null : list.reduce((a, l) => a + amountOf(l), 0);
  const jobsFor = req => db.all(`SELECT o.id, o.title, p.name customer FROM orders o JOIN parties p ON p.id=o.customer_id WHERE status NOT IN ('quote','delivered','cancelled') ${jobScope(req.user)} ORDER BY o.id DESC`);
  const readJob = (req, v) => { if (!v) return null; const o = db.get(`SELECT id, status FROM orders o WHERE id=? ${jobScope(req.user)}`, Number(v)); if (!o || o.status === 'cancelled') throw new UserError(t('Order not found')); return o.id; };
  const buyable = id => { const m = materialOf(db, Number(id)); if (m.owner_id) throw new UserError(t('This material belongs to a customer, so it is not bought')); return m; };
  const stamp = x => html`<span class="badge p-${x.status}">${t(PO[x.status])}</span>`;
  const jobLink = l => l.order_id ? html`<a href="/orders/${l.order_id}">${n(orderNo(l.order_id))} ${l.job}</a>` : t('General stock');

  // Quantity and price as typed, in any unit the material can be counted in. The price is kept for one stock unit, in millionths.
  const readLine = (req, b) => {
    const m = buyable(b.material_id), typed = num(b.qty, t('Qty'), { min: 0.001 }), qty = round(toBase(m, typed, b.in)), price = num(b.price, t('Price for one'), { empty: null });
    return { material_id: m.id, order_id: readJob(req, b.order_id), qty, price: price == null ? bestOffer(db, m.id, qty, req.today)?.price ?? null : Math.round(price * 1e6 * typed / qty), expected: date(b.expected, t('Expected on'), { required: false }) || null, note: str(b.note, t('Note'), { required: false }) };
  };
  const newOrder = (req, supplier) => db.insert('purchase_orders', { supplier_id: supplier, date: req.today, user_id: req.user.id, at: req.now });
  const addLine = (req, po, row) => db.insert('stock_orders', { ...row, supplier_id: po.supplier_id, po_id: po.id, date: req.today, user_id: req.user.id });
  // Sends the order, or asks for a yes first when the rules say so. An unknown price counts as above any limit.
  const send = (req, id) => {
    const po = find(id), list = lines(po.id), sum = total(list);
    if (po.status !== 'draft') return;
    if (!list.length) throw new UserError(t('Add at least one material'));
    const wait = asksAbove(req, 'purchase', sum ?? Infinity);
    if (wait) ask(db, req, 'purchase', { info: ['purchase', poNo(po.id), po.supplier, sum == null ? t('price not known') : `${fmt(sum, req.s.dec)} ${req.s.currency}`], data: { po: po.id, link: `/purchasing/${po.id}` }, reason: po.note });
    else openPo(req, po.id);
    if (wait) db.update('purchase_orders', po.id, { status: 'waiting' });
  };
  const openPo = (req, id) => {
    const po = find(id);
    for (const l of lines(id)) db.update('stock_orders', l.id, { status: 'open', expected: l.expected ?? (po.lead_days == null ? null : plusDays(req.today, po.lead_days)) });
    db.update('purchase_orders', id, { status: 'open', date: req.today });
  };
  const poOf = a => find(JSON.parse(a.data).po);
  onApproved.purchase = (req, a) => { const po = poOf(a); if (po.status === 'waiting') openPo(req, po.id); };
  onRefused.purchase = (req, a) => { const po = poOf(a); if (po.status === 'waiting') db.update('purchase_orders', po.id, { status: 'draft' }); };
  const settle = id => { if (!db.get("SELECT 1 FROM stock_orders WHERE po_id=? AND status='open'", id)) db.update('purchase_orders', id, { status: db.get('SELECT 1 FROM stock_orders WHERE po_id=? AND received>0', id) ? 'closed' : 'cancelled' }); };
  const freeRequests = id => { for (const r of db.all("SELECT r.id FROM purchase_requests r JOIN stock_orders l ON l.id=r.line_id WHERE l.po_id=? AND l.received=0 AND r.status='ordered'", id)) db.update('purchase_requests', r.id, { status: 'open', line_id: null }); };

  // ---- the list: what to buy, what is coming, what came ----
  app.get('/purchasing', store, (req, res) => {
    const u = req.user, buys = can(u, 'purchase'), mats = stockOf(db).filter(m => m.active && !m.owner_id), picked = mats.find(m => m.id === Number(req.query.material)), sups = suppliersOf(db);
    const asked = db.all("SELECT r.*, m.name material, m.unit, m.supplier_id, o.title job, u.name who FROM purchase_requests r JOIN materials m ON m.id=r.material_id JOIN users u ON u.id=r.user_id LEFT JOIN orders o ON o.id=r.order_id WHERE r.status='open' ORDER BY r.id");
    const coming = new Set(db.all("SELECT DISTINCT material_id v FROM stock_orders WHERE status IN ('draft','open')").map(x => x.v)), low = mats.filter(m => m.min_qty > 0 && m.free <= m.min_qty && !coming.has(m.id) && !asked.some(r => r.material_id === m.id));
    const all = (where, more = '') => db.all(`SELECT x.*, p.name supplier, (SELECT MIN(expected) FROM stock_orders WHERE po_id=x.id AND status='open') expected FROM purchase_orders x JOIN parties p ON p.id=x.supplier_id WHERE ${where} ORDER BY ${more || 'expected IS NULL, expected, x.id'}`);
    const row = x => { const l = lines(x.id), sum = total(l); return html`<tr><td><a href="/purchasing/${x.id}"><b>${n(poNo(x.id))}</b></a><br>${stamp(x)}</td><td>${x.supplier}</td><td>${l.map((y, i) => html`${i > 0 && html`<br>`}${y.material}: ${n(y.received > 0 && y.received < y.qty ? round(y.qty - y.received) : y.qty)} ${y.unit}${y.order_id && html` <span class="sub">${n(orderNo(y.order_id))} ${y.job}</span>`}`)}</td>${buys && html`<td>${sum != null && money(req, sum)}</td>`}<td class="${x.expected && x.expected < req.today ? 'late' : ''}">${n(x.status === 'open' ? x.expected ?? '' : x.date)}</td><td><a class="btn small ${x.status === 'open' ? '' : 'ghost'}" href="/purchasing/${x.id}">${x.status === 'open' ? t('Receive') : t('Open')}</a></td></tr>`; };
    const open = all("status='open'"), drafts = buys ? all("status IN ('draft','waiting')") : [], old = all("status IN ('closed','cancelled')", 'x.id DESC LIMIT 50'), head = [t('Number'), t('Supplier'), t('Materials'), ...buys ? [t('Amount')] : []];
    res.page(t('Purchase orders'), html`<div class="head"><h1>${t('Purchase orders')}</h1>${buys && html`<div class="actions"><a class="btn" href="#add">${t('Order stock')}</a><a class="btn ghost" href="/offers">${t('Compare suppliers')}</a><a class="btn ghost" href="/supplier-report">${t('How suppliers perform')}</a></div>`}</div>
      ${(asked.length > 0 || (buys && low.length > 0)) && html`<section class="card"><div class="head"><h2>${t('To buy')}</h2>${asked.length > 0 && buys && html`<a class="btn ghost" href="/purchase-requests/print">${t('Print a price request')}</a>`}</div>
        ${buys ? html`<form method="post" action="/purchase-requests/order">${table(['', t('Material'), t('Qty'), t('Why'), t('Supplier'), t('Price for one')], [...asked.map(r => ({ ...r, k: `r${r.id}` })), ...low.map(m => ({ k: `m${m.id}`, material: m.name, unit: m.unit, material_id: m.id, supplier_id: m.supplier_id, low: m }))].map(r => { const best = bestOffer(db, r.material_id, r.qty ?? 1e9, req.today); return html`<tr><td><input type="checkbox" name="on_${r.k}" value="1" ${!r.low && html`checked`} aria-label="${r.material}"></td><td><a href="/stock/${r.material_id}">${r.material}</a></td><td>${numInput(`q_${r.k}`, r.qty ?? '', { 'aria-label': t('Qty'), size: 8 })} ${r.unit}</td>
          <td>${r.low ? html`${t('Running low')}: ${n(r.low.free)} ${r.unit}` : html`${jobLink(r)}<br><span class="sub">${r.who} · ${n(r.at.slice(0, 10))}${r.note && ` · ${r.note}`}</span>`}</td><td>${select(`s_${r.k}`, [['', t('Choose a supplier')], ...sups.map(s => [s.id, s.name])], best?.supplier_id ?? r.supplier_id)}</td><td>${best ? html`${n(best.price / 1e6)}<br>` : ''}<a href="/offers?material=${r.material_id}">${t('Compare')}</a></td></tr>`; }))}
          <button class="btn">${t('Prepare the orders')}</button></form><p class="sub">${t('One order is made for each supplier. Nothing is sent until you press “Order now” on it.')}</p>${asked.map(r => html`<form id="x${r.id}" method="post" action="/purchase-requests/${r.id}/cancel" class="inline"><button class="link danger">${t('Do not buy: {0}', r.material)}</button></form> `)}`
          : table([t('Material'), t('Qty'), t('Why')], asked.map(r => html`<tr><td>${r.material}</td><td>${n(r.qty)} ${r.unit}</td><td>${jobLink(r)}</td></tr>`))}</section>`}
      ${drafts.length > 0 && html`<h2>${t('Not ordered yet')}</h2>${table([...head, t('Date'), ''], drafts.map(row))}`}
      <h2>${t('Waiting for delivery')}</h2>${table([...head, t('Expected on'), ''], open.map(row), t('Nothing on order'))}
      ${buys && html`<form method="post" class="card" id="add"><h2>${t('Order stock')}</h2><div class="grid">${field(t('Material'), select('material_id', [['', t('Choose a material')], ...mats.map(m => [m.id, `${m.name} (${m.free} ${m.unit})`])], req.query.material, { required: true }), html`<a href="/stock#add">${t('Add material')}</a>`)}${field(t('Qty'), numInput('qty', '', { required: true }))}${field(t('Unit'), unitSelect(picked))}
        ${field(t('Which job is it for?'), select('order_id', [['', t('General stock')], ...jobsFor(req).map(o => [o.id, `${orderNo(o.id)} ${o.title} · ${o.customer}`])], req.query.job))}
        ${field(t('Supplier'), select('supplier_id', [['', t('Choose a supplier')], ...sups.map(s => [s.id, s.name])], picked?.supplier_id, { required: true }), html`<a href="/suppliers#add">${t('Add supplier')}</a>`)}${field(t('Price for one'), numInput('price'), `${req.s.currency}, ${t('before VAT')}`)}
        ${field(t('Expected on'), input('expected', '', { type: 'date' }))}${field(t('Note'), input('note'))}</div><button class="btn">${t('Order now')}</button> <button class="btn ghost" name="draft" value="1">${t('Add more materials first')}</button></form>`}
      <h2>${t('Earlier orders')}</h2>${table([...head, t('Date'), ''], old.map(row), t('No records'))}`);
  });
  app.post('/purchasing', office, (req, res) => {
    const id = db.tx(() => { const s = pickSupplier(db, req.body.supplier_id), row = readLine(req, req.body), id = newOrder(req, s.id); addLine(req, { id, supplier_id: s.id }, row); if (!req.body.draft) send(req, id); return id; });
    res.redirect(`/purchasing/${id}`);
  });

  // ---- requests ----
  app.get('/purchase-requests/new', maker, (req, res) => {
    const m = buyable(req.query.material);
    res.page(t('Ask to buy'), html`<h1>${t('Ask to buy')}: ${m.name}</h1><p>${t('Free')}: <b>${n(m.free)}</b> ${m.unit}</p><form method="post" action="/purchase-requests" class="card row"><input type="hidden" name="material_id" value="${m.id}">${field(t('Qty'), numInput('qty', '', { required: true }), m.unit)}${field(t('Which job is it for?'), select('order_id', [['', t('General stock')], ...jobsFor(req).map(o => [o.id, `${orderNo(o.id)} ${o.title} · ${o.customer}`])]))}${field(t('Note'), input('note'))}<button class="btn">${t('Ask to buy')}</button></form>`);
  });
  app.post('/purchase-requests', maker, (req, res) => {
    const m = buyable(req.body.material_id), order = readJob(req, req.body.order_id);
    db.insert('purchase_requests', { material_id: m.id, qty: round(num(req.body.qty, t('Qty'), { min: 0.001 })), order_id: order, note: str(req.body.note, t('Note'), { required: false }), user_id: req.user.id, at: req.now });
    res.redirect(order ? `/orders/${order}#tab-stock` : `/stock/${m.id}`);
  });
  app.post('/purchase-requests/:id/cancel', office, (req, res) => { const r = db.get("SELECT id FROM purchase_requests WHERE id=? AND status='open'", req.params.id); if (r) db.update('purchase_requests', r.id, { status: 'cancelled' }); res.redirect('/purchasing'); });
  app.post('/purchase-requests/order', office, (req, res) => {
    const made = db.tx(() => {
      const b = req.body, made = new Map();
      for (const k of Object.keys(b).filter(k => /^on_[rm]\d+$/.test(k)).map(k => k.slice(3))) {
        const r = k[0] === 'r' ? db.get("SELECT * FROM purchase_requests WHERE id=? AND status='open'", Number(k.slice(1))) : { material_id: Number(k.slice(1)), order_id: null };
        if (!r) continue; // somebody ordered it a moment ago
        const m = buyable(r.material_id);
        if (!b[`s_${k}`]) throw new UserError(t('Choose the supplier of “{0}”', m.name));
        const s = pickSupplier(db, b[`s_${k}`]), qty = round(num(b[`q_${k}`], m.name, { min: 0.001 })), offer = offersOf(db, m.id, req.today).find(f => f.supplier_id === s.id && f.qty <= qty);
        if (!made.has(s.id)) made.set(s.id, newOrder(req, s.id));
        const line = addLine(req, { id: made.get(s.id), supplier_id: s.id }, { material_id: m.id, order_id: r.order_id, qty, price: offer?.price ?? null });
        if (r.id) db.update('purchase_requests', r.id, { status: 'ordered', line_id: line });
      }
      if (!made.size) throw new UserError(t('Tick what you want to buy'));
      return [...made.values()];
    });
    res.redirect(made.length === 1 ? `/purchasing/${made[0]}` : '/purchasing');
  });
  app.get('/purchase-requests/print', office, (req, res) => {
    const s = req.query.supplier ? pickSupplier(db, req.query.supplier) : null, rows = db.all("SELECT m.name, m.unit, SUM(r.qty) qty FROM purchase_requests r JOIN materials m ON m.id=r.material_id WHERE r.status='open' GROUP BY m.id ORDER BY m.name");
    res.page(t('Price request'), html`<div class="tools"><button class="btn" data-print>${t('Print')}</button> <form class="inline">${select('supplier', [['', t('Any supplier')], ...suppliersOf(db).map(x => [x.id, x.name])], s?.id ?? '', {})}<button class="btn ghost">${t('Show')}</button></form> <a href="/purchasing">${t('Back')}</a></div>
      <article class="paper"><header><div><h2>${req.s.name}</h2><p>${req.s.address}</p><p>${n(req.s.phone ?? '')}</p></div><div><h1>${t('Price request')}</h1><p>${n(req.today)}</p></div></header><i class="bar"></i>${s && html`<p class="to">${t('To:')} <b>${s.name}</b></p>`}<p>${t('Please send us your price and delivery time for:')}</p>
      <table><thead><tr>${[t('Material'), t('Quantity'), t('Price for one'), t('Delivery time')].map(h => html`<th>${h}</th>`)}</tr></thead><tbody>${rows.map(r => html`<tr><td>${r.name}</td><td>${n(r.qty)} ${r.unit}</td><td></td><td></td></tr>`)}</tbody></table></article>`, { print: true });
  });

  // ---- one order ----
  // Goods from before upgrade 7 have no receipt: their invoice total was typed when they arrived.
  // Goods sent back after their invoice also take back their share of its VAT.
  const vatOf = (bill, credit, dec) => { const b = bill && db.get('SELECT amount, vat FROM bills WHERE id=?', bill); return b && b.amount > 0 ? Math.min(b.vat, roundMills(b.vat * credit / b.amount, dec)) : 0; };
  const unbilled = id => db.all("SELECT v.* FROM moves v JOIN stock_orders l ON l.id=v.line_id WHERE l.po_id=? AND v.kind IN ('purchase','sendback') AND v.receipt_id IS NOT NULL AND v.bill_id IS NULL AND v.reversal_of IS NULL AND NOT EXISTS(SELECT 1 FROM moves r WHERE r.reversal_of=v.id) ORDER BY v.id", id);
  app.get('/purchasing/:id', store, (req, res) => {
    const x = find(req.params.id), buys = can(req.user, 'purchase'), list = lines(x.id), sum = total(list), go = `/purchasing/${x.id}`, open = list.filter(l => l.status === 'open'), got = db.all('SELECT r.*, u.name who FROM receipts r JOIN users u ON u.id=r.user_id WHERE po_id=? ORDER BY r.id DESC', x.id), came = db.all("SELECT v.*, m.name, m.unit, p.name place, EXISTS(SELECT 1 FROM moves r WHERE r.reversal_of=v.id) reversed FROM moves v JOIN stock_orders l ON l.id=v.line_id JOIN materials m ON m.id=v.material_id JOIN places p ON p.id=v.place_id WHERE l.po_id=? AND v.kind IN ('purchase','sendback') AND v.reversal_of IS NULL ORDER BY v.id", x.id);
    const owed = unbilled(x.id), due = owed.reduce((a, v) => a + v.payable, 0), bills = buys ? db.all('SELECT b.*, u.name who FROM bills b JOIN users u ON u.id=b.user_id WHERE po_id=? ORDER BY b.id', x.id) : [], waits = x.status === 'waiting' && db.get("SELECT a.*, u.name who FROM approvals a JOIN users u ON u.id=a.user_id WHERE a.kind='purchase' AND a.status='open' AND json_extract(a.data,'$.po')=?", x.id), mats = stockOf(db).filter(m => m.active && !m.owner_id);
    const back = list.filter(l => came.some(v => v.line_id === l.id && v.kind === 'purchase' && !v.reversed));
    res.page(poNo(x.id), html`<div class="head"><div><h1>${n(poNo(x.id))} · ${x.supplier}</h1><p class="sub">${n(x.date)} · ${x.who}${x.phone && html` · ${n(x.phone)}`}</p></div><div class="actions">${stamp(x)}${buys && x.status !== 'cancelled' && html`<a class="btn ghost" href="${go}/print">${t('Print')}</a>`}</div></div>
      ${waits && approvalCard(req, db, waits)}
      ${x.status === 'draft' && buys && html`<section class="next"><div><small>${t('Next step')}</small><h2>${list.length ? t('Check the order, then send it to the supplier.') : t('Add the materials to order.')}</h2></div>${list.length > 0 && html`<div class="actions">${post(`${go}/order`, t('Order now'), { cls: 'btn big' })}</div>`}</section>`}
      ${x.status === 'closed' && buys && owed.length > 0 && html`<section class="next"><div><small>${t('Next step')}</small><h2>${t('Has the supplier invoice come? Compare it with the goods.')}</h2></div><div class="actions"><a class="btn big" href="#bill">${t('Enter the invoice')}</a></div></section>`}
      ${open.length > 0 && html`<form method="post" action="${go}/receive" class="card" id="receive"><h2>${t('Receive goods')}</h2><input type="hidden" name="key" value="${randomUUID()}">
        ${table([t('Material'), t('Still to come'), t('Good, into stock'), t('Refused')], open.map(l => { const left = Math.max(0, round(l.qty - l.received)); return html`<tr><td>${l.material}${l.order_id && html`<br><span class="sub">${n(orderNo(l.order_id))} ${l.job}</span>`}</td><td>${n(left)} ${l.unit}</td><td>${numInput(`q_${l.id}`, left, { 'aria-label': t('Good, into stock') })}</td><td>${numInput(`bad_${l.id}`, '', { 'aria-label': t('Refused') })}</td></tr>`; }))}
        <div class="grid">${placeField(db)}${field(t('Supplier delivery note'), input('doc'))}${field(t('Why refused, or other note'), input('note'))}</div>
        ${buys && html`<details class="quick"><summary>${t('The invoice came with the goods')}</summary><div class="grid">${field(t('Supplier invoice number'), input('bill_no'))}${field(t('Purchase invoice total'), numInput('total'), `${req.s.currency}, ${t('before VAT')}`)}${field(t('VAT on it'), numInput('vat'), t('Empty means none'))}</div></details>`}
        <label class="tick"><input type="checkbox" name="over" value="1"> ${t('More came than ordered, and we keep it')}</label><button class="btn big">${t('Put into stock')}</button></form>`}
      <section class="card"><h2>${t('Ordered')}</h2>${table([t('Material'), t('For job'), t('Qty'), ...buys ? [t('Price for one'), t('Amount')] : [], t('Received'), t('Refused'), t('Expected on'), ''], list.map(l => html`<tr class="${l.status === 'cancelled' ? 'void' : ''}"><td><a href="/stock/${l.material_id}">${l.material}</a>${l.note && html`<br><span class="sub">${l.note}</span>`}</td><td>${jobLink(l)}</td><td>${n(l.qty)} ${l.unit}</td>${buys && html`<td>${l.price != null && n(l.price / 1e6)}</td><td>${l.price != null && money(req, amountOf(l))}</td>`}<td class="${l.status !== 'draft' && l.received < l.qty ? 'late' : ''}">${n(l.received)}</td><td>${l.rejected > 0 && n(l.rejected)}</td><td class="${l.status === 'open' && l.expected && l.expected < req.today ? 'late' : ''}">${n(l.expected ?? '')}</td><td>${x.status === 'draft' && buys && post(`${go}/lines/${l.id}/delete`, t('Remove'), { cls: 'link danger' })}</td></tr>`), t('No materials yet'))}
        ${buys && list.length > 0 && html`<p>${t('Total before VAT')}: <b>${sum == null ? t('price not known') : cash(req, sum)}</b></p>`}${buys && sum == null && list.length > 0 && !['closed', 'cancelled'].includes(x.status) && html`<p class="sub">${t('Without a price, these goods add no cost to jobs until you enter the supplier invoice.')}</p>`}${x.note && html`<p class="pre">${x.note}</p>`}
        ${buys && x.status === 'draft' && html`<details class="quick" ${!list.length && html`open`}><summary>${t('Add a material')}</summary><form method="post" action="${go}/lines" class="row">${field(t('Material'), select('material_id', [['', t('Choose a material')], ...mats.map(m => [m.id, `${m.name} (${m.free} ${m.unit})`])], '', { required: true }))}${field(t('Qty'), numInput('qty', '', { required: true }))}${field(t('Price for one'), numInput('price'), req.s.currency)}${field(t('Which job is it for?'), select('order_id', [['', t('General stock')], ...jobsFor(req).map(o => [o.id, `${orderNo(o.id)} ${o.title}`])]))}${field(t('Expected on'), input('expected', '', { type: 'date' }))}<button class="btn ghost">${t('Add')}</button></form></details>`}
        ${buys && ['draft', 'waiting', 'open'].includes(x.status) && html`<p>${list.some(l => l.received > 0) ? post(`${go}/close`, t('The rest will not come'), { cls: 'link', confirm: t('Close this order without the rest?') }) : post(`${go}/cancel`, t('Cancel this order'), { cls: 'link danger', confirm: t('Cancel this stock order?') })}</p>`}</section>
      ${came.length > 0 && html`<section class="card"><h2>${t('What came')}</h2>${table([t('Date'), t('Material'), t('Qty'), t('Place'), t('Supplier delivery note'), ...buys ? [t('Amount')] : [], ''], came.map(v => { const r = got.find(g => g.id === v.receipt_id); return html`<tr class="${v.reversed ? 'void' : ''}"><td>${n(v.date)}</td><td>${v.name}</td><td>${n(v.qty)} ${v.unit}</td><td>${t(v.place)}</td><td>${[r?.doc, r?.note, v.note].filter(Boolean).join(' · ')}</td>${buys && html`<td>${v.payable === 0 && !v.bill_id && list.find(l => l.id === v.line_id)?.price == null ? t('price not known') : money(req, v.payable)}</td>`}<td>${v.kind === 'sendback' ? t('Sent back to the supplier') : buys && !v.reversed && !v.bill_id && post(`/moves/${v.id}/reverse`, t('Undo'), { confirm: t('Reverse this movement?') })}</td></tr>`; }))}
        ${back.length > 0 && html`<details class="quick"><summary>${t('Send goods back to the supplier')}</summary><form method="post" action="${go}/back" class="row">${field(t('Material'), select('line', back.map(l => [l.id, l.material])))}${field(t('Qty'), numInput('qty', '', { required: true }))}${placeField(db)}${field(t('Why'), input('why', '', { required: true }))}${buys && field(t('Credit from the supplier'), numInput('credit'), t('empty: at the price you bought it for'))}<label class="tick"><input type="checkbox" name="again" value="1"> ${t('They will send new goods')}</label><button class="btn ghost">${t('Send back')}</button></form></details>`}</section>`}
      ${buys && (owed.length > 0 || bills.length > 0) && html`<section class="card" id="bill"><h2>${t('Supplier invoice')}</h2>${bills.length > 0 && table([t('No.'), t('Date'), t('Amount'), t('VAT'), t('Difference'), t('Note'), ''], bills.map(b => html`<tr class="${b.void_at ? 'void' : ''}"><td>${n(b.no)}</td><td>${n(b.date)}</td><td>${money(req, b.amount)}</td><td>${b.vat > 0 && money(req, b.vat)}</td><td class="${b.diff ? 'late' : ''}">${b.diff !== 0 && money(req, b.diff)}</td><td>${b.note}</td><td>${b.void_at ? t('Cancelled') : post(`/bills/${b.id}/void`, t('Cancel'), { cls: 'link danger', confirm: t('Cancel this supplier invoice?') })}</td></tr>`))}
        ${owed.length > 0 && html`<p>${t('Goods received and not invoiced yet')}: <b>${cash(req, due)}</b></p><form method="post" action="${go}/bill" class="row">${field(t('Supplier invoice number'), input('no', '', { required: true }))}${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${field(t('Total before VAT'), numInput('amount', '', { required: true }), req.s.currency)}${field(t('VAT on it'), numInput('vat'), t('Empty means none'))}${field(t('Note'), input('note'), t('needed when the amount is different'))}<button class="btn">${t('Save the invoice')}</button></form>`}</section>`}`);
  });
  const draft = id => { const x = find(id); if (x.status !== 'draft') throw new UserError(t('This order was already sent')); return x; };
  app.post('/purchasing/:id/lines', office, (req, res) => { db.tx(() => { const x = draft(req.params.id); addLine(req, x, readLine(req, req.body)); }); res.redirect(`/purchasing/${req.params.id}`); });
  app.post('/purchasing/:id/lines/:line/delete', office, (req, res) => {
    db.tx(() => { const x = draft(req.params.id), l = db.get('SELECT id FROM stock_orders WHERE id=? AND po_id=?', req.params.line, x.id); if (!l) return; for (const r of db.all('SELECT id FROM purchase_requests WHERE line_id=?', l.id)) db.update('purchase_requests', r.id, { status: 'open', line_id: null }); db.remove('stock_orders', l.id); });
    res.redirect(`/purchasing/${req.params.id}`);
  });
  app.post('/purchasing/:id/order', office, (req, res) => { db.tx(() => send(req, req.params.id)); res.redirect(`/purchasing/${req.params.id}`); });
  app.post('/purchasing/:id/cancel', office, (req, res) => {
    db.tx(() => {
      const x = find(req.params.id);
      if (!['draft', 'waiting', 'open'].includes(x.status) || lines(x.id).some(l => l.received > 0)) throw new UserError(t('This stock order is already closed'));
      freeRequests(x.id); for (const l of lines(x.id)) db.update('stock_orders', l.id, { status: 'cancelled' });
      db.update('purchase_orders', x.id, { status: 'cancelled' }); dropAsks(db, "kind='purchase' AND json_extract(data,'$.po')=?", x.id);
    });
    res.redirect(`/purchasing/${req.params.id}`);
  });
  app.post('/purchasing/:id/close', office, (req, res) => {
    db.tx(() => { const x = find(req.params.id); if (x.status !== 'open') throw new UserError(t('This stock order is already closed')); freeRequests(x.id); for (const l of lines(x.id).filter(l => l.status === 'open')) db.update('stock_orders', l.id, { status: l.received > 0 ? 'received' : 'cancelled' }); settle(x.id); });
    res.redirect(`/purchasing/${req.params.id}`);
  });

  // Splits an amount over rows by weight; the last one takes the rounding.
  const split = (sum, weights, dec) => { const all = weights.reduce((a, w) => a + w, 0); let left = sum; return weights.map((w, i) => { const v = i === weights.length - 1 ? left : all ? roundMills(sum * w / all, dec) : 0; left -= v; return v; }); };
  const newBill = (req, row) => { try { return db.insert('bills', { user_id: req.user.id, at: req.now, ...row }); } catch (e) { if (/UNIQUE/.test(e.message)) throw new UserError(t('Invoice {0} of this supplier is already entered', row.no)); throw e; } };
  app.post('/purchasing/:id/receive', store, (req, res) => {
    db.tx(() => {
      const b = req.body, key = str(b.key, 'key', { required: false, max: 60 }) || null, x = find(req.params.id), buys = can(req.user, 'purchase');
      if (key && db.get('SELECT 1 FROM receipts WHERE key=?', key)) return; // pressed twice
      const open = lines(x.id).filter(l => l.status === 'open');
      if (x.status !== 'open' || !open.length) throw new UserError(t('This stock order is already closed'));
      const got = open.map(l => ({ l, q: round(num(open.length === 1 && b.qty !== undefined ? b.qty : b[`q_${l.id}`], l.material, { empty: 0 })), bad: round(num(b[`bad_${l.id}`], l.material, { empty: 0 })) })).filter(g => g.q || g.bad), good = got.filter(g => g.q > 0), note = str(b.note, t('Note'), { required: false });
      if (!got.length) throw new UserError(t('Enter how much came'));
      for (const g of got) if (g.q > round(g.l.qty - g.l.received) && b.over !== '1') throw new UserError(t('“{0}”: only {1} {2} are still to come. Tick the box if you keep more.', g.l.material, round(g.l.qty - g.l.received), g.l.unit));
      if (got.some(g => g.bad) && !note) throw new UserError(t('Write why goods are refused'));
      const place = readPlace(db, b.place), typed = buys ? num(b.total, t('Purchase invoice total'), { empty: null }) : null, no = buys ? str(b.bill_no, t('Supplier invoice number'), { required: false }) : '';
      if (!no && b.vat) throw new UserError(t('Enter “{0}”', t('Supplier invoice number')));
      if (no && typed == null) throw new UserError(t('Enter “{0}”', t('Purchase invoice total')));
      if (typed != null && !good.length) throw new UserError(t('Enter how much came'));
      const worth = good.map(g => g.l.price == null ? 0 : roundMills(g.l.price * g.q / 1000, req.s.dec)), known = good.every(g => g.l.price != null && worth.some(w => w > 0)), sum = typed == null ? null : toMills(typed, req.s.dec), values = sum == null ? worth : split(sum, known ? worth : good.map(g => g.q), req.s.dec);
      const receipt = db.insert('receipts', { po_id: x.id, doc: str(b.doc, t('Supplier delivery note'), { required: false }), note, date: req.today, key, user_id: req.user.id, at: req.now }), bill = no ? newBill(req, { supplier_id: x.supplier_id, po_id: x.id, no, date: req.today, amount: sum, vat: readVat(b, req, sum) }) : null;
      good.forEach((g, i) => db.insert('moves', { material_id: g.l.material_id, kind: 'purchase', qty: g.q, value: values[i], payable: values[i], supplier_id: x.supplier_id, order_id: g.l.order_id, date: req.today, note: g.l.note, user_id: req.user.id, place_id: place, line_id: g.l.id, receipt_id: receipt, bill_id: bill }));
      for (const g of got) { const received = round(g.l.received + g.q); db.update('stock_orders', g.l.id, { received, rejected: round(g.l.rejected + g.bad), status: received >= g.l.qty ? 'received' : 'open' }); }
      settle(x.id);
    });
    res.redirect(`/purchasing/${req.params.id}`);
  });
  // The invoice is compared with what came. The difference goes to the stock that is still here; the part already used becomes a cost.
  app.post('/purchasing/:id/bill', office, (req, res) => {
    db.tx(() => {
      const b = req.body, x = find(req.params.id), rows = unbilled(x.id), amount = toMills(num(b.amount, t('Total before VAT')), req.s.dec), note = str(b.note, t('Note'), { required: false });
      if (!rows.length) throw new UserError(t('No goods are waiting for an invoice on this order'));
      const due = rows.reduce((a, v) => a + v.payable, 0), diff = amount - due;
      if (diff && !note) throw new UserError(t('The invoice is {0} {1} different from the goods received. Write why, or ask the supplier to correct it.', fmt(diff, req.s.dec), req.s.currency));
      const id = newBill(req, { supplier_id: x.supplier_id, po_id: x.id, no: str(b.no, t('Supplier invoice number')), date: date(b.date, t('Date')), amount, vat: readVat(b, req, amount), diff, note });
      for (const v of rows) db.update('moves', v.id, { bill_id: id });
      const came = rows.filter(v => v.kind === 'purchase');
      if (diff) split(diff, due > 0 ? came.map(v => v.payable) : came.map(v => v.qty), req.s.dec).forEach((d, i) => { if (d) price(req, came[i], d, { bill_id: id }); });
    });
    res.redirect(`/purchasing/${req.params.id}`);
  });
  const price = (req, v, d, row) => { const m = materialOf(db, v.material_id), here = v.qty > 0 ? Math.min(1, m.qty / v.qty) : 0; db.insert('moves', { material_id: m.id, kind: 'bill', qty: 0, value: m.qty > 0 ? Math.max(Math.round(d * here), -m.value) : 0, payable: d, supplier_id: v.supplier_id, line_id: v.line_id, date: req.today, user_id: req.user.id, ...row }); };
  app.post('/bills/:id/void', office, (req, res) => {
    const b = db.tx(() => {
      const b = db.get('SELECT * FROM bills WHERE id=? AND void_at IS NULL', req.params.id) ?? (() => { throw new UserError(t('Record not found'), 404); })();
      // VAT that a later return of these goods took back belongs to this invoice too.
      for (const v of db.all("SELECT s.* FROM moves s JOIN moves v ON v.id=s.of_move WHERE v.bill_id=? AND s.kind='sendback' AND s.vat<>0 AND NOT EXISTS(SELECT 1 FROM moves x WHERE x.of_move=s.id)", b.id)) db.insert('moves', { material_id: v.material_id, kind: 'bill', qty: 0, value: 0, payable: 0, vat: -v.vat, supplier_id: v.supplier_id, line_id: v.line_id, date: req.today, user_id: req.user.id, of_move: v.id });
      for (const v of db.all('SELECT * FROM moves WHERE bill_id=?', b.id)) if (v.kind === 'bill') { const m = materialOf(db, v.material_id); db.insert('moves', { material_id: v.material_id, kind: 'bill', qty: 0, value: m.qty > 0 ? Math.max(-v.value, -m.value) : 0, payable: -v.payable, supplier_id: v.supplier_id, line_id: v.line_id, date: req.today, user_id: req.user.id, reversal_of: v.id }); } else db.update('moves', v.id, { bill_id: null });
      db.update('bills', b.id, { void_at: req.now });
      return b;
    });
    res.redirect(b.po_id ? `/purchasing/${b.po_id}` : `/outwork/${b.outwork_id}`);
  });
  app.post('/purchasing/:id/back', store, (req, res) => {
    db.tx(() => {
      const b = req.body, x = find(req.params.id), l = lines(x.id).find(y => y.id === Number(b.line)) ?? (() => { throw new UserError(t('Record not found'), 404); })(), q = round(num(b.qty, t('Qty'), { min: 0.001 })), why = str(b.why, t('Why'));
      const from = db.all("SELECT v.*, v.qty + COALESCE((SELECT SUM(qty) FROM moves s WHERE s.of_move=v.id),0) rest FROM moves v WHERE line_id=? AND kind='purchase' AND reversal_of IS NULL AND NOT EXISTS(SELECT 1 FROM moves r WHERE r.reversal_of=v.id) ORDER BY id DESC", l.id).filter(v => round(v.rest) > 0), came = round(from.reduce((a, v) => a + v.rest, 0)), m = materialOf(db, l.material_id), have = placesOf(db, m.id), place = b.place ? readPlace(db, b.place) : have[0]?.id ?? 1;
      if (q > came) throw new UserError(t('Only {0} {1} came with this order', came, m.unit));
      if (q > Math.min(m.free, have.find(p => p.id === place)?.qty ?? 0)) throw new UserError(t('Only {1} {2} of “{0}” are free in this place', m.name, Math.min(m.free, have.find(p => p.id === place)?.qty ?? 0), m.unit));
      const typed = can(req.user, 'purchase') ? num(b.credit, t('Credit from the supplier'), { empty: null }) : null, parts = []; let left = q;
      for (const v of from) { if (left <= 0) break; const part = Math.min(left, round(v.rest)); parts.push({ v, part, cost: Math.round(v.payable * part / v.qty) }); left = round(left - part); }
      const credits = typed == null ? parts.map(p => roundMills(p.cost, req.s.dec)) : split(toMills(typed, req.s.dec), parts.map(p => p.part), req.s.dec);
      parts.forEach((p, i) => { const now = materialOf(db, m.id); db.insert('moves', { material_id: m.id, kind: 'sendback', qty: -p.part, value: p.part >= now.qty ? -now.value : -Math.min(p.cost, now.value), payable: -credits[i], vat: -vatOf(p.v.bill_id, credits[i], req.s.dec), supplier_id: x.supplier_id, date: req.today, note: why, user_id: req.user.id, place_id: place, line_id: l.id, receipt_id: p.v.receipt_id, of_move: p.v.id }); });
      if (b.again === '1') { db.update('stock_orders', l.id, { received: Math.max(0, round(l.received - q)), status: 'open' }); db.update('purchase_orders', x.id, { status: 'open' }); }
      trim(db, m.id);
    });
    res.redirect(`/purchasing/${req.params.id}`);
  });
  app.get('/purchasing/:id/print', office, (req, res) => {
    const x = find(req.params.id), list = lines(x.id).filter(l => l.status !== 'cancelled'), sum = total(list), s = db.get('SELECT * FROM parties WHERE id=?', x.supplier_id);
    res.page(poNo(x.id), html`<div class="tools"><button class="btn" data-print>${t('Print')}</button> <a href="/purchasing/${x.id}">${t('Back')}</a></div><article class="paper"><header><div><h2>${req.s.name}</h2><p>${req.s.address}</p><p>${n(req.s.phone ?? '')}</p>${req.s.tax_no && html`<p>${t('TRN:')} ${n(req.s.tax_no)}</p>`}</div><div><h1>${t('Purchase order')}</h1><p>${t('No.')}: ${n(poNo(x.id))}</p><p>${t('Date')}: ${n(x.date)}</p></div></header><i class="bar"></i>
      ${['draft', 'waiting'].includes(x.status) && html`<p class="stamp">${t('Draft, not ordered yet')}</p>`}<p class="to">${t('To:')} <b>${s.name}</b> ${n(s.phone)}${s.address && html`<br>${s.address}`}</p>
      <table><thead><tr>${[t('Material'), t('Quantity'), t('Price for one'), t('Amount'), t('Expected on')].map(h => html`<th>${h}</th>`)}</tr></thead><tbody>${list.map(l => html`<tr><td>${l.material}${l.note && html`<br><small>${l.note}</small>`}</td><td>${n(l.qty)} ${l.unit}</td><td>${l.price != null && n(l.price / 1e6)}</td><td>${l.price != null && money(req, amountOf(l))}</td><td>${n(l.expected ?? '')}</td></tr>`)}</tbody></table>${sum != null && html`<p>${t('Total before VAT')}: <b>${cash(req, sum)}</b></p>`}${x.note && html`<p class="pre">${x.note}</p>`}
      <p>${t('Deliver to')}: <b>${req.s.name}</b>, ${req.s.address}</p><div class="signs"><div>${t('Ordered by')}</div><div>${t('Confirmed by the supplier')}</div></div></article>`, { print: true });
  });

  // ---- supplier prices next to each other ----
  app.get('/offers', office, (req, res) => {
    const mats = stockOf(db).filter(m => m.active && !m.owner_id), m = mats.find(x => x.id === Number(req.query.material)), list = m ? offersOf(db, m.id, req.today) : [], past = m ? db.all("SELECT v.date, v.qty, v.value, p.name supplier FROM moves v JOIN parties p ON p.id=v.supplier_id WHERE v.material_id=? AND v.kind='purchase' AND v.reversal_of IS NULL AND NOT EXISTS(SELECT 1 FROM moves r WHERE r.reversal_of=v.id) ORDER BY v.id DESC LIMIT 20", m.id) : [], cheapest = Math.min(...list.map(f => f.price)), quickest = Math.min(...list.map(f => f.lead_days ?? f.usual ?? Infinity));
    res.page(t('Compare suppliers'), html`<h1>${t('Compare suppliers')}</h1><form class="filter">${select('material', [['', t('Choose a material')], ...mats.map(x => [x.id, x.name])], m?.id, { required: true })}<button class="btn ghost">${t('Show')}</button></form>
      ${m && html`<section class="card"><h2>${m.name}</h2>${table([t('Supplier'), t('Price for one'), t('From quantity'), t('Delivery time'), t('Valid until'), t('Note'), ''], list.map(f => { const d = f.lead_days ?? f.usual; return html`<tr><td>${f.supplier}</td><td>${n(f.price / 1e6)} ${f.price === cheapest && html`<b class="good">${t('cheapest')}</b>`}</td><td>${f.qty > 0 && n(f.qty)}</td><td>${d != null && html`${t('{0} days', d)} ${d === quickest && list.length > 1 && html`<b class="good">${t('fastest')}</b>`}`}</td><td>${n(f.until)}</td><td>${f.note}</td><td class="acts">${post('/purchasing', t('Order'), { cls: 'btn small', fields: { material_id: m.id, supplier_id: f.supplier_id, qty: Math.max(f.qty, 1), price: f.price / 1e6, draft: 1 } })} ${post(`/offers/${f.id}/delete`, t('Remove'), { cls: 'link danger', confirm: t('Remove this price?') })}</td></tr>`; }), t('No supplier prices yet'))}
        <h3>${t('Add a supplier price')}</h3><form method="post" action="/offers" class="row"><input type="hidden" name="material_id" value="${m.id}">${field(t('Supplier'), select('supplier_id', [['', t('Choose a supplier')], ...suppliersOf(db).map(s => [s.id, s.name])], '', { required: true }))}${field(t('Price'), numInput('price', '', { required: true }), `${req.s.currency}, ${t('before VAT')}`)}${field(t('for one'), unitSelect(m))}${field(t('From quantity'), numInput('qty'), m.unit)}${field(t('Delivery time'), numInput('lead_days'), t('days'))}${field(t('Valid until'), input('until', '', { type: 'date' }))}${field(t('Note'), input('note'))}<button class="btn">${t('Save')}</button></form></section>
      ${past.length > 0 && html`<section class="card"><h2>${t('What you paid before')}</h2>${table([t('Date'), t('Supplier'), t('Qty'), t('Price for one')], past.map(v => html`<tr><td>${n(v.date)}</td><td>${v.supplier}</td><td>${n(v.qty)} ${m.unit}</td><td>${n(v.value / v.qty / 1000)}</td></tr>`))}</section>`}`}`);
  });
  app.post('/offers', office, (req, res) => {
    const b = req.body, m = buyable(b.material_id), s = pickSupplier(db, b.supplier_id), days = num(b.lead_days, t('Delivery time'), { max: 365, empty: null });
    db.insert('offers', { material_id: m.id, supplier_id: s.id, price: Math.round(num(b.price, t('Price')) * 1e6 / toBase(m, 1, b.in)), qty: num(b.qty, t('From quantity'), { empty: 0 }), lead_days: days == null ? null : Math.round(days), until: date(b.until, t('Valid until'), { required: false }), note: str(b.note, t('Note'), { required: false }), date: req.today, user_id: req.user.id });
    res.redirect(`/offers?material=${m.id}`);
  });
  app.post('/offers/:id/delete', office, (req, res) => { const f = db.get('SELECT * FROM offers WHERE id=?', req.params.id); if (f) db.remove('offers', f.id); res.redirect(`/offers${f ? `?material=${f.material_id}` : ''}`); });

  // ---- how suppliers did, from what was recorded ----
  app.get('/supplier-report', office, (req, res) => {
    const from = req.query.from ? date(req.query.from, t('From')) : plusDays(req.today, -365), avg = l => l.length ? Math.round(l.reduce((a, x) => a + x, 0) / l.length * 10) / 10 : null, pct = (a, b) => b ? `${Math.round(a / b * 1000) / 10}%` : '';
    const rows = suppliersOf(db).map(s => {
      const goods = db.all("SELECT l.*, x.date ordered, (SELECT MIN(v.date) FROM moves v WHERE v.line_id=l.id AND kind='purchase' AND reversal_of IS NULL AND receipt_id IS NOT NULL) came FROM stock_orders l JOIN purchase_orders x ON x.id=l.po_id WHERE l.supplier_id=? AND l.status IN ('open','received') AND x.date>=?", s.id, from), came = goods.filter(l => l.came);
      const work = db.all("SELECT w.*, (SELECT MIN(date) FROM outwork_moves WHERE outwork_id=w.id AND kind='sent' AND void=0) sent, (SELECT MAX(date) FROM outwork_moves WHERE outwork_id=w.id AND kind='back' AND void=0) back, (SELECT COALESCE(SUM(good),0) FROM outwork_moves WHERE outwork_id=w.id AND void=0) good, (SELECT COALESCE(SUM(bad+lost),0) FROM outwork_moves WHERE outwork_id=w.id AND void=0) bad FROM outwork w WHERE supplier_id=? AND status<>'cancelled' AND substr(at,1,10)>=?", s.id, from), done = work.filter(w => w.status === 'done' && w.sent && w.back);
      const late = came.filter(l => l.expected && l.came > l.expected).length + done.filter(w => w.due && w.back > w.due).length, dated = came.filter(l => l.expected).length + done.filter(w => w.due).length, good = goods.reduce((a, l) => a + l.received, 0) + work.reduce((a, w) => a + w.good, 0), bad = goods.reduce((a, l) => a + l.rejected, 0) + work.reduce((a, w) => a + w.bad, 0);
      return { s, orders: new Set(goods.map(l => l.po_id)).size, work: work.length, days: avg(came.map(l => daysBetween(l.ordered, l.came))), workDays: avg(done.map(w => daysBetween(w.sent, w.back))), late, dated, bad: pct(bad, good + bad), spent: db.get("SELECT COALESCE(SUM(payable),0) v FROM moves WHERE supplier_id=? AND date>=?", s.id, from).v + db.get('SELECT COALESCE(SUM(amount),0) v FROM bills WHERE supplier_id=? AND outwork_id IS NOT NULL AND void_at IS NULL AND date>=?', s.id, from).v };
    }).filter(r => r.orders || r.work || r.spent);
    res.page(t('How suppliers perform'), html`<h1>${t('How suppliers perform')}</h1><form class="filter">${field(t('From'), input('from', from, { type: 'date' }))}<button class="btn ghost">${t('Show')}</button></form>
      ${table([t('Supplier'), t('Material orders'), t('Days until goods came'), t('Outside work'), t('Days until work came back'), t('Late'), t('Refused, bad or lost'), t('Bought for')], rows.map(r => html`<tr><td><a href="/suppliers/${r.s.id}">${r.s.name}</a></td><td>${n(r.orders)}</td><td>${r.days != null && n(r.days)}</td><td>${n(r.work)}</td><td>${r.workDays != null && n(r.workDays)}</td><td class="${r.late ? 'late' : ''}">${r.dated > 0 && t('{0} of {1}', r.late, r.dated)}</td><td>${n(r.bad)}</td><td>${money(req, r.spent)}</td></tr>`), t('No records'))}
      <p class="sub">${t('Counted from the dates and quantities you recorded. “Late” compares with the day that was promised.')}</p>`);
  });
}
