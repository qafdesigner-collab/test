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
export const ROLES = { admin: 'Admin', office: 'Office and accounts', production: 'Production' };
export const METHODS = ['Cash', 'Bank transfer', 'Card', 'Cheque'];
export const EXPENSES = ['Salaries', 'Rent', 'Electricity and water', 'Maintenance', 'Transport', 'Marketing', 'Other'];
export const MOVES = { opening: 'Opening balance', purchase: 'Purchase', use: 'Issue', adjust: 'Stock count' };
