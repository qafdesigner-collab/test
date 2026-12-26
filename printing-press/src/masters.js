import { t } from '../public/i18n.js';
import { readFile, rm } from 'node:fs/promises';
import { UserError, html, str, num, oneOf, can, toMills, date, DIE_KINDS } from './util.js';
import { need } from './auth.js';
import { asks, ask, onApproved } from './approvals.js';
import { field, input, numInput, select, area, table, post, n, money, cash } from './layout.js';
import { receive } from './files.js';

/* Master lists are described by their fields; pages, validation, CSV and history all come from that description.
   Field types: text, area, num, int, money, select (options: {key: label}), ref (options: SQL giving id, name). cap: needed to see or change the field. */
export const MACHINE_KINDS = ['Offset press', 'Digital press', 'UV flatbed', 'UV roll printer', 'Flex printer', 'Plate setter', 'Lamination', 'Foiling', 'Die cutting', 'Cutting', 'Folding', 'Pasting', 'Binding', 'Bag making', 'Cup forming', 'Other'];
export const MACHINE_STATUS = { working: 'Working', maintenance: 'Under maintenance', broken: 'Broken down' };
export const CUSTOMER_TYPES = { retail: 'Walk-in', corporate: 'Company', trade: 'Trade (print only)' };
export const MATERIAL_KINDS = ['Paper and board', 'Roll', 'Ink and toner', 'Plate', 'Lamination film', 'Foil', 'Adhesive', 'Handle', 'Binding', 'Packing', 'Other'];
export const FORMS = { sheet: 'Sheets', roll: 'Roll, counted in m²', other: 'Other' };
export const GRAINS = { long: 'Long grain', short: 'Short grain' };
const same = list => Object.fromEntries(list.map(x => [x, x]));
const f = (k, label, type = 'text', o = {}) => ({ k, label, type, ...o });
const DEP = f('department_id', 'Department', 'ref', { sql: 'SELECT id, name FROM departments WHERE active=1 OR id=? ORDER BY name', from: 'departments' });
const BRANCH = f('branch_id', 'Branch', 'ref', { sql: 'SELECT id, name FROM branches WHERE active=1 OR id=? ORDER BY id', from: 'branches' });
const NOTES = f('notes', 'Notes', 'area');

export const MASTERS = {
  machines: { title: 'Machines', add: 'Add machine', view: 'plan', edit: 'masters', list: ['kind', 'department_id', 'status', 'max_w', 'max_h', 'speed', 'hour_rate'], fields: [
    f('name', 'Name', 'text', { req: true, placeholder: 'Example: Heidelberg SM 74' }), f('kind', 'Type', 'select', { req: true, options: same(MACHINE_KINDS) }), DEP, BRANCH, f('status', 'Condition', 'select', { req: true, def: 'working', options: MACHINE_STATUS }),
    f('max_w', 'Largest sheet width', 'num', { unit: 'cm' }), f('max_h', 'Largest sheet height', 'num', { unit: 'cm' }), f('min_w', 'Smallest sheet width', 'num', { unit: 'cm' }), f('min_h', 'Smallest sheet height', 'num', { unit: 'cm' }),
    f('print_w', 'Printable width', 'num', { unit: 'cm' }), f('print_h', 'Printable height', 'num', { unit: 'cm' }), f('gsm_min', 'Thinnest paper', 'num', { unit: 'gsm' }), f('gsm_max', 'Thickest paper', 'num', { unit: 'gsm' }),
    f('colours', 'Colours', 'int'), f('speed', 'Speed', 'num', { unit: 'per hour' }), f('setup_min', 'Setup time', 'num', { unit: 'minutes' }), f('setup_waste', 'Setup waste', 'int', { unit: 'sheets' }), f('hours_day', 'Working hours a day', 'num', { max: 24, hint: 'Empty means the hours of its stage on the plan' }), f('hour_rate', 'Cost per hour', 'money', { cap: 'rates' }), NOTES],
  check(r) {
    for (const [a, b] of [['min_w', 'max_w'], ['min_h', 'max_h'], ['print_w', 'max_w'], ['print_h', 'max_h'], ['gsm_min', 'gsm_max']]) if (r[a] != null && r[b] != null && r[a] > r[b]) throw new UserError(t('“{0}” cannot be more than “{1}”', label('machines', a), label('machines', b)));
  } },
  operations: { title: 'Operations', add: 'Add operation', view: 'rates', edit: 'rates', list: ['department_id', 'machine_kind'], fields: [f('name', 'Name', 'text', { req: true }), DEP, f('machine_kind', 'Machine type', 'select', { options: same(MACHINE_KINDS) }), NOTES] },
  departments: { title: 'Departments', add: 'Add department', view: 'masters', edit: 'masters', list: ['lanes', 'notes'], fields: [f('name', 'Name', 'text', { req: true }), f('lanes', 'Jobs at the same time', 'int', { min: 1, max: 100, hint: 'For work without a machine. Empty means 1' }), f('hour_rate', 'Wages per hour', 'money', { cap: 'rates', hint: 'For everyone who works on one job together' }), NOTES] },
  branches: { title: 'Branches', add: 'Add branch', view: 'settings', edit: 'settings', list: ['phone', 'address'], fields: [f('name', 'Name', 'text', { req: true }), f('phone', 'Phone'), f('address', 'Address')] },
  places: { title: 'Places in the store', add: 'Add place', view: 'stock', edit: 'store', list: ['branch_id', 'notes'], fields: [f('name', 'Name', 'text', { req: true, placeholder: 'Example: Main store, rack A2' }), BRANCH, NOTES] },
  // The next three have pages of their own (parties.js, stock.js) and use this description for their extra fields and CSV.
  customers: { title: 'Customers', table: 'parties', kind: 'customer', page: true, view: 'customers', edit: 'customers', fields: [
    f('name', 'Name', 'text', { req: true }), f('type', 'Customer type', 'select', { options: CUSTOMER_TYPES }), f('phone', 'Phone'), f('email', 'Email'), f('address', 'Address'), f('city', 'City'), f('tax_no', 'Tax registration number (TRN)'),
    f('credit_limit', 'Credit limit', 'money', { cap: 'credit', hint: 'Empty means no limit' }), f('credit_days', 'Payment terms', 'int', { cap: 'credit', unit: 'days', max: 365 }), f('salesman_id', 'Salesman', 'ref', { sql: "SELECT id, name FROM users WHERE role='sales' AND (active=1 OR id=?) ORDER BY name", from: 'users' }),
    f('profit', 'Usual profit', 'num', { cap: 'prices', unit: '%', max: 1000, hint: '% for this customer. Empty means the normal one' }), NOTES] },
  suppliers: { title: 'Suppliers', table: 'parties', kind: 'supplier', page: true, view: 'suppliers', edit: 'suppliers', fields: [
    f('name', 'Name', 'text', { req: true }), f('services', 'What they supply', 'text', { placeholder: 'Example: Paper, foiling, spot UV' }), f('phone', 'Phone'), f('email', 'Email'), f('address', 'Address'), f('city', 'City'), f('tax_no', 'Tax registration number (TRN)'), f('lead_days', 'Usual delivery time', 'int', { unit: 'days', max: 365 }), NOTES] },
  materials: { title: 'Materials', page: true, view: 'stock', edit: 'masters', path: '/stock', fields: [
    f('name', 'Name', 'text', { req: true, placeholder: 'Example: Art paper 150 gsm 70×100' }), f('category', 'Type', 'select', { options: same(MATERIAL_KINDS) }), f('form', 'How it is counted', 'select', { req: true, def: 'other', options: FORMS }), f('unit', 'Unit', 'text', { max: 20, hint: 'Only for “Other”' }),
    f('gsm', 'Weight', 'num', { unit: 'gsm', max: 5000 }), f('width', 'Width', 'num', { unit: 'cm' }), f('height', 'Height', 'num', { unit: 'cm' }), f('roll_length', 'Roll length', 'num', { unit: 'metres' }), f('caliper', 'Thickness', 'num', { unit: 'microns' }),
    f('grain', 'Grain', 'select', { options: GRAINS }), f('coating', 'Coating'), f('brand', 'Brand'), f('pack_qty', 'Quantity in one pack or ream', 'num'),
    f('supplier_id', 'Usual supplier', 'ref', { sql: "SELECT id, name FROM parties WHERE kind='supplier' AND (active=1 OR id=?) ORDER BY name", from: 'parties' }), f('min_qty', 'Alert level', 'num', { def: 0, hint: 'Alerts when stock reaches this' })],
  check(r) {
    // Conversions are exact only if the counting unit is the one they are defined for.
    if (r.form === 'sheet') r.unit = t('sheet'); else if (r.form === 'roll') r.unit = t('m²');
    if (!r.unit) throw new UserError(t('Enter “{0}”', t('Unit')));
  } },
};
// Tooling keeps its own page (designs.js); this describes its extra fields and CSV.
export const TOOLS = { die: 'Cutting die', foil: 'Foil block', emboss: 'Embossing block', plate: 'Plate', other: 'Other' };
export const REUSE = { any: 'Any customer', ask: 'Others only if the owner agrees', owner: 'Only the owner' };
export const CONDITION = { good: 'Good', worn: 'Worn', damaged: 'Damaged', lost: 'Lost' };
MASTERS.dies = { title: 'Dies and tooling', page: true, created: true, view: 'viewdies', edit: 'dies', fields: [
  f('name', 'Name', 'text', { req: true }), f('kind', 'Type', 'select', { req: true, options: same(DIE_KINDS) }), f('l', 'Length', 'num', { req: true, unit: 'cm', max: 1000 }), f('w', 'Width', 'num', { req: true, unit: 'cm', max: 1000 }), f('h', 'Height', 'num', { def: 0, unit: 'cm', max: 1000 }), f('location', 'Where it is kept'),
  f('tool', 'Tool', 'select', { req: true, def: 'die', options: TOOLS }), f('style', 'Construction', 'text', { max: 80, placeholder: 'Example: Straight tuck' }), f('condition', 'Condition', 'select', { req: true, def: 'good', options: CONDITION }),
  f('open_w', 'Flat width', 'num', { unit: 'cm' }), f('open_h', 'Flat height', 'num', { unit: 'cm' }), f('ups', 'Pieces cut at once', 'int'), f('sheet_w', 'Sheet width it needs', 'num', { unit: 'cm' }), f('sheet_h', 'Sheet height it needs', 'num', { unit: 'cm' }),
  f('gsm_min', 'Thinnest paper', 'num', { unit: 'gsm' }), f('gsm_max', 'Thickest paper', 'num', { unit: 'gsm' }), f('party_id', 'Belongs to', 'ref', { sql: "SELECT id, name FROM parties WHERE kind='customer' AND (active=1 OR id=?) ORDER BY name", from: 'parties' }), f('reuse', 'Who may use it', 'select', { req: true, def: 'any', options: REUSE }),
  f('cost', 'Making cost', 'money', { cap: 'prices' }), f('life', 'Expected uses', 'int'), NOTES],
check(r) {
  if (r.reuse !== undefined && r.reuse !== 'any' && !r.party_id) throw new UserError(t('Choose “{0}”', t('Belongs to')));
  const l = k => t(MASTERS.dies.fields.find(x => x.k === k).label);
  if (r.gsm_min != null && r.gsm_max != null && r.gsm_min > r.gsm_max) throw new UserError(t('“{0}” cannot be more than “{1}”', l('gsm_min'), l('gsm_max')));
  for (const [a, b] of [['open_w', 'open_h'], ['sheet_w', 'sheet_h']]) if (Boolean(r[a]) !== Boolean(r[b])) throw new UserError(t('Enter both “{0}” and “{1}”, or neither', l(a), l(b)));
} };
const label = (m, k) => t(MASTERS[m].fields.find(x => x.k === k).label);
const visible = (req, spec, group) => spec.fields.filter(x => (!x.cap || can(req.user, x.cap)) && (!group || group.includes(x.k)));

export const masterFields = (db, req, spec, row = {}, only) => visible(req, spec, only).map(x => {
  const v = row[x.k], attrs = { required: x.req, placeholder: x.placeholder && t(x.placeholder) }, hint = x.hint ? t(x.hint) : x.unit ? t(x.unit) : x.type === 'money' ? req.s.currency : null;
  const blank = x.req ? [] : [['', t('Not set')]];
  return field(t(x.label), x.type === 'area' ? area(x.k, v) : x.type === 'select' ? select(x.k, [...blank, ...Object.entries(x.options).map(([k, l]) => [k, t(l)])], v || x.def)
    : x.type === 'ref' ? select(x.k, [...blank, ...db.all(x.sql, v ?? 0).map(r => [r.id, t(r.name)])], v)
      : x.type === 'text' ? input(x.k, v, attrs) : numInput(x.k, x.type === 'money' && v != null ? v / 1000 : v ?? x.def, attrs), hint);
});
export const readMaster = (db, req, spec, b, only) => {
  const r = {};
  for (const x of visible(req, spec, only)) {
    const v = b[x.k], l = t(x.label);
    if (x.type === 'text' || x.type === 'area') r[x.k] = str(v, l, { required: Boolean(x.req), max: x.max ?? (x.type === 'area' ? 2000 : 200) });
    else if (x.type === 'select') r[x.k] = v || x.def || x.req ? oneOf(v || x.def, Object.keys(x.options), l) : '';
    else if (x.type === 'ref') { r[x.k] = v ? Number(v) : null; if (v && !db.all(x.sql, 0).some(o => o.id === r[x.k]) && !db.get(`SELECT 1 FROM ${x.from} WHERE id=? AND active=0`, r[x.k])) throw new UserError(t('Choose “{0}”', l)); }
    else {
      r[x.k] = num(v, l, { max: x.max ?? 1e9, min: x.min ?? 0, empty: x.req && x.def == null ? undefined : x.def ?? null });
      if (x.type === 'int' && r[x.k] != null && !Number.isInteger(r[x.k])) throw new UserError(t('“{0}” must be a whole number', l));
      if (x.type === 'money' && r[x.k] != null) r[x.k] = toMills(r[x.k], req.s.dec);
    }
  }
  spec.check?.(r);
  return r;
};

// ---- CSV ----
const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d .]+$/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; // a leading ' stops spreadsheets running text as a formula
export const toCsv = rows => '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
export function parseCsv(text) {
  const rows = [[]]; let s = '', q = false;
  text = text.replace(/^\ufeff/, '');
  const first = text.split('\n', 1)[0], sep = !first.includes(',') && first.includes(';') ? ';' : ','; // Excel uses ; in some regions
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { s += '"'; i++; } else q = false; } else s += c; }
    else if (c === '"' && !s) q = true;
    else if (c === sep) { rows.at(-1).push(s); s = ''; }
    else if (c === '\n') { rows.at(-1).push(s.replace(/\r$/, '')); s = ''; rows.push([]); }
    else s += c;
  }
  rows.at(-1).push(s.replace(/\r$/, ''));
  return rows.filter(r => r.some(x => x.trim()));
}
const pathOf = (key, spec) => spec.path ?? `/${key}`;
export const csvTools = (req, key) => can(req.user, 'masters') && can(req.user, MASTERS[key].edit) && html`<details class="card"><summary>${t('Import or export with Excel')}</summary>
  <p class="sub">${t('Download the list as CSV, change it in Excel, save as CSV and upload it here. Rows with an id are updated, rows without one are added. If any row has a mistake, nothing is saved.')}</p>
  <p><a class="btn ghost" href="/csv/${key}">${t('Download list')}</a></p><form method="post" enctype="multipart/form-data" action="/csv/${key}" class="upload plain">${field(t('CSV file'), html`<input type="file" name="file" accept=".csv" required>`)}<button class="btn ghost">${t('Import')}</button></form></details>`;
export const historyOf = (db, req, prefix) => {
  if (!can(req.user, 'audit')) return null;
  const rows = db.all('SELECT a.*, u.name FROM audit a JOIN users u ON u.id=a.user_id WHERE path=? OR path LIKE ? ORDER BY a.id DESC LIMIT 20', prefix, `${prefix}/%`);
  return html`<details class="card"><summary>${t('Change history')}</summary>${rows.length ? auditTable(rows) : html`<p class="empty">${t('No changes yet')}</p>`}</details>`;
};
const show = v => v == null || v === '' ? '–' : String(v).slice(0, 80);
export const auditTable = rows => table([t('Date'), t('User'), t('Page'), t('What changed')], rows.map(a => {
  const list = JSON.parse(a.changes);
  return html`<tr><td>${n(a.at)}</td><td>${a.name}</td><td><bdi dir="ltr">${a.path}</bdi></td><td>${list.map(c => html`<div class="diff"><bdi dir="ltr"><b>${c.table} ${c.id}</b> ${c.new ? t('added') : c.gone && t('removed')} ${Object.entries(c.diff ?? {}).map(([k, [x, y]]) => html`<span>${k}: ${show(x)} → ${show(y)}</span> `)}</bdi></div>`)}</td></tr>`;
}));

export function masterRoutes(app, db, dir) {
  const specOf = key => Object.hasOwn(MASTERS, key) ? MASTERS[key] : (() => { throw new UserError(t('Page not found'), 404); })();
  const csvGate = (req, spec) => { if (!can(req.user, 'masters') || !can(req.user, spec.edit)) throw new UserError(t('You do not have permission for this page'), 403); };
  app.get('/csv/:key', (req, res) => {
    const spec = specOf(req.params.key); csvGate(req, spec);
    const cols = visible(req, spec), tab = spec.table ?? req.params.key;
    const rows = db.all(`SELECT * FROM ${tab} ${spec.kind ? `WHERE kind='${spec.kind}'` : ''} ORDER BY id`);
    res.attachment(`${req.params.key}.csv`).type('text/csv').send(toCsv([['id', ...cols.map(c => c.k)], ...rows.map(r => [r.id, ...cols.map(c => c.type === 'money' && r[c.k] != null ? r[c.k] / 1000 : r[c.k])])]));
  });
  app.post('/csv/:key', async (req, res) => {
    const spec = specOf(req.params.key); csvGate(req, spec);
    const { got: { file, thumb }, failed } = await receive(req, dir, 2 * 1024 * 1024);
    let rows;
    try {
      if (file?.tooBig) throw new UserError(t('The file is larger than {0} MB', 2), 413);
      if (failed || !file?.size) throw new UserError(t('Choose a file'));
      try { rows = parseCsv(new TextDecoder('utf-8', { fatal: true }).decode(await readFile(file.path))); } catch { throw new UserError(t('Save the file as “CSV UTF-8” in Excel and try again')); }
    } finally { for (const x of [file, thumb]) if (x) await rm(x.path, { force: true }); }
    const [head = [], ...body] = rows, names = head.map(h => h.trim()), tab = spec.table ?? req.params.key, cols = visible(req, spec);
    if (!names.includes('name')) throw new UserError(t('The first row must hold the column names, as in the downloaded list'));
    if (body.length > 5000) throw new UserError(t('Import at most 5,000 rows at a time'));
    const errors = [];
    db.tx(() => {
      body.forEach((r, i) => {
        try {
          const b = Object.fromEntries(names.map((k, j) => [k, (r[j] ?? '').trim().replace(/^'(?=[=+\-@])/, '')])), id = Number(b.id) || 0;
          const old = id ? db.get(`SELECT * FROM ${tab} WHERE id=? ${spec.kind ? `AND kind='${spec.kind}'` : ''}`, id) : null;
          if (id && !old) throw new UserError(t('Record not found'));
          const used = cols.filter(c => names.includes(c.k)).map(c => c.k);
          // Columns missing from the file keep their value; a new row gets the defaults.
          if (old) for (const c of cols) if (!names.includes(c.k)) b[c.k] = c.type === 'money' && old[c.k] != null ? old[c.k] / 1000 : old[c.k];
          const row = readMaster(db, req, spec, b);
          if (old) db.update(tab, id, Object.fromEntries(Object.entries(row).filter(([k]) => used.includes(k) || k === 'unit'))); else db.insert(tab, { ...row, ...spec.kind ? { kind: spec.kind } : {}, ...spec.kind || spec.created ? { created: req.today } : {} });
        } catch (e) {
          const dup = /UNIQUE/.test(e.message);
          if (!(e instanceof UserError) && !dup) throw e;
          errors.push(t('Row {0}: {1}', i + 2, dup ? t('That name is already used') : e.message));
        }
      });
      if (errors.length) throw new UserError(`${errors.slice(0, 5).join(' · ')}${errors.length > 5 ? ` · ${t('and {0} more', errors.length - 5)}` : ''}`);
    });
    res.redirect(pathOf(req.params.key, spec));
  });

  for (const [key, spec] of Object.entries(MASTERS).filter(([, s]) => !s.page)) {
    const view = need(spec.view), edit = need(spec.edit), base = `/${key}`;
    const find = id => db.get(`SELECT * FROM ${key} WHERE id=?`, id) ?? (() => { throw new UserError(t('Record not found'), 404); })();
    const save = fn => { try { return fn(); } catch (e) { if (/UNIQUE/.test(e.message)) throw new UserError(t('That name is already used')); throw e; } };
    const shown = (req, x, r) => { const v = r[x.k]; return v == null || v === '' ? '' : x.type === 'select' ? t(x.options[v] ?? v) : x.type === 'ref' ? t(db.get(`SELECT name FROM ${x.from} WHERE id=?`, v)?.name ?? '') : x.type === 'money' ? cash(req, v) : x.type === 'num' || x.type === 'int' ? html`${n(v)} ${x.unit ? t(x.unit) : ''}` : v; };
    app.get(base, view, (req, res) => {
      const q = String(req.query.q ?? '').trim(), off = req.query.off === '1', cols = visible(req, spec).filter(x => spec.list.includes(x.k));
      const rows = db.all(`SELECT * FROM ${key} WHERE active=? AND name LIKE ? ESCAPE '\\' ORDER BY name`, off ? 0 : 1, `%${q.replace(/[\\%_]/g, '\\$&')}%`);
      res.page(t(spec.title), html`<div class="head"><h1>${t(spec.title)}</h1>${can(req.user, spec.edit) && html`<a class="btn" href="#add">${t(spec.add)}</a>`}</div>
        <form class="filter">${input('q', q, { type: 'search', placeholder: t('Search'), 'aria-label': t('Search') })}<button class="btn ghost">${t('Search')}</button><a href="${base}${off ? '' : '?off=1'}">${off ? t('Show active') : t('Show switched off')}</a></form>
        ${table([t('Name'), ...cols.map(x => t(x.label))], rows.map(r => html`<tr><td><a href="${base}/${r.id}">${t(r.name)}</a></td>${cols.map(x => html`<td>${shown(req, x, r)}</td>`)}</tr>`), t('No records'))}
        ${can(req.user, spec.edit) && html`<form method="post" class="card" id="add"><h2>${t(spec.add)}</h2><div class="grid">${masterFields(db, req, spec)}</div><button class="btn">${t('Save')}</button></form>${csvTools(req, key)}`}`);
    });
    app.post(base, edit, (req, res) => { save(() => db.insert(key, readMaster(db, req, spec, req.body))); res.redirect(base); });
    app.get(`${base}/:id`, view, (req, res) => {
      const r = find(req.params.id);
      res.page(r.name, html`<div class="head"><h1>${t(r.name)}</h1>${!r.active && html`<span class="badge s-cancelled">${t('Switched off')}</span>`}</div>
        ${can(req.user, spec.edit) ? html`<form method="post" class="card"><div class="grid">${masterFields(db, req, spec, r)}</div><button class="btn">${t('Save')}</button></form>${post(`${base}/${r.id}/active`, r.active ? t('Switch off') : t('Switch on'), { cls: 'btn ghost' })}`
          : html`<dl class="specs card">${visible(req, spec).filter(x => shown(req, x, r)).map(x => html`<div><dt>${t(x.label)}</dt><dd>${shown(req, x, r)}</dd></div>`)}</dl>`}
        ${historyOf(db, req, `${base}/${r.id}`)}`);
    });
    app.post(`${base}/:id`, edit, (req, res) => { const r = find(req.params.id); save(() => db.update(key, r.id, readMaster(db, req, spec, req.body))); res.redirect(`${base}/${r.id}`); });
    app.post(`${base}/:id/active`, edit, (req, res) => {
      const r = find(req.params.id);
      if (key === 'branches' && r.active && db.get('SELECT COUNT(*) c FROM branches WHERE active=1').c < 2) throw new UserError(t('Keep at least one branch switched on'));
      if (key === 'places' && r.active && (r.id === 1 || db.get('SELECT 1 FROM moves WHERE place_id=? GROUP BY material_id HAVING ROUND(SUM(qty),3)<>0 LIMIT 1', r.id))) throw new UserError(t('This place is the main store or still holds stock'));
      db.update(key, r.id, { active: r.active ? 0 : 1 }); res.redirect(`${base}/${r.id}`);
    });
  }

  // ---- change log ----
  app.get('/audit', need('audit'), (req, res) => {
    const q = String(req.query.q ?? '').trim(), from = /^\d{4}-\d\d-\d\d$/.test(req.query.from) ? req.query.from : '', like = `%${q.replace(/[\\%_]/g, '\\$&')}%`, page = Math.max(1, Number.parseInt(req.query.page) || 1), size = 100;
    const rows = db.all(`SELECT a.*, u.name FROM audit a JOIN users u ON u.id=a.user_id WHERE (?='' OR u.name LIKE ? ESCAPE '\\' OR path LIKE ? ESCAPE '\\' OR changes LIKE ? ESCAPE '\\') AND (?='' OR at>=?) ORDER BY a.id DESC LIMIT ? OFFSET ?`, q, like, like, like, from, from, size + 1, (page - 1) * size);
    const link = p => `?${new URLSearchParams({ q, from, page: p })}`, more = rows.length > size;
    res.page(t('Change log'), html`<h1>${t('Change log')}</h1><p class="sub">${t('Every change saved in the system, with who made it and when. It cannot be edited here.')}</p>
      <form class="filter">${input('q', q, { type: 'search', placeholder: t('Search by person, page or value'), 'aria-label': t('Search') })}${input('from', from, { type: 'date', 'aria-label': t('From') })}<button class="btn ghost">${t('Search')}</button></form>
      ${rows.length ? auditTable(rows.slice(0, size)) : html`<p class="empty">${t('No changes yet')}</p>`}<p class="pager">${page > 1 && html`<a href="${link(page - 1)}">${t('Newer')}</a>`} ${more && html`<a href="${link(page + 1)}">${t('Older')}</a>`}</p>`);
  });
}

// ---- rates ----
// per: how many units one charge covers.
export const BASES = { job: ['Per job', 0], hour: ['Per hour', 1], sheet: ['Per sheet', 1], ksheet: ['Per 1,000 sheets', 1000], kcolour: ['Per 1,000 sheets per colour', 1000], click: ['Per click or impression', 1], kclick: ['Per 1,000 impressions', 1000], plate: ['Per plate', 1], colour: ['Per colour', 1], side: ['Per side', 1], piece: ['Per piece', 1], kpiece: ['Per 1,000 pieces', 1000], m2: ['Per m²', 1], metre: ['Per metre', 1], kg: ['Per kg', 1] };
// Setup plus running charge, but never less than the minimum. Money in thousandths.
export const charge = (rate, qty) => Math.max(rate.minimum, rate.setup + Math.round(rate.run * (BASES[rate.basis][1] ? qty / BASES[rate.basis][1] : 1) / 1000));
export const currentRates = (db, today) => db.all(`SELECT r.*, o.name operation, s.name supplier, m.name machine FROM op_rates r JOIN operations o ON o.id=r.operation_id LEFT JOIN parties s ON s.id=r.supplier_id LEFT JOIN machines m ON m.id=r.machine_id
  WHERE r.stopped=0 AND r.id=(SELECT id FROM op_rates x WHERE x.operation_id=r.operation_id AND x.basis=r.basis AND x.supplier_id IS r.supplier_id AND x.machine_id IS r.machine_id AND x.from_qty=r.from_qty AND x.starts<=? ORDER BY starts DESC, id DESC LIMIT 1) ORDER BY o.name, s.name, m.name, r.basis, r.from_qty`, today);

// Saves new rates now, or after somebody approves them if the rules ask for that.
const TABLES = { rate: 'op_rates', price: 'material_rates' };
export const saveRates = db => (req, list, info, res, back) => {
  const wait = asks(req, 'rates');
  db.tx(() => { if (wait) ask(db, req, 'rates', { info, data: list, reason: list[0].row.note || '' }); else for (const x of list) db.insert(TABLES[x.do], x.row); });
  res.redirect(wait ? '/approvals' : back);
};

export function rateRoutes(app, db) {
  const gate = need('rates'), put = saveRates(db);
  // A rate starts on its own date, or on the day it is approved if that is later: quotations made in between must not look wrong afterwards.
  onApproved.rates = (req, a) => { for (const x of JSON.parse(a.data)) db.insert(TABLES[x.do], { ...x.row, starts: x.row.starts < req.today ? req.today : x.row.starts }); };
  app.get('/rates', gate, (req, res) => {
    const qty = num(req.query.qty, t('Quantity'), { empty: 1000 }), rows = currentRates(db, req.today), all = db.all(`SELECT r.*, o.name operation, s.name supplier, m.name machine, u.name who FROM op_rates r JOIN operations o ON o.id=r.operation_id LEFT JOIN parties s ON s.id=r.supplier_id LEFT JOIN machines m ON m.id=r.machine_id JOIN users u ON u.id=r.user_id ORDER BY r.id DESC LIMIT 100`);
    const line = r => html`<td>${t(r.operation)}</td><td>${r.supplier ?? r.machine ?? t('Our press')}</td><td>${t(BASES[r.basis][0])}${r.from_qty > 0 && html`<br><small>${t('from {0}', r.from_qty.toLocaleString('en-US'))}</small>`}${r.stopped === 1 && html`<br><small class="late">${t('stopped')}</small>`}</td><td>${money(req, r.setup)}</td><td>${n((r.run / 1e6).toLocaleString('en-US', { maximumFractionDigits: 6 }))}</td><td>${money(req, r.minimum)}</td><td>${n(r.starts)}</td>`;
    const head = [t('Operation'), t('Done by'), t('Charged'), t('Setup'), t('Rate'), t('Minimum'), t('From date')];
    res.page(t('Rates'), html`<div class="head"><h1>${t('Rates')}</h1><a class="btn" href="#add">${t('Add rate')}</a></div>
      <p class="sub">${t('What each operation costs you, in your press or at a supplier. A new price is added with its start date, so old prices stay on record.')}</p><p class="sub">${t('Quotations use the cheapest machine or supplier. When one of them is charged in several ways, the charges are added together, so stop a rate you no longer use.')}</p>
      <form class="filter">${field(t('Show the cost for a quantity of'), numInput('qty', qty))}<button class="btn ghost">${t('Calculate')}</button></form>
      ${table([...head, t('Cost for {0}', qty), ''], rows.map(r => html`<tr>${line(r)}<td><b>${cash(req, charge(r, qty))}</b></td><td>${post(`/rates/${r.id}/stop`, t('Stop'), { cls: 'link danger', confirm: t('Stop using this rate from today?') })}</td></tr>`), t('No rates yet'))}
      <form method="post" class="card" id="add"><h2>${t('Add rate')}</h2><div class="grid">${field(t('Operation'), select('operation_id', db.all('SELECT id, name FROM operations WHERE active=1 ORDER BY name').map(o => [o.id, t(o.name)]), req.query.op), html`<a href="/operations">${t('Add operation')}</a>`)}
        ${field(t('Done by'), select('by', [['', t('Our press')], ...db.all('SELECT id, name FROM machines WHERE active=1 ORDER BY name').map(m => [`m${m.id}`, m.name]), ...db.all("SELECT id, name FROM parties WHERE kind='supplier' AND active=1 ORDER BY name").map(s => [`s${s.id}`, `${t('Supplier')}: ${s.name}`])]))}${field(t('Charged'), select('basis', Object.entries(BASES).map(([k, [l]]) => [k, t(l)])))}
        ${field(t('Setup'), numInput('setup', 0), req.s.currency)}${field(t('Rate'), numInput('run', '', { required: true }), req.s.currency)}${field(t('Minimum'), numInput('minimum', 0), req.s.currency)}${field(t('From quantity'), numInput('from_qty', 0), t('for a lower price on long runs'))}${field(t('From date'), input('starts', req.today, { type: 'date', required: true }))}${field(t('Note'), input('note'))}</div><button class="btn">${t('Save')}</button></form>
      <details class="card"><summary>${t('All rates, newest first')}</summary>${table([...head, t('User')], all.map(r => html`<tr>${line(r)}<td>${r.who}</td></tr>`), t('No rates yet'))}</details>`);
  });
  app.post('/rates', gate, (req, res) => {
    const b = req.body, o = db.get('SELECT id FROM operations WHERE id=?', Number(b.operation_id)), [, side, by] = /^([ms])(\d+)$/.exec(b.by || (b.supplier_id ? `s${b.supplier_id}` : '')) ?? [], s = side === 's' ? db.get("SELECT id FROM parties WHERE id=? AND kind='supplier'", Number(by)) : null, mc = side === 'm' ? db.get('SELECT id FROM machines WHERE id=?', Number(by)) : null;
    if (!o || (side && !s && !mc)) throw new UserError(t('Record not found'));
    const m = (k, l) => toMills(num(b[k], l, { empty: 0 }), req.s.dec);
    put(req, [{ do: 'rate', row: { operation_id: o.id, supplier_id: s?.id ?? null, machine_id: mc?.id ?? null, from_qty: num(b.from_qty, t('From quantity'), { empty: 0 }), basis: oneOf(b.basis, Object.keys(BASES), t('Charged')), setup: m('setup', t('Setup')), run: Math.round(num(b.run, t('Rate'), { max: 1e6 }) * 1e6), minimum: m('minimum', t('Minimum')), starts: date(b.starts, t('From date')), note: str(b.note, t('Note'), { required: false }), user_id: req.user.id, at: req.now } }], ['rate', db.get('SELECT name FROM operations WHERE id=?', o.id).name], res, '/rates');
  });
  // Stopping is also a new row, so what was charged before stays readable.
  app.post('/rates/:id/stop', gate, (req, res) => {
    const r = db.get('SELECT * FROM op_rates WHERE id=?', req.params.id); if (!r) throw new UserError(t('Record not found'), 404);
    put(req, [{ do: 'rate', row: { ...r, id: undefined, starts: req.today, stopped: 1, user_id: req.user.id, at: req.now } }], ['stop', db.get('SELECT name FROM operations WHERE id=?', r.operation_id).name], res, '/rates');
  });
}

// ---- units ----
export const UNITS = { base: 'Counting unit', pack: 'Pack or ream', kg: 'kg', tonne: 'Tonne', metre: 'Metre', roll: 'Roll' };
// How many counting units (sheets, m² or the material's own unit) one of each other unit holds. Only what the material's sizes really allow.
export function unitFactors(m) {
  const out = { base: 1 };
  if (m.pack_qty > 0) out.pack = m.pack_qty;
  if (m.form === 'sheet' && m.gsm > 0 && m.width > 0 && m.height > 0) out.kg = 1000 / (m.width * m.height / 1e4 * m.gsm);
  if (m.form === 'roll') {
    if (m.gsm > 0) out.kg = 1000 / m.gsm;
    if (m.width > 0) { out.metre = m.width / 100; if (m.roll_length > 0) out.roll = m.width / 100 * m.roll_length; }
  }
  if (out.kg) out.tonne = out.kg * 1000;
  return out;
}
export const unitSelect = m => select('in', Object.keys(m ? unitFactors(m) : UNITS).map(k => [k, k === 'base' && m ? m.unit : t(UNITS[k])]));
export function toBase(m, qty, unit = 'base') {
  const k = unitFactors(m)[oneOf(unit || 'base', Object.keys(UNITS), t('Unit'))];
  if (!k) throw new UserError(t('“{0}” has no size or weight saved for this unit. Add it to the material first.', m.name));
  return qty * k;
}
