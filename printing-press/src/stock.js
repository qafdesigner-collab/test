import { t } from '../public/i18n.js';
import { UserError, html, str, num, date, toMills, MOVES, can, jobScope } from './util.js';
import { need } from './auth.js';
import { MASTERS, masterFields, readMaster, csvTools, historyOf, unitFactors, unitSelect, toBase, saveRates } from './masters.js';
import { orderNo, field, input, numInput, select, table, post, money, cash, n } from './layout.js';

const round = q => Math.round(q * 1000) / 1000;
const SQL = `SELECT m.*, COALESCE((SELECT ROUND(SUM(qty),3) FROM moves WHERE material_id=m.id),0) qty,
  COALESCE((SELECT SUM(value) FROM moves WHERE material_id=m.id),0) value FROM materials m`;
export const stockOf = db => db.all(`${SQL} ORDER BY name`);
// The price for quotations: the price list if it has one that has started, else the average cost of the stock. In millionths.
export function pricedStock(db, today) {
  const list = new Map(db.all('SELECT material_id, price FROM material_rates WHERE starts<=? ORDER BY starts, id', today).map(r => [r.material_id, r.price]));
  return stockOf(db).map(m => list.has(m.id) ? { ...m, price: list.get(m.id), price_from: 'list' } : { ...m, price: m.qty > 0 ? Math.round(m.value * 1000 / m.qty) : null, price_from: 'stock' });
}
const find = (db, id) => db.get(`${SQL} WHERE m.id=?`, id) ?? (() => { throw new UserError(t('Material not found'), 404); })();
// Value of taking q units out at average cost. Emptying the stock takes all remaining value, so no rounding residue stays.
const valueOut = (m, q) => q >= m.qty ? m.value : Math.round(m.value * q / m.qty);

export function useStock(db, req, id, q, link) {
  const m = find(db, id); q = round(q);
  if (q > m.qty) throw new UserError(t('Only {1} {2} of “{0}” available', m.name, m.qty, m.unit));
  db.insert('moves', { material_id: id, kind: 'use', qty: -q, value: -valueOut(m, q), date: req.today, user_id: req.user.id, ...link });
}

export function stockRoutes(app, db) {
  const office = need('purchase'), stock = need('stock');
  const spec = MASTERS.materials;
  const mform = (req, m, action) => html`<form method="post" action="${action}" class="card" ${!m.id && html`id="add"`}><h2>${m.id ? t('Edit material') : t('Add material')}</h2><div class="grid">${masterFields(db, req, spec, m)}
    ${!m.id && html`${field(t('Current quantity'), numInput('qty', 0))}${field(t('Unit cost'), numInput('cost', 0), req.s.currency)}`}</div><button class="btn">${t('Save')}</button></form>`;

  app.get('/stock', stock, (req, res) => {
    const isOffice = can(req.user, 'purchase'), off = req.query.off === '1', q = String(req.query.q ?? '').trim().toLowerCase(), rows = stockOf(db).filter(m => Boolean(m.active) !== off && (!q || `${m.name} ${m.brand} ${m.category}`.toLowerCase().includes(q)));
    res.page(t('Stock'), html`<div class="head"><h1>${t('Stock')}</h1>${isOffice && html`<dl class="facts"><div><dt>${t('Stock value')}</dt><dd>${cash(req, rows.reduce((sum, m) => sum + m.value, 0))}</dd></div></dl>`}</div>
      <form class="filter">${input('q', q, { type: 'search', placeholder: t('Search'), 'aria-label': t('Search') })}<button class="btn ghost">${t('Search')}</button><a href="/stock${off ? '' : '?off=1'}">${off ? t('Show active') : t('Show switched off')}</a></form>
      ${table([t('Material'), t('Available'), t('Alert level'), ...isOffice ? [t('Average cost'), t('Value')] : []], rows.map(m => html`<tr class="${m.min_qty > 0 && m.qty <= m.min_qty ? 'low' : ''}"><td><a href="/stock/${m.id}">${m.name}</a></td><td>${n(m.qty)} ${m.unit}</td><td>${n(m.min_qty)}</td>
      ${isOffice && html`<td>${m.qty > 0 && n(m.value / m.qty / 1000)}</td><td>${money(req, m.value)}</td>`}</tr>`), t('No materials yet'))}
      ${can(req.user, 'masters') && mform(req, {}, '/stock')}${csvTools(req, 'materials')}`);
  });
  app.post('/stock', need('masters'), (req, res) => {
    const id = db.tx(() => {
      const id = db.insert('materials', readMaster(db, req, spec, req.body)), q = round(num(req.body.qty, t('Qty'), { empty: 0 }));
      if (q > 0) db.insert('moves', { material_id: id, kind: 'opening', qty: q, value: Math.round(q * num(req.body.cost, t('Unit cost'), { empty: 0 }) * 1000), date: req.today, user_id: req.user.id });
      return id;
    });
    res.redirect(`/stock/${id}`);
  });
  // ---- price list ----
  const pricing = need('rates');
  app.get('/stock/prices', pricing, (req, res) => {
    const rows = pricedStock(db, req.today).filter(m => m.active), show = p => p == null ? '' : String(p / 1e6);
    res.page(t('Price list'), html`<h1>${t('Price list')}</h1><p class="sub">${t('The price of one unit used in new quotations. Without a price here, the average cost of your stock is used. Saved quotations never change.')}</p>
      ${rows.length ? html`<form method="post"><div class="row">${field(t('New prices apply from'), input('starts', req.today, { type: 'date', required: true }))}<button class="btn">${t('Save changed prices')}</button></div>${table([t('Material'), t('Unit'), t('Average stock cost'), t('Price now'), t('New price')], rows.map(m => html`<tr><td><a href="/stock/${m.id}">${m.name}</a></td><td>${m.unit}</td><td>${m.qty > 0 && n(show(Math.round(m.value * 1000 / m.qty)))}</td><td>${m.price_from === 'list' ? n(show(m.price)) : html`<span class="sub">${t('Average stock cost')}</span>`}</td><td>${numInput(`p_${m.id}`, '', { 'aria-label': m.name })}</td></tr>`), '')}</form>` : html`<p class="empty">${t('No materials yet')}</p>`}`);
  });
  app.post('/stock/prices', pricing, (req, res) => {
    const starts = date(req.body.starts, t('New prices apply from'));
    const list = Object.entries(req.body).filter(([k, v]) => /^p_\d+$/.test(k) && String(v).trim()).map(([k, v]) => { const m = find(db, Number(k.slice(2))); return { do: 'price', row: { material_id: m.id, price: Math.round(num(v, m.name, { max: 1e6 }) * 1e6), starts, user_id: req.user.id, at: req.now } }; });
    if (!list.length) return res.redirect('/stock/prices');
    saveRates(db)(req, list, ['prices', list.length], res, '/stock/prices');
  });

  app.get('/stock/:id', stock, (req, res) => {
    const m = find(db, req.params.id), isOffice = can(req.user, 'purchase');
    const moves = db.all(`SELECT v.*, u.name who, p.name supplier, EXISTS(SELECT 1 FROM moves r WHERE r.reversal_of=v.id) reversed FROM moves v JOIN users u ON u.id=v.user_id
      LEFT JOIN parties p ON p.id=v.supplier_id WHERE material_id=? ORDER BY v.id DESC LIMIT 200`, m.id);
    const sup = db.all("SELECT id,name FROM parties WHERE kind='supplier' AND active=1 ORDER BY name");
    const kg = unitFactors(m).kg, facts = [[t('Type'), m.category && t(m.category)], [t('Weight'), m.gsm && `${m.gsm} gsm`], [t('Size'), m.width && [m.width, m.height].filter(Boolean).join(' × ') + ` ${t('cm')}`], [t('Grain'), m.grain && t(spec.fields.find(x => x.k === 'grain').options[m.grain])], [t('Brand'), m.brand], [t('Weight of 1,000 {0}', m.unit), kg && `${Math.round(1e6 / kg) / 1000} kg`]].filter(x => x[1]);
    res.page(m.name, html`<div class="head"><h1>${m.name}</h1><dl class="facts"><div class="${m.min_qty > 0 && m.qty <= m.min_qty ? 'late' : ''}"><dt>${t('Available')}</dt><dd>${n(m.qty)} ${m.unit}</dd></div></dl></div>
      ${facts.length > 0 && html`<dl class="specs card">${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`}
      ${isOffice && html`<p><a class="btn" href="/purchasing?material=${m.id}#add">${t('Order stock')}</a></p><section class="card"><h2>${t('Purchase')}</h2><form method="post" action="/stock/${m.id}/purchase" class="row">
        ${field(t('Supplier'), select('supplier_id', [['', t('Choose a supplier')], ...sup.map(s => [s.id, s.name])], '', { required: true }), html`<a href="/suppliers">${t('Add supplier')}</a>`)}
        ${field(t('Qty'), numInput('qty', '', { required: true }))}${field(t('Unit'), unitSelect(m))}${field(t('Purchase invoice total'), numInput('total', '', { required: true }), req.s.currency)}
        ${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${field(t('Note'), input('note', '', { placeholder: t('Supplier invoice number') }))}<button class="btn">${t('Add to stock')}</button></form>
        <p class="sub">${t('The amount is added to the supplier\'s account. Record what you pay them on the supplier\'s page.')}</p></section>
      <section class="card"><h2>${t('Physical count')}</h2><form method="post" action="/stock/${m.id}/count" class="row">${field(t('Quantity actually counted'), numInput('qty', '', { required: true }), m.unit)}${field(t('Reason'), input('note'))}<button class="btn ghost">${t('Adjust')}</button></form></section>`}
      <section class="card"><h2>${t('Movements')}</h2>${table([t('Date'), t('Movement'), t('Qty'), t('Details'), t('User'), ''], moves.map(v => html`<tr class="${v.reversed ? 'void' : ''}"><td>${n(v.date)}</td><td>${v.reversal_of && t('Reversal: ')}${t(MOVES[v.kind])}</td><td>${n(v.qty)}</td>
        <td>${v.order_id && html`<a href="/orders/${v.order_id}">${t('Order')} ${n(v.order_id)}</a>`} ${isOffice && v.supplier} ${v.note}</td><td>${v.who}</td>
        <td>${isOffice && !v.reversed && !v.reversal_of && post(`/moves/${v.id}/reverse`, t('Reverse'), { confirm: t('Reverse this movement?') })}</td></tr>`), t('No transactions'))}</section>
      ${can(req.user, 'masters') && html`${mform(req, m, `/stock/${m.id}`)}${post(`/stock/${m.id}/active`, m.active ? t('Switch off') : t('Switch on'), { cls: 'btn ghost' })}`}${historyOf(db, req, `/stock/${m.id}`)}`);
  });
  app.post('/stock/:id', need('masters'), (req, res) => { const m = find(db, req.params.id); db.update('materials', m.id, readMaster(db, req, spec, req.body)); res.redirect(`/stock/${m.id}`); });
  app.post('/stock/:id/active', need('masters'), (req, res) => { const m = find(db, req.params.id); db.update('materials', m.id, { active: m.active ? 0 : 1 }); res.redirect(`/stock/${m.id}`); });
  app.post('/stock/:id/purchase', office, (req, res) => {
    const b = req.body, m = find(db, req.params.id), s = db.get("SELECT id FROM parties WHERE id=? AND kind='supplier'", Number(b.supplier_id));
    if (!s) throw new UserError(t('Choose a supplier'));
    const total = toMills(num(b.total, t('Purchase invoice total')), req.s.dec);
    db.insert('moves', { material_id: m.id, kind: 'purchase', qty: round(toBase(m, num(b.qty, t('Qty'), { min: 0.001 }), b.in)), value: total, payable: total, supplier_id: s.id, date: date(b.date, t('Date')), note: str(b.note, t('Note'), { required: false }), user_id: req.user.id });
    res.redirect(`/stock/${m.id}`);
  });
  app.post('/stock/:id/count', office, (req, res) => {
    db.tx(() => {
      const m = find(db, req.params.id), d = round(num(req.body.qty, t('Qty')) - m.qty);
      if (!d) return;
      const value = d < 0 ? -valueOut(m, -d) : m.qty > 0 ? Math.round(m.value * d / m.qty) : 0;
      db.insert('moves', { material_id: m.id, kind: 'adjust', qty: d, value, date: req.today, note: str(req.body.note, t('Reason'), { required: false }), user_id: req.user.id });
    });
    res.redirect(`/stock/${req.params.id}`);
  });
  app.post('/moves/:id/reverse', office, (req, res) => {
    const v = db.tx(() => {
      const v = db.get('SELECT * FROM moves WHERE id=?', req.params.id);
      if (!v || v.reversal_of || db.get('SELECT 1 FROM moves WHERE reversal_of=?', v.id)) throw new UserError(t('This movement cannot be reversed'));
      const m = find(db, v.material_id);
      if (v.qty > m.qty) throw new UserError(t('Part of this quantity has been used, so the movement cannot be reversed'));
      // The supplier is credited in full, but stock never drops below zero value and is worth nothing when empty.
      const value = v.qty < 0 ? -v.value : v.qty === m.qty ? -m.value : -Math.min(v.value, m.value);
      db.insert('moves', { material_id: v.material_id, kind: v.kind, qty: -v.qty, value, payable: -v.payable, supplier_id: v.supplier_id, order_id: v.order_id, item_id: v.item_id, date: req.today, user_id: req.user.id, reversal_of: v.id });
      db.run("UPDATE stock_orders SET status='open', move_id=NULL WHERE move_id=?", v.id);
      return v;
    });
    res.redirect(v.kind === 'use' && v.order_id ? `/orders/${v.order_id}` : `/stock/${v.material_id}`);
  });

  // ---- stock ordered from suppliers, usually for one job ----
  const LIST = `SELECT s.*, m.name material, m.unit, p.name supplier, o.title job, o.due, c.name customer FROM stock_orders s JOIN materials m ON m.id=s.material_id
    JOIN parties p ON p.id=s.supplier_id LEFT JOIN orders o ON o.id=s.order_id LEFT JOIN parties c ON c.id=o.customer_id`;
  app.get('/purchasing', office, (req, res) => {
    const open = db.all(`${LIST} WHERE s.status='open' ORDER BY s.expected IS NULL, s.expected, s.id`), old = db.all(`${LIST} WHERE s.status<>'open' ORDER BY s.id DESC LIMIT 50`);
    const job = s => s.order_id ? html`<a href="/orders/${s.order_id}">${n(orderNo(s.order_id))} ${s.job}</a><br><span class="sub">${s.customer} ${s.due && html`${t('· Due')} ${n(s.due)}`}</span>` : t('General stock');
    const mats = stockOf(db).filter(m => m.active), picked = mats.find(m => m.id === Number(req.query.material)), jobs = db.all(`SELECT o.id, o.title, p.name customer FROM orders o JOIN parties p ON p.id=o.customer_id WHERE status NOT IN ('delivered','cancelled') ${jobScope(req.user)} ORDER BY o.id DESC`);
    res.page(t('Stock orders'), html`<h1>${t('Stock orders')}</h1>
      <form method="post" class="card" id="add"><h2>${t('Order stock')}</h2><div class="grid">${field(t('Material'), select('material_id', [['', t('Choose a material')], ...mats.map(m => [m.id, `${m.name} (${m.qty} ${m.unit})`])], req.query.material, { required: true }), html`<a href="/stock">${t('Add material')}</a>`)}${field(t('Qty'), numInput('qty', '', { required: true }))}${field(t('Unit'), unitSelect(picked))}
        ${field(t('Which job is it for?'), select('order_id', [['', t('General stock')], ...jobs.map(o => [o.id, `${orderNo(o.id)} ${o.title} · ${o.customer}`])], req.query.job))}
        ${field(t('Supplier'), select('supplier_id', [['', t('Choose a supplier')], ...db.all("SELECT id,name FROM parties WHERE kind='supplier' AND active=1 ORDER BY name").map(s => [s.id, s.name])], picked?.supplier_id, { required: true }), html`<a href="/suppliers">${t('Add supplier')}</a>`)}
        ${field(t('Expected on'), input('expected', '', { type: 'date' }))}${field(t('Note'), input('note'))}</div><button class="btn">${t('Save order')}</button></form>
      <h2>${t('Waiting for delivery')}</h2>${table([t('Material'), t('Qty'), t('For job'), t('Supplier'), t('Expected on'), t('When it arrives')], open.map(s => html`<tr><td>${s.material}${s.note && html`<br><span class="sub">${s.note}</span>`}</td><td>${n(s.qty)} ${s.unit}</td><td>${job(s)}</td><td>${s.supplier}</td><td class="${s.expected && s.expected < req.today ? 'late' : ''}">${n(s.expected ?? '')}</td>
        <td><form method="post" action="/purchasing/${s.id}/receive" class="receive">${field(t('Qty received'), numInput('qty', s.qty, { required: true }))}${field(t('Purchase invoice total'), numInput('total', '', { required: true }))}<button class="btn small">${t('Received')}</button></form>${post(`/purchasing/${s.id}/cancel`, t('Cancel'), { cls: 'link danger', confirm: t('Cancel this stock order?') })}</td></tr>`), t('Nothing on order'))}
      <h2>${t('Earlier orders')}</h2>${table([t('Date'), t('Material'), t('Qty'), t('For job'), t('Supplier'), t('Status')], old.map(s => html`<tr><td>${n(s.date)}</td><td>${s.material}</td><td>${n(s.qty)} ${s.unit}</td><td>${job(s)}</td><td>${s.supplier}</td><td>${s.status === 'received' ? t('Received') : t('Cancelled')}</td></tr>`), t('No records'))}`);
  });
  app.post('/purchasing', office, (req, res) => {
    const b = req.body, m = find(db, Number(b.material_id)), s = db.get("SELECT id FROM parties WHERE id=? AND kind='supplier'", Number(b.supplier_id));
    if (!s) throw new UserError(t('Choose a supplier'));
    const o = b.order_id ? db.get(`SELECT id, status FROM orders o WHERE id=? ${jobScope(req.user)}`, Number(b.order_id)) : null;
    if (b.order_id && (!o || o.status === 'cancelled')) throw new UserError(t('Order not found'));
    db.insert('stock_orders', { material_id: m.id, supplier_id: s.id, order_id: o?.id ?? null, qty: round(toBase(m, num(b.qty, t('Qty'), { min: 0.001 }), b.in)), date: req.today, expected: date(b.expected, t('Expected on'), { required: false }) || null, note: str(b.note, t('Note'), { required: false }), user_id: req.user.id });
    res.redirect('/purchasing');
  });
  const openOrder = id => db.get("SELECT * FROM stock_orders WHERE id=? AND status='open'", id) ?? (() => { throw new UserError(t('This stock order is already closed')); })();
  app.post('/purchasing/:id/receive', office, (req, res) => {
    db.tx(() => {
      const s = openOrder(req.params.id), total = toMills(num(req.body.total, t('Purchase invoice total')), req.s.dec), qty = round(num(req.body.qty, t('Qty received'), { min: 0.001 }));
      const move = db.insert('moves', { material_id: s.material_id, kind: 'purchase', qty, value: total, payable: total, supplier_id: s.supplier_id, order_id: s.order_id, date: req.today, note: s.note, user_id: req.user.id });
      db.update('stock_orders', s.id, { status: 'received', qty, move_id: move });
    });
    res.redirect('/purchasing');
  });
  app.post('/purchasing/:id/cancel', office, (req, res) => { db.update('stock_orders', openOrder(req.params.id).id, { status: 'cancelled' }); res.redirect('/purchasing'); });
}
