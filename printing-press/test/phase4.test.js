import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { openDb, SCHEMA } from '../src/db.js';
import { MIGRATIONS } from '../src/migrations.js';
import { createApp } from '../src/app.js';
import { stepsOf, lookAt, order as sortSteps } from '../src/work.js';
import { place, jobSchedule, plusDays } from '../src/schedule.js';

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
  for (const [u, role] of [['manager', 'manager'], ['desk', 'orders'], ['des', 'designer'], ['des2', 'designer'], ['sup', 'supervisor'], ['prod', 'production'], ['sales', 'sales'], ['acc', 'accountant'], ['store', 'storekeeper'], ['die', 'die']]) { await a.ok('/users', { name: u, username: u, password: 'longpass1', role }); who[u] = new Client(); await who[u].ok('/login', { username: u, password: 'longpass1' }); }
  for (const name of ['Alpha', 'Beta']) await a.ok('/customers', { name, phone: '050 1' });
  for (const [u, p] of [['cust', 'Alpha'], ['other', 'Beta']]) { await a.ok(`/customers/${party(p)}/logins`, { username: u, password: 'longpass1' }); who[u] = new Client(); await who[u].ok('/login', { username: u, password: 'longpass1' }); }
  for (const m of [['Press 1', 'Offset press', '5000'], ['Press 2', 'Offset press', '5000'], ['Cutter', 'Die cutting', '2000']]) await a.ok('/machines', { name: m[0], kind: m[1], status: 'working', speed: m[2], setup_min: '30', hours_day: '8' });
  await a.ok('/suppliers', { name: 'Outside Foils', lead_days: '3' }); await a.ok('/suppliers', { name: 'No Days' });
  who.guest = new Client();
});
after(() => { server.close(); server.closeAllConnections(); db.close(); rmSync(dir, { recursive: true, force: true }); });

test('jobs without a job card keep the simple way, unless every job must have one', async () => {
  const id = await started('Simple');
  await who.prod.ok(`/orders/${id}/status`, { status: 'printing' }); assert.equal(job(id).status, 'printing');
  await who.manager.ok('/workflows/settings', { art_days: '14', card_must: '1' });
  await who.prod.no(400, `/orders/${id}/status`, { status: 'finishing' }, /job card first/);
  await who.manager.ok('/workflows/settings', { art_days: '14' });
  await who.prod.ok(`/orders/${id}/status`, { status: 'finishing' });
});

test('a whole job through its card: nothing can be skipped, the stage follows the steps', async () => {
  const id = await started('Whole');
  await who.prod.no(403, `/orders/${id}/route`, x); await who.des.no(403, `/orders/${id}/route`, x);
  await who.desk.ok(`/orders/${id}/route`, x);
  assert.deepEqual(stepsOf(db, id).filter(s => s.status !== 'skipped').map(s => s.name), ['Artwork', 'Plates', 'Printing', 'Cutting', 'Quality check', 'Packing']);
  await refuses(id, 'Plates', { do: 'start' }, /not released/);
  await who.desk.ok(`/orders/${id}/route/save`, { ...plan(id, { Printing: { by: `m${db.get("SELECT id FROM machines WHERE name='Press 1'").id}`, min: '90' } }), release: '1' });
  await who.prod.no(400, `/orders/${id}/status`, { status: 'printing' }, /has a job card/);
  await refuses(id, 'Plates', { do: 'start' }, /First finish: Artwork/);
  await approve(id);
  assert.equal(job(id).status, 'printing', 'approval moves the job on');
  await refuses(id, 'Printing', { do: 'start' }, /First finish: Plates/); await refuses(id, 'Packing', { do: 'done', good: '1000' }, /First finish/);
  await whole(id, 'Plates', {}); await whole(id, 'Printing', { good: '980', bad: '20', defect: 'Wrong colour' });
  assert.equal(job(id).status, 'finishing');
  await refuses(id, 'Packing', { do: 'start' }, /First finish: Quality check/);
  await whole(id, 'Cutting', { good: '980' });
  assert.equal((await check(id, { good: '980' }, who.prod)).status, 403, 'operators cannot pass their own work');
  assert.equal((await check(id, { good: '980' })).status, 302);
  await whole(id, 'Packing', { good: '980' });
  assert.equal(job(id).status, 'ready');
  assert.match((await who.desk.ok(`/orders/${id}`)).text, /980.*good pieces of.*1000|good pieces/s);
  await who.prod.ok(`/orders/${id}/status`, { status: 'delivered' }); assert.equal(job(id).status, 'delivered');
  assert.deepEqual(db.all('SELECT status FROM status_log WHERE order_id=? ORDER BY id', id).map(r => r.status), ['quote', 'design', 'printing', 'finishing', 'ready', 'delivered']);
});

test('a new artwork version takes the approval back, and stops a job that has begun', async () => {
  const id = await started('Revision'); await card(id); await approve(id);
  assert.equal(job(id).status, 'printing');
  await who.des.ok(`/upload/artwork/${id}`, file('v2.png'));
  assert.equal(art(id).no, 2); assert.equal(step(id, 'Artwork').status, 'todo'); assert.equal(job(id).status, 'design'); assert.equal(job(id).held, '', 'nothing was made yet');
  await refuses(id, 'Plates', { do: 'start' }, /First finish: Artwork/);
  const a = art(id); await who.desk.ok(`/artworks/${a.id}/answer`, { answer: 'yes', name: 'Mr A', how: 'told' });
  await refuses(id, 'Plates', { do: 'start' }, /First finish: Artwork/); // the customer alone is not enough
  await who.des.no(400, `/artworks/${a.id}/check`, { c_size: '1' }, /Tick every point/);
  await who.des.ok(`/artworks/${a.id}/check`, TICKS); assert.equal(job(id).status, 'printing');
  await whole(id, 'Plates', {}); await does(id, 'Printing', { do: 'start' }); await does(id, 'Printing', { do: 'report', good: '300' });
  await who.des.ok(`/upload/artwork/${id}`, file('v3.png'));
  assert.match(job(id).held, /version 3/); assert.equal(step(id, 'Printing').status, 'paused', 'the clock stops');
  await approveLatest(id); await refuses(id, 'Printing', { do: 'start' }, /on hold/);
  await who.prod.no(403, `/orders/${id}/lift`, x); await who.sup.ok(`/orders/${id}/lift`, x);
  await does(id, 'Printing', { do: 'start' });
  assert.equal(db.get("SELECT artwork_id v FROM step_events WHERE step_id=? AND kind='start' ORDER BY id DESC", step(id, 'Printing').id).v, art(id).id, 'the version used is written down');
  // Old versions stay and cannot be used or deleted.
  await who.des.no(400, `/artworks/${a.id}/check`, TICKS, /newer version/); await who.des.no(400, `/files/${a.file_id}/delete`, x);
});
const approveLatest = async id => { const a = art(id); await who.des.ok(`/artworks/${a.id}/check`, TICKS); await who.desk.ok(`/artworks/${a.id}/answer`, { answer: 'yes', name: 'Mr A', how: 'told' }); };

test('split batches, scrap and rework add up', async () => {
  const id = await started('Split'); await card(id); await approve(id); await whole(id, 'Plates', {});
  await does(id, 'Printing', { do: 'start' }); await does(id, 'Printing', { do: 'report', good: '400' });
  // The cutter may begin with what has arrived, not more.
  await does(id, 'Cutting', { do: 'start' }); await refuses(id, 'Cutting', { do: 'report', good: '500' }, /100 more than this step received. Ask the supervisor/);
  await does(id, 'Cutting', { do: 'report', good: '390', bad: '10', defect: 'Bad cut or crease' });
  await refuses(id, 'Cutting', { do: 'done' }, /still running/);
  await refuses(id, 'Printing', { do: 'report', good: '1', bad: '5' }, /Choose why/);
  await refuses(id, 'Printing', { do: 'done', good: '500' }, /100 are not counted/);
  await refuses(id, 'Printing', { do: 'report', good: '700' }, /Write the reason/, who.sup); await does(id, 'Printing', { do: 'done', good: '600' });
  await does(id, 'Cutting', { do: 'done', good: '600' });
  assert.equal(step(id, 'Cutting').good, 990); assert.equal(step(id, 'Cutting').bad, 10);
  const q = step(id, 'Quality check').id;
  assert.equal((await check(id, { good: '900', rework: '95' })).status, 400, 'more than arrived');
  assert.equal((await check(id, { good: '900', rework: '50', back: step(id, 'Cutting').id })).status, 400, 'no reason');
  assert.equal((await check(id, { good: '900', bad: '10', rework: '80', back: step(id, 'Cutting').id, defect: 'Bad cut or crease' })).status, 302);
  const again = stepsOf(db, id).find(s => s.rework_of === q); assert.equal(again.plan_in, 80); assert.equal(step(id, 'Quality check').status, 'paused');
  assert.equal((await check(id, { good: '1' })).status, 400, 'the 80 are not back yet');
  // 900 are accepted, so packing may begin before the rest comes back.
  await does(id, 'Packing', { do: 'start' }); await does(id, 'Packing', { do: 'report', good: '900' });
  await who.prod.ok(`/work/${again.id}`, { do: 'start', key: 'r1' }); await who.prod.no(400, `/work/${again.id}`, { do: 'done', good: '70', note: 'lost', key: 'r2' }); await who.prod.ok(`/work/${again.id}`, { do: 'done', good: '75', bad: '5', defect: 'Damaged', key: 'r3' });
  const c = lookAt(stepsOf(db, id), step(id, 'Quality check')); assert.equal(c.left, 75);
  assert.equal((await check(id, { good: '75' })).status, 302); assert.equal(step(id, 'Quality check').status, 'done');
  await does(id, 'Packing', { do: 'done', good: '75' });
  const s = n => step(id, n), cut = stepsOf(db, id).find(z => z.name === 'Cutting' && !z.rework_of), qc = stepsOf(db, id).find(z => z.id === q), re = stepsOf(db, id).find(z => z.id === again.id);
  assert.equal(cut.good, qc.good + qc.bad + re.bad, 'everything that was cut is accepted, rejected or lost in rework'); assert.equal(s('Packing').good, 975); assert.equal(job(id).status, 'ready');
  // The totals are the sums of the events.
  for (const z of stepsOf(db, id).filter(z => z.status === 'done' && z.kind !== 'artwork')) { const e = db.get('SELECT SUM(good) g, SUM(bad) b FROM step_events WHERE step_id=?', z.id); assert.deepEqual([e.g, e.b], [z.good, z.bad], z.name); }
});

test('a failed point, an extra press of the button, over-counting and corrections', async () => {
  const id = await started('Rules'); await card(id); await approve(id); await whole(id, 'Plates', {}); await does(id, 'Printing', { do: 'start' });
  const same = { do: 'report', good: '200', key: 'same-key' }; await does(id, 'Printing', same); await does(id, 'Printing', same); assert.equal(step(id, 'Printing').good, 200, 'counted once');
  for (const bad of ['-5', '1.5', 'abc']) assert.equal((await go(id, 'Printing', { do: 'report', good: bad })).status, 400, bad);
  await does(id, 'Printing', { do: 'done', good: '900', note: 'Ran the spare sheets too' }, who.sup); assert.equal(step(id, 'Printing').good, 1100);
  await whole(id, 'Cutting', { good: '1100' });
  await who.prod.no(403, `/work/${step(id, 'Cutting').id}/reopen`, { why: 'x' }); await who.sup.no(400, `/work/${step(id, 'Printing').id}/reopen`, { why: 'x' }, /later step/);
  await who.sup.ok(`/work/${step(id, 'Cutting').id}/reopen`, { why: 'Counted wrong' }); await who.sup.no(400, `/work/${step(id, 'Cutting').id}/correct`, { good: '1200', bad: '0', why: 'x' });
  await who.sup.ok(`/work/${step(id, 'Cutting').id}/correct`, { good: '1000', bad: '100', why: 'Counted wrong' }); await does(id, 'Cutting', { do: 'done' });
  assert.equal((await check(id, { good: '1000', p1: '0' })).status, 400, 'a point is not right'); assert.equal((await check(id, { good: '1000', p1: '' })).status, 400, 'every point needs an answer');
  assert.equal((await check(id, { good: '1000', p1: '0', note: 'Customer accepted by phone' })).status, 302);
  assert.equal(JSON.parse(db.get('SELECT points FROM inspections ORDER BY id DESC').points)[1].ok, false);
  await who.sup.ok('/checklists/1', { name: 'Printed sheets', points: 'One\nTwo', percent: '10', least: '50' });
  const b = await started('Sample'); await card(b); await approve(b); await whole(b, 'Plates', {}); await whole(b, 'Printing', { good: '1000' }); await whole(b, 'Cutting', { good: '1000' });
  assert.match((await who.sup.ok(`/work/${step(b, 'Quality check').id}`)).text, /Look at 100 pieces/);
  assert.equal((await check(b, { good: '1000', sample: '99' })).status, 400); assert.equal((await check(b, { good: '1000', sample: '100' })).status, 302);
});

test('plan changes, hold, and a cancelled job', async () => {
  const id = await started('Change'); await card(id); await approve(id); await whole(id, 'Plates', {}); await does(id, 'Printing', { do: 'start' });
  await who.desk.no(400, `/orders/${id}/route/save`, plan(id)); // needs a reason
  await who.desk.no(400, `/orders/${id}/route/save`, { ...plan(id, { Cutting: { in: '100', out: '200' } }), why: 'x' }, /cannot be more/);
  await who.desk.ok(`/orders/${id}/route/save`, { ...plan(id, { Cutting: { on: '' }, 'Quality check': { on: '' } }), why: 'Not needed' });
  assert.equal(step(id, 'Cutting'), undefined);
  await who.desk.ok(`/orders/${id}/route/add`, { name: 'Numbering', after: step(id, 'Printing').id, why: 'Asked today' });
  await does(id, 'Printing', { do: 'done', good: '1000' }); await refuses(id, 'Packing', { do: 'start' }, /First finish: Numbering/); await whole(id, 'Numbering', { good: '1000' }); await does(id, 'Packing', { do: 'start' });
  await who.prod.ok(`/orders/${id}/hold`, { why: 'Paper is wrong' }); await refuses(id, 'Packing', { do: 'done', good: '1000' }, /on hold/); assert.equal(step(id, 'Packing').since, null);
  await who.sup.ok(`/orders/${id}/lift`, x); await who.desk.ok(`/orders/${id}/status`, { status: 'cancelled' }); await refuses(id, 'Packing', { do: 'start' }, /not in production/);
  const b = await started('Redo'); await who.desk.ok(`/orders/${b}/route`, x); const first = stepsOf(db, b).map(s => s.id);
  await who.desk.ok(`/orders/${b}/route`, { again: '1', [`flow_${db.get('SELECT id FROM items WHERE order_id=?', b).id}`]: '2' }); assert.ok(step(b, 'Pasting')); assert.ok(!stepsOf(db, b).some(s => first.includes(s.id) && s.name === 'Cutting'));
  await who.desk.ok(`/orders/${b}/route/drop`, x); assert.equal(job(b).route, ''); await who.prod.ok(`/orders/${b}/status`, { status: 'printing' });
});

test('the online artwork link: one file, one answer, and nothing else', async () => {
  const id = await started('Link'); await who.des.ok(`/upload/artwork/${id}`, file()); await who.des.ok(`/upload/source/${id}`, file('logo.ai', Buffer.from('%!PS secret')));
  const a = art(id); await who.desk.ok(`/artworks/${a.id}/link`, x); const url = `/a/${art(id).token}`; assert.equal(art(id).token.length, 43);
  const page = (await who.guest.ok(url)).text; assert.ok(!/logo\.ai|cost|D-0|designer/i.test(page)); assert.equal((await who.guest.ok(`${url}/file`)).type, 'image/png');
  await who.guest.no(302, `/files/${a.file_id}`); await who.cust.ok(`/files/${a.file_id}`); await who.other.no(404, `/files/${a.file_id}`); // the customer it was sent to, nobody else
  assert.match((await who.cust.ok('/portal')).text, new RegExp(`/portal/jobs/${id}#artwork`)); assert.ok(!(await who.other.ok('/portal')).text.includes(`/portal/jobs/${id}`));
  await who.guest.no(400, url, { answer: 'changes', name: 'Aisha' }, /what has to change/i); await who.guest.ok(url, { answer: 'changes', name: 'Aisha', note: 'Bigger logo <b>' });
  await who.guest.ok(url, { answer: 'yes', name: 'Someone' }); assert.equal(art(id).answer, 'changes', 'the first answer counts');
  assert.match((await who.des.ok(`/orders/${id}`)).text, /Bigger logo &#60;b&#62;/);
  await who.des.ok(`/upload/artwork/${id}`, file('v2.png')); await who.guest.no(404, url); // the old link dies with the old version
  await who.desk.ok(`/artworks/${art(id).id}/link`, x); const two = `/a/${art(id).token}`; await who.desk.ok(`/artworks/${art(id).id}/link`, { off: '1' }); await who.guest.no(404, two);
  await who.desk.ok(`/artworks/${art(id).id}/link`, x); const three = `/a/${art(id).token}`; db.run('UPDATE artworks SET link_until=? WHERE order_id=?', plusDays(today(), -1), id); await who.guest.no(404, three); await who.guest.no(404, `${three}/file`);
  assert.ok(!JSON.stringify(db.all('SELECT path FROM audit')).includes(url));
});

test('who may see and do what', async () => {
  const id = await started('Rights'); await approve(id); await card(id);
  const src = (await who.des.ok(`/upload/source/${id}`, file('work.psd', Buffer.from('8BPS')))) && db.get("SELECT id FROM files WHERE kind='source' ORDER BY id DESC").id, a = art(id).file_id, plates = step(id, 'Plates').id;
  await who.prod.ok(`/upload/check/${plates}`, file('photo.png')); const photo = db.get("SELECT id FROM files WHERE kind='check'").id;
  for (const f of [src, a, photo]) { await who.prod.ok(`/files/${f}`); await who.des2.no(403, `/files/${f}`); await who[f === a ? 'other' : 'cust'].no(404, `/files/${f}`); await who.sales.no(403, `/files/${f}`); }
  await who.des2.no(403, `/upload/artwork/${id}`, file()); await who.prod.no(403, `/upload/artwork/${id}`, file()); await who.des.no(400, `/upload/artwork/${id}`, file('x.png', Buffer.from('<script>')));
  for (const p of [`/j/${id}`, `/work/${plates}`]) { await who.des2.no(403, p); await who.cust.no(302, p); await who.prod.ok(p); assert.ok(!/AED/.test((await who.prod.ok(p)).text)); }
  await who.des2.no(403, `/work/${plates}`, { do: 'start' }); await who.store.no(403, `/work/${plates}`, { do: 'start' }); await who.acc.no(403, '/floor'); await who.prod.no(403, '/workflows'); await who.desk.no(403, `/artworks/${art(id).id}/check`, TICKS);
  await who.admin.ok('/branches', { name: 'Second' }); const br = db.get("SELECT id FROM branches WHERE name='Second'").id; await who.admin.ok('/users', { name: 'far', username: 'far', password: 'longpass1', role: 'supervisor', branch_id: br }); who.far = new Client(); await who.far.ok('/login', { username: 'far', password: 'longpass1' });
  await who.far.no(403, `/work/${plates}`); await who.far.no(403, `/orders/${id}/route/save`, x); assert.ok(!(await who.far.ok('/floor')).text.includes('Rights')); assert.ok(!(await who.far.ok('/plan')).text.includes('Rights'));
  const t = (await who.prod.ok(`/orders/${id}/ticket`)).text; assert.match(t, /class="qr"/); assert.match(t, /Artwork version/);
  assert.equal((await who.prod.req(`/floor?scan=${id}`)).to, `/j/${id}`); assert.equal((await who.prod.req(`/floor?scan=${encodeURIComponent(`${base}/j/${id}`)}`)).to, `/j/${id}`); await who.prod.no(400, '/floor?scan=99999');
});

test('workflows: versions, products, and no circles', async () => {
  const w = { name: 'Special', rows: '4', no0: '1', name0: 'Artwork', kind0: 'artwork', stage0: 'design', no1: '2', name1: 'A', kind1: 'work', stage1: 'printing', no2: '3', name2: 'B', kind2: 'work', stage2: 'printing', fit_qother: '1' };
  await who.sup.no(400, '/workflows/new', { ...w, after1: '3', after2: '2' }, /circle/); await who.sup.no(400, '/workflows/new', { ...w, after1: '9' }, /does not exist/); await who.sup.no(400, '/workflows/new', { ...w, no2: '2' }, /Two steps/);
  assert.throws(() => sortSteps([{ k: 'a', name: 'a', after: ['b'] }, { k: 'b', name: 'b', after: ['a'] }]));
  await who.sup.ok('/workflows/new', { ...w, after2: '1', speed1: '1000', setup1: '30' });
  const row = db.get("SELECT * FROM workflows WHERE name='Special'"), v = () => db.all('SELECT * FROM workflow_versions WHERE workflow_id=? ORDER BY no', row.id); assert.equal(v().length, 1); assert.ok(!db.get('SELECT fits FROM workflows WHERE id=1').fits.includes('qother'), 'a product has one workflow');
  const id = await started('Uses special'); await who.desk.ok(`/orders/${id}/route`, x); assert.deepEqual(stepsOf(db, id).map(s => s.name), ['Artwork', 'A', 'B']); assert.equal(step(id, 'A').plan_min, 90);
  const ks = JSON.parse(v()[0].spec).map(s => s.k); await who.sup.ok(`/workflows/${row.id}`, { ...w, name2: 'C', k0: ks[0], k1: ks[1], k2: ks[2] });
  assert.equal(v().length, 2); assert.deepEqual(stepsOf(db, id).map(s => s.name), ['Artwork', 'A', 'B'], 'made cards keep their steps'); await who.sup.ok(`/workflows/${row.id}`);
  await who.sup.no(400, '/workflows/1', { name: 'General printing', rows: '0' }); assert.match((await who.sup.ok('/workflows/1')).text, /Die cutting/);
  db.update('workflows', row.id, { fits: '' }); db.update('workflows', 1, { fits: 't1 t2 t7 t8 qoffset qdigital qother' });
});

test('scheduling: one job on a machine at a time, closed days, repairs and missing facts', () => {
  const S = (id, o) => ({ id, after: [], lanes: [], rank: id, minutes: 0, ...o }), room = (l, d) => d % 7 === 1 ? 0 : 480, R = (a, id) => { const v = a.get(id); return [v.start, v.end]; };
  let p = place([S(1, { lanes: [['m']], minutes: 240 }), S(2, { lanes: [['m']], minutes: 480 })], room); assert.deepEqual([R(p, 1), R(p, 2)], [[0, 0.5], [0.5, 2.5]], 'day 1 is closed');
  p = place([S(1, { lanes: [['m']], minutes: 240, rank: 5 }), S(2, { lanes: [['m']], minutes: 240, rank: 1 })], room); assert.equal(p.get(2).start, 0, 'lower rank first');
  p = place([S(1, { lanes: [['a', 'b']], minutes: 480 }), S(2, { lanes: [['a', 'b']], minutes: 480 })], room); assert.deepEqual([p.get(1).start, p.get(2).start], [0, 0], 'two at the same time');
  p = place([S(1, { lanes: [['a'], ['die']], minutes: 480 }), S(2, { lanes: [['b'], ['die']], minutes: 480 })], (l, d) => l === 'die' ? 1440 : room(l, d)); assert.equal(p.get(2).start, 2, 'a die is in one place');
  p = place([S(1, { days: 3 }), S(2, { after: [1], lanes: [['m']], minutes: 60 })], room); assert.equal(p.get(2).start, 3);
  p = place([S(1, { lanes: [['dead']], minutes: 60 }), S(2, { after: [1], lanes: [['m']], minutes: 60 }), S(3, { lanes: [['m']], minutes: 60 })], (l, d) => l === 'dead' ? 0 : room(l, d)); assert.equal(p.get(1).end, null); assert.equal(p.get(2).end, null); assert.equal(p.get(3).start, 0);
});
test('planned finish: machine busy, holiday, breakdown, unknown times', async () => {
  for (const o of db.all("SELECT id FROM orders WHERE route='released' AND status IN ('design','printing','finishing')")) await who.desk.ok(`/orders/${o.id}/status`, { status: 'cancelled' });
  await who.desk.ok('/plan/settings', { plan_design: '8', plan_printing: '8', plan_finishing: '8', d0: '1', d1: '1', d2: '1', d3: '1', d4: '1', d5: '1', d6: '1' });
  const P1 = db.get("SELECT id FROM machines WHERE name='Press 1'").id, times = { Plates: { min: '0' }, Printing: { by: `m${P1}`, min: '960' }, Cutting: { min: '240' }, 'Quality check': { min: '60' }, Packing: { min: '60' } };
  const a = await started('First', { due: plusDays(today(), 9) }), b = await started('Second', { due: plusDays(today(), 2) }); for (const id of [a, b]) { await approve(id); await card(id, times); }
  const s = () => jobSchedule(db, db.settings(), today()), f = id => s().jobs.find(o => o.id === id);
  assert.equal(f(b).finish, plusDays(today(), 2), 'due first goes first'); assert.equal(f(a).finish, plusDays(today(), 4)); assert.equal(f(b).late, false); assert.deepEqual(f(a).gaps, []);
  await who.desk.ok(`/orders/${a}/urgent`, x); assert.equal(f(a).finish, plusDays(today(), 2)); assert.equal(f(b).late, true); await who.desk.ok(`/orders/${a}/urgent`, x);
  await who.desk.ok('/plan/days', { date: plusDays(today(), 1), name: 'Holiday' }); assert.equal(f(b).finish, plusDays(today(), 3)); await who.desk.ok(`/plan/days/${db.get('SELECT id FROM days_off').id}/delete`, x);
  await whole(b, 'Plates', {}); await does(b, 'Printing', { do: 'start' }); await who.prod.ok('/repairs', { machine_id: P1, reason: 'Roller' });
  assert.equal(step(b, 'Printing').status, 'paused'); await refuses(b, 'Printing', { do: 'start' }, /not working/); assert.equal(f(b).finish, null); assert.match(f(b).gaps.join(), /no repair date/);
  const stop = db.get('SELECT * FROM machine_stops').id; await who.prod.no(403, `/repairs/${stop}`, x); await who.sup.ok(`/repairs/${stop}`, { till: plusDays(today(), 2) }); assert.equal(f(b).finish, plusDays(today(), 5));
  assert.ok(!/name="cost"/.test((await who.sup.ok('/repairs')).text)); assert.match((await who.manager.ok('/repairs')).text, /name="cost"/); await who.manager.ok(`/repairs/${stop}`, { done: '1', cost: '250', parts: 'Roller' }); assert.equal(db.get('SELECT status FROM machines WHERE id=?', P1).status, 'working'); assert.equal(db.get('SELECT cost FROM machine_stops').cost, 250000);
  await does(b, 'Printing', { do: 'start' }); await does(b, 'Printing', { do: 'report', good: '500' }); assert.equal(f(b).slots.find(z => z.step.name === 'Printing').to, today(), 'half the work is left');
  await who.desk.ok(`/orders/${b}/route/save`, { ...plan(b, { Cutting: { min: '' }, Packing: { by: `s${party('No Days')}` } }), why: 'x' }); assert.equal(f(b).gaps.length, 2);
  await who.desk.ok(`/orders/${b}/route/save`, { ...plan(b, { Cutting: { min: '60' }, Packing: { by: `s${party('Outside Foils')}` } }), why: 'x' }); assert.deepEqual(f(b).gaps, []); assert.equal(f(b).finish, plusDays(today(), 4));
  for (const p of ['/plan', '/plan?by=machine', `/orders/${b}`, `/j/${b}`, '/repairs']) await who.sup.ok(p);
});

test('designers have a list, and the job can change hands', async () => {
  const id = await started('Queue'); assert.match((await who.des.ok('/design')).text, /Queue/); assert.ok(!(await who.des2.ok('/design')).text.includes('Queue'));
  await who.des.no(403, `/orders/${id}/designer`, { designer_id: uid('des2') }); await who.desk.ok(`/orders/${id}/designer`, { designer_id: uid('des2') }); assert.match((await who.des2.ok('/design')).text, /Queue/);
});

test('every new page opens for the roles that use it, in both languages', async () => {
  const last = db.get("SELECT id FROM orders WHERE route='released' ORDER BY id DESC").id;
  for (const u of ['admin', 'manager', 'desk', 'sup', 'prod', 'die']) for (const p of ['/', '/floor', '/floor?dep=', '/plan', '/repairs', `/j/${last}`, `/work/${stepsOf(db, last)[1].id}`, `/orders/${last}/ticket`]) await who[u].ok(p);
  for (const u of ['admin', 'manager', 'desk', 'sup']) for (const p of ['/workflows', '/workflows/new', '/workflows/3', '/checklists', '/design', `/orders/${last}/route`]) await who[u].ok(p);
  for (const o of db.all('SELECT id FROM orders')) for (const u of ['manager', 'des']) assert.ok((await who[u].req(`/orders/${o.id}`)).status < 404);
});

test('a version 5 database is upgraded with its jobs intact', () => {
  const path = join(dir, 'old.db'), raw = new DatabaseSync(path); raw.exec(SCHEMA + MIGRATIONS.slice(0, 3).join(';')); raw.exec("INSERT INTO parties(id,kind,name,created) VALUES(1,'customer','Old','2026-01-01'); INSERT INTO sales_orders(id,title,date) VALUES(5,'Old','2026-01-02'); INSERT INTO orders(id,so_id,customer_id,title,date,vat_rate,status) VALUES(5,5,1,'Old job','2026-01-02',5,'printing'); PRAGMA user_version=5"); raw.close();
  const d = openDb(path); assert.deepEqual({ ...d.get('SELECT title, status, route, held, urgent FROM orders') }, { title: 'Old job', status: 'printing', route: '', held: '', urgent: 0 }); assert.equal(d.get('SELECT COUNT(*) c FROM workflows').c, 7); assert.equal(d.all('PRAGMA foreign_key_check').length, 0); d.close(); assert.ok(existsSync(`${path}.v5.bak`));
});
