import { t } from '../public/i18n.js';
import { UserError, html, str, num, date, toMills, MOVES, can, jobScope, STAGES, readVat } from './util.js';
import { need } from './auth.js';
import { MASTERS, masterFields, readMaster, csvTools, historyOf, unitFactors, unitSelect, toBase, saveRates } from './masters.js';
import { asksAbove, ask, onApproved } from './approvals.js';
import { itemsOf, visible } from './jobs.js';
import { orderNo, field, input, numInput, select, table, post, money, cash, n, tabs } from './layout.js';

/* Every change of stock is a row in "moves"; what is there is always their sum, never a number that somebody typed.
   qty: on hand. reserved: kept for jobs and not issued yet. free: what anybody may still take. Free never goes below zero. */
export const round = q => Math.round(q * 1000) / 1000;
const SQL = `SELECT m.*, w.name owner, COALESCE((SELECT ROUND(SUM(qty),3) FROM moves WHERE material_id=m.id),0) qty, COALESCE((SELECT SUM(value) FROM moves WHERE material_id=m.id),0) value,
  COALESCE((SELECT ROUND(SUM(qty),3) FROM reservations WHERE material_id=m.id),0) reserved FROM materials m LEFT JOIN parties w ON w.id=m.owner_id`;
const withFree = m => ({ ...m, free: round(m.qty - m.reserved) });
export const stockOf = db => db.all(`${SQL} ORDER BY m.name`).map(withFree);
export const materialOf = (db, id) => { const m = db.get(`${SQL} WHERE m.id=?`, id); if (!m) throw new UserError(t('Material not found'), 404); return withFree(m); };
// The price for quotations: the price list if it has one that has started, else the average cost of the stock. In millionths. Material a customer brought costs nothing.
export function pricedStock(db, today) {
  const list = new Map(db.all('SELECT material_id, price FROM material_rates WHERE starts<=? ORDER BY starts, id', today).map(r => [r.material_id, r.price]));
  return stockOf(db).map(m => m.owner_id ? { ...m, price: 0, price_from: 'stock' } : list.has(m.id) ? { ...m, price: list.get(m.id), price_from: 'list' } : { ...m, price: m.qty > 0 ? Math.round(m.value * 1000 / m.qty) : null, price_from: 'stock' });
}
// Value of taking q units out at average cost. Emptying the stock takes all remaining value, so no rounding residue stays.
export const valueOut = (m, q) => q >= m.qty ? m.value : Math.round(m.value * q / m.qty);
export const keeps = u => can(u, 'purchase') || can(u, 'store'); // may receive, count and move stock

export const placesOf = (db, material) => db.all('SELECT p.id, p.name, ROUND(SUM(v.qty),3) qty FROM moves v JOIN places p ON p.id=v.place_id WHERE material_id=? GROUP BY p.id HAVING ROUND(SUM(v.qty),3)<>0 ORDER BY 3 DESC, p.id', material);
export const allPlaces = db => db.all('SELECT id, name FROM places WHERE active=1 ORDER BY id');
export const readPlace = (db, v) => { const p = db.get('SELECT id, name FROM places WHERE id=? AND active=1', Number(v) || 1); if (!p) throw new UserError(t('Choose “{0}”', t('Place'))); return p.id; };
export const placeField = (db, name = 'place', label = t('Place'), value) => { const l = allPlaces(db); return l.length > 1 && field(label, select(name, l.map(p => [p.id, t(p.name)]), value)); };

// Takes q units out of one place, or out of several starting with the fullest. row: kind, order and so on.
export function takeOut(db, req, m, q, place, row) {
  const here = placesOf(db, m.id).filter(p => p.qty > 0 && (!place || p.id === place)), have = round(here.reduce((a, p) => a + p.qty, 0)), whole = valueOut(m, q);
  if (q > have) throw new UserError(t('Only {1} {2} of “{0}” in this place', m.name, have, m.unit));
  let left = q, value = whole;
  for (const p of here) {
    if (left <= 0) break;
    const part = Math.min(left, p.qty), v = part === left ? value : Math.round(whole * part / q);
    db.insert('moves', { material_id: m.id, qty: -part, value: -v, place_id: p.id, date: req.today, user_id: req.user.id, ...row });
    left = round(left - part); value -= v;
  }
}
// After a count, a loss or a return to the supplier there can be less than was promised: the newest reservations give way.
export function trim(db, id) {
  let over = round(-materialOf(db, id).free);
  for (const r of over > 0 ? db.all('SELECT * FROM reservations WHERE material_id=? ORDER BY id DESC', id) : []) {
    if (over <= 0) break;
    const cut = Math.min(over, r.qty); setReserved(db, r, round(r.qty - cut)); over = round(over - cut);
  }
}
const setReserved = (db, r, qty) => qty > 0 ? db.update('reservations', r.id, { qty }) : db.remove('reservations', r.id);
const reservedFor = (db, order, id) => db.get('SELECT * FROM reservations WHERE order_id=? AND material_id=?', order, id);
export const dropReserved = (db, order) => { for (const r of db.all('SELECT id FROM reservations WHERE order_id=?', order)) db.remove('reservations', r.id); };
const ofCustomer = (db, m, order) => { if (m.owner_id && db.get('SELECT customer_id v FROM orders WHERE id=?', order).v !== m.owner_id) throw new UserError(t('“{0}” belongs to {1} and can only be used for their jobs', m.name, m.owner)); };

export function useStock(db, req, id, q, link, place) {
  const m = materialOf(db, id), r = reservedFor(db, link.order_id, m.id), may = round(m.free + (r?.qty ?? 0)); q = round(q);
  if (q <= 0) throw new UserError(t('“{0}” is out of range', t('Qty')));
  ofCustomer(db, m, link.order_id);
  if (q > m.qty) throw new UserError(t('Only {1} {2} of “{0}” available', m.name, m.qty, m.unit));
  if (q > may) throw new UserError(t('Only {1} {2} of “{0}” are free. The rest is reserved for other jobs.', m.name, may, m.unit));
  if (r) setReserved(db, r, round(r.qty - q));
  takeOut(db, req, m, q, place, { kind: 'use', ...link });
}
// What a job holds now: issued less given back. Reversed issues cancel out.
const heldBy = (db, order, id) => db.get("SELECT ROUND(-SUM(qty),3) qty, -SUM(value) value FROM moves WHERE order_id=? AND material_id=? AND kind IN ('use','return')", order, id);
function giveBack(db, req, o, id, q, place, note) {
  const m = materialOf(db, id), h = heldBy(db, o.id, m.id); q = round(q);
  if (q <= 0 || q > (h.qty ?? 0)) throw new UserError(t('This job holds only {0} {1}', h.qty ?? 0, m.unit));
  db.insert('moves', { material_id: m.id, kind: 'return', qty: q, value: q === h.qty ? h.value : Math.round(h.value * q / h.qty), order_id: o.id, place_id: place, note, date: req.today, user_id: req.user.id });
}
export function reserve(db, req, o, id, q) {
  const m = materialOf(db, id), r = reservedFor(db, o.id, m.id); q = round(q);
  ofCustomer(db, m, o.id);
  if (q <= 0) throw new UserError(t('“{0}” is out of range', t('Qty')));
  if (q > m.free) throw new UserError(t('Only {1} {2} of “{0}” are free. The rest is reserved for other jobs.', m.name, m.free, m.unit));
  if (r) db.update('reservations', r.id, { qty: round(r.qty + q) }); else db.insert('reservations', { order_id: o.id, material_id: m.id, qty: q, user_id: req.user.id, at: req.now });
}
/* What a job needs, by material. planned: from its cost sheets and items. held: issued and not given back. lack: still to be issued. short: not covered by reservations, free stock or orders. */
export function materialsOf(db, o) {
  const map = new Map(), row = (id, p) => { if (!map.has(id)) map.set(id, { id, planned: 0, parts: [], items: [], ...p }); return map.get(id); };
  for (const i of itemsOf(db, o.id)) {
    const list = i.estimate_id ? JSON.parse(db.get('SELECT result FROM estimates WHERE id=?', i.estimate_id).result).parts.filter(p => !p.own).map(p => ({ id: p.material, name: p.material_name, unit: p.unit, qty: p.material_qty, part: p })) : i.material_id ? [{ id: i.material_id, name: i.material, unit: i.unit, qty: i.material_qty }] : [];
    for (const p of list) { const r = row(p.id, { name: p.name, unit: p.unit }); r.planned = round(r.planned + p.qty); if (p.part) r.parts.push(p.part); if (!r.items.includes(i.description)) r.items.push(i.description); }
  }
  for (const x of db.all('SELECT DISTINCT v.material_id id, m.name, m.unit FROM moves v JOIN materials m ON m.id=v.material_id WHERE order_id=? AND v.kind IN (\'use\',\'return\')', o.id)) row(x.id, x);
  for (const x of db.all('SELECT m.id, m.name, m.unit FROM reservations r JOIN materials m ON m.id=r.material_id WHERE order_id=?', o.id)) row(x.id, x);
  return [...map.values()].map(r => {
    const m = materialOf(db, r.id), held = heldBy(db, o.id, r.id).qty ?? 0, reserved = reservedFor(db, o.id, r.id)?.qty ?? 0, lack = Math.max(0, round(r.planned - held));
    const coming = db.get("SELECT COALESCE(ROUND(SUM(qty-received),3),0) v FROM stock_orders WHERE order_id=? AND material_id=? AND status IN ('draft','open') AND qty>received", o.id, r.id).v, asked = db.get("SELECT COALESCE(SUM(qty),0) v FROM purchase_requests WHERE order_id=? AND material_id=? AND status='open'", o.id, r.id).v;
    return { ...r, held, reserved, lack, free: m.free, coming, asked, short: Math.max(0, round(lack - reserved - m.free - coming - asked)) };
  });
}
export const reserveAll = (db, req, o) => { for (const r of materialsOf(db, o)) { const q = Math.min(round(r.lack - r.reserved), r.free); if (q > 0) reserve(db, req, o, r.id, q); } };

/* Counting and throwing away. d: the difference. Above the limit in the approval rules somebody else has to agree first. */
function change(db, req, { material, place, d, kind, note }) {
  const m = materialOf(db, material);
  if (d < 0) takeOut(db, req, m, -d, place, { kind, note });
  else db.insert('moves', { material_id: m.id, kind, qty: d, value: m.qty > 0 ? Math.round(m.value * d / m.qty) : 0, place_id: place, note, date: req.today, user_id: req.user.id });
  trim(db, m.id);
}
function correctStock(db, req, x) {
  const m = materialOf(db, x.material), worth = Math.abs(m.qty > 0 ? m.value * x.d / m.qty : 0);
  if (!asksAbove(req, 'adjust', worth)) return change(db, req, x);
  if (db.get("SELECT 1 FROM approvals WHERE status='open' AND kind='adjust' AND json_extract(data,'$.material')=? AND json_extract(data,'$.place')=?", x.material, x.place)) throw new UserError(t('A correction of “{0}” in this place already waits for approval', m.name));
  ask(db, req, 'adjust', { info: ['adjust', m.name, `${x.d > 0 ? '+' : ''}${x.d}`, m.unit], data: { ...x, link: `/stock/${m.id}` }, reason: x.note });
  return true;
}

export function stockRoutes(app, db) {
  const office = need('purchase'), store = need('purchase', 'store'), stock = need('stock');
  onApproved.adjust = (req, a) => change(db, req, JSON.parse(a.data));
  const spec = MASTERS.materials, customers = v => db.all("SELECT id, name FROM parties WHERE kind='customer' AND (active=1 OR id=?) ORDER BY name", v ?? 0);
  const mform = (req, m, action) => html`<form method="post" action="${action}" class="card" ${m.id ? html`data-tab="details"` : html`id="add"`}><h2>${m.id ? t('Edit material') : t('Add material')}</h2><div class="grid">${masterFields(db, req, spec, m)}
    ${field(t('Belongs to'), select('owner_id', [['', t('Our press')], ...customers(m.owner_id).map(c => [c.id, c.name])], m.owner_id), t('for material a customer brings'))}
    ${!m.id && html`${field(t('Current quantity'), numInput('qty', 0))}${field(t('Unit cost'), numInput('cost', 0), req.s.currency)}`}</div><button class="btn">${t('Save')}</button></form>`;
  const ownerOf = b => { if (!b.owner_id) return null; const c = customers(0).find(x => x.id === Number(b.owner_id)) ?? db.get("SELECT id FROM parties WHERE id=? AND kind='customer'", Number(b.owner_id)); if (!c) throw new UserError(t('Choose a customer')); return c.id; };

  app.get('/stock', stock, (req, res) => {
    const isOffice = can(req.user, 'purchase'), off = req.query.off === '1', q = String(req.query.q ?? '').trim().toLowerCase(), rows = stockOf(db).filter(m => Boolean(m.active) !== off && (!q || `${m.name} ${m.brand} ${m.category} ${m.owner ?? ''}`.toLowerCase().includes(q)));
    res.page(t('Stock'), html`<div class="head"><h1>${t('Stock')}</h1>${isOffice && html`<dl class="facts"><div><dt>${t('Stock value')}</dt><dd>${cash(req, rows.reduce((sum, m) => sum + m.value, 0))}</dd></div></dl>`}</div>
      <div class="actions add">${keeps(req.user) && html`<a class="btn" href="/purchasing">${t('Receive goods')}</a><a class="btn ghost" href="/stock/count">${t('Count the stock')}</a>`}<a class="btn ghost" href="/offcuts">${t('Leftovers')}</a>${can(req.user, 'store') && html`<a class="btn ghost" href="/places">${t('Places in the store')}</a>`}</div>
      <form class="filter">${input('q', q, { type: 'search', placeholder: t('Search'), 'aria-label': t('Search') })}<button class="btn ghost">${t('Search')}</button><a href="/stock${off ? '' : '?off=1'}">${off ? t('Show active') : t('Show switched off')}</a></form>
      ${table([t('Material'), t('In stock'), t('Reserved'), t('Free'), t('Alert level'), ...isOffice ? [t('Average cost'), t('Value')] : []], rows.map(m => html`<tr class="${m.min_qty > 0 && m.free <= m.min_qty ? 'low' : ''}"><td><a href="/stock/${m.id}">${m.name}</a>${m.owner && html`<br><span class="sub">${t('Belongs to')}: ${m.owner}</span>`}</td><td>${n(m.qty)} ${m.unit}</td><td>${m.reserved > 0 && n(m.reserved)}</td><td><b>${n(m.free)}</b></td><td>${n(m.min_qty)}</td>
      ${isOffice && html`<td>${m.qty > 0 && n(m.value / m.qty / 1000)}</td><td>${money(req, m.value)}</td>`}</tr>`), t('No materials yet'))}
      ${can(req.user, 'masters') && mform(req, {}, '/stock')}${csvTools(req, 'materials')}`);
  });
  app.post('/stock', need('masters'), (req, res) => {
    const id = db.tx(() => {
      const owner = ownerOf(req.body), id = db.insert('materials', { ...readMaster(db, req, spec, req.body), owner_id: owner }), q = round(num(req.body.qty, t('Qty'), { empty: 0 }));
      if (q > 0) db.insert('moves', { material_id: id, kind: owner ? 'given' : 'opening', qty: q, value: owner ? 0 : Math.round(q * num(req.body.cost, t('Unit cost'), { empty: 0 }) * 1000), date: req.today, user_id: req.user.id });
      return id;
    });
    res.redirect(`/stock/${id}`);
  });
  // ---- price list ----
  const pricing = need('rates');
  app.get('/stock/prices', pricing, (req, res) => {
    const rows = pricedStock(db, req.today).filter(m => m.active && !m.owner_id), show = p => p == null ? '' : String(p / 1e6);
    res.page(t('Price list'), html`<h1>${t('Price list')}</h1><p class="sub">${t('The price of one unit used in new quotations. Without a price here, the average cost of your stock is used. Saved quotations never change.')}</p>
      ${rows.length ? html`<form method="post"><div class="row">${field(t('New prices apply from'), input('starts', req.today, { type: 'date', required: true }))}<button class="btn">${t('Save changed prices')}</button></div>${table([t('Material'), t('Unit'), t('Average stock cost'), t('Price now'), t('New price')], rows.map(m => html`<tr><td><a href="/stock/${m.id}">${m.name}</a></td><td>${m.unit}</td><td>${m.qty > 0 && n(show(Math.round(m.value * 1000 / m.qty)))}</td><td>${m.price_from === 'list' ? n(show(m.price)) : html`<span class="sub">${t('Average stock cost')}</span>`}</td><td>${numInput(`p_${m.id}`, '', { 'aria-label': m.name })}</td></tr>`), '')}</form>` : html`<p class="empty">${t('No materials yet')}</p>`}`);
  });
  app.post('/stock/prices', pricing, (req, res) => {
    const starts = date(req.body.starts, t('New prices apply from'));
    const list = Object.entries(req.body).filter(([k, v]) => /^p_\d+$/.test(k) && String(v).trim()).map(([k, v]) => { const m = materialOf(db, Number(k.slice(2))); return { do: 'price', row: { material_id: m.id, price: Math.round(num(v, m.name, { max: 1e6 }) * 1e6), starts, user_id: req.user.id, at: req.now } }; });
    if (!list.length) return res.redirect('/stock/prices');
    saveRates(db)(req, list, ['prices', list.length], res, '/stock/prices');
  });

  // ---- counting a whole place ----
  app.get('/stock/count', store, (req, res) => {
    const places = allPlaces(db), place = places.find(p => p.id === Number(req.query.place)) ?? places[0], q = String(req.query.q ?? '').trim().toLowerCase(), qty = new Map(db.all('SELECT material_id id, ROUND(SUM(qty),3) q FROM moves WHERE place_id=? GROUP BY material_id', place.id).map(x => [x.id, x.q])), rows = stockOf(db).filter(m => (m.active || qty.get(m.id)) && (!q || `${m.name} ${m.category}`.toLowerCase().includes(q))).slice(0, 300);
    res.page(t('Count the stock'), html`<h1>${t('Count the stock')}</h1><p class="sub">${t('Write what is really there. Leave a line empty when you did not count it.')}</p>
      <form class="filter">${places.length > 1 && select('place', places.map(p => [p.id, t(p.name)]), place.id, { 'aria-label': t('Place') })}${input('q', q, { type: 'search', placeholder: t('Search'), 'aria-label': t('Search') })}<button class="btn ghost">${t('Show')}</button></form>
      ${rows.length ? html`<form method="post"><input type="hidden" name="place" value="${place.id}">${table([t('Material'), t('In the system'), t('Counted')], rows.map(m => html`<tr><td><a href="/stock/${m.id}">${m.name}</a></td><td>${n(qty.get(m.id) ?? 0)} ${m.unit}</td><td><input type="hidden" name="e_${m.id}" value="${qty.get(m.id) ?? 0}">${numInput(`c_${m.id}`, '', { 'aria-label': m.name })}</td></tr>`), '')}<div class="row">${field(t('Note'), input('note'))}<button class="btn">${t('Save the count')}</button></div></form>` : html`<p class="empty">${t('No materials yet')}</p>`}`);
  });
  app.post('/stock/count', store, (req, res) => {
    let waits = false;
    db.tx(() => {
      const place = readPlace(db, req.body.place), note = str(req.body.note, t('Note'), { required: false }) || t('Stock count');
      for (const [k, v] of Object.entries(req.body)) {
        if (!/^c_\d+$/.test(k) || !String(v).trim()) continue;
        // The difference is against what the counter saw, so goods that moved in between are not counted twice.
        const m = materialOf(db, Number(k.slice(2))), d = round(num(v, m.name) - num(req.body[`e_${m.id}`], m.name, { min: -1e9 }));
        if (d) waits = correctStock(db, req, { material: m.id, place, d, kind: 'adjust', note }) || waits;
      }
    });
    res.redirect(waits ? '/approvals' : '/stock');
  });

  app.get('/stock/:id', stock, (req, res) => {
    const m = materialOf(db, req.params.id), isOffice = can(req.user, 'purchase'), keeper = keeps(req.user), places = placesOf(db, m.id), many = allPlaces(db).length > 1;
    const moves = db.all(`SELECT v.*, u.name who, p.name supplier, l.name place, EXISTS(SELECT 1 FROM moves r WHERE r.reversal_of=v.id) reversed FROM moves v JOIN users u ON u.id=v.user_id JOIN places l ON l.id=v.place_id
      LEFT JOIN parties p ON p.id=v.supplier_id WHERE material_id=? ORDER BY v.id DESC LIMIT 200`, m.id);
    const sup = db.all("SELECT id,name FROM parties WHERE kind='supplier' AND active=1 ORDER BY name"), kept = db.all('SELECT r.*, o.title, o.due FROM reservations r JOIN orders o ON o.id=r.order_id WHERE material_id=? ORDER BY r.id', m.id);
    const out = db.get(`SELECT COALESCE(ROUND(-SUM(v.qty),3),0) q FROM moves v JOIN orders o ON o.id=v.order_id WHERE material_id=? AND kind IN ('use','return') AND o.status IN ('design','printing','finishing')`, m.id).q, coming = db.get("SELECT COALESCE(ROUND(SUM(qty-received),3),0) q FROM stock_orders WHERE material_id=? AND status='open' AND qty>received", m.id).q;
    const bought = isOffice ? moves.filter(v => v.kind === 'purchase' && !v.reversed && !v.reversal_of && v.qty > 0).slice(0, 10) : [];
    const kg = unitFactors(m).kg, facts = [[t('Type'), m.category && t(m.category)], [t('Weight'), m.gsm && `${m.gsm} gsm`], [t('Size'), m.width && [m.width, m.height].filter(Boolean).join(' × ') + ` ${t('cm')}`], [t('Grain'), m.grain && t(spec.fields.find(x => x.k === 'grain').options[m.grain])], [t('Brand'), m.brand], [t('Weight of 1,000 {0}', m.unit), kg && `${Math.round(1e6 / kg) / 1000} kg`]].filter(x => x[1]);
    const from = places.length > 1 && field(t('Place'), select('place', places.map(p => [p.id, `${t(p.name)} (${p.qty})`]))), one = places.length === 1 && html`<input type="hidden" name="place" value="${places[0].id}">`;
    res.page(m.name, html`<div class="head"><div><h1>${m.name}</h1>${m.owner && html`<p class="late">${t('Belongs to')}: ${m.owner}</p>`}</div><dl class="facts"><div><dt>${t('In stock')}</dt><dd>${n(m.qty)} ${m.unit}</dd></div><div><dt>${t('Reserved')}</dt><dd>${n(m.reserved)}</dd></div><div class="${m.min_qty > 0 && m.free <= m.min_qty ? 'late' : ''}"><dt>${t('Free')}</dt><dd>${n(m.free)}</dd></div><div><dt>${t('With jobs in production')}</dt><dd>${n(out)}</dd></div><div><dt>${t('On order')}</dt><dd>${n(coming)}</dd></div></dl></div>
      ${facts.length > 0 && html`<dl class="specs card">${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`}
      ${!m.owner_id && (isOffice || can(req.user, 'use')) && html`<div class="actions add">${isOffice && html`<a class="btn" href="/purchasing?material=${m.id}#add">${t('Order stock')}</a><a class="btn ghost" href="/offers?material=${m.id}">${t('Compare suppliers')}</a>`}${!isOffice && html`<a class="btn ghost" href="/purchase-requests/new?material=${m.id}">${t('Ask to buy')}</a>`}<a class="btn ghost" href="/offcuts?material=${m.id}">${t('Leftovers')}</a></div>`}
      ${tabs([['now', t('Where it is')], ['change', t('Change')], ['moves', t('Movements')], ['details', t('Details')]])}
      <section class="card" data-tab="now"><h2>${t('Where it is')}</h2>${table([t('Place'), t('Qty')], places.map(p => html`<tr><td>${t(p.name)}</td><td>${n(p.qty)} ${m.unit}</td></tr>`), t('Nothing in stock'))}</section>
      ${kept.length > 0 && html`<section class="card" data-tab="now"><h2>${t('Reserved for jobs')}</h2>${table([t('Job'), t('Due'), t('Qty'), ''], kept.map(r => html`<tr><td><a href="/orders/${r.order_id}#tab-stock">${n(orderNo(r.order_id))} ${r.title}</a></td><td>${n(r.due)}</td><td>${n(r.qty)} ${m.unit}</td><td>${can(req.user, 'use') && post(`/orders/${r.order_id}/unreserve`, t('Let go'), { fields: { material_id: m.id, back: 'stock' }, confirm: t('Other jobs can take it then. Continue?') })}</td></tr>`))}</section>`}
      ${bought.length > 0 && html`<section class="card" data-tab="now"><h2>${t('Last purchases')}</h2>${table([t('Date'), t('Supplier'), t('Qty'), t('Price for one')], bought.map(v => html`<tr><td>${n(v.date)}</td><td>${v.supplier}</td><td>${n(v.qty)} ${m.unit}</td><td>${n(v.value / v.qty / 1000)}</td></tr>`))}</section>`}
      ${m.owner_id && keeper && html`<section class="card" data-tab="change"><h2>${t('The customer brought more')}</h2><form method="post" action="/stock/${m.id}/given" class="row">${field(t('Qty'), numInput('qty', '', { required: true }))}${field(t('Unit'), unitSelect(m))}${placeField(db)}${field(t('Note'), input('note'))}<button class="btn">${t('Add to stock')}</button></form><p class="sub">${t('It has no value in your books and can only be used for jobs of this customer.')}</p></section>`}
      ${isOffice && !m.owner_id && html`<section class="card" data-tab="change"><h2>${t('Purchase without an order')}</h2><form method="post" action="/stock/${m.id}/purchase" class="row">
        ${field(t('Supplier'), select('supplier_id', [['', t('Choose a supplier')], ...sup.map(s => [s.id, s.name])], '', { required: true }), html`<a href="/suppliers">${t('Add supplier')}</a>`)}
        ${field(t('Qty'), numInput('qty', '', { required: true }))}${field(t('Unit'), unitSelect(m))}${field(t('Purchase invoice total'), numInput('total', '', { required: true }), `${req.s.currency}, ${t('before VAT')}`)}${field(t('VAT on it'), numInput('vat'), t('Empty means none'))}
        ${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${placeField(db)}${field(t('Note'), input('note', '', { placeholder: t('Supplier invoice number') }))}<button class="btn">${t('Add to stock')}</button></form>
        <p class="sub">${t('The amount is added to the supplier\'s account. Record what you pay them on the supplier\'s page.')}</p></section>`}
      ${keeper && html`<section class="card" data-tab="change"><h2>${t('Physical count')}</h2><form method="post" action="/stock/${m.id}/count" class="row">${field(t('Quantity actually counted'), numInput('qty', '', { required: true }), m.unit)}${many && placeField(db, 'place', t('Place'), places[0]?.id)}${field(t('Reason'), input('note'))}<button class="btn ghost">${t('Adjust')}</button></form></section>
        ${m.qty > 0 && html`${many && html`<section class="card" data-tab="change"><h2>${t('Move to another place')}</h2><form method="post" action="/stock/${m.id}/transfer" class="row">${field(t('Qty'), numInput('qty', '', { required: true }), m.unit)}${from}${one}${placeField(db, 'to', t('To'))}<button class="btn ghost">${t('Move')}</button></form></section>`}
        <section class="card" data-tab="change"><h2>${t('Damaged or thrown away')}</h2><form method="post" action="/stock/${m.id}/scrap" class="row">${field(t('Qty'), numInput('qty', '', { required: true }), m.unit)}${from}${one}${field(t('Reason'), input('note', '', { required: true }))}<button class="btn ghost">${t('Take out of stock')}</button></form></section>`}`}
      <section class="card" data-tab="moves"><h2>${t('Movements')}</h2>${table([t('Date'), t('Movement'), t('Qty'), t('Place'), t('Details'), t('User'), ''], moves.map(v => html`<tr class="${v.reversed ? 'void' : ''}"><td>${n(v.date)}</td><td>${v.reversal_of && t('Reversal: ')}${t(MOVES[v.kind])}</td><td>${n(v.qty)}</td><td>${t(v.place)}</td>
        <td>${v.order_id && html`<a href="/orders/${v.order_id}">${t('Order')} ${n(v.order_id)}</a>`} ${isOffice && v.supplier} ${v.note}</td><td>${v.who}</td>
        <td>${isOffice && !v.reversed && canReverse(v) && post(`/moves/${v.id}/reverse`, t('Reverse'), { confirm: t('Reverse this movement?') })}</td></tr>`), t('No transactions'))}</section>
      ${can(req.user, 'masters') && html`${mform(req, m, `/stock/${m.id}`)}<div data-tab="details">${post(`/stock/${m.id}/active`, m.active ? t('Switch off') : t('Switch on'), { cls: 'btn ghost' })}</div>`}<div data-tab="details">${historyOf(db, req, `/stock/${m.id}`)}</div>`);
  });
  app.post('/stock/:id', need('masters'), (req, res) => {
    db.tx(() => {
      const m = materialOf(db, req.params.id), owner = ownerOf(req.body);
      if (owner !== m.owner_id && db.get('SELECT 1 FROM moves WHERE material_id=? LIMIT 1', m.id)) throw new UserError(t('This material has movements, so its owner cannot change. Add a new material for the other owner.'));
      db.update('materials', m.id, { ...readMaster(db, req, spec, req.body), owner_id: owner });
    });
    res.redirect(`/stock/${req.params.id}`);
  });
  app.post('/stock/:id/active', need('masters'), (req, res) => { const m = materialOf(db, req.params.id); db.update('materials', m.id, { active: m.active ? 0 : 1 }); res.redirect(`/stock/${m.id}`); });
  app.post('/stock/:id/purchase', office, (req, res) => {
    const b = req.body, m = materialOf(db, req.params.id), s = db.get("SELECT id FROM parties WHERE id=? AND kind='supplier'", Number(b.supplier_id));
    if (!s) throw new UserError(t('Choose a supplier'));
    if (m.owner_id) throw new UserError(t('This material belongs to a customer, so it is not bought'));
    const total = toMills(num(b.total, t('Purchase invoice total')), req.s.dec);
    db.insert('moves', { material_id: m.id, kind: 'purchase', qty: round(toBase(m, num(b.qty, t('Qty'), { min: 0.001 }), b.in)), value: total, payable: total, vat: readVat(b, req, total), supplier_id: s.id, place_id: readPlace(db, b.place), date: date(b.date, t('Date')), note: str(b.note, t('Note'), { required: false }), user_id: req.user.id });
    res.redirect(`/stock/${m.id}`);
  });
  app.post('/stock/:id/given', store, (req, res) => {
    const b = req.body, m = materialOf(db, req.params.id);
    if (!m.owner_id) throw new UserError(t('Choose “{0}”', t('Belongs to')));
    db.insert('moves', { material_id: m.id, kind: 'given', qty: round(toBase(m, num(b.qty, t('Qty'), { min: 0.001 }), b.in)), value: 0, place_id: readPlace(db, b.place), date: req.today, note: str(b.note, t('Note'), { required: false }), user_id: req.user.id });
    res.redirect(`/stock/${m.id}`);
  });
  app.post('/stock/:id/count', store, (req, res) => {
    const waits = db.tx(() => {
      const m = materialOf(db, req.params.id), place = readPlace(db, req.body.place), d = round(num(req.body.qty, t('Qty')) - (placesOf(db, m.id).find(p => p.id === place)?.qty ?? 0));
      return d ? correctStock(db, req, { material: m.id, place, d, kind: 'adjust', note: str(req.body.note, t('Reason'), { required: false }) }) : false;
    });
    res.redirect(waits ? '/approvals' : `/stock/${req.params.id}`);
  });
  app.post('/stock/:id/scrap', store, (req, res) => {
    const waits = db.tx(() => {
      const m = materialOf(db, req.params.id), place = Number(req.body.place) || 1, q = round(num(req.body.qty, t('Qty'), { min: 0.001 })), have = placesOf(db, m.id).find(p => p.id === place)?.qty ?? 0;
      if (q > have) throw new UserError(t('Only {1} {2} of “{0}” in this place', m.name, have, m.unit));
      return correctStock(db, req, { material: m.id, place, d: -q, kind: 'scrap', note: str(req.body.note, t('Reason')) });
    });
    res.redirect(waits ? '/approvals' : `/stock/${req.params.id}`);
  });
  app.post('/stock/:id/transfer', store, (req, res) => {
    db.tx(() => {
      const m = materialOf(db, req.params.id), from = Number(req.body.place), to = readPlace(db, req.body.to), q = round(num(req.body.qty, t('Qty'), { min: 0.001 })), have = placesOf(db, m.id).find(p => p.id === from)?.qty ?? 0;
      if (from === to) throw new UserError(t('Choose two different places'));
      if (q > have) throw new UserError(t('Only {1} {2} of “{0}” in this place', m.name, have, m.unit));
      for (const [place_id, qty] of [[from, -q], [to, q]]) db.insert('moves', { material_id: m.id, kind: 'transfer', qty, value: 0, place_id, date: req.today, user_id: req.user.id });
    });
    res.redirect(`/stock/${req.params.id}`);
  });
  // Other kinds are put right with a new movement of their own.
  const canReverse = v => !v.reversal_of && ['purchase', 'use', 'opening', 'adjust', 'scrap', 'given'].includes(v.kind);
  app.post('/moves/:id/reverse', office, (req, res) => {
    const v = db.tx(() => {
      const v = db.get('SELECT * FROM moves WHERE id=?', req.params.id);
      if (!v || !canReverse(v) || db.get('SELECT 1 FROM moves WHERE reversal_of=?', v.id)) throw new UserError(t('This movement cannot be reversed'));
      const m = materialOf(db, v.material_id), here = placesOf(db, m.id).find(p => p.id === v.place_id)?.qty ?? 0;
      if (v.bill_id) throw new UserError(t('These goods are on a supplier invoice. Cancel that invoice first.'));
      if (v.kind === 'purchase' && db.get("SELECT 1 FROM moves WHERE of_move=? AND kind='sendback' LIMIT 1", v.id)) throw new UserError(t('Part of these goods was sent back, so the movement cannot be reversed'));
      if (v.qty > 0 && v.qty > Math.min(m.free, here)) throw new UserError(t('Part of this quantity has been used, so the movement cannot be reversed'));
      if (v.kind === 'use' && -v.qty > (heldBy(db, v.order_id, m.id).qty ?? 0)) throw new UserError(t('Part of this quantity was already given back'));
      // The supplier is credited in full, but stock never drops below zero value and is worth nothing when empty.
      const value = v.qty < 0 ? -v.value : v.qty === m.qty ? -m.value : -Math.min(v.value, m.value);
      db.insert('moves', { material_id: v.material_id, kind: v.kind, qty: -v.qty, value, payable: -v.payable, vat: -v.vat, supplier_id: v.supplier_id, order_id: v.order_id, item_id: v.item_id, place_id: v.place_id, line_id: v.line_id, receipt_id: v.receipt_id, date: req.today, user_id: req.user.id, reversal_of: v.id });
      if (v.line_id) { const l = db.get('SELECT * FROM stock_orders WHERE id=?', v.line_id); db.update('stock_orders', l.id, { status: 'open', received: Math.max(0, round(l.received - v.qty)) }); db.update('purchase_orders', l.po_id, { status: 'open' }); }
      return v;
    });
    res.redirect(v.kind === 'use' && v.order_id ? `/orders/${v.order_id}` : `/stock/${v.material_id}`);
  });

  // ---- one job ----
  const jobOf = req => { const o = visible(db, req); return o; }, back = req => req.body.back === 'stock' ? `/stock/${Number(req.body.material_id)}` : `/orders/${req.params.id}#tab-stock`;
  const active = o => { if (!(o.status in STAGES)) throw new UserError(t('Approve the order first')); if (o.status === 'delivered') throw new UserError(t('This job is not in production')); };
  app.post('/orders/:id/reserve', need('use'), (req, res) => {
    db.tx(() => { const o = jobOf(req); active(o); if (req.body.all) reserveAll(db, req, o); else reserve(db, req, o, Number(req.body.material_id), num(req.body.qty, t('Qty'), { min: 0.001 })); });
    res.redirect(back(req));
  });
  app.post('/orders/:id/unreserve', need('use'), (req, res) => { db.tx(() => { const o = jobOf(req), r = reservedFor(db, o.id, Number(req.body.material_id)); if (r) db.remove('reservations', r.id); }); res.redirect(back(req)); });
  app.post('/orders/:id/return', need('use', 'store', 'purchase'), (req, res) => {
    db.tx(() => { const o = jobOf(req); giveBack(db, req, o, Number(req.body.material_id), num(req.body.qty, t('Qty'), { min: 0.001 }), readPlace(db, req.body.place), str(req.body.note, t('Note'), { required: false })); });
    res.redirect(back(req));
  });
}

// The Stock tab of a job.
export function jobStock(db, req, o) {
  const u = req.user, use = can(u, 'use') && o.status !== 'cancelled' && o.status !== 'delivered', costs = can(u, 'prices'), rows = materialsOf(db, o), moves = db.all("SELECT m.*, x.name, x.unit, EXISTS(SELECT 1 FROM moves r WHERE r.reversal_of=m.id) reversed FROM moves m JOIN materials x ON x.id=m.material_id WHERE order_id=? AND kind IN ('use','return') AND reversal_of IS NULL ORDER BY m.id", o.id), go = `/orders/${o.id}`;
  const cost = -db.get("SELECT COALESCE(SUM(value),0) v FROM moves WHERE order_id=? AND kind IN ('use','return')", o.id).v, back = rows.filter(r => r.held > 0), mats = use ? stockOf(db).filter(m => m.active && m.free > 0 && (!m.owner_id || m.owner_id === o.customer_id)) : [], can1 = rows.some(r => round(r.lack - r.reserved) > 0 && r.free > 0);
  const act = r => { const q = Math.min(r.lack, round(r.free + r.reserved)); return html`${use && q > 0 && post(`${go}/use`, t('Issue {0}', q.toLocaleString('en-US')), { cls: 'btn small', fields: { material_id: r.id, qty: q } })} ${use && round(r.lack - r.reserved) > 0 && r.free > 0 && post(`${go}/reserve`, t('Reserve'), { cls: 'btn small ghost', fields: { material_id: r.id, qty: Math.min(round(r.lack - r.reserved), r.free) } })} ${r.reserved > 0 && can(u, 'use') && post(`${go}/unreserve`, t('Let go'), { fields: { material_id: r.id } })}
    ${r.short > 0 && o.status !== 'cancelled' && (can(u, 'purchase') || can(u, 'use')) && post('/purchase-requests', t('Ask to buy {0}', r.short.toLocaleString('en-US')), { cls: 'btn small', fields: { material_id: r.id, qty: r.short, order_id: o.id } })}`; };
  return html`<section class="card" data-tab="stock"><div class="head"><h2>${t('Materials for this job')}</h2>${use && can1 && rows.length > 1 && post(`${go}/reserve`, t('Reserve everything'), { cls: 'btn', fields: { all: 1 } })}</div>
    ${table([t('Material'), t('Planned'), t('Issued'), t('Still needed'), t('Reserved'), t('Free in stock'), t('On order'), ''], rows.map(r => html`<tr><td><a href="/stock/${r.id}">${r.name}</a>${r.items.length > 0 && html`<br><span class="sub">${r.items.join(', ')}</span>`}</td><td>${n(r.planned)} ${r.unit}</td><td>${n(r.held)}</td><td class="${r.short > 0 ? 'late' : ''}">${n(r.lack)}${r.short > 0 && html`<br><small>${t('{0} missing', r.short.toLocaleString('en-US'))}</small>`}</td><td>${n(r.reserved)}</td><td>${n(r.free)}</td><td>${n(r.coming)}${r.asked > 0 && html`<br><small>${t('{0} asked for', r.asked.toLocaleString('en-US'))}</small>`}</td><td class="acts">${act(r)}</td></tr>`), t('No material is planned for this job'))}</section>
    <section class="card" data-tab="stock"><h2>${t('Materials issued')}</h2>${table([t('Date'), t('Movement'), t('Material'), t('Qty'), ''], moves.map(m => html`<tr class="${m.reversed ? 'void' : ''}"><td>${n(m.date)}</td><td>${t(MOVES[m.kind])}</td><td>${m.name}</td><td>${n(Math.abs(m.qty))} ${m.unit}</td><td>${m.reversed ? t('Returned') : m.kind === 'use' && can(u, 'purchase') && post(`/moves/${m.id}/reverse`, t('Undo'), { confirm: t('Return this quantity to stock?') })}</td></tr>`), t('No materials issued'))}
      ${costs && back.length > 0 && html`<p>${t('Cost of materials issued')}: <b>${cash(req, cost)}</b></p>`}
      ${mats.length > 0 && html`<details class="quick" ${!rows.length && html`open`}><summary>${t('Another material')}</summary><form method="post" action="${go}/use" class="row">${field(t('Material'), select('material_id', mats.map(m => [m.id, `${m.name} (${m.free} ${m.unit})`])))}${field(t('Qty'), numInput('qty', '', { required: true }))}<button class="btn ghost">${t('Issue')}</button><button class="btn ghost" formaction="${go}/reserve">${t('Reserve')}</button></form></details>`}
      ${back.length > 0 && (can(u, 'use') || keeps(u)) && html`<details class="quick" ${o.status === 'cancelled' && html`open`}><summary>${t('Bring back what was not used')}</summary><form method="post" action="${go}/return" class="row">${field(t('Material'), select('material_id', back.map(r => [r.id, `${r.name} (${r.held} ${r.unit})`])))}${field(t('Qty'), numInput('qty', '', { required: true }))}${placeField(db)}${field(t('Note'), input('note'))}<button class="btn ghost">${t('Back to stock')}</button></form><p class="sub">${t('For whole, unused sheets or rolls. Cut pieces that can still be used go to Leftovers.')} <a href="/offcuts?job=${o.id}#add">${t('Save a leftover')}</a></p></details>`}</section>`;
}
