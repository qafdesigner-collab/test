import { t } from '../public/i18n.js';
import { html, num, str, date, can, jobScope, UserError, STAGES } from './util.js';
import { need } from './auth.js';
import { field, input, numInput, post, badge, n, orderNo } from './layout.js';
import { jobSchedule, plusDays } from './schedule.js';
import { gapList } from './floor.js';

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
    WHERE status IN ('design','printing','finishing') AND o.route<>'released' ${scope} ORDER BY due='', due, o.id`);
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
    const p = buildPlan(db, req.s, req.today, jobScope(req.user)), days = Array.from({ length: 14 }, (_, i) => p.day(i)), open = String(req.s.workdays ?? '1,2,3,4,5,6').split(',');
    const name = o => html`<a href="/orders/${o.id}">${o.title}</a><br><span class="sub">${n(orderNo(o.id))} · ${o.customer}</span>`;
    const mine = new Set(db.all(`SELECT id FROM orders o WHERE route='released' ${jobScope(req.user)}`).map(o => o.id)), s = jobSchedule(db, req.s, req.today), cards = s.jobs.filter(o => mine.has(o.id)), byMachine = req.query.by === 'machine', cal = [];
    for (let k = 0; cal.length < 14 && k < 90; k++) { const d = plusDays(req.today, k); if (s.works(d)) cal.push(d); }
    // A slot covers the days from its start to its end, closed days between them included.
    const on = (x, i) => x.from !== null && x.from <= (i === 13 ? cal[i] : plusDays(cal[i + 1], -1)) && (x.to === null || x.to >= cal[i]);
    const dayHead = html`${cal.map(d => html`<th>${n(d.slice(5))}</th>`)}`, bar = (x, inside) => html`<i class="c-${x.step.stage} x-${x.step.status}" title="${t(x.step.name)} · ${inside}">${inside}</i>`;
    const lanes = [...new Map(s.slots.filter(x => x.name && x.lanes.length && mine.has(x.order.id)).map(x => [x.lanes[0], x.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
    const boss = can(req.user, 'release');
    const cardPlan = cards.length > 0 && html`<nav class="pills" aria-label="${t('Show')}"><a href="/plan" ${!byMachine && html`aria-current="page"`}>${t('By job')}</a><a href="/plan?by=machine" ${byMachine && html`aria-current="page"`}>${t('By machine')}</a></nav>
      ${byMachine ? html`<div class="scroll"><table class="gantt"><thead><tr><th>${t('Machine or department')}</th>${dayHead}</tr></thead><tbody>${lanes.map(([key, name]) => html`<tr><td><b>${name}</b></td>${cal.map((_, i) => html`<td class="slot">${s.slots.filter(x => mine.has(x.order.id) && x.lanes[0] === key && on(x, i)).map(x => html`<a href="/orders/${x.order.id}#tab-production" title="${x.order.title} · ${t(x.step.name)}">${bar(x, orderNo(x.order.id))}</a>`)}</td>`)}</tr>`)}</tbody></table></div>`
      : html`<div class="scroll"><table class="gantt"><thead><tr><th>${t('Job')}</th><th>${t('Due')}</th><th>${t('Planned finish')}</th>${dayHead}</tr></thead><tbody>${cards.map(o => html`<tr><td><a href="/orders/${o.id}#tab-production">${o.title}</a>${o.urgent === 1 && html` <b class="late">${t('Urgent')}</b>`}<br><span class="sub">${n(orderNo(o.id))} · ${o.customer}</span>${gapList(o)}${boss && html`<div>${post(`/orders/${o.id}/urgent`, o.urgent ? t('Not urgent any more') : t('Mark as urgent'), { fields: { back: '/plan' } })}</div>`}</td><td>${n(o.due)}</td>
        <td class="${o.late ? 'late' : ''}">${o.finish ? o.gaps.length ? t('not before {0}', o.finish) : n(o.finish) : t('no date possible')}${o.late && html`<br>${t('Late')}`}</td>${cal.map((_, i) => html`<td class="slot">${o.slots.filter(x => on(x, i)).map(x => html`<a href="/work/${x.step.id}">${bar(x, x.step.plan_min == null && !x.step.supplier_id ? '?' : '')}</a>`)}</td>`)}</tr>`)}</tbody></table></div>`}`;
    const off = db.all('SELECT * FROM days_off WHERE date>=? ORDER BY date', req.today);
    res.page(t('Production plan'), html`<h1>${t('Production plan')}</h1>
      <p class="sub">${t('Urgent jobs go first, then the jobs due first. Each machine works on one job at a time.')}</p>${cardPlan}${cards.length > 0 && html`<h2>${t('Jobs without a job card')}</h2><p class="sub">${t('These are planned by stage and on their own. They do not take machine time from the plan above.')}</p>`}
      <p class="legend">${WORK.map(w => html`<span class="c-${w}"><i></i>${t(STAGES[w])}</span>`)}</p>
      ${p.jobs.length ? html`<div class="scroll"><table class="gantt"><thead><tr><th>${t('Job')}</th><th>${t('Due')}</th><th>${t('Planned finish')}</th>${days.map(d => html`<th>${n(d.slice(5))}</th>`)}</tr></thead>
        <tbody>${p.jobs.map(o => html`<tr><td>${name(o)}${o.material_open > 0 && html`<br><span class="late">${t('Waiting for stock')} ${n(o.material_due ?? '')}</span>`}</td><td>${n(o.due)}</td><td class="${o.late ? 'late' : ''}">${n(o.finish)}${o.late && html`<br>${t('Late')}`}</td>
        ${days.map((_, i) => html`<td class="slot">${o.slots.filter(x => x.from <= i && i <= x.to).map(x => html`<i class="c-${x.stage}" title="${t(STAGES[x.stage])}"></i>`)}</td>`)}</tr>`)}</tbody></table></div>` : html`<p class="empty">${t('No planned jobs')}</p>`}
      ${p.untimed.length > 0 && html`<section class="card"><h2>${t('Jobs without a time')}</h2><p class="sub">${t('Enter the hours for each stage to add these jobs to the plan.')}</p>
        ${p.untimed.map(o => html`<div class="untimed"><div>${name(o)} ${badge(o.status)} ${o.due && html`${t('· Due')} ${n(o.due)}`}</div>${o.route === 'draft' ? html`<p>${t('The job card is not released yet')} ${can(req.user, 'release') && html`<a class="btn small ghost" href="/orders/${o.id}/route">${t('Check the job card')}</a>`}</p>` : planForm(o)}</div>`)}</section>`}
      ${can(req.user, 'orders') && html`<form method="post" action="/plan/settings" class="card"><h2>${t('Working time')}</h2><div class="row">${WORK.map(w => field(t(STAGES[w]), numInput(`plan_${w}`, req.s[`plan_${w}`] || 8, { required: true }), t('hours a day')))}</div>
        <fieldset class="days"><legend>${t('Working days')}</legend>${DAYS.map((d, i) => html`<label><input type="checkbox" name="d${i}" value="1" ${open.includes(String(i)) && html`checked`}> ${t(d)}</label>`)}</fieldset><button class="btn">${t('Save')}</button></form>
        <section class="card"><h2>${t('Holidays and closed days')}</h2>${off.length > 0 && html`<ul class="list">${off.map(d => html`<li>${n(d.date)} ${d.name} ${post(`/plan/days/${d.id}/delete`, t('Delete'))}</li>`)}</ul>`}<form method="post" action="/plan/days" class="row">${field(t('Date'), input('date', '', { type: 'date', required: true }))}${field(t('Name'), input('name', '', { required: true }))}<button class="btn ghost">${t('Add')}</button></form></section>`}`);
  });
  app.post('/plan/settings', need('orders'), (req, res) => {
    const days = DAYS.map((_, i) => i).filter(i => req.body[`d${i}`]);
    if (!days.length) throw new UserError(t('Choose at least one working day'));
    const hours = WORK.map(w => num(req.body[`plan_${w}`], t(STAGES[w]), { min: 0.5, max: 1000 }));
    db.tx(() => { WORK.forEach((w, i) => db.set(`plan_${w}`, hours[i])); db.set('workdays', days.join(',')); });
    res.redirect('/plan');
  });
  app.post('/plan/days', need('orders'), (req, res) => {
    const day = date(req.body.date, t('Date')), name = str(req.body.name, t('Name'), { max: 80 });
    if (!db.get('SELECT 1 FROM days_off WHERE date=?', day)) db.insert('days_off', { date: day, name });
    res.redirect('/plan');
  });
  app.post('/plan/days/:id/delete', need('orders'), (req, res) => { if (db.get('SELECT 1 FROM days_off WHERE id=?', req.params.id)) db.remove('days_off', Number(req.params.id)); res.redirect('/plan'); });
  app.post('/orders/:id/plan', plan, (req, res) => {
    if (!db.get(`SELECT 1 FROM orders o WHERE id=? ${jobScope(req.user)}`, req.params.id)) throw new UserError(t('Order not found'), 404);
    db.update('orders', req.params.id, Object.fromEntries(WORK.map(w => [`h_${w}`, num(req.body[`h_${w}`], t(STAGES[w]), { max: 10000, empty: null })])));
    res.redirect(/\/plan$/.test(req.get('referer') ?? '') ? '/plan' : `/orders/${req.params.id}`);
  });
}
