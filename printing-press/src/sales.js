import { t } from '../public/i18n.js';
import { UserError, html, can, STAGES } from './util.js';
import { input, table, cash, money, badge, n, orderNo } from './layout.js';

// Sales are invoices before VAT. Commission was fixed when the invoice was issued; a cancelled invoice or a credit note takes both back in its own month.
export function salesOf(db, userId, month) {
  const sum = col => db.get(`SELECT COALESCE(SUM(net),0) net, COALESCE(SUM(commission),0) commission FROM invoices WHERE salesman_id=? AND substr(${col},1,7)=?`, userId, month);
  const a = sum('date'), v = sum('void_date'), c = db.get('SELECT COALESCE(SUM(c.net),0) net, COALESCE(SUM(c.commission),0) commission FROM credit_notes c JOIN invoices i ON i.id=c.invoice_id WHERE i.salesman_id=? AND substr(c.date,1,7)=?', userId, month), b = { net: v.net + c.net, commission: v.commission + c.commission }, jobs = Object.fromEntries(db.all('SELECT status, COUNT(*) c FROM orders WHERE salesman_id=? GROUP BY status', userId).map(r => [r.status, r.c]));
  return { sales: a.net - b.net, commission: a.commission - b.commission, jobs };
}

export function salesRoutes(app, db) {
  app.get('/sales', (req, res) => {
    const boss = can(req.user, 'team');
    if (!boss && req.user.role !== 'sales') throw new UserError(t('You do not have permission for this page'), 403);
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month) ? req.query.month : req.today.slice(0, 7);
    const filter = id => html`<form class="filter">${id && html`<input type="hidden" name="user" value="${id}">`}${input('month', month, { type: 'month', 'aria-label': t('Month') })}<button class="btn ghost">${t('Show')}</button></form>`;
    const waiting = j => (j.design ?? 0) + (j.quote ?? 0);
    if (boss && !req.query.user) {
      const list = db.all("SELECT * FROM users WHERE role='sales' ORDER BY name").map(u => ({ ...u, ...salesOf(db, u.id, month) }));
      return res.page(t('Sales team'), html`<h1>${t('Sales team')}</h1>${filter()}${table([t('Salesman'), t('Sales before VAT'), t('Target'), t('Target reached'), t('Commission'), t('Pending'), t('Printing')], list.map(u => html`<tr><td><a href="/sales?user=${u.id}&amp;month=${month}">${u.name}</a></td><td>${money(req, u.sales)}</td><td>${money(req, u.target)}</td><td>${u.target > 0 && n(`${Math.round(u.sales / u.target * 100)}%`)}</td><td>${money(req, u.commission)}</td><td>${n(waiting(u.jobs))}</td><td>${n(u.jobs.printing ?? 0)}</td></tr>`), t('No salesmen yet. Add them in Settings.'))}`);
    }
    const u = db.get("SELECT * FROM users WHERE id=? AND role='sales'", boss ? Number(req.query.user) : req.user.id);
    if (!u) throw new UserError(t('Record not found'), 404);
    const s = salesOf(db, u.id, month), rows = db.all(`SELECT o.*, p.name customer FROM orders o JOIN parties p ON p.id=o.customer_id WHERE o.salesman_id=? AND status NOT IN ('delivered','cancelled') ORDER BY due='', due, o.id`, u.id);
    res.page(t('Sales'), html`<h1>${boss ? u.name : t('My sales')}</h1>${filter(boss && u.id)}
      <dl class="facts"><div><dt>${t('Sales before VAT')}</dt><dd>${cash(req, s.sales)}</dd></div><div><dt>${t('Commission')} ${n(`${u.commission}%`)}</dt><dd>${cash(req, s.commission)}</dd></div><div><dt>${t('Target')}</dt><dd>${cash(req, u.target)}</dd></div></dl>
      ${u.target > 0 && html`<p class="target"><progress max="${u.target}" value="${Math.max(0, Math.min(s.sales, u.target))}"></progress> ${n(`${Math.round(s.sales / u.target * 100)}%`)} ${s.sales < u.target ? html`· ${t('Left to reach the target')} ${cash(req, u.target - s.sales)}` : t('Target reached')}</p>`}
      <h2>${t('Jobs now')}</h2><dl class="facts"><div><dt>${t('Quotations')}</dt><dd>${n(s.jobs.quote ?? 0)}</dd></div>${Object.entries(STAGES).map(([k, l]) => html`<div><dt>${t(l)}</dt><dd>${n(s.jobs[k] ?? 0)}</dd></div>`)}</dl>
      ${table([t('No.'), t('Job'), t('Customer'), t('Status'), t('Due')], rows.map(o => html`<tr><td>${n(orderNo(o.id))}</td><td><a href="/orders/${o.id}">${o.title}</a></td><td>${o.customer}</td><td>${badge(o.status)}</td><td class="${o.due && o.due < req.today && o.status !== 'quote' ? 'late' : ''}">${n(o.due)}</td></tr>`), t('No jobs'))}
      <p class="sub">${t('A sale counts when its invoice is issued.')}</p>`);
  });
}
