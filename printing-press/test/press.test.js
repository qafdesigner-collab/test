import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { matchDies } from '../src/designs.js';
import { schedule, calendar, buildPlan } from '../src/plan.js';
import { salesOf } from '../src/sales.js';
import { payables } from '../src/parties.js';

const db = openDb(':memory:'), dir = mkdtempSync(join(tmpdir(), 'press-test-'));
const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format();
const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(100)]), JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(50)]);
let server, base;
class Client {
  async send(path, body, method = body ? 'POST' : 'GET') {
    const r = await fetch(base + path, { redirect: 'manual', method, body, headers: { cookie: this.cookie ?? '' } });
    const c = r.headers.getSetCookie()[0]; if (c) this.cookie = c.split(';')[0];
    return { status: r.status, to: r.headers.get('location'), headers: r.headers, text: await r.text() };
  }
  req(path, body) { return this.send(path, body && new URLSearchParams(body)); }
  async ok(path, body) { const r = await this.req(path, body); assert.equal(r.status, body ? 302 : 200, `${path}: ${/<h1>(.*?)<\/h1>/.exec(r.text)?.[1]}`); return r; }
  upload(path, name, bytes, thumb) { const f = new FormData(); f.append('file', new Blob([bytes]), name); if (thumb) f.append('thumb', new Blob([thumb]), 't.jpg'); return this.send(path, f); }
}
const who = {};
before(async () => {
  await new Promise(r => { server = createApp(db, { setupCode: '1', filesDir: dir }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  who.admin = new Client();
  await who.admin.ok('/setup', { code: '1', name: 'Press', currency: 'AED', decimals: '2', vat: '5', timezone: 'Asia/Dubai', admin: 'A', username: 'admin', password: 'longpass1' });
  for (const [name, role] of [['manager', 'manager'], ['orders', 'orders'], ['accountant', 'accountant'], ['designer', 'designer'], ['designer2', 'designer'], ['production', 'production'], ['die', 'die'], ['sales', 'sales'], ['sales2', 'sales']]) {
    await who.admin.ok('/users', { name, username: name, password: 'longpass1', role });
    if (role === 'sales') db.run('UPDATE users SET commission=5 WHERE username=?', name); // as in a database from before commission rules
    who[name] = new Client(); await who[name].ok('/login', { username: name, password: 'longpass1' });
  }
  await who.orders.ok('/customers', { name: 'Alpha' }); await who.orders.ok('/customers', { name: 'Beta' }); await who.accountant.ok('/suppliers', { name: 'Paper Co' }); // 1, 2, 3
  for (const [name, c] of [['alpha', 1], ['beta', 2]]) {
    await who.manager.ok(`/customers/${c}/logins`, { username: name, password: 'longpass1' });
    who[name] = new Client(); await who[name].ok('/login', { username: name, password: 'longpass1' });
  }
  const id = n => db.get('SELECT id FROM users WHERE username=?', n).id;
  await who.orders.ok('/orders/new', { customer_id: 1, title: 'Alpha box', due: '2030-01-10', designer_id: id('designer'), salesman_id: id('sales') });
  await who.orders.ok('/orders/new', { customer_id: 2, title: 'Beta box', designer_id: id('designer2'), salesman_id: id('sales2') });
  for (const o of [1, 2]) { await who.orders.ok(`/orders/${o}/items/new`, { type: 'other', description: 'Box', qty: '1', price: '500', unitCost: '100', margin: '0' }); await who.orders.ok(`/orders/${o}/status`, { status: 'design' }); }
});
after(() => { server.close(); server.closeAllConnections(); db.close(); rmSync(dir, { recursive: true, force: true }); });

test('mockups, logos and die lines: who may upload and who may open', async () => {
  await who.designer.ok('/designs', { order_id: 1, title: 'Sweet box', kind: 'Box' }); // design 1
  await who.designer2.ok('/designs', { order_id: 2, title: 'Date box', kind: 'Box' }); // design 2
  await who.die.ok('/dies', { name: 'Box die', kind: 'Box', l: '15.55', w: '10', h: '5' });
  assert.equal((await who.designer.upload('/upload/mockup/1', 'a.png', PNG, JPG)).status, 302); // file 1
  assert.equal((await who.designer.upload('/upload/dieline/1', 'die.dxf', Buffer.from('0\nSECTION'))).status, 302); // file 2
  assert.equal((await who.designer.upload('/upload/logo/1', 'l.png', PNG)).status, 302); // file 3
  for (const u of ['production', 'accountant', 'sales', 'die']) assert.equal((await who[u].upload('/upload/mockup/1', 'a.png', PNG)).status, 403, u);
  assert.equal((await who.alpha.upload('/upload/mockup/1', 'a.png', PNG)).to, '/portal');
  assert.equal((await who.designer.upload('/upload/mockup/1', 'a.png', Buffer.from('<script>'))).status, 400, 'the content decides, not the name');

  assert.equal((await who.alpha.req('/files/1')).status, 200);
  assert.equal((await who.alpha.req('/files/1?thumb=1')).headers.get('content-type'), 'image/jpeg');
  assert.equal((await who.alpha.req('/files/2')).status, 404, 'customers never get a die line');
  assert.equal((await who.beta.req('/files/1')).status, 404, 'another customer');
  assert.equal((await who.beta.req('/files/3')).status, 404);
  for (const u of ['designer', 'production', 'die']) assert.equal((await who[u].req('/files/2')).status, 200, u);
  for (const u of ['sales', 'orders', 'accountant']) assert.equal((await who[u].req('/files/2')).status, u === 'orders' ? 200 : 404, u);
  assert.match((await who.die.req('/files/2')).headers.get('content-disposition'), /^attachment/);
  assert.equal((await who.sales.req('/files/1')).status, 200);
  assert.equal((await who.sales2.req('/files/1')).status, 404);
  assert.equal((await who.sales2.req('/designs/1')).status, 404);
  assert.equal((await new Client().req('/files/1')).to, '/login');
});

test('size limit and broken uploads leave nothing behind', async () => {
  assert.equal((await who.admin.req('/settings/uploads', { mockup_mb: '151' })).status, 400);
  await who.admin.ok('/settings/uploads', { mockup_mb: '1' });
  const count = readdirSync(dir).length, big = Buffer.concat([PNG, Buffer.alloc(1024 * 1024)]);
  assert.equal((await who.designer.upload('/upload/mockup/1', 'big.png', big)).status, 413);
  assert.equal((await who.designer.send('/upload/mockup/1', 'x', 'POST')).status, 400);
  await new Promise(done => {
    const s = connect(server.address().port, '127.0.0.1', () => {
      s.write(`POST /upload/mockup/1 HTTP/1.1\r\nHost: x\r\nCookie: ${who.designer.cookie}\r\nContent-Type: multipart/form-data; boundary=b\r\nContent-Length: 90000\r\n\r\n--b\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\n\r\npartial`);
      setTimeout(() => { s.destroy(); setTimeout(done, 200); }, 200);
    });
  });
  assert.equal(readdirSync(dir).length, count);
  await who.admin.ok('/settings/uploads', { mockup_mb: '150' });
  assert.equal((await who.designer.upload('/upload/mockup/1', 'big.png', big)).status, 302);
});

test('customers stay in their portal and see no dies, prices or other customers', async () => {
  await who.designer.ok('/designs/1/die', { die_id: 1 });
  for (const p of ['/', '/orders', '/orders/1', '/customers/1', '/dies', '/dies/1', '/dies/match?l=15', '/designs/1', '/stock', '/sales', '/plan', '/backup', '/Dies/1', '/portal/../dies']) assert.equal((await who.alpha.req(p)).to, '/portal', p);
  assert.equal((await who.alpha.req('/files/1/delete', { a: 1 })).to, '/portal');
  assert.equal(db.get('SELECT COUNT(*) c FROM files WHERE id=1').c, 1);
  const html = (await who.alpha.ok('/portal')).text;
  assert.ok(html.includes('Alpha box') && html.includes('Sweet box'));
  assert.ok(!/Beta|Date box|D-0001|500|AED|die/i.test(html.replace(/<head>.*?<\/head>/s, '')), 'nothing internal');
  assert.equal((await who.manager.req('/customers/1/logins', { username: 'admin', password: 'longpass1' })).status, 400, 'cannot take over a staff login');
  assert.equal((await who.orders.req('/customers/1/logins', { username: 'x', password: 'longpass1' })).status, 403);
});

test('dies: number, shared use, and suggestions for near sizes', async () => {
  const dies = [{ id: 1, l: 15.55, w: 10, h: 5 }, { id: 2, l: 10, w: 14.6, h: 5 }, { id: 3, l: 30, w: 20, h: 5 }], ids = (w, t = 1.5) => matchDies(dies, w, t).map(d => d.id);
  assert.deepEqual(ids({ l: 14.5 }), [2, 1], 'the example: 14.5 suggests the 15.55 die');
  assert.deepEqual(ids({ l: 10, w: 15.5, h: 5 }), [1, 2], 'length and width swap');
  assert.deepEqual(ids({ l: 14.5 }, 0.5), [2]);
  assert.deepEqual(ids({ l: 15, w: 10, h: 9 }), []);
  assert.deepEqual(ids({}), []);
  assert.deepEqual(JSON.parse((await who.designer.ok('/dies/match?l=14.5')).text).map(d => d.no), ['D-0001']);
  assert.deepEqual({ ...db.get('SELECT l,w,h FROM designs WHERE id=1') }, { l: 15.55, w: 10, h: 5 }, 'takes the size of the die');
  await who.designer2.ok('/designs/2', { title: 'Date box', kind: 'Box', l: '14.5', w: '10', h: '5', die_id: '' });
  assert.match((await who.designer2.ok('/designs/2')).text, /Recommended.*D-0001/s);
  await who.designer2.ok('/designs/2/die', { die_id: 1 });
  for (const u of ['designer', 'die', 'production']) { const page = (await who[u].ok('/dies/1')).text; assert.ok(page.includes('Alpha') && page.includes('Beta'), u); }
  assert.match((await who.production.ok('/orders/1/ticket')).text, /D-0001/);
  assert.equal((await who.sales.req('/dies/1')).status, 403);
});

test('staff see their own jobs and only the pages of their role', async () => {
  for (const [u, own, other] of [['designer', 1, 2], ['sales', 1, 2], ['designer2', 2, 1]]) {
    await who[u].ok(`/orders/${own}`);
    for (const p of ['', '/ticket']) assert.equal((await who[u].req(`/orders/${other}${p}`)).status, 403, `${u} ${p}`);
    const list = (await who[u].ok('/orders')).text + (await who[u].ok('/')).text;
    assert.ok(!list.includes(other === 1 ? 'Alpha' : 'Beta'), u);
  }
  assert.equal((await who.designer.req('/orders/2/status', { status: 'printing' })).status, 403);
  assert.equal((await who.sales.req('/orders/1/status', { status: 'printing' })).status, 403);
  for (const u of ['designer', 'production', 'die']) for (const p of ['/', '/orders', '/orders/1', '/orders/1/ticket']) assert.ok(!/AED|500\.00|100\.00/.test((await who[u].ok(p)).text), `${u} ${p} shows money`);
  assert.ok(!/100\.00/.test((await who.sales.ok('/orders/1')).text), 'salesmen see the price, not the cost');
  assert.ok(!/AED|statement/.test((await who.designer.ok('/customers/1')).text));
  const deny = { orders: ['/reports', '/expenses', '/purchasing', '/settings', '/sales'], accountant: ['/orders/new', '/dies', '/settings', '/plan'], designer: ['/stock', '/reports', '/orders/1/quote', '/sales', '/plan'], production: ['/customers/1', '/reports', '/purchasing'], die: ['/customers/1', '/stock'], sales: ['/customers/1', '/stock', '/plan', '/reports', '/invoices/1', '/orders/new'], manager: ['/settings', '/backup', '/users/2'] };
  for (const [u, pages] of Object.entries(deny)) for (const p of pages) assert.equal((await who[u].req(p)).status, 403, `${u} ${p}`);
  for (const [u, pages] of Object.entries({ manager: ['/', '/sales', '/plan', '/purchasing', '/reports', '/customers/1', '/orders/1', '/dies/1', '/designs/1'], accountant: ['/', '/orders/1', '/customers/1', '/purchasing', '/reports'], production: ['/plan', '/stock', '/designs/1'], die: ['/plan', '/dies'], sales: ['/', '/sales', '/quotations/1/print', '/designs/1'] })) for (const p of pages) await who[u].ok(p);
});

test('stock ordered for a job, received and reversed', async () => {
  await who.manager.ok('/stock', { name: 'Art card', unit: 'sheet', min_qty: '0', qty: '0', cost: '0' });
  await who.accountant.ok('/purchasing', { material_id: 1, supplier_id: 3, order_id: 1, qty: '100', expected: day() });
  assert.match((await who.accountant.ok('/purchasing')).text, /Alpha box/);
  assert.match((await who.production.ok('/orders/1')).text, /Art card/);
  await who.accountant.ok('/purchasing/1/receive', { qty: '90', total: '45' });
  assert.equal((await who.accountant.req('/purchasing/1/receive', { qty: '90', total: '45' })).status, 400, 'once only');
  assert.equal(payables(db), 45000);
  await who.production.ok('/orders/1/use', { material_id: 1, qty: '40' });
  assert.match((await who.manager.ok('/orders/1')).text, /Cost of materials issued.*?20\.00/s);
  assert.equal((await who.accountant.req('/moves/1/reverse', { a: 1 })).status, 400, 'already partly used');
});

test('production plan', async () => {
  const jobs = [{ id: 1, status: 'design', due: '2030-01-09', hours: [8, 8, 0] }, { id: 2, status: 'design', due: '2030-01-05', hours: [4, 8, 4] }, { id: 3, status: 'printing', due: '', hours: [9, 2, 0] }];
  const s = schedule(jobs, [8, 8, 8]), at = id => s.get(id).map(x => [x.stage[0], x.start, x.end]);
  assert.deepEqual(at(2), [['d', 0, 0.5], ['p', 0.5, 1.5], ['f', 1.5, 2]], 'due first goes first');
  assert.deepEqual(at(1), [['d', 0.5, 1.5], ['p', 1.5, 2.5]]);
  assert.deepEqual(at(3), [['p', 0, 0.25]], 'fills the gap while others are still in design; finished stages are skipped');
  const d = calendar('2026-12-25', [1, 2, 3, 4, 5, 6]); // a Friday, Sunday off
  assert.deepEqual([d(0), d(1), d(2)], ['2026-12-25', '2026-12-26', '2026-12-28']);
  await who.production.ok('/orders/1/plan', { h_design: '8', h_printing: '16', h_finishing: '8' });
  let p = buildPlan(db, db.settings(), '2030-01-07');
  assert.deepEqual([p.jobs[0].finish, p.jobs[0].late, p.untimed.length], ['2030-01-10', false, 1]);
  assert.equal(buildPlan(db, db.settings(), '2030-01-08').jobs[0].late, true);
  assert.match((await who.production.ok('/plan')).text, /Alpha box/);
  assert.equal((await who.production.req('/plan/settings', { plan_design: '8' })).status, 403);
});

test('commission is fixed at invoice time and taken back on cancellation', async () => {
  const id = db.get("SELECT id FROM users WHERE username='sales'").id, month = day().slice(0, 7), now = () => { const s = salesOf(db, id, month); return [s.sales, s.commission]; };
  assert.deepEqual(now(), [0, 0]);
  await who.accountant.ok('/orders/1/invoice', { a: 1 });
  assert.deepEqual(now(), [500000, 25000]);
  db.run('UPDATE users SET commission=10 WHERE id=?', id); await who.admin.ok('/commission/targets', { user_id: id, starts: `${month}-01`, month: '1000' });
  assert.deepEqual(now(), [500000, 25000]);
  assert.match((await who.sales.ok('/sales')).text, /50%/);
  assert.match((await who.manager.ok('/sales')).text, /sales2/);
  await who.orders.ok('/orders/1/assign', { due: '2030-02-01', designer_id: '' });
  await who.manager.ok('/invoices/1/void', { reason: 'x', code: 'DL8.61.1.A' });
  assert.deepEqual(now(), [0, 0]);
});
