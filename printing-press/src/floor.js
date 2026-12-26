import { t } from '../public/i18n.js';
import qrcode from 'qrcode-generator';
import { randomUUID } from 'node:crypto';
import { UserError, html, str, num, date, oneOf, can, jobScope } from './util.js';
import { need } from './auth.js';
import { field, input, numInput, select, table, post, n, orderNo, badge } from './layout.js';
import { visible, itemsOf } from './jobs.js';
import { stepsOf, lookAt, isOpen, isCounted, before, act, reopen, correct, inspect, makeCard, release, hold, sync, dropCard, outdated, unplanned, touched, flowsOf, keyOf, artworkOf, artApproved, canWork, MAKING, DEFECTS, EVENT, log } from './work.js';
import { jobSchedule } from './schedule.js';
import { artState, ART, artStep } from './artwork.js';
import { thumb, filesOf, uploadForm, fileCard } from './files.js';
import { dieNo } from './designs.js';
import { outworkAt, seesOutwork, outNo } from './outwork.js';

export const STEP = { todo: 'Not started', running: 'Working now', paused: 'Paused', done: 'Finished', skipped: 'Left out' };
const UNIT = { pcs: 'pcs', sheets: 'sheets', m: 'm' };
const qty = (x, unit) => html`${n(x)} ${t(UNIT[unit])}`;
export const mins = m => m == null ? '–' : m < 60 ? t('{0} min', Math.round(m)) : Math.round(m) % 60 === 0 ? t('{0} h', Math.round(m) / 60) : t('{0} h {1} min', Math.floor(Math.round(m) / 60), Math.round(m) % 60);
const spent = s => s.worked + (s.since ? (Date.now() - s.since) / 60000 : 0);
const label = s => s.rework_of ? t('{0} again', t(s.name)) : t(s.name);
export const defects = s => (s.defects ?? '').split('\n').map(x => x.trim()).filter(Boolean).length ? s.defects.split('\n').map(x => x.trim()).filter(Boolean).map(x => [x, x]) : DEFECTS.map(x => [x, t(x)]);
const place = s => s.supplier ?? s.machine ?? '';

export function qr(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const size = q.getModuleCount(), d = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => q.isDark(y, x) ? `M${x} ${y}h1v1h-1z` : '').join('')).join('');
  return html`<svg class="qr" viewBox="-2 -2 ${size + 4} ${size + 4}" role="img" aria-label="${t('Code to scan')}"><path fill="#fff" d="M-2-2h${size + 4}v${size + 4}h-${size + 4}z"/><path fill="#000" d="${d}"/></svg>`;
}
const cardUrl = (req, o) => `${req.protocol}://${req.get('host')}/j/${o.id}`;

// The next thing to do on a job with (or without) a job card, for nextStep in home.js. simple: what the job would show without one.
const STAGE_OF = { designer: ['design'], production: ['printing', 'finishing'], die: ['finishing'] };
export function workStep(db, req, o, simple) {
  const u = req.user, go = `/orders/${o.id}`, boss = can(u, 'release');
  if (!o.route) return boss && o.status === 'design' ? { text: t('Which work does this job need?'), label: t('Make the job card'), post: `${go}/route`, then: db.get("SELECT value v FROM settings WHERE key='card_must'")?.v === '1' ? null : simple } : simple;
  if (o.held) return boss ? { text: t('On hold: {0}', o.held), label: t('Look at the job card'), href: `${go}#tab-production` } : null;
  if (o.route === 'draft') return boss ? { text: t('Look at the steps, then release the job to production.'), label: t('Check the job card'), href: `${go}/route` } : artStep(u, o, artworkOf(db, o.id));
  const all = stepsOf(db, o.id), art = all.some(s => s.kind === 'artwork' && !['done', 'skipped'].includes(s.status)) && artStep(u, o, artworkOf(db, o.id));
  if (art) return art;
  const mine = all.filter(s => s.kind !== 'artwork' && isOpen(all, s) && (s.kind === 'check' ? can(u, 'quality') : can(u, 'stage')) && (!STAGE_OF[u.role] || STAGE_OF[u.role].includes(s.stage))), s = mine.find(x => x.status === 'running') ?? mine[0];
  return s ? { text: s.kind === 'check' ? t('{0} is waiting for you.', label(s)) : s.status === 'running' ? t('{0} is running.', label(s)) : t('Next work: {0}', label(s)), label: s.kind === 'check' ? t('Check now') : t('Open the work'), href: `/work/${s.id}` } : null;
}

const progress = s => isCounted(s) ? html`${n(s.good)} / ${qty(s.plan_out, s.unit)}${s.bad > 0 && html` · <span class="late">${t('{0} rejected', s.bad)}</span>`}` : '';
const stepRow = (req, all, s, o, slot) => {
  const open = o.route === 'released' && isOpen(all, s), l = lookAt(all, s), may = s.kind === 'artwork' ? false : can(req.user, s.kind === 'check' ? 'quality' : 'stage');
  return html`<li class="step x-${s.status} ${open && s.status !== 'running' ? 'open' : ''} c-${s.stage}"><i aria-hidden="true"></i><div><b>${label(s)}</b> <span class="sub">${[place(s), s.worker].filter(Boolean).join(' · ')}</span><br><span class="sub">${s.status === 'done' ? t(STEP.done) : s.status === 'running' ? t(STEP.running) : open ? t('Can start') : l.blocks.length ? t('Waits for: {0}', l.blocks.map(label).join(t(', '))) : t(STEP[s.status])}${slot && s.status !== 'done' && html` · ${slot.to ? html`${n(slot.from.slice(5))}${slot.to !== slot.from && html` → ${n(slot.to.slice(5))}`}` : t('no date')}`}</span></div>
    <div class="end">${progress(s)}${s.worked > 0 && html`${isCounted(s) && html`<br>`}<span class="sub">${mins(s.worked)}${s.plan_min != null && ` / ${mins(s.plan_min)}`}</span>`}</div>${may && o.route === 'released' ? html`<a class="btn small ${open ? '' : 'ghost'}" href="/work/${s.id}">${open ? s.kind === 'check' ? t('Check') : t('Open') : t('See')}</a>` : html`<span></span>`}</li>`;
};
const stepList = (req, db, o, sched) => {
  const all = stepsOf(db, o.id), items = [...new Set(all.map(s => s.item_id))], slots = new Map((sched?.slots ?? []).map(x => [x.step.id, x]));
  return items.map(id => { const list = all.filter(s => s.item_id === id && s.status !== 'skipped'); return list.length > 0 && html`${id && items.filter(Boolean).length > 1 && html`<h3>${list[0].item ?? t('Item removed')}</h3>`}<ol class="steplist">${list.map(s => stepRow(req, all, s, o, slots.get(s.id)))}</ol>`; });
};
const short = (all, o, items) => items.map(i => { const last = all.filter(s => s.item_id === i.id && s.status === 'done' && isCounted(s) && s.unit === 'pcs').at(-1); return last && last.good < i.qty ? { title: i.description, made: last.good, want: i.qty } : null; }).filter(Boolean);

export function routePanel(req, db, o) {
  const u = req.user, boss = can(u, 'release'), making = MAKING.includes(o.status), go = `/orders/${o.id}`;
  if (!o.route) return making && (boss || can(u, 'stage')) && html`<section class="card" data-tab="production"><h2>${t('Job card')}</h2><p class="sub">${t('A job card lists every step with its machine, quantity and time, and workers count their work on it. Without one, the job is moved from stage to stage by hand.')}</p>${boss && post(`${go}/route`, t('Make the job card'), { cls: 'btn' })}</section>`;
  const sched = o.route === 'released' && making ? jobSchedule(db, req.s, req.today).jobs.find(x => x.id === o.id) : null, all = stepsOf(db, o.id), lack = o.status === 'ready' ? short(all, o, itemsOf(db, o.id)) : [];
  return html`<section class="card" data-tab="production"><div class="head"><h2>${t('Job card')} ${o.route === 'draft' && html`<small>${t('Draft, not released')}</small>`}${o.urgent === 1 && html` <b class="late">${t('Urgent')}</b>`}</h2><div class="actions">${boss && !['delivered', 'cancelled'].includes(o.status) && html`<a class="btn ${o.route === 'draft' ? '' : 'ghost'}" href="${go}/route">${o.route === 'draft' ? t('Check and release') : t('Change the plan')}</a>${post(`${go}/urgent`, o.urgent ? t('Not urgent any more') : t('Mark as urgent'), { cls: 'btn ghost' })}`}<a class="btn ghost" href="/j/${o.id}">${t('Open the job card')}</a></div></div>
    ${o.held && html`<div class="warn card"><h3>${t('This job is on hold')}</h3><p>${o.held}</p>${boss && html`<p class="sub">${t('Look at what was already made before you let work go on.')}</p>${post(`${go}/lift`, t('Let work go on'), { cls: 'btn' })}`}</div>`}
    ${outdated(db, o) && boss && making && html`<p class="late">${t('The items were changed after this job card was made. Check its quantities.')}</p>`}
    ${lack.map(x => html`<p class="late">${t('“{0}”: {1} good pieces of {2} ordered.', x.title, x.made, x.want)}</p>`)}
    ${sched && html`<p>${t('Planned finish')}: <b class="${sched.late ? 'late' : ''}">${sched.finish ? sched.gaps.length ? t('not before {0}', sched.finish) : n(sched.finish) : t('no date possible')}</b>${sched.late && html` <span class="late">${t('Late')}</span>`}</p>${gapList(sched)}`}
    ${stepList(req, db, o, sched)}
    ${!o.held && o.route === 'released' && making && can(u, 'stage') && html`<details class="quick"><summary>${t('Put this job on hold')}</summary><form method="post" action="${go}/hold" class="row">${field(t('Why'), input('why', '', { required: true }))}<button class="btn ghost">${t('Stop work on this job')}</button></form></details>`}</section>`;
}
export const gapList = j => (j.gaps.length > 0 || j.notes.length > 0) && html`<ul class="gaps">${j.gaps.map(g => html`<li class="late">${g}</li>`)}${j.notes.map(g => html`<li>${g}</li>`)}</ul>`;

// The table on the printed job ticket.
export const ticketSteps = (req, db, o) => {
  const all = stepsOf(db, o.id).filter(s => s.status !== 'skipped'), a = artworkOf(db, o.id);
  return html`<section><h3>${t('Steps')}</h3>${a && html`<p>${t('Artwork version')} <b>${n(a.no)}</b>: ${t(ART[artState(a)])}</p>`}<table><thead><tr>${[t('Work'), t('Done by'), t('Input'), t('Good output'), t('Time'), t('Good'), t('Rejected'), t('Signature')].map(h => html`<th>${h}</th>`)}</tr></thead><tbody>${all.map(s => html`<tr><td>${label(s)}${s.note && html`<br><small>${s.note}</small>`}</td><td>${place(s) || s.worker || t('Our press')}</td><td>${isCounted(s) && qty(s.plan_in, s.unit)}</td><td>${isCounted(s) && qty(s.plan_out, s.unit)}</td><td>${s.plan_min != null && mins(s.plan_min)}</td><td>${s.good > 0 && n(s.good)}</td><td>${s.bad > 0 && n(s.bad)}</td><td></td></tr>`)}</tbody></table></section>`;
};
export const ticketCode = (req, o) => html`<div class="scan">${qr(cardUrl(req, o))}</div>`;

export function floorRoutes(app, db) {
  const boss = need('release'), stage = need('stage');
  const jobOf = req => visible(db, req);
  const back = id => `/orders/${id}#tab-production`;

  // ---- making and changing the card ----
  app.post('/orders/:id/route', boss, (req, res) => {
    db.tx(() => { const o = jobOf(req); if (o.route && !req.body.again) return; if (o.route === 'released') throw new UserError(t('This job card is already released')); makeCard(db, req, o, Object.fromEntries(Object.entries(req.body).filter(([k]) => k.startsWith('flow_')).map(([k, v]) => [k.slice(5), v]))); });
    res.redirect(`/orders/${req.params.id}/route`);
  });
  app.get('/orders/:id/route', boss, (req, res) => {
    const o = jobOf(req); if (!o.route) return res.redirect(back(o.id));
    const all = stepsOf(db, o.id), draft = o.route === 'draft', items = itemsOf(db, o.id), flows = flowsOf(db).filter(w => w.active), miss = unplanned(db, o), ids = [...new Set(all.map(s => s.item_id))], suppliers = db.all("SELECT id, name FROM parties WHERE kind='supplier' AND active=1 ORDER BY name"), people = db.all("SELECT id, name, role FROM users WHERE active=1 AND role NOT IN ('customer','sales') ORDER BY name");
    const row = s => { const a = `s${s.id}_`, op = s.operation_id && db.get('SELECT machine_kind v FROM operations WHERE id=?', s.operation_id).v, fit = db.all('SELECT id, name FROM machines WHERE active=1 AND (kind=? OR id=?) AND (branch_id IS NULL OR branch_id=?) ORDER BY name', op || '-', s.machine_id ?? 0, o.branch_id), fixed = s.status === 'done' || s.kind === 'artwork' && !draft, count = isCounted(s);
      return html`<details class="piece" ${s.status === 'done' && html`hidden`}><summary><label class="tick inline"><input type="checkbox" name="${a}on" value="1" ${s.status !== 'skipped' && html`checked`} ${(fixed || s.good || s.bad || s.worked || s.rework_of) && html`disabled`} aria-label="${t('Use this step')}"></label> ${label(s)} <small>${[place(s), count && `${n(s.plan_out).s.replace(/<[^>]+>/g, '')} ${t(UNIT[s.unit])}`, s.plan_min != null ? mins(s.plan_min) : s.status !== 'skipped' && !s.supplier_id && t('no time')].filter(Boolean).join(' · ')}</small></summary><div class="grid">
        ${s.kind === 'work' && field(t('Done by'), select(`${a}by`, [['', t('Our press')], ...fit.map(m => [`m${m.id}`, m.name]), ...suppliers.map(m => [`s${m.id}`, `${m.name} (${t('outside')})`])], s.machine_id ? `m${s.machine_id}` : s.supplier_id ? `s${s.supplier_id}` : ''))}
        ${field(t('Person'), select(`${a}user`, [['', t('Anyone')], ...people.map(p => [p.id, p.name])], s.user_id))}${count && html`${field(t('Input'), numInput(`${a}in`, s.plan_in), t(UNIT[s.unit]))}${field(t('Good output'), numInput(`${a}out`, s.plan_out), t(UNIT[s.unit]))}`}
        ${field(t('Time needed'), numInput(`${a}min`, s.plan_min), t('minutes'))}${field(t('Not before'), input(`${a}from`, s.not_before, { type: 'date' }))}${field(t('Instructions'), input(`${a}note`, s.note))}</div></details>`; };
    res.page(t('Job card'), html`<p class="sub"><a href="${back(o.id)}">${o.title}</a> · ${n(orderNo(o.id))} · ${o.customer}</p><h1>${t('Job card')}</h1>
      ${draft && html`<p>${t('Tick the steps this job needs. Open a step to change its machine, quantity or time.')}</p>`}
      ${miss.length > 0 && html`<section class="card warn"><h2>${t('Priced, but not on this card')}</h2><p>${miss.join(t(', '))}</p></section>`}
      ${outdated(db, o) && html`<section class="card warn"><h2>${t('The items were changed after this job card was made. Check its quantities.')}</h2>${!touched(db, o.id) && draft && post(`/orders/${o.id}/route`, t('Make it again'), { cls: 'btn ghost', fields: { again: 1 } })}${!draft && post(`/orders/${o.id}/route/same`, t('The quantities are right'), { cls: 'btn ghost' })}</section>`}
      <form method="post" action="/orders/${o.id}/route/save"><section class="card">${ids.map(id => html`${id && ids.filter(Boolean).length > 1 && html`<h2>${all.find(s => s.item_id === id).item ?? t('Item removed')}</h2>`}${all.filter(s => s.item_id === id).map(row)}`)}
        ${all.some(s => s.status === 'done') && html`<p class="sub">${t('Finished steps are not shown here.')}</p>`}${!draft && field(t('Why is the plan changed?'), input('why', '', { required: true }))}</section><button class="btn ${draft ? 'ghost' : 'big'}">${t('Save')}</button>${draft && html` <button class="btn big" name="release" value="1">${t('Release to production')}</button>`}</form>
      <details class="card"><summary>${t('Add another step')}</summary><form method="post" action="/orders/${o.id}/route/add" class="grid">${field(t('Name'), input('name', '', { required: true }))}${field(t('Operation'), select('op', [['', t('Not set')], ...db.all('SELECT id, name FROM operations WHERE active=1 ORDER BY name').map(x => [x.id, t(x.name)])]))}${field(t('Comes after'), select('after', all.filter(s => s.status !== 'skipped' && !s.rework_of).map(s => [s.id, `${label(s)}${s.item && items.length > 1 ? ` (${s.item})` : ''}`])))}${!draft && field(t('Why is the plan changed?'), input('why', '', { required: true }))}<button class="btn ghost">${t('Add step')}</button></form></details>
      ${draft && html`<details class="card"><summary>${t('Use another workflow')}</summary><form method="post" action="/orders/${o.id}/route"><input type="hidden" name="again" value="1"><div class="grid">${items.map(i => field(i.description, select(`flow_${i.id}`, flows.map(w => [w.id, t(w.name)]), db.get('SELECT v.workflow_id v FROM job_steps s JOIN workflow_versions v ON v.id=s.workflow_version_id WHERE s.item_id=? LIMIT 1', i.id)?.v ?? flows.find(w => w.fits.split(' ').includes(keyOf(db, i)))?.id)))}</div><button class="btn ghost">${t('Make it again')}</button></form></details>${req.s.card_must !== '1' && post(`/orders/${o.id}/route/drop`, t('Remove this draft and work without a job card'), { cls: 'link danger', confirm: t('Remove this draft and work without a job card') + '?' })}`}`);
  });
  app.post('/orders/:id/route/save', boss, (req, res) => {
    const go = db.tx(() => {
      const o = jobOf(req), b = req.body, draft = o.route === 'draft', all = stepsOf(db, o.id), why = draft ? '' : str(b.why, t('Why is the plan changed?'), { max: 500 });
      if (!o.route || !(MAKING.includes(o.status) || o.status === 'ready')) throw new UserError(t('This job is not in production'));
      for (const s of all) {
        const a = `s${s.id}_`; if (s.status === 'done' || b[`${a}min`] === undefined) continue;
        const begun = s.good || s.bad || s.worked || s.since || s.rework_of || (s.kind === 'artwork' && !draft), on = begun ? s.status !== 'skipped' : b[`${a}on`] === '1', whole = (k, l) => { const v = num(b[a + k], l, { min: 1 }); if (!Number.isInteger(v)) throw new UserError(t('“{0}” must be a whole number', l)); return v; };
        const row = { status: on ? s.status === 'skipped' ? 'todo' : s.status : 'skipped', plan_min: num(b[`${a}min`], t('Time needed'), { max: 1e6, empty: null }), not_before: date(b[`${a}from`], t('Not before'), { required: false }), note: str(b[`${a}note`], t('Instructions'), { required: false, max: 500 }) };
        const who = Number(b[`${a}user`]) || null; if (who && !db.get("SELECT 1 FROM users WHERE id=? AND role<>'customer'", who)) throw new UserError(t('Record not found')); row.user_id = who;
        if (s.kind === 'work') {
          const [, k, id] = /^([ms])(\d+)$/.exec(b[`${a}by`] ?? '') ?? []; row.machine_id = k === 'm' ? Number(id) : null; row.supplier_id = k === 's' ? Number(id) : null;
          if (row.machine_id && !db.get('SELECT 1 FROM machines WHERE id=?', row.machine_id) || row.supplier_id && !db.get("SELECT 1 FROM parties WHERE id=? AND kind='supplier'", row.supplier_id)) throw new UserError(t('Record not found'));
        }
        if (isCounted(s)) { row.plan_in = whole('in', t('Input')); row.plan_out = whole('out', t('Good output')); if (row.plan_out > row.plan_in) throw new UserError(t('“{0}”: the good output cannot be more than the input', label(s))); }
        if (Object.entries(row).some(([k, v]) => s[k] !== v)) { db.update('job_steps', s.id, row); if (!draft) log(db, req, s, on ? 'plan' : 'skip', { reason: why }); }
      }
      if (draft && b.release) release(db, req, o); else sync(db, req, o.id);
      return draft && !b.release ? `/orders/${o.id}/route` : back(o.id);
    });
    res.redirect(go);
  });
  app.post('/orders/:id/route/add', boss, (req, res) => {
    db.tx(() => {
      const o = jobOf(req), all = stepsOf(db, o.id), s = all.find(x => x.id === Number(req.body.after)), draft = o.route === 'draft', why = draft ? '' : str(req.body.why, t('Why is the plan changed?'), { max: 500 });
      if (!s || !(MAKING.includes(o.status) || o.status === 'ready')) throw new UserError(t('Record not found'), 404);
      const next = all.filter(x => x.after.includes(s.id)), op = req.body.op ? db.get('SELECT * FROM operations WHERE id=?', Number(req.body.op)) : null, item = s.item_id ?? next[0]?.item_id ?? all.find(x => x.item_id)?.item_id ?? null;
      if (next.some(x => x.good || x.bad || x.worked || x.since || x.status === 'done')) throw new UserError(t('A later step has already started. Its work would no longer match.'));
      const pattern = isCounted(s) ? s : next.find(isCounted), out = isCounted(s) ? s.plan_out : pattern?.plan_in ?? 1;
      const id = db.insert('job_steps', { order_id: o.id, item_id: item, workflow_version_id: s.workflow_version_id, no: s.no, name: str(req.body.name, t('Name'), { max: 80 }), kind: 'work', stage: s.stage === 'design' ? 'printing' : s.stage, after: JSON.stringify([s.id]), operation_id: op?.id ?? null, department_id: op?.department_id ?? (s.stage === 'design' ? null : s.department_id), unit: pattern?.unit ?? 'pcs', plan_in: out, plan_out: out });
      for (const x of next) db.update('job_steps', x.id, { after: JSON.stringify(x.after.map(i => i === s.id ? id : i)) });
      if (!draft) log(db, req, { id }, 'plan', { reason: why });
      sync(db, req, o.id);
    });
    res.redirect(`/orders/${req.params.id}/route`);
  });
  app.post('/orders/:id/route/drop', boss, (req, res) => { db.tx(() => { const o = jobOf(req); if (o.route === 'draft') { dropCard(db, o); } }); res.redirect(back(req.params.id)); });
  app.post('/orders/:id/route/same', boss, (req, res) => { db.tx(() => { const o = jobOf(req); db.update('orders', o.id, { route_for: JSON.stringify(itemsOf(db, o.id).map(i => [i.id, i.qty, i.estimate_id])) }); }); res.redirect(back(req.params.id)); });
  app.post('/orders/:id/urgent', boss, (req, res) => { const o = jobOf(req); db.update('orders', o.id, { urgent: o.urgent ? 0 : 1 }); res.redirect(req.body.back === '/plan' ? '/plan' : back(o.id)); });
  app.post('/orders/:id/hold', stage, (req, res) => { db.tx(() => { const o = jobOf(req); if (o.route === 'released' && !o.held) hold(db, req, o, str(req.body.why, t('Why'), { max: 300 })); }); res.redirect(back(req.params.id)); });
  app.post('/orders/:id/lift', boss, (req, res) => { const o = jobOf(req); if (o.held) db.update('orders', o.id, { held: '' }); res.redirect(back(o.id)); });

  // ---- the page behind the code on the ticket ----
  app.get('/j/:id', (req, res) => {
    const o = jobOf(req), a = artworkOf(db, o.id), f = a && db.get('SELECT * FROM files WHERE id=?', a.file_id), so = db.get('SELECT * FROM sales_orders WHERE id=?', o.so_id);
    const all = stepsOf(db, o.id), plan = can(req.user, 'stock') ? itemsOf(db, o.id).flatMap(i => i.estimate_id ? JSON.parse(db.get('SELECT result FROM estimates WHERE id=?', i.estimate_id).result).parts.filter(p => !p.own).map(p => ({ id: p.material, name: p.material_name, unit: p.unit, qty: p.material_qty })) : i.material_id ? [{ id: i.material_id, name: i.material, unit: i.unit, qty: i.material_qty }] : []) : [], got = new Map(db.all("SELECT material_id, -SUM(qty) q FROM moves WHERE order_id=? AND kind IN ('use','return') GROUP BY material_id", o.id).map(x => [x.material_id, x.q])), need = new Map();
    for (const p of plan) need.set(p.id, { ...p, qty: (need.get(p.id)?.qty ?? 0) + p.qty });
    const sched = o.route === 'released' ? jobSchedule(db, req.s, req.today).jobs.find(x => x.id === o.id) : null, events = db.all('SELECT e.*, s.name, u.name who FROM step_events e JOIN job_steps s ON s.id=e.step_id JOIN users u ON u.id=e.user_id WHERE s.order_id=? ORDER BY e.id DESC LIMIT 100', o.id);
    res.page(o.title, html`<div class="head"><div><h1>${o.title} ${o.urgent === 1 && html`<b class="late">${t('Urgent')}</b>`}</h1><p class="sub">${t('Job')} ${n(orderNo(o.id))} · ${o.customer}${o.due && html` · ${t('Due')} ${n(o.due)}`}</p></div><div class="actions">${badge(o.status)}<a class="btn ghost" href="/orders/${o.id}">${t('Whole job')}</a><a class="btn ghost" href="/orders/${o.id}/ticket">${t('Print job ticket')}</a></div></div>
      ${o.held && html`<p class="stamp">${t('On hold: {0}', o.held)}</p>`}${o.changing && html`<p class="stamp">${t('This job is being changed')}: ${o.changing}</p>`}${so.blind === 1 && html`<p class="stamp">${t('Deliver without our name. The receiver must not know who printed it.')}</p>`}
      <div class="cols"><section class="card"><h2>${t('Steps')}</h2>${o.route ? stepList(req, db, o, sched) : html`<p class="empty">${t('This job has no job card yet.')}</p>`}</section>
      <div><section class="card"><h2>${t('Artwork for printing')}</h2>${f ? html`${artApproved(a) ? '' : html`<p class="late">${t('Do not print yet: {0}', t(ART[artState(a)]))}</p>`}${thumb(f, 'thumb big')}<p class="sub">${t('Version')} ${n(a.no)} · ${f.name}</p>` : html`<p class="empty">${t(ART.none)}</p>`}</section>
      ${need.size > 0 && html`<section class="card"><h2>${t('Materials')}</h2>${table([t('Material'), t('Planned'), t('Issued')], [...need.values()].map(p => html`<tr><td>${p.name}</td><td>${n(p.qty)} ${p.unit}</td><td class="${(got.get(p.id) ?? 0) < p.qty ? 'late' : ''}">${n(got.get(p.id) ?? 0)}</td></tr>`), '')}</section>`}
      ${o.notes && html`<section class="card"><h2>${t('Notes')}</h2><p class="pre">${o.notes}</p></section>`}</div></div>
      ${events.length > 0 && html`<details class="card"><summary>${t('Everything that happened')}</summary>${table([t('Date'), t('Work'), t('What happened'), t('Good'), t('Rejected'), t('Time'), t('Note'), t('User')], events.map(e => html`<tr><td>${n(e.at)}</td><td>${t(e.name)}</td><td>${t(EVENT[e.kind])}</td><td>${e.good !== 0 && n(e.good)}</td><td>${e.bad !== 0 && n(e.bad)}</td><td>${e.minutes >= 1 && mins(e.minutes)}</td><td>${e.reason}</td><td>${e.who}</td></tr>`), '')}</details>`}`);
  });

  // ---- shop floor ----
  app.get('/floor', (req, res, next) => can(req.user, 'stage') || can(req.user, 'quality') ? next() : next(new UserError(t('You do not have permission for this page'), 403)), (req, res) => {
    const scan = String(req.query.scan ?? '').trim();
    if (scan) { const id = Number(/(?:\/j\/|^#?0*)(\d+)$/.exec(scan)?.[1]); if (!id || !db.get('SELECT 1 FROM orders WHERE id=?', id)) throw new UserError(t('No job found for “{0}”', scan)); return res.redirect(`/j/${id}`); }
    const deps = db.all('SELECT id, name FROM departments WHERE active=1 ORDER BY id'), machines = db.all('SELECT id, name, department_id FROM machines WHERE active=1 ORDER BY name'), mine = req.query.dep === undefined && deps.some(d => d.id === req.user.department_id) ? String(req.user.department_id) : String(req.query.dep ?? ''), machine = Number(req.query.machine) || 0;
    const sched = jobSchedule(db, req.s, req.today), scoped = new Set(db.all(`SELECT id FROM orders o WHERE route='released' ${jobScope(req.user)}`).map(o => o.id)), rows = sched.slots.filter(x => scoped.has(x.order.id) && x.step.kind !== 'artwork').map(x => ({ ...x, all: sched.jobs.find(o => o.id === x.order.id).all }));
    const used = new Set(rows.map(x => x.step.department_id)), pick = rows.filter(x => (!mine || String(x.step.department_id) === mine) && (!machine || x.step.machine_id === machine)), stop = x => canWork(x.order), open = pick.filter(x => !stop(x) && isOpen(x.all, x.step));
    const groups = [[t('Working now'), open.filter(x => x.step.status === 'running')], [t('Can start now'), open.filter(x => x.step.status !== 'running')], [t('Coming next'), pick.filter(x => !open.includes(x)).slice(0, 12)]];
    const card = x => { const s = x.step, l = lookAt(x.all, s), may = can(req.user, s.kind === 'check' ? 'quality' : 'stage'), ready = open.includes(x); return html`<article class="job work c-${s.stage}"><a href="${may ? `/work/${s.id}` : `/j/${x.order.id}`}"><span>${n(orderNo(x.order.id))} · ${x.order.customer}${x.order.urgent === 1 && html` <b class="late">${t('Urgent')}</b>`}</span><b>${x.order.title}</b><strong>${label(s)}</strong><span>${place(s)}${s.worker && ` · ${s.worker}`}</span></a>
      <footer><span>${isCounted(s) && html`${n(s.good)} / ${qty(s.plan_out, s.unit)}`}${x.order.due && html`${isCounted(s) && ' · '}<span class="${x.order.due < req.today ? 'late' : ''}">${t('Due')} ${n(x.order.due.slice(5))}</span>`}</span>${ready && may ? html`<a class="btn small" href="/work/${s.id}">${s.kind === 'check' ? t('Check') : s.status === 'running' ? t('Open') : t('Start')}</a>` : html`<span class="sub">${stop(x) ?? (l.blocks.length ? t('Waits for: {0}', l.blocks.map(label).join(t(', '))) : '')}</span>`}</footer></article>`; };
    const link = (q, l, on) => html`<a href="/floor?${new URLSearchParams(q)}" ${on && html`aria-current="page"`}>${l}</a>`, shown = machines.filter(m => (!mine || String(m.department_id) === mine || rows.some(x => x.step.machine_id === m.id && String(x.step.department_id) === mine)) && rows.some(x => x.step.machine_id === m.id));
    res.page(t('Shop floor'), html`<div class="head"><h1>${t('Shop floor')}</h1><form class="filter scanbox">${input('scan', '', { placeholder: t('Scan the ticket or type the job number'), 'aria-label': t('Scan the ticket or type the job number'), autofocus: true, autocomplete: 'off', dir: 'ltr' })}<button class="btn">${t('Open')}</button></form></div>
      <nav class="pills" aria-label="${t('Department')}">${link({ dep: '' }, t('Everything'), !mine)}${deps.filter(d => used.has(d.id) || String(d.id) === mine).map(d => link({ dep: d.id }, t(d.name), String(d.id) === mine))}</nav>${shown.length > 0 && html`<nav class="pills small" aria-label="${t('Machine')}">${link({ dep: mine }, t('All machines'), !machine)}${shown.map(m => link({ dep: mine, machine: m.id }, m.name, m.id === machine))}</nav>`}
      <div class="board three">${groups.map(([title, l]) => html`<section class="col"><h2>${title} ${n(l.length)}</h2>${l.map(card)}${!l.length && html`<p class="empty">${t('Nothing here')}</p>`}</section>`)}</div>`);
  });

  // ---- one step ----
  const find = req => { const s = db.get('SELECT * FROM job_steps WHERE id=?', req.params.id) ?? (() => { throw new UserError(t('Record not found'), 404); })(), o = visible(db, req, s.order_id), all = stepsOf(db, o.id); return { o, all, s: all.find(x => x.id === s.id) }; };
  const whole = (v, l) => { const x = num(v, l, { empty: 0 }); if (!Number.isInteger(x)) throw new UserError(t('“{0}” must be a whole number', l)); return x; };
  const key = () => html`<input type="hidden" name="key" value="${randomUUID()}">`;
  app.get('/work/:id', (req, res) => {
    const { o, all, s } = find(req), may = can(req.user, s.kind === 'check' ? 'quality' : 'stage'), bossy = can(req.user, 'release'), l = lookAt(all, s), stop = canWork(o), open = !stop && isOpen(all, s) && s.kind !== 'artwork', a = artworkOf(db, o.id), f = a && db.get('SELECT * FROM files WHERE id=?', a.file_id), count = isCounted(s), go = `/work/${s.id}`, reasons = [['', t('Choose')], ...defects(req.s)], die = s.die_id && can(req.user, 'viewdies') && db.get('SELECT * FROM dies WHERE id=?', s.die_id), files = filesOf(db, 'check', s.id), away = outworkAt(db, s.id), sees = seesOutwork(req.user) || can(req.user, 'store');
    const events = db.all('SELECT e.*, u.name who FROM step_events e JOIN users u ON u.id=e.user_id WHERE step_id=? ORDER BY e.id DESC LIMIT 30', s.id), machine = s.machine_id && db.get('SELECT * FROM machines WHERE id=?', s.machine_id), others = machine ? db.all("SELECT id, name FROM machines WHERE kind=? AND active=1 AND (status='working' OR id=?) AND (branch_id IS NULL OR branch_id=?) ORDER BY name", machine.kind, machine.id, o.branch_id) : [];
    const doing = away ? html`<div class="warn card"><h3>${t('This work is done outside')}</h3><p>${away.supplier} · ${t('Still there')}: <b>${n(away.there)}</b>${away.due && html` · ${t('Promised for')} ${n(away.due)}`}</p>${sees && html`<a class="btn big" href="/outwork/${away.id}">${away.there > 0 ? t('It came back') : t('Open {0}', outNo(away.id))}</a>`}</div>` : !may || !open ? null : s.kind === 'check' ? checkForm(req, o, all, s, l) : s.status !== 'running' ? html`<form method="post" action="${go}" class="big-actions">${key()}${others.length > 1 && field(t('Machine'), select('machine', others.map(m => [m.id, m.name]), s.machine_id))}<button class="btn huge go" name="do" value="start">${s.supplier_id ? t('Sent out') : s.status === 'paused' ? t('Go on') : t('Start')}</button></form>${s.kind === 'work' && s.status !== 'running' && seesOutwork(req.user) && html`<p><a class="btn ${s.supplier_id ? '' : 'ghost'}" href="/orders/${o.id}/outwork?step=${s.id}">${s.supplier_id ? t('Send it out with a work order') : t('Give this work to another shop')}</a></p>`}`
      : html`<p class="clock" data-clock="${Date.now() - s.since + s.worked * 60000}">${mins(spent(s))}</p><form method="post" action="${go}" class="counting">${key()}${count && html`<div class="two grid">${field(t('Good now'), numInput('good', '', { class: 'huge' }), t(UNIT[s.unit]))}${field(t('Rejected now'), numInput('bad', '', { class: 'huge' }), t(UNIT[s.unit]))}</div>`}
        <div class="grid">${count && field(t('Why rejected'), select('defect', reasons))}${field(t('Note'), input('note'), t('needed when the count does not match'))}</div><div class="big-actions">${count && html`<button class="btn huge ghost" name="do" value="report">${t('Save the count and go on')}</button>`}<button class="btn huge ghost" name="do" value="pause">${t('Pause')}</button><button class="btn huge go" name="do" value="done">${s.supplier_id ? t('Came back, finished') : t('Finish this step')}</button></div></form>`;
    res.page(label(s), html`<div class="head"><div><p class="sub"><a href="/j/${o.id}">${n(orderNo(o.id))} · ${o.title}</a> · ${o.customer}</p><h1>${label(s)} ${o.urgent === 1 && html`<b class="late">${t('Urgent')}</b>`}</h1><p>${[place(s), s.worker].filter(Boolean).join(' · ')}</p></div><span class="badge w-${s.status}">${t(STEP[s.status])}</span></div>
      ${stop && html`<p class="stamp">${stop}</p>`}${!stop && l.blocks.length > 0 && s.status !== 'done' && html`<p class="stamp">${t('First finish: {0}', l.blocks.map(label).join(t(', ')))}</p>`}
      <div class="calc"><section class="card">${s.note && html`<p class="pre note">${s.note}</p>`}
        ${count && html`<dl class="facts"><div><dt>${t('To make')}</dt><dd>${qty(s.plan_out, s.unit)}</dd></div><div><dt>${t('Ready for this step')}</dt><dd>${n(Math.max(0, l.left))}</dd></div><div><dt>${t('Good')}</dt><dd>${n(s.good)}</dd></div><div class="${s.bad ? 'late' : ''}"><dt>${t('Rejected')}</dt><dd>${n(s.bad)}</dd></div></dl>`}
        ${doing}${!open && s.status === 'done' && html`<p class="good">${t('This step is finished.')}</p>`}${s.plan_min != null && html`<p class="sub">${t('Planned time')}: ${mins(s.plan_min)} · ${t('Used')}: ${mins(spent(s))}</p>`}
        ${s.kind === 'check' && inspections(s)}</section>
      <aside class="card"><h2>${t('Artwork for printing')}</h2>${f ? html`${!artApproved(a) && html`<p class="late">${t('Do not print yet: {0}', t(ART[artState(a)]))}</p>`}${thumb(f, 'thumb big')}<p class="sub">${t('Version')} ${n(a.no)}</p>` : html`<p class="empty">${t(ART.none)}</p>`}
        ${die && html`<p>${t('Die')}: <a href="/dies/${die.id}"><b>${n(dieNo(die.id))}</b></a> ${die.location}</p>`}${itemsOf(db, o.id).filter(i => !s.item_id || i.id === s.item_id).map(i => html`<p>${i.description}<br><span class="sub">${n(i.qty)} ${t('pcs')}</span></p>`)}
        ${machine && may && html`<p><a href="/repairs?machine=${machine.id}#add">${t('Report a problem with {0}', machine.name)}</a></p>`}</aside></div>
      ${(files.length > 0 || may) && s.kind !== 'artwork' && html`<section class="card"><h2>${t('Photos')}</h2>${files.length > 0 && html`<div class="gallery">${files.map(x => fileCard(req, x))}</div>`}${can(req.user, 'stage') && uploadForm(req, 'check', s.id)}</section>`}
      ${bossy && s.kind !== 'artwork' && o.route === 'released' && html`<details class="card"><summary>${t('Correct a mistake')}</summary>${s.status === 'done' ? html`<form method="post" action="${go}/reopen" class="row">${field(t('Why'), input('why', '', { required: true }))}<button class="btn ghost">${t('Open this step again')}</button></form>` : count && s.kind === 'work' ? html`<form method="post" action="${go}/correct" class="row">${field(t('Good in total'), numInput('good', s.good, { required: true }))}${field(t('Rejected in total'), numInput('bad', s.bad, { required: true }))}${field(t('Why'), input('why', '', { required: true }))}<button class="btn ghost">${t('Correct the count')}</button></form>` : html`<p class="empty">${t('Nothing to correct here.')}</p>`}</details>`}
      ${events.length > 0 && html`<section class="card"><h2>${t('What happened')}</h2><ul class="list">${events.map(e => html`<li>${t(EVENT[e.kind])}${(e.good !== 0 || e.bad !== 0) && html` · ${t('Good')} ${n(e.good)} · ${t('Rejected')} ${n(e.bad)}`}${e.reason && ` · ${e.reason}`} <span>${e.who} · ${n(e.at)}</span></li>`)}</ul></section>`}`);
  });
  const inspections = s => { const l = db.all('SELECT i.*, u.name who FROM inspections i JOIN users u ON u.id=i.user_id WHERE step_id=? ORDER BY i.id DESC', s.id); return l.length > 0 && html`<h3>${t('Checks done')}</h3>${table([t('Date'), t('Looked at'), t('Accepted'), t('Rejected'), t('To do again'), t('Not right'), t('Note'), t('User')], l.map(i => html`<tr><td>${n(i.at)}</td><td>${n(i.sample)}</td><td>${n(i.good)}</td><td>${n(i.bad)}</td><td>${n(i.rework)}</td><td>${JSON.parse(i.points).filter(p => !p.ok).map(p => t(p.text)).join(t(', ')) || '–'}</td><td>${[i.why, i.note].filter(Boolean).join(' · ')}</td><td>${i.who}</td></tr>`), '')}`; };
  const listOf = s => { const c = s.checklist_id && db.get('SELECT * FROM checklists WHERE id=?', s.checklist_id); return c ? { ...c, points: JSON.parse(c.points) } : { name: '', points: ['Matches the approved artwork', 'Colours are right and even', 'Size is right'], percent: 0, least: 0 }; };
  const redo = (all, s) => { const seen = [], walk = x => before(all, x).forEach(p => { if (!seen.includes(p)) { seen.push(p); walk(p); } }); walk(s); return seen.filter(p => p.kind === 'work' && isCounted(p) && p.item_id === s.item_id); };
  const checkForm = (req, o, all, s, l) => {
    const c = listOf(s), sample = Math.min(l.left, Math.max(c.least, Math.ceil(l.left * c.percent / 100)));
    if (l.left <= 0) return html`<p class="empty">${t('Everything that has arrived is checked.')}</p>`;
    return html`<form method="post" action="/work/${s.id}/check">${key()}<h2>${c.name ? t(c.name) : t('Quality check')}</h2>${sample > 0 && html`<p>${t('Look at {0} pieces or more.', sample)}</p>`}<table class="checklist"><tbody>${c.points.map((p, i) => html`<tr><td>${t(p)}</td><td><label class="tick"><input type="radio" name="p${i}" value="1" required> ${t('Right')}</label></td><td><label class="tick"><input type="radio" name="p${i}" value="0"> ${t('Not right')}</label></td></tr>`)}</tbody></table>
      <div class="grid">${field(t('How many did you look at?'), numInput('sample', sample || '', { required: true }))}${field(t('Accepted'), numInput('good', l.left, { class: 'huge' }))}${field(t('Rejected'), numInput('bad', ''))}${field(t('To do again'), numInput('rework', ''))}${field(t('Work to do again'), select('back', redo(all, s).map(p => [p.id, label(p)])))}${field(t('Why rejected'), select('defect', [['', t('Choose')], ...defects(req.s)]))}</div>${field(t('Note'), input('note'), t('needed to accept pieces when a point is not right'))}<button class="btn huge go">${t('Save the check')}</button></form>`;
  };
  // Every form carries its own key; the same key again is the same press, so it is not counted twice.
  const once = (req, fn) => db.tx(() => { const k = str(req.body.key, 'key', { required: false, max: 60 }) || null; const x = find(req); if (!(k && db.get('SELECT 1 FROM step_events WHERE key=?', k))) fn(x, k); return x; });
  app.post('/work/:id', stage, (req, res) => {
    const what = oneOf(req.body.do, ['start', 'pause', 'report', 'done'], t('What happened'));
    const { s, o } = once(req, ({ s, o }, k) => {
      const away = outworkAt(db, s.id); if (away) throw new UserError(t('This work is outside. Count it on {0}.', outNo(away.id)));
      const machine = Number(req.body.machine) || undefined, kind = machine && s.machine_id && db.get('SELECT kind v FROM machines WHERE id=?', s.machine_id).v;
      if (machine && !db.get('SELECT 1 FROM machines WHERE id=? AND kind=? AND active=1 AND (branch_id IS NULL OR branch_id=?)', machine, kind ?? '', o.branch_id)) throw new UserError(t('Record not found'));
      act(db, req, s.id, what, { good: whole(req.body.good, t('Good now')), bad: whole(req.body.bad, t('Rejected now')), reason: [str(req.body.defect, t('Why rejected'), { required: false }), str(req.body.note, t('Note'), { required: false, max: 500 })].filter(Boolean).join(' · '), machine_id: machine, key: k });
    });
    res.redirect(what === 'done' ? `/j/${o.id}` : `/work/${s.id}`);
  });
  app.post('/work/:id/check', need('quality'), (req, res) => {
    const { s, o } = once(req, ({ s, all }, k) => {
      const c = listOf(s), b = req.body, points = c.points.map((text, i) => ({ text, ok: oneOf(b[`p${i}`], ['1', '0'], t(text)) === '1' })), l = lookAt(all, s), got = { good: whole(b.good, t('Accepted')), bad: whole(b.bad, t('Rejected')), rework: whole(b.rework, t('To do again')) }, sample = whole(b.sample, t('How many did you look at?')), lot = Math.min(l.left, got.good + got.bad + got.rework), least = Math.min(lot, Math.max(c.least, Math.ceil(lot * c.percent / 100)));
      if (sample < Math.max(1, least)) throw new UserError(t('Look at {0} pieces or more.', Math.max(1, least)));
      inspect(db, req, s.id, { list: c.name, points, sample, ...got, back: b.back, why: str(b.defect, t('Why rejected'), { required: false }), note: str(b.note, t('Note'), { required: false, max: 500 }), key: k });
    });
    res.redirect(db.get('SELECT status v FROM job_steps WHERE id=?', s.id).v === 'done' ? `/j/${o.id}` : `/work/${s.id}`);
  });
  app.post('/work/:id/reopen', boss, (req, res) => { const { s } = once(req, ({ s }) => reopen(db, req, s.id, str(req.body.why, t('Why'), { max: 300 }))); res.redirect(`/work/${s.id}`); });
  app.post('/work/:id/correct', boss, (req, res) => { const { s } = once(req, ({ s }) => correct(db, req, s.id, whole(req.body.good, t('Good in total')), whole(req.body.bad, t('Rejected in total')), str(req.body.why, t('Why'), { max: 300 }))); res.redirect(`/work/${s.id}`); });
}
