/* Which invoices a customer has paid. Nothing is stored: it follows from the invoices, credit notes and payments each time, so it is always complete.
   A payment first goes to the invoice it names, then to the invoices of its job. What is left for a job that still has something to invoice stays its deposit.
   Everything else pays the oldest debt first: the starting balance, then invoices by date. */
const LEFT = `(SELECT COALESCE(SUM(price),0) FROM items WHERE order_id=o.id) - o.discount - (SELECT COALESCE(SUM(j.net),0) FROM invoice_jobs j JOIN invoices i ON i.id=j.invoice_id WHERE j.order_id=o.id AND i.void_date IS NULL)`;
// Agreed price of a job that is not on an invoice yet, before VAT. For use in a query on "orders o".
export const LEFT_SQL = LEFT;

// to: as it was at the end of that day.
export function settle(db, customer, to = '9999') {
  const p = db.get('SELECT opening, created FROM parties WHERE id=?', customer);
  const jobs = Map.groupBy(db.all('SELECT j.* FROM invoice_jobs j JOIN invoices v ON v.id=j.invoice_id WHERE v.customer_id=? AND v.date<=? AND (v.void_date IS NULL OR v.void_date>?)', customer, to, to), j => j.invoice_id);
  const invoices = db.all(`SELECT v.id, v.no, v.date, v.net, v.vat, v.total, v.order_id, v.salesman_id, COALESCE(NULLIF(json_extract(v.snapshot,'$.due'),''),v.date) due, (SELECT COALESCE(SUM(total),0) FROM credit_notes WHERE invoice_id=v.id AND date<=?) credited FROM invoices v WHERE customer_id=? AND date<=? AND (void_date IS NULL OR void_date>?) ORDER BY date, id`, to, customer, to, to)
    .map(v => ({ ...v, jobs: jobs.get(v.id) ?? [], paid: 0, open: v.total - v.credited }));
  const all = db.all('SELECT * FROM payments WHERE party_id=? AND date<=? AND (voided=0 OR void_date>?) ORDER BY date, id', customer, to, to), credits = all.filter(y => y.direction === 'in').map(y => ({ ...y, rest: y.amount })), refunds = all.filter(y => y.direction === 'out').map(y => ({ ...y, rest: y.amount }));
  const take = (from, list) => { for (const c of list) { const v = Math.min(from.rest, c.rest); from.rest -= v; c.rest -= v; } };
  const pay = (c, v) => { const x = Math.min(c.rest, v.open); if (x > 0) { c.rest -= x; v.open -= x; v.paid += x; } };
  // Money given back for a job or an invoice reduces what came in for the same.
  for (const r of refunds) take(r, credits.filter(c => (r.invoice_id && c.invoice_id === r.invoice_id) || (r.order_id && c.order_id === r.order_id)).toReversed());
  for (const c of credits) if (c.invoice_id) { const v = invoices.find(i => i.id === c.invoice_id); if (v) pay(c, v); }
  for (const c of credits) if (c.order_id) for (const v of invoices) if (v.jobs.some(j => j.order_id === c.order_id)) pay(c, v);
  const waits = new Map(), waiting = id => { if (!waits.has(id)) waits.set(id, db.get(`SELECT ${LEFT} v FROM orders o WHERE id=? AND status<>'cancelled'`, id)?.v > 0); return waits.get(id); };
  const kept = credits.filter(c => c.rest > 0 && c.order_id && waiting(c.order_id)), free = credits.filter(c => !kept.includes(c));
  if (p.opening < 0) free.unshift({ rest: -p.opening });
  const start = { rest: Math.max(p.opening, 0), date: p.created };
  take(start, free);
  for (const c of free) for (const v of invoices) pay(c, v);
  for (const r of refunds) take(r, [...free, ...kept].toReversed());
  const deposits = new Map(); for (const c of kept) if (c.rest > 0) deposits.set(c.order_id, (deposits.get(c.order_id) ?? 0) + c.rest);
  const sum = l => l.reduce((a, x) => a + x.rest, 0);
  return { invoices, start, refunds: refunds.filter(r => r.rest > 0), deposits, unused: sum(free), balance: start.rest + invoices.reduce((a, v) => a + v.open, 0) + sum(refunds) - sum(kept) - sum(free) };
}
// Open amount of each job of these customers.
export function openByJob(db, customers) {
  const out = new Map();
  for (const c of customers) for (const v of settle(db, c).invoices) if (v.open > 0) for (const j of v.jobs) out.set(j.order_id, (out.get(j.order_id) ?? 0) + Math.round(v.open * j.total / v.total));
  return out;
}
export const BUCKETS = ['Not due yet', '1 to 30 days late', '31 to 60 days late', '61 to 90 days late', 'More than 90 days late'];
export const bucket = (due, today) => { const d = Math.round((Date.parse(today) - Date.parse(due)) / 864e5); return d <= 0 ? 0 : d <= 30 ? 1 : d <= 60 ? 2 : d <= 90 ? 3 : 4; };
