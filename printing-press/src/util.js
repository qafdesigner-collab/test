import { t } from '../public/i18n.js';
import { parseNum } from '../public/calc.js';

export class UserError extends Error {
  constructor(msg, status = 400) { super(msg); this.status = status; }
}

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(s);
export const esc = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const render = v => v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(render).join('') : esc(v);
// Tagged template: every interpolated value is escaped unless it is itself html``.
export const html = (s, ...v) => new Raw(s.reduce((o, part, i) => o + render(v[i - 1]) + part));

export const str = (v, label, { max = 200, required = true } = {}) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) throw new UserError(t('Enter “{0}”', label));
  if (s.length > max) throw new UserError(t('“{0}” is too long', label));
  return s;
};
export const num = (v, label, { min = 0, max = 1e9, empty } = {}) => {
  if (empty !== undefined && !String(v ?? '').trim()) return empty;
  const n = parseNum(v);
  if (Number.isNaN(n)) throw new UserError(t('Enter a valid number in “{0}”', label));
  if (n < min || n > max) throw new UserError(t('“{0}” is out of range', label));
  return n;
};
export const date = (v, label, { required = true } = {}) => {
  const s = str(v, label, { required });
  if (s && !(/^\d{4}-\d\d-\d\d$/.test(s) && new Date(s + 'T00:00:00Z').toJSON()?.startsWith(s))) throw new UserError(t('Invalid date in “{0}”', label));
  return s;
};
export const oneOf = (v, list, label) => {
  if (!list.includes(v)) throw new UserError(t('Choose “{0}”', label));
  return v;
};

// Money: decimal currency amount <-> integer thousandths, rounded to the currency's decimals.
export const toMills = (n, dec) => Math.round(Number((n * 10 ** dec).toPrecision(14))) * 10 ** (3 - dec);
export const roundMills = (m, dec) => toMills(m / 1000, dec);

// VAT as written on a supplier's invoice. It is typed, never worked out: not every supplier charges it.
export const readVat = (b, req, net) => {
  const v = toMills(num(b.vat, t('VAT'), { empty: 0 }), req.s.dec);
  if (v > net) throw new UserError(t('The VAT is more than the amount before VAT. Please check it.'));
  return v;
};
// Splits an amount over rows by weight. The largest row takes the rounding, so no row ends up above its share of a whole.
export const share = (sum, weights, dec) => {
  const all = weights.reduce((a, w) => a + w, 0), out = weights.map(w => all ? roundMills(sum * w / all, dec) : 0);
  if (out.length) out[weights.indexOf(Math.max(...weights))] += sum - out.reduce((a, v) => a + v, 0);
  return out;
};

export function orderTotals(items, discount, vatRate, dec) {
  const sub = items.reduce((t, i) => t + i.price, 0);
  const net = sub - discount;
  const vat = roundMills(net * vatRate / 100, dec);
  return { sub, discount, net, vat, total: net + vat };
}

export const STAGES = { design: 'Design', printing: 'Printing', finishing: 'Finishing', ready: 'Ready', delivered: 'Delivered' };
export const STATUS = { quote: 'Quotation', ...STAGES, cancelled: 'Cancelled' };
export const ROLES = {
  admin: 'Admin', manager: 'Manager', salesmanager: 'Sales manager', orders: 'Order desk', estimator: 'Estimator', accountant: 'Accountant', designer: 'Designer',
  supervisor: 'Production supervisor', production: 'Production', die: 'Die maker and die-cutting', hr: 'Staff office (HR)', storekeeper: 'Storekeeper', purchaser: 'Purchaser', driver: 'Driver', sales: 'Salesman', customer: 'Customer',
};
// Everything a role can be allowed to do. "settings" (users, permissions, backup) is not here: only an admin has it, or anyone holding it could give themselves the rest.
export const CAPS = {
  alljobs: 'See every job, not only their own', prices: 'See costs and prices', orders: 'Create and change orders', stage: 'Move a job to the next step', plan: 'Production plan', release: 'Job cards, workflows and holds', quality: 'Quality checks', prepress: 'Check artwork before printing',
  crm: 'Leads, visits and follow-ups', customers: 'Customer profiles', credit: 'Set credit limits and approve over the limit', logins: 'Create customer logins', mockups: 'Products and mockups', viewdies: 'See dies', dies: 'Add and change dies',
  stock: 'See stock', use: 'Issue stock to jobs', purchase: 'Order, buy and correct stock', store: 'Receive, count and move stock', outwork: 'Work done outside', deliver: 'Packing and deliveries', suppliers: 'Suppliers', masters: 'Machines, materials and departments', rates: 'Rates', technical: 'Product templates and technical approval',
  billing: 'Invoices, payments and expenses', books: 'Accounts, manual entries and closing a month', void: 'Cancel invoices and payments', team: 'See every salesman\'s figures', staff: 'Staff files and documents', attendance: 'Attendance, leave and overtime', payroll: 'Salaries, commission and payroll', reports: 'Reports', audit: 'Change log, including prices', export: 'Download reports and lists as files',
};
// What each role starts with. An admin can change it on the Permissions page (table role_caps).
export const DEFAULT_CAPS = {
  manager: Object.keys(CAPS).filter(k => !['staff', 'payroll'].includes(k)).join(' '), // private data of staff only when the admin allows it
  hr: 'staff attendance payroll export',
  salesmanager: 'alljobs prices orders crm customers mockups team viewdies export',
  orders: 'alljobs prices orders crm stock use stage customers mockups viewdies plan release outwork deliver',
  estimator: 'alljobs prices orders crm customers mockups viewdies stock rates plan technical',
  accountant: 'alljobs prices billing books purchase stock use customers credit suppliers reports export',
  designer: 'stage customers mockups prepress viewdies dies',
  supervisor: 'alljobs stock use stage viewdies plan mockups masters release quality prepress store outwork deliver attendance',
  production: 'alljobs stock use stage viewdies plan',
  die: 'alljobs stage viewdies dies plan',
  storekeeper: 'alljobs stock use viewdies store deliver',
  purchaser: 'alljobs stock purchase suppliers masters store outwork',
  driver: 'deliver',
  sales: 'crm',
};
export const capsOf = (db, role) => (db.get('SELECT caps FROM role_caps WHERE role=?', role)?.caps ?? DEFAULT_CAPS[role] ?? '').split(' ').filter(Boolean);
export const can = (user, cap) => !cap || user.role === 'admin' || Boolean(user.caps?.includes(cap));
// Designers and salesmen work only with their own jobs, and staff tied to a branch only with that branch's jobs.
const mine = u => can(u, 'alljobs') ? null : u.role === 'designer' ? 'designer_id' : 'salesman_id';
export const ownOnly = u => Boolean(mine(u));
// The same rule as jobScope, for a row that is already read.
export const inJobScope = (u, o) => (!mine(u) || o[mine(u)] === u.id) && (!u.branch_id || o.branch_id === u.branch_id);
export const jobScope = (u, a = 'o') => (mine(u) ? ` AND ${a}.${mine(u)}=${Number(u.id)}` : '') + (u.branch_id ? ` AND ${a}.branch_id=${Number(u.branch_id)}` : '');
export const PRODUCTS = ['Bill book', 'Business card', 'Letterhead', 'Brochure', 'Book', 'Bag', 'Box', 'Label or sticker', 'Banner', 'Other'];
export const DIE_KINDS = ['Box', 'Bag', 'Envelope', 'Folder', 'Label or sticker', 'Other'];
export const METHODS = ['Cash', 'Bank transfer', 'Card', 'Cheque'];
export const MOVES = { opening: 'Opening balance', purchase: 'Purchase', use: 'Issue', adjust: 'Stock count', return: 'Returned from a job', scrap: 'Thrown away', transfer: 'Moved to another place', given: 'Received from the customer', bill: 'Difference on the supplier invoice', sendback: 'Sent back to the supplier' };
