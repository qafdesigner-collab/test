import { t } from '../public/i18n.js';
import { UserError, html, str, num, oneOf, can, jobScope, STAGES } from './util.js';
import { need } from './auth.js';
import { visible } from './jobs.js';
import { materialOf, stockOf, materialsOf, placeField, readPlace, keeps } from './stock.js';
import { orderNo, field, input, numInput, select, table, post, n } from './layout.js';

/* Usable leftovers with their real size. They are not part of the stock and have no value: the job that cut them has paid for the whole sheet.
   So using one costs the next job nothing, and throwing one away is not a second loss. */
export const SHAPE = { good: 'Good', marked: 'Has marks, check first' };
const SQL = `SELECT c.*, m.name material, m.gsm, m.category, m.coating, m.owner_id, l.name place, u.name who, o.title job, c.qty - COALESCE((SELECT SUM(qty) FROM offcut_uses WHERE offcut_id=c.id),0) rest
  FROM offcuts c JOIN materials m ON m.id=c.material_id JOIN places l ON l.id=c.place_id JOIN users u ON u.id=c.user_id LEFT JOIN orders o ON o.id=c.order_id`;
const all = db => db.all(`${SQL} ORDER BY c.id DESC`).filter(c => c.rest > 0);
const fits = (a, b) => (a[0] >= b[0] && a[1] >= b[1]) || (a[0] >= b[1] && a[1] >= b[0]);

/* Leftovers that a job could perhaps use: big enough for its press sheet, and the same material or one of the same kind and weight. Never taken by the system itself. */
export function suggestOffcuts(db, o) {
  const parts = materialsOf(db, o).flatMap(r => r.parts.filter(p => p.kind === 'sheet' && p.sheet).map(p => ({ ...p, m: materialOf(db, r.id) })));
  return parts.length ? all(db).filter(c => !c.owner_id || c.owner_id === o.customer_id).map(c => { const p = parts.find(p => fits([c.w, c.h], p.sheet) && (c.material_id === p.m.id || (p.m.gsm && c.gsm === p.m.gsm && c.category === p.m.category))); return p && { ...c, part: p.name, sheet: p.sheet, same: c.material_id === p.m.id && c.condition === 'good' }; }).filter(Boolean).slice(0, 5) : [];
}
export const offcutPanel = (req, db, o) => {
  const list = can(req.user, 'stock') && ['design', 'printing', 'finishing'].includes(o.status) ? suggestOffcuts(db, o) : [], used = can(req.user, 'stock') ? db.all('SELECT x.*, c.w, c.h, m.name material FROM offcut_uses x JOIN offcuts c ON c.id=x.offcut_id JOIN materials m ON m.id=c.material_id WHERE x.order_id=? ORDER BY x.id', o.id) : [];
  return (list.length > 0 || used.length > 0) && html`<section class="card" data-tab="stock"><h2>${t('Leftovers for this job')}</h2>${used.length > 0 && html`<ul class="list">${used.map(x => html`<li>${x.material} ${n(`${x.w} × ${x.h}`)} ${t('cm')} <span>${t('{0} used', x.qty)}</span></li>`)}</ul>`}
    ${list.map(c => html`<div class="suggest"><span><b>${c.material}</b> ${n(`${c.w} × ${c.h}`)} ${t('cm')} · ${t('{0} sheets', c.rest)} · ${t(c.place)}<br><span class="sub">${t('big enough for {0}', `${t(c.part)}, ${c.sheet.map(x => Math.round(x * 10) / 10).join(' × ')} ${t('cm')}`)}${!c.same && html` · <b class="late">${t('a technical person must check it first')}</b>`}</span></span> ${can(req.user, 'use') && html`<form method="post" action="/offcuts/${c.id}/take" class="inline sent"><input type="hidden" name="order_id" value="${o.id}">${numInput('qty', '', { required: true, 'aria-label': t('Sheets'), placeholder: t('Sheets'), size: 6 })}<button class="btn small">${t('Use for this job')}</button></form>`}</div>`)}</section>`;
};

export function offcutRoutes(app, db) {
  const stock = need('stock'), user = need('use', 'store', 'purchase');
  app.get('/offcuts', stock, (req, res) => {
    const pick = Number(req.query.material) || 0, job = Number(req.query.job) || 0, may = can(req.user, 'use') || keeps(req.user), rows = all(db).filter(c => !pick || c.material_id === pick), mats = stockOf(db).filter(m => m.active && m.form !== 'other'), used = job ? db.get("SELECT material_id v FROM moves WHERE order_id=? AND kind='use' ORDER BY id DESC LIMIT 1", job)?.v : null;
    const jobs = db.all(`SELECT id, title FROM orders o WHERE status IN ('design','printing','finishing','ready') ${jobScope(req.user)} ORDER BY id DESC`).map(o => [o.id, `${orderNo(o.id)} ${o.title}`]);
    res.page(t('Leftovers'), html`<div class="head"><h1>${t('Leftovers')}</h1>${may && html`<a class="btn" href="#add">${t('Save a leftover')}</a>`}</div><p class="sub">${t('Cut sheets and roll ends that can still be used. They have no value in the books, because the first job has paid for them.')}</p>
      <form class="filter">${select('material', [['', t('All materials')], ...mats.map(m => [m.id, m.name])], pick || '', { })}<button class="btn ghost">${t('Show')}</button></form>
      ${table([t('Material'), t('Size'), t('Pieces'), t('Condition'), t('Place'), t('From'), ''], rows.map(c => html`<tr><td>${c.material}</td><td>${n(`${c.w} × ${c.h}`)} ${t('cm')}</td><td><b>${n(c.rest)}</b></td><td>${t(SHAPE[c.condition])}${c.note && html`<br><span class="sub">${c.note}</span>`}</td><td>${t(c.place)}</td><td>${c.order_id && html`<a href="/orders/${c.order_id}">${n(orderNo(c.order_id))}</a>`} <span class="sub">${c.who} · ${n(c.at.slice(0, 10))}</span></td>
        <td>${may && html`<details class="quick"><summary>${t('Take')}</summary><form method="post" action="/offcuts/${c.id}/take" class="row">${field(t('Pieces'), numInput('qty', c.rest, { required: true }))}${field(t('What for'), select('order_id', [['', t('Thrown away')], ...jobs]))}${field(t('Note'), input('note'))}<button class="btn small">${t('Save')}</button></form></details>`}</td></tr>`), t('No leftovers saved'))}
      ${may && html`<form method="post" class="card" id="add"><h2>${t('Save a leftover')}</h2>${job > 0 && html`<input type="hidden" name="order_id" value="${job}">`}<div class="grid">${field(t('Material'), select('material_id', [['', t('Choose a material')], ...mats.map(m => [m.id, m.name])], pick || used || '', { required: true }))}${field(t('Width'), numInput('w', '', { required: true }), t('cm'))}${field(t('Height or length'), numInput('h', '', { required: true }), t('cm'))}${field(t('Pieces'), numInput('qty', '', { required: true }))}${field(t('Condition'), select('condition', Object.entries(SHAPE).map(([k, v]) => [k, t(v)])))}${placeField(db)}${field(t('Note'), input('note', '', { placeholder: t('Example: long grain, one side printed') }))}</div><button class="btn">${t('Save')}</button></form>`}`);
  });
  app.post('/offcuts', user, (req, res) => {
    const b = req.body, m = materialOf(db, Number(b.material_id)), o = b.order_id ? visible(db, req, Number(b.order_id)) : null, size = (k, l) => num(b[k], l, { min: 0.1, max: 1e5 }), w = size('w', t('Width')), h = size('h', t('Height or length')), q = num(b.qty, t('Pieces'), { min: 1 });
    if (!Number.isInteger(q)) throw new UserError(t('“{0}” must be a whole number', t('Pieces')));
    if (m.width && (m.form === 'sheet' ? !fits([m.width, m.height ?? m.width], [w, h]) : Math.min(w, h) > m.width)) throw new UserError(t('A leftover cannot be larger than “{0}” itself', m.name));
    db.insert('offcuts', { material_id: m.id, w, h, qty: q, place_id: readPlace(db, b.place), condition: oneOf(b.condition, Object.keys(SHAPE), t('Condition')), note: str(b.note, t('Note'), { required: false }), order_id: o?.id ?? null, user_id: req.user.id, at: req.now });
    res.redirect(o ? `/orders/${o.id}#tab-stock` : '/offcuts');
  });
  app.post('/offcuts/:id/take', user, (req, res) => {
    const o = db.tx(() => {
      const c = db.get(`${SQL} WHERE c.id=?`, req.params.id) ?? (() => { throw new UserError(t('Record not found'), 404); })(), q = num(req.body.qty, t('Pieces'), { min: 1 }), o = req.body.order_id ? visible(db, req, Number(req.body.order_id)) : null;
      if (!Number.isInteger(q)) throw new UserError(t('“{0}” must be a whole number', t('Pieces')));
      if (q > c.rest) throw new UserError(t('Only {0} are left', c.rest));
      if (o && (!(o.status in STAGES) || o.status === 'delivered')) throw new UserError(t('This job is not in production'));
      if (o && c.owner_id && c.owner_id !== o.customer_id) throw new UserError(t('This leftover belongs to another customer'));
      db.insert('offcut_uses', { offcut_id: c.id, qty: q, order_id: o?.id ?? null, note: str(req.body.note, t('Note'), { required: false }), user_id: req.user.id, at: req.now });
      return o;
    });
    res.redirect(o ? `/orders/${o.id}#tab-stock` : '/offcuts');
  });
}
