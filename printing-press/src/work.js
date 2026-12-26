import { t } from '../public/i18n.js';
import { UserError, can } from './util.js';
import { itemsOf, setStatus } from './jobs.js';
import { reserveDies } from './quotes.js';

/* The job card: the steps of one job, what each step may do now, and the stage that follows from them. No pages here.
   A job without a job card keeps the simple way: people move it from stage to stage by hand. */
export const MAKING = ['design', 'printing', 'finishing'];
export const DEFECTS = ['Wrong colour', 'Set-off or marks', 'Out of register', 'Bad cut or crease', 'Glue failure', 'Wrong size', 'Damaged', 'Leaks', 'Other'];
export const EVENT = { start: 'Started', pause: 'Paused', report: 'Counted', done: 'Finished', reopen: 'Opened again', correct: 'Count corrected', check: 'Checked', skip: 'Left out', plan: 'Plan changed' };
const DEPT = { design: 'Design', printing: 'Printing', finishing: 'Finishing' };

export const stepsOf = (db, orderId) => db.all('SELECT s.*, m.name machine, p.name supplier, u.name worker, i.description item FROM job_steps s LEFT JOIN machines m ON m.id=s.machine_id LEFT JOIN parties p ON p.id=s.supplier_id LEFT JOIN users u ON u.id=s.user_id LEFT JOIN items i ON i.id=s.item_id WHERE s.order_id=? ORDER BY s.no, s.id', orderId)
  .map(s => ({ ...s, after: JSON.parse(s.after) }));
export const artworkOf = (db, orderId) => db.get('SELECT * FROM artworks WHERE order_id=? ORDER BY no DESC LIMIT 1', orderId);
export const artApproved = a => Boolean(a?.checked_at && a.answer === 'yes');

const counted = s => !s.once && s.kind !== 'artwork';
// The steps directly before one, looking through steps that were left out.
const direct = (all, s) => [...new Set(s.after.flatMap(id => { const p = all.find(x => x.id === id); return !p ? [] : p.status === 'skipped' ? direct(all, p) : [p]; }))];
// Without the ones another of them already waits for: after printing there is no need to name the artwork too.
const above = (all, s) => direct(all, s).flatMap(p => [p, ...above(all, p)]);
export const before = (all, s) => { const list = direct(all, s); return list.length < 2 ? list : list.filter(p => !list.some(q => q !== p && above(all, q).includes(p))); };
const sources = (all, s) => before(all, s).flatMap(p => counted(p) ? [p] : sources(all, p));
export const later = (all, s) => all.filter(x => x.status !== 'skipped' && x.id !== s.id && before(all, x).some(p => p.id === s.id)).flatMap(x => [x, ...later(all, x)]);

/* What a step has to work with. input: what the steps before it have passed on so far. left: not counted yet. blocks: steps it waits for. */
export function lookAt(all, s) {
  const prev = before(all, s), blocks = prev.filter(p => p.status !== 'done' && !(counted(p) && p.good > 0)), ended = prev.every(p => p.status === 'done');
  if (!counted(s)) return { blocks, ended, input: null, left: 0 };
  const from = sources(all, s), rework = all.filter(r => r.rework_of === s.id && r.status !== 'skipped');
  // Sheets become pieces at the rate the plan says.
  let input = from.length ? Math.min(...from.map(p => Math.floor(p.good * s.plan_in / p.plan_out + 1e-6))) : s.plan_in;
  for (const r of rework) input -= r.status === 'done' ? r.bad : r.plan_in;
  return { blocks, ended, input, left: input - s.good - s.bad, rework: rework.filter(r => r.status !== 'done') };
}
// Can somebody work on it now?
export const isOpen = (all, s) => { if (['done', 'skipped'].includes(s.status)) return false; if (s.status === 'running') return true; const l = lookAt(all, s); return !l.blocks.length && (!counted(s) || l.left > 0 || (l.ended && !l.rework.length)); };
export const isCounted = counted;

// The cost of the minutes is fixed at once, so a new rate never changes what was done before.
export const hourCost = (rate, minutes) => rate == null || !minutes ? null : Math.round(rate * minutes / 60);
export const log = (db, req, step, kind, row = {}) => {
  const e = { step_id: step.id, kind, machine_id: step.machine_id ?? null, date: req.today, user_id: req.user.id, at: req.now, ...row }, rate = (table, id) => id ? db.get(`SELECT hour_rate v FROM ${table} WHERE id=?`, id)?.v : null;
  return db.insert('step_events', { ...e, machine_cost: hourCost(rate('machines', e.machine_id), e.minutes), wage_cost: hourCost(rate('departments', step.department_id), e.minutes) });
};
const stopClock = (db, s) => { const minutes = s.since ? Math.max(0, Date.now() - s.since) / 60000 : 0; return { minutes, row: { since: null, worked: s.worked + minutes } }; };
const fresh = (db, id) => stepsOf(db, db.get('SELECT order_id v FROM job_steps WHERE id=?', id).v);

export function pauseStep(db, req, s, reason) { const c = stopClock(db, s); db.update('job_steps', s.id, { ...c.row, status: 'paused' }); log(db, req, s, 'pause', { minutes: c.minutes, reason }); }
export function pauseAll(db, req, orderId, reason = '') {
  for (const s of stepsOf(db, orderId).filter(x => x.status === 'running')) pauseStep(db, req, s, reason);
}
const useDie = (db, req, s) => { if (s.die_id && s.good + s.bad > 0) db.insert('tool_events', { die_id: s.die_id, order_id: s.order_id, kind: 'use', qty: s.good + s.bad, date: req.today, user_id: req.user.id }); };
function finish(db, req, s, row = {}) {
  const c = stopClock(db, s);
  db.update('job_steps', s.id, { ...c.row, status: 'done' });
  log(db, req, s, 'done', { minutes: c.minutes, ...row });
  useDie(db, req, s);
}
/* After every change: artwork steps follow the approvals, checks close when everything is accounted for, and the job moves to the first stage that still has work. */
export function sync(db, req, orderId) {
  const o = db.get('SELECT * FROM orders WHERE id=?', orderId);
  if (o.route !== 'released' || ![...MAKING, 'ready'].includes(o.status)) return;
  const ok = artApproved(artworkOf(db, o.id));
  for (const s of stepsOf(db, o.id).filter(x => x.kind === 'artwork')) {
    if (s.status !== 'skipped' && ok && s.status !== 'done') finish(db, req, s, { artwork_id: artworkOf(db, o.id).id, reason: artworkOf(db, o.id).answer_name });
    if (!ok && s.status === 'done') { db.update('job_steps', s.id, { status: 'todo' }); log(db, req, s, 'reopen'); }
  }
  for (const s of stepsOf(db, o.id).filter(x => x.kind === 'check' && !['done', 'skipped'].includes(x.status) && x.good + x.bad > 0)) {
    const l = lookAt(stepsOf(db, o.id), s);
    if (l.ended && !l.rework.length && l.left <= 0) finish(db, req, s);
  }
  const open = stepsOf(db, o.id).filter(s => !['done', 'skipped'].includes(s.status)), to = open.length ? MAKING.find(m => open.some(s => s.stage === m)) : 'ready';
  if (to !== o.status) { setStatus(db, req, o.id, to); reserveDies(db, req, o.id, to !== 'ready'); }
}

const refuse = (msg, status) => { throw new UserError(msg, status); };
export const canWork = (o) => o.route !== 'released' ? t('The job card is not released yet') : o.held ? t('This job is on hold: {0}', o.held) : o.changing ? t('This job is being changed. Wait until the customer agrees.') : ![...MAKING, 'ready'].includes(o.status) ? t('This job is not in production') : null;

// what: start, pause, report, done. b: good, bad, reason and machine from the form. Everything is checked against the steps as they are now.
export function act(db, req, id, what, { good = 0, bad = 0, reason = '', machine_id, key }) {
  let all = fresh(db, id), s = all.find(x => x.id === Number(id));
  const o = db.get('SELECT * FROM orders WHERE id=?', s.order_id), stop = canWork(o), boss = can(req.user, 'release');
  if (stop) refuse(stop);
  if (s.kind !== 'work') refuse(t('This step is not counted here'));
  if (['done', 'skipped'].includes(s.status)) refuse(t('This step is already finished'));
  const l = lookAt(all, s);
  if (l.blocks.length) refuse(t('First finish: {0}', l.blocks.map(x => t(x.name)).join(t(', '))));
  const extra = { key, machine_id: s.machine_id, artwork_id: artworkOf(db, o.id)?.id ?? null, reason };
  if (what === 'start') {
    if (s.status === 'running') return;
    if (machine_id) { db.update('job_steps', s.id, { machine_id, supplier_id: null }); extra.machine_id = machine_id; }
    const m = extra.machine_id && db.get('SELECT * FROM machines WHERE id=?', extra.machine_id);
    if (m && (m.status !== 'working' || db.get("SELECT 1 FROM machine_stops WHERE machine_id=? AND done_at IS NULL AND starts<=? AND (till='' OR till>=?)", m.id, req.today, req.today))) refuse(t('{0} is not working now. Choose another machine.', m.name));
    db.update('job_steps', s.id, { status: 'running', since: Date.now(), ...s.user_id ? {} : { user_id: req.user.id } });
    log(db, req, s, 'start', extra);
    return;
  }
  if (what === 'pause') { if (s.status !== 'running') return; const c = stopClock(db, s); db.update('job_steps', s.id, { ...c.row, status: 'paused' }); log(db, req, s, 'pause', { ...extra, minutes: c.minutes }); return; }
  if (counted(s)) {
    const over = good + bad - l.left;
    if (good + bad === 0 && what === 'report') refuse(t('Enter how many are done'));
    if (over > 0 && !(boss && reason)) refuse(boss ? t('That is {0} more than this step received. Write the reason.', over) : t('That is {0} more than this step received. Ask the supervisor.', over));
    if (bad > 0 && !reason) refuse(t('Choose why pieces were rejected'));
    s = { ...s, good: s.good + good, bad: s.bad + bad };
    db.update('job_steps', s.id, { good: s.good, bad: s.bad });
  } else if (what === 'report') refuse(t('This step has nothing to count'));
  if (what === 'report') { log(db, req, s, 'report', { ...extra, good, bad }); return sync(db, req, o.id); }
  if (!l.ended) refuse(t('The step before this one is still running. Save the count and finish later.'));
  const missing = counted(s) ? l.left - good - bad : 0;
  if (missing > 0 && s.rework_of) refuse(t('{0} are not counted as good or rejected.', missing));
  if (missing > 0 && !reason) refuse(t('{0} are not counted as good or rejected. Write why.', missing));
  finish(db, req, s, { ...extra, good, bad });
  sync(db, req, o.id);
}
export function reopen(db, req, id, reason) {
  const all = fresh(db, id), s = all.find(x => x.id === Number(id));
  if (s.status !== 'done' || s.kind === 'artwork') refuse(t('Only a finished step can be opened again'));
  if (later(all, s).some(x => x.good || x.bad || x.worked || x.since || x.status === 'done')) refuse(t('A later step has already started. Its work would no longer match.'));
  if (db.get('SELECT status v FROM orders WHERE id=?', s.order_id).v === 'delivered') refuse(t('This job is not in production'));
  db.update('job_steps', s.id, { status: 'paused' });
  if (s.die_id) { const u = db.get("SELECT id FROM tool_events WHERE die_id=? AND order_id=? AND kind='use' ORDER BY id DESC LIMIT 1", s.die_id, s.order_id); if (u) db.remove('tool_events', u.id); }
  log(db, req, s, 'reopen', { reason });
  sync(db, req, s.order_id);
}
export function correct(db, req, id, good, bad, reason) {
  const all = fresh(db, id), s = all.find(x => x.id === Number(id)), was = lookAt(all, s);
  if (!counted(s) || s.status === 'done') refuse(t('Open the step again before you correct its count'));
  if (good + bad > was.input) refuse(t('That is {0} more than this step received. Write the reason.', good + bad - was.input));
  const next = all.map(x => x.id === s.id ? { ...x, good, bad } : x);
  if (next.some(x => x.status !== 'skipped' && counted(x) && lookAt(next, x).left < 0 && lookAt(all, x).left >= 0)) refuse(t('A later step has already used more than that'));
  db.update('job_steps', s.id, { good, bad });
  log(db, req, s, 'correct', { good: good - s.good, bad: bad - s.bad, reason });
  sync(db, req, s.order_id);
}

/* A quality check. good: accepted, bad: rejected, rework: sent back for more work, which opens a new step. failed: a point on the list is not right. */
export function inspect(db, req, id, { list, points, sample, good, bad, rework, back, why, note, key }) {
  const all = fresh(db, id), s = all.find(x => x.id === Number(id)), o = db.get('SELECT * FROM orders WHERE id=?', s.order_id), stop = canWork(o);
  if (stop) refuse(stop);
  if (s.kind !== 'check' || ['done', 'skipped'].includes(s.status)) refuse(t('This step is already finished'));
  const l = lookAt(all, s), sum = good + bad + rework;
  if (l.blocks.length) refuse(t('First finish: {0}', l.blocks.map(x => t(x.name)).join(t(', '))));
  if (!sum) refuse(t('Enter how many are done'));
  if (sum > l.left) refuse(t('Only {0} are waiting for this check', l.left));
  if (bad + rework > 0 && !why) refuse(t('Choose why pieces were rejected'));
  if (good > 0 && points.some(p => !p.ok) && !(can(req.user, 'release') && note)) refuse(t('A point on the list is not right. Pieces can be accepted only by somebody who may release jobs, with a note that says why.'));
  db.insert('inspections', { step_id: s.id, list, points: JSON.stringify(points), sample, good, bad, rework, why, note, user_id: req.user.id, at: req.now });
  db.update('job_steps', s.id, { good: s.good + good, bad: s.bad + bad, status: 'paused' });
  log(db, req, s, 'check', { good, bad, reason: [why, note].filter(Boolean).join(' · '), key });
  if (rework) {
    const from = all.find(x => x.id === Number(back) && x.kind === 'work' && counted(x) && x.item_id === s.item_id) ?? refuse(t('Choose the work that has to be done again'));
    db.insert('job_steps', { order_id: s.order_id, item_id: s.item_id, workflow_version_id: s.workflow_version_id, no: s.no, name: from.name, kind: 'work', stage: from.stage, operation_id: from.operation_id, department_id: from.department_id, machine_id: from.machine_id, supplier_id: from.supplier_id, unit: s.unit, plan_in: rework, plan_out: rework, plan_min: from.plan_min == null ? null : from.plan_min * rework / Math.max(1, from.plan_out), note: why, rework_of: s.id });
  }
  sync(db, req, s.order_id);
}

// ---- making a job card ----
const estimated = (db, item) => {
  if (!item.estimate_id) return null;
  const e = db.get('SELECT * FROM estimates WHERE id=?', item.estimate_id), r = JSON.parse(e.result), unit = p => p?.kind === 'roll' ? 'm' : 'sheets';
  return { die: e.die_id, steps: [...r.parts.flatMap(p => p.steps.map(s => ({ ...s, unit: s.level === 'sheet' ? unit(p) : 'pcs' }))), ...r.steps.map(s => ({ ...s, unit: 'pcs' }))] };
};
export const flowsOf = db => db.all('SELECT w.*, v.id version_id, v.no, v.spec FROM workflows w JOIN workflow_versions v ON v.workflow_id=w.id AND v.no=(SELECT MAX(no) FROM workflow_versions WHERE workflow_id=w.id) ORDER BY w.id').map(w => ({ ...w, spec: JSON.parse(w.spec) }));
export const keyOf = (db, item) => item.estimate_id ? `t${db.get('SELECT v.template_id v FROM estimates e JOIN template_versions v ON v.id=e.template_version_id WHERE e.id=?', item.estimate_id).v}` : `q${item.type}`;
const shapeOf = items => JSON.stringify(items.map(i => [i.id, i.qty, i.estimate_id]));
export const outdated = (db, o) => Boolean(o.route) && o.route_for !== shapeOf(itemsOf(db, o.id));
export const touched = (db, orderId) => Boolean(db.get('SELECT 1 FROM files f JOIN job_steps s ON s.id=f.step_id WHERE s.order_id=? LIMIT 1', orderId) || db.get("SELECT 1 FROM job_steps WHERE order_id=? AND kind<>'artwork' AND (good>0 OR bad>0 OR worked>0 OR status IN ('running','paused','done')) LIMIT 1", orderId));

export function dropCard(db, o) {
  if (touched(db, o.id)) refuse(t('Work has already started, so the job card can only be changed step by step'));
  for (const s of stepsOf(db, o.id).toReversed()) { db.run('DELETE FROM step_events WHERE step_id=?', s.id); db.remove('job_steps', s.id); }
  db.update('orders', o.id, { route: '', route_for: '' });
}
// picks: workflow id per item, when the user chose another one. An old card is replaced only while no work has been done on it.
export function makeCard(db, req, o, picks = {}) {
  const items = itemsOf(db, o.id), flows = flowsOf(db).filter(w => w.active), at = MAKING.indexOf(o.status);
  if (!items.length) refuse(t('Add at least one item'));
  if (!flows.length) refuse(t('Make a workflow first'));
  if (at < 0) refuse(t('This job is not in production'));
  if (touched(db, o.id)) refuse(t('Work has already started, so the job card can only be changed step by step'));
  dropCard(db, o);
  const dept = stage => db.get('SELECT id FROM departments WHERE name=? AND active=1', DEPT[stage])?.id ?? null;
  let no = 0, art = null;
  for (const item of items) {
    const flow = flows.find(w => w.id === Number(picks[item.id])) ?? flows.find(w => w.fits.split(' ').includes(keyOf(db, item))) ?? flows[0], est = estimated(db, item), ids = {}, made = {}, taken = new Set();
    for (const x of order(flow.spec)) {
      if (x.kind === 'artwork' && art) { ids[x.k] = art; continue; }
      // The same kind of work twice in a workflow, such as pages and cover, takes the priced steps one by one; the last takes what is left.
      const mine = est?.steps.filter(s => !taken.has(s) && x.ops?.includes(s.op_id)) ?? [], others = flow.spec.filter(y => y.k !== x.k && !ids[y.k] && y.ops?.some(id => x.ops?.includes(id))), got = others.length ? mine.slice(0, 1) : mine;
      got.forEach(s => taken.add(s));
      const main = got.find(s => s.machine || s.supplier) ?? got[0], op = db.get('SELECT * FROM operations WHERE id=?', main?.op_id ?? x.ops?.[0] ?? 0), once = Boolean(x.once) || main?.level === 'once' || x.kind === 'artwork';
      const fit = op?.machine_kind ? db.all("SELECT * FROM machines WHERE active=1 AND kind=? AND (branch_id IS NULL OR branch_id=?)", op.machine_kind, o.branch_id) : [], supplier = main?.supplier ?? null;
      const machine = supplier ? null : db.get('SELECT * FROM machines WHERE id=?', main?.machine ?? 0) ?? (fit.length === 1 ? fit[0] : null);
      const prev = x.after.map(k => made[k]).filter(Boolean), pcs = prev.filter(p => p.unit === 'pcs' && !p.once), usual = !once && est && pcs.length ? Math.min(...pcs.map(p => p.plan_out)) : item.qty;
      const sum = k => Math.max(1, Math.round(got.reduce((a, s) => a + s[k], 0))), plan_in = once ? 1 : got.length ? sum('input') : usual, plan_out = once ? 1 : got.length ? Math.min(plan_in, sum('output')) : usual;
      const hours = got.length && got.every(s => s.hours != null) ? got.reduce((a, s) => a + s.hours, 0) : null;
      const plan_min = x.kind === 'artwork' && o.h_design != null ? o.h_design * 60 : hours != null ? hours * 60 : machine?.speed && !once ? (machine.setup_min ?? 0) + plan_in / machine.speed * 60 : x.speed && !once ? (x.setup ?? 0) + plan_in / x.speed * 60 : x.setup != null && (once || x.speed == null) ? x.setup : null;
      const on = !x.use || (est ? got.length > 0 : x.use === 'on');
      const row = { order_id: o.id, item_id: x.kind === 'artwork' ? null : item.id, workflow_version_id: flow.version_id, no: ++no, name: x.name, kind: x.kind, stage: x.stage, after: JSON.stringify([...new Set(x.after.map(k => ids[k]).filter(Boolean))]), operation_id: op?.id ?? null, department_id: op?.department_id ?? machine?.department_id ?? dept(x.stage), machine_id: machine?.id ?? null, supplier_id: supplier,
        user_id: x.kind === 'artwork' ? o.designer_id : null, die_id: op?.machine_kind === 'Die cutting' ? est?.die ?? null : null, checklist_id: x.list ?? null, once: once ? 1 : 0, unit: main?.unit ?? prev.find(p => !p.once)?.unit ?? 'pcs', plan_in, plan_out, plan_min: plan_min == null ? null : Math.round(plan_min),
        status: on && !(MAKING.indexOf(x.stage) < at) ? 'todo' : 'skipped' };
      // Pieces come out of the last sheet step, so work after it without a price of its own is counted in pieces.
      if (!got.length && !once) row.unit = 'pcs';
      ids[x.k] = db.insert('job_steps', row); made[x.k] = row;
      if (x.kind === 'artwork') art = ids[x.k];
    }
  }
  db.update('orders', o.id, { route: 'draft', route_for: shapeOf(items) });
}
// Work in the cost sheet that has no step on the card.
export const unplanned = (db, o) => itemsOf(db, o.id).flatMap(i => { const have = db.all('SELECT DISTINCT operation_id v FROM job_steps WHERE order_id=? AND status<>\'skipped\' AND (item_id=? OR item_id IS NULL)', o.id, i.id).map(x => x.v); return [...new Map((estimated(db, i)?.steps ?? []).filter(s => s.op_id && ![1, 24].includes(s.op_id) && !have.includes(s.op_id)).map(s => [s.op_id, `${t(s.name)} (${i.description})`])).values()]; });

// Steps so that each comes after the ones it waits for. Refuses a circle.
export function order(spec) {
  const out = [], left = [...spec];
  while (left.length) { const i = left.findIndex(s => s.after.every(k => !left.some(x => x.k === k))); if (i < 0) refuse(t('The steps wait for each other in a circle: {0}', left.map(s => t(s.name)).join(t(', ')))); out.push(...left.splice(i, 1)); }
  return out;
}
export function release(db, req, o) {
  const all = stepsOf(db, o.id).filter(s => s.status !== 'skipped');
  if (o.route !== 'draft') return;
  if (!all.length) refuse(t('Keep at least one step'));
  if (o.changing) refuse(t('This job is being changed. Wait until the customer agrees.'));
  db.update('orders', o.id, { route: 'released' });
  sync(db, req, o.id);
}
export const hold = (db, req, o, why) => { pauseAll(db, req, o.id, why); db.update('orders', o.id, { held: why }); };
