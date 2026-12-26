// Starts the system with invented data, in its own folder (data/demo). It never opens the real database.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

const dir = 'data/demo', path = `${dir}/press.db`, port = Number(process.env.PORT) || 3000, fresh = !existsSync(path), PASSWORD = 'demo12345';
mkdirSync(dir, { recursive: true });
const db = openDb(path), app = createApp(db, { setupCode: 'demo', filesDir: `${dir}/files`, env: {} }); // no accounts: the demo can never send anything to anybody
const server = app.listen(port, '127.0.0.1', async () => {
  if (fresh) try { await fill(); } catch (e) { console.error(e); server.close(); db.close(); rmSync(dir, { recursive: true, force: true }); process.exit(1); }
  app.locals.tick(); setInterval(app.locals.tick, 60e3);
  console.log(`Demo: http://localhost:${port}\nUsers: admin, manager, hr, estimator, orders, accountant, designer, supervisor, production, die, store, buyer, driver, sales, customer\nPassword for all: ${PASSWORD}\nDelete ${dir} to start again.`);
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
  for (const [name, username, role, dep] of [['Imran', 'manager', 'manager', 'Sales'], ['Omar', 'orders', 'orders', 'Sales'], ['Leena', 'estimator', 'estimator', 'Sales'], ['Priya', 'accountant', 'accountant', 'Accounts'], ['Sara', 'designer', 'designer', 'Design'], ['Bilal', 'designer2', 'designer', 'Design'], ['Yusuf', 'production', 'production', 'Printing'], ['Rashid', 'supervisor', 'supervisor', 'Finishing'], ['Kamal', 'die', 'die', 'Finishing'], ['Anil', 'store', 'storekeeper', 'Stores'], ['Maria', 'buyer', 'purchaser', 'Stores'], ['Karim', 'driver', 'driver', 'Stores'], ['Hassan', 'sales', 'sales', 'Sales'], ['Noor', 'hr', 'hr', 'Accounts']])
    await post('/users', { name, username, role, password: PASSWORD, department_id: D(dep) });
  for (const m of [['Heidelberg SM 74', 'Offset press', 'Printing', 74, 52, 12000, 260], ['HP Indigo 7900', 'Digital press', 'Printing', 33, 48, 4000, 180], ['Mimaki UJF', 'UV flatbed', 'Printing', 71, 51, 20, 120], ['Roland VG3', 'Flex printer', 'Printing', 160, '', 25, 90], ['Bobst SP 104', 'Die cutting', 'Finishing', 104, 74, 6000, 150], ['Polar 115', 'Cutting', 'Finishing', 115, '', '', 80]])
    await post('/machines', { name: m[0], kind: m[1], department_id: D(m[2]), status: m[0].startsWith('Mimaki') ? 'maintenance' : 'working', max_w: m[3], max_h: m[4], speed: m[5], setup_min: '30', hours_day: '9', hour_rate: m[6] });
  for (const s of [['Gulf Paper Trading', 'Paper and board', 2], ['Emirates Foil Works', 'Foiling, spot UV', 4]]) await post('/suppliers', { name: s[0], services: s[1], lead_days: s[2] });
  for (const c of [['Desert Sweets LLC', 'corporate', '30000'], ['Marina Perfumes', 'corporate', ''], ['City Print House', 'trade', '10000']]) await post('/customers', { name: c[0], type: c[1], credit_limit: c[2], credit_days: '30', phone: '+971 4 000 0001', city: 'Dubai', emirate: 'DXB', salesman_id: id('users', 'Hassan') });
  const C = n => id('parties', n);
  await post(`/customers/${C('Desert Sweets LLC')}/logins`, { username: 'customer', password: PASSWORD, money: '1' });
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
  await post('/purchasing', { material_id: 1, supplier_id: C('Gulf Paper Trading'), order_id: 1, qty: '15', in: 'pack', price: '110', expected: day(2) });
  await post('/orders/1/use', { material_id: 1, qty: '400' });
  // One order with three jobs, a sent quotation, leads with follow-ups, and requests that wait for the manager.
  const job = (o, title, price, cost = 0.65) => post(`${o}/items/new`, { type: 'other', description: title, qty: '1', unitCost: Math.round(price * cost), margin: '0', price });
  await post(`/customers/${C('City Print House')}/addresses`, { label: 'Warehouse', address: 'Street 12, Al Quoz 3', city: 'Dubai', person: 'Store keeper', phone: '+971 4 000 0002' });
  const cafe = await post('/orders/new', { customer_id: C('City Print House'), title: 'Coffee shop opening: cups', due: day(12), salesman_id: id('users', 'Hassan') }), so = db.get('SELECT so_id v FROM orders WHERE id=?', cafe.split('/').at(-1)).v;
  await job(cafe, 'Paper cups 8 oz, 2 colours', 4200);
  for (const [title, price] of [['Paper bags with handle', 3100], ['Menus A4, laminated', 900]]) await job(await post(`/sales-orders/${so}/jobs`, { title, due: day(15) }), title, price);
  await post(`/sales-orders/${so}`, { title: 'Coffee shop opening', po: 'CPH-2291', address_id: 1, blind: '1' });
  await post(`${await post(`/sales-orders/${so}/quotation`, { a: 1 })}/sent`, { how: 'whatsapp' });
  await post('/approval-rules', { credit_on: '1', credit_0: 'manager', discount_on: '1', discount_limit: '10', discount_0: 'manager', margin_0: 'manager', cancel_on: '1', cancel_0: 'manager', rates_0: 'manager', purchase_on: '1', purchase_limit: '3000', purchase_0: 'manager', adjust_on: '1', adjust_limit: '500', adjust_0: 'manager' });
  const S = id('users', 'Hassan'), lead = (title, name, value, source, stage) => post('/leads', { title, name, value, source, phone: '+971 50 000 0003', salesman_id: S }).then(async l => { if (stage) await post(`${l}/stage`, { stage }); return l.split('/').at(-1); });
  const [l1, l2, l3] = [await lead('10,000 burger boxes', 'Burger Corner', '7500', 'Social media'), await lead('Luxury bags for Ramadan', 'Oud House', '12000', 'Recommendation', 'contacted'), await lead('Medicine cartons', 'Health First Pharmacy', '20000', 'Website', 'pricing')];
  await post('/login', { username: 'sales', password: PASSWORD });
  await post('/activities', { lead_id: l2, kind: 'visit', note: 'Showed our bag samples', done: '1', place: 'Deira' });
  for (const [l, kind, note, k] of [[l1, 'call', 'First call', 0], [l2, 'call', 'Ask which sample they liked', -1], [l3, 'message', 'Tell them when the price is ready', 2]]) await post('/activities', { lead_id: l, kind, note, due: day(k) });
  await post('/login', { username: 'orders', password: PASSWORD });
  const cards = await post('/orders/new', { customer_id: C('Desert Sweets LLC'), title: 'Business cards for the team', due: day(9) });
  await job(cards, 'Business cards, 10 names', 800); await post(`${cards}/edit`, { customer_id: C('Desert Sweets LLC'), title: 'Business cards for the team', due: day(9), discount: '160' });
  await post(`/sales-orders/${db.get('SELECT so_id v FROM orders WHERE id=?', cards.split('/').at(-1)).v}/quotation`, { a: 1 });
  // Job cards: one in print, one waiting for a quality check, one waiting for the customer's answer to the artwork, one draft. Quantities and times are invented.
  const as = name => post('/login', { username: name, password: PASSWORD }), find = (o, name) => db.get("SELECT * FROM job_steps WHERE order_id=? AND name=? AND status<>'skipped'", o, name);
  const upload = async (to, name, hue) => { const f = new FormData(); f.append('file', new Blob([picture(hue)]), name); const r = await fetch(`http://127.0.0.1:${port}/upload/artwork/${to}`, { method: 'POST', redirect: 'manual', headers: { cookie }, body: f }); if (r.status !== 302) throw new Error(`upload: ${r.status}`); return db.get('SELECT MAX(id) v FROM artworks').v; };
  const checked = { c_size: 1, c_bleed: 1, c_resolution: 1, c_colours: 1, c_fonts: 1, c_overprint: 1 };
  const release = async (o, min = {}) => {
    await post(`/orders/${o}/route`, { a: 1 }); const b = { release: 1 };
    for (const x of db.all('SELECT * FROM job_steps WHERE order_id=?', o)) { const a = `s${x.id}_`; if (x.status !== 'skipped') b[`${a}on`] = 1; Object.assign(b, { [`${a}by`]: x.machine_id ? `m${x.machine_id}` : x.supplier_id ? `s${x.supplier_id}` : '', [`${a}user`]: x.user_id ?? '', [`${a}in`]: x.plan_in, [`${a}out`]: x.plan_out, [`${a}min`]: x.plan_min ?? min[x.name] ?? 60 }); }
    await post(`/orders/${o}/route/save`, b);
  };
  const work = (o, name, b) => post(`/work/${find(o, name).id}`, b), all = async (o, name, good = '') => { await work(o, name, { do: 'start' }); ran(o, name, 40); await work(o, name, { do: 'done', good }); };
  const ran = (o, name, min) => db.run('UPDATE job_steps SET since=since-? WHERE id=?', min * 60000, find(o, name).id); // as if it had started earlier
  const make = async (title, c, qty, due, price, tpl2) => {
    await as('orders'); const o = await post('/orders/new', { customer_id: C(c), title, due: day(due), designer_id: id('users', 'Sara') });
    if (tpl2) await post(`${o}/estimate`, { template: tpl.id, description: title, qtys: String(qty), v_L: '10', v_W: '6', v_H: '14', v_G: '1.5', v_T: '1.5', mat_p1: '1', front_p1: '4', back_p1: '0', how: 'markup', percent: '30', overhead: '8' }); else await post(`${o}/items/new`, { type: 'other', description: title, qty, unitCost: price * 0.65 / qty, margin: '0', price });
    await as('manager'); await post(`${o}/agreed`, { a: 1 }); return Number(o.split('/').at(-1));
  };
  const gift = await make('Date gift boxes, 10 × 6 × 14 cm', 'Desert Sweets LLC', 4000, 8, 0, true), leaf = await make('Mall leaflets A5', 'City Print House', 6000, 3, 1900), menu = await make('Table menus', 'Marina Perfumes', 1200, 5, 2400), tags = await make('Perfume hang tags', 'Marina Perfumes', 8000, 6, 2100);
  for (const [o, name, hue] of [[gift, 'gift-box.png', 0], [leaf, 'leaflet.png', 1], [menu, 'menu.png', 2]]) {
    const a = await upload(o, name, hue); await post(`/artworks/${a}/check`, checked); if (o === menu) await post(`/artworks/${a}/link`, { a: 1 }); else await post(`/artworks/${a}/answer`, { answer: 'yes', name: 'Aisha', how: 'whatsapp' });
    await release(o, { Printing: 120, Cutting: 45, 'Quality check': 30, Packing: 60 });
  }
  await post(`/orders/${tags}/route`, { a: 1 }); await post(`/orders/${leaf}/urgent`, { a: 1 });
  await as('production'); await all(gift, 'Plates'); await work(gift, 'Printing', { do: 'start' }); ran(gift, 'Printing', 75); await work(gift, 'Printing', { do: 'report', good: Math.floor(find(gift, 'Printing').plan_out / 2) });
  await all(leaf, 'Plates'); await work(leaf, 'Printing', { do: 'start' }); ran(leaf, 'Printing', 95); await work(leaf, 'Printing', { do: 'done', good: 5900, bad: 100, defect: 'Wrong colour' }); await all(leaf, 'Cutting', 5900);
  // Stock and buying: places, a price comparison, an order in two parts, one that waits for a yes, requests, a leftover, and paper a customer brought.
  await as('store'); await post('/places', { name: 'Rack A' }); await post('/places', { name: 'Rack B' });
  const place = n => id('places', n), board = 1, paper = 2, step = (o, name) => find(o, name).id, last = table => db.get(`SELECT MAX(id) v FROM ${table}`).v;
  await post(`/stock/${board}/transfer`, { place: 1, to: place('Rack A'), qty: '1200' }); await post(`/stock/${paper}/transfer`, { place: 1, to: place('Rack B'), qty: '200' });
  await as('admin'); await post('/settings/stock', { auto_reserve: '1' });
  const own = (await post('/stock', { name: 'Gold board 350 gsm, customer’s own', category: 'Paper and board', form: 'sheet', gsm: 350, width: 70, height: 100, owner_id: C('Marina Perfumes') })) && last('materials');
  await as('store'); await post(`/stock/${own}/given`, { qty: '600', note: 'Their driver' });
  const po1 = db.get('SELECT po_id v FROM stock_orders WHERE material_id=1').v; await post(`/purchasing/${po1}/receive`, { [`q_${db.get('SELECT id FROM stock_orders WHERE po_id=?', po1).id}`]: '900', [`bad_${db.get('SELECT id FROM stock_orders WHERE po_id=?', po1).id}`]: '60', note: 'Corners bent', doc: 'GP-7781', place: place('Rack A') });
  await as('admin'); await post('/suppliers', { name: 'Al Noor Paper', services: 'Paper and board', lead_days: 5 });
  await as('buyer'); for (const [m, s, qty, price, days] of [[paper, 'Gulf Paper Trading', 1000, 0.55, 2], [paper, 'Al Noor Paper', 1000, 0.52, 5], [board, 'Gulf Paper Trading', 1000, 1.12, 2], [board, 'Al Noor Paper', 5000, 1.02, 6]]) await post('/offers', { material_id: m, supplier_id: C(s), qty, price, lead_days: days });
  await post('/purchasing', { material_id: board, supplier_id: C('Al Noor Paper'), qty: '5000', price: '1.02', note: 'Stock for the season' });
  await as('supervisor'); await post('/purchase-requests', { material_id: paper, qty: '800', order_id: leaf, note: 'For the next run' }); await post('/offcuts', { material_id: board, w: '52', h: '74', qty: '140', condition: 'good', place: place('Rack B'), note: 'Long grain', order_id: gift });
  // Work given to another shop: the first half is back, the second half is still there.
  await as('manager'); await post(`/orders/${gift}/reserve`, { all: 1 }); await as('orders');
  const foil = await make('Invitation cards with foil', 'Marina Perfumes', 2000, 7, 3600), away = await post(`/orders/${foil}/outwork`, { step: '', what: 'Gold foil on the front', supplier_id: C('Emirates Foil Works'), qty: '2000', unit: 'pcs', price: '180', basis: 'kpiece', due: day(1), goods: 'Printed sheets, foil block' });
  await as('store'); await post(`${away}/send`, { qty: '2000', doc: 'Own driver' }); await post(`${away}/back`, { good: '970', bad: '30', reason: 'Foil not straight', doc: 'EF-204' });
  // Packing and deliveries: one on the way, one planned, one finished job that still needs a plan, and a complaint.
  const boxes = await make('Perfume boxes, second order', 'Marina Perfumes', 5000, 1, 6900), item = db.get('SELECT id FROM items WHERE order_id=?', boxes).id;
  await as('manager'); for (const s of ['printing', 'finishing', 'ready']) await post(`/orders/${boxes}/status`, { status: s });
  await as('store'); await post(`/orders/${boxes}/pack-note`, { note: '250 in a box, white paper between the layers' }); await post(`/orders/${boxes}/packs`, { item, qty: '3000', per_box: '250', place: 'Rack A' });
  await as('orders'); await post(`/customers/${C('Marina Perfumes')}/addresses`, { label: 'Factory', address: 'Plot 7, Industrial City', city: 'Dubai', person: 'Gate 2', phone: '+971 4 000 0009' });
  const to = db.get('SELECT id FROM addresses WHERE party_id=?', C('Marina Perfumes')).id, send = (qty, k, now) => post('/deliveries', { job: boxes, [`q_${item}`]: qty, place: to, date: day(k), driver: id('users', 'Karim'), vehicle: 'Van 2', ...now && { now: 1 } });
  await send('2000', -1, true); await as('driver'); await post(`/deliveries/${last('deliveries')}/done`, { name: 'Security, gate 2' });
  await as('orders'); await send('1000', 0, true); await send('2000', 2); await post(`/orders/${boxes}/complaints`, { kind: 'return', item, qty: '120', reason: 'Boxes at the bottom are crushed' });
  await as('production');
  await post('/repairs', { machine_id: id('machines', 'Polar 115'), reason: 'Blade has to be sharpened', till: day(1) });
  // Money. All amounts, rates and dates are invented examples.
  const K = k => db.get('SELECT id v FROM accounts WHERE key=?', k).v, inv = (o, b) => post(`/orders/${o}/invoice`, { ...b, key: randomUUID() }).then(l => Number(l.split('/').at(-1))), pay = b => post('/payments', { direction: 'in', method: 'Bank transfer', date: day(0), ...b, key: randomUUID() });
  await as('admin'); for (const [d, rate] of [['Printing', 35], ['Finishing', 28], ['Design', 40]]) await post(`/departments/${D(d)}`, { ...Object.fromEntries(Object.entries(db.get('SELECT * FROM departments WHERE id=?', D(d))).map(([k, v]) => [k, v ?? ''])), hour_rate: rate });
  await post('/approval-rules', { credit_on: '1', credit_0: 'manager', discount_on: '1', discount_limit: '10', discount_0: 'manager', margin_0: 'manager', cancel_on: '1', cancel_0: 'manager', rates_0: 'manager', purchase_on: '1', purchase_limit: '3000', purchase_0: 'manager', adjust_on: '1', adjust_limit: '500', adjust_0: 'manager', pay_on: '1', pay_limit: '2000', pay_0: 'manager', entry_on: '1', entry_limit: '100000', entry_0: 'manager', payroll_on: '1', payroll_0: 'admin', overtime_0: 'manager' });
  await as('accountant'); await post('/entries', { date: day(-20), note: 'Money the business started with', a_0: K('bank'), d_0: '80000', a_1: K('cash'), d_1: '5000', a_2: K('opening'), c_2: '85000', key: randomUUID() });
  await post('/assets', { name: 'Heidelberg SM 74', machine_id: id('machines', 'Heidelberg SM 74'), date: '2024-01-15', cost: '240000', used: '60000', rest: '30000', months: '60', starts: day(-45).slice(0, 7) });
  for (const [category, amount, vat, method, k, note] of [['Rent', '9450', '450', 'Bank transfer', -12, 'Workshop'], ['Electricity and water', '1680', '80', 'Bank transfer', -6, ''], ['Transport', '210', '10', 'Cash', -3, 'Fuel']]) await post('/expenses', { category, amount, vat, method, date: day(k), note, key: randomUUID() });
  await inv(gift, { how: 'percent', percent: '50' }); await pay({ party_id: C('Desert Sweets LLC'), order_id: gift, amount: '1500' });
  const first = await inv(boxes, { how: 'qty', [`q_${item}`]: '3000' }); await pay({ party_id: C('Marina Perfumes'), invoice_id: first, amount: '2000', note: 'Transfer 4471' });
  await as('store'); await post(`/orders/${leaf}/use`, { material_id: paper, qty: '180', place: place('Rack B') }); await post(`/orders/${boxes}/use`, { material_id: board, qty: '700', place: place('Rack A') }); await as('accountant');
  await inv(leaf, { how: 'all' }); await pay({ party_id: C('City Print House'), amount: '900', method: 'Cash' });
  await post(`/invoices/${first}/credit`, { how: 'qty', q_0: '120', code: 'DL8.61.1.D', reason: 'Boxes at the bottom were crushed', key: randomUUID() });
  await pay({ party_id: C('Gulf Paper Trading'), direction: 'out', amount: '2400', note: 'Paper of this month' });
  // Staff. People, papers, salaries and rules are invented examples, not advice.
  await as('hr');
  const month = k => { const d = new Date(`${day(0).slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - k); return d.toISOString().slice(0, 7); }, before = month(1), days = Object.fromEntries([1, 2, 3, 4, 5, 6].map(i => [`d${i}`, 1]));
  await post('/shifts', { name: 'Day', starts: '08:00', ends: '17:00', break_min: '60', ...days }); await post('/shifts', { name: 'Evening', starts: '17:00', ends: '02:00', break_min: '60', ...days });
  await post('/leave-types/examples', { a: 1 });
  const E = {};
  for (const [name, job, dep, login, shift, joined, basic, housing, transport] of [['Yusuf', 'Press operator', 'Printing', 'production', 1, '2021-03-01', 3200, 900, 300], ['Rashid', 'Production supervisor', 'Finishing', 'supervisor', 1, '2018-06-10', 5500, 1500, 500], ['Sara', 'Designer', 'Design', 'designer', 1, '2022-01-15', 4200, 1200, 300], ['Hassan', 'Salesman', 'Sales', 'sales', 1, '2020-09-01', 3000, 900, 600], ['Noor', 'Staff office', 'Accounts', 'hr', 1, '2019-02-01', 4000, 1200, 300], ['Dinesh', 'Helper', 'Finishing', '', 2, '2023-05-20', 1500, 500, 200]]) {
    const row = { name, job, department_id: D(dep), shift_id: shift, joined, person_no: String(101 + Object.keys(E).length) }; E[name] = Number((await post('/staff', row)).match(/\d+/)[0]);
    await post(`/staff/${E[name]}`, { ...row, user_id: login && db.get('SELECT id FROM users WHERE username=?', login).id, nationality: 'Example', bank: 'Example Bank', iban: '' }); if (!['Dinesh', 'Noor'].includes(name)) await post(`/attendance/person/${E[name]}/balance`, { type_id: id('leave_types', 'Annual leave'), days: '12', note: 'Left before this system' }); await post(`/staff/${E[name]}/pay`, { starts: joined, basic, housing, transport, other: '0' });
  }
  for (const [name, kind, k] of [['Yusuf', 'visa', 24], ['Yusuf', 'passport', 700], ['Sara', 'insurance', 6], ['Dinesh', 'permit', -3], ['Rashid', 'eid', 75], ['Hassan', 'licence', 400], ['Noor', 'contract', 300]]) await post(`/staff/${E[name]}/docs`, { kind, number: `EXAMPLE-${kind}`, expires: day(k) });
  await post('/payroll/rules', { off_base: 'full', day_div: '30', hours_day: '8', ot_base: 'basic', ot_normal: '125', ot_night: '150', ot_off: '150', eos_first: '21', eos_years: '5', eos_later: '30', eos_min: '1', eos_div: '30', eos_cap: '24', starts: '2018-01-01', note: 'Example numbers' });
  await post('/commission/rules', { starts: `${before}-01`, basis: 'collected', rate: '5', from_1: '10000', rate_1: '7', note: 'Example' }); await post('/commission/targets', { user_id: id('users', 'Hassan'), starts: `${before}-01`, month: '20000', quarter: '60000', year: '240000' });
  // Attendance of last month and this month, with somebody late, a missing time and one day absent.
  await as('admin');
  for (let d = `${before}-01`; d < day(0); d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10)) if (new Date(d).getUTCDay()) for (const [name, e] of Object.entries(E)) {
    const at = Number(d.slice(8)), late = name === 'Yusuf' && at % 9 === 0, evening = name === 'Dinesh';
    if (name === 'Dinesh' && at === 12) await post('/attendance', { id: e, date: d, what: 'absent', note: 'Did not come' });
    else await post('/attendance', { id: e, date: d, what: 'time', note: 'Example', time_in: evening ? '16:55' : late ? '08:25' : '07:55', time_out: name === 'Sara' && at === 5 ? '' : evening ? '02:00' : '17:05' });
  }
  await as('hr'); await post(`/attendance/person/${E.Sara}/requests`, { kind: 'leave', type_id: id('leave_types', 'Annual leave'), starts: day(20), ends: day(26), reason: 'Family visit' });
  await post(`/attendance/person/${E.Yusuf}/requests`, { kind: 'overtime', starts: `${before}-10`, hours: '3', rate: 'normal', reason: 'Urgent boxes' }); const over = last('requests');
  await as('supervisor'); await post(`/requests/${over}`, { ok: '1' }); await as('production'); await post('/me/requests', { kind: 'overtime', starts: day(0), hours: '2', rate: 'normal', reason: 'Finish the gift boxes' });
  await as('hr'); await post('/payroll/items', { employee_id: E.Rashid, kind: 'bonus', amount: '250', month: before, note: 'No complaints last month', key: randomUUID() }); await post('/payroll/advances', { employee_id: E.Dinesh, amount: '600', per_month: '200', money: K('cash'), date: `${before}-08`, note: 'Family', key: randomUUID() });
  await post(`/commission/${id('users', 'Hassan')}/fix`, { month: before });
  const payrollOf = who => post('/payroll/new', { month: before, key: randomUUID(), ...Object.fromEntries(who.map(n => [`e_${E[n]}`, 1])) });
  await as('admin'); const run = await payrollOf(['Yusuf', 'Rashid', 'Hassan', 'Noor', 'Sara']); await post(`${run}/pay`, { ...Object.fromEntries(db.all('SELECT l.id FROM paylines l JOIN employees e ON e.id=l.employee_id WHERE e.name IN (?,?)', 'Yusuf', 'Noor').map(l => [`l_${l.id}`, 1])), money: K('bank'), date: day(0), key: randomUUID() });
  await as('hr'); await payrollOf(['Dinesh']);
  // What a customer does in their own login.
  await as('orders'); const again = (await post('/orders/new', { customer_id: C('Desert Sweets LLC'), title: 'Eid sweet boxes', due: day(18) })).match(/\d+/)[0];
  await post(`/orders/${again}/items/new`, { type: 'other', description: 'Sweet box, gold foil', qty: '3000', price: '5400', unitCost: '1.1', margin: '0' }); await post(`/sales-orders/${db.get('SELECT so_id v FROM orders WHERE id=?', again).v}/quotation`, { a: 1 }); await post(`/quotations/${last('quotations')}/sent`, { how: 'portal' });
  await as('customer'); await post('/portal/ask', { title: '2,000 paper bags with our logo', qty: '2000', size: '30 × 40 × 12 cm', due: day(25), notes: 'Matt lamination, twisted handles.', key: randomUUID() }); await post('/portal/messages', { text: 'Hello, can we get the sweet boxes two days earlier?', key: randomUUID() });
  await as('production');
}

// A picture made here, so that no real artwork is needed.
function picture(k) {
  const w = 600, h = 420, rows = [], back = [[250, 240, 220], [225, 240, 250], [245, 230, 238]][k], main = [[176, 110, 30], [0, 120, 170], [150, 20, 90]][k];
  for (let y = 0; y < h; y++) { const r = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { const d = Math.hypot(x - 300, y - 180), c = y > 380 ? [[0, 147, 208], [212, 21, 124], [242, 197, 0], [27, 29, 34]][Math.floor(x / 150)] : x < 14 || x > 585 || y < 14 ? main : d < 110 && d > 92 ? main : d < 80 && Math.cos(Math.atan2(y - 180, x - 300) * 6) > d / 80 ? main : y > 310 && y < 330 && x > 170 && x < 430 ? main : back; r.set(c, 1 + x * 3); } rows.push(r); }
  const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4); len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(b)); return Buffer.concat([len, b, crc]); }, head = Buffer.alloc(13);
  head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
