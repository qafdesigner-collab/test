import { t } from '../public/i18n.js';
import { UserError, html, str, num, oneOf, can, jobScope, PRODUCTS, DIE_KINDS } from './util.js';
import { need } from './auth.js';
import { field, input, numInput, select, area, table, post, badge, n, orderNo } from './layout.js';
import { uploadForm, fileCard, filesOf, thumb, seesDesign } from './files.js';

export const dieNo = id => `D-${String(id).padStart(4, '0')}`;
export const size = d => [d.l, d.w, d.h].some(Boolean) ? html`${n([d.l, d.w, d.h].map(x => x ?? '–').join(' × '))} ${t('cm')}` : '';
const dieLabel = d => `${dieNo(d.id)} · ${[d.l, d.w, d.h].join('×')} · ${d.name}`;

/* Dies close to a wanted size, nearest first. Any of the three sizes may be left out.
   Length and width are interchangeable: turning the box round does not need another die. */
export function matchDies(dies, want, tolerance) {
  const near = (d, l, w) => [[want.l, l], [want.w, w], [want.h, d.h]].filter(([a]) => a > 0).map(([a, b]) => Math.abs(a - b));
  if (!(want.l > 0 || want.w > 0 || want.h > 0)) return [];
  return dies.map(d => {
    const diffs = [near(d, d.l, d.w), near(d, d.w, d.l)].sort((a, b) => Math.max(...a) - Math.max(...b))[0];
    return { ...d, diff: Math.round(Math.max(...diffs) * 100) / 100, total: diffs.reduce((x, y) => x + y, 0) };
  }).filter(d => d.diff <= tolerance + 1e-9).sort((a, b) => a.total - b.total || a.id - b.id);
}
const tolerance = s => Number(s.die_tolerance ?? 1.5);
const sizeFields = d => html`${field(t('Length'), numInput('l', d.l), t('cm'))}${field(t('Width'), numInput('w', d.w), t('cm'))}${field(t('Height'), numInput('h', d.h), t('cm'))}`;
const optSize = b => ({ l: num(b.l, t('Length'), { max: 1000, empty: null }), w: num(b.w, t('Width'), { max: 1000, empty: null }), h: num(b.h, t('Height'), { max: 1000, empty: null }) });

export const designsOf = (db, partyId) => db.all(`SELECT d.*, (SELECT id FROM files WHERE design_id=d.id ORDER BY has_thumb DESC, id DESC LIMIT 1) cover FROM designs d WHERE party_id=? ORDER BY id DESC`, partyId);
export const designsOfOrder = (db, orderId) => db.all(`SELECT d.*, (SELECT id FROM files WHERE design_id=d.id ORDER BY has_thumb DESC, id DESC LIMIT 1) cover FROM designs d JOIN order_designs x ON x.design_id=d.id WHERE x.order_id=? ORDER BY d.id`, orderId);
const cover = (db, d) => { const f = d.cover && db.get('SELECT * FROM files WHERE id=?', d.cover); return f ? thumb(f) : html`<span class="thumb"><span>${t('No mockup')}</span></span>`; };
export const gallery = (req, db, designs) => html`<div class="gallery">${designs.map(d => html`<figure class="file">${cover(db, d)}<figcaption><a href="/designs/${d.id}">${d.title}</a><br><span class="sub">${t(d.kind)} ${size(d)}</span>
  ${can(req.user, 'viewdies') && d.die_id && html`<br><a href="/dies/${d.die_id}">${t('Die')} ${n(dieNo(d.die_id))}</a>`}</figcaption></figure>`)}</div>`;
export const newDesignForm = (partyId, orderId) => html`<form method="post" action="/designs" class="row"><input type="hidden" name="party_id" value="${partyId}">${orderId && html`<input type="hidden" name="order_id" value="${orderId}">`}
  ${field(t('Name of the product'), input('title', '', { required: true, placeholder: t('Example: Bill book, 2 copies') }))}${field(t('Type'), select('kind', PRODUCTS.map(k => [k, t(k)])))}<button class="btn ghost">${t('Add product')}</button></form>`;

export function designRoutes(app, db) {
  const mockups = need('mockups'), dies = need('dies'), viewdies = need('viewdies');
  const allDies = () => db.all('SELECT * FROM dies ORDER BY id');
  const find = id => db.get('SELECT d.*, p.name customer FROM designs d JOIN parties p ON p.id=d.party_id WHERE d.id=?', id) ?? (() => { throw new UserError(t('Record not found'), 404); })();
  const findDie = id => db.get('SELECT * FROM dies WHERE id=?', id) ?? (() => { throw new UserError(t('Die not found'), 404); })();
  const matchBox = html`<div class="matches" data-matches aria-live="polite"></div>`;

  // ---- products made for a customer ----
  app.post('/designs', mockups, (req, res) => {
    const b = req.body, order = b.order_id ? db.get(`SELECT id, customer_id FROM orders o WHERE id=? ${jobScope(req.user)}`, Number(b.order_id)) : null;
    const party = db.get("SELECT id FROM parties WHERE id=? AND kind='customer'", order?.customer_id ?? Number(b.party_id));
    if (!party || (b.order_id && !order)) throw new UserError(t('Record not found'), 404);
    const id = db.tx(() => {
      const id = db.insert('designs', { party_id: party.id, title: str(b.title, t('Name of the product')), kind: oneOf(b.kind, PRODUCTS, t('Type')), created: req.today });
      if (order) db.insert('order_designs', { order_id: order.id, design_id: id });
      return id;
    });
    res.redirect(`/designs/${id}`);
  });
  app.get('/designs/:id', (req, res) => {
    if (!seesDesign(db, req.user, req.params.id)) throw new UserError(t('Record not found'), 404);
    const d = find(req.params.id), edit = can(req.user, 'mockups'), seeDies = can(req.user, 'viewdies'), files = filesOf(db, 'mockup', d.id);
    const jobs = db.all(`SELECT o.* FROM orders o JOIN order_designs x ON x.order_id=o.id WHERE x.design_id=? ${jobScope(req.user)} ORDER BY o.id DESC`, d.id);
    const die = d.die_id && findDie(d.die_id), close = !die && seeDies ? matchDies(allDies(), d, tolerance(req.s)).slice(0, 5) : [];
    res.page(d.title, html`<p class="sub">${can(req.user, 'customers') ? html`<a href="/customers/${d.party_id}">${d.customer}</a>` : d.customer}</p><div class="head"><h1>${d.title}</h1><span class="sub">${t(d.kind)} ${size(d)}</span></div>
      <section class="card"><h2>${t('Mockups')}</h2>${files.length ? html`<div class="gallery">${files.map(f => fileCard(req, f))}</div>` : html`<p class="empty">${t('No mockups yet')}</p>`}
        ${edit && uploadForm(req, 'mockup', d.id)}<p class="sub">${t('The customer can see mockups after signing in.')}</p></section>
      ${seeDies && html`<section class="card"><h2>${t('Die')}</h2>${die ? html`<p><a href="/dies/${die.id}"><b>${n(dieNo(die.id))}</b></a> ${die.name} · ${size(die)}</p>` : html`<p class="empty">${t('No die chosen')}</p>`}
        ${close.length > 0 && html`<h3>${t('Recommended: you already have dies close to this size')}</h3><ul class="list">${close.map(m => html`<li><a href="/dies/${m.id}">${n(dieNo(m.id))}</a> ${m.name} · ${size(m)} <span>${m.diff ? t('Largest difference {0} cm', m.diff) : t('Same size')}</span>
          ${edit && post(`/designs/${d.id}/die`, t('Use this die'), { cls: 'btn small ghost', fields: { die_id: m.id } })}</li>`)}</ul>`}</section>`}
      ${edit && html`<form method="post" action="/designs/${d.id}" class="card" data-die-match><h2>${t('Edit details')}</h2><div class="grid">
        ${field(t('Name of the product'), input('title', d.title, { required: true }))}${field(t('Type'), select('kind', PRODUCTS.map(k => [k, t(k)]), d.kind))}${sizeFields(d)}
        ${field(t('Die'), select('die_id', [['', t('No die')], ...allDies().map(x => [x.id, dieLabel(x)])], d.die_id), can(req.user, 'dies') && html`<a href="/dies">${t('Add die')}</a>`)}${field(t('Notes'), area('notes', d.notes))}</div>${matchBox}<button class="btn">${t('Save')}</button></form>`}
      <section class="card"><h2>${t('Jobs')}</h2>${table([t('No.'), t('Job'), t('Status')], jobs.map(o => html`<tr><td>${n(orderNo(o.id))}</td><td><a href="/orders/${o.id}">${o.title}</a></td><td>${badge(o.status)}</td></tr>`), t('Not linked to a job yet'))}</section>
      ${edit && post(`/designs/${d.id}/delete`, t('Delete this product'), { cls: 'link danger', confirm: t('Delete this product and all its mockups?') })}`);
  });
  const withDie = (row, id) => {
    const die = id ? findDie(Number(id)) : null;
    // A product with no size of its own takes the size of its die.
    return { ...row, die_id: die?.id ?? null, ...die && row.l == null && row.w == null && row.h == null ? { l: die.l, w: die.w, h: die.h } : {} };
  };
  app.post('/designs/:id', mockups, (req, res) => {
    const d = find(req.params.id), b = req.body;
    db.update('designs', d.id, withDie({ title: str(b.title, t('Name of the product')), kind: oneOf(b.kind, PRODUCTS, t('Type')), notes: str(b.notes, t('Notes'), { required: false, max: 2000 }), ...optSize(b) }, b.die_id));
    res.redirect(`/designs/${d.id}`);
  });
  app.post('/designs/:id/die', mockups, (req, res) => { const d = find(req.params.id); db.update('designs', d.id, withDie({ l: d.l, w: d.w, h: d.h }, req.body.die_id)); res.redirect(`/designs/${d.id}`); });
  app.post('/designs/:id/delete', mockups, async (req, res) => {
    const d = find(req.params.id), files = filesOf(db, 'mockup', d.id);
    db.tx(() => { for (const f of db.all('SELECT id FROM files WHERE design_id=?', d.id)) db.remove('files', f.id); db.run('DELETE FROM order_designs WHERE design_id=?', d.id); db.remove('designs', d.id); });
    await app.locals.eraseFiles(files);
    res.redirect(can(req.user, 'customers') ? `/customers/${d.party_id}` : '/');
  });
  app.post('/orders/:id/designs', mockups, (req, res) => {
    const o = db.get(`SELECT * FROM orders o WHERE id=? ${jobScope(req.user)}`, req.params.id), d = find(Number(req.body.design_id));
    if (!o || d.party_id !== o.customer_id) throw new UserError(t('Record not found'), 404);
    db.run('INSERT OR IGNORE INTO order_designs(order_id, design_id) VALUES(?,?)', o.id, d.id);
    res.redirect(`/orders/${o.id}`);
  });

  // ---- dies ----
  const dieForm = (d, action) => html`<form method="post" action="${action}" class="card" ${!d.id && html`id="add"`} data-die-match="${d.id ?? ''}"><h2>${d.id ? t('Edit die') : t('Add die')}</h2><div class="grid">
    ${field(t('Name'), input('name', d.name, { required: true, placeholder: t('Example: Sweet box with window') }))}${field(t('Type'), select('kind', DIE_KINDS.map(k => [k, t(k)]), d.kind))}
    ${sizeFields(d)}${field(t('Where it is kept'), input('location', d.location, { placeholder: t('Example: Rack 3') }))}${field(t('Notes'), area('notes', d.notes))}</div>${matchBox}<button class="btn">${t('Save')}</button></form>`;
  const readDie = b => {
    return { name: str(b.name, t('Name')), kind: oneOf(b.kind, DIE_KINDS, t('Type')), l: num(b.l, t('Length'), { min: 0.1, max: 1000 }), w: num(b.w, t('Width'), { min: 0.1, max: 1000 }), h: num(b.h, t('Height'), { max: 1000, empty: 0 }), location: str(b.location, t('Where it is kept'), { required: false }), notes: str(b.notes, t('Notes'), { required: false, max: 2000 }) };
  };
  app.get('/dies', viewdies, (req, res) => {
    const want = optSize(req.query), asked = want.l || want.w || want.h;
    const rows = db.all(`SELECT x.*, (SELECT GROUP_CONCAT(name, ', ') FROM (SELECT DISTINCT p.name FROM designs d JOIN parties p ON p.id=d.party_id WHERE d.die_id=x.id)) users FROM dies x ORDER BY id DESC`);
    const list = asked ? matchDies(rows, want, tolerance(req.s)) : rows;
    res.page(t('Dies'), html`<h1>${t('Dies')}</h1><form class="filter">${sizeFields(want)}<button class="btn ghost">${t('Find a die')}</button></form>
      ${asked && html`<p class="sub">${t('Dies within {0} cm of this size, nearest first.', tolerance(req.s))}</p>`}
      ${table([t('No.'), t('Name'), t('Size'), t('Type'), ...asked ? [t('Difference')] : [], t('Where it is kept'), t('Used for')], list.map(d => html`<tr><td><a href="/dies/${d.id}">${n(dieNo(d.id))}</a></td><td>${d.name}</td><td>${size(d)}</td><td>${t(d.kind)}</td>${asked && html`<td>${d.diff ? html`${n(d.diff)} ${t('cm')}` : t('Same size')}</td>`}<td>${d.location}</td><td>${d.users}</td></tr>`), asked ? t('No die close to this size') : t('No dies yet'))}
      ${can(req.user, 'dies') && html`${dieForm({}, '/dies')}<form method="post" action="/dies/settings" class="card"><h2>${t('Recommendations')}</h2><div class="row">${field(t('Suggest dies that differ by up to'), numInput('tolerance', tolerance(req.s), { required: true }), t('cm'))}<button class="btn ghost">${t('Save')}</button></div></form>`}`);
  });
  app.post('/dies', dies, (req, res) => { res.redirect(`/dies/${db.insert('dies', { ...readDie(req.body), created: req.today })}`); });
  app.post('/dies/settings', dies, (req, res) => { db.set('die_tolerance', num(req.body.tolerance, t('Difference'), { max: 50 })); res.redirect('/dies'); });
  app.get('/dies/match', viewdies, (req, res) => {
    const list = matchDies(allDies().filter(d => d.id !== Number(req.query.not)), optSize(req.query), tolerance(req.s)).slice(0, 5);
    res.json(list.map(d => ({ id: d.id, no: dieNo(d.id), name: d.name, size: [d.l, d.w, d.h].join(' × '), diff: d.diff })));
  });
  app.get('/dies/:id', viewdies, (req, res) => {
    const d = findDie(req.params.id), files = filesOf(db, 'dieline', d.id);
    const used = db.all(`SELECT d.id, d.title, d.party_id, p.name customer, o.id order_id, o.title job, o.status, o.date FROM designs d JOIN parties p ON p.id=d.party_id
      LEFT JOIN order_designs x ON x.design_id=d.id LEFT JOIN orders o ON o.id=x.order_id WHERE d.die_id=? ORDER BY o.id DESC, d.id DESC`, d.id);
    const link = can(req.user, 'alljobs') && !req.user.branch_id;
    res.page(dieNo(d.id), html`<div class="head"><div><h1>${n(dieNo(d.id))} ${d.name}</h1><p class="sub">${t(d.kind)}${d.location && html` · ${d.location}`}</p></div><dl class="facts"><div><dt>${t('Length × width × height')}</dt><dd>${size(d)}</dd></div></dl></div>
      ${d.notes && html`<p class="card pre">${d.notes}</p>`}
      <section class="card"><h2>${t('Die line')}</h2>${files.length ? html`<div class="gallery">${files.map(f => fileCard(req, f))}</div>` : html`<p class="empty">${t('No die line uploaded yet')}</p>`}${can(req.user, 'dies') && uploadForm(req, 'dieline', d.id)}<p class="sub">${t('Customers cannot see die lines.')}</p></section>
      <section class="card"><h2>${t('Used for')}</h2>${table([t('Customer'), t('Product'), t('Job'), t('Date'), t('Status')], used.map(u => html`<tr><td>${u.customer}</td><td><a href="/designs/${u.id}">${u.title}</a></td><td>${u.order_id && (link ? html`<a href="/orders/${u.order_id}">${u.job}</a>` : u.job)}</td><td>${u.date && n(u.date)}</td><td>${u.status && badge(u.status)}</td></tr>`), t('This die has not been used yet'))}</section>
      ${can(req.user, 'dies') && dieForm(d, `/dies/${d.id}`)}`);
  });
  app.post('/dies/:id', dies, (req, res) => { const d = findDie(req.params.id); db.update('dies', d.id, readDie(req.body)); res.redirect(`/dies/${d.id}`); });
}
