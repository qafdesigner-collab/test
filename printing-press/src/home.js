import { t } from '../public/i18n.js';
import { html, can, jobScope, ownOnly, STAGES } from './util.js';
import { cash, n, orderNo, badge, post, input } from './layout.js';
import { stockOf } from './stock.js';
import { receivables } from './parties.js';
import { quoteStep } from './quotations.js';
import { waitingFor, approvalCard } from './approvals.js';
import { workStep } from './floor.js';
import { dueList, taskCard, leadScope } from './crm.js';

const keys = Object.keys(STAGES);
// The stages a role works on; everyone else allowed to move jobs sees all of them.
const FOCUS = { designer: ['design'], production: ['printing', 'finishing', 'ready'], die: ['finishing'] };

// Without a job card, a person says that a stage is finished.
function stageStep(u, o, go) {
  if (!can(u, 'stage') || (FOCUS[u.role] && !FOCUS[u.role].includes(o.status))) return null;
  if (o.status === 'design' && !o.mockups && can(u, 'mockups')) return { text: t('Add the mockup, then send the job to printing.'), label: t('Add mockup'), href: `${go}#tab-design`, then: { label: t('Skip and send to printing'), post: `${go}/status`, fields: { status: 'printing' } } };
  const to = keys[keys.indexOf(o.status) + 1];
  return { text: { design: t('Is the design finished?'), printing: t('Is the printing finished?'), finishing: t('Is the finishing done?'), ready: t('Has the customer received the job?') }[o.status],
    label: { design: t('Yes, send to printing'), printing: t('Yes, send to finishing'), finishing: t('Yes, ready for delivery'), ready: t('Yes, delivered') }[o.status], post: `${go}/status`, fields: { status: to } };
}
/* The one thing to do next on a job, for this user. Returns null when it is someone else's turn.
   price: what to do about the price (quoteStep), when it is not agreed yet. work: what to do on the job card (workStep), given the step a job without one would show. o needs: status, items (count), mockups (count), invoice (id), unpaid (thousandths). */
export function nextStep(u, o, price, work) {
  const go = `/orders/${o.id}`;
  if (o.status === 'quote') {
    if (!can(u, 'orders')) return null;
    return o.items ? price() : { text: t('What are we printing?'), label: t('Add an item'), href: go, pick: true };
  }
  if (o.changing && can(u, 'orders')) return price();
  const making = ['design', 'printing', 'finishing'].includes(o.status);
  if (making || o.status === 'ready') return making || o.held ? work(stageStep(u, o, go)) : stageStep(u, o, go);
  if (o.status === 'delivered' && can(u, 'billing')) {
    if (!o.invoice) return o.items ? { text: t('The job is delivered but not invoiced.'), label: t('Issue invoice'), post: `${go}/invoice`, confirm: t('Items cannot be changed after the invoice is issued. Continue?') } : null;
    if (o.unpaid > 0) return { text: t('The customer still has to pay.'), label: t('Record a payment'), href: `${go}#tab-money` };
  }
  return null;
}
export const nextButton = (s, cls = 'btn', back) => s.post ? post(s.post, html`${s.label}`, { cls, confirm: s.confirm, fields: { ...s.fields, ...back ? { back } : {} } }) : html`<a class="${cls}" href="${s.href}">${s.label}</a>`;
export const jobFacts = `(SELECT COUNT(*) FROM items WHERE order_id=o.id) items, (SELECT COUNT(*) FROM files f JOIN order_designs x ON x.design_id=f.design_id WHERE x.order_id=o.id) mockups,
  (SELECT id FROM invoices WHERE order_id=o.id AND void_date IS NULL) invoice,
  COALESCE((SELECT total FROM invoices WHERE order_id=o.id AND void_date IS NULL),0) - (SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END),0) FROM payments WHERE order_id=o.id AND voided=0) unpaid`;

export const TILES = [
  ['/orders/new', 'New order', 'orders', 'plus'], ['/leads', 'Leads', 'crm', 'lead'], ['/quotations', 'Quotations', 'prices', 'money'], ['/orders', 'All jobs', '', 'jobs'], ['/floor', 'Shop floor', 'stage', 'floor'], ['/design', 'Design work', 'mockups', 'pen'], ['/plan', 'Production plan', 'plan', 'plan'], ['/customers', 'Customers', 'customers', 'people'], ['/dies', 'Dies', 'viewdies', 'die'],
  ['/stock', 'Stock', 'stock', 'stock'], ['/purchasing', 'Stock orders', 'purchase', 'truck'], ['/expenses', 'Expenses', 'billing', 'money'], ['/sales', 'Sales', 'team', 'chart'], ['/machines', 'Machines', 'plan', 'machine'], ['/reports', 'Reports', 'reports', 'chart'],
];
const PATHS = {
  lead: 'M4 5h16l-6 8v6l-4 2v-8z', plus: 'M12 5v14M5 12h14', jobs: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5', plan: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5', people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-4 3-6 6-6s6 2 6 6M16 5a3 3 0 0 1 0 6M18 14c2 1 3 3 3 6',
  floor: 'M4 20V9l5 3V9l5 3V9l6 4v7zM8 16h2M14 16h2', pen: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4', die: 'M8 3h8v5h5v8h-5v5H8v-5H3V8h5z', stock: 'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9', truck: 'M3 6h11v11H3zM14 10h4l3 3v4h-7zM7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', money: 'M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', chart: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-8', machine: 'M3 17h18v3H3zM5 17V9h14v8M8 9V5h8v4M8 13h8',
};
const icon = k => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[k]}"/></svg>`;

export function homeRoutes(app, db) {
  app.get('/', (req, res) => {
    const u = req.user, scope = jobScope(u), own = ownOnly(u), focus = FOCUS[u.role];
    const all = db.all(`SELECT o.*, p.name customer, d.name designer, ${jobFacts} FROM orders o JOIN parties p ON p.id=o.customer_id LEFT JOIN users d ON d.id=o.designer_id
      WHERE status<>'cancelled' ${scope} AND (status<>'delivered' OR NOT EXISTS(SELECT 1 FROM invoices i WHERE i.order_id=o.id AND void_date IS NULL) OR ${can(u, 'billing') ? 'unpaid>0' : '0'}) ORDER BY due='', due, o.id`);
    const jobs = all.filter(o => keys.includes(o.status) && o.status !== 'delivered');
    const tasks = all.map(o => ({ o, step: nextStep(u, o, () => quoteStep(db, req.s, o, req.today), simple => workStep(db, req, o, simple)) })).filter(x => x.step), late = o => o.due && o.due < req.today && o.status !== 'quote' && o.status !== 'delivered';
    const low = !can(u, 'stock') ? [] : stockOf(db).filter(m => m.active && m.qty <= m.min_qty && m.min_qty > 0), lateCount = jobs.filter(late).length;
    const arriving = can(u, 'purchase') ? db.all(`SELECT s.expected, s.qty, m.name, m.unit FROM stock_orders s JOIN materials m ON m.id=s.material_id WHERE s.status='open' AND s.expected<=? ORDER BY s.expected`, req.today) : [];
    const asked = waitingFor(db, u), follow = can(u, 'crm') ? dueList(db, req, 'mine', req.today) : [], toPrice = can(u, 'crm') && can(u, 'orders') ? db.all(`SELECT * FROM leads l WHERE stage='pricing' ${leadScope(u)} ORDER BY id`) : [];
    const tiles = TILES.filter(x => can(u, x[2])), sales = u.role === 'sales' ? [['/sales', 'My sales', '', 'chart']] : [];
    res.page(t('Home'), html`<div class="head"><h1>${t('Hello, {0}', u.name)}</h1><dl class="facts"><div><dt>${t('Jobs in progress')}</dt><dd>${n(jobs.length)}</dd></div><div class="${lateCount ? 'late' : ''}"><dt>${t('Past due date')}</dt><dd>${n(lateCount)}</dd></div>
      ${can(u, 'billing') && html`<div><dt>${t('Owed by customers')}</dt><dd>${cash(req, receivables(db))}</dd></div>`}</dl></div>
      <nav class="tiles" aria-label="${t('Shortcuts')}">${[...sales, ...tiles].map(([href, l, , i]) => html`<a href="${href}">${icon(i)}<span>${t(l)}</span></a>`)}</nav>
      ${asked.length > 0 && html`<section><h2>${t('Waiting for your approval')} <span class="count">${n(asked.length)}</span></h2>${asked.slice(0, 10).map(a => approvalCard(req, db, a, '/'))}</section>`}
      ${follow.length > 0 && html`<section><h2>${t('Follow-ups for today')} <span class="count">${n(follow.length)}</span></h2>${follow.slice(0, 10).map(a => taskCard(req, a, '/'))}${follow.length > 10 && html`<p><a href="/follow-ups">${t('See all')}</a></p>`}</section>`}
      ${toPrice.length > 0 && html`<section class="card"><h2>${t('Leads waiting for a price')}</h2><ul class="list">${toPrice.map(l => html`<li><a href="/leads/${l.id}">${l.title}</a> <span>${l.name}</span></li>`)}</ul></section>`}
      ${u.role !== 'sales' && html`<section><h2>${t('To do now')} ${tasks.length > 0 && html`<span class="count">${n(tasks.length)}</span>`}</h2>
        ${tasks.slice(0, 15).map(({ o, step }) => html`<article class="todo ${late(o) ? 'is-late' : ''}"><div><a href="/orders/${o.id}"><b>${o.title}</b></a> ${badge(o.status)}<br><span class="sub">${n(orderNo(o.id))} · ${o.customer}${o.due && html` · <span class="${late(o) ? 'late' : ''}">${t('Due')} ${n(o.due)}</span>`}</span></div><div class="do"><span class="sub">${step.text}</span>${nextButton(step, 'btn', step.fields || step.post?.endsWith('/agreed') ? '/' : undefined)}</div></article>`)}
        ${tasks.length > 15 && html`<p><a href="/orders">${t('See all jobs')}</a></p>`}${!tasks.length && html`<p class="empty card">${t('Nothing is waiting for you.')}</p>`}</section>`}
      ${arriving.length > 0 && html`<section class="card"><h2>${t('Stock due to arrive')}</h2><ul class="list">${arriving.map(s => html`<li><a href="/purchasing">${s.name}</a> <span>${n(s.qty)} ${s.unit} · ${n(s.expected)}</span></li>`)}</ul></section>`}
      ${low.length > 0 && html`<section class="card"><h2>${t('Materials running low')}</h2><ul class="list">${low.map(m => html`<li><a href="/stock/${m.id}">${m.name}</a> <span>${t('Remaining')} ${n(m.qty)} ${m.unit}</span></li>`)}</ul></section>`}
      <h2>${t('Where every job is')}</h2><div class="board">${(focus?.length === 1 ? keys.slice(0, 4).filter(k => focus.includes(k)) : keys.slice(0, 4)).map(s => {
        const list = jobs.filter(o => o.status === s);
        return html`<section class="col c-${s}"><h2>${t(STAGES[s])} ${n(list.length)}</h2>${list.map(o => html`<article class="job"><a href="/orders/${o.id}"><b>${o.title}</b><span>${o.customer}</span></a>
          <footer><span>${n(orderNo(o.id))} ${o.due && html`· <span class="${late(o) ? 'late' : ''}">${n(o.due)}</span>`} ${o.designer && !own && html`<br>${o.designer}`}</span></footer></article>`)}${!list.length && html`<p class="empty">${t('No jobs')}</p>`}</section>`;
      })}</div>`);
  });

  app.get('/search', (req, res) => {
    const u = req.user, q = String(req.query.q ?? '').trim(), like = `%${q.replace(/[\\%_]/g, '\\$&')}%`, num = Number(q.replace(/^(D-|CN-|#)/i, '')) || 0, E = "ESCAPE '\\'";
    const groups = !q ? [] : [
      [t('Jobs'), db.all(`SELECT o.id, o.title name, p.name extra, status FROM orders o JOIN parties p ON p.id=o.customer_id WHERE (o.id=? OR title LIKE ? ${E} OR p.name LIKE ? ${E} OR p.phone LIKE ? ${E}) ${jobScope(u)} ${can(u, 'prices') || ownOnly(u) ? '' : "AND status<>'quote'"} ORDER BY o.id DESC LIMIT 20`, num, like, like, like), r => `/orders/${r.id}`, r => html`${n(orderNo(r.id))} · ${r.extra} ${badge(r.status)}`],
      can(u, 'crm') && [t('Leads'), db.all(`SELECT id, title name, name extra FROM leads l WHERE (title LIKE ? ${E} OR name LIKE ? ${E} OR phone LIKE ? ${E}) ${leadScope(u)} ORDER BY id DESC LIMIT 20`, like, like, like), r => `/leads/${r.id}`, r => r.extra],
      can(u, 'customers') && [t('Customers'), db.all(`SELECT id, name, phone FROM parties WHERE kind='customer' AND (name LIKE ? ${E} OR phone LIKE ? ${E} OR id IN (SELECT party_id FROM contacts WHERE name LIKE ? ${E} OR phone LIKE ? ${E})) ORDER BY name LIMIT 20`, like, like, like, like), r => `/customers/${r.id}`, r => n(r.phone)],
      can(u, 'suppliers') && [t('Suppliers'), db.all(`SELECT id, name, services FROM parties WHERE kind='supplier' AND (name LIKE ? ${E} OR phone LIKE ? ${E} OR services LIKE ? ${E}) ORDER BY name LIMIT 20`, like, like, like), r => `/suppliers/${r.id}`, r => r.services],
      can(u, 'prices') && [t('Invoices'), db.all(`SELECT i.id, i.no, p.name FROM invoices i JOIN parties p ON p.id=i.customer_id JOIN orders o ON o.id=i.order_id WHERE i.no=? ${jobScope(u)}`, num).map(r => ({ ...r, name: `${t('Invoice')} ${r.no}`, extra: r.name })), r => `/invoices/${r.id}`, r => r.extra],
      can(u, 'viewdies') && [t('Dies'), db.all(`SELECT id, name, l, w, h FROM dies WHERE id=? OR name LIKE ? ${E} LIMIT 20`, num, like), r => `/dies/${r.id}`, r => n(`D-${String(r.id).padStart(4, '0')} · ${r.l} × ${r.w} × ${r.h}`)],
      can(u, 'stock') && [t('Materials'), db.all(`SELECT id, name, brand FROM materials WHERE name LIKE ? ${E} OR brand LIKE ? ${E} LIMIT 20`, like, like), r => `/stock/${r.id}`, r => r.brand],
      can(u, 'plan') && [t('Machines'), db.all(`SELECT id, name, kind FROM machines WHERE name LIKE ? ${E} LIMIT 20`, like), r => `/machines/${r.id}`, r => t(r.kind)],
    ].filter(g => g && g[1].length);
    res.page(t('Search'), html`<h1>${t('Search')}</h1><form class="filter">${input('q', q, { type: 'search', 'aria-label': t('Search') })}<button class="btn ghost">${t('Search')}</button></form>
      ${groups.map(([title, rows, href, extra]) => html`<section class="card"><h2>${title}</h2><ul class="list">${rows.map(r => html`<li><a href="${href(r)}">${r.name}</a> <span>${extra(r)}</span></li>`)}</ul></section>`)}${q && !groups.length && html`<p class="empty">${t('Nothing found for “{0}”', q)}</p>`}`);
  });
}
