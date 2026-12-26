import { t, lang, LANGS } from '../public/i18n.js';
import { html, raw, can, STATUS } from './util.js';

const NAV = [
  ['/', 'Dashboard'], ['/sales', 'Sales', u => u.role === 'sales' || can(u, 'team')], ['/orders', 'Orders'], ['/plan', 'Production plan', 'plan'],
  ['/customers', 'Customers', 'customers'], ['/dies', 'Dies', 'viewdies'], ['/stock', 'Stock', 'stock'], ['/purchasing', 'Stock orders', 'purchase'],
  ['/suppliers', 'Suppliers', 'billing'], ['/expenses', 'Expenses', 'billing'], ['/einvoices', 'E-invoicing', 'billing'],
  ['/reports', 'Reports', 'reports'], ['/settings', 'Settings', 'settings'],
];

export const fmt = (mills, dec = 2) => (mills / 1000).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
export const n = v => html`<bdi dir="ltr" class="num">${typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 3 }) : v}</bdi>`;
export const money = (req, mills) => html`<bdi dir="ltr" class="num">${fmt(mills, req.s.dec)}</bdi>`;
export const cash = (req, mills) => html`<span class="cash">${money(req, mills)} <small>${req.s.currency}</small></span>`;
export const badge = s => html`<span class="badge s-${s}">${t(STATUS[s])}</span>`;
export const orderNo = id => String(id).padStart(4, '0');

const mark = raw('<svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2"><circle cx="16" cy="16" r="9"/><path d="M16 1v30M1 16h30"/></g><circle cx="16" cy="16" r="3.5" fill="currentColor"/></svg>');

const switcher = req => {
  const to = lang() === 'ar' ? 'en' : 'ar';
  return html`<a class="lang" lang="${to}" href="/lang/${to}?back=${encodeURIComponent(req.method === 'GET' ? req.originalUrl : '/')}">${LANGS[to]}</a>`;
};

export function layout(req, title, body, { print = false } = {}) {
  const u = req.user, path = req.path;
  const nav = u && !print;
  return html`<!doctype html><html lang="${lang()}" dir="${lang() === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · ${req.s.name || t('Printing press system')}</title>
<link rel="stylesheet" href="/static/style.css"><script type="module" src="/static/app.js"></script></head>
<body class="${print ? 'sheet' : nav ? 'app' : 'gate'}">
${nav && html`<header class="side"><a class="brand" href="/">${mark}<b>${req.s.name}</b></a>
<nav>${NAV.filter(i => u.role === 'customer' ? false : typeof i[2] === 'function' ? i[2](u) : can(u, i[2])).map(([h, l]) => html`<a href="${h}" ${(h === '/' ? path === '/' : path.startsWith(h)) && raw('aria-current="page"')}>${t(l)}</a>`)}</nav>
<div class="me">${switcher(req)}<a href="/password">${u.name}</a><form method="post" action="/logout"><button class="link">${t('Sign out')}</button></form></div></header>`}
<main>${!nav && !print && html`<div class="brand">${mark}<b>${req.s.name || t('Printing press system')}</b>${switcher(req)}</div>`}${body}</main></body></html>`;
}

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
