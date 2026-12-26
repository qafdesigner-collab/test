import { t } from '../public/i18n.js';
import { UserError, html, str, num, date, toMills, MOVES } from './util.js';
import { need } from './auth.js';
import { can, field, input, numInput, select, table, post, money, cash, n } from './layout.js';

const round = q => Math.round(q * 1000) / 1000;
const SQL = `SELECT m.*, COALESCE((SELECT ROUND(SUM(qty),3) FROM moves WHERE material_id=m.id),0) qty,
  COALESCE((SELECT SUM(value) FROM moves WHERE material_id=m.id),0) value FROM materials m`;
export const stockOf = db => db.all(`${SQL} ORDER BY name`);
const find = (db, id) => db.get(`${SQL} WHERE m.id=?`, id) ?? (() => { throw new UserError(t('Material not found'), 404); })();
// Value of taking q units out at average cost. Emptying the stock takes all remaining value, so no rounding residue stays.
const valueOut = (m, q) => q >= m.qty ? m.value : Math.round(m.value * q / m.qty);

export function useStock(db, req, id, q, link) {
  const m = find(db, id); q = round(q);
  if (q > m.qty) throw new UserError(t('Only {1} {2} of “{0}” available', m.name, m.qty, m.unit));
  db.insert('moves', { material_id: id, kind: 'use', qty: -q, value: -valueOut(m, q), date: req.today, user_id: req.user.id, ...link });
}

export function stockRoutes(app, db) {
  const office = need('office');
  const mform = (req, m, action) => html`<form method="post" action="${action}" class="card"><h2>${m.id ? t('Edit material') : t('Add material')}</h2><div class="grid">
    ${field(t('Name'), input('name', m.name, { required: true, placeholder: t('Example: Art paper 150 gsm 70×100') }))}
    ${field(t('Unit'), input('unit', m.unit, { required: true, list: 'units', placeholder: t('sheet') }))}<datalist id="units">${[t('sheet'), t('paper'), t('m²'), t('plate'), t('kg'), t('litre'), t('roll')].map(u => html`<option value="${u}">`)}</datalist>
    ${field(t('Alert level'), numInput('min_qty', m.min_qty ?? 0), t('Alerts when stock reaches this'))}
    ${!m.id && html`${field(t('Current quantity'), numInput('qty', 0))}${field(t('Unit cost'), numInput('cost', 0), req.s.currency)}`}</div><button class="btn">${t('Save')}</button></form>`;
  const read = b => ({ name: str(b.name, t('Name')), unit: str(b.unit, t('Unit'), { max: 20 }), min_qty: num(b.min_qty, t('Alert level'), { empty: 0 }) });

  app.get('/stock', (req, res) => {
    const isOffice = can(req.user, 'office'), rows = stockOf(db);
    res.page(t('Stock'), html`<div class="head"><h1>${t('Stock')}</h1>${isOffice && html`<dl class="facts"><div><dt>${t('Stock value')}</dt><dd>${cash(req, rows.reduce((sum, m) => sum + m.value, 0))}</dd></div></dl>`}</div>
      ${table([t('Material'), t('Available'), t('Alert level'), ...isOffice ? [t('Average cost'), t('Value')] : []], rows.map(m => html`<tr class="${m.min_qty > 0 && m.qty <= m.min_qty ? 'low' : ''}"><td><a href="/stock/${m.id}">${m.name}</a></td><td>${n(m.qty)} ${m.unit}</td><td>${n(m.min_qty)}</td>
      ${isOffice && html`<td>${m.qty > 0 && n(m.value / m.qty / 1000)}</td><td>${money(req, m.value)}</td>`}</tr>`), t('No materials yet'))}
      ${isOffice && mform(req, {}, '/stock')}`);
  });
  app.post('/stock', office, (req, res) => {
    const id = db.tx(() => {
      const id = db.insert('materials', read(req.body)), q = round(num(req.body.qty, t('Qty'), { empty: 0 }));
      if (q > 0) db.insert('moves', { material_id: id, kind: 'opening', qty: q, value: Math.round(q * num(req.body.cost, t('Unit cost'), { empty: 0 }) * 1000), date: req.today, user_id: req.user.id });
      return id;
    });
    res.redirect(`/stock/${id}`);
  });
  app.get('/stock/:id', (req, res) => {
    const m = find(db, req.params.id), isOffice = can(req.user, 'office');
    const moves = db.all(`SELECT v.*, u.name who, p.name supplier, EXISTS(SELECT 1 FROM moves r WHERE r.reversal_of=v.id) reversed FROM moves v JOIN users u ON u.id=v.user_id
      LEFT JOIN parties p ON p.id=v.supplier_id WHERE material_id=? ORDER BY v.id DESC LIMIT 200`, m.id);
    const sup = db.all("SELECT id,name FROM parties WHERE kind='supplier' ORDER BY name");
    res.page(m.name, html`<div class="head"><h1>${m.name}</h1><dl class="facts"><div class="${m.min_qty > 0 && m.qty <= m.min_qty ? 'late' : ''}"><dt>${t('Available')}</dt><dd>${n(m.qty)} ${m.unit}</dd></div></dl></div>
      ${isOffice && html`<section class="card"><h2>${t('Purchase')}</h2><form method="post" action="/stock/${m.id}/purchase" class="row">
        ${field(t('Supplier'), select('supplier_id', [['', t('Choose a supplier')], ...sup.map(s => [s.id, s.name])], '', { required: true }), html`<a href="/suppliers">${t('Add supplier')}</a>`)}
        ${field(t('Qty'), numInput('qty', '', { required: true }), m.unit)}${field(t('Purchase invoice total'), numInput('total', '', { required: true }), req.s.currency)}
        ${field(t('Date'), input('date', req.today, { type: 'date', required: true }))}${field(t('Note'), input('note', '', { placeholder: t('Supplier invoice number') }))}<button class="btn">${t('Add to stock')}</button></form>
        <p class="sub">${t('The amount is added to the supplier\'s account. Record what you pay them on the supplier\'s page.')}</p></section>
      <section class="card"><h2>${t('Physical count')}</h2><form method="post" action="/stock/${m.id}/count" class="row">${field(t('Quantity actually counted'), numInput('qty', '', { required: true }), m.unit)}${field(t('Reason'), input('note'))}<button class="btn ghost">${t('Adjust')}</button></form></section>`}
      <section class="card"><h2>${t('Movements')}</h2>${table([t('Date'), t('Movement'), t('Qty'), t('Details'), t('User'), ''], moves.map(v => html`<tr class="${v.reversed ? 'void' : ''}"><td>${n(v.date)}</td><td>${v.reversal_of && t('Reversal: ')}${t(MOVES[v.kind])}</td><td>${n(v.qty)}</td>
        <td>${v.order_id && html`<a href="/orders/${v.order_id}">${t('Order')} ${n(v.order_id)}</a>`} ${isOffice && v.supplier} ${v.note}</td><td>${v.who}</td>
        <td>${isOffice && !v.reversed && !v.reversal_of && post(`/moves/${v.id}/reverse`, t('Reverse'), { confirm: t('Reverse this movement?') })}</td></tr>`), t('No transactions'))}</section>
      ${isOffice && mform(req, m, `/stock/${m.id}`)}`);
  });
  app.post('/stock/:id', office, (req, res) => { const m = find(db, req.params.id); db.update('materials', m.id, read(req.body)); res.redirect(`/stock/${m.id}`); });
  app.post('/stock/:id/purchase', office, (req, res) => {
    const b = req.body, m = find(db, req.params.id), s = db.get("SELECT id FROM parties WHERE id=? AND kind='supplier'", Number(b.supplier_id));
    if (!s) throw new UserError(t('Choose a supplier'));
    const total = toMills(num(b.total, t('Purchase invoice total')), req.s.dec);
    db.insert('moves', { material_id: m.id, kind: 'purchase', qty: round(num(b.qty, t('Qty'), { min: 0.001 })), value: total, payable: total, supplier_id: s.id, date: date(b.date, t('Date')), note: str(b.note, t('Note'), { required: false }), user_id: req.user.id });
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
      return v;
    });
    res.redirect(v.order_id ? `/orders/${v.order_id}` : `/stock/${v.material_id}`);
  });
}
