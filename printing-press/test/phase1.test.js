import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, SCHEMA } from '../src/db.js';
import { createApp } from '../src/app.js';
import { charge, currentRates, parseCsv, toCsv, unitFactors } from '../src/masters.js';
import { DEFAULT_CAPS, CAPS, ROLES } from '../src/util.js';

const dir = mkdtempSync(join(tmpdir(), 'press-test-')), db = openDb(':memory:');
let server, base;
class Client {
  async send(path, body, method = body ? 'POST' : 'GET') {
    const r = await fetch(base + path, { redirect: 'manual', method, body, headers: { cookie: this.cookie ?? '' } });
    const c = r.headers.getSetCookie().find(x => x.startsWith('sid=')); if (c) this.cookie = c.split(';')[0];
    return { status: r.status, to: r.headers.get('location'), text: await r.text() };
  }
  req(path, body) { return this.send(path, body && new URLSearchParams(body)); }
  async ok(path, body) { const r = await this.req(path, body); assert.equal(r.status, body ? 302 : 200, `${path}: ${/<h1>(.*?)<\/h1>/.exec(r.text)?.[1]}`); return r; }
  csv(path, text) { const f = new FormData(); f.append('file', new Blob([text]), 'x.csv'); return this.send(path, f); }
}
const who = {}, id = n => db.get('SELECT id FROM users WHERE username=?', n).id;
const job = async (c, o) => { const { to } = await c.ok('/orders/new', o); await c.ok(`${to}/items/new`, { type: 'other', description: 'x', qty: '1', price: '1000', unitCost: '400', margin: '0' }); return to; };
before(async () => {
  await new Promise(r => { server = createApp(db, { setupCode: '1', filesDir: join(dir, 'files') }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  who.admin = new Client();
  await who.admin.ok('/setup', { code: '1', name: 'Press', currency: 'AED', decimals: '2', vat: '5', timezone: 'Asia/Dubai', admin: 'A', username: 'admin', password: 'longpass1' });
  await who.admin.ok('/branches', { name: 'Sharjah' }); // 2
  for (const [u, role, branch_id = ''] of [['manager', 'manager'], ['orders', 'orders'], ['orders2', 'orders', '2'], ['production', 'production'], ['production2', 'production', '2'], ['account2', 'accountant', '2'], ['store', 'storekeeper'], ['buyer', 'purchaser'], ['sales', 'sales']]) {
    await who.admin.ok('/users', { name: u, username: u, password: 'longpass1', role, branch_id });
    who[u] = new Client(); await who[u].ok('/login', { username: u, password: 'longpass1' });
  }
});
after(() => { server.close(); server.closeAllConnections(); db.close(); rmSync(dir, { recursive: true, force: true }); });

test('a version 2 database is upgraded in place, with a copy kept', () => {
  const path = join(dir, 'old.db'), raw = new DatabaseSync(path);
  raw.exec(`${SCHEMA} PRAGMA user_version=2; INSERT INTO parties(id,kind,name,created) VALUES(7,'customer','Old Co','2026-01-01');
    INSERT INTO users(id,username,name,role,pass,commission) VALUES(5,'u','U','sales','x',4); INSERT INTO orders(id,customer_id,title,date,vat_rate,salesman_id) VALUES(9,7,'Old job','2026-01-01',5,5);
    INSERT INTO status_log(order_id,status,user_id,at) VALUES(9,'quote',5,'2026-01-01');`);
  raw.close();
  for (let i = 0; i < 2; i++) {
    const d = openDb(path);
    assert.deepEqual({ ...d.get('SELECT o.title, o.branch_id, u.name, u.commission, p.active FROM orders o JOIN users u ON u.id=o.salesman_id JOIN parties p ON p.id=o.customer_id') }, { title: 'Old job', branch_id: 1, name: 'U', commission: 4, active: 1 });
    assert.equal(d.get('PRAGMA foreign_keys').foreign_keys, 1);
    assert.throws(() => d.run('INSERT INTO sessions VALUES(?,?,?)', 'a', 999, 1), /FOREIGN KEY/);
    d.close();
  }
  assert.ok(existsSync(`${path}.v2.bak`));
});

test('staff tied to a branch see only that branch', async () => {
  const main = await job(who.orders, { new_customer: 'Main Co', title: 'Main job', branch_id: '1' }).then(p => p), other = await job(who.orders2, { new_customer: 'Sharjah Co', title: 'Sharjah job', branch_id: '1' });
  assert.equal(db.get("SELECT branch_id b FROM orders WHERE title='Sharjah job'").b, 2, 'the branch of the person, not of the form');
  for (const o of [main, other]) await who.manager.ok(`${o}/status`, { status: 'design' });
  for (const p of ['', '/ticket', '/edit', '/quote']) assert.equal((await who.orders2.req(main + p)).status, 403, p);
  for (const p of ['/status', '/plan', '/use', '/items/new', '/items/1/delete', '/assign', '/edit', '/designs']) assert.ok([403, 404].includes((await who.orders2.req(main + p, { status: 'printing', h_design: '1' })).status), p);
  assert.equal((await who.orders2.req('/designs', { order_id: main.split('/').at(-1), title: 'x', kind: 'Box' })).status, 404);
  for (const p of ['/', '/orders', '/plan', '/search?q=job', '/customers/1']) assert.ok(!(await who.orders2.ok(p)).text.includes('Main job'), p);
  assert.ok((await who.manager.ok('/search?q=job')).text.includes('Sharjah job'));
  await who.manager.ok(`${main}/invoice`, { a: 1 });
  for (const p of ['/invoices/1', '/invoices/1/xml']) assert.equal((await who.account2.req(p)).status, 404, p);
  assert.ok(!(await who.account2.ok('/einvoices')).text.includes('Main Co'));
  assert.equal((await who.account2.req('/payments', { party_id: 1, order_id: 1, direction: 'in', amount: '1', method: 'Cash', date: '2026-01-01' })).status, 400);
});

test('permissions can be changed per role, but nobody can be given settings', async () => {
  assert.equal((await who.store.req('/machines')).status, 403);
  await who.admin.ok('/permissions', { role: 'storekeeper', alljobs: '1', stock: '1', plan: '1', settings: '1' });
  await who.store.ok('/machines');
  assert.equal((await who.store.req('/settings')).status, 403);
  assert.equal((await who.store.req('/permissions')).status, 403);
  await who.admin.ok('/permissions/reset', { role: 'storekeeper' });
  assert.equal((await who.store.req('/machines')).status, 403);
  assert.equal((await who.admin.req('/permissions', { role: 'customer', prices: '1' })).status, 400);
  assert.equal((await who.manager.req('/permissions', { role: 'manager' })).status, 403);
  for (const [r, caps] of Object.entries(DEFAULT_CAPS)) { assert.ok(r in ROLES); for (const c of caps.split(' ').filter(Boolean)) assert.ok(c in CAPS, `${r} ${c}`); }
});

test('machines: checks, hidden cost, history', async () => {
  const m = { name: 'SM 74', kind: 'Offset press', status: 'working', max_w: '74', max_h: '52', print_w: '73', hour_rate: '250', colours: '4' };
  assert.equal((await who.buyer.req('/machines', { ...m, print_w: '80' })).status, 400);
  assert.equal((await who.buyer.req('/machines', { ...m, colours: '4.5' })).status, 400);
  await who.manager.ok('/machines', m);
  assert.equal((await who.manager.req('/machines', m)).status, 400, 'same name twice');
  assert.ok(!/250/.test((await who.production.ok('/machines/1')).text), 'production sees no cost');
  assert.equal((await who.production.req('/machines/1', m)).status, 403);
  await who.manager.ok('/machines/1', { ...m, status: 'broken' });
  assert.match((await who.manager.ok('/machines/1')).text, /working → broken/);
  assert.equal((await who.admin.req('/branches/1/active', { a: 1 })).status, 302);
  assert.equal((await who.admin.req('/branches/2/active', { a: 1 })).status, 400, 'one branch must stay');
  await who.admin.ok('/branches/1/active', { a: 1 });
});

test('rates keep their history and start on their date', async () => {
  await who.manager.ok('/suppliers', { name: 'Foil Co', services: 'Foiling', lead_days: '3' });
  const op = db.get("SELECT id FROM operations WHERE name='Offset printing'").id, r = { operation_id: op, basis: 'kclick', setup: '50', run: '12.5', minimum: '100', starts: '2026-01-01' };
  await who.manager.ok('/rates', r); await who.manager.ok('/rates', { ...r, run: '20', starts: '2026-06-01' }); await who.manager.ok('/rates', { ...r, run: '99', starts: '2030-01-01' });
  const at = d => currentRates(db, d).map(x => x.run / 1e6);
  assert.deepEqual([at('2025-12-31'), at('2026-05-31'), at('2026-06-01')], [[], [12.5], [20]]);
  assert.deepEqual([1000, 10000].map(q => charge(currentRates(db, '2026-01-02')[0], q)), [100000, 175000], 'minimum, then setup plus running cost');
  assert.equal(charge({ basis: 'job', setup: 0, run: 30e6, minimum: 0 }, 5000), 30000);
  assert.equal(charge({ basis: 'click', setup: 0, run: 12500, minimum: 0 }, 1000), 12500, 'a rate of 0.0125 is not rounded');
  assert.equal((await who.orders.req('/rates')).status, 403);
});

test('units: kg, tonnes, reams, metres and rolls only where the sizes allow it', async () => {
  const sheet = unitFactors({ form: 'sheet', gsm: 300, width: 70, height: 100, pack_qty: 100 }); // 0.21 kg a sheet
  assert.ok(Math.abs(sheet.kg - 1 / 0.21) < 1e-9 && Math.abs(sheet.tonne - 1000 / 0.21) < 1e-6 && sheet.pack === 100);
  assert.deepEqual(unitFactors({ form: 'roll', width: 320, roll_length: 50 }), { base: 1, metre: 3.2, roll: 160 });
  assert.deepEqual(unitFactors({ form: 'sheet', gsm: 300 }), { base: 1 });
  assert.deepEqual(unitFactors({ form: 'other', gsm: 300, width: 70, height: 100 }), { base: 1 });
  await who.manager.ok('/stock', { name: 'Board 300', form: 'sheet', gsm: '300', width: '70', height: '100' });
  await who.buyer.ok('/stock/1/purchase', { supplier_id: db.get("SELECT id FROM parties WHERE kind='supplier'").id, qty: '210', in: 'kg', total: '900', date: '2026-01-01' });
  assert.equal(db.get('SELECT SUM(qty) q FROM moves').q, 1000);
  assert.equal((await who.buyer.req('/stock/1/purchase', { supplier_id: 3, qty: '1', in: 'roll', total: '1', date: '2026-01-01' })).status, 400);
});

test('credit limit: approval needs the right to go over it', async () => {
  await who.manager.ok('/customers', { name: 'Limited', type: 'trade', credit_limit: '1500', credit_days: '30' });
  const c = db.get("SELECT id FROM parties WHERE name='Limited'").id;
  await who.orders.ok(`/customers/${c}`, { name: 'Limited', credit_limit: '999999' });
  assert.equal(db.get('SELECT credit_limit v FROM parties WHERE id=?', c).v, 1500000, 'the order desk cannot raise it');
  const [a, b] = [await job(who.orders, { customer_id: c, title: 'a' }), await job(who.orders, { customer_id: c, title: 'b' })]; // 1,050 each with VAT
  await who.orders.ok(`${a}/status`, { status: 'design' });
  assert.match((await who.orders.ok(`${b}/status`, { status: 'design' })).to, /quotations/, 'asks for approval instead of starting');
  assert.equal(db.get('SELECT status v FROM orders WHERE id=?', b.split('/').at(-1)).v, 'quote');
  await who.manager.ok(`${b}/status`, { status: 'design' });
  await who.manager.ok(`${a}/invoice`, { a: 1 });
  const d = JSON.parse(db.get('SELECT snapshot FROM invoices ORDER BY id DESC').snapshot), today = db.get('SELECT date FROM invoices ORDER BY id DESC').date;
  assert.equal((Date.parse(d.due) - Date.parse(today)) / 864e5, 30);
});

test('CSV: round trip, all or nothing, no formulas, no hidden columns', async () => {
  assert.deepEqual(parseCsv(toCsv([['a"b', 'c,d'], ['x\ny', 5]])), [['a"b', 'c,d'], ['x\ny', '5']]);
  assert.deepEqual(parseCsv('name;phone\r\nA;1\r\n\r\n'), [['name', 'phone'], ['A', '1']]);
  assert.match(toCsv([['=HYPERLINK(1)', '-5', '+971 4 1']]), /'=HYPERLINK\(1\),-5,\+971 4 1/);
  const names = () => db.all('SELECT name FROM machines ORDER BY id').map(x => x.name);
  assert.equal((await who.manager.csv('/csv/machines', 'name,kind\nGood,Cutting\nBad,Nonsense\n')).status, 400);
  assert.deepEqual(names(), ['SM 74'], 'nothing saved');
  assert.equal((await who.manager.csv('/csv/machines', 'id,name,kind,speed\n1,SM 74 old,Offset press,9000\n,Polar,Cutting,\n')).status, 302);
  assert.deepEqual({ ...db.get('SELECT name,speed,hour_rate,max_w FROM machines WHERE id=1') }, { name: 'SM 74 old', speed: 9000, hour_rate: 250000, max_w: 74 }, 'columns not in the file stay');
  assert.deepEqual(names(), ['SM 74 old', 'Polar']);
  assert.equal((await who.manager.csv('/csv/customers', `id,name\n${db.get("SELECT id FROM parties WHERE kind='supplier'").id},Stolen\n`)).status, 400, 'a supplier is not a customer');
  assert.ok(!/hour_rate/.test((await who.buyer.ok('/csv/machines')).text));
  assert.equal((await who.orders.req('/csv/customers')).status, 403);
  assert.equal((await who.buyer.req('/csv/users')).status, 404);
  assert.deepEqual(readdirSync(join(dir, 'files')), [], 'uploads are not kept');
});

test('change log: who, what, no passwords', async () => {
  await who.admin.ok(`/users/${id('sales')}`, { name: 'Sales Person', role: 'sales', password: 'newsecret1', commission: '7' });
  const a = db.get('SELECT * FROM audit ORDER BY id DESC'), d = JSON.parse(a.changes)[0].diff;
  assert.deepEqual([a.user_id, a.path, d.commission, d.pass], [1, `/users/${id('sales')}`, [0, 7], ['', '***']]);
  assert.equal(db.get("SELECT COUNT(*) c FROM audit WHERE body LIKE '%secret%' OR body LIKE '%longpass%' OR changes LIKE '%:%$%' OR body LIKE '%password%'").c, 0);
  assert.equal(db.get("SELECT COUNT(*) c FROM audit WHERE path='/login' AND user_id=?", id('manager')).c, 1);
  const before = db.get('SELECT COUNT(*) c FROM audit').c;
  await who.orders.req('/machines', { name: 'x' });
  assert.equal(db.get('SELECT COUNT(*) c FROM audit').c, before, 'refused changes are not listed as done');
  assert.match((await who.manager.ok('/audit?q=commission')).text, /commission: 0 → 7/);
  assert.equal((await who.orders.req('/audit')).status, 403);
  const o = await job(who.orders, { new_customer: 'Log Co', title: 'Log job' }), item = db.get('SELECT MAX(id) id FROM items').id;
  await who.orders.ok(`${o}/items/${item}/delete`, { a: 1 });
  const gone = JSON.parse(db.get('SELECT changes FROM audit ORDER BY id DESC').changes)[0];
  assert.deepEqual([gone.table, gone.id, gone.gone, gone.diff.price[0]], ['items', item, true, 1000000]);
  assert.match((await who.manager.ok('/audit')).text, /items \d+<\/b> removed/);
});

test('home and job page lead to the next step for each role', async () => {
  const o = await job(who.orders, { new_customer: 'Flow Co', title: 'Flow job' }), next = async (u, re) => assert.match((await who[u].ok(o)).text, re, u);
  await next('orders', /Customer agreed, start the job/);
  await who.orders.ok(`${o}/status`, { status: 'design' });
  await next('orders', /Make the job card.*Add mockup/s); await next('production', /Nothing for you to do/);
  await who.orders.ok(`${o}/status`, { status: 'printing' });
  assert.match((await who.production.ok('/')).text, /Flow job.*Yes, send to finishing/s);
  for (const s of ['finishing', 'ready', 'delivered']) await who.production.ok(`${o}/status`, { status: s });
  await next('manager', /delivered but not invoiced/); assert.ok(!/invoice/i.test((await who.production.ok(o)).text));
  await who.manager.ok(`${o}/invoice`, { a: 1 }); await next('manager', /still has to pay/);
  await who.manager.ok('/payments', { party_id: db.get("SELECT id FROM parties WHERE name='Flow Co'").id, order_id: o.split('/').at(-1), direction: 'in', amount: '1050', method: 'Cash', date: '2026-01-01' });
  await next('manager', /This job is complete/);
  await who.sales.ok('/login', { username: 'sales', password: 'newsecret1' }); // the password reset above signed them out
  for (const u of Object.keys(who)) await who[u].ok('/');
});
