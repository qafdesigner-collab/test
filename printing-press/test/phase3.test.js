import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

const dir = mkdtempSync(join(tmpdir(), 'press-test-')), db = openDb(':memory:');
let server, base;
class Client {
  async req(path, body) {
    const r = await fetch(base + path, { redirect: 'manual', method: body ? 'POST' : 'GET', body: body && (body instanceof FormData ? body : new URLSearchParams(body)), headers: { cookie: this.cookie ?? '' } });
    const c = r.headers.getSetCookie().find(x => x.startsWith('sid=')); if (c) this.cookie = c.split(';')[0];
    return { status: r.status, to: r.headers.get('location'), text: await r.text() };
  }
  async ok(path, body) { const r = await this.req(path, body); assert.equal(r.status, body ? 302 : 200, `${path}: ${/<h1>(.*?)<\/h1>/.exec(r.text)?.[1]}`); return r; }
  async no(status, path, body) { assert.equal((await this.req(path, body)).status, status, path); }
}
const who = {}, x = { a: '1' }, uid = n => db.get('SELECT id FROM users WHERE username=?', n).id, party = n => db.get('SELECT id FROM parties WHERE name=?', n).id;
const row = (table, id) => db.get(`SELECT * FROM ${table} WHERE id=?`, id), idOf = p => Number(p.split('/').at(-1)), job = p => row('orders', idOf(p)), count = t => db.get(`SELECT COUNT(*) c FROM ${t}`).c;
const item = (o, price = '1000', cost = '400') => who.desk.ok(`${o}/items/new`, { type: 'other', description: 'Work', qty: '1', price, unitCost: cost, margin: '0' });
const order = async (title, o = {}) => { const p = (await who.desk.ok('/orders/new', { customer_id: party('Alpha'), title, ...o })).to; await item(p, o.price, o.cost); return p; };
const quote = async (so, c = who.desk) => (await c.ok(`/sales-orders/${so}/quotation`, x)).to;
const rules = o => who.admin.ok('/approval-rules', { credit_on: '1', credit_0: 'manager', discount_0: 'manager', margin_0: 'manager', cancel_0: 'manager', rates_0: 'manager', ...o });

before(async () => {
  await new Promise(r => { server = createApp(db, { setupCode: '1', filesDir: join(dir, 'files') }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  const a = who.admin = new Client();
  await a.ok('/setup', { code: '1', name: 'Press', currency: 'AED', decimals: '2', vat: '5', timezone: 'Asia/Dubai', admin: 'A', username: 'admin', password: 'longpass1' });
  for (const [u, role] of [['manager', 'manager'], ['smanager', 'salesmanager'], ['desk', 'orders'], ['est', 'estimator'], ['production', 'production'], ['sales', 'sales'], ['sales2', 'sales']]) { await a.ok('/users', { name: u, username: u, password: 'longpass1', role }); who[u] = new Client(); await who[u].ok('/login', { username: u, password: 'longpass1' }); }
  for (const name of ['Alpha', 'Beta']) await a.ok('/customers', { name, phone: '050 1', ...name === 'Alpha' ? { salesman_id: uid('sales') } : {} });
  await a.ok(`/customers/${party('Alpha')}/logins`, { username: 'cust', password: 'longpass1' }); who.cust = new Client(); await who.cust.ok('/login', { username: 'cust', password: 'longpass1' });
});
after(() => { server.close(); server.closeAllConnections(); db.close(); rmSync(dir, { recursive: true, force: true }); });

test('one order, several jobs: one quotation, part accepted, each job on its own way', async () => {
  const boxes = await order('Boxes'), so = job(boxes).so_id;
  const cups = (await who.desk.ok(`/sales-orders/${so}/jobs`, { title: 'Cups' })).to, bags = (await who.desk.ok(`/sales-orders/${so}/jobs`, { title: 'Bags' })).to;
  await item(cups, '500'); await item(bags, '300');
  assert.equal(job(cups).salesman_id, uid('sales'), 'taken from the customer');
  const q = await quote(so), d = JSON.parse(row('quotations', idOf(q)).data);
  assert.deepEqual(d.jobs.map(j => j.title), ['Boxes', 'Cups', 'Bags']); assert.equal(row('quotations', idOf(q)).total, 1890000);
  assert.equal(await quote(so), q, 'nothing changed, so no second version');
  await who.desk.ok(`${q}/sent`, { how: 'whatsapp' });
  await who.desk.no(400, `${q}/accept`, { name: 'Mr A', how: 'told' }); // no job ticked
  await who.desk.ok(`${q}/accept`, { name: 'Mr A', how: 'po', po: 'PO-77', [`job_${idOf(boxes)}`]: '1', [`job_${idOf(cups)}`]: '1' });
  assert.deepEqual([job(boxes).status, job(cups).status, job(bags).status], ['design', 'design', 'quote']);
  assert.equal(row('sales_orders', so).po, 'PO-77');
  await who.desk.no(400, `${q}/accept`, { name: 'Again', how: 'told', [`job_${idOf(bags)}`]: '1' });
  for (const s of ['printing', 'finishing', 'ready', 'delivered']) await who.production.ok(`${cups}/status`, { status: s });
  assert.match((await who.desk.ok(`/sales-orders/${so}`)).text, /1 of 3 jobs are finished/);
  await who.manager.ok(`${cups}/invoice`, x); // each job can be delivered and invoiced alone
  assert.equal(JSON.parse(db.get('SELECT snapshot FROM invoices ORDER BY id DESC').snapshot).po, 'PO-77');
  await who.desk.ok(`${bags}/status`, { status: 'cancelled' });
  assert.deepEqual([job(boxes).status, job(bags).status], ['design', 'cancelled']);
  assert.match((await who.desk.ok(`/sales-orders/${so}`)).text, /1 of 2 jobs are finished/);
});

test('pressing "agreed" twice, also at the same time, starts the job once', async () => {
  const o = await order('Twice');
  const all = await Promise.all([1, 2, 3].map(() => who.desk.req(`${o}/agreed`, x)));
  assert.ok(all.every(r => r.status === 302)); await who.desk.ok(`${o}/agreed`, x);
  assert.equal(db.get("SELECT COUNT(*) c FROM status_log WHERE order_id=? AND status='design'", idOf(o)).c, 1);
  assert.equal(db.get('SELECT COUNT(*) c FROM quotations WHERE so_id=?', job(o).so_id).c, 1);
});

test('an agreed job is locked; a change needs a reason, a new version and a new yes', async () => {
  const o = await order('Locked'), so = job(o).so_id, q1 = await quote(so), frozen = row('quotations', idOf(q1)).data;
  await who.desk.ok(`${q1}/accept`, { name: 'B', how: 'told' });
  await who.desk.no(400, `${o}/items/new`, { type: 'other', description: 'More', qty: '1', price: '5', unitCost: '1', margin: '0' });
  const it = db.get('SELECT id FROM items WHERE order_id=?', idOf(o)).id;
  await who.desk.no(400, `${o}/items/${it}/delete`, x);
  await who.desk.ok(`${o}/edit`, { customer_id: party('Alpha'), title: 'Locked', discount: '900', due: '2030-01-01' });
  assert.deepEqual([job(o).discount, job(o).due], [0, '2030-01-01'], 'dates may change, the price may not');
  await who.desk.no(400, `${o}/change`, { why: '' });
  await who.desk.ok(`${o}/change`, { why: 'Bigger quantity' });
  await who.desk.ok(`${o}/items/${it}`, { type: 'other', description: 'Work', qty: '1', price: '1500', unitCost: '400', margin: '0' });
  await who.manager.no(400, `${o}/invoice`, x); // not agreed yet
  const q2 = await quote(so), page = (await who.desk.ok(q2)).text;
  assert.match(page, /Changed since version 1/); assert.match(page, /1,000\.00/); assert.match(page, /1,500\.00/);
  assert.equal(row('quotations', idOf(q1)).data, frozen); assert.equal(job(o).status, 'design');
  await who.desk.ok(`${q2}/accept`, { name: 'B', how: 'email' });
  assert.deepEqual([job(o).changing, job(o).quotation_id, job(o).status], ['', idOf(q2), 'design']);
  await who.manager.ok(`${o}/invoice`, x);
});

test('a version cannot be accepted once prices changed, it expired or the customer refused', async () => {
  const o = await order('Old'), so = job(o).so_id, q = await quote(so);
  await item(o, '10'); await who.desk.no(400, `${q}/accept`, { name: 'C', how: 'told' });
  const q2 = await quote(so); await who.desk.no(400, `${q}/accept`, { name: 'C', how: 'told' });
  db.update('quotations', idOf(q2), { valid_until: '2020-01-01' });
  await who.desk.no(400, `${q2}/accept`, { name: 'C', how: 'told' }); await who.desk.no(400, `${o}/agreed`, x);
  const q3 = await quote(so); await who.desk.no(400, `${q3}/refuse`, { why: '' }); await who.desk.ok(`${q3}/refuse`, { why: 'Too expensive' });
  await who.desk.no(400, `${q3}/accept`, { name: 'C', how: 'told' });
  assert.equal(job(o).status, 'quote');
  await who.admin.ok('/settings/rates', { rate_all_margin: '', price_how: 'markup', quote_days: '10', quote_terms: 'Half in advance' });
  const last = row('quotations', idOf(await quote(so)));
  assert.equal((Date.parse(last.valid_until) - Date.parse(last.at.slice(0, 10))) / 864e5, 10); assert.equal(JSON.parse(last.data).terms, 'Half in advance');
});

test('online link: shows the commercial quotation only, answers once, can be switched off', async () => {
  const o = await order('Online', { cost: '333' }), q = await quote(job(o).so_id), none = new Client();
  await who.desk.ok(`${q}/sent`, { how: 'link' });
  const url = `/q/${row('quotations', idOf(q)).token}`, page = (await none.ok(url)).text;
  assert.match(page, /1,050\.00/); assert.ok(!/333\.00|667\.00|Our cost|Profit|\/orders\//.test(page), 'no cost, profit or inside links');
  await none.no(404, '/q/undefined'); await none.no(404, `/q/${'A'.repeat(43)}`);
  await none.no(400, url, { answer: 'yes', name: '' }); await none.no(400, url, { answer: 'maybe', name: 'D' });
  await none.ok(url, { answer: 'yes', name: 'Dana' }); await none.ok(url, { answer: 'no', name: 'Dana' });
  const r = row('quotations', idOf(q)); assert.deepEqual([r.accepted_name, r.accepted_how, r.refused_at], ['Dana', 'link', null]);
  assert.equal(job(o).status, 'quote', 'the press starts the job, not the link');
  assert.match((await who.desk.ok(o)).text, /The customer agreed\. The job can start/);
  await who.desk.ok(`${q}/start`, x); await who.desk.ok(`${q}/start`, x); assert.equal(job(o).status, 'design');
  const p = await order('Online 2'), q2 = await quote(job(p).so_id);
  await who.desk.ok(`${q2}/link`, x); const t1 = row('quotations', idOf(q2)).token;
  await who.desk.ok(`${q2}/link`, x); await none.no(404, `/q/${t1}`);
  const t2 = row('quotations', idOf(q2)).token; assert.ok(!db.get('SELECT 1 FROM audit WHERE changes LIKE ? OR path LIKE ?', `%${t2}%`, `%${t2}%`), 'the key is not in the change log');
  await who.desk.ok(`${q2}/link`, { off: '1' }); await none.no(404, `/q/${t2}`);
});

test('approvals: discount asks in steps, nobody approves their own, refusal needs a reason, everything is kept', async () => {
  await rules({ discount_on: '1', discount_limit: '10', discount_0: 'salesmanager', discount_1: 'manager' });
  const o = await order('Discount'), so = job(o).so_id, edit = d => who.desk.ok(`${o}/edit`, { customer_id: party('Alpha'), title: 'Discount', discount: d });
  await edit('100'); assert.equal(db.get('SELECT COUNT(*) c FROM approvals WHERE quotation_id=?', idOf(await quote(so))).c, 0, 'exactly on the limit is fine');
  await edit('200'); const q = await quote(so), a = db.get('SELECT * FROM approvals WHERE quotation_id=?', idOf(q)), url = `/approvals/${a.id}`;
  await who.desk.no(400, `${q}/sent`, { how: 'email' }); await who.desk.no(400, `${q}/accept`, { name: 'E', how: 'told' }); await who.desk.no(400, `${o}/agreed`, x);
  await who.desk.no(403, url, { ok: '1' }); await who.manager.no(403, url, { ok: '1' }); await who.est.no(403, url, { ok: '1' }); await who.sales.no(404, url, { ok: '1' }).catch(() => who.sales.no(403, url, { ok: '1' }));
  assert.match((await who.smanager.ok('/')).text, /Discount of 20%/);
  await who.smanager.ok(url, { ok: '1', note: 'Good customer' }); await who.desk.no(400, `${q}/accept`, { name: 'E', how: 'told' });
  await who.manager.no(400, url, { ok: '0' }); await who.manager.ok(url, { ok: '0', note: 'Too much' }); await who.manager.no(400, url, { ok: '1' });
  assert.equal(row('approvals', a.id).status, 'refused');
  assert.deepEqual(db.all('SELECT role, ok, note FROM approval_steps WHERE approval_id=? ORDER BY no', a.id).map(s => [s.role, s.ok, s.note]), [['salesmanager', 1, 'Good customer'], ['manager', 0, 'Too much']]);
  await edit('150'); const q2 = await quote(so), a2 = db.get('SELECT id FROM approvals WHERE quotation_id=?', idOf(q2)).id;
  await who.admin.ok(`/approvals/${a2}`, { ok: '1' }); await who.desk.ok(`${q2}/accept`, { name: 'E', how: 'told' }); assert.equal(job(o).status, 'design');
  const m = await order('By the manager'); await who.manager.ok(`${m}/edit`, { customer_id: party('Alpha'), title: 'm', discount: '500' });
  assert.equal(db.get('SELECT COUNT(*) c FROM approvals WHERE quotation_id=?', idOf(await quote(job(m).so_id, who.manager))).c, 0, 'the last approver does not ask');
});

test('approvals: low profit, cancelling and rates', async () => {
  await rules({ margin_on: '1', margin_limit: '20', cancel_on: '1', rates_on: '1', rates_0: 'manager' });
  const o = await order('Thin', { price: '1000', cost: '900' }), q = await quote(job(o).so_id), page = (await who.sales.ok(q)).text;
  assert.match(page, /Needs approval/); assert.ok(!/Our cost|900\.00/.test(page), 'the salesman sees no cost');
  await who.manager.ok(`/approvals/${db.get('SELECT id FROM approvals WHERE quotation_id=?', idOf(q)).id}`, { ok: '1' });
  await who.desk.ok(`${q}/accept`, { name: 'F', how: 'told' });
  await who.desk.ok(`${o}/status`, { status: 'cancelled' }); await who.desk.ok(`${o}/status`, { status: 'cancelled' }); assert.equal(job(o).status, 'design');
  const c = db.all("SELECT id FROM approvals WHERE kind='cancel' AND order_id=?", idOf(o)); assert.equal(c.length, 1);
  await who.manager.ok(`/approvals/${c[0].id}`, { ok: '1' }); assert.equal(job(o).status, 'cancelled');
  const rate = { operation_id: '1', basis: 'job', setup: '0', run: '7', minimum: '0', starts: '2020-01-01' }, before = count('op_rates');
  assert.equal((await who.est.ok('/rates', rate)).to, '/approvals'); assert.equal(count('op_rates'), before);
  const ask = db.get("SELECT id FROM approvals WHERE kind='rates' ORDER BY id DESC").id;
  await who.manager.ok(`/approvals/${ask}`, { ok: '1' }); const r = db.get('SELECT * FROM op_rates ORDER BY id DESC');
  assert.deepEqual([count('op_rates'), r.run, r.user_id, r.starts > '2020-01-01'], [before + 1, 7000000, uid('est'), true]);
  await who.manager.ok('/rates', rate); assert.equal(count('op_rates'), before + 2);
  await who.est.no(403, '/approval-rules'); await who.manager.no(403, '/approval-rules');
  await who.admin.no(400, '/approval-rules', { discount_on: '1', discount_0: 'manager' }); // no percentage
  await rules();
});

test('credit: over the limit waits for approval, and the approval starts the job', async () => {
  await who.manager.ok('/customers', { name: 'Tight', credit_limit: '100' });
  const o = await order('Over', { customer_id: party('Tight') }), to = (await who.desk.ok(`${o}/agreed`, x)).to;
  assert.equal(job(o).status, 'quote'); assert.match((await who.desk.ok(to)).text, /over the credit limit/);
  await who.desk.ok(`${o}/agreed`, x); assert.equal(db.get("SELECT COUNT(*) c FROM approvals WHERE kind='credit' AND quotation_id=?", idOf(to)).c, 1);
  await who.manager.ok(`/approvals/${db.get("SELECT id FROM approvals WHERE kind='credit' ORDER BY id DESC").id}`, { ok: '1' }); assert.equal(job(o).status, 'design');
  await rules({ credit_on: '' }); const p = await order('Over 2', { customer_id: party('Tight') });
  await who.desk.no(400, `${p}/agreed`, x); assert.equal(db.get('SELECT COUNT(*) c FROM quotations WHERE so_id=?', job(p).so_id).c, 0, 'nothing half done'); await rules();
});

test('order again: same work, new order, today\'s rates, notes to check', async () => {
  await who.admin.ok('/settings/rates', { rate_all_margin: '', rate_flex_matPrice: '10', rate_flex_inkPrice: '5', price_how: 'markup' });
  const o = (await who.desk.ok('/orders/new', { customer_id: party('Alpha'), title: 'Banner' })).to, so = job(o).so_id;
  await who.desk.ok(`${o}/items/new`, { type: 'flex', description: 'Banner', qty: '1', w: '2', h: '1', matPrice: '10', inkPrice: '5', waste: '0', finishUnit: '0', finishFixed: '0', margin: '0' });
  await item(o, '77'); await who.desk.ok(`${o}/edit`, { customer_id: party('Alpha'), title: 'Banner', discount: '7' }); await who.desk.ok(`${o}/agreed`, x);
  await who.admin.ok('/settings/rates', { rate_all_margin: '', rate_flex_matPrice: '20', rate_flex_inkPrice: '5', price_how: 'markup' });
  const n = (await who.desk.ok(`/sales-orders/${so}/repeat`, x)).to, items = db.all('SELECT * FROM items WHERE order_id=? ORDER BY id', idOf(n));
  assert.deepEqual([items[0].price, items[1].price, job(n).discount, job(n).status], [50000, 77000, 0, 'quote']);
  assert.equal(db.get("SELECT price FROM items WHERE order_id=? AND type='flex'", idOf(o)).price, 30000, 'the old job is untouched');
  assert.equal(row('sales_orders', job(n).so_id).repeat_of, so); assert.deepEqual(JSON.parse(job(n).alert).map(a => a[0]), ['price', 'discount']);
  await who.desk.no(400, `/sales-orders/${job(n).so_id}/quotation`, x); await who.desk.no(400, `${n}/agreed`, x);
  await who.desk.ok(`${n}/checked`, x); await who.desk.ok(`${n}/agreed`, x);
});

test('leads: salesmen see their own, a lead becomes one order, follow-ups are kept', async () => {
  const l = (await who.sales.ok('/leads', { title: '5,000 cups', name: 'Cafe', phone: '055 9', value: '2500' })).to, id = idOf(l);
  await who.sales2.no(404, l); await who.sales2.no(404, '/activities', { lead_id: id, kind: 'call', note: 'x', due: '2030-01-01' }); await who.production.no(403, '/leads');
  await who.sales.no(400, '/leads', { title: 'x', customer_id: party('Beta') }); // not their customer
  await who.sales.ok('/activities', { lead_id: id, kind: 'visit', note: 'Met the owner', done: '1', place: '25.12345, 55.12345', next: '2020-01-01' });
  assert.equal(row('leads', id).stage, 'contacted'); assert.match((await who.sales.ok('/')).text, /Follow-ups for today/);
  const act = db.get('SELECT id FROM activities WHERE done_at IS NULL').id;
  await who.desk.no(403, `/activities/${act}/done`, { result: 'x' }); // somebody else's
  await who.sales.ok(`/activities/${act}/done`, { result: 'Wants a price', next: '2031-01-01' }); await who.sales.ok(`/activities/${act}/done`, { result: 'Wants a price', next: '2031-01-01' });
  assert.equal(count('activities'), 3);
  await who.sales.ok(`${l}/stage`, { stage: 'pricing' }); assert.match((await who.desk.ok('/')).text, /Leads waiting for a price/);
  await who.sales.no(403, `/orders/new?lead=${id}`);
  const form = { lead: id, new_customer: 'Cafe', new_phone: '055 9', title: 'Cups', salesman_id: uid('sales') }, before = [count('orders'), count('parties')];
  const made = await Promise.all([1, 2].map(() => who.desk.ok('/orders/new', form))); assert.equal(made[0].to, made[1].to);
  assert.deepEqual([count('orders'), count('parties')], [before[0] + 1, before[1] + 1]);
  await item(made[0].to); await who.desk.ok(`${made[0].to}/agreed`, x); assert.equal(row('leads', id).stage, 'won');
  assert.match((await who.desk.ok(`/customers/${party('Cafe')}`)).text, /Met the owner/);
  assert.match((await who.sales.ok('/my-customers')).text, /Alpha/); await who.sales.no(404, `/my-customers/${party('Beta')}`); await who.sales.ok(`/my-customers/${party('Alpha')}`);
});

test('proof, photos, addresses and quotations stay with the people who may see them', async () => {
  const o = await order('Private', { salesman_id: uid('sales') }), so = job(o).so_id, q = await quote(so); await who.desk.ok(`${q}/accept`, { name: 'G', how: 'signed' });
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40)]), file = (name, b = png) => { const f = new FormData(); f.append('file', new Blob([b]), name); return f; };
  await who.desk.ok(`/upload/evidence/${idOf(q)}`, file('signed.png')); await who.desk.no(400, `/upload/evidence/${idOf(q)}`, file('page.png', Buffer.from('<script>alert(1)</script>')));
  await who.sales.no(403, `/upload/evidence/${idOf(q)}`, file('x.png'));
  const visit = db.get("SELECT id FROM activities WHERE kind='visit'").id; await who.sales.ok(`/upload/visit/${visit}`, file('shop.png')); await who.sales2.no(404, `/upload/visit/${visit}`, file('x.png'));
  const [ev, ph] = ['evidence', 'visit'].map(k => db.get('SELECT id FROM files WHERE kind=?', k).id);
  assert.equal((await who.desk.req(`/files/${ev}`)).status, 200); assert.equal((await who.sales.req(`/files/${ph}`)).status, 200);
  await who.sales2.no(403, `/files/${ev}`); await who.sales2.no(404, `/files/${ph}`); await who.production.no(404, `/files/${ev}`);
  for (const p of [`/files/${ev}`, q, `/sales-orders/${so}`, '/leads', '/approvals']) assert.ok([302, 404].includes((await who.cust.req(p)).status), p);
  for (const p of [q, `${q}/print`, `/sales-orders/${so}`]) await who.sales2.no(403, p);
  await who.production.no(403, q); const page = (await who.production.ok(`/sales-orders/${so}`)).text; assert.ok(!/1,050|Quotations<\/h2>/.test(page));
  for (const [p, b] of [[`/sales-orders/${so}/quotation`, x], [`/sales-orders/${so}/repeat`, x], [`/sales-orders/${so}/jobs`, { title: 'x' }], [`${q}/start`, x], [`${o}/change`, { why: 'x' }], [`${o}/agreed`, x]]) for (const u of ['sales', 'production']) await who[u].no(403, p, b);
  await who.desk.ok(`/customers/${party('Alpha')}/addresses`, { label: 'Warehouse', address: 'Street 5', person: 'Ali' }); const ad = db.get('SELECT MAX(id) id FROM addresses').id;
  await who.desk.ok(`/customers/${party('Beta')}/addresses`, { label: 'Other', address: 'Street 9' });
  await who.desk.no(400, `/sales-orders/${so}`, { title: 'P', address_id: ad + 1 }); await who.desk.ok(`/sales-orders/${so}`, { title: 'P', address_id: ad, blind: '1' });
  const ticket = (await who.production.ok(`${o}/ticket`)).text; assert.match(ticket, /Street 5/); assert.match(ticket, /Deliver without our name/);
});

test('every new page opens for the roles that use it', async () => {
  const so = db.get('SELECT MAX(id) id FROM sales_orders').id;
  for (const u of ['admin', 'manager', 'smanager', 'desk', 'est']) for (const p of ['/', '/leads', '/leads/1', '/follow-ups', '/follow-ups?who=all', '/quotations', '/quotations?status=accepted', '/approvals', `/sales-orders/${so}`, '/orders/new?lead=1', '/search?q=cups']) await who[u].ok(p);
  for (const q of db.all('SELECT id FROM quotations')) for (const p of ['', '/print']) await who.desk.ok(`/quotations/${q.id}${p}`);
  for (const o of db.all('SELECT id FROM orders')) await who.manager.ok(`/orders/${o.id}`);
});

test('a version 4 database is upgraded with its jobs intact', () => {
  const path = join(dir, 'old.db'); openDb(path).close();
  const raw = new DatabaseSync(path); raw.exec('PRAGMA foreign_keys=OFF');
  for (const t of ['approval_steps', 'approvals', 'activities', 'leads']) raw.exec(`DROP TABLE ${t}`);
  raw.exec(`DROP INDEX i_orders_so; DROP INDEX i_files; ALTER TABLE orders DROP COLUMN so_id; ALTER TABLE orders DROP COLUMN quotation_id; ALTER TABLE orders DROP COLUMN changing; ALTER TABLE orders DROP COLUMN alert; ALTER TABLE parties DROP COLUMN profit; ALTER TABLE parties DROP COLUMN blind;
    ALTER TABLE files DROP COLUMN quotation_id; ALTER TABLE files DROP COLUMN activity_id; DROP TABLE quotations; DROP TABLE sales_orders; DROP TABLE addresses;
    INSERT INTO parties(id,kind,name,created) VALUES(1,'customer','Old','2026-01-01'); INSERT INTO orders(id,customer_id,title,date,vat_rate,status) VALUES(5,1,'Old job','2026-01-02',5,'printing'),(9,1,'Old quote','2026-01-03',5,'quote'); PRAGMA user_version=4`);
  raw.close(); const d = openDb(path);
  assert.deepEqual(d.all('SELECT o.id, o.so_id, s.title, o.status FROM orders o JOIN sales_orders s ON s.id=o.so_id ORDER BY o.id').map(r => ({ ...r })), [{ id: 5, so_id: 5, title: 'Old job', status: 'printing' }, { id: 9, so_id: 9, title: 'Old quote', status: 'quote' }]);
  assert.equal(d.all('PRAGMA foreign_key_check').length, 0); d.close(); assert.ok(existsSync(`${path}.v4.bak`));
});
