/* The books: double entry, no pages. Every record that changes money is listed in POSTS with the entries it must have.
   db.js calls postRow after each insert or update of such a record, in the same transaction. Nothing else writes journals, and what is written never changes. */
import { t } from '../public/i18n.js';
import { UserError } from './util.js';

export const KINDS = { asset: 'What you own', liability: 'What you owe', equity: 'Owner’s share', income: 'Income', cost: 'Cost of jobs', expense: 'Running costs' };
// Their balance comes from records (invoices, stock and so on), so nobody posts to them by hand.
export const CONTROL = ['customers', 'suppliers', 'stock', 'assets', 'worn', 'advances', 'wages_due'];
export const accountOf = (db, k) => typeof k === 'number' ? db.get('SELECT * FROM accounts WHERE id=?', k) : db.get('SELECT * FROM accounts WHERE key=?', k);
export const moneyAccounts = db => db.all('SELECT * FROM accounts WHERE money=1 AND active=1 ORDER BY code');
export const moneyFor = (db, method) => accountOf(db, method === 'Cash' ? 'cash' : 'bank').id;

const flip = lines => lines.map(([k, v, p]) => [k, -v, p]);
// date and lines of the record itself, and of its cancellation once it has one. A line: [account key or id, amount (debit above zero), customer or supplier].
const both = (r, lines, gone) => [['', r.date, lines], gone && ['void', gone, flip(lines)]];
export const POSTS = {
  invoices: r => both(r, [['customers', r.total, r.customer_id], ['sales', -r.net], ['vat_out', -r.vat]], r.void_date),
  credit_notes: r => both(r, [['customers', -r.total, r.customer_id], ['sales', r.net], ['vat_out', r.vat]]),
  payments: (r, db) => { const v = r.direction === 'in' ? r.amount : -r.amount; return both(r, [[r.money_id ?? moneyFor(db, r.method), v], [db.get('SELECT kind FROM parties WHERE id=?', r.party_id).kind === 'customer' ? 'customers' : 'suppliers', -v, r.party_id]], r.void_date); },
  expenses: (r, db) => both(r, [[r.account_id ?? 'other', r.amount - r.vat], ['vat_in', r.vat], [r.money_id ?? moneyFor(db, r.method), -r.amount]], r.void_date),
  // value: change of the stock. payable: change of what we owe before VAT. When they differ, the rest is a cost.
  moves: r => r.payable || r.vat ? [['', r.date, [['stock', r.value], ['vat_in', r.vat], ['losses', r.payable - r.value], ['suppliers', -r.payable - r.vat, r.supplier_id]]]]
    : [['', r.date, [['stock', r.value], [{ opening: 'opening', use: 'materials', return: 'materials' }[r.kind] ?? 'losses', -r.value]]]],
  // Goods are owed for since they came (moves), so their invoice only adds the VAT.
  bills: r => { const net = r.outwork_id ? r.amount : 0; return both(r, [['outside', net], ['vat_in', r.vat], ['suppliers', -net - r.vat, r.supplier_id]], r.void_at?.slice(0, 10)); },
  parties: r => [['', r.created, r.kind === 'customer' ? [['customers', r.opening, r.id], ['opening', -r.opening]] : [['suppliers', -r.opening, r.id], ['opening', r.opening]]]],
  // Payroll shows up in the books only as totals, never per person.
  payruns: r => r.posted ? both({ date: r.posted }, JSON.parse(r.totals), r.void_date) : [],
  wage_pays: r => both(r, [['wages_due', r.amount], [r.money_id, -r.amount]], r.void_date),
  advances: r => both(r, [['advances', r.amount], [r.money_id, -r.amount]], r.void_date),
  manual_entries: r => r.status === 'posted' ? both(r, JSON.parse(r.lines), r.void_date) : [],
  assets: (r, db) => {
    const buy = ['', r.date, r.money_id ? [['assets', r.cost], ['vat_in', r.vat], [r.money_id, -r.cost - r.vat]] : [['assets', r.cost], ['worn', -r.used], ['opening', r.used - r.cost]]];
    if (!r.gone) return [buy];
    const worn = wornOf(db, r), result = r.cost - worn - r.gone_for; // above zero: sold for less than it was still worth
    return [buy, ['gone', r.gone, [['worn', worn], ['assets', -r.cost], ...r.gone_for ? [[r.gone_money, r.gone_for + r.gone_vat], ['vat_out', -r.gone_vat]] : [], [result > 0 ? 'wear' : 'other_income', result]]]];
  },
};
// How much of a machine's cost has been written off so far.
export const wornOf = (db, a) => (a.money_id ? 0 : a.used) + db.get("SELECT COALESCE(SUM(-l.amount),0) v FROM journal_lines l JOIN journals j ON j.id=l.journal_id WHERE j.src='assets' AND j.src_id=? AND j.part LIKE 'm%' AND l.account_id=(SELECT id FROM accounts WHERE key='worn')", a.id).v;

export const closedUntil = db => db.get("SELECT value FROM settings WHERE key='books_closed'")?.value || '';
// Returns false when this entry exists already or has nothing in it.
export function postEntry(db, { src, src_id, part = '', date, note = '', user_id = null, lines, old = false }) {
  const sums = new Map();
  for (const [k, v, p = null] of lines) if (v) { const id = `${typeof k === 'number' ? k : accountOf(db, k).id}/${p ?? ''}`; sums.set(id, (sums.get(id) ?? 0) + v); }
  const rows = [...sums].filter(([, v]) => v);
  if (!rows.length || db.get('SELECT 1 FROM journals WHERE src=? AND src_id=? AND part=?', src, src_id, part)) return false;
  if (rows.reduce((a, [, v]) => a + v, 0) !== 0 || rows.some(([, v]) => !Number.isSafeInteger(v))) throw new Error(`Entry does not balance: ${src} ${src_id} ${part}`);
  const closed = closedUntil(db);
  if (!old && closed && date <= closed) throw new UserError(t('The books are closed until {0}. Use a later date.', closed));
  const id = db.insert('journals', { date, src, src_id, part, note, user_id, at: new Date().toISOString() });
  for (const [k, amount] of rows) { const [account, party] = k.split('/'); db.insert('journal_lines', { journal_id: id, account_id: Number(account), amount, party_id: party ? Number(party) : null }); }
  return true;
}
export function postRow(db, table, id, old = false) {
  const r = db.get(`SELECT * FROM ${table} WHERE id=?`, id);
  for (const e of POSTS[table](r, db)) if (e) postEntry(db, { src: table, src_id: r.id, part: e[0], date: e[1], lines: e[2], user_id: r.user_id ?? null, old });
}
// Only records that must have an entry, so that this finds nothing on a complete database.
const MUST = { moves: 'value<>0 OR payable<>0 OR vat<>0', bills: 'outwork_id IS NOT NULL OR vat<>0', parties: 'opening<>0', manual_entries: "status='posted'", payruns: 'posted IS NOT NULL' };
const GONE = { invoices: 'void_date', payments: 'void_date', expenses: 'void_date', bills: 'void_at', manual_entries: 'void_date', payruns: 'void_date', wage_pays: 'void_date', advances: 'void_date' };
export const unposted = db => Object.keys(POSTS).flatMap(src => db.all(`SELECT id FROM ${src} x WHERE (${MUST[src] ?? '1'}) AND (NOT EXISTS(SELECT 1 FROM journals WHERE src=? AND src_id=x.id AND part='') ${GONE[src] ? `OR (${GONE[src]} IS NOT NULL AND NOT EXISTS(SELECT 1 FROM journals WHERE src=? AND src_id=x.id AND part='void'))` : ''}) ORDER BY id`, ...GONE[src] ? [src, src] : [src]).map(r => [src, r.id]));
export const postMissing = db => { const list = unposted(db); if (list.length) db.tx(() => { for (const [src, id] of list) postRow(db, src, id, true); }); };

// ---- reading ----
// Balance of every account: movement between two dates, or everything up to a date when from is empty.
export const balances = (db, from, to) => db.all(`SELECT a.*, COALESCE(x.v,0) v FROM accounts a LEFT JOIN (SELECT account_id, SUM(amount) v FROM journal_lines l JOIN journals j ON j.id=l.journal_id WHERE j.date>=? AND j.date<=? GROUP BY account_id) x ON x.account_id=a.id ORDER BY a.code`, from || '', to);
export const balanceAt = (db, key, to = '9999') => db.get('SELECT COALESCE(SUM(amount),0) v FROM journal_lines l JOIN journals j ON j.id=l.journal_id WHERE account_id=? AND date<=?', accountOf(db, key).id, to).v;
/* Profit for a period. Sales count when invoiced, materials when issued. */
export function report(db, from, to) {
  const all = balances(db, from, to), of = key => all.find(a => a.key === key).v, list = type => all.filter(a => a.type === type && a.v);
  const income = -list('income').reduce((s, a) => s + a.v, 0), costs = list('cost').reduce((s, a) => s + a.v, 0), byCat = list('expense').map(a => ({ id: a.id, category: a.name, amount: a.v })).sort((a, b) => b.amount - a.amount), expenses = byCat.reduce((s, e) => s + e.amount, 0);
  const flow = db.get(`SELECT COALESCE(SUM(MAX(v,0)),0) i, COALESCE(SUM(MAX(-v,0)),0) o FROM (SELECT SUM(l.amount) v FROM journal_lines l JOIN journals j ON j.id=l.journal_id JOIN accounts a ON a.id=l.account_id WHERE a.money=1 AND j.date BETWEEN ? AND ? GROUP BY j.id)`, from, to);
  return { income: list('income'), costs: list('cost'), sales: 0 - of('sales'), vat: 0 - of('vat_out'), vatIn: of('vat_in'), materials: of('materials') + of('losses'), outside: of('outside'), byCat, expenses, gross: income - costs, profit: income - costs - expenses, cashIn: flow.i, cashOut: flow.o };
}
