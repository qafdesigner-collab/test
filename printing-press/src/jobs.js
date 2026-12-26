import { t } from '../public/i18n.js';
import { UserError, orderTotals, can, jobScope, ownOnly, STAGES } from './util.js';

/* Rules about one job (a row of "orders") and the order it belongs to (sales_orders), used by several pages. */
export const seesQuotes = u => can(u, 'prices') || ownOnly(u);
export const seesPrices = u => can(u, 'prices') || u.role === 'sales';
const findJob = (db, id) => db.get('SELECT o.*, p.name customer FROM orders o JOIN parties p ON p.id=o.customer_id WHERE o.id=?', id) ?? (() => { throw new UserError(t('Order not found'), 404); })();
// Every order route goes through here, so nobody reaches a job outside their own jobs or branch.
export const visible = (db, req, id = req.params.id) => {
  const o = findJob(db, id);
  if (!db.get(`SELECT 1 FROM orders o WHERE id=? ${jobScope(req.user)}`, o.id) || (o.status === 'quote' && !seesQuotes(req.user))) throw new UserError(t('You do not have permission for this page'), 403);
  return o;
};
export const itemsOf = (db, id) => db.all('SELECT i.*, m.name material, m.unit FROM items i LEFT JOIN materials m ON m.id=i.material_id WHERE order_id=? ORDER BY i.id', id);
export const activeInvoice = (db, id) => db.get('SELECT * FROM invoices WHERE order_id=? AND void_date IS NULL', id);
export const editable = (db, o) => {
  if (activeInvoice(db, o.id)) throw new UserError(t('This order has been invoiced. Cancel the invoice first to change it.'));
  if (o.status === 'cancelled') throw new UserError(t('This order is cancelled'));
};
// What the customer agreed to stays as it is until somebody opens it again with a reason.
export const locked = o => Boolean(o.quotation_id) || (o.status in STAGES && !o.changing);
export const unlocked = (db, o) => {
  editable(db, o);
  if (locked(o)) throw new UserError(t('The customer has agreed to this job. Press “Change the agreed job” first.'));
};
export const paidOn = (db, id) => db.get(`SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END),0) v FROM payments WHERE order_id=? AND voided=0`, id).v;
export const setStatus = (db, req, id, status) => {
  db.update('orders', id, { status });
  db.insert('status_log', { order_id: id, status, user_id: req.user.id, at: req.now });
  // Nothing more is needed for it, so other jobs may take what was reserved.
  if (['delivered', 'cancelled'].includes(status)) for (const r of db.all('SELECT id FROM reservations WHERE order_id=?', id)) db.remove('reservations', r.id);
};
export const totalOf = (db, s, o) => orderTotals(itemsOf(db, o.id), o.discount, o.vat_rate, s.dec);
// Approved work not invoiced yet, plus the jobs being approved.
export const openWork = (db, s, customer, ids) => db.all(`SELECT * FROM orders o WHERE customer_id=? AND status<>'cancelled' AND NOT EXISTS(SELECT 1 FROM invoices WHERE order_id=o.id AND void_date IS NULL)`, customer)
  .filter(o => o.status in STAGES || ids.includes(o.id)).reduce((x, o) => x + totalOf(db, s, o).total, 0);

// A new job, in a new order unless one is given.
export function addJob(db, req, row, soId) {
  const so = soId ?? db.insert('sales_orders', { title: row.title, date: req.today, blind: db.get('SELECT blind FROM parties WHERE id=?', row.customer_id).blind });
  const id = db.insert('orders', { ...row, so_id: so, date: req.today, vat_rate: Number(req.s.vat) });
  setStatus(db, req, id, 'quote');
  return id;
}
// The order and those of its jobs this person may see.
export function orderOf(db, req, id) {
  const so = db.get('SELECT * FROM sales_orders WHERE id=?', id), jobs = so ? db.all(`SELECT o.*, p.name customer FROM orders o JOIN parties p ON p.id=o.customer_id WHERE so_id=? ${jobScope(req.user)} ORDER BY o.id`, so.id).filter(o => o.status !== 'quote' || seesQuotes(req.user)) : [];
  if (!so) throw new UserError(t('Order not found'), 404);
  if (!jobs.length) throw new UserError(t('You do not have permission for this page'), 403);
  return { ...so, jobs, customer_id: jobs[0].customer_id, customer: jobs[0].customer };
}
export const soNo = id => `S-${String(id).padStart(4, '0')}`;
export const quoteNo = q => `Q-${String(q.so_id).padStart(4, '0')}-${q.no}`;
