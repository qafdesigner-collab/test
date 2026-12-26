import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

const dir = mkdtempSync(join(tmpdir(), 'press-test-')), db = openDb(':memory:');
let server, base;
class Client {
  async req(path, body) {
    const r = await fetch(base + path, { redirect: 'manual', method: body ? 'POST' : 'GET', body: body && new URLSearchParams(body), headers: { cookie: this.cookie ?? '' } });
    const c = r.headers.getSetCookie().find(x => x.startsWith('sid=')); if (c) this.cookie = c.split(';')[0];
    return { status: r.status, to: r.headers.get('location'), text: await r.text() };
  }
  async ok(path, body) { const r = await this.req(path, body); assert.equal(r.status, body && !/preview/.test(path) ? 302 : 200, `${path}: ${/<h1>(.*?)<\/h1>/.exec(r.text)?.[1]}`); return r; }
}
// What a browser would send for the form with this action, without changing anything.
const un = s => s.replace(/&#(\d+);/g, (_, c) => String.fromCharCode(c));
const formOf = (html, action) => {
  const f = html.split('<form ').find(x => x.startsWith(`method="post" action="${action}"`)).split('</form>')[0], out = {};
  for (const [, tag, rest, inner] of f.matchAll(/<(input|select|textarea)\b([^>]*)>(?:((?:(?!<\/\1>)[\s\S])*)<\/\1>)?/g)) {
    const at = k => new RegExp(`\\b${k}="([^"]*)"`).exec(rest)?.[1], name = at('name'); if (!name) continue;
    if (tag === 'input') { if (!['checkbox', 'radio'].includes(at('type')) || /\bchecked\b/.test(rest)) out[name] = un(at('value') ?? ''); }
    else if (tag === 'select') out[name] = un(/<option value="([^"]*)" selected/.exec(inner)?.[1] ?? /<option value="([^"]*)"/.exec(inner)?.[1] ?? ''); else out[name] = un(inner);
  }
  return out;
};
const who = {}, op = n => db.get('SELECT id FROM operations WHERE name=?', n).id, tpl = n => db.get('SELECT id FROM templates WHERE name=?', n).id, ver = n => db.get('SELECT MAX(id) id FROM template_versions WHERE template_id=?', tpl(n)).id;
const BOX = 'Folding box, straight tuck', order = async (c = who.est, title = 'Boxes') => (await c.ok('/orders/new', { customer_id: '1', title })).to;
const box = o => ({ template: ver(BOX), description: 'Sweet box', qtys: '5000', v_L: '10', v_W: '5', v_H: '15', v_G: '1.5', v_T: '1.5', mat_p1: '1', front_p1: '4', back_p1: '0', how: 'markup', percent: '25', ...o });
const last = () => { const e = db.get('SELECT * FROM estimates ORDER BY id DESC'); return { ...e, result: JSON.parse(e.result), reasons: JSON.parse(e.reasons) }; };
before(async () => {
  await new Promise(r => { server = createApp(db, { setupCode: '1', filesDir: join(dir, 'files') }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  const a = who.admin = new Client();
  await a.ok('/setup', { code: '1', name: 'Press', currency: 'AED', decimals: '2', vat: '5', timezone: 'Asia/Dubai', admin: 'A', username: 'admin', password: 'longpass1' });
  for (const [u, role] of [['est', 'estimator'], ['desk', 'orders'], ['production', 'production'], ['store', 'storekeeper'], ['sales', 'sales']]) { await a.ok('/users', { name: u, username: u, password: 'longpass1', role }); who[u] = new Client(); await who[u].ok('/login', { username: u, password: 'longpass1' }); }
  for (const name of ['Sweets', 'Rival']) await a.ok('/customers', { name });
  await a.ok('/machines', { name: 'SM 74', kind: 'Offset press', status: 'working', max_w: '74', max_h: '52', min_w: '35', min_h: '28', colours: '4', setup_waste: '100' });
  for (const [name, w, h] of [['Board 70x100', '70', '100'], ['Board 64x90', '64', '90']]) await a.ok('/stock', { name, category: 'Paper and board', form: 'sheet', gsm: '300', width: w, height: h });
  await a.ok('/stock/prices', { p_1: '1.05', p_2: '0.95', starts: '2026-01-01' });
  for (const [o, basis, setup, run] of [['Plate making', 'plate', 0, 25], ['Offset printing', 'kclick', 40, 20], ['Die making', 'job', 0, 450], ['Die cutting', 'ksheet', 60, 30], ['Pasting', 'kpiece', 30, 12], ['Lamination', 'm2', 20, 0.9]]) await a.ok('/rates', { operation_id: op(o), basis, setup, run, minimum: '0', starts: '2026-01-01' });
});
after(() => { server.close(); server.closeAllConnections(); db.close(); rmSync(dir, { recursive: true, force: true }); });

test('templates: every starter opens and saves back unchanged; a change makes a new, unchecked version', async () => {
  for (const { id, name } of db.all('SELECT id, name FROM templates')) {
    const page = (await who.est.ok(`/templates/${id}`)).text;
    await who.est.ok(`/templates/${id}`, formOf(page, `/templates/${id}`));
    assert.equal(db.get('SELECT MAX(no) v FROM template_versions WHERE template_id=?', id).v, 1, name);
  }
  const id = tpl('Business card'), url = `/templates/${id}`;
  await who.est.ok(`${url}/check`, { version: ver('Business card') });
  const f = formOf((await who.est.ok(url)).text, url);
  await who.est.ok(url, { ...f, p0_w: 'W+0.2' });
  assert.deepEqual({ ...db.get('SELECT no, checked_at FROM template_versions WHERE template_id=? ORDER BY no DESC', id) }, { no: 2, checked_at: null });
  for (const bad of [{ p0_w: 'X*2' }, { p0_w: 'process.exit()' }, { f0_k: 'min' }, { f0_k: 'H' }, { p0_name: '' }, { s2_part: 'p9' }, { s2_op: '', s2_op2: '' }]) assert.equal((await who.est.req(url, { ...f, ...bad })).status, 400, JSON.stringify(bad));
  assert.equal((await who.est.req(`${url}/check`, { version: 1 })).status, 400, 'cannot approve a version that was replaced');
  assert.equal((await who.desk.req('/templates')).status, 403);
  // A new product needs no programming.
  const { to } = await who.est.ok('/templates', { name: 'Door hanger', kind: 'Other', f0_k: 'W', f0_label: 'Width', f0_unit: 'cm', f0_def: '9', p0_name: 'Card', p0_kind: 'sheet', p0_w: 'W', p0_h: 'W*2.5', p0_turn: '1', s0_name: 'Print', s0_op: op('Offset printing'), s0_level: 'sheet', s0_part: 'Card', s0_print: '1' });
  const o = await order(); await who.est.ok(`${o}/estimate`, { template: ver('Door hanger'), description: 'Hangers', qtys: '1000', v_W: '9', mat_p1: '1', front_p1: '1', percent: '10' });
  assert.deepEqual([last().result.parts[0].w, last().result.parts[0].h], [9, 22.5]); assert.match(to, /templates\/\d+/);
});

test('box: compares papers, saves a frozen version, needs a check before the job starts', async () => {
  const o = await order();
  const p = (await who.est.ok(`${o}/estimate/preview`, box({ qtys: '1,000, 5000 20000', main: '5000' }))).text;
  assert.match(p, /Board 64x90/); assert.match(p, /Board 70x100/); assert.ok(p.includes('20,000'));
  await who.est.ok(`${o}/estimate`, box({ qtys: '5000, 1000' }));
  const e = last(), i = db.get('SELECT * FROM items ORDER BY id DESC'), r = e.result, all = [...r.parts.flatMap(x => x.steps), ...r.steps];
  assert.equal(r.material + all.reduce((a, s) => a + s.cost, 0), e.cost, 'the parts add up to the cost');
  assert.deepEqual([e.price, i.price, i.cost, i.qty], [Math.round(e.cost * 0.125) * 10, e.price, e.cost, 5000]); assert.equal(r.breaks.length, 2);
  assert.deepEqual(e.reasons, [['template', BOX]]);
  assert.equal((await who.desk.req(`${o}/status`, { status: 'design' })).status, 400);
  assert.equal((await who.desk.req(`/estimates/${e.id}/check`, { a: 1 })).status, 403);
  // Later price changes touch neither the item nor the cost sheet; pricing again shows the difference.
  await who.admin.ok('/stock/prices', { p_1: '2.1', p_2: '1.9', starts: '2026-01-02' });
  assert.equal(db.get('SELECT cost FROM items WHERE id=?', i.id).cost, e.cost);
  const edit = `${o}/estimate/${i.id}`, f = formOf((await who.est.ok(edit)).text, edit);
  assert.deepEqual([f.qtys, f.v_L, f.mat_p1], ['5000, 1000', '10', '1']);
  await who.est.ok(edit, f);
  const e2 = last(); assert.equal(e2.no, 2); assert.equal(e2.result.material, e.result.material * 2); assert.equal(db.get('SELECT cost FROM estimates WHERE id=?', e.id).cost, e.cost);
  const sheet = (await who.est.ok(`/estimates/${e2.id}`)).text; assert.match(sheet, /Changed since version 1/); assert.match(sheet, /Material cost/);
  assert.match((await who.est.ok(`/estimates/${e.id}`)).text, /old version/); assert.equal((await who.est.req(`/estimates/${e.id}/check`, { a: 1 })).status, 400);
  await who.est.ok(`/estimates/${e2.id}/check`, { a: 1 });
  await who.desk.ok(`${o}/status`, { status: 'design' });
  await who.admin.ok('/stock/prices', { p_1: '1.05', p_2: '0.95', starts: '2026-01-03' });
  // Costs stay inside: not on the quotation, not on the ticket, not for people without prices.
  const quote = (await who.est.ok((await who.est.req(`${o}/quote`)).to)).text; assert.match(quote, /Other quantities/);
  const cost = (e2.cost / 1000).toLocaleString('en-US', { minimumFractionDigits: 2 }); assert.ok(!quote.includes(cost));
  for (const b of e2.result.breaks) assert.ok(!quote.includes((b.cost / 1000).toLocaleString('en-US', { minimumFractionDigits: 2 })));
  const ticket = (await who.production.ok(`${o}/ticket`)).text; assert.match(ticket, /Press sheet/); assert.ok(!ticket.includes('25.00'));
  for (const u of ['production', 'store', 'sales']) for (const x of [`/estimates/${e2.id}`, edit, `${o}/estimate?template=1`]) assert.equal((await who[u].req(x)).status, 403, u);
});

test('choosing a sheet and press keeps the other ways visible', async () => {
  await who.admin.ok('/rates', { operation_id: op('Digital printing'), basis: 'kcolour', setup: '0', run: '500', minimum: '0', starts: '2026-01-01' });
  const o = await order(), p = async x => (await who.est.ok(`${o}/estimate/preview`, box(x))).text, radios = h => [...h.matchAll(/<input type="radio" name="pick_p1" value="([^"]*)" data-src="([^"]*)"[^>]*?( checked)?>/g)].map(m => [m[1], m[2], Boolean(m[3])]);
  const all = radios(await p()); assert.ok(all.length > 3); assert.deepEqual(all.filter(r => r[2]).map(r => r[0]), ['']);
  for (const [pick, src] of all.slice(1)) { const now = radios(await p({ pick_p1: pick, src_s3: src })); assert.deepEqual(now.map(r => r.slice(0, 2)), all.map(r => r.slice(0, 2))); assert.deepEqual(now.filter(r => r[2]), [[pick, src, true]]); }
  assert.match(await p({ src_s3: '999:i' }), /no longer possible/);
});

test('deleting a priced item keeps its cost sheet on record', async () => {
  const o = await order(); await who.est.ok(`${o}/estimate`, box()); const e = last();
  await who.est.ok(`${o}/items/${e.item_id}/delete`, { a: 1 });
  assert.equal(db.get('SELECT COUNT(*) c FROM items WHERE id=?', e.item_id).c, 0); assert.equal((await who.est.ok(`/estimates/${e.id}`)).status, 200); assert.equal((await who.est.ok(o)).status, 200);
});

test('bad input, no fit, missing prices, minimum margin', async () => {
  const o = await order(), url = `${o}/estimate`, bad = async (x, re) => { const r = await who.est.req(url, box(x)); assert.equal(r.status, 400, JSON.stringify(x)); assert.match(r.text, re); };
  await bad({ qtys: '0' }, /out of range/); await bad({ qtys: '' }, /Enter/); await bad({ qtys: '1.5' }, /whole number/); await bad({ qtys: '1 2 3 4 5 6 7' }, /at most 6/); await bad({ v_L: '-1' }, /out of range/); await bad({ v_L: 'x' }, /valid number/);
  await bad({ v_L: '60' }, /cannot be made/); await bad({ mat_p1: '99' }, /Choose the material/); await bad({ percent: '' }, /profit or a selling price/); await bad({ how: 'margin', percent: '100' }, /below 100/); await bad({ front_p1: '4.5' }, /whole number/);
  await bad({ on_s5: '1' }, /Foiling/); await bad({ fw_p1: '20' }, /both/);
  assert.equal(db.get('SELECT COUNT(*) c FROM items WHERE order_id=?', o.split('/').at(-1)).c, 0);
  await who.est.ok(url, box({ on_s5: '1', typed_s5: '333', fw_p1: '30', fh_p1: '27', how: 'margin', percent: '20' }));
  assert.deepEqual(last().reasons.map(r => r[0]), ['template', 'flat', 'typed']); assert.equal(last().price, Math.round(last().cost / 0.8 / 10) * 10);
  await who.admin.ok('/settings/rates', { min_margin: '15', overhead: '10', rate_all_margin: '30' });
  await who.est.ok(url, box({ percent: '5', overhead: '10' }));
  const e = last(); assert.deepEqual(e.reasons[1], ['margin', 4.8, 15]); assert.equal(e.result.overhead, Math.round((e.result.material + e.result.work) * 0.1 / 10) * 10);
  await who.est.ok(url, box({ price: '1' })); assert.deepEqual(last().reasons[1], ['loss']);
});

test('dies: exact, close, other customer, damaged, reserved, layout of the die', async () => {
  const die = o => ({ name: 'd', kind: 'Box', l: '10', w: '5', h: '15', tool: 'die', style: 'Straight tuck', condition: 'good', reuse: 'any', ...o }), add = async o => Number((await who.admin.ok('/dies', die(o))).to.split('/').at(-1));
  const exact = await add({ name: 'Exact', ups: '6', sheet_w: '68', sheet_h: '49', open_w: '31.5', open_h: '28' }), near = await add({ l: '10.4', name: 'Near' }), rival = await add({ name: 'RivalOnly', party_id: '2', reuse: 'owner' }), ask = await add({ name: 'AskOwner', party_id: '2', reuse: 'ask' });
  const dead = await add({ name: 'Broken', condition: 'damaged' }), crash = await add({ name: 'CrashLock', style: 'Crash lock' }), thin = await add({ name: 'ThinOnly', gsm_max: '250' }), nostyle = await add({ name: 'NoStyle', style: '' });
  const o = await order(), url = `${o}/estimate`, seen = (await who.est.ok(`${url}/preview`, box())).text;
  for (const [n, yes] of Object.entries({ Exact: 1, Near: 1, AskOwner: 1, NoStyle: 1, RivalOnly: 0, Broken: 0, CrashLock: 0, ThinOnly: 0 })) assert.equal(seen.includes(n), Boolean(yes), n);
  for (const x of [rival, dead, crash, thin, 999]) assert.equal((await who.est.req(url, box({ die: x }))).status, 400);
  await who.est.ok(url, box()); assert.equal(last().result.steps.filter(s => s.name === 'New die').length, 1, 'never chosen without being asked');
  await who.est.ok(url, box({ die: near })); assert.deepEqual(last().reasons[1], ['die_near', 'D-0002', 0.4]);
  await who.est.ok(url, box({ die: ask })); assert.equal(last().reasons[1][0], 'die_owner');
  await who.est.ok(url, box({ die: nostyle })); assert.equal(last().reasons[1][0], 'die_style');
  await who.est.ok(url, box({ die: exact })); let e = last();
  assert.deepEqual([e.reasons.length, e.result.steps.length, e.result.parts[0].ups], [1, 0, 6]);
  // Starting the job reserves it; another job then sees that; finishing frees it.
  const o2 = await order(); await who.est.ok(`${o2}/estimate`, box({ die: exact })); await who.est.ok(`/estimates/${last().id}/check`, { a: 1 }); await who.desk.ok(`${o2}/status`, { status: 'design' });
  await who.est.ok(url, box({ die: exact })); assert.deepEqual(last().reasons[1][0], 'die_reserved');
  await who.admin.ok(`${o2}/status`, { status: 'ready' }); await who.est.ok(url, box({ die: exact })); assert.equal(last().reasons.length, 1);
  await who.admin.ok(`/dies/${exact}/event`, { kind: 'use', qty: '5000', order_id: o2.split('/').at(-1) }); assert.match((await who.admin.ok(`/dies/${exact}`)).text, /Times used: <b><bdi[^>]*>5,000/);
  assert.equal((await who.admin.req('/dies', die({ reuse: 'owner' }))).status, 400); assert.equal((await who.admin.req('/dies', die({ sheet_w: '5' }))).status, 400);
});

test('bag with handles: two materials issued once each; cup, book, banner, bill book are priced', async () => {
  const add = async m => Number((await who.admin.ok('/stock', m)).to?.split('/').at(-1)) || db.get('SELECT MAX(id) id FROM materials').id;
  const rope = await add({ name: 'Rope handle', form: 'other', unit: 'pc', qty: '10000', cost: '0.1' }), roll = await add({ name: 'Bottom roll', form: 'roll', gsm: '200', width: '70' }), flex = await add({ name: 'Flex', form: 'roll', gsm: '440', width: '160' });
  await who.admin.ok('/stock/prices', { [`p_${roll}`]: '0.8', [`p_${flex}`]: '3.5', starts: '2026-01-01' });
  for (const x of ['Handle fixing', 'Cup forming', 'Packing', 'Gathering', 'Binding', 'Trimming', 'Cutting']) await who.admin.ok('/rates', { operation_id: op(x), basis: 'kpiece', setup: '20', run: '10', minimum: '0', starts: '2026-01-01' });
  await who.admin.ok('/rates', { operation_id: op('Flex printing'), basis: 'm2', setup: '0', run: '6', minimum: '30', starts: '2026-01-01' });
  const o = await order(), price = (name, x) => who.est.ok(`${o}/estimate`, { template: ver(name), description: name, percent: '20', ...x });
  await price('Paper bag', { qtys: '1000', v_W: '24', v_G: '10', v_H: '32', v_S: '2', v_T: '4', v_B: '2', v_HN: '1', mat_p1: '1', mat_p2: rope, front_p1: '4' });
  let r = last().result; assert.deepEqual([r.parts[0].w, r.parts[0].h, r.produce, r.parts[1].material_qty], [70, 43, 1011, 2022], '1% spoiled when fixing handles: 1011 bags, two handles each');
  await who.est.ok(`/estimates/${last().id}/check`, { a: 1 });
  const bag = db.get('SELECT MAX(id) id FROM items').id;
  await price('Paper cup', { qtys: '10000', v_W: '24', v_H: '10', v_D: '7', mat_p1: '1', mat_p2: roll, front_p1: '4', on_s6: '1' }); r = last().result; assert.equal(r.parts.length, 2); assert.equal(r.parts[1].kind, 'roll');
  await price('Banner', { qtys: '2', v_W: '3', v_H: '1', mat_p1: flex }); r = last().result; assert.deepEqual([r.parts[0].across, r.parts[0].panels], [1, 1]); assert.ok(r.parts[0].length >= 6);
  await price('Bill book', { qtys: '50', v_W: '14.8', v_H: '21', v_N: '50', v_C: '2', mat_p1: '1', front_p1: '1' }); assert.equal(last().result.parts[0].each, 100);
  // Cutting has no rate that counts sheets, so it is reported and not guessed; the desk can type a cost.
  assert.equal((await who.est.req(`${o}/estimate`, { template: ver('Flyer or leaflet'), description: 'F', percent: '20', qtys: '1000', v_W: '14.8', v_H: '21', v_LS: '1', mat_p1: '1', front_p1: '4', back_p1: '4' })).status, 302, 'pieces are known on sheets too');
  await price('Book or catalogue', { qtys: '500', v_P: '64', v_W: '14.8', v_H: '21', v_S: '0.5', mat_p1: '1', front_p1: '1', back_p1: '1', mat_p2: '1', front_p2: '4' }); r = last().result; assert.equal(r.parts[0].plates, r.parts[0].forms * 2); assert.ok(r.parts[0].forms > 1);
  for (const e of db.all("SELECT id FROM estimates WHERE order_id=? AND checked_at IS NULL", o.split('/').at(-1))) await who.est.ok(`/estimates/${e.id}/check`, { a: 1 });
  await who.desk.ok(`${o}/status`, { status: 'design' });
  await who.admin.ok(`${o}/use`, { material_id: rope, qty: '2022', item_id: bag }); assert.equal((await who.admin.req(`${o}/use`, { material_id: rope, qty: '1', item_id: bag })).status, 400);
  const stock = (await who.store.ok(o)).text, line = name => stock.match(new RegExp(`${name}[^<]*</a>.*?</tr>`, 's'))[0]; assert.match(line('Board'), /Issue|to buy/); assert.doesNotMatch(line('Rope handle'), /Issue /, 'nothing more to issue');
  await who.admin.ok(`${o}/invoice`, { a: 1 }); assert.equal((await who.est.req(`${o}/estimate`, box())).status, 400, 'an invoiced order is closed');
});

test('rates: tiers and own machine from the page, stopping one, tooling CSV', async () => {
  const id = op('Creasing'), now = () => db.get('SELECT COUNT(*) c FROM op_rates WHERE operation_id=?', id).c;
  await who.admin.ok('/rates', { operation_id: id, by: 'm1', basis: 'ksheet', from_qty: '5000', run: '9', starts: '2026-01-01' });
  const r = db.get('SELECT * FROM op_rates WHERE operation_id=?', id); assert.deepEqual([r.machine_id, r.from_qty, r.supplier_id], [1, 5000, null]);
  await who.admin.ok(`/rates/${r.id}/stop`, { a: 1 }); assert.equal(now(), 2); assert.ok(!(await who.admin.ok('/rates')).text.includes(`/rates/${r.id}/stop`));
  assert.equal((await who.admin.req('/rates', { operation_id: id, by: 'm99', basis: 'job', run: '1', starts: '2026-01-01' })).status, 400);
  assert.match((await who.admin.ok('/csv/dies')).text, /style/); assert.equal((await who.desk.req('/stock/prices')).status, 403);
  const f = new FormData(); f.append('file', new Blob(['name,kind,l,w,h,tool\nImported,Box,20,10,5,die\n']), 'x.csv');
  assert.equal((await fetch(`${base}/csv/dies`, { method: 'POST', body: f, redirect: 'manual', headers: { cookie: who.admin.cookie } })).status, 302); assert.equal(db.get("SELECT l FROM dies WHERE name='Imported'").l, 20);
});
