// Starts the system with invented data, in its own folder (data/demo). It never opens the real database.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

const dir = 'data/demo', path = `${dir}/press.db`, port = Number(process.env.PORT) || 3000, fresh = !existsSync(path), PASSWORD = 'demo12345';
mkdirSync(dir, { recursive: true });
const db = openDb(path), app = createApp(db, { setupCode: 'demo', filesDir: `${dir}/files` });
const server = app.listen(port, '127.0.0.1', async () => {
  if (fresh) try { await fill(); } catch (e) { console.error(e); server.close(); db.close(); rmSync(dir, { recursive: true, force: true }); process.exit(1); }
  console.log(`Demo: http://localhost:${port}\nUsers: admin, manager, estimator, orders, accountant, designer, production, die, store, buyer, sales, customer\nPassword for all: ${PASSWORD}\nDelete ${dir} to start again.`);
});

async function fill() {
  let cookie = '';
  const post = async (url, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${url}`, { method: 'POST', redirect: 'manual', headers: { cookie }, body: new URLSearchParams(body) });
    if (r.status !== 302) throw new Error(`${url}: ${r.status} ${/<h1>(.*?)<\/h1>/.exec(await r.text())?.[1]}`);
    const c = r.headers.getSetCookie()[0]; if (c) cookie = c.split(';')[0];
    return r.headers.get('location');
  };
  const id = (table, name) => db.get(`SELECT id FROM ${table} WHERE name=?`, name).id, day = k => new Date(Date.now() + k * 864e5).toISOString().slice(0, 10);
  await post('/setup', { code: 'demo', name: 'Demo Printing Press', currency: 'AED', decimals: '2', vat: '5', timezone: 'Asia/Dubai', phone: '+971 4 000 0000', address: 'Al Quoz', admin: 'Owner', username: 'admin', password: PASSWORD });
  db.set('demo', '1');
  const D = n => id('departments', n);
  for (const [name, username, role, dep, commission = '', target = ''] of [['Imran', 'manager', 'manager', 'Sales'], ['Omar', 'orders', 'orders', 'Sales'], ['Leena', 'estimator', 'estimator', 'Sales'], ['Priya', 'accountant', 'accountant', 'Accounts'], ['Sara', 'designer', 'designer', 'Design'], ['Bilal', 'designer2', 'designer', 'Design'], ['Yusuf', 'production', 'production', 'Printing'], ['Kamal', 'die', 'die', 'Finishing'], ['Anil', 'store', 'storekeeper', 'Stores'], ['Maria', 'buyer', 'purchaser', 'Stores'], ['Hassan', 'sales', 'sales', 'Sales', '5', '20000']])
    await post('/users', { name, username, role, password: PASSWORD, department_id: D(dep), commission, target });
  for (const m of [['Heidelberg SM 74', 'Offset press', 'Printing', 74, 52, 12000, 260], ['HP Indigo 7900', 'Digital press', 'Printing', 33, 48, 4000, 180], ['Mimaki UJF', 'UV flatbed', 'Printing', 71, 51, 20, 120], ['Roland VG3', 'Flex printer', 'Printing', 160, '', 25, 90], ['Bobst SP 104', 'Die cutting', 'Finishing', 104, 74, 6000, 150], ['Polar 115', 'Cutting', 'Finishing', 115, '', '', 80]])
    await post('/machines', { name: m[0], kind: m[1], department_id: D(m[2]), status: m[0].startsWith('Mimaki') ? 'maintenance' : 'working', max_w: m[3], max_h: m[4], speed: m[5], hour_rate: m[6] });
  for (const s of [['Gulf Paper Trading', 'Paper and board', 2], ['Emirates Foil Works', 'Foiling, spot UV', 4]]) await post('/suppliers', { name: s[0], services: s[1], lead_days: s[2] });
  for (const c of [['Desert Sweets LLC', 'corporate', '30000'], ['Marina Perfumes', 'corporate', ''], ['City Print House', 'trade', '10000']]) await post('/customers', { name: c[0], type: c[1], credit_limit: c[2], credit_days: '30', phone: '+971 4 000 0001', city: 'Dubai', emirate: 'DXB', salesman_id: id('users', 'Hassan') });
  const C = n => id('parties', n);
  await post(`/customers/${C('Desert Sweets LLC')}/logins`, { username: 'customer', password: PASSWORD });
  await post(`/customers/${C('Desert Sweets LLC')}/contacts`, { name: 'Aisha', job: 'Purchasing', phone: '+971 50 000 0000' });
  for (const m of [['Art card 300 gsm 70×100', 'Paper and board', 'sheet', 300, 70, 100, 100, 2400, '1.1', 500], ['Art paper 150 gsm 70×100', 'Paper and board', 'sheet', 150, 70, 100, 250, 300, '0.55', 1000], ['Flex banner 440 gsm', 'Roll', 'roll', 440, 320, '', '', 480, '4', 100]])
    await post('/stock', { name: m[0], category: m[1], form: m[2], gsm: m[3], width: m[4], height: m[5], pack_qty: m[6], roll_length: m[2] === 'roll' ? '50' : '', qty: m[7], cost: m[8], min_qty: m[9], supplier_id: C('Gulf Paper Trading') });
  for (const r of [['Offset printing', '', 'kclick', 60, 18, 100], ['Lamination', '', 'm2', 20, 0.9, 50], ['Die cutting', '', 'ksheet', 80, 35, 120], ['Foiling', 'Emirates Foil Works', 'kpiece', 150, 70, 250]])
    await post('/rates', { operation_id: id('operations', r[0]), supplier_id: r[1] && C(r[1]), basis: r[2], setup: r[3], run: r[4], minimum: r[5], starts: day(-30) });
  // Invented rates, only so that the example templates give a full price.
  for (const [o, basis, setup, run] of [['Artwork and prepress', 'job', 0, 150], ['Plate making', 'plate', 0, 25], ['Digital printing', 'kcolour', 20, 90], ['Flex printing', 'm2', 0, 9], ['Die making', 'job', 0, 450], ['Creasing', 'ksheet', 30, 15], ['Pasting', 'kpiece', 60, 25], ['Handle fixing', 'kpiece', 40, 120], ['Cutting', 'ksheet', 20, 12], ['Gathering', 'kpiece', 20, 150], ['Binding', 'kpiece', 50, 400], ['Trimming', 'kpiece', 20, 40], ['Packing', 'kpiece', 20, 15], ['Delivery', 'job', 0, 80]])
    await post('/rates', { operation_id: id('operations', o), basis, setup, run, starts: day(-30) });
  await post('/rates', { operation_id: id('operations', 'Die cutting'), basis: 'ksheet', setup: '80', run: '28', minimum: '120', from_qty: '5000', starts: day(-30) });
  await post('/stock/prices', { p_1: '1.18', p_2: '0.6', starts: day(-20) });
  await post('/settings/rates', { rate_all_margin: '30', price_how: 'markup', overhead: '8', min_margin: '15' });
  await post('/dies', { name: 'Sweet box with window', kind: 'Box', l: '15.55', w: '10', h: '5', location: 'Rack 3', tool: 'die', style: 'Straight tuck', condition: 'good', reuse: 'any' });
  await post('/dies', { name: 'Perfume box', kind: 'Box', l: '6', w: '6', h: '14', location: 'Rack 1', tool: 'die', style: 'Straight tuck', condition: 'good', reuse: 'owner', party_id: C('Marina Perfumes'), open_w: '26', open_h: '27', ups: '4', sheet_w: '56', sheet_h: '62', cost: '520' });
  const jobs = [['Sweet boxes, Eid edition', 'Desert Sweets LLC', 'Sara', 6, 'printing', 6200], ['Bill books, 50 sets', 'Desert Sweets LLC', 'Bilal', -1, 'finishing', 1400], ['Perfume box 100 ml', 'Marina Perfumes', 'Sara', 4, 'design', 8900], ['Paper bags, 2,000 pcs', 'Marina Perfumes', 'Bilal', 9, 'design', 5200], ['Flyers A5, plain print', 'City Print House', 'Bilal', 2, 'ready', 950], ['Shop banner 3×1 m', 'City Print House', 'Sara', 0, 'delivered', 420], ['Menu cards', 'Desert Sweets LLC', 'Sara', 12, 'quote', 1800]];
  const flow = ['design', 'printing', 'finishing', 'ready', 'delivered'];
  for (const [i, [title, c, d, due, status, price]] of jobs.entries()) {
    const o = await post('/orders/new', { customer_id: C(c), title, due: day(due), designer_id: id('users', d) });
    await post(`${o}/items/new`, { type: 'other', description: title, qty: '1', unitCost: Math.round(price * 0.65), margin: '0', price });
    if (i !== 3) await post(`${o}/plan`, { h_design: 4, h_printing: 6 + i, h_finishing: 5 });
    for (const s of flow.slice(0, flow.indexOf(status) + 1)) await post(`${o}/status`, { status: s });
    if (i < 5) await post('/designs', { order_id: o.split('/').at(-1), title, kind: 'Other' });
  }
  const tpl = db.get("SELECT v.id, v.template_id t FROM template_versions v JOIN templates x ON x.id=v.template_id WHERE x.name='Folding box, straight tuck'");
  await post(`/templates/${tpl.t}/check`, { version: tpl.id });
  const quote = await post('/orders/new', { customer_id: C('Marina Perfumes'), title: 'Gift boxes, new size', due: day(14), designer_id: id('users', 'Sara') });
  await post(`${quote}/estimate`, { template: tpl.id, description: 'Gift box 8 × 8 × 12 cm', qtys: '5000, 10000, 20000', v_L: '8', v_W: '8', v_H: '12', v_G: '1.5', v_T: '1.5', mat_p1: '1', front_p1: '4', back_p1: '0', how: 'markup', percent: '30', overhead: '8' });
  await post('/designs/1/die', { die_id: 1 });
  await post('/purchasing', { material_id: 1, supplier_id: C('Gulf Paper Trading'), order_id: 1, qty: '15', in: 'pack', expected: day(2) });
  await post('/orders/1/use', { material_id: 1, qty: '400' });
  // One order with three jobs, a sent quotation, leads with follow-ups, and requests that wait for the manager.
  const job = (o, title, price, cost = 0.65) => post(`${o}/items/new`, { type: 'other', description: title, qty: '1', unitCost: Math.round(price * cost), margin: '0', price });
  await post(`/customers/${C('City Print House')}/addresses`, { label: 'Warehouse', address: 'Street 12, Al Quoz 3', city: 'Dubai', person: 'Store keeper', phone: '+971 4 000 0002' });
  const cafe = await post('/orders/new', { customer_id: C('City Print House'), title: 'Coffee shop opening: cups', due: day(12), salesman_id: id('users', 'Hassan') }), so = db.get('SELECT so_id v FROM orders WHERE id=?', cafe.split('/').at(-1)).v;
  await job(cafe, 'Paper cups 8 oz, 2 colours', 4200);
  for (const [title, price] of [['Paper bags with handle', 3100], ['Menus A4, laminated', 900]]) await job(await post(`/sales-orders/${so}/jobs`, { title, due: day(15) }), title, price);
  await post(`/sales-orders/${so}`, { title: 'Coffee shop opening', po: 'CPH-2291', address_id: 1, blind: '1' });
  await post(`${await post(`/sales-orders/${so}/quotation`, { a: 1 })}/sent`, { how: 'whatsapp' });
  await post('/approval-rules', { credit_on: '1', credit_0: 'manager', discount_on: '1', discount_limit: '10', discount_0: 'manager', margin_0: 'manager', cancel_on: '1', cancel_0: 'manager', rates_0: 'manager' });
  const S = id('users', 'Hassan'), lead = (title, name, value, source, stage) => post('/leads', { title, name, value, source, phone: '+971 50 000 0003', salesman_id: S }).then(async l => { if (stage) await post(`${l}/stage`, { stage }); return l.split('/').at(-1); });
  const [l1, l2, l3] = [await lead('10,000 burger boxes', 'Burger Corner', '7500', 'Social media'), await lead('Luxury bags for Ramadan', 'Oud House', '12000', 'Recommendation', 'contacted'), await lead('Medicine cartons', 'Health First Pharmacy', '20000', 'Website', 'pricing')];
  await post('/login', { username: 'sales', password: PASSWORD });
  await post('/activities', { lead_id: l2, kind: 'visit', note: 'Showed our bag samples', done: '1', place: 'Deira' });
  for (const [l, kind, note, k] of [[l1, 'call', 'First call', 0], [l2, 'call', 'Ask which sample they liked', -1], [l3, 'message', 'Tell them when the price is ready', 2]]) await post('/activities', { lead_id: l, kind, note, due: day(k) });
  await post('/login', { username: 'orders', password: PASSWORD });
  const cards = await post('/orders/new', { customer_id: C('Desert Sweets LLC'), title: 'Business cards for the team', due: day(9) });
  await job(cards, 'Business cards, 10 names', 800); await post(`${cards}/edit`, { customer_id: C('Desert Sweets LLC'), title: 'Business cards for the team', due: day(9), discount: '160' });
  await post(`/sales-orders/${db.get('SELECT so_id v FROM orders WHERE id=?', cards.split('/').at(-1)).v}/quotation`, { a: 1 });
}
