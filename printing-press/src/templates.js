import { t } from '../public/i18n.js';
import { UserError, html, str, num, oneOf, can, PRODUCTS, DIE_KINDS } from './util.js';
import { need } from './auth.js';
import { field, input, numInput, select, area, table, post, n, badge } from './layout.js';
import { compile, RESERVED } from './formula.js';

/* A product template says what to ask for, how the flat size follows from it, and which work is needed.
   Saving never edits: it adds a version, and estimates point at the version they used. */
export const PART_KINDS = { sheet: 'Cut from a sheet', roll: 'Cut from a roll', count: 'Counted, such as handles' };
export const LEVELS = { sheet: 'On sheets or roll', piece: 'On each cut piece', product: 'On each finished product', once: 'Once for the job' };
export const OPTIONAL = { '': 'Always', on: 'Can be left out', off: 'Can be added' };
export const GRAIN_RULES = { '': 'Any direction', h: 'Along the height', w: 'Along the width' };
const MAX = { fields: 20, parts: 6, steps: 25 };
export const latest = (db, id) => db.get('SELECT v.*, x.name, x.kind, x.active FROM template_versions v JOIN templates x ON x.id=v.template_id WHERE template_id=? ORDER BY no DESC LIMIT 1', id);
export const versionOf = (db, id) => db.get('SELECT v.*, x.name, x.kind, x.active FROM template_versions v JOIN templates x ON x.id=v.template_id WHERE v.id=?', id);

const indexed = (b, p, max) => Array.from({ length: max + 3 }, (_, i) => Object.fromEntries(Object.entries(b).filter(([k]) => k.startsWith(`${p}${i}_`)).map(([k, v]) => [k.slice(`${p}${i}_`.length), typeof v === 'string' ? v.trim() : ''])));
const choicesOf = s => s ? s.split(',').map(x => { const [v, ...l] = x.split('='); return [num(v, t('Choices')), str(l.join('='), t('Choices'), { max: 60 })]; }) : undefined;

export function readTemplate(db, b) {
  const opt = v => v === '' || v === undefined ? undefined : v, number = (v, l, o) => opt(v) === undefined ? undefined : num(v, l, { max: 1e6, ...o }), drop = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== false));
  const numOr = (v, l, def) => num(v, l, { empty: def, max: 1000 });
  const fields = indexed(b, 'f', MAX.fields).filter(x => x.label).map(x => {
    if (!/^[A-Za-z]\w{0,9}$/.test(x.k ?? '')) throw new UserError(t('“{0}”: the short code must be 1 to 10 letters or digits, starting with a letter', x.label));
    if (x.k === 'qty' || RESERVED.includes(x.k)) throw new UserError(t('“{0}” cannot be used as a short code', x.k));
    return drop({ k: x.k, label: str(x.label, t('Name'), { max: 80 }), unit: str(x.unit, t('Unit'), { required: false, max: 20 }) || undefined, def: number(x.def, x.label), min: number(x.min, x.label), max: number(x.max, x.label), int: x.int === '1', choices: choicesOf(x.choices) });
  });
  if (new Set(fields.map(x => x.k)).size < fields.length) throw new UserError(t('Two fields have the same short code'));
  const names = new Set([...fields.map(x => x.k), 'qty']);
  const formula = (v, l, req) => { v = opt(v); if (!v) { if (req) throw new UserError(t('Enter “{0}”', l)); return undefined; } for (const x of compile(v).names) if (!names.has(x)) throw new UserError(t('“{0}” in the formula “{1}” is not one of the fields', x, v)); return v; };
  const next = (rows, p) => { let i = Math.max(0, ...rows.map(x => Number(/^\w(\d+)$/.exec(x.k ?? '')?.[1] ?? 0))); return rows.map(x => ({ ...x, k: new RegExp(`^${p}\\d+$`).test(x.k ?? '') ? x.k : `${p}${++i}` })); };
  const parts = next(indexed(b, 'p', MAX.parts).filter(x => x.name), 'p').map(x => {
    const kind = oneOf(x.kind, Object.keys(PART_KINDS), t('Made from')), flat = kind !== 'count', roll = kind === 'roll';
    return drop({ k: x.k, name: str(x.name, t('Name'), { max: 80 }), kind, pieces: formula(x.pieces, t('Pieces in one product')), when: formula(x.when, t('Only when')), ...flat ? {
      w: formula(x.w, t('Flat width'), true), h: formula(x.h, t('Flat height'), true), bleed: numOr(x.bleed, t('Bleed per side'), 0), gap: numOr(x.gap, t('Space between pieces'), 0), turn: x.turn === '1' ? undefined : 0 } : {},
      ...kind === 'sheet' ? { kinds: formula(x.kinds, t('Different pages')), gripper: numOr(x.gripper, t('Gripper margin'), 0), front: numOr(x.front, t('Front colours'), 0), back: numOr(x.back, t('Back colours'), 0), grain: opt(oneOf(x.grain ?? '', Object.keys(GRAIN_RULES), t('Grain'))), mixed: x.mixed === '1', die: x.die === '1' } : {},
      ...roll ? { panels: x.panels === '1', overlap: numOr(x.overlap, t('Overlap'), 0), margin: numOr(x.margin, t('Edge that cannot be used'), 0) } : {} });
  }).map(p => p.turn === 0 ? { ...p, turn: false } : p);
  if (!parts.length) throw new UserError(t('Add at least one part'));
  if (new Set(parts.map(x => x.k)).size < parts.length) throw new UserError(t('Something went wrong'));
  const opId = v => { if (!v) return null; const o = db.get('SELECT id FROM operations WHERE id=?', Number(v)); if (!o) throw new UserError(t('Record not found')); return o.id; };
  const steps = next(indexed(b, 's', MAX.steps).filter(x => x.name), 's').map(x => {
    const level = oneOf(x.level, Object.keys(LEVELS), t('Works on')), part = parts.find(p => p.k === x.part || p.name === x.part), needsPart = level === 'sheet' || level === 'piece', ops = [opId(x.op), opId(x.op2)].filter(Boolean);
    if (!ops.length) throw new UserError(t('“{0}”: choose the operation', x.name));
    if (needsPart && (!part || (level === 'sheet' && part.kind === 'count'))) throw new UserError(t('“{0}”: choose the part it works on', x.name));
    const print = x.print === '1' && level === 'sheet';
    return drop({ k: x.k, name: str(x.name, t('Name'), { max: 80 }), ops: [...new Set(ops)], level, part: needsPart ? part.k : undefined, optional: opt(oneOf(x.optional ?? '', Object.keys(OPTIONAL), t('Used'))), when: formula(x.when, t('Only when')), times: formula(x.times, t('Times')),
      waste: level === 'once' ? undefined : number(x.waste, t('Waste'), { max: 90 }), setup: level === 'once' ? undefined : number(x.setup, t('Setup waste')), print, tool: x.tool === '1' && level === 'once', only: level === 'sheet' && opId(x.only) ? [opId(x.only)] : undefined });
  });
  for (const p of parts) if (steps.filter(s => s.print && s.part === p.k).length > 1) throw new UserError(t('“{0}” can have one main printing step only', p.name));
  let die;
  if (b.die_kind) die = { kind: oneOf(b.die_kind, DIE_KINDS, t('Kind of die')), style: str(b.die_style, t('Construction'), { required: false, max: 80 }), l: formula(b.die_l, t('Length'), true), w: formula(b.die_w, t('Width'), true), h: formula(b.die_h, t('Height')) ?? '0' };
  return { fields, ...die && { die }, parts, steps };
}

export function templateRoutes(app, db) {
  const edit = need('technical');
  const find = id => latest(db, id) ?? (() => { throw new UserError(t('Record not found'), 404); })();
  const box = (name, on, label) => html`<label class="tick"><input type="checkbox" name="${name}" value="1" ${on && html`checked`}> ${label}</label>`;
  const f = (label, name, v, hint) => field(label, input(name, v ?? '', { dir: 'auto' }), hint), num1 = (label, name, v, hint) => field(label, numInput(name, v ?? ''), hint);
  const form = (x, spec, action) => {
    const ops = db.all('SELECT id, name FROM operations ORDER BY name').map(o => [o.id, t(o.name)]), list = (l, max) => [...l, ...Array(Math.min(2, max - l.length)).fill({})], P = spec.parts.map(p => [p.k, t(p.name)]);
    const card = (p, i, x, title, body) => html`<details class="piece" ${p === 'p' && x.k && html`open`}><summary>${x.k ? title : t('+ Add another')}</summary><input type="hidden" name="${p}${i}_k" value="${x.k}"><div class="grid">${body(`${p}${i}_`)}</div></details>`;
    return html`<form method="post" action="${action}" class="builder"><section class="card"><div class="grid">${f(t('Name'), 'name', x.name)}${field(t('Type'), select('kind', PRODUCTS.map(k => [k, t(k)]), x.kind))}</div></section>
      <section class="card"><h2>${t('1. What to ask')}</h2><p class="sub">${t('The short code is used in the formulas, for example W for width. Clear a name to remove its row.')}</p>
        <div class="scroll"><table class="edit"><thead><tr>${[t('Name'), t('Short code'), t('Unit'), t('Usual value'), t('Smallest'), t('Largest'), t('Choices'), t('Whole number')].map(h => html`<th>${h}</th>`)}</tr></thead><tbody>${list(spec.fields, MAX.fields).map((x, i) => html`<tr>
          ${[['label', x.label], ['k', x.k], ['unit', x.unit], ['def', x.def], ['min', x.min], ['max', x.max], ['choices', x.choices?.map(c => c.join('=')).join(', ')]].map(([k, v]) => html`<td class="e-${k}">${input(`f${i}_${k}`, v ?? '', { 'aria-label': `${k} ${i + 1}`, placeholder: k === 'choices' ? '0=No, 1=Yes' : null, dir: 'auto' })}</td>`)}<td><input type="checkbox" name="f${i}_int" value="1" aria-label="${t('Whole number')}" ${x.int && html`checked`}></td></tr>`)}</tbody></table></div></section>
      <section class="card"><h2>${t('2. Parts and flat sizes')}</h2><p class="sub">${t('Formulas may use the short codes, numbers, + - * / ( ) and min, max, ceil, floor, round, abs, if. Sizes are in cm.')}</p>${list(spec.parts, MAX.parts).map((p, i) => card('p', i, p, t(p.name ?? ''), a => html`
        ${f(t('Name'), `${a}name`, p.name)}${field(t('Made from'), select(`${a}kind`, Object.entries(PART_KINDS).map(([k, l]) => [k, t(l)]), p.kind))}${f(t('Flat width'), `${a}w`, p.w, t('formula'))}${f(t('Flat height'), `${a}h`, p.h, t('formula'))}${f(t('Pieces in one product'), `${a}pieces`, p.pieces, t('formula'))}
        ${f(t('Different pages'), `${a}kinds`, p.kinds, t('formula, for books'))}${f(t('Only when'), `${a}when`, p.when, t('formula'))}${num1(t('Bleed per side'), `${a}bleed`, p.bleed, t('cm'))}${num1(t('Space between pieces'), `${a}gap`, p.gap, t('cm'))}${num1(t('Gripper margin'), `${a}gripper`, p.gripper, t('cm'))}
        ${num1(t('Front colours'), `${a}front`, p.front)}${num1(t('Back colours'), `${a}back`, p.back)}${field(t('Grain'), select(`${a}grain`, Object.entries(GRAIN_RULES).map(([k, l]) => [k, t(l)]), p.grain))}${num1(t('Overlap'), `${a}overlap`, p.overlap, t('cm, roll only'))}${num1(t('Edge that cannot be used'), `${a}margin`, p.margin, t('cm, roll only'))}
        <div class="ticks">${box(`${a}turn`, p.turn !== false, t('May be turned on the sheet'))}${box(`${a}mixed`, p.mixed, t('May mix both directions on one sheet'))}${box(`${a}die`, p.die, t('Cut with a die'))}${box(`${a}panels`, p.panels, t('May be joined from panels'))}</div>`))}</section>
      <section class="card"><h2>${t('3. Work, in order')}</h2>${list(spec.steps, MAX.steps).map((s, i) => card('s', i, s, html`${t(s.name ?? '')} <small>${s.optional && `${t(OPTIONAL[s.optional])} · `}${s.waste > 0 && `${t('Waste')} ${s.waste}% · `}${s.part && t(spec.parts.find(p => p.k === s.part)?.name ?? '')}</small>`, a => html`
        ${f(t('Name'), `${a}name`, s.name)}${field(t('Operation'), select(`${a}op`, [['', t('Not set')], ...ops], s.ops?.[0]))}${field(t('Or this operation'), select(`${a}op2`, [['', t('Not set')], ...ops], s.ops?.[1]), t('the cheaper one is used'))}${field(t('Works on'), select(`${a}level`, Object.entries(LEVELS).map(([k, l]) => [k, t(l)]), s.level))}
        ${field(t('Part'), s.k ? select(`${a}part`, [['', t('Not set')], ...P], s.part) : input(`${a}part`, '', { placeholder: t(spec.parts[0]?.name ?? 'Name') }), !s.k && t('name of the part'))}${field(t('Used'), select(`${a}optional`, Object.entries(OPTIONAL).map(([k, l]) => [k, t(l)]), s.optional))}${num1(t('Waste'), `${a}waste`, s.waste, '%')}${num1(t('Setup waste'), `${a}setup`, s.setup, t('sheets or pieces'))}
        ${f(t('Only when'), `${a}when`, s.when, t('formula'))}${f(t('Times'), `${a}times`, s.times, t('formula, such as sides'))}${field(t('Only after printing with'), select(`${a}only`, [['', t('Any')], ...ops], s.only?.[0]))}
        <div class="ticks">${box(`${a}print`, s.print, t('Main printing step'))}${box(`${a}tool`, s.tool, t('Not needed when a die exists'))}</div>`))}</section>
      <section class="card"><h2>${t('4. Finding a die')}</h2><div class="grid">${field(t('Kind of die'), select('die_kind', [['', t('No die')], ...DIE_KINDS.map(k => [k, t(k)])], spec.die?.kind))}${f(t('Construction'), 'die_style', spec.die?.style, t('must match the die'))}${f(t('Length'), 'die_l', spec.die?.l, t('formula'))}${f(t('Width'), 'die_w', spec.die?.w, t('formula'))}${f(t('Height'), 'die_h', spec.die?.h, t('formula'))}</div></section>
      <button class="btn big">${x.id ? t('Save as a new version') : t('Save')}</button></form>`;
  };
  app.get('/templates', edit, (req, res) => {
    const rows = db.all('SELECT id FROM templates ORDER BY active DESC, id').map(x => latest(db, x.id));
    res.page(t('Product templates'), html`<div class="head"><h1>${t('Product templates')}</h1><a class="btn" href="/templates/new">${t('New template')}</a></div><p class="sub">${t('Each product you price has a template: what to ask, how the flat size is worked out, and the work it needs. Check each one against your own work before you rely on its prices.')}</p>
      ${table([t('Name'), t('Type'), t('Version'), t('Status')], rows.map(x => html`<tr class="${x.active ? '' : 'void'}"><td><a href="/templates/${x.template_id}">${t(x.name)}</a></td><td>${t(x.kind)}</td><td>${n(x.no)}</td><td>${!x.active ? t('Switched off') : x.checked_at ? t('Checked') : html`<b class="late">${t('Not checked')}</b>`}</td></tr>`), t('No templates yet'))}`);
  });
  const blank = { fields: [{ k: 'W', label: 'Width', unit: 'cm' }, { k: 'H', label: 'Height', unit: 'cm' }], parts: [{ k: 'p1', name: 'Sheet', kind: 'sheet', w: 'W', h: 'H', front: 4, back: 0, bleed: 0.3, gripper: 1 }], steps: [] };
  app.get('/templates/new', edit, (req, res) => {
    const from = req.query.copy ? find(req.query.copy) : null;
    res.page(t('New template'), html`<h1>${t('New template')}</h1>${form({ kind: from?.kind }, from ? JSON.parse(from.spec) : blank, '/templates')}`);
  });
  const save = (req, id) => {
    const spec = readTemplate(db, req.body), head = { name: str(req.body.name, t('Name'), { max: 80 }), kind: oneOf(req.body.kind, PRODUCTS, t('Type')) };
    return db.tx(() => {
      if (db.get('SELECT 1 FROM templates WHERE name=? AND id<>?', head.name, id ?? 0)) throw new UserError(t('That name is already used'));
      if (id) db.update('templates', id, head); else id = db.insert('templates', head);
      const old = latest(db, id);
      if (!old || JSON.stringify(readable(old.spec)) !== JSON.stringify(readable(JSON.stringify(spec)))) db.insert('template_versions', { template_id: id, no: (old?.no ?? 0) + 1, spec: JSON.stringify(spec), user_id: req.user.id, at: req.now });
      return id;
    });
  };
  const readable = s => JSON.parse(s, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== '' && !(x === 0 && ['bleed', 'gap', 'gripper', 'margin', 'overlap', 'front', 'back'].includes(k))).sort(([a], [b]) => a < b ? -1 : 1)) : v);
  app.post('/templates', edit, (req, res) => res.redirect(`/templates/${save(req)}`));
  app.get('/templates/:id', edit, (req, res) => {
    const x = find(req.params.id), versions = db.all('SELECT v.*, u.name who, c.name checker FROM template_versions v LEFT JOIN users u ON u.id=v.user_id LEFT JOIN users c ON c.id=v.checked_by WHERE template_id=? ORDER BY no DESC', x.template_id);
    res.page(t(x.name), html`<div class="head"><h1>${t(x.name)} <small class="sub">${t('Version')} ${n(x.no)}</small></h1><a class="btn ghost" href="/templates/new?copy=${x.template_id}">${t('Copy to a new template')}</a></div>
      ${x.checked_at ? html`<p class="sub">${t('Checked')}: ${versions[0].checker} · ${n(x.checked_at)}</p>` : html`<section class="next"><div><small>${t('Not checked')}</small><h2>${t('Are the sizes, formulas and waste right for your press?')}</h2></div>${post(`/templates/${x.template_id}/check`, t('Yes, approve this version'), { cls: 'btn big', fields: { version: x.id } })}</section>`}
      ${form({ id: x.template_id, name: x.name, kind: x.kind }, JSON.parse(x.spec), `/templates/${x.template_id}`)}
      <p>${post(`/templates/${x.template_id}/active`, x.active ? t('Switch off') : t('Switch on'), { cls: 'btn ghost' })}</p>
      <details class="card"><summary>${t('Versions')}</summary>${table([t('Version'), t('Date'), t('User'), t('Checked')], versions.map(v => html`<tr><td>${n(v.no)}</td><td>${n(v.at || '–')}</td><td>${v.who ?? '–'}</td><td>${v.checker && html`${v.checker} · ${n(v.checked_at)}`}</td></tr>`), '')}</details>`);
  });
  app.post('/templates/:id', edit, (req, res) => { find(req.params.id); res.redirect(`/templates/${save(req, Number(req.params.id))}`); });
  app.post('/templates/:id/active', edit, (req, res) => { const x = find(req.params.id); db.update('templates', x.template_id, { active: x.active ? 0 : 1 }); res.redirect(`/templates/${x.template_id}`); });
  app.post('/templates/:id/check', edit, (req, res) => {
    const x = find(req.params.id);
    if (x.id !== Number(req.body.version)) throw new UserError(t('Someone saved a newer version. Look at it before approving.'));
    if (!x.checked_at) db.update('template_versions', x.id, { checked_by: req.user.id, checked_at: req.now });
    res.redirect(`/templates/${x.template_id}`);
  });
}
