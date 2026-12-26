import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { openDb, SCHEMA } from '../src/db.js';
import { MIGRATIONS } from '../src/migrations.js';
import { createApp } from '../src/app.js';
import { report, balances, balanceAt, unposted } from '../src/ledger.js';
import { settle } from '../src/settle.js';
import { ledger, receivables, payables } from '../src/parties.js';
import { jobCost } from '../src/profit.js';
import { leftOf } from '../src/invoices.js';
import { salesOf } from '../src/sales.js';

const dir = mkdtempSync(join(tmpdir(), 'press-test-')), db = openDb(':memory:');
let server, base;
class Client {
  async req(path, body) {
    const r = await fetch(base + path, { redirect: 'manual', method: body ? 'POST' : 'GET', body: body && new URLSearchParams(body), headers: { cookie: this.cookie ?? '' } });
    const c = r.headers.getSetCookie().find(x => x.startsWith('sid=')); if (c) this.cookie = c.split(';')[0];
    return { status: r.status, to: r.headers.get('location'), text: await r.text() };
  }
  async ok(path, body) { const r = await this.req(path, body); assert.equal(r.status, body ? 302 : 200, `${path}: ${/<h1>(.*?)<\/h1>/.exec(r.text)?.[1]}`); return r; }
  async no(status, path, body, says) { const r = await this.req(path, body); assert.equal(r.status, status, path); if (says) assert.match(r.text, says); }
}
const who = {}, x = { a: '1' }, today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(), plus = (d, k) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
const party = n => db.get('SELECT id FROM parties WHERE name=?', n).id, acc = k => db.get('SELECT id FROM accounts WHERE key=?', k).id, last = t => db.get(`SELECT * FROM ${t} ORDER BY id DESC LIMIT 1`), owes = n => ledger(db, db.get('SELECT * FROM parties WHERE name=?', n)).at(-1)?.balance ?? 0;
const job = id => db.get('SELECT * FROM orders WHERE id=?', id), num = r => Number(r.to.split('/').at(-1));
async function agreed(title, { price = 1000, qty = 1000, customer = 'Alpha', discount, ...more } = {}) {
  const p = (await who.desk.ok('/orders/new', { customer_id: party(customer), title, ...more })).to;
  await who.desk.ok(`${p}/items/new`, { type: 'other', description: title, qty: String(qty), price: String(price), unitCost: '0.1', margin: '0' });
  if (discount) await who.desk.ok(`${p}/edit`, { customer_id: party(customer), title, discount: String(discount), ...more });
  await who.desk.ok(`${p}/agreed`, x); return Number(p.split('/').at(-1));
}
const bill = (id, b, c = who.acc) => c.ok(`/orders/${id}/invoice`, { key: randomUUID(), ...b }).then(num), pay = (b, c = who.acc) => c.ok('/payments', { key: randomUUID(), direction: 'in', method: 'Cash', date: today(), ...b });
// The books are always complete, in balance and equal to the lists they come from.
function sound() {
  assert.deepEqual(db.all('SELECT journal_id FROM journal_lines GROUP BY journal_id HAVING SUM(amount)<>0'), []); assert.deepEqual(unposted(db), []);
  const all = k => db.all('SELECT * FROM parties WHERE kind=?', k), sum = k => all(k).reduce((a, p) => a + (ledger(db, p).at(-1)?.balance ?? 0), 0);
  assert.equal(balanceAt(db, 'customers'), sum('customer')); assert.equal(-balanceAt(db, 'suppliers'), sum('supplier')); assert.equal(balanceAt(db, 'stock'), db.get('SELECT COALESCE(SUM(value),0) v FROM moves').v);
  for (const p of all('customer')) { const s = settle(db, p.id); assert.equal(s.balance, ledger(db, p).at(-1)?.balance ?? 0, p.name); for (const v of s.invoices) assert.ok(v.open >= 0 && v.open <= v.total - v.credited); }
}

before(async () => {
  await new Promise(r => { server = createApp(db, { setupCode: '1', filesDir: join(dir, 'files') }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  const a = who.admin = new Client();
  await a.ok('/setup', { code: '1', name: 'Press', currency: 'AED', decimals: '2', vat: '5', timezone: 'Asia/Dubai', admin: 'A', username: 'admin', password: 'longpass1' });
  await a.ok('/branches', { name: 'Second' }); const second = last('branches').id;
  for (const [u, role, more] of [['manager', 'manager'], ['desk', 'orders'], ['sup', 'supervisor'], ['prod', 'production'], ['sales', 'sales'], ['acc', 'accountant'], ['acc2', 'accountant', { branch_id: second }], ['store', 'storekeeper'], ['buyer', 'purchaser'], ['driver', 'driver']]) { await a.ok('/users', { name: u, username: u, password: 'longpass1', role, ...more }); who[u] = new Client(); await who[u].ok('/login', { username: u, password: 'longpass1' }); }
  db.run("UPDATE users SET commission=10 WHERE role='sales'"); // from before commission rules
  for (const name of ['Alpha', 'Beta', 'Gamma']) await a.ok('/customers', { name, phone: '050 1', address: 'Street 1', city: 'Dubai', emirate: 'DXB', tax_no: '100000000000003' });
  await a.ok('/customers', { name: 'Old debt', opening: '500' }); await a.ok('/suppliers', { name: 'Paper Mill', opening: '100' }); await a.ok('/suppliers', { name: 'Foils' });
  await a.ok('/machines', { name: 'Press 1', kind: 'Offset press', status: 'working', speed: '5000', hour_rate: '120' });
  await a.ok('/stock', { name: 'Board', form: 'sheet', gsm: '300', width: '70', height: '100', qty: '1000', cost: '1' });
  await a.ok('/einvoices/settings', { e_licence: '123', e_authority: 'DET', e_city: 'Dubai', e_emirate: 'DXB', e_terms: '0' });
  await a.ok('/settings', { name: 'Press', currency: 'AED', decimals: '2', vat: '5', timezone: 'Asia/Dubai', address: 'Road 1', tax_no: '100000000000003' });
});
after(() => { server.close(); server.closeAllConnections(); db.close(); rmSync(dir, { recursive: true, force: true }); });

test('part invoices add up to the agreed price and never go over it', async () => {
  const id = await agreed('Parts', { price: 999.99, discount: 99.99 }); // 900.00 net
  await who.desk.no(403, `/orders/${id}/invoice`); await who.acc.ok(`/orders/${id}/invoice`);
  const a = await bill(id, { how: 'percent', percent: '33.33' }), v = db.get('SELECT * FROM invoices WHERE id=?', a); assert.deepEqual([v.net, v.vat, v.total], [299970, 15000, 314970]); // 33.33% of 900
  await who.acc.no(400, `/orders/${id}/invoice`, { how: 'all', percent: '50' }, /another choice/); await who.acc.no(400, `/orders/${id}/invoice`, { how: 'amount', amount: '600.04' }, /Only 600\.03/);
  await bill(id, { how: 'amount', amount: '100' }); await bill(id, { how: 'all' });
  assert.equal(leftOf(db, job(id)).net, 0); assert.equal(db.get('SELECT SUM(price) v FROM invoice_lines WHERE order_id=?', id).v, 999990, 'every item line is billed exactly once'); await who.acc.no(400, `/orders/${id}/invoice`, { how: 'all' }, /already invoiced completely/);
  await who.desk.no(400, `/orders/${id}/edit`); sound();
  for (const i of db.all('SELECT * FROM invoices WHERE order_id=?', id)) { const d = JSON.parse(i.snapshot); assert.equal(d.items.reduce((s, l) => s + l.price, 0), d.t.sub); assert.equal(d.t.sub - d.t.discount, d.t.net); await who.acc.ok(`/invoices/${i.id}`); await who.acc.ok(`/invoices/${i.id}/xml`); }
});
test('pieces, joint invoices and extra charges', async () => {
  const p = (await who.desk.ok('/orders/new', { customer_id: party('Beta'), title: 'Two jobs' })).to, one = Number(p.split('/').at(-1)); await who.desk.ok(`${p}/items/new`, { type: 'other', description: 'Boxes', qty: '1000', price: '500', unitCost: '0', margin: '0' });
  await who.desk.ok(`/sales-orders/${job(one).so_id}/jobs`, { title: 'Second job' }); const two = last('orders').id; await who.desk.ok(`/orders/${two}/items/new`, { type: 'other', description: 'Cards', qty: '200', price: '100', unitCost: '0', margin: '0' }); await who.desk.ok(`${p}/agreed`, x); await who.desk.ok(`/orders/${two}/agreed`, x);
  const item = db.get('SELECT id FROM items WHERE order_id=?', one).id; await who.acc.no(400, `/orders/${one}/invoice`, { how: 'qty', [`q_${item}`]: '1001' }, /only 1,?000 are not invoiced/);
  await bill(one, { how: 'qty', [`q_${item}`]: '400' }); assert.equal(last('invoices').net, 200000);
  await who.acc.no(400, `/orders/${one}/invoice`, { how: 'all', extra: 'Rush' }, /both the amount/);
  const v = await bill(one, { how: 'all', [`j_${two}`]: '1', extra: 'Rush delivery', extra_amount: '50' }); assert.equal(last('invoices').net, 300000 + 100000 + 50000);
  assert.deepEqual(db.all('SELECT order_id, net, extra, vat, total FROM invoice_jobs WHERE invoice_id=? ORDER BY order_id', v).map(r => Object.values(r)), [[one, 300000, 50000, 17500, 367500], [two, 100000, 0, 5000, 105000]]);
  await bill(one, { how: 'none', extra: 'Storage', extra_amount: '10' }); assert.equal(last('invoices').total, 10500); assert.match((await who.acc.ok(`/orders/${two}`)).text, new RegExp(`/invoices/${v}"`)); sound();
});
test('the same button pressed twice, or two at once, writes one record', async () => {
  const id = await agreed('Twice'), key = randomUUID(), c = () => db.get('SELECT (SELECT COUNT(*) FROM invoices) + (SELECT COUNT(*) FROM payments) + (SELECT COUNT(*) FROM expenses) + (SELECT COUNT(*) FROM credit_notes) v').v, n = c();
  const two = (path, b, u = who.acc) => Promise.all([u.ok(path, b), u.ok(path, b)]);
  await two(`/orders/${id}/invoice`, { how: 'percent', percent: '50', key }); const v = last('invoices').id;
  await two('/payments', { party_id: party('Alpha'), invoice_id: v, direction: 'in', amount: '100', method: 'Cash', date: today(), key: randomUUID() }); await two('/expenses', { category: 'Rent', amount: '10', method: 'Cash', date: today(), key: randomUUID() });
  await two(`/invoices/${v}/credit`, { how: 'amount', amount: '5', code: 'DL8.61.1.C', reason: 'r', key: randomUUID() }, who.manager); assert.equal(c() - n, 4);
  assert.throws(() => db.insert('journals', { date: today(), src: 'invoices', src_id: v, at: '' }), /UNIQUE/); assert.throws(() => db.run('UPDATE journal_lines SET amount=1'), /cannot change/); assert.throws(() => db.run('DELETE FROM journals'), /cannot change/); sound();
});
test('payments: the named invoice first, then the oldest; advances stay with their job', async () => {
  const g = party('Gamma'), a = await agreed('G one', { customer: 'Gamma', price: 100 }), b = await agreed('G two', { customer: 'Gamma', price: 200 }), va = await bill(a, { how: 'all' }), vb = await bill(b, { how: 'all' }), open = () => Object.fromEntries(settle(db, g).invoices.map(v => [v.id, v.open]));
  await pay({ party_id: g, invoice_id: vb, amount: '10' }); assert.deepEqual(open(), { [va]: 105000, [vb]: 200000 }); await pay({ party_id: g, amount: '110' }); assert.deepEqual(open(), { [va]: 0, [vb]: 195000 });
  const c = await agreed('G three', { customer: 'Gamma', price: 300 }); await pay({ party_id: g, order_id: c, amount: '250' }); assert.equal(settle(db, g).deposits.get(c), 250000); assert.deepEqual(open()[vb], 195000, 'an advance does not pay another job');
  const page = (await who.acc.ok(`/orders/${c}`)).text; assert.match(page, /Paid in advance/); const vc = await bill(c, { how: 'all' }); assert.equal(JSON.parse(last('invoices').snapshot).prepaid, 250000); assert.equal(open()[vc], 65000);
  await pay({ party_id: g, amount: '1000' }); assert.equal(settle(db, g).unused, 1000000 - 195000 - 65000); const y = last('payments'); await who.acc.ok(`/payments/${y.id}`); await who.acc.no(403, `/payments/${y.id}/void`, x); await who.manager.ok(`/payments/${y.id}/void`, x); await who.manager.no(400, `/payments/${y.id}/void`, x); assert.equal(open()[vc], 65000);
  await who.acc.no(400, '/payments', { party_id: g, amount: '1', method: 'Cash', direction: 'in', date: plus(today(), 2) }, /future/); await who.acc.no(400, '/payments', { party_id: g, invoice_id: db.get('SELECT id FROM invoices WHERE customer_id<>?', g).id, amount: '1', method: 'Cash', direction: 'in', date: today() }, /Invoice not found/); sound();
});
test('credit notes: only what is left, commission and approval', async () => {
  const id = await agreed('Credit', { salesman_id: db.get("SELECT id FROM users WHERE username='sales'").id }), month = today().slice(0, 7), s = db.get("SELECT id FROM users WHERE username='sales'").id, v = await bill(id, { how: 'all' }), had = salesOf(db, s, month); assert.deepEqual([had.sales, had.commission], [1000000, 100000]);
  const b = { how: 'qty', q_0: '100', code: 'DL8.61.1.D', reason: 'Scratched' }; await who.acc.ok(`/invoices/${v}/credit`, b); assert.equal(db.get('SELECT COUNT(*) c FROM credit_notes WHERE invoice_id=?', v).c, 0, 'waits for a yes'); await who.acc.no(400, `/invoices/${v}/credit`, b, /already waits/);
  await who.manager.ok(`/approvals/${last('approvals').id}`, { ok: '1' }); const c = last('credit_notes'); assert.deepEqual([c.net, c.vat, c.total, c.commission], [100000, 5000, 105000, 10000]); assert.equal(settle(db, party('Alpha')).invoices.find(i => i.id === v).open <= 945000, true);
  await who.manager.no(400, `/invoices/${v}/credit`, { ...b, q_0: '', how: 'amount', amount: '900.01' }, /Only 900\.00/); await who.manager.no(400, `/invoices/${v}/void`, { code: 'DL8.61.1.A', reason: 'x' }, /already credited/);
  const xml = (await who.acc.ok(`/credit-notes/${c.id}/xml`)).text; assert.match(xml, /CN-\d+-1<.*381.*DL8\.61\.1\.D/s); assert.match(xml, /CreditedQuantity unitCode="C62">100</); await who.acc.ok(`/credit-notes/${c.id}`); await who.acc.ok(`/credit-notes/${c.id}/sent`, x); await who.acc.ok('/einvoices');
  await who.manager.ok(`/invoices/${v}/credit`, { ...b, q_0: '', how: 'rest' }); const now = salesOf(db, s, month); assert.deepEqual([now.sales, now.commission], [0, 0]); assert.equal(jobCost(db, { dec: 2 }, job(id)).revenue, 0); sound();
});
test('VAT on purchases, returns and their cancellation', async () => {
  const mill = party('Paper Mill'), m = db.get("SELECT id FROM materials WHERE name='Board'").id, inn = () => balanceAt(db, 'vat_in'), was = owes('Paper Mill');
  await who.buyer.ok(`/stock/${m}/purchase`, { supplier_id: mill, qty: '100', total: '100', vat: '5', date: today() }); assert.equal(inn(), 5000); assert.equal(owes('Paper Mill') - was, 105000);
  await who.manager.no(400, `/stock/${m}/purchase`, { supplier_id: mill, qty: '100', total: '100', vat: '101', date: today() }, /VAT is more/); const mv = last('moves').id; await who.manager.ok(`/moves/${mv}/reverse`, x); assert.equal(inn(), 0); assert.equal(owes('Paper Mill'), was);
  await who.buyer.ok('/purchasing', { material_id: m, supplier_id: mill, qty: '100', price: '1' }); const po = last('purchase_orders').id; if (last('stock_orders').status === 'draft') await who.buyer.ok(`/purchasing/${po}/send`, x);
  await who.store.ok(`/purchasing/${po}/receive`, { qty: '100', key: randomUUID() }); await who.buyer.ok(`/purchasing/${po}/bill`, { no: 'M1', date: today(), amount: '100', vat: '5' }); assert.equal(owes('Paper Mill') - was, 105000);
  await who.buyer.ok(`/purchasing/${po}/back`, { line: last('stock_orders').id, qty: '40', why: 'wet' }); assert.equal(owes('Paper Mill') - was, 63000); assert.equal(inn(), 3000);
  await who.buyer.ok(`/bills/${last('bills').id}/void`, x); assert.equal(owes('Paper Mill') - was, 60000); assert.equal(inn(), 0); sound();
});
test('expenses, bank accounts, entries by hand and approvals', async () => {
  const r0 = report(db, today(), today()); await who.acc.ok('/expenses', { category: 'Rent', amount: '105', vat: '5', method: 'Bank transfer', date: today() }); const r1 = report(db, today(), today()); assert.equal(r1.expenses - r0.expenses, 100000); assert.equal(r1.cashOut - r0.cashOut, 105000);
  await who.acc.no(400, '/expenses', { category: 'Loans', amount: '1', method: 'Cash', date: today() }); await who.acc.ok('/accounts', { code: '1021', name: 'Second bank', type: 'asset', money: '1' }); const bank = last('accounts').id; await who.acc.no(400, '/accounts', { code: '1021', name: 'X', type: 'asset' }, /already an account/); await who.acc.no(400, `/accounts/${acc('cash')}/active`, x);
  await who.acc.ok('/entries', { date: today(), note: 'Start', a_0: bank, d_0: '10000', a_1: acc('opening'), c_1: '10000' }); const e = last('manual_entries').id; assert.equal(balanceAt(db, bank), 10000000);
  await who.acc.no(400, '/entries', { date: today(), note: 'x', a_0: bank, d_0: '10', a_1: acc('opening'), c_1: '9' }, /differ by 1\.00/); await who.acc.no(400, '/entries', { date: today(), note: 'x', a_0: acc('customers'), d_0: '10', a_1: bank, c_1: '10' });
  await who.acc.ok('/entries/transfer', { from: bank, to: acc('cash'), amount: '500', date: today() }); assert.equal(balanceAt(db, bank), 9500000); await who.acc.no(400, `/accounts/${bank}/active`, x, /still has a balance/); await who.acc.no(403, `/entries/${e}/void`, x);
  await who.admin.ok('/approval-rules', { credit_on: '1', credit_0: 'manager', entry_on: '1', entry_limit: '1000', entry_0: 'manager', pay_on: '1', pay_limit: '50', pay_0: 'manager' });
  await who.acc.ok('/entries/transfer', { from: bank, to: acc('cash'), amount: '2000', date: today() }); assert.equal(balanceAt(db, bank), 9500000, 'nothing is posted before the yes'); await who.manager.ok(`/approvals/${last('approvals').id}`, { ok: '1' }); assert.equal(balanceAt(db, bank), 7500000);
  await who.acc.ok('/entries/transfer', { from: bank, to: acc('cash'), amount: '3000', date: today() }); await who.manager.ok(`/approvals/${last('approvals').id}`, { ok: '0', note: 'no' }); assert.equal(last('manual_entries').status, 'refused'); assert.equal(balanceAt(db, bank), 7500000);
  const was = owes('Paper Mill'), p = { party_id: party('Paper Mill'), direction: 'out', amount: '60', money: bank, method: 'Bank transfer' }; assert.equal((await pay(p)).to, '/approvals'); assert.equal(owes('Paper Mill'), was); await who.manager.ok(`/approvals/${last('approvals').id}`, { ok: '1' }); assert.equal(owes('Paper Mill'), was - 60000); assert.equal(balanceAt(db, bank), 7440000);
  await who.admin.ok('/approval-rules', { credit_on: '1', credit_0: 'manager' });
  const lines = db.all('SELECT id, amount FROM journal_lines WHERE account_id=?', bank), tick = Object.fromEntries(lines.slice(0, 2).map(l => [`l_${l.id}`, '1'])); await who.acc.no(400, `/bank/${bank}`, { date: today(), balance: '9000', ...tick }, /difference is -500\.00/); await who.acc.ok(`/bank/${bank}`, { date: today(), balance: '9500', ...tick }); await who.acc.no(400, `/bank/${bank}`, { date: today(), balance: '1', ...tick }); await who.acc.ok(`/bank/${bank}`);
  await who.manager.ok(`/entries/${e}/void`, x); assert.equal(balanceAt(db, bank), -2560000); sound();
});
test('what a job really cost, against the plan', async () => {
  const id = await agreed('Costing', { price: 1000, qty: 500 }), o = job(id), m = db.get("SELECT id FROM materials WHERE name='Board'").id, s = db.settings(); s.dec = 2;
  await who.store.ok(`/orders/${id}/use`, { material_id: m, qty: '100' }); await who.acc.ok('/expenses', { category: 'Transport', amount: '21', vat: '1', method: 'Cash', date: today(), order_id: String(id) });
  await who.desk.ok(`/orders/${id}/outwork`, { step: '', what: 'Foil', supplier_id: party('Foils'), qty: '500', unit: 'pcs' }); const w = last('outwork').id; await who.desk.ok(`/outwork/${w}/send`, { qty: '500', key: randomUUID() });
  let c = jobCost(db, s, o); const goods = c.act.material; assert.ok(goods > 0); assert.deepEqual([c.act.direct, c.act.outside], [20000, 0]); assert.ok(c.waits.some(k => k[0] === 'outside')); await who.buyer.ok(`/outwork/${w}/bill`, { no: 'F1', date: today(), amount: '200', vat: '10' }); c = jobCost(db, s, o); assert.equal(c.act.outside, 200000, 'VAT is not a cost');
  // Minutes on the clock keep the rate of their day; without a rate they are charged once one is known.
  const press = db.get('SELECT id FROM machines').id, dep = db.get("SELECT id FROM departments WHERE name='Printing'")?.id ?? db.get('SELECT id FROM departments').id, st = db.insert('job_steps', { order_id: id, no: 1, name: 'Print', kind: 'work', stage: 'printing', machine_id: press, department_id: dep, status: 'done' }), user = db.get("SELECT id FROM users WHERE username='prod'").id;
  const { log } = await import('../src/work.js'); log(db, { today: today(), now: 'n', user: { id: user } }, db.get('SELECT * FROM job_steps WHERE id=?', st), 'done', { minutes: 30 }); assert.equal(jobCost(db, s, o).act.machine, 60000); db.update('machines', press, { hour_rate: 500000 }); assert.equal(jobCost(db, s, o).act.machine, 60000, 'an old hour keeps its cost');
  assert.equal(jobCost(db, s, o).act.wages, 0); db.update('departments', dep, { hour_rate: 40000 }); c = jobCost(db, s, o); assert.equal(c.act.wages, 20000); assert.equal(c.cost, goods + 200000 + 20000 + 60000 + 20000); assert.equal(c.revenue, 1000000); assert.equal(c.profit, 1000000 - c.cost);
  assert.equal(jobCost(db, { ...s, overhead: '10' }, o).act.overhead, Math.round((goods + 280000) * 0.01) * 10, 'overhead is a share of material, work and outside work');
  // Books: the clock adds nothing, so wages and rent are not counted twice.
  assert.equal(db.get("SELECT COUNT(*) c FROM journals WHERE src='step_events'").c, 0);
  await who.acc.no(400, `/orders/${id}/profit/final`, x, /not delivered/); db.update('orders', id, { status: 'delivered' }); db.insert('status_log', { order_id: id, status: 'delivered', user_id: user, at: `${today()} 10:00` }); await who.acc.no(400, `/orders/${id}/profit/final`, x, /not invoiced/); await bill(id, { how: 'all' });
  await who.acc.ok(`/orders/${id}/profit/final`, { reason: 'as planned' }); await who.acc.no(400, `/orders/${id}/profit/final`, { reason: 'x' }, /already final/); await who.acc.ok('/expenses', { category: 'Transport', amount: '50', method: 'Cash', date: today(), order_id: String(id) }); assert.match((await who.acc.ok(`/orders/${id}/profit`)).text, /Something changed after/); await who.acc.ok(`/orders/${id}/profit/open`, x);
  for (const by of ['job', 'customer', 'salesman', 'branch', 'product']) assert.match((await who.manager.ok(`/job-profit?by=${by}`)).text, /1,000\.00/); await who.manager.ok('/job-profit?live=1'); sound();
});
test('machines lose value month by month and leave the books', async () => {
  const y = Number(today().slice(0, 4)) - 1, b = { name: 'Folder', date: `${y}-01-10`, cost: '1000', vat: '50', money: acc('bank'), months: '3', starts: `${y}-01` }; await who.acc.ok('/assets', b); const id = last('assets').id, worn = () => -balanceAt(db, 'worn'), wear = () => balanceAt(db, 'wear');
  await who.acc.ok('/assets/write-off', x); assert.equal(worn(), 1000000); assert.deepEqual(db.all("SELECT j.date, l.amount FROM journals j JOIN journal_lines l ON l.journal_id=j.id WHERE j.src='assets' AND part LIKE 'm%' AND amount>0 ORDER BY date").map(r => r.amount), [333333, 333334, 333333]); await who.acc.ok('/assets/write-off', x); assert.equal(worn(), 1000000, 'only once');
  await who.acc.ok(`/assets/${id}/gone`, { date: today(), price: '200', vat: '10', money: acc('bank') }); assert.equal(balanceAt(db, 'worn'), 0); assert.equal(balanceAt(db, 'assets'), 0); assert.equal(-balanceAt(db, 'other_income'), 200000);
  await who.acc.ok('/assets', { ...b, name: 'Old cutter', vat: '', money: '', used: '400', rest: '100', months: '50', starts: today().slice(0, 7) }); assert.equal(worn(), 400000); await who.acc.ok(`/assets/${last('assets').id}/gone`, { date: today() }); assert.equal(wear() - 1000000, 600000, 'what was still left is a loss'); await who.acc.ok('/assets'); sound();
});
test('a new VAT rate starts on its day; old jobs keep theirs', async () => {
  const old = await agreed('Old rate'); await who.acc.no(403, '/vat/rate', { rate: '7', starts: today() }); await who.admin.no(400, '/vat/rate', { rate: '7', starts: '2020-01-01' }, /past/); await who.admin.ok('/vat/rate', { rate: '9', starts: plus(today(), 5) }); assert.equal(job(await agreed('Same')).vat_rate, 5);
  await who.admin.ok('/vat/rate', { rate: '7', starts: today() }); const id = await agreed('New rate'); assert.deepEqual([job(id).vat_rate, job(old).vat_rate], [7, 5]); assert.match((await who.acc.ok(`/orders/${old}/invoice`)).text, /The VAT rate today is 7%/); await bill(id, { how: 'all' }); await bill(old, { how: 'all' }); assert.match((await who.acc.ok('/vat')).text, /7%[\s\S]*5%/);
  await who.admin.ok('/settings', { name: 'Press', currency: 'AED', decimals: '2', vat: '5', timezone: 'Asia/Dubai', address: 'Road 1', tax_no: '100000000000003' }); assert.equal(job(await agreed('Back')).vat_rate, 5); sound();
});
test('reports agree with the books', async () => {
  const t = today(), all = balances(db, '', t); assert.equal(all.reduce((a, r) => a + r.v, 0), 0); assert.equal(receivables(db) >= balanceAt(db, 'customers'), true); assert.equal(payables(db) >= 0, true);
  for (const v of ['profit', 'sheet', 'flow', 'customers', 'suppliers']) await who.acc.ok(`/reports?view=${v}`); for (const p of ['/books', '/accounts', `/accounts/${acc('bank')}`, '/journal', '/journal/1', '/trial-balance', '/vat', '/entries/new', '/invoices', '/invoices?show=late', '/invoices?show=all', '/payments', '/payments?show=in', '/payments/new?direction=out', '/expenses', `/customers/${party('Alpha')}/statement`, `/suppliers/${party('Paper Mill')}/statement?from=${t}`]) await who.acc.ok(p);
  const sheet = (await who.acc.ok('/reports?view=sheet')).text.match(/<div class="grand"><dt>(?:Total|What you owe[^<]*)<\/dt><dd>.*?num">([-\d,.]+)/gs).map(m => /num">([-\d,.]+)/.exec(m)[1]); assert.equal(sheet[0], sheet.at(-1), 'both sides of the balance sheet are equal');
  const csv = (await who.acc.ok('/journal.csv')).text.trim().split('\r\n').slice(1).map(l => l.split(',')), side = k => Math.round(csv.reduce((a, l) => a + Number(l.at(k) || 0), 0) * 1000); assert.equal(side(-2), side(-1)); await who.acc.ok('/trial-balance?csv=1');
});
test('who may see and do what', async () => {
  const v = db.get('SELECT id, order_id FROM invoices LIMIT 1'), y = db.get('SELECT id FROM payments WHERE order_id IS NOT NULL OR invoice_id IS NOT NULL').id;
  for (const u of ['desk', 'sup', 'prod', 'sales', 'store', 'buyer', 'driver']) for (const p of ['/books', '/journal', '/journal.csv', '/accounts', '/vat', '/assets', '/payments', '/invoices', `/payments/${y}`, `/orders/${v.order_id}/invoice`, '/trial-balance', '/entries/new', '/job-profit', `/customers/${party('Alpha')}/statement`]) assert.equal((await who[u].req(p)).status, 403, `${u} ${p}`);
  for (const u of ['prod', 'sales', 'store', 'driver', 'sup']) assert.equal((await who[u].req(`/orders/${v.order_id}/profit`)).status, 403, u);
  // The other branch.
  for (const p of [`/invoices/${v.id}`, `/payments/${y}`, `/payments/new?invoice=${v.id}`]) assert.equal((await who.acc2.req(p)).status, 404, p); for (const p of [`/orders/${v.order_id}/invoice`, `/orders/${v.order_id}/profit`]) assert.equal((await who.acc2.req(p)).status, 403, p);
  assert.ok(!(await who.acc2.ok('/invoices?show=all')).text.includes('Alpha')); assert.ok(!(await who.acc2.ok('/payments')).text.includes('Alpha'));
});
test('a closed month stays as it is', async () => {
  const day = plus(today(), -1); await who.acc.no(400, '/books/close', { until: today() }, /days that are over/); await who.acc.ok('/books/close', { until: day }); const b = { category: 'Rent', amount: '1', method: 'Cash', date: day };
  const n = db.get('SELECT COUNT(*) c FROM expenses').c; await who.acc.no(400, '/expenses', b, /closed until/); assert.equal(db.get('SELECT COUNT(*) c FROM expenses').c, n, 'the record is not saved either'); await who.acc.no(400, '/payments', { party_id: party('Alpha'), direction: 'in', amount: '1', method: 'Cash', date: day }, /closed until/); await who.acc.no(400, '/entries/transfer', { from: acc('cash'), to: acc('bank'), amount: '1', date: day }, /closed until/);
  await who.acc.no(403, '/books/open', { until: '', reason: 'x' }); await who.manager.no(400, '/books/open', { until: '' }); await who.manager.ok('/books/open', { until: '', reason: 'Late invoice' }); await who.acc.ok('/expenses', b); sound();
});
test('any mix of actions keeps the books equal to the lists', async () => {
  let seed = 7; const rnd = k => (seed = seed * 48271 % 2147483647) % k, jobs = []; for (let i = 0; i < 4; i++) jobs.push(await agreed(`Mix ${i}`, { price: 100 + rnd(900) / 7, customer: i % 2 ? 'Beta' : 'Alpha', qty: 3 + rnd(500) }));
  for (let i = 0; i < 120; i++) {
    const id = jobs[rnd(jobs.length)], c = job(id).customer_id, vs = db.all('SELECT i.* FROM invoices i JOIN invoice_jobs j ON j.invoice_id=i.id WHERE j.order_id=? AND void_date IS NULL', id), v = vs[rnd(vs.length || 1)], cents = k => ((1 + rnd(k)) / 100).toFixed(2), m = who.manager;
    await [() => m.req(`/orders/${id}/invoice`, { how: 'percent', percent: String(1 + rnd(60)) }), () => m.req(`/orders/${id}/invoice`, { how: 'amount', amount: cents(20000) }), () => m.req(`/orders/${id}/invoice`, { how: 'qty', [`q_${db.get('SELECT id FROM items WHERE order_id=?', id).id}`]: String(1 + rnd(200)) }), () => m.req(`/orders/${id}/invoice`, { how: 'all' }), () => m.req('/payments', { party_id: c, direction: rnd(5) ? 'in' : 'out', amount: cents(30000), method: 'Cash', date: today(), ...[{}, { order_id: id }, v ? { invoice_id: v.id } : {}][rnd(3)] }),
      () => v && m.req(`/invoices/${v.id}/credit`, { how: ['amount', 'rest'][rnd(2)], amount: cents(5000), code: 'DL8.61.1.C', reason: 'r' }), () => v && m.req(`/invoices/${v.id}/void`, { code: 'DL8.61.1.A', reason: 'r' }), () => { const y = db.get('SELECT id FROM payments WHERE party_id=? AND voided=0 ORDER BY id DESC', c); return y && m.req(`/payments/${y.id}/void`, x); }][rnd(8)]();
    const l = leftOf(db, job(id)); assert.ok(l.net >= 0 && l.sub >= 0 && l.discount >= 0 && l.rows.every(r => r.left >= 0 && r.pieces >= 0), JSON.stringify(l));
    if (i % 10 === 0) sound();
  }
  sound();
});
test('a database of version 7 gets books that agree with its balances', () => {
  const path = join(dir, 'v7.db'), d = new DatabaseSync(path); d.exec('PRAGMA foreign_keys=OFF'); d.exec(SCHEMA); for (const m of MIGRATIONS.slice(0, 5)) d.exec(m);
  d.exec(`PRAGMA user_version=7; INSERT INTO settings VALUES('decimals','2'),('vat','5');
    INSERT INTO users(id,username,name,role,pass) VALUES(1,'u','U','admin','x'); INSERT INTO parties(id,kind,name,opening,created) VALUES(1,'customer','C',50000,'2025-01-01'),(2,'supplier','S',10000,'2025-01-01');
    INSERT INTO sales_orders(id,title,date) VALUES(1,'O','2025-02-01'); INSERT INTO orders(id,so_id,customer_id,title,date,status,vat_rate,discount) VALUES(1,1,1,'J','2025-02-01','delivered',5,0); INSERT INTO items(id,order_id,type,description,qty,spec,cost,price) VALUES(1,1,'other','I',10,'{}',1000,100000);
    INSERT INTO materials(id,name,unit) VALUES(1,'M','sheet'); INSERT INTO moves(id,material_id,kind,qty,value,payable,supplier_id,order_id,date,user_id) VALUES(1,1,'purchase',10,20000,20000,2,NULL,'2025-02-01',1),(2,1,'use',-4,-8000,0,NULL,1,'2025-02-02',1);
    INSERT INTO invoices(id,no,order_id,customer_id,date,net,vat,total,snapshot,uuid,void_date,void_reason,void_code) VALUES(1,1,1,1,'2025-02-03',100000,5000,105000,'{"items":[],"vat_rate":5,"t":{"sub":100000,"discount":0,"net":100000,"vat":5000,"total":105000}}','a','2025-02-04','r','DL8.61.1.A'),(2,2,1,1,'2025-02-05',100000,5000,105000,'{"items":[],"vat_rate":5,"t":{"sub":100000,"discount":0,"net":100000,"vat":5000,"total":105000}}','b',NULL,NULL,NULL);
    INSERT INTO payments(id,party_id,order_id,direction,amount,method,date,user_id,voided) VALUES(1,1,1,'in',30000,'Cash','2025-02-06',1,0),(2,1,1,'in',99000,'Card','2025-02-06',1,1),(3,2,NULL,'out',5000,'Cheque','2025-02-07',1,0); INSERT INTO expenses(id,date,category,amount,method,user_id) VALUES(1,'2025-02-08','Rent',7000,'Cash',1);`); d.close();
  const up = openDb(path), p = id => up.get('SELECT * FROM parties WHERE id=?', id); assert.equal(up.get('PRAGMA user_version').user_version, 10); assert.deepEqual(up.all('PRAGMA foreign_key_check'), []); assert.deepEqual(unposted(up), []);
  assert.equal(balanceAt(up, 'customers'), 125000); assert.equal(ledger(up, p(1)).at(-1).balance, 125000); assert.equal(-balanceAt(up, 'suppliers'), 25000); assert.equal(ledger(up, p(2)).at(-1).balance, 25000); assert.equal(balanceAt(up, 'stock'), 12000); assert.equal(balanceAt(up, 'cash'), 23000); assert.equal(balanceAt(up, 'bank'), -5000);
  const r = report(up, '2025-01-01', '2025-12-31'); assert.deepEqual([r.sales, r.materials, r.expenses, r.profit], [100000, 8000, 7000, 85000]); assert.equal(leftOf(up, up.get('SELECT * FROM orders WHERE id=1')).net, 0); assert.equal(settle(up, 1).invoices[0].open, 75000); up.close();
  const again = openDb(path), n = again.get('SELECT COUNT(*) c FROM journals').c; again.close(); const third = openDb(path); assert.equal(third.get('SELECT COUNT(*) c FROM journals').c, n, 'opening again adds nothing'); third.close();
});
