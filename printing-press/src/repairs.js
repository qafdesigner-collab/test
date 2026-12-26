import { t } from '../public/i18n.js';
import { UserError, html, str, num, date, oneOf, toMills, can } from './util.js';
import { need } from './auth.js';
import { field, input, numInput, select, table, money, n } from './layout.js';
import { pauseStep, stepsOf } from './work.js';
import { mins } from './floor.js';
import { plusDays } from './schedule.js';

/* Breakdowns and planned maintenance. An open breakdown marks the machine as not working, and the plan leaves those days empty. */
export const STOPS = { broken: 'Not working', service: 'Planned maintenance' };
export function repairRoutes(app, db) {
  const boss = need('release'), sees = u => can(u, 'plan') || can(u, 'stage');
  app.get('/repairs', (req, res) => {
    if (!sees(req.user)) throw new UserError(t('You do not have permission for this page'), 403);
    const manage = can(req.user, 'release'), prices = can(req.user, 'prices'), branch = req.user.branch_id, machines = db.all('SELECT * FROM machines WHERE active=1 AND (? IS NULL OR branch_id IS NULL OR branch_id=?) ORDER BY name', branch ?? null, branch ?? null), ids = new Set(machines.map(m => m.id));
    const all = db.all('SELECT s.*, m.name, u.name who FROM machine_stops s JOIN machines m ON m.id=s.machine_id JOIN users u ON u.id=s.user_id ORDER BY s.starts DESC, s.id DESC').filter(x => ids.has(x.machine_id)), open = all.filter(x => !x.done_at), from = plusDays(req.today, -29);
    const work = new Map(db.all('SELECT machine_id, SUM(minutes) m FROM step_events WHERE date>=? AND machine_id IS NOT NULL GROUP BY machine_id', from).map(x => [x.machine_id, x.m])), done = new Map(db.all("SELECT machine_id, SUM(plan_min) p, SUM(worked) w FROM job_steps WHERE status='done' AND plan_min IS NOT NULL AND machine_id IS NOT NULL AND EXISTS(SELECT 1 FROM step_events e WHERE e.step_id=job_steps.id AND e.kind='done' AND e.date>=?) GROUP BY machine_id", from).map(x => [x.machine_id, x]));
    const days = Array.from({ length: 30 }, (_, i) => plusDays(from, i)), wd = String(req.s.workdays ?? '1,2,3,4,5,6').split(',').map(Number), off = new Set(db.all('SELECT date FROM days_off').map(x => x.date)), working = days.filter(d => wd.includes(new Date(d).getUTCDay()) && !off.has(d));
    const down = m => days.filter(d => all.some(s => s.machine_id === m.id && s.starts <= d && d <= (s.done_at?.slice(0, 10) ?? req.today))).length;
    const row = x => html`<article class="todo"><div><b>${x.name}</b> <span class="badge ${x.kind === 'broken' ? 'w-bad' : ''}">${t(STOPS[x.kind])}</span><br>${x.reason}<br><span class="sub">${n(x.starts)} → ${x.till ? n(x.till) : t('no end date yet')} · ${x.who}</span></div>
      ${manage && html`<details><summary class="btn small">${t('Update')}</summary><form method="post" action="/repairs/${x.id}" class="row">${field(t('Until'), input('till', x.till, { type: 'date' }))}${field(t('Parts used'), input('parts', x.parts))}${prices && field(t('Cost'), numInput('cost', x.cost / 1000 || ''), req.s.currency)}<button class="btn ghost">${t('Save')}</button><button class="btn" name="done" value="1">${t('Finished, the machine works')}</button></form></details>`}</article>`;
    res.page(t('Repairs'), html`<h1>${t('Repairs and maintenance')}</h1>${open.map(row)}${!open.length && html`<p class="empty card">${t('All machines are working.')}</p>`}
      <form method="post" action="/repairs" class="card" id="add"><h2>${t('Report a machine')}</h2><div class="grid">${field(t('Machine'), select('machine_id', machines.map(m => [m.id, m.name]), req.query.machine))}${manage && field(t('What it is'), select('kind', Object.entries(STOPS).map(([k, l]) => [k, t(l)])))}${manage && field(t('From'), input('starts', req.today, { type: 'date', required: true }))}${field(t('Until, if known'), input('till', '', { type: 'date' }))}${field(t('What is wrong, or what will be done'), input('reason', '', { required: true }))}</div><button class="btn">${t('Save')}</button></form>
      <section class="card"><h2>${t('Machines in the last 30 days')}</h2>${table([t('Machine'), t('Hours worked'), t('Hours available'), t('Used'), t('Days stopped'), t('Planned time of finished steps'), t('Time they took')], machines.map(m => { const w = (work.get(m.id) ?? 0) / 60, has = m.hours_day == null ? null : working.length * m.hours_day, d = done.get(m.id); return html`<tr><td><a href="/machines/${m.id}">${m.name}</a></td><td>${n(Math.round(w * 10) / 10)}</td><td>${has == null ? '–' : n(has)}</td><td>${has ? n(`${Math.round(w / has * 100)}%`) : '–'}</td><td>${n(down(m))}</td><td>${d ? mins(d.p) : '–'}</td><td class="${d && d.w > d.p ? 'late' : ''}">${d ? mins(d.w) : '–'}</td></tr>`; }), t('No machines yet'))}<p class="sub">${t('Hours come from the clocks on the job cards. Available hours need “Working hours a day” on the machine.')}</p></section>
      ${all.length > open.length && html`<details class="card"><summary>${t('Finished repairs')}</summary>${table([t('Machine'), t('What it is'), t('Reason'), t('From'), t('Finished'), t('Parts used'), ...prices ? [t('Cost')] : []], all.filter(x => x.done_at).slice(0, 100).map(x => html`<tr><td>${x.name}</td><td>${t(STOPS[x.kind])}</td><td>${x.reason}</td><td>${n(x.starts)}</td><td>${n(x.done_at)}</td><td>${x.parts}</td>${prices && html`<td>${money(req, x.cost)}</td>`}</tr>`), '')}</details>`}`);
  });
  const until = (v, starts) => { const d = date(v, t('Until'), { required: false }); if (d && d < starts) throw new UserError(t('The end is before the start')); return d; };
  app.post('/repairs', need('stage'), (req, res) => {
    db.tx(() => {
      const b = req.body, manage = can(req.user, 'release'), m = db.get('SELECT * FROM machines WHERE id=? AND active=1 AND (? IS NULL OR branch_id IS NULL OR branch_id=?)', Number(b.machine_id), req.user.branch_id ?? null, req.user.branch_id ?? null) ?? (() => { throw new UserError(t('Record not found'), 404); })();
      const kind = manage ? oneOf(b.kind, Object.keys(STOPS), t('What it is')) : 'broken', starts = manage ? date(b.starts, t('From')) : req.today, reason = str(b.reason, t('Reason'), { max: 300 });
      db.insert('machine_stops', { machine_id: m.id, kind, starts, till: until(b.till, starts), reason, user_id: req.user.id, at: req.now });
      if (kind === 'broken' && starts <= req.today) {
        db.update('machines', m.id, { status: 'broken' });
        for (const s of db.all("SELECT * FROM job_steps WHERE machine_id=? AND status='running'", m.id)) pauseStep(db, req, stepsOf(db, s.order_id).find(x => x.id === s.id), `${m.name}: ${reason}`);
      }
    });
    res.redirect('/repairs');
  });
  app.post('/repairs/:id', boss, (req, res) => {
    db.tx(() => {
      const x = db.get('SELECT s.*, m.branch_id FROM machine_stops s JOIN machines m ON m.id=s.machine_id WHERE s.id=?', req.params.id);
      if (!x || (req.user.branch_id && x.branch_id && x.branch_id !== req.user.branch_id)) throw new UserError(t('Record not found'), 404);
      if (x.done_at) return;
      const row = { till: until(req.body.till, x.starts), parts: str(req.body.parts, t('Parts used'), { required: false, max: 500 }) }; if (can(req.user, 'prices')) row.cost = toMills(num(req.body.cost, t('Cost'), { empty: 0 }), req.s.dec);
      if (req.body.done) row.done_at = req.now;
      db.update('machine_stops', x.id, row);
      if (req.body.done && !db.get("SELECT 1 FROM machine_stops WHERE machine_id=? AND done_at IS NULL AND kind='broken' AND starts<=?", x.machine_id, req.today)) db.update('machines', x.machine_id, { status: 'working' });
    });
    res.redirect('/repairs');
  });
}
