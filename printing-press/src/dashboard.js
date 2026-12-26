import { t, lang } from '../public/i18n.js';
import { UserError, html, can, jobScope, STAGES } from './util.js';
import { cash, n, fmt } from './layout.js';
import { report } from './ledger.js';
import { receivables, owingCustomers } from './parties.js';
import { settle, bucket, BUCKETS } from './settle.js';
import { runReport, viewList } from './reports.js';
import { salesOf } from './sales.js';
import { targetOf } from './commission.js';
import { LEAD_STAGES, leadScope } from './crm.js';
import { stockOf } from './stock.js';
import { expiring } from './staff.js';
import { openRequests } from './attendance.js';
import { plusDays } from './schedule.js';
import { columns, bars } from './charts.js';

/* The numbers of the business on one page. Each part shows only to people who may open the pages behind it, and every number comes from the same records as the reports. */
export const seesDashboard = u => ['reports', 'team', 'plan', 'staff', 'stock', 'crm'].some(c => can(u, c));
const monthName = m => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(lang() === 'ar' ? 'ar-AE-u-nu-latn' : 'en-GB', { month: 'short', timeZone: 'UTC' });
const back = (m, k) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - k); return d.toISOString().slice(0, 7); }, end = m => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);

export function dashboardRoutes(app, db) {
  app.get('/dashboard', (req, res) => {
    const u = req.user, today = req.today, m = today.slice(0, 7), out = [], tiles = [], say = v => `${fmt(v, req.s.dec)} ${req.s.currency}`, tile = (label, value, sub, href, bad) => tiles.push(html`<a class="tile ${bad ? 'late' : ''}" href="${href}"><small>${label}</small><b>${value}</b>${sub && html`<span>${sub}</span>`}</a>`);
    if (!seesDashboard(u)) throw new UserError(t('You do not have permission for this page'), 403);
    const range = { from: plusDays(today, -29), to: today }, scope = jobScope(u);
    if (can(u, 'reports') && !u.branch_id) {
      const list = Array.from({ length: 12 }, (_, i) => back(m, 11 - i)).map(x => ({ m: x, r: report(db, `${x}-01`, end(x)) })), now = list[11].r, before = report(db, `${back(m, 1)}-01`, [end(back(m, 1)), `${back(m, 1)}-${today.slice(8)}`].sort()[0]), used = list.slice(Math.max(0, Math.min(6, list.findIndex(x => x.r.sales || x.r.profit))));
      const ages = [0, 0, 0, 0, 0]; for (const id of owingCustomers(db)) for (const v of settle(db, id).invoices) if (v.open > 0) ages[bucket(v.due, today)] += v.open;
      const late = ages.slice(1).reduce((a, v) => a + v, 0);
      tile(t('Sales this month'), cash(req, now.sales), html`${t('Same days last month')}: ${cash(req, before.sales)}`, '/reports/list/sales'); tile(now.profit < 0 ? t('Loss this month') : t('Profit this month'), cash(req, Math.abs(now.profit)), t('From the books'), '/reports', now.profit < 0); tile(t('Owed by customers'), cash(req, receivables(db)), late > 0 && html`${t('Late')}: ${cash(req, late)}`, '/reports?view=customers');
      out.push(columns(t('Sales and profit by month'), used.map(x => ({ label: monthName(x.m), values: [x.r.sales / 1000, x.r.profit / 1000] })), [t('Sales before VAT'), t('Profit')], v => say(v * 1000)), bars(t('Unpaid invoices by age'), ages.map((value, i) => ({ label: t(BUCKETS[i]), value, href: '/reports?view=customers' })), say));
    } else if (can(u, 'reports')) { const s = runReport(db, req, 'sales', { from: `${m}-01`, to: today }); tile(t('Sales this month'), cash(req, s.total.net), t('Your branch'), '/reports/list/sales'); }
    if (can(u, 'team') || can(u, 'reports') || can(u, 'plan')) {
      const live = db.all(`SELECT status, COUNT(*) c, SUM(due<>'' AND due<?) late FROM orders o WHERE status IN ('design','printing','finishing','ready') ${scope} GROUP BY status`, today), of = k => live.find(x => x.status === k), late = live.reduce((a, x) => a + x.late, 0);
      tile(t('Jobs in progress'), n(live.reduce((a, x) => a + x.c, 0)), late > 0 && html`${t('Late')}: ${n(late)}`, '/orders', late > 0);
      out.push(bars(t('Where the jobs are'), ['design', 'printing', 'finishing', 'ready'].map(k => ({ label: t(STAGES[k]), value: of(k)?.c ?? 0, href: `/orders?status=${k}`, note: of(k)?.late > 0 && html`${t('Late')}: ${of(k).late}` })), v => n(v)));
    }
    if (can(u, 'team')) {
      const people = db.all("SELECT * FROM users WHERE role='sales' AND active=1 AND (? IS NULL OR branch_id=?) ORDER BY name", u.branch_id ?? null, u.branch_id ?? null).map(p => ({ p, sales: salesOf(db, p.id, m).sales, goal: targetOf(db, p.id, today).month }));
      if (people.length) out.push(bars(t('Salesmen this month'), people.sort((a, b) => b.sales - a.sales).map(({ p, sales, goal }) => ({ label: p.name, value: sales, href: `/sales?user=${p.id}`, note: goal > 0 && t('{0}% of the target', Math.round(sales / goal * 100)) })), say));
    }
    if (can(u, 'crm')) {
      const leads = db.all(`SELECT stage, COUNT(*) c, SUM(value) v FROM leads l WHERE stage NOT IN ('won','lost') ${leadScope(u)} GROUP BY stage`);
      out.push(bars(t('Open leads'), ['new', 'contacted', 'pricing', 'quoted'].map(k => { const x = leads.find(l => l.stage === k); return { label: t(LEAD_STAGES[k]), value: x?.c ?? 0, href: '/leads', note: x?.v > 0 && cash(req, x.v) }; }), v => n(v)));
    }
    if (can(u, 'plan')) {
      const work = runReport(db, req, 'production', { ...range, by: 'machine' }), wd = String(req.s.workdays ?? '1,2,3,4,5,6').split(',').map(Number), off = new Set(db.all('SELECT date FROM days_off').map(x => x.date)), days = Array.from({ length: 30 }, (_, i) => plusDays(range.from, i)).filter(d => wd.includes(new Date(d).getUTCDay()) && !off.has(d)).length;
      const machines = db.all('SELECT id, name, hours_day, status FROM machines WHERE active=1 AND hours_day>0 AND (? IS NULL OR branch_id IS NULL OR branch_id=?) ORDER BY id', u.branch_id ?? null, u.branch_id ?? null), minutes = new Map(db.all(`SELECT e.machine_id id, SUM(e.minutes) v FROM step_events e JOIN job_steps s ON s.id=e.step_id JOIN orders o ON o.id=s.order_id WHERE e.date BETWEEN ? AND ? ${scope} GROUP BY e.machine_id`, range.from, range.to).map(x => [x.id, x.v])), q = `from=${range.from}&to=${range.to}`;
      tile(t('Waste in 30 days'), work.total.waste == null ? '–' : n(`${work.total.waste}%`), html`${n(work.total.bad.toLocaleString('en-US'))} ${t('bad sheets or pieces')}`, `/reports/list/production?${q}`);
      if (machines.length) out.push(bars(t('Machine use in the last 30 days'), machines.map(x => ({ label: x.name, value: Math.round((minutes.get(x.id) ?? 0) / 60 / (days * x.hours_day) * 100), href: `/machines/${x.id}`, note: x.status !== 'working' && t('Stopped') })), v => n(`${v}%`), { max: 100, note: t('Recorded working time against the hours each machine can work.') }));
      const steps = db.all(`SELECT COALESCE(d.name,'') name, COUNT(*) c, SUM(o.due<>'' AND o.due<?) late FROM job_steps s JOIN orders o ON o.id=s.order_id LEFT JOIN departments d ON d.id=s.department_id WHERE s.status IN ('todo','running','paused') AND o.route='released' AND o.status IN ('design','printing','finishing') ${scope} GROUP BY d.id ORDER BY c DESC LIMIT 10`, today);
      out.push(bars(t('Steps waiting in each department'), steps.map(x => ({ label: x.name ? t(x.name) : t('Not set'), value: x.c, href: '/floor', note: x.late > 0 && html`${t('Late')}: ${x.late}` })), v => n(v), { empty: t('No steps are waiting') }));
      const why = db.all(`SELECT e.reason name, SUM(e.bad) v FROM step_events e JOIN job_steps s ON s.id=e.step_id JOIN orders o ON o.id=s.order_id WHERE e.bad>0 AND e.date BETWEEN ? AND ? ${scope} GROUP BY e.reason ORDER BY v DESC LIMIT 6`, range.from, range.to);
      if (why.length) out.push(bars(t('Why sheets or pieces were bad'), why.map(x => ({ label: x.name ? t(x.name) : t('Not set'), value: x.v })), v => n(v.toLocaleString('en-US')), { note: t('Last 30 days') }));
    }
    if (can(u, 'stock')) { const all = stockOf(db).filter(x => x.active), low = all.filter(x => x.min_qty > 0 && x.free <= x.min_qty); tile(t('Materials running low'), n(low.length), can(u, 'reports') && html`${t('Value of the stock')}: ${cash(req, all.reduce((a, x) => a + x.value, 0))}`, '/stock', low.length > 0); }
    if (can(u, 'staff')) { const papers = expiring(db, req.s, u, today); tile(t('Documents that run out'), n(papers.length), papers.some(x => x.left < 0) && html`${t('Already over')}: ${n(papers.filter(x => x.left < 0).length)}`, '/staff/documents', papers.some(x => x.left < 0)); }
    if (can(u, 'attendance')) { const a = runReport(db, req, 'attendance', { from: today, to: today }); tile(t('At work today'), n(a.total.present), html`${t('Absent')}: ${n(a.total.absent)} · ${t('On leave')}: ${n(a.total.leave)}`, '/attendance'); tile(t('Requests of staff'), n(openRequests(db, u).length), '', '/requests'); }
    res.page(t('Dashboard'), html`<div class="head"><h1>${t('Dashboard')}</h1><a class="btn ghost" href="/reports/all">${t('All reports')}</a></div><div class="kpis">${tiles}</div>${viewList(db, req, '/dashboard')}<div class="charts">${out}</div>`);
  });
}
