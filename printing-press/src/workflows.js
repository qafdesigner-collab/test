import { t } from '../public/i18n.js';
import { UserError, html, str, num, oneOf, STAGES } from './util.js';
import { TYPES } from '../public/calc.js';
import { need } from './auth.js';
import { field, input, numInput, select, table, n } from './layout.js';
import { flowsOf, order, MAKING, DEFECTS } from './work.js';

/* The steps each product goes through, and the lists for quality checks. Saving a workflow adds a version; job cards already made keep their own steps. */
export const KINDS = { work: 'Work', artwork: 'Artwork approval', check: 'Quality check' };
export const USES = { '': 'Always', on: 'When the cost sheet has it, else ticked', off: 'When the cost sheet has it, else not ticked' };
const lines = (v, l) => { const x = String(v ?? '').split('\n').map(s => s.trim()).filter(Boolean); if (x.length > 30 || x.some(s => s.length > 120)) throw new UserError(t('“{0}”: at most 30 lines of 120 letters', l)); return x; };

export function workflowRoutes(app, db) {
  const gate = need('release');
  const products = () => [...db.all('SELECT id, name FROM templates WHERE active=1 ORDER BY id').map(x => [`t${x.id}`, t(x.name)]), ...Object.entries(TYPES).map(([k, x]) => [`q${k}`, `${t(x.label)} (${t('quick price')})`])];
  const lists = () => db.all('SELECT id, name FROM checklists WHERE active=1 ORDER BY id').map(x => [x.id, t(x.name)]);
  app.get('/workflows', gate, (req, res) => {
    const names = new Map(products());
    res.page(t('Workflows'), html`<div class="head"><h1>${t('Workflows')}</h1><a class="btn" href="/workflows/new">${t('New workflow')}</a></div><p>${t('A workflow is the list of steps a product goes through. A job card starts as a copy of it. The ones here are examples: change them to the way your press works.')}</p>
      ${flowsOf(db).map(w => html`<section class="card ${w.active ? '' : 'void'}"><div class="head"><h2>${t(w.name)} <small>${t('Version')} ${n(w.no)}${!w.active && ` · ${t('Switched off')}`}</small></h2><a class="btn small ghost" href="/workflows/${w.id}">${t('Edit')}</a></div>
        <p class="flow">${w.spec.map((s, i) => html`${i > 0 && html`<i aria-hidden="true"></i>`}<span class="c-${s.stage} ${s.use ? 'maybe' : ''}">${t(s.name)}</span>`)}</p><p class="sub">${t('For')}: ${w.fits.split(' ').filter(k => names.has(k)).map(k => names.get(k)).join(t(', ')) || t('no product yet')}</p></section>`)}
      <form method="post" action="/workflows/settings" class="card"><h2>${t('Rules')}</h2><div class="grid">${field(t('Artwork link works for'), numInput('art_days', req.s.art_days ?? 14, { required: true }), t('days'))}${field(t('Free artwork changes'), numInput('free_changes', req.s.free_changes ?? ''), t('empty: no limit'))}</div>
        <label class="tick"><input type="checkbox" name="card_must" value="1" ${req.s.card_must === '1' && html`checked`}> ${t('Every job must have a job card. Nobody can move a job from stage to stage by hand.')}</label><button class="btn">${t('Save')}</button></form>`);
  });
  app.post('/workflows/settings', gate, (req, res) => {
    const days = num(req.body.art_days, t('Artwork link works for'), { min: 1, max: 90 }), free = num(req.body.free_changes, t('Free artwork changes'), { max: 100, empty: '' });
    db.tx(() => { db.set('art_days', Math.round(days)); db.set('free_changes', free); db.set('card_must', req.body.card_must === '1' ? '1' : ''); });
    res.redirect('/workflows');
  });
  app.get('/workflows/:id', gate, (req, res) => {
    const w = req.params.id === 'new' ? { name: '', fits: '', active: 1, spec: [{ k: 's1', name: 'Artwork', kind: 'artwork', stage: 'design', ops: [], after: [], use: '' }] } : flowsOf(db).find(x => x.id === Number(req.params.id)) ?? (() => { throw new UserError(t('Record not found'), 404); })();
    const ops = [['', '–'], ...db.all('SELECT id, name FROM operations WHERE active=1 ORDER BY name').map(o => [o.id, t(o.name)])], no = new Map(w.spec.map((s, i) => [s.k, i + 1])), rows = [...w.spec, ...Array(4).fill({ ops: [], after: [], blank: true })], checks = [['', '–'], ...lists()];
    const after = (s, i) => s.blank ? '' : !s.after.length ? i ? '0' : '' : s.after.length === 1 && no.get(s.after[0]) === i ? '' : s.after.map(k => no.get(k)).join(', ');
    res.page(t('Workflow'), html`<h1>${w.id ? t(w.name) : t('New workflow')}</h1><form method="post"><section class="card"><div class="grid">${field(t('Name'), input('name', w.id ? t(w.name) : '', { required: true }))}</div>
      <fieldset class="days"><legend>${t('Used for')}</legend>${products().map(([k, l]) => html`<label><input type="checkbox" name="fit_${k}" value="1" ${w.fits.split(' ').includes(k) && html`checked`}> ${l}</label>`)}</fieldset></section>
      <section class="card"><h2>${t('Steps')}</h2><p class="sub">${t('“After” is the number of the step it waits for. Leave it empty for the step above, write 0 to start at once, or several numbers such as 3, 5. Clear a name to remove the step.')}</p>
      <div class="scroll"><table class="edit"><thead><tr>${[t('No.'), t('Step'), t('What it is'), t('Stage'), t('After'), t('Operations'), t('Used'), t('Checklist'), t('Once per job'), t('Setup, minutes'), t('Pieces an hour')].map(h => html`<th>${h}</th>`)}</tr></thead><tbody>
      ${rows.map((s, i) => html`<tr><td>${numInput(`no${i}`, s.blank ? '' : i + 1, { 'aria-label': t('No.') })}<input type="hidden" name="k${i}" value="${s.k ?? ''}"></td><td class="e-label">${input(`name${i}`, s.name ? t(s.name) : '', { 'aria-label': t('Step') })}</td><td>${select(`kind${i}`, Object.entries(KINDS).map(([k, l]) => [k, t(l)]), s.kind)}</td><td>${select(`stage${i}`, MAKING.map(m => [m, t(STAGES[m])]), s.stage ?? 'finishing')}</td><td>${input(`after${i}`, after(s, i), { dir: 'ltr', 'aria-label': t('After') })}</td>
        <td class="two-up">${[0, 1].map(j => select(`op${i}_${j}`, ops, s.ops[j]))}</td><td>${select(`use${i}`, Object.entries(USES).map(([k, l]) => [k, t(l)]), s.use)}</td><td>${select(`list${i}`, checks, s.list)}</td><td><input type="checkbox" name="once${i}" value="1" ${s.once && html`checked`} aria-label="${t('Once per job')}"></td><td>${numInput(`setup${i}`, s.setup ?? '', { 'aria-label': t('Setup, minutes') })}</td><td>${numInput(`speed${i}`, s.speed ?? '', { 'aria-label': t('Pieces an hour') })}</td></tr>`)}</tbody></table></div>
      <p class="sub">${t('Setup and speed are used only when neither the cost sheet nor the machine gives a time.')}</p><input type="hidden" name="rows" value="${rows.length}"></section><button class="btn big">${t('Save')}</button>${w.id && html` <button class="btn ghost" name="active" value="${w.active ? 0 : 1}">${w.active ? t('Save and switch off') : t('Save and switch on')}</button>`}</form>`);
  });
  // A seeded name stays in its English form when somebody saves it unchanged in Arabic, so it keeps its translation.
  const keep = (typed, old) => old && typed === t(old) ? old : typed;
  app.post('/workflows/:id', gate, (req, res) => {
    db.tx(() => {
      const b = req.body, fresh = req.params.id === 'new', w = fresh ? null : flowsOf(db).find(x => x.id === Number(req.params.id)) ?? (() => { throw new UserError(t('Record not found'), 404); })(), old = new Map(w?.spec.map(s => [s.k, s])), name = keep(str(b.name, t('Name'), { max: 80 }), w?.name);
      if (db.get('SELECT 1 FROM workflows WHERE name=? AND id<>?', name, w?.id ?? 0)) throw new UserError(t('“{0}” already exists', name));
      const rows = [], used = new Set(old.keys()); let next = 1;
      const fresh1 = () => { while (used.has(`s${next}`)) next++; used.add(`s${next}`); return `s${next}`; };
      for (let i = 0; i < Math.min(60, Number(b.rows) || 0); i++) {
        const text = str(b[`name${i}`], t('Step'), { required: false, max: 80 }); if (!text) continue;
        const was = old.get(b[`k${i}`]), step = text, opt = (k, l, o) => num(b[k + i], `${step}: ${l}`, { empty: null, ...o }), kind = oneOf(b[`kind${i}`], Object.keys(KINDS), t('What it is'));
        const ops = [...new Set([0, 1].map(j => Number(b[`op${i}_${j}`])).filter(Boolean))], list = Number(b[`list${i}`]) || undefined; for (const id of ops) if (!db.get('SELECT 1 FROM operations WHERE id=?', id)) throw new UserError(t('Record not found')); if (list && !db.get('SELECT 1 FROM checklists WHERE id=?', list)) throw new UserError(t('Record not found'));
        rows.push({ no: num(b[`no${i}`], t('No.'), { empty: rows.length ? Math.max(...rows.map(r => r.no)) + 1 : 1, max: 999 }), after: String(b[`after${i}`] ?? '').trim(), s: { k: was?.k ?? fresh1(), name: keep(text, was?.name), kind, stage: kind === 'artwork' ? 'design' : oneOf(b[`stage${i}`], MAKING, t('Stage')), ops, use: oneOf(b[`use${i}`] ?? '', Object.keys(USES), t('Used')), ...b[`once${i}`] && kind === 'work' && { once: true }, ...list && kind === 'check' && { list }, ...(v => v !== null && { setup: v })(opt('setup', t('Setup, minutes'), { max: 100000 })), ...(v => v !== null && { speed: v })(opt('speed', t('Pieces an hour'), { min: 0.01, max: 1e7 })) } });
      }
      rows.sort((a, c) => a.no - c.no);
      if (!rows.some(r => r.s.kind !== 'artwork')) throw new UserError(t('Add at least one step of work'));
      if (rows.filter(r => r.s.kind === 'artwork').length > 1) throw new UserError(t('Artwork can be approved only once in a workflow'));
      rows.forEach((r, i) => {
        if (i && rows[i - 1].no === r.no) throw new UserError(t('Two steps have the number {0}', r.no));
        const list = r.after === '' ? i ? [rows[i - 1].no] : [] : r.after.split(/[\s,،]+/).filter(Boolean).map(Number).filter(x => x !== 0);
        r.s.after = [...new Set(list.map(x => rows.find(y => y.no === x && y !== r)?.s.k ?? (() => { throw new UserError(t('“{0}” waits for step {1}, which does not exist', t(r.s.name), x)); })()))];
      });
      const spec = rows.map(r => r.s), fits = products().map(p => p[0]).filter(k => b[`fit_${k}`]); order(spec);
      // Products of a switched off template are kept, though the page does not show them.
      const shown = new Set(products().map(p => p[0])), all = [...(w?.fits ?? '').split(' ').filter(k => k && !shown.has(k)), ...fits].join(' '), active = b.active === '0' ? 0 : b.active === '1' ? 1 : w?.active ?? 1;
      for (const x of db.all('SELECT * FROM workflows WHERE id<>?', w?.id ?? 0)) { const left = x.fits.split(' ').filter(k => !fits.includes(k)).join(' '); if (left !== x.fits) db.update('workflows', x.id, { fits: left }); }
      const id = w?.id ?? db.insert('workflows', { name, fits: all }); db.update('workflows', id, { name, fits: all, active });
      if (JSON.stringify(spec) !== JSON.stringify(w?.spec)) db.insert('workflow_versions', { workflow_id: id, no: (w?.no ?? 0) + 1, spec: JSON.stringify(spec), user_id: req.user.id, at: req.now });
    });
    res.redirect('/workflows');
  });

  // ---- lists for quality checks ----
  const form = c => { const text = c.points ? JSON.parse(c.points).map(p => t(p)).join('\n') : ''; return html`<form method="post" action="/checklists/${c.id ?? 'new'}"><div class="grid">${field(t('Name'), input('name', c.name ? t(c.name) : '', { required: true }))}${field(t('Look at'), numInput('percent', c.percent ?? 0), t('% of the pieces'))}${field(t('But at least'), numInput('least', c.least ?? 0), t('pieces'))}</div>${field(t('Points to check'), html`<textarea name="points" rows="${Math.max(4, text.split('\n').length + 1)}" required>${text}</textarea>`, t('one on each line'))}<button class="btn ghost">${t('Save')}</button>${c.id && html` <button class="btn ghost" name="active" value="${c.active ? 0 : 1}">${c.active ? t('Switch off') : t('Switch on')}</button>`}</form>`; };
  app.get('/checklists', gate, (req, res) => {
    res.page(t('Quality checklists'), html`<h1>${t('Quality checklists')}</h1><p>${t('What the inspector looks at. How many pieces to look at is your own rule: 0 means no rule.')}</p>
      ${db.all('SELECT * FROM checklists ORDER BY id').map(c => html`<details class="card"><summary>${t(c.name)} <small>${t('{0} points', JSON.parse(c.points).length)}${!c.active && ` · ${t('Switched off')}`}</small></summary>${form(c)}</details>`)}<details class="card" id="add"><summary>${t('New checklist')}</summary>${form({})}</details>
      <form method="post" action="/checklists/defects" class="card"><h2>${t('Reasons for rejected pieces')}</h2>${field(t('Reasons'), html`<textarea name="defects" rows="9">${req.s.defects || DEFECTS.map(x => t(x)).join('\n')}</textarea>`, t('one on each line'))}<button class="btn ghost">${t('Save')}</button></form>${losses(req)}`);
  });
  const losses = req => { const from = new Date(Date.parse(req.today) - 30 * 864e5).toISOString().slice(0, 10), rows = db.all("SELECT e.reason, SUM(e.bad) bad, COUNT(*) times FROM step_events e WHERE e.bad>0 AND e.date>=? GROUP BY e.reason ORDER BY bad DESC LIMIT 15", from); return html`<section class="card"><h2>${t('Rejected in the last 30 days')}</h2>${table([t('Reason'), t('Pieces or sheets'), t('Times')], rows.map(r => html`<tr><td>${r.reason}</td><td>${n(r.bad)}</td><td>${n(r.times)}</td></tr>`), t('Nothing was rejected.'))}</section>`; };
  app.post('/checklists/defects', gate, (req, res) => { const l = lines(req.body.defects, t('Reasons')), same = l.join('\n') === DEFECTS.map(x => t(x)).join('\n'); db.tx(() => db.set('defects', same ? '' : l.join('\n'))); res.redirect('/checklists'); });
  app.post('/checklists/:id', gate, (req, res) => {
    db.tx(() => {
      const b = req.body, c = req.params.id === 'new' ? null : db.get('SELECT * FROM checklists WHERE id=?', req.params.id) ?? (() => { throw new UserError(t('Record not found'), 404); })(), was = c ? JSON.parse(c.points) : [], name = keep(str(b.name, t('Name'), { max: 80 }), c?.name), points = lines(b.points, t('Points to check')).map(p => was.find(x => t(x) === p) ?? p);
      if (!points.length) throw new UserError(t('Write at least one point to check'));
      if (db.get('SELECT 1 FROM checklists WHERE name=? AND id<>?', name, c?.id ?? 0)) throw new UserError(t('“{0}” already exists', name));
      const row = { name, points: JSON.stringify(points), percent: num(b.percent, t('Look at'), { max: 100, empty: 0 }), least: Math.round(num(b.least, t('But at least'), { max: 1e6, empty: 0 })), active: b.active === '0' ? 0 : b.active === '1' ? 1 : c?.active ?? 1 };
      if (c) db.update('checklists', c.id, row); else db.insert('checklists', row);
    });
    res.redirect('/checklists');
  });
}
