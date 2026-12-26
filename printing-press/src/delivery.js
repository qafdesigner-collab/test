import { t } from '../public/i18n.js';
import { randomUUID } from 'node:crypto';
import { UserError, html, str, num, date, oneOf, toMills, can, jobScope, STAGES } from './util.js';
import { need } from './auth.js';
import { visible, itemsOf, setStatus, soNo } from './jobs.js';
import { stepsOf, later, isCounted } from './work.js';
import { filesOf, fileCard, uploadForm } from './files.js';
import { qr } from './floor.js';
import { orderNo, field, input, numInput, select, table, post, money, n, badge } from './layout.js';

/* From finished pieces to the customer: packing, deliveries in one or more parts, proof, and what comes back.
   Nothing can leave twice: what may still go = made - sent + what a complaint allows to send again. */
export const TRIP = { planned: 'Planned', out: 'On the way', delivered: 'Delivered', cancelled: 'Cancelled' };
export const CLAIMS = { complaint: 'Complaint', return: 'Goods came back' };
export const ANSWERS = { resend: 'Send good pieces', remake: 'Print again as a new order', credit: 'Give money back', none: 'Nothing to do' };
export const dnNo = id => `DN-${String(id).padStart(4, '0')}`;

// Good pieces of one item. A job card knows them from its last steps; without one the ordered quantity is taken.
export function madeOf(db, o, item) {
  if (o.route !== 'released') return item.qty;
  const all = stepsOf(db, o.id), mine = all.filter(s => s.item_id === item.id && s.status !== 'skipped' && isCounted(s) && !s.rework_of), last = mine.filter(s => !later(all, s).some(x => isCounted(x)));
  if (!last.length) return ['ready', 'delivered'].includes(o.status) ? item.qty : 0;
  return Math.min(...last.map(s => s.unit === 'pcs' ? s.good : Math.floor(s.good * item.qty / s.plan_out)));
}
export function countsOf(db, o) {
  return itemsOf(db, o.id).map(i => {
    const sum = st => db.get(`SELECT COALESCE(SUM(l.qty),0) v FROM delivery_lines l JOIN deliveries d ON d.id=l.delivery_id WHERE l.order_id=? AND l.item_id=? AND d.status IN (${st})`, o.id, i.id).v;
    const again = db.get("SELECT COALESCE(SUM(again),0) v FROM complaints WHERE order_id=? AND item_id=? AND status='closed'", o.id, i.id).v, made = madeOf(db, o, i), sent = sum("'planned','out','delivered'"), delivered = sum("'delivered'"), back = db.get("SELECT COALESCE(SUM(qty),0) v FROM complaints WHERE order_id=? AND item_id=? AND kind='return'", o.id, i.id).v;
    const pack = db.get('SELECT COALESCE(SUM(qty),0) qty, MAX(id) last FROM packs WHERE order_id=? AND item_id=?', o.id, i.id), box = pack.last && db.get('SELECT per_box v FROM packs WHERE id=?', pack.last).v;
    return { item: i, made, sent, delivered, back, again, packed: pack.qty, box, left: Math.max(0, i.qty + again - sent), may: Math.max(0, made + again - sent) };
  });
}
// Everything the customer will get has arrived: a job with a job card can end with fewer pieces than ordered.
const complete = (db, o) => { const c = countsOf(db, o); return c.length > 0 && c.every(x => x.delivered >= Math.min(x.item.qty, x.made) + x.again); };

const LIST = `SELECT d.*, p.name customer, u.name driver FROM deliveries d JOIN parties p ON p.id=d.customer_id LEFT JOIN users u ON u.id=d.driver_id`;
const scope = u => u.role === 'driver' ? ` AND (d.driver_id=${Number(u.id)} OR d.driver_id IS NULL)` : ` AND EXISTS(SELECT 1 FROM delivery_lines l JOIN orders o ON o.id=l.order_id WHERE l.delivery_id=d.id ${jobScope(u)})`;
export const linesOf = (db, id) => db.all('SELECT l.*, o.title job, o.so_id FROM delivery_lines l JOIN orders o ON o.id=l.order_id WHERE delivery_id=? ORDER BY l.id', id);
export const deliveryOf = (db, req, id) => { const d = db.get(`${LIST} WHERE d.id=? ${scope(req.user)}`, id); if (!d) throw new UserError(t('Record not found'), 404); return { ...d, to: JSON.parse(d.place), lines: linesOf(db, d.id) }; };
export const tripsFor = (db, u, today) => db.all(`${LIST} WHERE d.status IN ('planned','out') AND d.date<=? ${scope(u)} ORDER BY d.date, d.id`, today).map(d => ({ ...d, to: JSON.parse(d.place) }));
export const openTrips = (db, order) => db.all("SELECT DISTINCT d.* FROM deliveries d JOIN delivery_lines l ON l.delivery_id=d.id WHERE l.order_id=? AND d.status IN ('planned','out') ORDER BY d.id", order);
export const claimOf = (db, req, id) => { const c = db.get('SELECT c.*, o.title job, o.status job_status, i.description item, u.name who, d.name done FROM complaints c JOIN orders o ON o.id=c.order_id JOIN users u ON u.id=c.user_id LEFT JOIN users d ON d.id=c.done_by LEFT JOIN items i ON i.id=c.item_id WHERE c.id=?', id); if (!c) throw new UserError(t('Record not found'), 404); visible(db, req, c.order_id); return c; };
export const openClaims = (db, u) => db.all(`SELECT c.*, o.title job, p.name customer FROM complaints c JOIN orders o ON o.id=c.order_id JOIN parties p ON p.id=o.customer_id WHERE c.status='open' ${jobScope(u)} ORDER BY c.id`);
const answers = u => can(u, 'orders') || can(u, 'quality');
export const claims = u => can(u, 'orders') || can(u, 'deliver') || can(u, 'quality') || can(u, 'crm');

// The customer has it. name: who took it.
export function handOver(db, req, d, name, note = '') {
  if (d.status !== 'out') throw new UserError(t('This delivery is not on the way'));
  db.update('deliveries', d.id, { status: 'delivered', got_at: req.now, got_name: name, got_note: note });
  for (const id of new Set(d.lines.map(l => l.order_id))) {
    const o = db.get('SELECT * FROM orders WHERE id=?', id);
    if (o.status === 'ready' && !o.held && complete(db, o)) setStatus(db, req, o.id, 'delivered');
  }
}
const where = to => to.collect ? t('The customer collects it') : [to.label, to.address, to.city].filter(Boolean).join(', ');

const whole = (v, l, o = {}) => { const x = num(v, l, { empty: 0, ...o }); if (!Number.isInteger(x)) throw new UserError(t('“{0}” must be a whole number', l)); return x; };
// A complaint about delivered goods, written by the staff or by the customer.
export function newClaim(db, req, o, kind) {
  const b = req.body, c = countsOf(db, o).find(x => x.item.id === Number(b.item)), q = whole(b.qty, t('Pieces that came back')), got = c && (o.status === 'delivered' && !c.sent ? c.item.qty : c.delivered);
  if (!c) throw new UserError(t('Record not found'), 404);
  if (o.status !== 'delivered' && !got) throw new UserError(t('Nothing of this job was delivered yet'));
  if (kind === 'return' && !q) throw new UserError(t('Enter “{0}”', t('Pieces that came back')));
  if (q > got - c.back) throw new UserError(t('Only {0} delivered pieces can come back', Math.max(0, got - c.back)));
  return db.insert('complaints', { order_id: o.id, item_id: c.item.id, kind, qty: kind === 'return' ? q : 0, reason: str(b.reason, t('What is wrong'), { max: 1000 }), key: str(b.key, 'key', { required: false, max: 60 }) || null, user_id: req.user.id, at: req.now });
}
// The printed delivery note.
export function notePage(db, req, res, d, back) {
  const s = req.s, pos = [...new Set(d.lines.map(l => db.get('SELECT po v FROM sales_orders WHERE id=?', l.so_id).v).filter(Boolean))];
  res.page(dnNo(d.id), html`<div class="tools"><button class="btn" data-print>${t('Print')}</button> <a href="${back}">${t('Back')}</a></div><article class="paper"><header>${d.blind ? html`<div><h2>${d.customer}</h2></div>` : html`<div><h2>${s.name}</h2><p>${s.address}</p><p>${n(s.phone ?? '')}</p></div>`}<div><h1>${t('Delivery note')}</h1><p>${t('No.')}: ${n(dnNo(d.id))}</p><p>${t('Date')}: ${n(d.date)}</p>${pos.length > 0 && html`<p>${t('Customer PO')}: ${n(pos.join(', '))}</p>`}</div></header><i class="bar"></i>
    <p class="to">${t('To:')} <b>${d.to.collect ? d.customer : d.to.label || d.customer}</b>${!d.to.collect && html`<br>${[d.to.address, d.to.city, d.to.person].filter(Boolean).join(', ')} ${n(d.to.phone ?? '')}`}</p>
    <table><thead><tr>${[t('Item'), t('Order'), t('Quantity'), t('Boxes')].map(h => html`<th>${h}</th>`)}</tr></thead><tbody>${d.lines.map(l => html`<tr><td>${l.title}</td><td>${n(soNo(l.so_id))}</td><td>${n(l.qty)}</td><td>${l.boxes > 0 && n(l.boxes)}</td></tr>`)}</tbody></table>
    <p>${t('Please check the goods when you receive them.')}</p><div class="signs"><div>${t('Delivered by')}</div><div>${t('Received by')}</div><div>${t('Date and time')}</div><div>${t('Signature and stamp')}</div></div></article>`, { print: true });
}

export function deliveryRoutes(app, db) {
  const gate = need('deliver');
  const find = req => deliveryOf(db, req, req.params.id), stamp = d => html`<span class="badge d-${d.status}">${t(TRIP[d.status])}</span>`, driver = u => u.role === 'driver';

  app.get('/deliveries', gate, (req, res) => {
    const u = req.user, open = db.all(`${LIST} WHERE d.status IN ('planned','out') ${scope(u)} ORDER BY d.date, d.id`), old = db.all(`${LIST} WHERE d.status NOT IN ('planned','out') ${scope(u)} ORDER BY d.id DESC LIMIT 50`), days = [...new Set(open.map(d => d.date))];
    const waiting = driver(u) ? [] : db.all(`SELECT o.*, p.name customer FROM orders o JOIN parties p ON p.id=o.customer_id WHERE o.status IN ('printing','finishing','ready') ${jobScope(u)} ORDER BY o.due='', o.due, o.id`).filter(o => o.status === 'ready' || o.route === 'released').map(o => ({ o, c: countsOf(db, o) })).filter(x => x.c.some(c => c.may > 0 && c.left > 0));
    const card = d => { const to = JSON.parse(d.place); return html`<article class="todo ${d.status !== 'delivered' && d.date < req.today ? 'is-late' : ''}"><div><a href="/deliveries/${d.id}"><b>${n(dnNo(d.id))} · ${d.customer}</b></a> ${stamp(d)}<br><span class="sub">${where(to)}${to.phone && html` · ${n(to.phone)}`}<br>${linesOf(db, d.id).map(l => `${l.title}: ${l.qty.toLocaleString('en-US')}`).join(' · ')}</span></div><div class="do"><span class="sub">${[d.driver, d.vehicle].filter(Boolean).join(' · ') || t('No driver yet')}</span><a class="btn" href="/deliveries/${d.id}">${d.status === 'out' ? t('Delivered?') : t('Open')}</a></div></article>`; };
    res.page(t('Deliveries'), html`<div class="head"><h1>${t('Deliveries')}</h1>${!driver(u) && html`<a class="btn ghost" href="/complaints">${t('Complaints and returns')}</a>`}</div>
      ${days.map(day => html`<section><h2>${day === req.today ? t('Today') : n(day)}${day < req.today && html` <span class="late">${t('Late')}</span>`}</h2>${open.filter(d => d.date === day).map(card)}</section>`)}${!open.length && html`<p class="empty card">${t('No delivery is planned.')}</p>`}
      ${waiting.length > 0 && html`<h2>${t('Finished and not planned yet')}</h2>${table([t('Job'), t('Customer'), t('Status'), t('Can go now'), t('Due'), ''], waiting.map(({ o, c }) => html`<tr><td><a href="/orders/${o.id}#tab-delivery">${n(orderNo(o.id))} ${o.title}</a></td><td>${o.customer}</td><td>${badge(o.status)}</td><td>${n(c.reduce((a, x) => a + Math.min(x.may, x.left), 0))} ${t('pcs')}</td><td class="${o.due && o.due < req.today ? 'late' : ''}">${n(o.due)}</td><td><a class="btn small" href="/deliveries/new?job=${o.id}">${t('Plan the delivery')}</a></td></tr>`))}`}
      ${old.length > 0 && html`<h2>${t('Earlier deliveries')}</h2>${table([t('Number'), t('Customer'), t('Date'), t('Status'), t('Taken by')], old.map(d => html`<tr><td><a href="/deliveries/${d.id}">${n(dnNo(d.id))}</a></td><td>${d.customer}</td><td>${n(d.got_at?.slice(0, 10) ?? d.date)}</td><td>${stamp(d)}</td><td>${d.got_name}</td></tr>`))}`}`);
  });

  // ---- planning ----
  const sendable = (req, o) => db.all(`SELECT o.*, p.name customer FROM orders o JOIN parties p ON p.id=o.customer_id WHERE customer_id=? AND o.status IN ('design','printing','finishing','ready') AND (o.id=? OR o.status='ready' OR o.route='released') ${jobScope(req.user)} ORDER BY o.id=? DESC, o.id`, o.customer_id, o.id, o.id).map(x => ({ o: x, rows: countsOf(db, x) })).filter(x => x.o.id === o.id || x.rows.some(r => r.may > 0 && r.left > 0));
  const blocked = o => o.held ? t('This job is on hold: {0}', o.held) : o.changing ? t('This job is being changed. Wait until the customer agrees.') : !(o.status in STAGES) || o.status === 'delivered' ? t('This job is not in production') : null;
  const places = (o, so) => db.all('SELECT * FROM addresses WHERE party_id=? AND (active=1 OR id=?) ORDER BY id=? DESC, label', o.customer_id, so.address_id ?? 0, so.address_id ?? 0);
  app.get('/deliveries/new', gate, (req, res) => {
    const o = visible(db, req, req.query.job), stop = blocked(o); if (stop) throw new UserError(stop);
    const jobs = sendable(req, o), so = db.get('SELECT * FROM sales_orders WHERE id=?', o.so_id), c = db.get('SELECT * FROM parties WHERE id=?', o.customer_id), list = places(o, so), people = db.all("SELECT id, name, role FROM users WHERE active=1 AND role IN ('driver','storekeeper','production') ORDER BY role<>'driver', name");
    res.page(t('Plan the delivery'), html`<p class="sub"><a href="/orders/${o.id}#tab-delivery">${o.title}</a> · ${o.customer}</p><h1>${t('Plan the delivery')}</h1>${!jobs.some(x => x.rows.some(r => Math.min(r.may, r.left) > 0)) && html`<p class="stamp">${t('Nothing is left to send. Finished goods are already sent or planned.')}</p>`}<form method="post" action="/deliveries"><input type="hidden" name="key" value="${randomUUID()}"><input type="hidden" name="job" value="${o.id}">
      <section class="card"><h2>${t('What goes out?')}</h2>${table([t('Item'), t('Ordered'), t('Finished'), t('Already sent'), t('Goes now'), t('Boxes')], jobs.flatMap(({ o: j, rows }) => rows.map(r => html`<tr><td>${r.item.description}<br><span class="sub">${n(orderNo(j.id))} ${j.title}</span></td><td>${n(r.item.qty)}</td><td>${n(r.made)}</td><td>${n(r.sent)}</td><td>${numInput(`q_${r.item.id}`, j.id === o.id && Math.min(r.may, r.left) || '', { 'aria-label': t('Goes now') })}</td><td>${numInput(`b_${r.item.id}`, '', { 'aria-label': t('Boxes'), placeholder: r.box && Math.min(r.may, r.left) > 0 ? String(Math.ceil(Math.min(r.may, r.left) / r.box)) : '' })}</td></tr>`)))}
        <label class="tick"><input type="checkbox" name="over" value="1"> ${t('More than ordered may go')}</label></section>
      <section class="card"><h2>${t('Where and when?')}</h2><div class="grid">${field(t('Deliver to'), select('place', [...list.map(a => [a.id, `${a.label}: ${[a.address, a.city].filter(Boolean).join(', ')}`]), ...c.address ? [['own', [c.address, c.city].filter(Boolean).join(', ')]] : [], ['collect', t('The customer collects it')]], so.address_id ?? ''), can(req.user, 'customers') && html`<a href="/customers/${c.id}#tab-details">${t('Add an address')}</a>`)}${field(t('Date'), input('date', o.due && o.due > req.today ? o.due : req.today, { type: 'date', required: true }))}
        ${field(t('Driver'), select('driver', [['', t('Not set')], ...people.map(p => [p.id, p.name])]))}${field(t('Vehicle'), input('vehicle'))}${can(req.user, 'prices') && field(t('Cost of this trip'), numInput('cost'), req.s.currency)}${field(t('Note for the driver'), input('note'))}</div>${so.blind === 1 && html`<p class="late">${t('Deliver without our name. The receiver must not know who printed it.')}</p>`}</section>
      <button class="btn big">${t('Save the plan')}</button> <button class="btn ghost" name="now" value="1">${t('It leaves now')}</button></form>`);
  });
  const leave = (req, d) => {
    if (d.status !== 'planned') throw new UserError(t('This delivery has already left'));
    for (const l of d.lines) { const o = db.get('SELECT * FROM orders WHERE id=?', l.order_id), stop = o.status === 'delivered' ? null : blocked(o); if (stop) throw new UserError(`${o.title}: ${stop}`); }
    db.update('deliveries', d.id, { status: 'out', left_at: req.now });
  };
  app.post('/deliveries', gate, (req, res) => {
    const id = db.tx(() => {
      const b = req.body, key = str(b.key, 'key', { required: false, max: 60 }) || null, was = key && db.get('SELECT id FROM deliveries WHERE key=?', key); if (was) return was.id;
      const o = visible(db, req, Number(b.job)), so = db.get('SELECT * FROM sales_orders WHERE id=?', o.so_id), lines = [];
      for (const { o: j, rows } of sendable(req, o)) for (const r of rows) {
        const q = whole(b[`q_${r.item.id}`], r.item.description); if (!q) continue;
        const stop = blocked(j); if (stop) throw new UserError(`${j.title}: ${stop}`);
        if (j.route === 'released' && q > r.may) throw new UserError(t('“{0}”: only {1} finished pieces can go', r.item.description, r.may));
        if (q > r.left && b.over !== '1') throw new UserError(t('“{0}”: only {1} of the order are left. Tick the box to send more.', r.item.description, r.left));
        lines.push({ j, row: { order_id: j.id, item_id: r.item.id, title: r.item.description, qty: q, boxes: whole(b[`b_${r.item.id}`], t('Boxes')) || (r.box ? Math.ceil(q / r.box) : 0) } });
      }
      if (!lines.length) throw new UserError(t('Enter what goes out'));
      const c = db.get('SELECT * FROM parties WHERE id=?', o.customer_id), a = b.place === 'collect' ? { collect: 1 } : b.place === 'own' ? { label: c.name, address: c.address, city: c.city, person: '', phone: c.phone } : places(o, so).find(x => x.id === Number(b.place));
      if (!a) throw new UserError(t('Choose “{0}”', t('Deliver to')));
      const man = b.driver ? db.get("SELECT id FROM users WHERE id=? AND role<>'customer' AND active=1", Number(b.driver)) : null; if (b.driver && !man) throw new UserError(t('Record not found'));
      const id = db.insert('deliveries', { customer_id: o.customer_id, date: date(b.date, t('Date')), place: JSON.stringify(a.collect ? a : { label: a.label, address: a.address, city: a.city, person: a.person, phone: a.phone }), driver_id: man?.id ?? null, vehicle: str(b.vehicle, t('Vehicle'), { required: false }), cost: can(req.user, 'prices') ? toMills(num(b.cost, t('Cost of this trip'), { empty: 0 }), req.s.dec) : 0, note: str(b.note, t('Note for the driver'), { required: false, max: 500 }),
        blind: lines.some(l => db.get('SELECT blind v FROM sales_orders WHERE id=?', l.j.so_id).v === 1) ? 1 : 0, key, user_id: req.user.id, at: req.now });
      for (const l of lines) db.insert('delivery_lines', { delivery_id: id, ...l.row });
      if (b.now) leave(req, { id, status: 'planned', lines: linesOf(db, id) });
      return id;
    });
    res.redirect(`/deliveries/${id}`);
  });

  // ---- one delivery ----
  app.get('/deliveries/:id', gate, (req, res) => {
    const d = find(req), u = req.user, go = `/deliveries/${d.id}`, files = filesOf(db, 'proof', d.id), live = ['planned', 'out'].includes(d.status);
    res.page(dnNo(d.id), html`<div class="head"><div><h1>${n(dnNo(d.id))} · ${d.customer}</h1><p class="sub">${n(d.date)} · ${[d.driver, d.vehicle].filter(Boolean).join(' · ') || t('No driver yet')}</p></div><div class="actions">${stamp(d)}<a class="btn ghost" href="${go}/print">${t('Print the delivery note')}</a></div></div>
      ${d.blind === 1 && html`<p class="stamp">${t('Deliver without our name. The receiver must not know who printed it.')}</p>`}
      <div class="cols"><section class="card"><h2>${d.to.collect ? t('The customer collects it') : t('Deliver to')}</h2>${!d.to.collect && html`<p><b>${d.to.label}</b><br>${[d.to.address, d.to.city].filter(Boolean).join(', ')}</p>${(d.to.person || d.to.phone) && html`<p>${d.to.person} ${d.to.phone && html`<a href="tel:${d.to.phone.replace(/[^\d+]/g, '')}">${n(d.to.phone)}</a>`}</p>`}`}${d.note && html`<p class="note">${d.note}</p>`}</section>
      <section class="card"><h2>${t('Goods')}</h2><ul class="list">${d.lines.map(l => html`<li>${driver(u) ? l.title : html`<a href="/orders/${l.order_id}#tab-delivery">${l.title}</a>`} <span><b>${n(l.qty)}</b> ${t('pcs')}${l.boxes > 0 && html` · ${n(l.boxes)} ${t('boxes')}`}</span></li>`)}</ul></section></div>
      ${d.status === 'planned' && html`<div class="big-actions">${post(`${go}/leave`, d.to.collect ? t('The goods are ready to collect') : t('It has left'), { cls: 'btn huge go' })}</div>`}
      ${d.status === 'out' && html`<form method="post" action="${go}/done" class="card counting"><h2>${t('Who took the goods?')}</h2><div class="grid">${field(t('Name'), input('name', '', { required: true, class: 'huge' }))}${field(t('Note'), input('note'))}</div><button class="btn huge go">${t('Yes, delivered')}</button></form><details class="card"><summary>${t('It could not be delivered')}</summary><form method="post" action="${go}/failed" class="row">${field(t('Why'), input('why', '', { required: true }))}${field(t('New date'), input('date', req.today, { type: 'date', required: true }))}<button class="btn ghost">${t('Plan it again')}</button></form></details>`}
      ${d.status === 'delivered' && html`<section class="card"><p class="good">${t('Taken by')} <b>${d.got_name}</b> · ${n(d.got_at)}${d.got_note && ` · ${d.got_note}`}</p></section>`}
      ${d.status !== 'cancelled' && d.status !== 'planned' && html`<section class="card"><h2>${t('Photo of the signed note or the goods')}</h2>${files.length > 0 && html`<div class="gallery">${files.map(f => fileCard(req, f))}</div>`}${uploadForm(req, 'proof', d.id)}</section>`}
      ${live && !driver(u) && html`<details class="card"><summary>${t('Change the plan')}</summary><form method="post" action="${go}/plan" class="row">${field(t('Date'), input('date', d.date, { type: 'date', required: true }))}${field(t('Driver'), select('driver', [['', t('Not set')], ...db.all("SELECT id, name FROM users WHERE (active=1 AND role IN ('driver','storekeeper','production')) OR id=? ORDER BY role<>'driver', name", d.driver_id ?? 0).map(p => [p.id, p.name])], d.driver_id))}${field(t('Vehicle'), input('vehicle', d.vehicle))}<button class="btn ghost">${t('Save')}</button></form>${post(`${go}/cancel`, t('Cancel this delivery'), { cls: 'link danger', confirm: t('Cancel this delivery? The goods can then be planned again.') })}</details>`}
      ${d.status === 'delivered' && can(u, 'orders') && html`<details class="card"><summary>${t('Correct a mistake')}</summary>${post(`${go}/undo`, t('It was not delivered yet'), { cls: 'btn ghost', confirm: t('Put this delivery back on the way?') })}</details>`}`);
  });
  const act = (path, fn, cap = gate) => app.post(`/deliveries/:id/${path}`, cap, (req, res) => { db.tx(() => fn(req, find(req))); res.redirect(`/deliveries/${req.params.id}`); });
  act('leave', (req, d) => { if (d.status !== 'out') leave(req, d); });
  act('done', (req, d) => { if (d.status !== 'delivered') handOver(db, req, d, str(req.body.name, t('Name')), str(req.body.note, t('Note'), { required: false })); });
  act('failed', (req, d) => { if (d.status !== 'out') throw new UserError(t('This delivery is not on the way')); db.update('deliveries', d.id, { status: 'planned', left_at: null, date: date(req.body.date, t('New date')), note: [d.note, `${req.today}: ${str(req.body.why, t('Why'))}`].filter(Boolean).join(' · ').slice(0, 1000) }); });
  const notDriver = req => { if (driver(req.user)) throw new UserError(t('You do not have permission for this change'), 403); };
  act('plan', (req, d) => {
    notDriver(req); if (!['planned', 'out'].includes(d.status)) throw new UserError(t('This delivery is closed'));
    const man = req.body.driver ? db.get("SELECT id FROM users WHERE id=? AND role<>'customer'", Number(req.body.driver)) : null; if (req.body.driver && !man) throw new UserError(t('Record not found'));
    db.update('deliveries', d.id, { date: date(req.body.date, t('Date')), driver_id: man?.id ?? null, vehicle: str(req.body.vehicle, t('Vehicle'), { required: false }) });
  });
  act('cancel', (req, d) => { notDriver(req); if (!['planned', 'out'].includes(d.status)) throw new UserError(t('This delivery is closed')); db.update('deliveries', d.id, { status: 'cancelled' }); });
  act('undo', (req, d) => {
    if (d.status !== 'delivered') return;
    if (d.lines.some(l => db.get('SELECT 1 FROM complaints WHERE delivery_id=? OR (order_id=? AND at>=?)', d.id, l.order_id, d.got_at))) throw new UserError(t('A complaint was already written about these goods'));
    db.update('deliveries', d.id, { status: 'out', got_at: null, got_name: '', got_note: '' });
    for (const id of new Set(d.lines.map(l => l.order_id))) if (db.get('SELECT status v FROM orders WHERE id=?', id).v === 'delivered') setStatus(db, req, id, 'ready');
  }, need('orders'));
  app.get('/deliveries/:id/print', gate, (req, res) => { const d = find(req); notePage(db, req, res, d, `/deliveries/${d.id}`); });

  // ---- packing ----
  const packer = need('deliver', 'stage');
  app.post('/orders/:id/packs', packer, (req, res) => {
    db.tx(() => {
      const b = req.body, o = visible(db, req), c = countsOf(db, o).find(x => x.item.id === Number(b.item)), q = whole(b.qty, t('Pieces'), { min: 1, empty: undefined }), per = whole(b.per_box, t('Pieces in one box'), { min: 1, empty: undefined });
      if (!c || !(o.status in STAGES)) throw new UserError(t('Record not found'), 404);
      if (o.route === 'released' && c.packed + q > c.made) throw new UserError(t('“{0}”: only {1} finished pieces are not packed yet', c.item.description, Math.max(0, c.made - c.packed)));
      if (Math.ceil(q / per) > 500) throw new UserError(t('That is more than 500 boxes. Pack it in parts.'));
      db.insert('packs', { order_id: o.id, item_id: c.item.id, qty: q, per_box: per, place: str(b.place, t('Where it stands'), { required: false }), user_id: req.user.id, at: req.now });
    });
    res.redirect(`/orders/${req.params.id}#tab-delivery`);
  });
  app.post('/orders/:id/packs/:pack/delete', packer, (req, res) => { const o = visible(db, req), p = db.get('SELECT id FROM packs WHERE id=? AND order_id=?', req.params.pack, o.id); if (p) db.remove('packs', p.id); res.redirect(`/orders/${o.id}#tab-delivery`); });
  app.post('/orders/:id/pack-note', need('orders', 'deliver'), (req, res) => { const o = visible(db, req); db.update('orders', o.id, { pack_note: str(req.body.note, t('Packing instructions'), { required: false, max: 1000 }) }); res.redirect(`/orders/${o.id}#tab-delivery`); });
  app.get('/orders/:id/labels', packer, (req, res) => {
    const o = visible(db, req), so = db.get('SELECT * FROM sales_orders WHERE id=?', o.so_id), items = new Map(itemsOf(db, o.id).map(i => [i.id, i.description])), packs = db.all('SELECT * FROM packs WHERE order_id=? AND (?=0 OR id=?) ORDER BY id', o.id, Number(req.query.pack) || 0, Number(req.query.pack) || 0), total = {}, no = {};
    for (const p of packs) total[p.item_id] = (total[p.item_id] ?? 0) + Math.ceil(p.qty / p.per_box);
    const labels = packs.flatMap(p => Array.from({ length: Math.ceil(p.qty / p.per_box) }, (_, i) => { no[p.item_id] = (no[p.item_id] ?? 0) + 1; return { p, qty: Math.min(p.per_box, p.qty - i * p.per_box), no: no[p.item_id] }; }));
    res.page(t('Box labels'), html`<div class="tools"><button class="btn" data-print>${t('Print')}</button> <a href="/orders/${o.id}#tab-delivery">${t('Back')}</a></div><div class="labels">${labels.map(l => html`<article class="label"><div><h2>${o.customer}</h2><p><b>${items.get(l.p.item_id) ?? o.title}</b></p>${so.po && html`<p>${t('Customer PO')}: ${n(so.po)}</p>`}<p class="pcs">${n(l.qty)} ${t('pcs')}</p><p>${t('Box {0} of {1}', l.no, total[l.p.item_id])}</p>${so.blind !== 1 && html`<p class="sub">${req.s.name} · ${n(orderNo(o.id))}</p>`}</div>${so.blind !== 1 && qr(`${req.protocol}://${req.get('host')}/j/${o.id}`)}</article>`)}</div>${!labels.length && html`<p class="empty">${t('Nothing is packed yet')}</p>`}`, { print: true });
  });

  // ---- complaints and returns ----
  const teller = (req, res, next) => next(claims(req.user) ? undefined : new UserError(t('You do not have permission for this page'), 403));
  app.get('/complaints', teller, (req, res) => {
    const rows = db.all(`SELECT c.*, o.title job, p.name customer FROM complaints c JOIN orders o ON o.id=c.order_id JOIN parties p ON p.id=o.customer_id WHERE 1=1 ${jobScope(req.user)} ORDER BY c.status<>'open', c.id DESC LIMIT 200`);
    res.page(t('Complaints and returns'), html`<h1>${t('Complaints and returns')}</h1><p class="sub">${t('Write a new one on the page of the job, under Delivery.')}</p>${table([t('Date'), t('Job'), t('Customer'), t('Type'), t('What is wrong'), t('Status')], rows.map(c => html`<tr><td>${n(c.at.slice(0, 10))}</td><td><a href="/complaints/${c.id}">${n(orderNo(c.order_id))} ${c.job}</a></td><td>${c.customer}</td><td>${t(CLAIMS[c.kind])}</td><td>${c.reason}</td><td>${c.status === 'open' ? html`<b class="late">${t('Open')}</b>` : t(ANSWERS[c.todo])}</td></tr>`), t('No complaints'))}`);
  });
  app.post('/orders/:id/complaints', teller, (req, res) => {
    const id = db.tx(() => {
      const o = visible(db, req); return newClaim(db, req, o, oneOf(req.body.kind, Object.keys(CLAIMS), t('Type')));
    });
    res.redirect(`/complaints/${id}`);
  });
  app.get('/complaints/:id', teller, (req, res) => {
    const c = claimOf(db, req, req.params.id), files = filesOf(db, 'complaint', c.id), may = answers(req.user);
    res.page(t(CLAIMS[c.kind]), html`<p class="sub"><a href="/orders/${c.order_id}#tab-delivery">${n(orderNo(c.order_id))} · ${c.job}</a></p><h1>${t(CLAIMS[c.kind])}</h1><section class="card"><p>${c.item}${c.qty > 0 && html` · <b>${n(c.qty)}</b> ${t('pcs')}`}</p><p class="pre">${c.reason}</p><p class="sub">${c.who} · ${n(c.at)}</p></section>
      <section class="card"><h2>${t('Photos')}</h2>${files.length > 0 && html`<div class="gallery">${files.map(f => fileCard(req, f))}</div>`}${uploadForm(req, 'complaint', c.id)}</section>
      ${c.status === 'closed' ? html`<section class="card"><h2>${t(ANSWERS[c.todo])}${c.again > 0 && html`: ${n(c.again)} ${t('pcs')}`}</h2><p class="pre">${c.answer}</p><p class="sub">${c.done} · ${n(c.done_at)}</p>${c.todo === 'remake' && can(req.user, 'orders') && can(req.user, 'prices') && post(`/sales-orders/${db.get('SELECT so_id v FROM orders WHERE id=?', c.order_id).v}/repeat`, t('Make the new order'), { cls: 'btn', fields: { job: c.order_id }, confirm: t('Copy this job into a new order, with today’s prices?') })}${c.todo === 'resend' && c.job_status !== 'delivered' && can(req.user, 'deliver') && html`<a class="btn" href="/deliveries/new?job=${c.order_id}">${t('Plan the delivery')}</a>`}${c.todo === 'credit' && html`<p>${t('Change the invoice or pay back on the job’s own page. This page does not move any money.')}</p>${can(req.user, 'billing') && db.all('SELECT DISTINCT i.id, i.no FROM invoices i JOIN invoice_jobs j ON j.invoice_id=i.id WHERE j.order_id=? AND i.void_date IS NULL ORDER BY i.id', c.order_id).map(i => html`<a class="btn" href="/invoices/${i.id}/credit">${t('New credit note')} · ${n(i.no)}</a> `)}`}</section>`
        : may ? html`<form method="post" action="/complaints/${c.id}/close" class="card"><h2>${t('What do we do?')}</h2><div class="grid">${field(t('Decision'), select('todo', Object.entries(ANSWERS).map(([k, v]) => [k, t(v)])))}${field(t('Good pieces to send again'), numInput('again', c.qty || ''), t('only for “{0}”', t(ANSWERS.resend)))}${field(t('What we found and what we do'), input('answer', '', { required: true }))}</div><button class="btn big">${t('Save the decision')}</button></form>` : html`<p class="empty card">${t('Somebody from the office or quality decides this.')}</p>`}`);
  });
  app.post('/complaints/:id/close', teller, (req, res) => {
    db.tx(() => {
      const c = claimOf(db, req, req.params.id); if (!answers(req.user)) throw new UserError(t('You do not have permission for this change'), 403);
      if (c.status !== 'open') return;
      const todo = oneOf(req.body.todo, Object.keys(ANSWERS), t('Decision')), again = todo === 'resend' ? whole(req.body.again, t('Good pieces to send again'), { min: 1, empty: undefined }) : 0, o = db.get('SELECT * FROM orders WHERE id=?', c.order_id), item = itemsOf(db, o.id).find(i => i.id === c.item_id);
      if (again > (item?.qty ?? 0)) throw new UserError(t('That is more than was ordered'));
      // A job closed by hand has no delivery notes. Without one, everything would seem to be still on its way.
      if (again && o.status === 'delivered' && !db.get("SELECT 1 FROM delivery_lines l JOIN deliveries d ON d.id=l.delivery_id WHERE l.order_id=? AND d.status='delivered'", o.id)) closeByHand(db, req, o);
      db.update('complaints', c.id, { status: 'closed', todo, again, answer: str(req.body.answer, t('What we found and what we do'), { max: 1000 }), done_by: req.user.id, done_at: req.now });
      if (again && o.status === 'delivered') setStatus(db, req, o.id, 'ready');
    });
    res.redirect(`/complaints/${req.params.id}`);
  });
}
// Writes the delivery note for a job that somebody marked as delivered without one.
function closeByHand(db, req, o) {
  const at = db.get("SELECT at FROM status_log WHERE order_id=? AND status='delivered' ORDER BY id DESC LIMIT 1", o.id)?.at ?? req.now, id = db.insert('deliveries', { customer_id: o.customer_id, status: 'delivered', date: at.slice(0, 10), place: JSON.stringify({ label: '' }), left_at: at, got_at: at, got_note: t('Marked as delivered without a delivery note'), user_id: req.user.id, at: req.now });
  for (const c of countsOf(db, o)) if (c.may > 0) db.insert('delivery_lines', { delivery_id: id, order_id: o.id, item_id: c.item.id, title: c.item.description, qty: c.may });
}

// The Delivery tab of a job.
export function deliveryPanel(req, db, o) {
  const u = req.user, may = can(u, 'deliver'), pack = may || can(u, 'stage'), started = o.status in STAGES; if (!started) return null;
  const rows = countsOf(db, o), packs = db.all('SELECT p.*, u.name who FROM packs p JOIN users u ON u.id=p.user_id WHERE order_id=? ORDER BY p.id', o.id), trips = db.all('SELECT DISTINCT d.* FROM deliveries d JOIN delivery_lines l ON l.delivery_id=d.id WHERE l.order_id=? ORDER BY d.id', o.id), list = db.all('SELECT * FROM complaints WHERE order_id=? ORDER BY id', o.id), go = `/orders/${o.id}`, some = rows.some(r => r.may > 0 && r.left > 0), name = id => rows.find(r => r.item.id === id)?.item.description, card = o.route === 'released';
  return html`<section class="card" data-tab="delivery"><div class="head"><h2>${t('Delivery')}</h2>${may && o.status !== 'delivered' && some && (card || o.status === 'ready' || o.status === 'finishing') && html`<a class="btn" href="/deliveries/new?job=${o.id}">${t('Plan the delivery')}</a>`}</div>
    ${table([t('Item'), t('Ordered'), t('Finished'), t('Packed'), t('Sent or planned'), t('Delivered'), t('Came back'), t('Left')], rows.map(r => html`<tr><td>${r.item.description}</td><td>${n(r.item.qty)}</td><td>${card || ['ready', 'delivered'].includes(o.status) ? n(r.made) : '–'}</td><td>${n(r.packed)}</td><td>${n(r.sent)}</td><td>${n(r.delivered)}</td><td>${r.back > 0 && n(r.back)}</td><td><b>${o.status === 'delivered' ? n(0) : n(r.left)}</b></td></tr>`), t('No items yet'))}
    ${trips.length > 0 && html`<ul class="list">${trips.map(d => html`<li>${may ? html`<a href="/deliveries/${d.id}">${n(dnNo(d.id))}</a>` : n(dnNo(d.id))} <span><span class="badge d-${d.status}">${t(TRIP[d.status])}</span> ${n(d.got_at ?? d.date)} ${d.got_name}</span></li>`)}</ul>`}</section>
    <section class="card" data-tab="delivery"><div class="head"><h2>${t('Packing')}</h2>${packs.length > 0 && pack && html`<a class="btn ghost" href="${go}/labels">${t('Print box labels')}</a>`}</div>${o.pack_note && html`<p class="pre note">${o.pack_note}</p>`}
      ${packs.length > 0 && table([t('Item'), t('Pieces'), t('Boxes'), t('Where it stands'), t('User'), ''], packs.map(p => html`<tr><td>${name(p.item_id)}</td><td>${n(p.qty)}</td><td>${n(Math.ceil(p.qty / p.per_box))} × ${n(p.per_box)}</td><td>${p.place}</td><td>${p.who}</td><td class="acts">${pack && html`<a href="${go}/labels?pack=${p.id}">${t('Labels')}</a> ${post(`${go}/packs/${p.id}/delete`, t('Remove'), { cls: 'link danger', confirm: t('Remove these boxes from the list?') })}`}</td></tr>`))}
      ${pack && o.status !== 'delivered' && rows.length > 0 && html`<form method="post" action="${go}/packs" class="row">${rows.length > 1 ? field(t('Item'), select('item', rows.map(r => [r.item.id, r.item.description]))) : html`<input type="hidden" name="item" value="${rows[0].item.id}">`}${field(t('Pieces'), numInput('qty', rows.length === 1 && rows[0].made > rows[0].packed ? rows[0].made - rows[0].packed : '', { required: true }))}${field(t('Pieces in one box'), numInput('per_box', rows[0].box ?? '', { required: true }))}${field(t('Where it stands'), input('place'))}<button class="btn ghost">${t('Packed')}</button></form>`}
      ${(may || can(u, 'orders')) && html`<details class="quick"><summary>${t('Packing instructions')}</summary><form method="post" action="${go}/pack-note" class="row">${field(t('Packing instructions'), input('note', o.pack_note, { placeholder: t('Example: 100 in a bundle, 1,000 in a box, silica gel inside') }))}<button class="btn ghost">${t('Save')}</button></form></details>`}</section>
    ${(list.length > 0 || (claims(u) && rows.some(r => r.delivered > 0 || o.status === 'delivered'))) && html`<section class="card" data-tab="delivery"><h2>${t('Complaints and returns')}</h2>${list.length > 0 && html`<ul class="list">${list.map(c => html`<li>${claims(u) ? html`<a href="/complaints/${c.id}">${t(CLAIMS[c.kind])}</a>` : t(CLAIMS[c.kind])} <span>${c.reason} · ${c.status === 'open' ? t('Open') : t(ANSWERS[c.todo])}</span></li>`)}</ul>`}
      ${claims(u) && html`<details class="quick"><summary>${t('The customer is not happy')}</summary><form method="post" action="${go}/complaints" class="row">${field(t('Type'), select('kind', Object.entries(CLAIMS).map(([k, v]) => [k, t(v)])))}${field(t('Item'), select('item', rows.map(r => [r.item.id, r.item.description])))}${field(t('Pieces that came back'), numInput('qty'))}${field(t('What is wrong'), input('reason', '', { required: true }))}<button class="btn ghost">${t('Save')}</button></form></details>`}</section>`}`;
}
