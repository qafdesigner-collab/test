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

export function orderTotals(items, discount, vatRate, dec) {
  const sub = items.reduce((t, i) => t + i.price, 0);
  const net = sub - discount;
  const vat = roundMills(net * vatRate / 100, dec);
  return { sub, discount, net, vat, total: net + vat };
}

export const STAGES = { design: 'Design', printing: 'Printing', finishing: 'Finishing', ready: 'Ready', delivered: 'Delivered' };
export const STATUS = { quote: 'Quotation', ...STAGES, cancelled: 'Cancelled' };
export const ROLES = {
  admin: 'Admin', manager: 'Manager', orders: 'Order desk', accountant: 'Accountant', designer: 'Designer',
  production: 'Production', die: 'Die maker and die-cutting', sales: 'Salesman', customer: 'Customer',
};
/* What each role may do. admin may do everything.
   alljobs: see every job (designers and salesmen see only their own). prices: see costs and prices. orders: create and change orders.
   billing: invoices, payments, expenses, suppliers. purchase: buy and correct stock. use: issue stock to a job. stage: move a job on.
   customers: customer profiles. mockups: products and mockups. viewdies/dies: see/change dies. logins: customer accounts.
   plan: production plan. team: every salesman's figures. void: cancel invoices and payments. settings: settings, users, backup. */
const CAPS = {
  manager: 'alljobs prices orders billing purchase stock use stage customers mockups viewdies dies logins plan team reports void',
  orders: 'alljobs prices orders stock use stage customers mockups viewdies plan',
  accountant: 'alljobs prices billing purchase stock use customers reports',
  designer: 'stage customers mockups viewdies dies',
  production: 'alljobs stock use stage viewdies plan',
  die: 'alljobs stage viewdies dies plan',
  sales: '', customer: '',
};
export const can = (user, cap) => !cap || user.role === 'admin' || (CAPS[user.role] ?? '').split(' ').includes(cap);
export const PRODUCTS = ['Bill book', 'Business card', 'Letterhead', 'Brochure', 'Book', 'Bag', 'Box', 'Label or sticker', 'Banner', 'Other'];
export const DIE_KINDS = ['Box', 'Bag', 'Envelope', 'Folder', 'Label or sticker', 'Other'];
export const METHODS = ['Cash', 'Bank transfer', 'Card', 'Cheque'];
export const EXPENSES = ['Salaries', 'Rent', 'Electricity and water', 'Maintenance', 'Transport', 'Marketing', 'Other'];
export const MOVES = { opening: 'Opening balance', purchase: 'Purchase', use: 'Issue', adjust: 'Stock count' };
