import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { report } from '../src/admin.js';
import { ledger, receivables, payables } from '../src/parties.js';

const db = openDb(':memory:');
let server, base;
class Client {
  async req(path, body, headers = {}) {
    const r = await fetch(base + path, { redirect: 'manual', method: body ? 'POST' : 'GET', body: body && new URLSearchParams(body), headers: { cookie: this.cookie ?? '', ...headers } });
    const c = r.headers.getSetCookie()[0]; if (c) this.cookie = c.split(';')[0];
    return { status: r.status, to: r.headers.get('location'), text: await r.text() };
  }
  async ok(path, body) { const r = await this.req(path, body); assert.ok(r.status === (body ? 302 : 200), `${path}: ${r.status} ${/<h1>(.*?)<\/h1>/.exec(r.text)?.[1]}`); return r; }
}
const admin = new Client(), worker = new Client(), office = new Client();
const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format();
const setup = { code: '1234', name: 'مطبعة', currency: 'AED', decimals: '2', vat: '15', timezone: 'Asia/Dubai', admin: 'م', username: 'boss', password: 'longpass1' };

const files = mkdtempSync(join(tmpdir(), 'press-test-'));
before(async () => {
  await new Promise(r => { server = createApp(db, { setupCode: '1234', filesDir: files }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); rmSync(files, { recursive: true, force: true }); });

test('setup needs the code and runs once', async () => {
  assert.equal((await admin.req('/setup', { ...setup, code: 'x' })).status, 403);
  await admin.ok('/setup', setup);
  assert.equal((await new Client().req('/setup', setup)).status, 403);
  assert.equal((await new Client().req('/orders')).to, '/login');
});

test('order to invoice to payment, with stock, ledgers and profit', async () => {
  await admin.ok('/users', { name: 'ع', username: 'worker', password: 'longpass1', role: 'production' });
  await admin.ok('/users', { name: 'ك', username: 'office', password: 'longpass1', role: 'manager' });
  await worker.ok('/login', { username: 'worker', password: 'longpass1' });
  await office.ok('/login', { username: 'office', password: 'longpass1' });
  await office.ok('/customers', { name: '<b>عميل</b>', opening: '50' }); // id 1
  await office.ok('/suppliers', { name: 'مورد' }); // id 2
  await office.ok('/stock', { name: 'فلكس', unit: 'م²', min_qty: '5', qty: '10', cost: '4' });
  await office.ok('/stock/1/purchase', { supplier_id: 2, qty: '10', total: '60', date: day() }); // avg 5
  await office.ok('/orders/new', { customer_id: 1, title: 'لوحة' });
  assert.equal((await office.req('/orders/1/status', { status: 'design' })).status, 400, 'no items');
  await office.ok('/orders/1/items/new', { type: 'flex', description: 'بنر', material_id: 1, qty: '٢', w: '2', h: '1', matPrice: '5', inkPrice: '5', waste: '0', finishUnit: '0', finishFixed: '0', margin: '100', price: '' });
  const item = db.get('SELECT * FROM items'); // area 4: cost 40, price 80
  assert.deepEqual([item.cost, item.price, item.material_qty], [40000, 80000, 4]);
  assert.equal((await office.req('/orders/1/invoice', {a:1})).status, 400, 'quotes are not invoiced');
  await office.ok('/orders/1/status', { status: 'design' });
  await office.ok('/orders/1/use', { material_id: 1, qty: 4, item_id: item.id });
  assert.equal((await office.req('/orders/1/use', { material_id: 1, qty: 4, item_id: item.id })).status, 400, 'no double issue');
  assert.equal((await office.req('/orders/1/use', { material_id: 1, qty: 17 })).status, 400, 'cannot exceed stock');
  await office.ok('/payments', { party_id: 1, order_id: 1, direction: 'in', amount: '30', method: 'Cash', date: day() });
  await office.ok('/orders/1/invoice', { a: 1 });
  assert.equal((await office.req('/orders/1/invoice', { a: 1 })).status, 400);
  assert.equal((await office.req(`/orders/1/items/${item.id}/delete`, { a: 1 })).status, 400, 'locked by invoice');
  assert.equal(db.get('SELECT total FROM invoices').total, 92000);
  assert.equal(receivables(db), 50000 + 92000 - 30000);
  assert.equal(payables(db), 60000);
  await office.ok('/expenses', { category: 'Rent', amount: '10', method: 'Cash', date: day() });
  const r = report(db, day(), day());
  assert.deepEqual([r.sales, r.vat, r.materials, r.expenses, r.profit, r.cashIn, r.cashOut], [80000, 12000, 20000, 10000, 50000, 30000, 10000]);
  const page = await office.ok('/customers/1');
  assert.ok(!page.text.includes('<b>عميل</b>'), 'names are escaped');
});

test('voiding an invoice restores the balance and frees the order', async () => {
  assert.equal((await worker.req('/invoices/1/void', { reason: 'x' })).status, 403);
  await admin.ok('/invoices/1/void', { reason: 'خطأ', code: 'DL8.61.1.A' });
  const p = db.get('SELECT * FROM parties WHERE id=1');
  assert.equal(ledger(db, p).at(-1).balance, 20000);
  assert.equal(receivables(db), 20000);
  assert.equal(report(db, day(), day()).sales, 0);
  await office.ok('/orders/1/invoice', { a: 1 });
  assert.equal(db.get('SELECT MAX(no) v FROM invoices').v, 2);
});

test('stock count and reversals', async () => {
  const stock = () => ({ ...db.get('SELECT SUM(qty) q, SUM(value) v FROM moves') });
  assert.deepEqual(stock(), { q: 16, v: 80000 });
  await office.ok('/stock/1/count', { qty: '15' });
  assert.deepEqual(stock(), { q: 15, v: 75000 });
  const buy = db.get("SELECT id FROM moves WHERE kind='purchase'").id;
  await office.ok(`/moves/${buy}/reverse`, { a: 1 });
  assert.equal(payables(db), 0);
  assert.equal(stock().q, 5);
  assert.equal((await office.req(`/moves/${buy}/reverse`, { a: 1 })).status, 400);
});

test('production staff see no prices and cannot reach money pages', async () => {
  for (const p of ['/customers', '/suppliers', '/expenses', '/reports', '/settings', '/backup', '/einvoices', '/invoices/1/xml', '/invoices/1', '/orders/1/quote', '/orders/new']) assert.equal((await worker.req(p)).status, 403, p);
  assert.equal((await worker.req('/payments', { party_id: 1 })).status, 403);
  for (const p of ['/', '/orders', '/orders/1', '/orders/1/ticket', '/stock', '/stock/1']) {
    const t = (await worker.ok(p)).text;
    assert.ok(!/AED|80\.00|92\.00/.test(t), `${p} leaks money`);
  }
  await worker.ok('/orders/1/status', { status: 'printing' });
  assert.equal((await worker.req('/orders/1/status', { status: 'cancelled' })).status, 403);
});

test('every admin page renders; backup holds database and files', async () => {
  for (const p of ['/', '/orders', '/orders?q=1&status=printing', '/orders/new', '/orders/1', '/quotations/1/print', '/orders/1/ticket', '/invoices/1', '/invoices/2', '/customers/1', '/suppliers/2', '/stock/1', '/expenses', '/einvoices', '/reports', '/settings', '/users/2', '/password', '/plan', '/dies', '/purchasing', '/sales']) await admin.ok(p);
  await admin.ok('/orders/new', { customer_id: 1, title: 'ب' });
  for (const t of ['offset', 'flex', 'digital', 'packaging', 'other']) await admin.ok(`/orders/2/items/new?type=${t}`);
  const backup = (await admin.ok('/backup')).text;
  assert.ok(backup.startsWith('press.db') && backup.includes('SQLite format 3') && backup.includes('press-test-'));
});

test('cross-site posts, disabled users and password guessing are refused', async () => {
  assert.equal((await admin.req('/expenses', { a: 1 }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await admin.req('/expenses', { a: 1 }, { 'sec-fetch-site': 'cross-site' })).status, 403);
  await admin.ok('/users/2/toggle', { a: 1 });
  assert.equal((await worker.req('/')).to, '/login');
  const c = new Client();
  for (let i = 0; i < 8; i++) assert.equal((await c.req('/login', { username: 'boss', password: 'wrong' })).status, 401);
  assert.equal((await c.req('/login', { username: 'boss', password: 'longpass1' })).status, 429);
});
