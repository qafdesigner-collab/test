import { t } from '../public/i18n.js';
import { UserError, html, can, roundMills, STAGES } from './util.js';
import { settle } from './settle.js';
import { finalOf } from './profit.js';
import { monthOf, periodSales } from './commission.js';
import { lastDay } from './pay.js';
import { input, table, cash, money, badge, n, orderNo } from './layout.js';

// Sales are invoices before VAT. Commission was fixed when the invoice was issued; a cancelled invoice or a credit note takes both back in its own month.
export function salesOf(db, userId, month) {
  const sum = col => db.get(`SELECT COALESCE(SUM(net),0) net, COALESCE(SUM(commission),0) commission FROM invoices WHERE salesman_id=? AND substr(${col},1,7)=?`, userId, month);
  const a = sum('date'), v = sum('void_date'), c = db.get('SELECT COALESCE(SUM(c.net),0) net, COALESCE(SUM(c.commission),0) commission FROM credit_notes c JOIN invoices i ON i.id=c.invoice_id WHERE i.salesman_id=? AND substr(c.date,1,7)=?', userId, month), b = { net: v.net + c.net, commission: v.commission + c.commission }, jobs = Object.fromEntries(db.all('SELECT status, COUNT(*) c FROM orders WHERE salesman_id=? GROUP BY status', userId).map(r => [r.status, r.c]));
  return { sales: a.net - b.net, commission: a.commission - b.commission, jobs };
}

// Paid by customers in the month, for this person's invoices and before VAT; final results of the month; quotations sent in the month and how many of them were agreed.
function figures(db, s, user, month) {
  const to = lastDay(month), before = new Date(Date.parse(`${month}-01`) - 864e5).toISOString().slice(0, 10), paidTo = day => db.all('SELECT DISTINCT customer_id c FROM invoices WHERE salesman_id=?', user).reduce((a, { c }) => a + settle(db, c, day).invoices.reduce((b, v) => b + (v.salesman_id === user && v.total ? Math.round(v.paid * v.net / v.total) : 0), 0), 0);
  const q = db.get("SELECT COUNT(*) sent, COALESCE(SUM(won),0) won FROM (SELECT q.so_id, MAX(q.accepted_at IS NOT NULL) won FROM quotations q WHERE substr(q.sent_at,1,7)=? AND EXISTS(SELECT 1 FROM orders o WHERE o.so_id=q.so_id AND o.salesman_id=?) GROUP BY q.so_id)", month, user);
  const profit = db.all('SELECT DISTINCT r.order_id id FROM job_results r JOIN orders o ON o.id=r.order_id WHERE o.salesman_id=? AND r.open=0 AND substr(r.at,1,7)=?', user, month).reduce((a, r) => { const f = finalOf(db, r.id); return a + (f && f.at.startsWith(month) ? f.data.profit : 0); }, 0);
  return { paid: roundMills(paidTo(to) - paidTo(before), s.dec), profit, ...q, leads: db.get("SELECT COUNT(*) c FROM leads WHERE salesman_id=? AND so_id IS NULL AND stage NOT IN ('won','lost')", user).c };
}

export function salesRoutes(app, db) {
  app.get('/sales', (req, res) => {
    const boss = can(req.user, 'team');
    if (!boss && req.user.role !== 'sales') throw new UserError(t('You do not have permission for this page'), 403);
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month) ? req.query.month : req.today.slice(0, 7);
    const filter = id => html`<form class="filter">${id && html`<input type="hidden" name="user" value="${id}">`}${input('month', month, { type: 'month', 'aria-label': t('Month') })}<button class="btn ghost">${t('Show')}</button></form>`;
    const waiting = j => (j.design ?? 0) + (j.quote ?? 0), day = month === req.today.slice(0, 7) ? req.today : lastDay(month), of = u => ({ ...u, ...salesOf(db, u.id, month), m: monthOf(db, req.s, u.id, month), more: figures(db, req.s, u.id, month) }), profit = boss && can(req.user, 'reports'), part = (v, goal) => goal > 0 && n(`${Math.round(v / goal * 100)}%`);
    if (boss && !req.query.user) {
      const list = db.all("SELECT * FROM users WHERE role='sales' AND (? IS NULL OR branch_id=?) ORDER BY name", req.user.branch_id ?? null, req.user.branch_id ?? null).map(of);
      return res.page(t('Sales team'), html`<div class="head"><h1>${t('Sales team')}</h1><a class="btn ghost" href="/commission?month=${month}">${t('Commission')}</a></div>${filter()}${table([t('Salesman'), t('Sales before VAT'), t('Target'), t('Target reached'), t('Paid by customers'), ...profit ? [t('Final profit')] : [], t('Commission'), t('Quotations won'), t('Pending'), t('Printing')], list.map(u => html`<tr><td><a href="/sales?user=${u.id}&amp;month=${month}">${u.name}</a></td><td>${money(req, u.sales)}</td><td>${u.m.target.month > 0 && money(req, u.m.target.month)}</td><td>${part(u.sales, u.m.target.month)}</td><td>${money(req, u.more.paid)}</td>${profit && html`<td>${money(req, u.more.profit)}</td>`}<td>${money(req, u.m.total + u.m.old)}</td><td>${u.more.sent > 0 && n(`${u.more.won} / ${u.more.sent}`)}</td><td>${n(waiting(u.jobs))}</td><td>${n(u.jobs.printing ?? 0)}</td></tr>`), t('No salesmen yet. Add them in Settings.'))}`);
    }
    const u = db.get("SELECT * FROM users WHERE id=? AND role='sales' AND (? IS NULL OR branch_id=? OR id=?)", boss ? Number(req.query.user) : req.user.id, req.user.branch_id ?? null, req.user.branch_id ?? null, req.user.id);
    if (!u) throw new UserError(t('Record not found'), 404);
    const s = of(u), goal = s.m.target, long = periodSales(db, u.id, day), bar = (label, v, g) => g > 0 && html`<p class="target">${label}: <progress max="${g}" value="${Math.max(0, Math.min(v, g))}"></progress> ${n(`${Math.round(v / g * 100)}%`)} ${v < g ? html`· ${t('Left to reach the target')} ${cash(req, g - v)}` : `· ${t('Target reached')}`}</p>`, rows = db.all(`SELECT o.*, p.name customer FROM orders o JOIN parties p ON p.id=o.customer_id WHERE o.salesman_id=? AND status NOT IN ('delivered','cancelled') ORDER BY due='', due, o.id`, u.id);
    res.page(t('Sales'), html`<h1>${boss ? u.name : t('My sales')}</h1>${filter(boss && u.id)}
      <dl class="facts"><div><dt>${t('Sales before VAT')}</dt><dd>${cash(req, s.sales)}</dd></div><div><dt>${t('Paid by customers')}</dt><dd>${cash(req, s.more.paid)}</dd></div>${profit && html`<div><dt>${t('Final profit')}</dt><dd>${cash(req, s.more.profit)}</dd></div>`}<div><dt>${t('Commission')}</dt><dd><a href="/commission/${u.id}?month=${month}">${cash(req, s.m.total + s.m.old)}</a></dd></div>${s.more.sent > 0 && html`<div><dt>${t('Quotations won')}</dt><dd>${n(`${s.more.won} / ${s.more.sent}`)}</dd></div>`}<div><dt>${t('Open leads')}</dt><dd>${n(s.more.leads)}</dd></div></dl>
      ${bar(t('Month'), s.sales, goal.month)}${bar(t('Quarter'), long.quarter, goal.quarter)}${bar(t('Year'), long.year, goal.year)}
      <h2>${t('Jobs now')}</h2><dl class="facts"><div><dt>${t('Quotations')}</dt><dd>${n(s.jobs.quote ?? 0)}</dd></div>${Object.entries(STAGES).map(([k, l]) => html`<div><dt>${t(l)}</dt><dd>${n(s.jobs[k] ?? 0)}</dd></div>`)}</dl>
      ${table([t('No.'), t('Job'), t('Customer'), t('Status'), t('Due')], rows.map(o => html`<tr><td>${n(orderNo(o.id))}</td><td><a href="/orders/${o.id}">${o.title}</a></td><td>${o.customer}</td><td>${badge(o.status)}</td><td class="${o.due && o.due < req.today && o.status !== 'quote' ? 'late' : ''}">${n(o.due)}</td></tr>`), t('No jobs'))}
      <p class="sub">${t('A sale counts when its invoice is issued.')}</p>`);
  });
}
