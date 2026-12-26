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
import { stepsOf } from '../src/work.js';
import { jobSchedule, plusDays } from '../src/schedule.js';
import { stockOf, placesOf } from '../src/stock.js';
import { report } from '../src/admin.js';

const dir = mkdtempSync(join(tmpdir(), 'press-test-')), db = openDb(':memory:');
let server, base;
class Client {
  async req(path, body) {
    const r = await fetch(base + path, { redirect: 'manual', method: body ? 'POST' : 'GET', body: body && (body instanceof FormData ? body : new URLSearchParams(body)), headers: { cookie: this.cookie ?? '' } });
    const c = r.headers.getSetCookie().find(x => x.startsWith('sid=')); if (c) this.cookie = c.split(';')[0];
    return { status: r.status, to: r.headers.get('location'), text: await r.text(), type: r.headers.get('content-type') };
  }
  async ok(path, body) { const r = await this.req(path, body); assert.equal(r.status, body ? 302 : 200, `${path}: ${/<h1>(.*?)<\/h1>/.exec(r.text)?.[1]}`); return r; }
  async no(status, path, body, says) { const r = await this.req(path, body); assert.equal(r.status, status, path); if (says) assert.match(r.text, says); }
}
const who = {}, x = { a: '1' }, uid = n => db.get('SELECT id FROM users WHERE username=?', n).id, party = n => db.get('SELECT id FROM parties WHERE name=?', n).id, today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format();
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40)]), file = (name = 'art.png', b = PNG) => { const f = new FormData(); f.append('file', new Blob([b]), name); return f; };
const job = id => db.get('SELECT * FROM orders WHERE id=?', id), art = id => db.get('SELECT * FROM artworks WHERE order_id=? ORDER BY no DESC', id), step = (id, name) => stepsOf(db, id).filter(s => s.name === name && s.status !== 'skipped').at(-1);
const TICKS = Object.fromEntries(['size', 'bleed', 'resolution', 'colours', 'fonts', 'overprint'].map(k => [`c_${k}`, '1']));
async function started(title, o = {}) {
  const { qty = '1000', type, ...head } = o, p = (await who.desk.ok('/orders/new', { customer_id: party('Alpha'), title, designer_id: uid('des'), ...head })).to;
  await who.desk.ok(`${p}/items/new`, { type: 'other', description: title, qty, price: '1000', unitCost: '1', margin: '0' });
  await who.desk.ok(`${p}/agreed`, x); return Number(p.split('/').at(-1));
}
const approve = async id => { await who.des.ok(`/upload/artwork/${id}`, file()); const a = art(id); await who.des.ok(`/artworks/${a.id}/check`, TICKS); await who.desk.ok(`/artworks/${a.id}/answer`, { answer: 'yes', name: 'Mr A', how: 'told' }); };
// The form of the route page as the browser would send it.
const plan = (id, change = {}) => { const b = {}; for (const s of stepsOf(db, id)) { const a = `s${s.id}_`; if (s.status !== 'skipped') b[`${a}on`] = '1'; Object.assign(b, { [`${a}by`]: s.machine_id ? `m${s.machine_id}` : s.supplier_id ? `s${s.supplier_id}` : '', [`${a}user`]: s.user_id ?? '', [`${a}in`]: s.plan_in, [`${a}out`]: s.plan_out, [`${a}min`]: s.plan_min ?? '', [`${a}from`]: s.not_before, [`${a}note`]: s.note }); for (const [k, v] of Object.entries(change[s.name] ?? {})) b[a + k] = v; } return b; };
const card = async (id, change) => { await who.desk.ok(`/orders/${id}/route`, x); await who.desk.ok(`/orders/${id}/route/save`, { ...plan(id, change), release: '1' }); };
const go = (id, name, b, c = who.prod) => c.req(`/work/${step(id, name).id}`, { key: randomUUID(), ...b });
const does = async (id, name, b, c) => { const r = await go(id, name, b, c); assert.equal(r.status, 302, `${name}: ${/<h1>(.*?)<\/h1>/.exec(r.text)?.[1]}`); };
const refuses = async (id, name, b, re, c) => { const r = await go(id, name, b, c); assert.equal(r.status, 400, name); assert.match(r.text, re); };
const whole = async (id, name, b) => { await does(id, name, { do: 'start' }); await does(id, name, { do: 'done', ...b }); };
const check = (id, b, c = who.sup) => c.req(`/work/${step(id, 'Quality check').id}/check`, { key: randomUUID(), p0: '1', p1: '1', p2: '1', p3: '1', sample: '20', ...b });

before(async () => {
  await new Promise(r => { server = createApp(db, { setupCode: '1', filesDir: join(dir, 'files') }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  const a = who.admin = new Client();
  await a.ok('/setup', { code: '1', name: 'Press', currency: 'AED', decimals: '2', vat: '5', timezone: 'Asia/Dubai', admin: 'A', username: 'admin', password: 'longpass1' });
  for (const [u, role] of [['manager', 'manager'], ['desk', 'orders'], ['des', 'designer'], ['des2', 'designer'], ['sup', 'supervisor'], ['prod', 'production'], ['sales', 'sales'], ['acc', 'accountant'], ['store', 'storekeeper'], ['die', 'die'], ['buyer', 'purchaser'], ['driver', 'driver'], ['driver2', 'driver']]) { await a.ok('/users', { name: u, username: u, password: 'longpass1', role }); who[u] = new Client(); await who[u].ok('/login', { username: u, password: 'longpass1' }); }
  for (const name of ['Alpha', 'Beta']) await a.ok('/customers', { name, phone: '050 1' });
  for (const [u, p] of [['cust', 'Alpha'], ['other', 'Beta']]) { await a.ok(`/customers/${party(p)}/logins`, { username: u, password: 'longpass1' }); who[u] = new Client(); await who[u].ok('/login', { username: u, password: 'longpass1' }); }
  for (const m of [['Press 1', 'Offset press', '5000'], ['Press 2', 'Offset press', '5000'], ['Cutter', 'Die cutting', '2000']]) await a.ok('/machines', { name: m[0], kind: m[1], status: 'working', speed: m[2], setup_min: '30', hours_day: '8' });
  await a.ok('/suppliers', { name: 'Outside Foils', lead_days: '3' }); await a.ok('/suppliers', { name: 'No Days' });
  await a.ok('/suppliers', { name: 'Paper Mill', lead_days: '5' });
  for (const m of [{ name: 'Board', form: 'sheet', gsm: '300', width: '70', height: '100', qty: '1000', cost: '1' }, { name: 'Glue', form: 'other', unit: 'kg', qty: '10', cost: '5' }]) await a.ok('/stock', m);
  who.guest = new Client();
});
after(() => { server.close(); server.closeAllConnections(); db.close(); rmSync(dir, { recursive: true, force: true }); });


const mat = n => stockOf(db).find(m => m.name === n), po = () => db.get('SELECT * FROM purchase_orders ORDER BY id DESC'), lineOf = id => db.get('SELECT * FROM stock_orders WHERE po_id=? ORDER BY id DESC', id), owes = n => db.get('SELECT COALESCE((SELECT SUM(payable) FROM moves WHERE supplier_id=p.id),0)+COALESCE((SELECT SUM(amount) FROM bills WHERE supplier_id=p.id AND outwork_id IS NOT NULL AND void_at IS NULL),0) v FROM parties p WHERE name=?', n).v;
const sane = () => { for (const m of stockOf(db)) { assert.ok(m.qty >= 0 && m.free >= 0 && m.value >= 0, `${m.name}: ${m.qty} ${m.free} ${m.value}`); if (!m.qty) assert.equal(m.value, 0); for (const p of placesOf(db, m.id)) assert.ok(p.qty >= 0, `${m.name} in ${p.name}`); } };
const book = async (b, c = who.buyer) => { await c.ok('/purchasing', { material_id: mat('Board').id, supplier_id: party('Paper Mill'), qty: '100', price: '1', ...b }); return po(); };

test('reserve, issue, return: free stock never goes below zero, also when many ask at once', async () => {
  const [a, b, c] = [await started('Res A'), await started('Res B'), await started('Res C')], m = mat('Board').id;
  await who.sup.ok(`/orders/${a}/reserve`, { material_id: m, qty: '600' }); assert.deepEqual([mat('Board').qty, mat('Board').reserved, mat('Board').free], [1000, 600, 400]);
  await who.sup.no(400, `/orders/${b}/reserve`, { material_id: m, qty: '500' }, /reserved for other jobs/); await who.sup.no(400, `/orders/${b}/use`, { material_id: m, qty: '401' }, /reserved for other jobs/);
  const all = await Promise.all(Array.from({ length: 20 }, (_, i) => who[i % 2 ? 'sup' : 'admin'].req(`/orders/${i % 4 ? b : c}/reserve`, { material_id: m, qty: '30' })));
  assert.equal(all.filter(r => r.status === 302).length, 13); assert.equal(mat('Board').free, 10); sane();
  await who.sup.ok(`/orders/${a}/use`, { material_id: m, qty: '605' }); assert.deepEqual([mat('Board').qty, mat('Board').free, db.get('SELECT COUNT(*) c FROM reservations WHERE order_id=?', a).c], [395, 5, 0], 'its own reservation first, then free stock');
  await who.sup.no(400, `/orders/${a}/return`, { material_id: m, qty: '606' }); await who.sup.ok(`/orders/${a}/return`, { material_id: m, qty: '5' }); assert.equal(mat('Board').qty, 400);
  assert.equal(db.get("SELECT -SUM(value) v FROM moves WHERE order_id=? AND kind IN ('use','return')", a).v, 600000, 'the job pays for what it kept');
  const use = db.get("SELECT id FROM moves WHERE order_id=? AND kind='use'", a).id; await who.admin.no(400, `/moves/${use}/reverse`, x, /already given back/);
  // A count that finds less takes from the newest promises, never below zero.
  await who.store.ok(`/stock/${m}/count`, { qty: '200', note: 'wet' }); assert.deepEqual([mat('Board').qty, mat('Board').free, mat('Board').reserved], [200, 0, 200]); sane();
  // A cancelled job lets go.
  await who.admin.ok(`/orders/${b}/status`, { status: 'cancelled' }); assert.equal(db.get('SELECT COUNT(*) c FROM reservations WHERE order_id=?', b).c, 0); assert.ok(mat('Board').free > 0);
  await who.prod.no(403, `/stock/${m}/count`, { qty: '1' }); await who.sales.no(403, `/orders/${c}/reserve`, { material_id: m, qty: '1' });
  await who.admin.ok('/settings/stock', { auto_reserve: '1' }); assert.equal(db.get("SELECT value v FROM settings WHERE key='auto_reserve'").v, '1'); await who.admin.ok('/settings/stock', x);
});

test('places: goods are somewhere, moving them changes nothing else', async () => {
  await who.store.ok('/places', { name: 'Shelf B' }); const m = mat('Glue').id, to = db.get("SELECT id FROM places WHERE name='Shelf B'").id;
  const before = mat('Glue'); await who.store.ok(`/stock/${m}/transfer`, { place: '1', to, qty: '4' }); const now = mat('Glue');
  assert.deepEqual([now.qty, now.value], [before.qty, before.value]); assert.deepEqual(placesOf(db, m).map(p => p.qty), [6, 4]);
  await who.store.no(400, `/stock/${m}/transfer`, { place: to, to: '1', qty: '5' }); await who.store.no(400, `/stock/${m}/transfer`, { place: '1', to: '1', qty: '1' });
  await who.store.no(400, `/stock/${m}/scrap`, { place: to, qty: '5', note: 'dry' }); await who.store.ok(`/stock/${m}/scrap`, { place: to, qty: '1', note: 'dry' }); assert.deepEqual([mat('Glue').qty, mat('Glue').value], [9, 45000]);
  await who.store.ok('/stock/count', { place: String(to), [`e_${m}`]: '3', [`c_${m}`]: '2' }); assert.equal(placesOf(db, m).find(p => p.id === to).qty, 2); await who.admin.ok('/places'); sane();
});

test('customer’s own material costs nothing and is only for that customer', async () => {
  await who.admin.ok('/stock', { name: 'Alpha board', form: 'sheet', gsm: '300', width: '70', height: '100', owner_id: party('Alpha') }); const m = mat('Alpha board');
  assert.equal(m.owner_id, party('Alpha')); await who.store.ok(`/stock/${m.id}/given`, { qty: '50' }); assert.deepEqual([mat('Alpha board').qty, mat('Alpha board').value], [50, 0]);
  const mine = await started('Own'), other = await started('Not own', { customer_id: party('Beta') });
  await who.sup.no(400, `/orders/${other}/use`, { material_id: m.id, qty: '1' }, /belongs to Alpha/); await who.sup.no(400, `/orders/${other}/reserve`, { material_id: m.id, qty: '1' }); await who.sup.ok(`/orders/${mine}/use`, { material_id: m.id, qty: '10' });
  await who.buyer.no(400, '/purchasing', { material_id: m.id, supplier_id: party('Paper Mill'), qty: '1' }, /belongs to a customer/);
  assert.equal((await who.sup.ok(`/orders/${other}`)).text.includes('Alpha board'), false);
});

test('buying: request, compare, order, part deliveries, refused goods, invoice, goods sent back', async () => {
  const id = await started('Buy'), m = mat('Board').id, mill = party('Paper Mill');
  await who.sup.ok('/purchase-requests', { material_id: m, qty: '500', order_id: id }); await who.prod.no(403, '/purchasing');
  await who.buyer.ok('/offers', { material_id: m, supplier_id: mill, qty: '100', price: '0.9', lead_days: '4' }); await who.buyer.ok('/offers', { material_id: m, supplier_id: party('No Days'), qty: '100', price: '0.8' });
  assert.match((await who.buyer.ok(`/offers?material=${m}`)).text, /0\.8[\s\S]*0\.9/);
  const r = db.get('SELECT id FROM purchase_requests ORDER BY id DESC').id; await who.buyer.ok('/purchase-requests/order', { [`on_r${r}`]: '1', [`q_r${r}`]: '500', [`s_r${r}`]: mill });
  const p = po(), go = `/purchasing/${p.id}`, l = () => lineOf(p.id); assert.deepEqual([p.status, l().price, l().order_id, db.get('SELECT status v FROM purchase_requests WHERE id=?', r).v], ['draft', 900000, id, 'ordered']);
  await who.buyer.no(400, `${go}/receive`, { [`q_${l().id}`]: '1' }); await who.buyer.ok(`${go}/order`, x); assert.equal(l().expected, plusDays(today(), 5));
  // The storekeeper receives and never sees a price.
  const page = (await who.store.ok(go)).text; assert.equal(/0\.9|450/.test(page.replace(/name="key" value="[^"]*"/g, '')), false); await who.store.no(403, `${go}/bill`, { no: '1', date: today(), amount: '1' });
  const start = mat('Board').qty, key = randomUUID(), q = `q_${l().id}`;
  await who.store.no(400, `${go}/receive`, { [q]: '100', [`bad_${l().id}`]: '20' }, /Write why/);
  await Promise.all([1, 2].map(() => who.store.ok(`${go}/receive`, { key, [q]: '300', [`bad_${l().id}`]: '20', note: 'wet corners', doc: 'DN 7' })));
  assert.deepEqual([mat('Board').qty - start, l().received, l().rejected, l().status, owes('Paper Mill')], [300, 300, 20, 'open', 270000], 'pressed twice counts once');
  await who.store.no(400, `${go}/receive`, { [q]: '201' }, /only 200/); await who.store.ok(`${go}/receive`, { [q]: '200' }); assert.deepEqual([po().status, owes('Paper Mill')], ['closed', 450000]);
  // Invoice: a different amount needs a word, and only changes the debt by the difference.
  await who.buyer.no(400, `${go}/bill`, { no: 'M-1', date: today(), amount: '460' }, /10\.00 AED different/); await who.buyer.ok(`${go}/bill`, { no: 'M-1', date: today(), amount: '460', note: 'transport' }); assert.equal(owes('Paper Mill'), 460000);
  await who.buyer.no(400, `${go}/bill`, { no: 'M-2', date: today(), amount: '1' }, /No goods are waiting/); sane();
  const bill = db.get("SELECT id FROM bills WHERE no='M-1'").id, p2 = await book(); await who.store.ok(`/purchasing/${p2.id}/receive`, { qty: '100' }); await who.buyer.no(400, `/purchasing/${p2.id}/bill`, { no: 'm-1', date: today(), amount: '100' }, /already entered/);
  await who.buyer.ok(`/bills/${bill}/void`, x); assert.equal(owes('Paper Mill'), 550000); await who.buyer.ok(`${go}/bill`, { no: 'M-1', date: today(), amount: '450' });
  await who.store.no(400, `${go}/back`, { line: l().id, qty: '501', why: 'torn' }); await who.store.ok(`${go}/back`, { line: l().id, qty: '100', why: 'torn', again: '1' });
  assert.deepEqual([owes('Paper Mill'), l().status, l().received], [460000, 'open', 400]); await who.buyer.ok(`${go}/close`, x); assert.equal(l().status, 'received'); sane();
  assert.match((await who.acc.ok(`/suppliers/${mill}`)).text, /460\.00/); for (const u of ['/supplier-report', '/purchase-requests/print', `${go}/print`, '/purchasing']) await who.buyer.ok(u);
});

test('approval: orders above the limit and stock corrections wait for a yes', async () => {
  await who.admin.ok('/approval-rules', { purchase_on: '1', purchase_limit: '200', purchase_0: 'manager', adjust_on: '1', adjust_limit: '20', adjust_0: 'manager' });
  assert.equal((await book()).status, 'open', 'a small one goes at once'); const big = await book({ qty: '300' }); assert.equal(big.status, 'waiting');
  await who.store.no(400, `/purchasing/${big.id}/receive`, { qty: '300' }); const a = () => db.get('SELECT * FROM approvals ORDER BY id DESC').id;
  await who.manager.ok(`/approvals/${a()}`, { ok: '0', note: 'too much' }); assert.equal(po().status, 'draft'); await who.buyer.ok(`/purchasing/${big.id}/order`, x); await who.manager.ok(`/approvals/${a()}`, { ok: '1' }); assert.equal(po().status, 'open');
  const m = mat('Board'), was = m.qty; await who.store.ok(`/stock/${m.id}/count`, { place: '1', qty: String(was - 100), note: 'missing' }); assert.equal(mat('Board').qty, was, 'nothing changes before the yes');
  await who.store.no(400, `/stock/${m.id}/count`, { place: '1', qty: '1', note: 'again' }, /already waits/); await who.buyer.no(403, `/approvals/${a()}`, { ok: '1' }); await who.manager.ok(`/approvals/${a()}`, { ok: '1' }); assert.equal(mat('Board').qty, was - 100);
  await who.admin.ok('/approval-rules', { purchase_0: 'manager', adjust_0: 'manager' }); sane();
});

test('leftovers: real sizes, found for a job, no value, never more than there are', async () => {
  const id = await started('Left'), m = mat('Board').id, worth = mat('Board').value;
  await who.sup.no(400, '/offcuts', { material_id: m, w: '80', h: '101', qty: '1', condition: 'good' }, /cannot be larger/); await who.sup.ok('/offcuts', { material_id: m, w: '35', h: '50', qty: '40', condition: 'good', order_id: id });
  const c = db.get('SELECT id FROM offcuts').id, both = await Promise.all([1, 2].map(() => who.sup.req(`/offcuts/${c}/take`, { qty: '30', order_id: id }))); assert.deepEqual(both.map(r => r.status).sort(), [302, 400]);
  await who.sup.ok(`/offcuts/${c}/take`, { qty: '10', note: 'dirty' }); assert.equal((await who.sup.ok('/offcuts')).text.includes('35 × 50'), false); assert.equal(mat('Board').value, worth); await who.sales.no(403, '/offcuts');
});

const w = id => db.get('SELECT * FROM outwork WHERE order_id=? ORDER BY id DESC', id), sum = id => db.get("SELECT COALESCE(SUM(qty),0) s, COALESCE(SUM(good),0) g, COALESCE(SUM(bad),0) b, COALESCE(SUM(lost),0) l FROM outwork_moves WHERE void=0 AND outwork_id=?", id);
test('outside work on a step: part by part, everything is accounted for, the step counts the same', async () => {
  const id = await started('Foil box', { type: 'Printing' }); await approve(id); await card(id);
  const name = stepsOf(db, id).find(s => s.kind === 'work' && !s.once).name, s = () => step(id, name), send = (c, b) => c.req(`/orders/${id}/outwork`, { step: s().id, what: 'Foil', supplier_id: party('Outside Foils'), qty: s().plan_in, price: '50', basis: 'kpiece', ...b });
  for (const e of stepsOf(db, id).filter(e => e.kind === 'work' && e.once && e.status !== 'skipped')) await whole(id, e.name);
  assert.match((await who.desk.ok(`/orders/${id}/outwork?step=${s().id}`)).text, /Send work outside/); await who.prod.no(403, `/orders/${id}/outwork`);
  assert.equal((await send(who.sup)).status, 302); const o = w(id), go = `/outwork/${o.id}`, q = s().plan_in; assert.deepEqual([o.price, o.due], [null, plusDays(today(), 3)], 'a supervisor sees and sets no price'); assert.equal((await send(who.sup)).to, go);
  await who.sup.ok(`${go}/cancel`, x); await who.admin.ok(`/orders/${id}/outwork`, { step: s().id, what: 'Foil', supplier_id: party('Outside Foils'), qty: String(q), price: '50', basis: 'kpiece' });
  const o2 = w(id), g2 = `/outwork/${o2.id}`, part = Math.floor(q / 2); await who.sup.no(400, `${g2}/send`, { qty: String(q + 1) }); await who.store.ok(`${g2}/send`, { key: randomUUID(), qty: String(part) });
  assert.equal(s().status, 'running'); await refuses(id, name, { do: 'report', good: '1' }, /Count it on W-/);
  await who.store.no(400, `${g2}/back`, { good: String(part + 1) }, /More cannot come back/); await who.store.no(400, `${g2}/back`, { good: '1', bad: '2' }, /Write why/); await who.store.no(400, `${g2}/finish`, x);
  const key = randomUUID(); await Promise.all([1, 2].map(() => who.store.ok(`${g2}/back`, { key, good: String(part - 5), bad: '3', lost: '2', reason: 'scratched' })));
  assert.deepEqual({ ...sum(o2.id) }, { s: part, g: part - 5, b: 3, l: 2 }); assert.deepEqual([s().good, s().bad], [part - 5, 5]);
  const back = db.get("SELECT id FROM outwork_moves WHERE outwork_id=? AND kind='back'", o2.id).id; await who.desk.ok(`/outwork/moves/${back}/void`, x); assert.deepEqual([s().good, s().bad], [0, 0]);
  await who.store.ok(`${g2}/back`, { good: String(part - 5), bad: '5', reason: 'scratched' }); await who.store.ok(`${g2}/send`, { qty: String(q - part) }); assert.equal(jobSchedule(db, db.settings(), today()).slots.find(z => z.step.id === s().id).to, plusDays(today(), 2), 'the plan waits for the promised day');
  await who.store.ok(`${g2}/back`, { good: String(q - part) }); assert.deepEqual([w(id).status, s().status, s().good, s().bad], ['done', 'done', q - 5, 5]); await who.store.no(400, `${g2}/back`, { good: '1' }, /already closed/);
  // Invoice against the good ones.
  const due = ((q - 5) * 50 / 1000).toFixed(2), was = owes('Outside Foils'), profit = report(db, '2000-01-01', '2999-01-01').profit; await who.buyer.no(400, `${g2}/bill`, { no: 'F1', date: today(), amount: '500' }, /different from the agreed/); await who.buyer.ok(`${g2}/bill`, { no: 'F1', date: today(), amount: '500', note: 'minimum charge' });
  assert.ok(Number(due) > 0); assert.equal(owes('Outside Foils') - was, 500000); assert.equal(profit - report(db, '2000-01-01', '2999-01-01').profit, 500000); assert.match((await who.admin.ok(`/orders/${id}`)).text, /Outside work[\s\S]*?500\.00/); await who.buyer.ok(`/bills/${db.get("SELECT id FROM bills WHERE no='F1'").id}/void`, x); assert.equal(owes('Outside Foils'), was);
  const slip = (await who.sup.ok(`${g2}/print`)).text; assert.equal(slip.includes('Alpha'), false, 'the supplier does not learn the customer'); assert.equal(/500\.00/.test((await who.store.ok(g2)).text), false);
});
test('outside work for a whole job without a job card', async () => {
  const id = await started('Whole'); await who.desk.ok(`/orders/${id}/outwork`, { step: '', what: 'Everything', supplier_id: party('No Days'), qty: '1000', unit: 'pcs' }); const go = `/outwork/${w(id).id}`;
  await who.desk.ok(`${go}/send`, { qty: '1000' }); await who.desk.ok(`${go}/back`, { good: '990', lost: '10', reason: 'missing' }); assert.equal(w(id).status, 'done'); for (const u of ['/outwork', go, `${go}/print`]) await who.desk.ok(u); await who.driver.no(403, '/outwork');
});

const dn = () => db.get('SELECT * FROM deliveries ORDER BY id DESC'), itemOf = id => db.get('SELECT id FROM items WHERE order_id=?', id).id, ready = async id => { for (const s of ['printing', 'finishing', 'ready']) await who.admin.ok(`/orders/${id}/status`, { status: s }); }, trip = (id, qty, b = {}, c = who.desk) => c.req('/deliveries', { job: id, [`q_${itemOf(id)}`]: String(qty), place: 'collect', date: today(), ...b });
test('deliveries in parts: never more than is left, delivered only when all has arrived', async () => {
  const id = await started('Parts'); await ready(id); const i = itemOf(id);
  await who.store.ok(`/orders/${id}/packs`, { item: i, qty: '1000', per_box: '300', place: 'Gate' }); assert.equal((await who.store.ok(`/orders/${id}/labels`)).text.match(/class="label"/g).length, 4);
  const key = randomUUID(), two = await Promise.all([1, 2].map(() => trip(id, 400, { key, driver: uid('driver') }))); assert.equal(two[0].to, two[1].to); const a = dn();
  assert.equal(db.get('SELECT boxes v FROM delivery_lines WHERE delivery_id=?', a.id).v, 2); assert.equal((await trip(id, 601)).status, 400); await who.desk.no(400, `/orders/${id}/status`, { status: 'delivered' }, /still open/);
  const race = await Promise.all([1, 2, 3].map(() => trip(id, 350))); assert.equal(race.filter(r => r.status === 302).length, 1); const b = dn();
  await who.driver.ok('/deliveries'); await who.driver.ok(`/deliveries/${a.id}`); await who.driver2.no(404, `/deliveries/${a.id}`); await who.driver.ok(`/deliveries/${b.id}`);
  await who.driver.no(400, `/deliveries/${a.id}/done`, { name: 'Z' }, /not on the way/); await who.driver.ok(`/deliveries/${a.id}/leave`, x); await who.driver.no(400, `/deliveries/${a.id}/done`, { name: '' }); await who.driver.ok(`/upload/proof/${a.id}`, file('sign.png')); await who.driver.ok(`/deliveries/${a.id}/done`, { name: 'Mr Said' });
  assert.equal(job(id).status, 'ready'); const f = db.get('SELECT id FROM files WHERE delivery_id=?', a.id).id; assert.equal((await who.driver.req(`/files/${f}`)).status, 200); await who.driver2.no(404, `/files/${f}`); await who.guest.no(302, `/files/${f}`);
  await who.driver.ok(`/deliveries/${b.id}/leave`, x); await who.driver.ok(`/deliveries/${b.id}/failed`, { why: 'closed', date: plusDays(today(), 1) }); assert.equal(dn().status, 'planned'); await who.desk.ok(`/deliveries/${b.id}/cancel`, x);
  assert.equal((await trip(id, 600, { now: '1' })).status, 302); assert.equal(dn().status, 'out');
  // The customer confirms on their own page, and only theirs.
  await who.other.no(404, `/portal/received/${dn().id}`, x); assert.match((await who.cust.ok('/portal')).text, /on the way/); await who.cust.ok(`/portal/received/${dn().id}`, x); assert.deepEqual([dn().status, job(id).status], ['delivered', 'delivered']);
  await who.desk.ok(`/deliveries/${dn().id}/undo`, x); assert.equal(job(id).status, 'ready'); await who.desk.ok(`/deliveries/${dn().id}/done`, { name: 'Mr B' }); assert.equal(job(id).status, 'delivered');
  // Something comes back, and good pieces go again.
  await who.desk.no(400, `/orders/${id}/complaints`, { kind: 'return', item: i, qty: '1001', reason: 'colour' }); const c = (await who.desk.ok(`/orders/${id}/complaints`, { kind: 'return', item: i, qty: '100', reason: 'colour' })).to; await who.desk.ok(`/upload/complaint/${c.split('/').at(-1)}`, file());
  await who.driver.no(403, `${c}/close`, { todo: 'none', answer: 'x' }); await who.desk.ok(`${c}/close`, { todo: 'resend', again: '100', answer: 'new ones' }); assert.equal(job(id).status, 'ready');
  assert.equal((await trip(id, 101)).status, 400); await trip(id, 100, { now: '1' }); await who.desk.ok(`/deliveries/${dn().id}/done`, { name: 'Mr B' }); assert.equal(job(id).status, 'delivered');
});
test('a job closed by hand still works with complaints; goods not made cannot leave', async () => {
  const id = await started('By hand'); await ready(id); await who.desk.ok(`/orders/${id}/status`, { status: 'delivered' }); const c = (await who.desk.ok(`/orders/${id}/complaints`, { kind: 'return', item: itemOf(id), qty: '10', reason: 'bent' })).to;
  await who.sup.ok(`${c}/close`, { todo: 'resend', again: '10', answer: 'ok' }); assert.equal((await trip(id, 11)).status, 400); await trip(id, 10, { now: '1' }); await who.desk.ok(`/deliveries/${dn().id}/done`, { name: 'B' }); assert.equal(job(id).status, 'delivered');
  const two = await started('Card'); await approve(two); await card(two); assert.equal((await trip(two, 1)).status, 400); const work = stepsOf(db, two).filter(s => s.kind === 'work');
  await whole(two, work[0].name); if (work.length > 1) assert.equal((await trip(two, 1)).status, 400, 'only the last step makes finished pieces');
});
test('several jobs of a customer in one delivery; held jobs stay; a neutral note hides our name', async () => {
  const a = await started('Many A', { blind: '1' }), b = await started('Many B'), z = await started('Foreign', { customer_id: party('Beta') }); for (const i of [a, b, z]) await ready(i); if (db.get('SELECT blind v FROM sales_orders WHERE id=?', job(a).so_id).v !== 1) db.update('sales_orders', job(a).so_id, { blind: 1 });
  db.update('orders', b, { held: 'unpaid' }); assert.equal((await trip(a, 1000, { [`q_${itemOf(b)}`]: '1000' })).status, 400); db.update('orders', b, { held: '' });
  await trip(a, 1000, { [`q_${itemOf(b)}`]: '1000', [`q_${itemOf(z)}`]: '1000', now: '1' }); assert.deepEqual(db.all('SELECT order_id v FROM delivery_lines WHERE delivery_id=? ORDER BY id', dn().id).map(l => l.v), [a, b], 'never another customer’s goods');
  const note = (await who.driver.ok(`/deliveries/${dn().id}/print`)).text.match(/<article class="paper[\s\S]*<\/article>/)[0]; assert.equal(note.includes('>Press<'), false); assert.equal(/AED/.test(note), false);
  await who.driver.ok(`/deliveries/${dn().id}/done`, { name: 'C' }); assert.deepEqual([job(a).status, job(b).status], ['delivered', 'delivered']);
});

test('a driver sees deliveries and nothing else', async () => {
  const id = await started('Hidden'); await who.driver.ok('/'); for (const u of ['/orders', '/customers', '/stock', '/purchasing', '/dies', '/reports', '/outwork', '/complaints']) { const r = await who.driver.req(u); assert.ok([403, 404].includes(r.status) || (u === '/orders' && !r.text.includes('Hidden')) || (u === '/complaints' && r.status === 200), `${u} ${r.status}`); }
  assert.notEqual((await who.driver.req(`/orders/${id}`)).status, 200); await who.driver.no(403, `/deliveries/new?job=${id}`); for (const u of ['/purchasing', '/outwork', '/deliveries', '/complaints', '/offcuts']) await who.cust.no(302, u);
});

test('a database of version 6 keeps its stock orders, movements and values', () => {
  const p = join(dir, 'v6.db'), old = new DatabaseSync(p); old.exec(SCHEMA); for (const m of MIGRATIONS.slice(0, 4)) typeof m === 'string' ? old.exec(m) : m(old); old.exec('PRAGMA user_version=6');
  old.exec("INSERT INTO users(name,username,pass,role) VALUES('A','a','x','admin'); INSERT INTO parties(kind,name,created) VALUES('supplier','S','2026-01-01'); INSERT INTO materials(name,unit) VALUES('M','sheet'); INSERT INTO stock_orders(material_id,supplier_id,qty,status,date,user_id) VALUES(1,1,100,'open','2026-01-01',1),(1,1,50,'received','2026-01-01',1); INSERT INTO moves(material_id,kind,qty,value,payable,supplier_id,date,user_id) VALUES(1,'purchase',50,45000,45000,1,'2026-01-02',1),(1,'use',-20,-18000,0,NULL,'2026-01-03',1);"); old.close();
  const now = openDb(p); assert.deepEqual(now.all('SELECT status FROM purchase_orders ORDER BY id').map(r => r.status), ['open', 'closed']); const m = stockOf(now)[0]; assert.deepEqual([m.qty, m.value, m.free], [30, 27000, 30]); assert.deepEqual(now.all('PRAGMA foreign_key_check'), []); now.close();
});
