import { t } from '../public/i18n.js';
import { html, num, can, jobScope, UserError, STAGES } from './util.js';
import { need } from './auth.js';
import { field, numInput, table, badge, n, orderNo } from './layout.js';

export const WORK = ['design', 'printing', 'finishing'];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const nextDay = (d, k) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
// Maps "the nth working day from today" to a date.
export function calendar(today, workdays) {
  const out = [];
  let k = 0;
  return i => {
    while (out.length <= i) { const d = nextDay(today, k++); if (workdays.includes(new Date(d).getUTCDay())) out.push(d); }
    return out[i];
  };
}

/* Each stage works on one job at a time. When it is free it takes, from the jobs that have reached it, the one due first.
   Times are in working days from today. */
export function schedule(jobs, perDay) {
  const ready = new Map(jobs.map(j => [j.id, 0])), slots = new Map(jobs.map(j => [j.id, []]));
  WORK.forEach((stage, s) => {
    const queue = jobs.filter(j => WORK.indexOf(j.status) <= s && j.hours[s] > 0)
      .sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || a.id - b.id);
    let free = 0;
    while (queue.length) {
      free = Math.max(free, Math.min(...queue.map(j => ready.get(j.id))));
      const j = queue.splice(queue.findIndex(x => ready.get(x.id) <= free + 1e-9), 1)[0], end = free + j.hours[s] / perDay[s];
      slots.get(j.id).push({ stage, start: free, end });
      ready.set(j.id, end);
      free = end;
    }
  });
  return slots;
}
const firstDay = x => Math.floor(x + 1e-9), lastDay = x => Math.max(0, Math.ceil(x - 1e-9) - 1);

export function buildPlan(db, s, today, scope = '') {
  const rows = db.all(`SELECT o.*, p.name customer, u.name designer,
    (SELECT MAX(expected) FROM stock_orders WHERE order_id=o.id AND status='open') material_due,
    (SELECT COUNT(*) FROM stock_orders WHERE order_id=o.id AND status='open') material_open
    FROM orders o JOIN parties p ON p.id=o.customer_id LEFT JOIN users u ON u.id=o.designer_id
    WHERE status IN ('design','printing','finishing') ${scope} ORDER BY due='', due, o.id`);
  const perDay = WORK.map(w => Number(s[`plan_${w}`] || 8)), day = calendar(today, String(s.workdays ?? '1,2,3,4,5,6').split(',').map(Number));
  const timed = rows.filter(o => WORK.slice(WORK.indexOf(o.status)).every(w => o[`h_${w}`] != null));
  // Each branch has its own people and machines, so each is scheduled on its own.
  const slots = new Map([...new Set(timed.map(o => o.branch_id))].flatMap(b => [...schedule(timed.filter(o => o.branch_id === b).map(o => ({ ...o, hours: WORK.map(w => o[`h_${w}`] ?? 0) })), perDay)]));
  return {
    day, untimed: rows.filter(o => !timed.includes(o)),
    jobs: timed.map(o => {
      const list = slots.get(o.id).map(x => ({ stage: x.stage, from: firstDay(x.start), to: Math.max(firstDay(x.start), lastDay(x.end)) }));
      const finish = day(list.at(-1)?.to ?? 0);
      return { ...o, slots: list, finish, late: Boolean(o.due) && finish > o.due };
    }),
  };
}

export const planForm = o => html`<form method="post" action="/orders/${o.id}/plan" class="row">${WORK.map(w => field(t(STAGES[w]), numInput(`h_${w}`, o[`h_${w}`]), t('hours')))}<button class="btn ghost">${t('Save time')}</button></form>`;

export function planRoutes(app, db) {
  const plan = need('plan');
  app.get('/plan', plan, (req, res) => {
    const p = buildPlan(db, req.s, req.today, jobScope(req.user)), days = Array.from({ length: 14 }, (_, i) => p.day(i)), on = String(req.s.workdays ?? '1,2,3,4,5,6').split(',');
    const name = o => html`<a href="/orders/${o.id}">${o.title}</a><br><span class="sub">${n(orderNo(o.id))} · ${o.customer}</span>`;
    res.page(t('Production plan'), html`<h1>${t('Production plan')}</h1>
      <p class="sub">${t('Jobs due first go first. Each stage works on one job at a time.')}</p>
      <p class="legend">${WORK.map(w => html`<span class="c-${w}"><i></i>${t(STAGES[w])}</span>`)}</p>
      ${p.jobs.length ? html`<div class="scroll"><table class="gantt"><thead><tr><th>${t('Job')}</th><th>${t('Due')}</th><th>${t('Planned finish')}</th>${days.map(d => html`<th>${n(d.slice(5))}</th>`)}</tr></thead>
        <tbody>${p.jobs.map(o => html`<tr><td>${name(o)}${o.material_open > 0 && html`<br><span class="late">${t('Waiting for stock')} ${n(o.material_due ?? '')}</span>`}</td><td>${n(o.due)}</td><td class="${o.late ? 'late' : ''}">${n(o.finish)}${o.late && html`<br>${t('Late')}`}</td>
        ${days.map((_, i) => html`<td class="slot">${o.slots.filter(x => x.from <= i && i <= x.to).map(x => html`<i class="c-${x.stage}" title="${t(STAGES[x.stage])}"></i>`)}</td>`)}</tr>`)}</tbody></table></div>` : html`<p class="empty">${t('No planned jobs')}</p>`}
      ${p.untimed.length > 0 && html`<section class="card"><h2>${t('Jobs without a time')}</h2><p class="sub">${t('Enter the hours for each stage to add these jobs to the plan.')}</p>
        ${p.untimed.map(o => html`<div class="untimed"><div>${name(o)} ${badge(o.status)} ${o.due && html`${t('· Due')} ${n(o.due)}`}</div>${planForm(o)}</div>`)}</section>`}
      ${can(req.user, 'orders') && html`<form method="post" action="/plan/settings" class="card"><h2>${t('Working time')}</h2><div class="row">${WORK.map(w => field(t(STAGES[w]), numInput(`plan_${w}`, req.s[`plan_${w}`] || 8, { required: true }), t('hours a day')))}</div>
        <fieldset class="days"><legend>${t('Working days')}</legend>${DAYS.map((d, i) => html`<label><input type="checkbox" name="d${i}" value="1" ${on.includes(String(i)) && html`checked`}> ${t(d)}</label>`)}</fieldset><button class="btn">${t('Save')}</button></form>`}`);
  });
  app.post('/plan/settings', need('orders'), (req, res) => {
    const days = DAYS.map((_, i) => i).filter(i => req.body[`d${i}`]);
    if (!days.length) throw new UserError(t('Choose at least one working day'));
    const hours = WORK.map(w => num(req.body[`plan_${w}`], t(STAGES[w]), { min: 0.5, max: 1000 }));
    db.tx(() => { WORK.forEach((w, i) => db.set(`plan_${w}`, hours[i])); db.set('workdays', days.join(',')); });
    res.redirect('/plan');
  });
  app.post('/orders/:id/plan', plan, (req, res) => {
    if (!db.get(`SELECT 1 FROM orders o WHERE id=? ${jobScope(req.user)}`, req.params.id)) throw new UserError(t('Order not found'), 404);
    db.update('orders', req.params.id, Object.fromEntries(WORK.map(w => [`h_${w}`, num(req.body[`h_${w}`], t(STAGES[w]), { max: 10000, empty: null })])));
    res.redirect(/\/plan$/.test(req.get('referer') ?? '') ? '/plan' : `/orders/${req.params.id}`);
  });
}
