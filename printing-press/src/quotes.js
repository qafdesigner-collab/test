import { t } from '../public/i18n.js';
import { UserError, html, raw, str, num, oneOf, can, toMills, roundMills } from './util.js';
import { need } from './auth.js';
import { unlocked, locked } from './jobs.js';
import { field, input, numInput, select, table, post, money, cash, n, fmt } from './layout.js';
import { BASES, currentRates } from './masters.js';
import { pricedStock } from './stock.js';
import { estimate, isSame, sellingPrice, marginOf } from './estimate.js';
import { latest, versionOf } from './templates.js';
import { dieNo, size, findDies } from './designs.js';

/* Pricing a product on an order. The page asks, the estimator works it out, and saving stores the question, the rates used and the answer as a version that is never edited. */
// Reasons an estimate needs a technical check before the job may start. Stored as a code with its values and put into words here.
export const REASONS = {
  template: 'The template “{0}” has not been checked', flat: 'The flat size of “{0}” was typed by hand', die_near: 'Die {0} is not the same size: {1} cm different', die_worn: 'Die {0} is worn', die_reserved: 'Die {0} is reserved for job {1}', die_owner: 'Die {0} belongs to {1}, who must agree', die_style: 'The construction of die {0} is not saved',
  typed: 'The cost of “{0}” was typed by hand', margin: 'The profit margin is {0}%, below the minimum of {1}%', loss: 'The price is below the cost',
};
export const reasonText = r => t(REASONS[r[0]], ...r.slice(1).map(x => typeof x === 'string' ? t(x) : x));
export const templateButtons = (db, orderId, cls) => db.all('SELECT id, name FROM templates WHERE active=1 ORDER BY id').map(x => html`<a class="${cls}" href="/orders/${orderId}/estimate?template=${x.id}">${t(x.name)}</a>`);
const pct = x => x == null ? '–' : `${Math.round(x * 10) / 10}%`;
const qtyText = q => q === undefined ? '' : (Math.round(q * 1000) / 1000).toLocaleString('en-US');

export function reserveDies(db, req, orderId, on) {
  for (const { die_id: id } of db.all('SELECT DISTINCT e.die_id FROM items i JOIN estimates e ON e.id=i.estimate_id WHERE i.order_id=? AND e.die_id IS NOT NULL', orderId)) {
    const now = db.get("SELECT kind, order_id FROM tool_events WHERE die_id=? AND kind IN ('reserve','release') ORDER BY id DESC LIMIT 1", id), held = now?.kind === 'reserve' && now.order_id;
    if (on ? !held : held === orderId) db.insert('tool_events', { die_id: id, order_id: orderId, kind: on ? 'reserve' : 'release', date: req.today, user_id: req.user.id });
  }
}

export function quoteRoutes(app, db, { visible, checkDiscount }) {
  const gate = [need('orders'), need('prices')];
  const defaults = (req, spec, customer) => ({ qtys: [], main: null, v: Object.fromEntries(spec.fields.map(f => [f.k, f.def])), mat: {}, own: {}, front: Object.fromEntries(spec.parts.map(p => [p.k, p.front ?? 0])), back: Object.fromEntries(spec.parts.map(p => [p.k, p.back ?? 0])),
    flat: {}, pick: {}, src: {}, typed: {}, on: Object.fromEntries(spec.steps.filter(s => s.optional === 'on').map(s => [s.k, true])), die: null, how: req.s.price_how || 'markup', percent: customer?.profit != null ? customer.profit : req.s.rate_all_margin === '' || req.s.rate_all_margin == null ? null : Number(req.s.rate_all_margin), overhead: Number(req.s.overhead || 0), extra: 0, extra_note: '', price: null });

  function read(req, spec, b) {
    const dec = req.s.dec, get = k => typeof b[k] === 'string' ? b[k].trim() : '';
    const qtys = [...new Set(get('qtys').replace(/(\d)[,،](?=\d{3}(\D|$))/g, '$1').split(/[\s,;،/]+/).filter(Boolean).map(x => { const q = num(x, t('Quantity'), { min: 1, max: 1e8 }); if (!Number.isInteger(q)) throw new UserError(t('“{0}” must be a whole number', t('Quantity'))); return q; }))];
    if (!qtys.length) throw new UserError(t('Enter “{0}”', t('Quantity')));
    if (qtys.length > 6) throw new UserError(t('Compare at most 6 quantities at a time'));
    const out = { qtys, main: qtys.includes(Number(b.main)) ? Number(b.main) : qtys[0], v: {}, mat: {}, own: {}, front: {}, back: {}, flat: {}, pick: {}, src: {}, typed: {}, on: {} };
    for (const f of spec.fields) {
      const v = num(b[`v_${f.k}`], t(f.label), { min: f.min ?? 0, max: f.max ?? 1e6 });
      if ((f.int && !Number.isInteger(v))) throw new UserError(t('“{0}” must be a whole number', t(f.label)));
      if (f.choices && !f.choices.some(c => c[0] === v)) throw new UserError(t('Choose “{0}”', t(f.label)));
      out.v[f.k] = v;
    }
    for (const p of spec.parts) {
      out.mat[p.k] = Number(b[`mat_${p.k}`]) || null; if (b[`own_${p.k}`]) out.own[p.k] = true;
      const colours = (side, l) => { const v = num(b[`${side}_${p.k}`], l, { empty: 0, max: 12 }); if (!Number.isInteger(v)) throw new UserError(t('“{0}” must be a whole number', l)); return v; };
      out.front[p.k] = colours('front', t('Front colours')); out.back[p.k] = colours('back', t('Back colours'));
      const w = num(b[`fw_${p.k}`], t('Flat width'), { empty: 0, max: 1e5 }), h = num(b[`fh_${p.k}`], t('Flat height'), { empty: 0, max: 1e5 });
      if (Boolean(w) !== Boolean(h)) throw new UserError(t('Enter both the flat width and the flat height, or neither'));
      if (w) out.flat[p.k] = { w, h };
      if (/^\d+(\/\dx\d)?$/.test(get(`pick_${p.k}`))) out.pick[p.k] = get(`pick_${p.k}`);
    }
    for (const s of spec.steps) {
      if (s.optional && b[`on_${s.k}`]) out.on[s.k] = true;
      if (/^\d+:([ms]\d+|i)$/.test(get(`src_${s.k}`))) out.src[s.k] = get(`src_${s.k}`);
      const c = num(b[`typed_${s.k}`], t(s.name), { empty: null }); if (c != null) out.typed[s.k] = toMills(c, dec);
    }
    const m = (k, l, e) => { const v = num(b[k], l, { empty: e }); return v == null ? e : toMills(v, dec); };
    return { ...out, die: Number(b.die) || null, how: oneOf(b.how || 'markup', ['markup', 'margin'], t('Profit')), percent: num(b.percent, t('Profit'), { max: 1000, empty: null }), overhead: num(b.overhead, t('Overhead'), { max: 500, empty: 0 }), extra: m('extra', t('Other costs'), 0), extra_note: str(b.extra_note, t('What for'), { required: false }), price: m('price', t('Selling price before VAT'), null) };
  }

  // Works out every quantity with today's rates, and what must be checked by a person.
  function work(req, o, tpl, spec, inp) {
    const materials = pricedStock(db, req.today).map(m => ({ ...m, qty: m.free })), dies = spec.die ? findDies(db, req, spec.die, inp.v, { customer: o.customer_id, order: o.id, gsm: materials.find(m => m.id === inp.mat[spec.parts.find(p => p.die)?.k])?.gsm }) : [], die = inp.die ? dies.find(d => d.id === inp.die) : null;
    if (inp.die && !die) throw new UserError(t('That die cannot be used for this size, material or customer'));
    const ctx = { dec: req.s.dec, branch: o.branch_id, die: die ?? null, materials, machines: db.all('SELECT * FROM machines'), operations: db.all('SELECT * FROM operations'), rates: currentRates(db, req.today) };
    const rows = inp.qtys.map(qty => {
      try {
        const r = estimate(ctx, spec, inp, qty), direct = r.material + r.work, overhead = roundMills(direct * inp.overhead / 100, req.s.dec), cost = direct + overhead + inp.extra;
        const calc = inp.percent == null ? null : toMills(sellingPrice(cost, inp.how, inp.percent) / 1000, req.s.dec), price = qty === inp.main && inp.price != null ? inp.price : calc;
        return { qty, r, overhead, cost, calc, price };
      } catch (e) { if (!(e instanceof UserError) || qty === inp.main) throw e; return { qty, error: e.message }; }
    });
    const main = rows.find(x => x.qty === inp.main), margin = marginOf(main.cost, main.price ?? 0), least = req.s.min_margin === '' || req.s.min_margin == null ? null : Number(req.s.min_margin), reasons = [];
    if (!tpl.checked_at) reasons.push(['template', tpl.name]);
    for (const p of spec.parts) if (inp.flat[p.k]) reasons.push(['flat', p.name]);
    if (die) {
      const no = dieNo(die.id);
      if (die.diff > 0) reasons.push(['die_near', no, die.diff]);
      if (die.condition === 'worn') reasons.push(['die_worn', no]);
      if (die.held) reasons.push(['die_reserved', no, die.held]);
      if (die.ask) reasons.push(['die_owner', no, die.ask]);
      if (die.unknown) reasons.push(['die_style', no]);
    }
    for (const s of steps(main.r)) if (s.typed) reasons.push(['typed', s.name]);
    if (main.price != null) { if (main.price < main.cost) reasons.push(['loss']); else if (least != null && margin < least - 1e-9) reasons.push(['margin', Math.round(margin * 10) / 10, least]); }
    return { rows, main, margin, reasons, dies, die };
  }
  const steps = r => [...r.parts.flatMap(p => p.steps), ...r.steps];

  // ---- showing a result: live while pricing (form controls) or frozen ----
  const picture = p => {
    if (p.width === 'roll' || !p.blocks?.length) return null;
    const [w, h] = p.sheet, [rw, rh] = p.room, k = 220 / Math.max(w, h);
    return html`<svg class="sheetpic" viewBox="-1 -1 ${w + 2} ${h + 2}" width="${Math.round(w * k)}" height="${Math.round(h * k)}" role="img" aria-label="${t('{0} pieces on one sheet', p.ups)}"><rect class="paper-edge" width="${w}" height="${h}"/><rect class="room" width="${rw}" height="${rh}"/>
      ${p.blocks.flatMap(b => Array.from({ length: Math.min(400, b.cols * b.rows) }, (_, i) => html`<rect class="up" x="${b.x + i % b.cols * (b.w + p.gap)}" y="${b.y + Math.floor(i / b.cols) * (b.h + p.gap)}" width="${b.w}" height="${b.h}"/>`))}</svg>`;
  };
  const dims = (a, b) => `${qtyText(Math.round(a * 100) / 100)} × ${qtyText(Math.round(b * 100) / 100)}`;
  const partFacts = p => [
    p.w && [t('Flat size'), `${dims(p.w, p.h)} ${t('cm')}`], [t('Pieces needed'), qtyText(p.need)], [t('Material'), p.material_name],
    ...p.kind === 'sheet' ? [[t('Press sheet'), `${dims(...p.sheet)} ${t('cm')}${p.cut[0] * p.cut[1] > 1 ? ` (${t('{0} from each bought sheet', p.cut[0] * p.cut[1])})` : ''}`], [t('Pieces per sheet'), p.ups], [t('Press sheets, with waste'), qtyText(p.gross)], p.plates > 0 && [t('Plates or colour runs'), p.plates]] : [],
    ...p.kind === 'roll' ? [[t('Roll length used'), `${qtyText(p.length)} ${t('metres')}`], [t('Pieces across the roll'), p.across], p.panels > 1 && [t('Panels to join'), p.panels]] : [],
    [t('From stock'), `${qtyText(p.material_qty)} ${p.unit}`], p.kg && [t('Weight'), `${qtyText(p.kg)} kg`], p.util && [t('Sheet used'), pct(p.util * 100)], (p.front || p.back) && [t('Colours'), `${p.front} + ${p.back}`],
  ].filter(Boolean);
  const facts = l => html`<dl class="specs">${l.map(([k, v]) => html`<div><dt>${k}</dt><dd>${n(v)}</dd></div>`)}</dl>`;
  const how = (req, s) => s.typed ? t('Typed for this job') : s.lines.map((l, i) => html`${i > 0 && html`<br>`}${t(BASES[l.basis][0])}: ${n(qtyText(l.qty / (BASES[l.basis][1] || 1)))} × ${n(qtyText(l.run / 1e6))}${l.setup > 0 && html` + ${money(req, l.setup)}`}${l.minimum > 0 && html` <small>${t('minimum')} ${money(req, l.minimum)}</small>`}`);
  const who = s => [s.op !== s.name && t(s.op), s.who || (s.supplier ? '' : t('Our press'))].filter(Boolean).join(' · ');
  const breakdown = (req, r, live, inp) => {
    const row = s => html`<tr class="${s.missing ? 'low' : ''}"><td>${t(s.name)}</td><td>${live && s.options.length > 1 ? select(`src_${s.k}`, [['', t('Cheapest: {0}', who(s))], ...s.options.map(o => [o.key, `${t(o.op)} · ${o.name || t('Our press')}${o.cost != null ? ` · ${fmt(o.cost, req.s.dec)}` : ` · ${t('no price')}`}`])], inp.src[s.k]) : who(s)}</td><td>${n(qtyText(s.input))}</td><td>${s.hours !== undefined && n(qtyText(s.hours))}</td><td>${s.missing ? html`<b class="late">${t('No price yet')}</b> ${can(req.user, 'rates') && html`<a href="/rates?op=${s.op_id}#add" target="_blank">${t('Add rate')}</a>`}` : how(req, s)}</td>
      <td>${money(req, s.cost)}</td>${live && html`<td>${numInput(`typed_${s.k}`, inp.typed[s.k] != null ? inp.typed[s.k] / 1000 : '', { 'aria-label': t('Cost for this job only'), class: 'small' })}</td>`}</tr>`;
    return table([t('Cost of'), t('Done by'), t('Input'), t('Hours'), t('How it is charged'), t('Cost'), ...live ? [t('Cost for this job only')] : []], [
      ...r.parts.flatMap(p => [html`<tr class="group"><th colspan="7">${t(p.name)}</th></tr>`, html`<tr class="${p.material_missing ? 'low' : ''}"><td>${p.material_name}</td><td>${p.own ? t('Customer supplies it') : p.price_from === 'stock' ? t('Average stock cost') : t('Price list')}</td><td>${n(qtyText(p.material_qty))} ${p.unit}</td><td></td><td>${p.material_missing ? html`<b class="late">${t('No price yet')}</b> <a href="/stock/prices" target="_blank">${t('Price list')}</a>` : !p.own && n(`${qtyText(p.material_qty)} × ${qtyText(p.price / 1e6)}`)}</td><td>${money(req, p.material_cost)}</td>${live && html`<td></td>`}</tr>`, ...p.steps.map(row)]),
      r.steps.length > 0 && html`<tr class="group"><th colspan="7">${t('Whole job')}</th></tr>`, ...r.steps.map(row)].filter(Boolean), '');
  };
  const total = (req, x, inp) => html`<dl class="totals wide"><div><dt>${t('Materials')}</dt><dd>${money(req, x.r.material)}</dd></div><div><dt>${t('Work')}</dt><dd>${money(req, x.r.work)}</dd></div>${x.overhead > 0 && html`<div><dt>${t('Overhead')}</dt><dd>${money(req, x.overhead)}</dd></div>`}${inp.extra > 0 && html`<div><dt>${inp.extra_note || t('Other costs')}</dt><dd>${money(req, inp.extra)}</dd></div>`}
    <div class="grand"><dt>${t('Cost')}</dt><dd>${cash(req, x.cost)}</dd></div>${x.price != null && html`<div class="grand"><dt>${t('Price before VAT')}</dt><dd>${cash(req, x.price)}</dd></div><div><dt>${t('For one')}</dt><dd>${n(fmt(x.price / x.qty, 3))}</dd></div><div><dt>${t('Profit')}</dt><dd>${money(req, x.price - x.cost)} <small>${n(pct(marginOf(x.cost, x.price)))}</small></dd></div>`}</dl>`;
  const reasonList = l => l.length > 0 && html`<section class="card warn"><h2>${t('Needs a technical check before the job starts')}</h2><ul>${l.map(r => html`<li>${reasonText(r)}</li>`)}</ul></section>`;

  const live = (req, w, inp, spec) => {
    const x = w.main, gaps = x.r.gaps;
    return html`<div data-slot="sum">${total(req, x, inp)}${gaps.length > 0 && html`<p class="late">${t('Some prices are missing, so this cannot be saved yet: {0}', gaps.map(g => t(g.name)).join(t(', ')))}</p>`}${inp.percent == null && inp.price == null && html`<p class="late">${t('Enter the profit or a selling price')}</p>`}</div>
    <div data-slot="more">${inp.qtys.length > 1 && html`<section class="card"><h2>${t('Quantities compared')}</h2>${table([t('Quantity'), t('Cost'), t('Price before VAT'), t('For one'), t('Profit')], w.rows.map(y => html`<tr><td><label class="tick"><input type="radio" name="main" value="${y.qty}" ${y.qty === inp.main && html`checked`}> ${n(y.qty)}</label></td>${y.error ? html`<td colspan="4">${y.error}</td>` : html`<td>${money(req, y.cost)}</td><td>${y.price != null && money(req, y.price)}</td><td>${y.price != null && n(fmt(y.price / y.qty, 3))}</td><td>${y.price != null && n(pct(marginOf(y.cost, y.price)))}</td>`}</tr>`), '')}</section>`}
      ${spec.die && html`<section class="card"><h2>${t('Dies you already have')}</h2>${table(['', t('Die'), t('Size'), t('Match'), t('Where it is kept')], [html`<tr><td><input type="radio" name="die" value="" aria-label="${t('Make a new die')}" ${!inp.die && html`checked`}></td><td colspan="4">${t('Make a new die')}${!inp.die && x.r.steps.filter(s => s.tool || s.k === spec.steps.find(z => z.tool)?.k).map(s => html`: ${cash(req, s.cost)}`)}</td></tr>`, ...w.dies.map(d => html`<tr><td><input type="radio" name="die" value="${d.id}" aria-label="${dieNo(d.id)}" ${inp.die === d.id && html`checked`}></td><td><a href="/dies/${d.id}" target="_blank">${n(dieNo(d.id))}</a> ${d.name}</td><td>${size(d)}</td>
        <td>${d.diff > 0 ? t('Close: {0} cm different', d.diff) : html`<b class="good">${t('Same size')}</b>`}${[d.unknown && t('construction not saved'), d.condition === 'worn' && t('worn'), d.held && t('reserved for job {0}', d.held), d.ask && t('ask {0} first', d.ask)].filter(Boolean).map(s => html`<br><small>${s}</small>`)}</td><td>${d.location}</td></tr>`)], '')}</section>`}
      ${x.r.parts.map(p => html`<section class="card"><h2>${t(p.name)}</h2><div class="plan">${picture(p)}${facts(partFacts(p))}</div>${!p.own && p.stock < p.material_qty && html`<p class="late">${t('Only {0} {1} in stock', qtyText(p.stock), p.unit)}</p>`}
        ${p.options?.length > 0 && (p.options.length > 1 || inp.pick[p.k]) && html`<h3>${t('Other ways to print it, cheapest first')}</h3>${table(['', t('Material'), t('Press sheet'), t('Pieces per sheet'), t('Press'), t('From stock'), t('Sheet used'), t('Cost of this part')], [html`<tr><td><input type="radio" name="pick_${p.k}" value="" data-src="" data-for="src_${spec.steps.find(s => s.print && s.part === p.k)?.k ?? ''}" aria-label="${t('Always the cheapest')}" ${!inp.pick[p.k] && html`checked`}></td><td colspan="7">${t('Always the cheapest')}</td></tr>`,
          ...p.options.map(o => html`<tr><td><input type="radio" name="pick_${p.k}" value="${o.pick}" data-src="${o.source}" data-for="src_${spec.steps.find(s => s.print && s.part === p.k)?.k ?? ''}" aria-label="${t('Use this')}" ${inp.pick[p.k] && p.pick === o.pick && o.source === (p.steps.find(s => s.k === spec.steps.find(z => z.print && z.part === p.k)?.k)?.source ?? '') && html`checked`}></td><td>${o.material}</td><td>${o.sheet && n(dims(...o.sheet))}</td><td>${n(o.ups ?? o.across)}</td><td>${o.press || t('Our press')}</td><td>${n(qtyText(o.qty))} ${o.unit}${o.stock < o.qty && html` <small class="late">${t('not enough')}</small>`}</td><td>${n(pct(o.util * 100))}</td><td>${o.gaps ? t('no price') : money(req, o.total)}</td></tr>`)], '')}`}</section>`)}
      <section class="card"><h2>${t('Where the cost comes from')}</h2>${breakdown(req, x.r, true, inp)}</section>${reasonList(w.reasons)}</div>`;
  };

  // ---- pages ----
  const page = (req, res, o, tpl, inp, { item, old, first } = {}) => {
    const spec = JSON.parse(tpl.spec), mats = pricedStock(db, req.today).filter(m => (m.active && (!m.owner_id || m.owner_id === o.customer_id)) || Object.values(inp.mat).includes(m.id)), base = `/orders/${o.id}/estimate`;
    let out; try { if (first) throw new UserError(t('Fill in the numbers to see the cost')); out = live(req, work(req, o, tpl, spec, inp), inp, spec); } catch (e) { if (!(e instanceof UserError)) throw e; out = html`<div data-slot="sum"><p class="empty">${e.message}</p></div><div data-slot="more"></div>`; }
    const [sum, more] = [String(out).split('<div data-slot="more">')].map(([a, b]) => [raw(a), raw(`<div data-slot="more">${b}`)])[0], options = spec.steps.filter(s => s.optional);
    res.page(t(tpl.name), html`<p class="sub"><a href="/orders/${o.id}">${o.title}</a></p><h1>${t(tpl.name)}</h1>${old && old.template_version_id !== tpl.id && html`<p class="card">${t('This template was changed after the last price. The new version is used now.')}</p>`}
      <form method="post" action="${base}${item ? `/${item.id}` : ''}" class="calc" data-estimate="${base}/preview"><input type="hidden" name="template" value="${tpl.id}"><div>
      <section class="card">${field(t('Item description'), input('description', item?.description ?? t(tpl.name), { required: true }), t('Shown on the quotation and the invoice'))}<div class="grid">${field(t('Quantity'), input('qtys', inp.qtys.join(', '), { required: true, dir: 'ltr', placeholder: '1000, 2000, 5000' }), t('several to compare'))}
        ${spec.fields.map(f => field(t(f.label), f.choices ? select(`v_${f.k}`, f.choices.map(([v, l]) => [v, t(l)]), inp.v[f.k]) : numInput(`v_${f.k}`, inp.v[f.k], { required: true }), f.unit && t(f.unit)))}</div></section>
      ${spec.parts.map(p => { const list = mats.filter(m => p.kind === 'count' || m.form === p.kind); return html`<section class="card"><h2>${t(p.name)}</h2>${field(t('Material'), select(`mat_${p.k}`, [['', t('Choose the material')], ...list.map(m => [m.id, `${m.name} (${qtyText(m.qty)} ${m.unit})`])], inp.mat[p.k]), !list.length ? html`<a href="/stock#add">${t('Add material')}</a>` : p.kind === 'sheet' && t('other sizes of the same paper are compared too'))}
        ${p.kind === 'sheet' && html`<div class="grid">${field(t('Front colours'), numInput(`front_${p.k}`, inp.front[p.k]))}${field(t('Back colours'), numInput(`back_${p.k}`, inp.back[p.k]))}</div>`}<label class="tick"><input type="checkbox" name="own_${p.k}" value="1" ${inp.own[p.k] && html`checked`}> ${t('The customer supplies this material')}</label>
        ${p.kind !== 'count' && html`<details ${inp.flat[p.k] && html`open`}><summary>${t('Type the flat size instead')}</summary><div class="grid">${field(t('Flat width'), numInput(`fw_${p.k}`, inp.flat[p.k]?.w), t('cm'))}${field(t('Flat height'), numInput(`fh_${p.k}`, inp.flat[p.k]?.h), t('cm'))}</div></details>`}</section>`; })}
      ${options.length > 0 && html`<section class="card"><h2>${t('Extra work')}</h2><div class="checks">${options.map(s => html`<label><input type="checkbox" name="on_${s.k}" value="1" ${inp.on[s.k] && html`checked`}> ${t(s.name)}</label>`)}</div></section>`}</div>
      <aside class="card total"><h2>${t('Price')}</h2>${field(t('Profit'), select('how', [['markup', t('% on top of cost')], ['margin', t('% of the price')]], inp.how))}<div class="grid two">${field('%', numInput('percent', inp.percent))}${field(t('Overhead'), numInput('overhead', inp.overhead || ''), '%')}</div>${field(t('Other costs'), numInput('extra', inp.extra / 1000 || ''), req.s.currency)}${field(t('What for'), input('extra_note', inp.extra_note))}
        ${field(t('Selling price before VAT'), numInput('price', inp.price != null ? inp.price / 1000 : ''), t('Leave empty to use the calculated price'))}<div aria-live="polite">${sum}</div><button class="btn big">${item ? t('Save as a new version') : t('Use this price')}</button></aside>
      <div class="wide">${more}</div></form>`);
  };
  const tplFrom = id => { const x = versionOf(db, Number(id)); if (!x) throw new UserError(t('Record not found'), 404); return x; };
  const itemOf = (req, o) => db.get('SELECT * FROM items WHERE id=? AND order_id=? AND estimate_id IS NOT NULL', req.params.item, o.id) ?? (() => { throw new UserError(t('Item not found'), 404); })();
  const estimateOf = id => db.get('SELECT e.*, u.name who, c.name checker FROM estimates e JOIN users u ON u.id=e.user_id LEFT JOIN users c ON c.id=e.checked_by WHERE e.id=?', id);

  app.get('/orders/:id/estimate', gate, (req, res) => {
    const o = visible(db, req); unlocked(db, o);
    const tpl = latest(db, Number(req.query.template)); if (!tpl?.active) throw new UserError(t('Record not found'), 404);
    page(req, res, o, tpl, defaults(req, JSON.parse(tpl.spec), db.get('SELECT profit FROM parties WHERE id=?', o.customer_id)), { first: true });
  });
  app.post('/orders/:id/estimate/preview', gate, (req, res) => {
    const o = visible(db, req); const tpl = tplFrom(req.body.template), spec = JSON.parse(tpl.spec);
    try { const inp = read(req, spec, req.body); res.send(String(live(req, work(req, o, tpl, spec, inp), inp, spec))); } catch (e) {
      if (!(e instanceof UserError)) throw e;
      res.send(String(html`<div data-slot="sum"><p class="late">${e.message}</p></div>`));
    }
  });
  const save = (req, o, item) => {
    const tpl = tplFrom(req.body.template), inp = read(req, JSON.parse(tpl.spec), req.body);
    if (latest(db, tpl.template_id).id !== tpl.id) throw new UserError(t('This template was just changed. Open the item again to price it with the new version.'));
    store(req, o, tpl, inp, str(req.body.description, t('Item description'), { max: 500 }), item);
  };
  const store = (req, o, tpl, inp, description, item) => {
    const spec = JSON.parse(tpl.spec), w = work(req, o, tpl, spec, inp), x = w.main;
    if (x.r.gaps.length) throw new UserError(t('Some prices are missing, so this cannot be saved yet: {0}', x.r.gaps.map(g => t(g.name)).join(t(', '))));
    if (x.price == null) throw new UserError(t('Enter the profit or a selling price'));
    db.tx(() => {
      unlocked(db, o);
      const first = x.r.parts[0], row = { type: 'product', description, qty: x.qty, spec: JSON.stringify({ template: tpl.name, kind: tpl.kind }), material_id: first.own ? null : first.material, material_qty: first.material_qty, cost: x.cost, price: x.price, manual_price: inp.price != null ? 1 : 0 };
      const itemId = item?.id ?? db.insert('items', { order_id: o.id, ...row });
      const strip = p => ({ ...p, options: undefined, steps: p.steps.map(({ options, ...s }) => s) });
      const result = { ...x.r, parts: x.r.parts.map(strip), steps: x.r.steps.map(({ options, ...s }) => s), overhead: x.overhead, breaks: w.rows.filter(y => !y.error && y.price != null && !y.r.gaps.length).map(y => ({ qty: y.qty, cost: y.cost, price: y.price })) };
      const id = db.insert('estimates', { order_id: o.id, item_id: itemId, no: db.get('SELECT COALESCE(MAX(no),0)+1 v FROM estimates WHERE item_id=?', itemId).v, template_version_id: tpl.id, input: JSON.stringify(inp), result: JSON.stringify(result), reasons: JSON.stringify(w.reasons), die_id: inp.die, qty: x.qty, cost: x.cost, price: x.price, user_id: req.user.id, at: req.now });
      db.update('items', itemId, { ...row, estimate_id: id });
      checkDiscount(req, o);
    });
  };
  // A repeat order: the same specification with today's rates and the newest template. A price typed by hand is kept.
  const again = (req, o, item) => {
    const old = estimateOf(item.estimate_id), tpl = latest(db, versionOf(db, old.template_version_id).template_id), spec = JSON.parse(tpl.spec), d = defaults(req, spec), inp = JSON.parse(old.input);
    store(req, o, tpl, { ...d, ...inp, v: { ...d.v, ...inp.v }, front: { ...d.front, ...inp.front }, back: { ...d.back, ...inp.back } }, item.description);
  };
  app.post('/orders/:id/estimate', gate, (req, res) => { save(req, visible(db, req)); res.redirect(`/orders/${req.params.id}`); });
  app.get('/orders/:id/estimate/:item', gate, (req, res) => {
    const o = visible(db, req); unlocked(db, o);
    const item = itemOf(req, o), old = estimateOf(item.estimate_id), was = versionOf(db, old.template_version_id), tpl = latest(db, was.template_id), spec = JSON.parse(tpl.spec), d = defaults(req, spec), inp = JSON.parse(old.input);
    // Fields added to the template since then start with their usual value.
    page(req, res, o, tpl, { ...d, ...inp, v: { ...d.v, ...inp.v }, front: { ...d.front, ...inp.front }, back: { ...d.back, ...inp.back } }, { item, old });
  });
  app.post('/orders/:id/estimate/:item', gate, (req, res) => { const o = visible(db, req); save(req, o, itemOf(req, o)); res.redirect(`/orders/${o.id}`); });

  // ---- the saved cost sheet and its versions ----
  const flatten = (req, inp, r, spec) => {
    const l = new Map(); for (const f of spec.fields) l.set(t(f.label), f.choices ? t(f.choices.find(c => c[0] === inp.v[f.k])?.[1] ?? '') : qtyText(inp.v[f.k]));
    for (const p of r.parts) { l.set(`${t(p.name)}: ${t('Material')}`, p.material_name); l.set(`${t(p.name)}: ${t('Material cost')}`, fmt(p.material_cost, req.s.dec)); for (const s of p.steps) l.set(`${t(p.name)}: ${t(s.name)}`, `${fmt(s.cost, req.s.dec)} · ${who(s)}`); }
    for (const s of r.steps) l.set(t(s.name), `${fmt(s.cost, req.s.dec)} · ${who(s)}`);
    return l;
  };
  app.get('/estimates/:id', gate, (req, res) => {
    const e = estimateOf(req.params.id); if (!e) throw new UserError(t('Record not found'), 404);
    req.params.id = e.order_id; const o = visible(db, req), item = db.get('SELECT * FROM items WHERE id=?', e.item_id), tpl = versionOf(db, e.template_version_id), spec = JSON.parse(tpl.spec), inp = JSON.parse(e.input), r = JSON.parse(e.result), reasons = JSON.parse(e.reasons);
    const versions = db.all('SELECT e.id, e.no, e.qty, e.cost, e.price, e.at, u.name who FROM estimates e JOIN users u ON u.id=e.user_id WHERE item_id=? ORDER BY no DESC', e.item_id), prev = versions.find(v => v.no < e.no), current = item?.estimate_id === e.id;
    let changes = [];
    if (prev) { const p = estimateOf(prev.id), a = flatten(req, JSON.parse(p.input), JSON.parse(p.result), JSON.parse(versionOf(db, p.template_version_id).spec)), b = flatten(req, inp, r, spec); changes = [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k)).map(k => [k, a.get(k) ?? '–', b.get(k) ?? '–']); }
    const x = { r, qty: e.qty, cost: e.cost, price: e.price, overhead: r.overhead };
    res.page(t('Cost sheet'), html`<p class="sub"><a href="/orders/${o.id}">${o.title}</a></p><div class="head"><div><h1>${item?.description ?? t(tpl.name)}</h1><p class="sub">${t('Cost sheet, version {0}', e.no)} · ${e.who} · ${n(e.at)} · ${t(tpl.name)} ${n(`v${tpl.no}`)}</p></div>${current && !locked(o) && html`<a class="btn ghost" href="/orders/${o.id}/estimate/${item.id}">${t('Change or price again')}</a>`}</div>
      ${!current && html`<p class="card late">${t('This is an old version. It is kept for the record.')}</p>`}
      ${e.checked_at ? html`<p class="card good">${t('Checked')}: ${e.checker} · ${n(e.checked_at)}</p>` : ''}${reasonList(reasons)}
      ${reasons.length > 0 && !e.checked_at && current && can(req.user, 'technical') && html`<section class="next"><div><small>${t('Technical check')}</small><h2>${t('Have you checked the points above?')}</h2></div>${post(`/estimates/${e.id}/check`, t('Yes, approve'), { cls: 'btn big' })}</section>`}
      <div class="cols"><section class="card"><h2>${t('Price')}</h2><p>${t('Quantity')}: <b>${n(e.qty)}</b></p>${total(req, x, inp)}</section><section class="card"><h2>${t('Product')}</h2>${facts([...spec.fields.map(f => [t(f.label), f.choices ? t(f.choices.find(c => c[0] === inp.v[f.k])?.[1] ?? '') : `${qtyText(inp.v[f.k])} ${f.unit ? t(f.unit) : ''}`]), ...e.die_id ? [[t('Die'), dieNo(e.die_id)]] : []])}</section></div>
      ${r.breaks.length > 1 && html`<section class="card"><h2>${t('Quantities compared')}</h2>${table([t('Quantity'), t('Cost'), t('Price before VAT'), t('For one')], r.breaks.map(b => html`<tr><td>${n(b.qty)}</td><td>${money(req, b.cost)}</td><td>${money(req, b.price)}</td><td>${n(fmt(b.price / b.qty, 3))}</td></tr>`), '')}</section>`}
      ${r.parts.map(p => html`<section class="card"><h2>${t(p.name)}</h2><div class="plan">${picture(p)}${facts(partFacts(p))}</div></section>`)}<section class="card"><h2>${t('Where the cost comes from')}</h2>${breakdown(req, r, false, inp)}</section>
      ${prev && html`<section class="card"><h2>${t('Changed since version {0}', prev.no)}</h2>${table([t('Changed'), t('Before'), t('Now')], changes.map(([k, a, b]) => html`<tr><td>${k}</td><td>${a}</td><td>${b}</td></tr>`), t('Nothing in the product or its costs'))}</section>`}
      <section class="card"><h2>${t('Versions')}</h2>${table([t('Version'), t('Date'), t('User'), t('Quantity'), t('Cost'), t('Price')], versions.map(v => html`<tr><td>${v.id === e.id ? html`<b>${n(v.no)}</b>` : html`<a href="/estimates/${v.id}">${n(v.no)}</a>`}</td><td>${n(v.at)}</td><td>${v.who}</td><td>${n(v.qty)}</td><td>${money(req, v.cost)}</td><td>${money(req, v.price)}</td></tr>`), '')}</section>`);
  });
  app.post('/estimates/:id/check', need('technical'), (req, res) => {
    const e = estimateOf(req.params.id); if (!e) throw new UserError(t('Record not found'), 404);
    req.params.id = e.order_id; visible(db, req);
    if (!db.get('SELECT 1 FROM items WHERE estimate_id=?', e.id)) throw new UserError(t('This is an old version. It is kept for the record.'));
    if (!e.checked_at) db.update('estimates', e.id, { checked_by: req.user.id, checked_at: req.now });
    res.redirect(`/estimates/${e.id}`);
  });
  return { partFacts, facts, again };
}
// Priced products on an order that still wait for a technical check.
export const unchecked = (db, orderId) => db.all("SELECT e.id, i.description FROM items i JOIN estimates e ON e.id=i.estimate_id WHERE i.order_id=? AND e.reasons<>'[]' AND e.checked_at IS NULL", orderId);
