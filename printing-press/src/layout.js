import { t, lang, LANGS } from '../public/i18n.js';
import { html, raw, can, STATUS } from './util.js';

const NAV = [
  ['', [['/', 'Home'], ['/dashboard', 'Dashboard', u => ['reports', 'team', 'plan', 'staff', 'stock', 'crm'].some(c => can(u, c))], ['/notices', 'Alerts', () => true], ['/me', 'My work', u => Boolean(u.employee_id)]]],
  ['Sales', [['/leads', 'Leads', 'crm'], ['/follow-ups', 'Follow-ups', 'crm'], ['/my-customers', 'My customers', u => u.role === 'sales'], ['/quotations', 'Quotations', u => can(u, 'prices') || u.role === 'sales'], ['/orders', 'Jobs and orders', u => !['driver', 'hr'].includes(u.role)], ['/customers', 'Customers', 'customers'], ['/inbox', 'Messages', u => can(u, 'customers') || can(u, 'crm')], ['/approvals', 'Approvals', u => u.role !== 'driver'], ['/sales', 'Sales', u => u.role === 'sales' || can(u, 'team')]]],
  ['Production', [['/floor', 'Shop floor', u => can(u, 'stage') || can(u, 'quality')], ['/design', 'Design work', 'mockups'], ['/plan', 'Production plan', 'plan'], ['/outwork', 'Outside work', u => can(u, 'outwork') || can(u, 'purchase') || can(u, 'store')], ['/deliveries', 'Deliveries', 'deliver'], ['/complaints', 'Complaints and returns', u => can(u, 'orders') || can(u, 'quality')], ['/dies', 'Dies and tooling', 'viewdies'], ['/machines', 'Machines', 'plan'], ['/repairs', 'Repairs', u => can(u, 'plan') || can(u, 'stage')], ['/templates', 'Product templates', 'technical'], ['/workflows', 'Workflows', 'release'], ['/checklists', 'Quality checklists', 'release']]],
  ['Stock and buying', [['/stock', 'Stock', 'stock'], ['/offcuts', 'Leftovers', 'stock'], ['/places', 'Places in the store', 'store'], ['/stock/prices', 'Price list', 'rates'], ['/purchasing', 'Purchase orders', u => can(u, 'purchase') || can(u, 'store')], ['/offers', 'Compare suppliers', 'purchase'], ['/supplier-report', 'How suppliers perform', 'purchase'], ['/suppliers', 'Suppliers', 'suppliers']]],
  ['Money', [['/invoices', 'Invoices', 'billing'], ['/payments', 'Payments', 'billing'], ['/expenses', 'Expenses', 'billing'], ['/books', 'Accounts', 'books'], ['/job-profit', 'Profit by job', 'reports'], ['/einvoices', 'E-invoicing', 'billing'], ['/rates', 'Rates', 'rates'], ['/reports', 'Reports', 'reports']]],
  ['Staff', [['/staff', 'Staff', 'staff'], ['/staff/documents', 'Documents that run out', 'staff'], ['/attendance', 'Attendance', 'attendance'], ['/requests', 'Leave and overtime', 'attendance'], ['/shifts', 'Shifts and leave', 'attendance'], ['/commission', 'Commission', u => can(u, 'payroll') || can(u, 'team')], ['/payroll', 'Payroll', u => can(u, 'payroll') && !u.branch_id]]],
  ['Management', [['/reports/all', 'All reports', u => ['reports', 'team', 'plan', 'stock', 'purchase', 'attendance', 'quality', 'crm'].some(c => can(u, c))], ['/outbox', 'Sent messages', u => can(u, 'customers') || can(u, 'billing')], ['/departments', 'Departments', 'masters'], ['/operations', 'Operations', 'rates'], ['/branches', 'Branches', 'settings'], ['/audit', 'Change log', 'audit'], ['/permissions', 'Permissions', 'settings'], ['/approval-rules', 'Approval rules', 'settings'], ['/messages/settings', 'Automatic messages', 'settings'], ['/api-keys', 'Connections', 'settings'], ['/settings', 'Settings', 'settings']]],
];
// What a customer sees after signing in. Prices only for logins that may see them.
const PORTAL = [['/portal', 'Home'], ['/portal/jobs', 'Your jobs'], ['/portal/quotations', 'Quotations', 1], ['/portal/invoices', 'Invoices', 1], ['/portal/ask', 'Ask for a price'], ['/portal/messages', 'Messages']];
const CREATE = [['/staff#add', 'New staff member', 'staff'], ['/orders/new', 'New order', 'orders'], ['/leads#add', 'New lead', 'crm'], ['/customers#add', 'New customer', 'customers'], ['/purchasing#add', 'Order stock', 'purchase'], ['/payments/new', 'Record a payment', 'billing'], ['/expenses#add', 'New expense', 'billing'], ['/dies#add', 'New die', 'dies'], ['/stock#add', 'New material', 'masters'], ['/machines#add', 'New machine', 'masters'], ['/suppliers#add', 'New supplier', 'suppliers']];
export const NAV_LABELS = [...PORTAL.map(x => x[1]), ...NAV.flatMap(([g, l]) => [g, ...l.map(x => x[1])]), ...CREATE.map(x => x[1])].filter(Boolean);
const allowed = (u, cap) => typeof cap === 'function' ? cap(u) : can(u, cap);

export const fmt = (mills, dec = 2) => (mills / 1000 || 0).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
export const n = v => html`<bdi dir="ltr" class="num">${typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 3 }) : v}</bdi>`;
export const money = (req, mills) => html`<bdi dir="ltr" class="num">${fmt(mills, req.s.dec)}</bdi>`;
export const cash = (req, mills) => html`<span class="cash">${money(req, mills)} <small>${req.s.currency}</small></span>`;
export const badge = s => html`<span class="badge s-${s}">${t(STATUS[s])}</span>`;
export const totalsBox = (req, sum, rate, extra) => html`<dl class="totals"><div><dt>${t('Subtotal')}</dt><dd>${money(req, sum.sub)}</dd></div>
    ${sum.discount > 0 && html`<div><dt>${t('Discount')}</dt><dd>${money(req, -sum.discount)}</dd></div>`}
    ${rate > 0 && html`<div><dt>${t('VAT')} ${n(rate + '%')}</dt><dd>${money(req, sum.vat)}</dd></div>`}
    <div class="grand"><dt>${t('Total')}</dt><dd>${cash(req, sum.total)}</dd></div>${extra}</dl>`;
export const orderNo = id => String(id).padStart(4, '0');

const mark = raw('<svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2"><circle cx="16" cy="16" r="9"/><path d="M16 1v30M1 16h30"/></g><circle cx="16" cy="16" r="3.5" fill="currentColor"/></svg>');

const themeOf = req => /(?:^|; )theme=dark/.test(req.get('cookie') || '') ? 'dark' : 'light';
const backTo = req => encodeURIComponent(req.method === 'GET' ? req.originalUrl : '/');
const switcher = req => {
  const to = lang() === 'ar' ? 'en' : 'ar';
  return html`<a class="lang" lang="${to}" href="/lang/${to}?back=${backTo(req)}">${LANGS[to]}</a>`;
};
const themer = req => { const dark = themeOf(req) === 'dark'; return html`<a class="theme" href="/theme/${dark ? 'light' : 'dark'}?back=${backTo(req)}">${dark ? t('Light') : t('Dark')}</a>`; };

export function layout(req, title, body, { print = false } = {}) {
  const u = req.user?.role && req.user, path = req.path, nav = u && !print, staff = nav && u.role !== 'customer';
  const at = href => href === '/' ? path === '/' : path === href || (href === '/orders' && path.startsWith('/sales-orders/')) || (href === '/portal/ask' && path.startsWith('/portal/requests')) || (href === '/portal/invoices' && path.startsWith('/portal/statement')) || (path.startsWith(`${href}/`) && !(href === '/stock' && path === '/stock/prices') && !(href === '/staff' && path === '/staff/documents') && href !== '/portal' && !(href === '/reports' && path.startsWith('/reports/')));
  const groups = staff ? NAV.map(([g, l]) => [g, l.filter(x => allowed(u, x[2]))]).filter(([, l]) => l.length) : nav ? [['', PORTAL.filter(x => !x[2] || u.money)]] : [];
  const here = groups.flatMap(([g, l]) => l.filter(x => at(x[0])).map(x => [g, ...x]))[0], create = staff ? CREATE.filter(x => can(u, x[2])) : [];
  const link = ([h, l]) => html`<a href="${h}" ${at(h) && raw('aria-current="page"')}>${t(l)}</a>`;
  return html`<!doctype html><html lang="${lang()}" dir="${lang() === 'ar' ? 'rtl' : 'ltr'}" data-theme="${print ? 'light' : themeOf(req)}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · ${req.s.name || t('Printing press system')}</title>
<link rel="stylesheet" href="/static/style.css"><script type="module" src="/static/app.js"></script></head>
<body class="${print ? 'sheet' : nav ? 'app' : 'gate'}">
${nav && html`<header class="side"><a class="brand" href="/">${mark}<b>${req.s.name}</b></a>${html`<button class="btn small menu" type="button" data-menu aria-expanded="false">${t('Menu')}</button>`}
<nav>${groups.map(([g, l]) => g ? html`<details open data-group="${g}"><summary>${t(g)}</summary>${l.map(link)}</details>` : l.map(link))}</nav>
<div class="me">${switcher(req)}${themer(req)}<a href="/password">${u.name}</a><form method="post" action="/logout"><button class="link">${t('Sign out')}</button></form></div></header>`}
<main>${req.s.demo === '1' && html`<p class="demo">${t('Demo data. Nothing here is real.')}</p>`}${staff && html`<div class="top"><form action="/search" role="search">${input('q', '', { type: 'search', placeholder: t('Search jobs, customers, dies, stock'), 'aria-label': t('Search') })}</form><a class="bell ${u.news > 0 ? 'on' : ''}" href="/notices" aria-label="${t('Alerts')}: ${u.news}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4"/></svg>${u.news > 0 && html`<b>${n(Math.min(u.news, 99))}</b>`}</a>${create.length > 0 && html`<details class="new"><summary class="btn">${t('+ New')}</summary><div>${create.map(([h, l]) => html`<a href="${h}">${t(l)}</a>`)}</div></details>`}</div>
${staff && here && here[1] !== '/' && html`<nav class="crumbs" aria-label="${t('You are here')}"><a href="/">${t('Home')}</a>${path !== here[1] ? html` › <a href="${here[1]}">${t(here[2])}</a> › ${title}` : html` › ${t(here[2])}`}</nav>`}`}${!nav && !print && html`<div class="brand">${mark}<b>${req.s.name || t('Printing press system')}</b>${switcher(req)}</div>`}${body}</main></body></html>`;
}

// Sections marked data-tab become tabs in the browser; without JavaScript the page simply shows them all.
export const tabs = list => html`<div class="tabs" role="tablist" hidden>${list.map(([k, l]) => html`<button type="button" role="tab" data-for="${k}">${l}</button>`)}</div>`;

// ---- form helpers ----
export const options = map => Object.entries(map).map(([k, label]) => [k, t(label)]);
export const field = (label, control, hint) => html`<label class="field"><span>${label}${hint && html` <small>${hint}</small>`}</span>${control}</label>`;
export const input = (name, value = '', a = {}) => html`<input name="${name}" value="${value ?? ''}" ${Object.entries(a).map(([k, v]) => v === true ? html` ${k}` : v !== false && v != null && html` ${k}="${v}"`)}>`;
export const numInput = (name, value = '', a = {}) => input(name, value, { inputmode: 'decimal', autocomplete: 'off', dir: 'ltr', ...a });
export const select = (name, options, value, a = {}) => html`<select name="${name}" ${a.required && raw('required')}>${options.map(([v, l, data]) =>
  html`<option value="${v}" ${String(v) === String(value ?? '') && raw('selected')} ${data != null && html`data-price="${data}"`}>${l}</option>`)}</select>`;
export const area = (name, value = '') => html`<textarea name="${name}" rows="2">${value}</textarea>`;
export const table = (head, rows, empty) => rows.length
  ? html`<div class="scroll"><table><thead><tr>${head.map(h => html`<th>${h}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`
  : html`<p class="empty">${empty}</p>`;
export const post = (action, label, { cls = 'link', confirm, fields = {} } = {}) => html`<form method="post" action="${action}" class="inline" ${confirm && html`data-confirm="${confirm}"`}>${
  Object.entries(fields).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}<button class="${cls}">${label}</button></form>`;
