import { t } from '../public/i18n.js';
import { stepsOf, before, isCounted, artworkOf, artApproved, MAKING } from './work.js';

/* Dates for job cards. Time is counted in days from today, 0.5 being the middle of a working day; how long a day is depends on the machine or department.
   Each machine does one job at a time, a department as many as its "jobs at the same time", and a die is in one place only. */
const DAY = 864e5, FAR = 730;
export const plusDays = (d, k) => new Date(Date.parse(d) + k * DAY).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/* steps: { id, after: [ids], lanes: [[names that could do it]], rank, minutes, days (at a supplier), from }. room(lane, day) gives the minutes a lane works on that day.
   When a lane is free it takes the step that can start first; if several can, the one with the lowest rank. Returns start and end per step; end null: never, because a lane does not work. */
export function place(steps, room) {
  const free = new Map(), at = new Map(), left = new Set(steps), byId = new Map(steps.map(s => [s.id, s]));
  const run = (lanes, start, minutes) => { // first moment at or after start when every lane works, and the end after that many minutes
    const width = d => Math.min(...lanes.map(l => room(l, d)));
    let d = Math.floor(start + 1e-9), part = Math.max(0, start - d), from = null;
    for (; d < FAR; d++, part = 0) {
      const w = width(d); if (w <= 0 || part > 1 - 1e-9) continue;
      from ??= d + part;
      const has = w * (1 - part); if (has >= minutes - 1e-6) return [from, d + part + minutes / w]; minutes -= has;
    }
    return [from, null];
  };
  while (left.size) {
    let best = null;
    for (const s of left) {
      if (s.after.some(id => byId.has(id) && !at.has(id))) continue;
      const prev = s.after.map(id => at.get(id)).filter(Boolean), stuck = prev.some(p => p.end === null), ready = Math.max(s.from ?? 0, 0, ...prev.map(p => p.end ?? 0));
      const lanes = s.lanes.map(group => group.reduce((a, l) => (free.get(l) ?? 0) < (free.get(a) ?? 0) ? l : a)), start = Math.max(ready, ...lanes.map(l => free.get(l) ?? 0));
      if (!best || start < best.start - 1e-9 || (start < best.start + 1e-9 && s.rank < best.s.rank)) best = { s, start, lanes, stuck };
    }
    if (!best) break; // a circle, which saving a workflow already refuses
    const { s, start, lanes, stuck } = best; left.delete(s);
    if (stuck) { at.set(s.id, { start: null, end: null }); continue; }
    if (s.days != null) { at.set(s.id, { start, end: Math.ceil(start - 1e-9) + s.days }); continue; }
    const [from, end] = lanes.length ? run(lanes, start, s.minutes) : [start, start];
    at.set(s.id, { start: from, end });
    if (end !== null) for (const l of lanes) free.set(l, end);
  }
  return at;
}

export function jobSchedule(db, s, today) {
  const orders = db.all(`SELECT o.*, p.name customer FROM orders o JOIN parties p ON p.id=o.customer_id WHERE route='released' AND status IN (${MAKING.map(m => `'${m}'`)}) ORDER BY o.id`);
  const machines = new Map(db.all('SELECT * FROM machines').map(m => [m.id, m])), depts = new Map(db.all('SELECT * FROM departments').map(d => [d.id, d])), suppliers = new Map(db.all("SELECT id, name, lead_days FROM parties WHERE kind='supplier'").map(p => [p.id, p]));
  const off = new Set(db.all('SELECT date FROM days_off').map(x => x.date)), stops = db.all('SELECT * FROM machine_stops WHERE done_at IS NULL'), workdays = String(s.workdays ?? '1,2,3,4,5,6').split(',').map(Number), stageHours = w => Number(s[`plan_${w}`] || 8);
  // Work that has left: the supplier's promise counts, not the usual time.
  const trips = new Map(db.all("SELECT w.step_id, w.due, p.name supplier FROM outwork w JOIN parties p ON p.id=w.supplier_id WHERE w.status='open' AND w.step_id IS NOT NULL AND EXISTS(SELECT 1 FROM outwork_moves m WHERE m.outwork_id=w.id AND m.void=0)").map(w => [w.step_id, w]));
  const lanes = new Map(), steps = [], info = new Map();
  const lane = (key, name, hours, machine) => { if (!lanes.has(key)) lanes.set(key, { name, hours, machine }); return key; };
  for (const o of orders) {
    const all = stepsOf(db, o.id), gaps = new Set(), notes = new Set(), used = db.all("SELECT 1 FROM moves m WHERE order_id=? AND kind='use' LIMIT 1", o.id).length;
    if (o.held) gaps.add(t('On hold: {0}', o.held)); if (o.changing) gaps.add(t('The job is being changed'));
    const due = used ? [] : db.all("SELECT s.expected, m.name FROM stock_orders s JOIN materials m ON m.id=s.material_id WHERE order_id=? AND s.status='open'", o.id), arrive = Math.max(0, ...due.map(x => x.expected ? daysBetween(today, x.expected) : 0));
    for (const x of due) if (!x.expected) gaps.add(t('No arrival date for {0}', x.name)); else notes.add(t('{0} arrives on {1}', x.name, x.expected));
    const art = artworkOf(db, o.id); if (all.some(x => x.kind === 'artwork' && !['done', 'skipped'].includes(x.status)) && !artApproved(art)) notes.add(t('Artwork is not approved yet. The date counts on a quick answer.'));
    for (const x of all) {
      if (['done', 'skipped'].includes(x.status)) continue;
      const m = machines.get(x.machine_id), sup = suppliers.get(x.supplier_id), dep = depts.get(x.department_id), part = isCounted(x) ? Math.max(0, 1 - (x.good + x.bad) / x.plan_in) : 1, l = [];
      const row = { id: x.id, after: before(all, x).map(p => p.id), lanes: l, rank: (x.status === 'running' ? 0 : 1) * 1e12 + (o.urgent ? 0 : 1e11) + (o.due ? Math.max(0, Math.min(9998, daysBetween('2020-01-01', o.due))) : 9999) * 1e6 + o.id, minutes: (x.plan_min ?? 0) * part, from: Math.max(x.not_before ? daysBetween(today, x.not_before) : 0, x.stage !== 'design' ? arrive : 0) };
      // Work sent back by a check has to be finished before the check can close.
      if (x.kind === 'check') row.after.push(...all.filter(r => r.rework_of === x.id && !['done', 'skipped'].includes(r.status)).map(r => r.id));
      const name = t(x.name);
      const away = trips.get(x.id);
      if (away?.due) { if (away.due < today) gaps.add(t('{0} is late with “{1}”', away.supplier, name)); row.days = Math.max(0, daysBetween(today, away.due)); row.from = 0; }
      else if (sup) { if (sup.lead_days == null) gaps.add(t('{0} has no usual delivery time', sup.name)); row.days = sup.lead_days ?? 0; }
      else {
        if (x.plan_min == null) gaps.add(t('No time entered for “{0}”', name));
        if (m) { l.push([lane(`m${m.id}`, m.name, m.hours_day ?? stageHours(x.stage), m.id)]); const stop = stops.find(z => z.machine_id === m.id && !z.till && z.starts <= today); if (stop || (m.status !== 'working' && !stops.some(z => z.machine_id === m.id && z.starts <= today))) gaps.add(t('{0} is not working and has no repair date', m.name)); }
        else if (x.user_id && x.stage === 'design') l.push([lane(`u${x.user_id}`, x.worker, stageHours('design'))]);
        else l.push(Array.from({ length: dep?.lanes ?? 1 }, (_, i) => lane(`d${dep?.id ?? x.stage}/${o.branch_id}/${i}`, dep ? t(dep.name) : t({ design: 'Design', printing: 'Printing', finishing: 'Finishing' }[x.stage]), stageHours(x.stage))));
        if (x.die_id) { l.push([lane(`t${x.die_id}`, `D-${String(x.die_id).padStart(4, '0')}`, 24)]); const die = db.get('SELECT * FROM dies WHERE id=?', x.die_id); if (['damaged', 'lost'].includes(die.condition)) gaps.add(t('Die {0} cannot be used now', `D-${String(die.id).padStart(4, '0')}`)); }
      }
      steps.push(row); info.set(x.id, { x, o, lanes: l });
    }
    Object.assign(o, { all, gaps: [...gaps], notes: [...notes] });
  }
  const works = d => workdays.includes(new Date(d).getUTCDay()) && !off.has(d);
  const room = (key, k) => {
    const l = lanes.get(key), d = plusDays(today, k); if (!works(d)) return 0;
    if (l.machine) {
      const mine = stops.filter(z => z.machine_id === l.machine && z.starts <= d);
      if (mine.some(z => !z.till || z.till >= d) || (machines.get(l.machine).status !== 'working' && !stops.some(z => z.machine_id === l.machine && z.starts <= today))) return 0;
    }
    return l.hours * 60;
  };
  const at = place(steps, room), slots = [];
  // A step that ends exactly when the day ends belongs to that day.
  const first = x => plusDays(today, Math.floor(x + 1e-9)), last = (a, b) => plusDays(today, Math.max(Math.floor(a + 1e-9), Math.ceil(b - 1e-9) - 1));
  for (const [id, { start, end }] of at) { const i = info.get(id); slots.push({ step: i.x, order: i.o, lanes: i.lanes.flat(), name: i.x.supplier ?? i.x.machine ?? lanes.get(i.lanes[0]?.[0])?.name ?? '', from: start == null ? null : first(start), to: end == null ? null : last(start, end), start: start ?? FAR }); }
  for (const o of orders) { const mine = slots.filter(x => x.order.id === o.id); o.slots = mine; o.finish = mine.some(x => x.to === null) ? null : mine.reduce((a, x) => x.to > a ? x.to : a, today); o.late = Boolean(o.due) && (o.finish === null || o.finish > o.due); }
  return { jobs: orders, slots: slots.sort((a, b) => a.start - b.start || a.order.id - b.order.id), works };
}
