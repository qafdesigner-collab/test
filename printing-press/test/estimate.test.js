import test from 'node:test';
import assert from 'node:assert/strict';
import { compile, evaluate } from '../src/formula.js';
import { estimate, layout, usable, sellingPrice, marginOf } from '../src/estimate.js';

test('formulas: arithmetic only, never code', () => {
  assert.equal(evaluate('2*(W+G)+S', { W: 24, G: 10, S: 2 }), 70);
  assert.equal(evaluate('if(P/4=floor(P/4), P/4, ceil(P/4))', { P: 18 }), 5);
  assert.equal(evaluate('10-2-3', {}), 5); assert.equal(evaluate('-2*3+min(4,1)', {}), -5);
  for (const f of ['', '2+', '(1', '1)', 'W W', 'process.exit()', 'constructor("x")()', 'a[0]', '`x`', 'W=>1', 'min()', 'if(1,2)', 'min', '('.repeat(150) + '1' + ')'.repeat(150), '1'.repeat(300)]) assert.throws(() => compile(f), { name: 'Error' }, f);
  for (const v of ['constructor', '__proto__', 'toString', 'X']) assert.throws(() => evaluate(v, { W: 1 }), /not one of the fields/);
  assert.throws(() => evaluate('1/W', { W: 0 }), /no valid number/);
});

test('layout: both ways round, gaps, limits, mixed blocks stay inside the sheet and never overlap', () => {
  assert.equal(layout(100, 69, 21, 29.7).ups, 9); // 3 rows of 29.7 do not fit in 69, so turned: 3 across × 3 down
  assert.equal(layout(100, 69, 21, 29.7, { turned: false }).ups, 8);
  assert.equal(layout(10, 10, 5, 5, { gap: 0.1 }).ups, 1);
  assert.equal(layout(10, 10, 11, 5).ups, 0);
  let gained = 0;
  for (const [W, H, w, h, gap] of [[48, 33, 9, 5.5, 0], [70, 50, 21, 15, 0.2], [100, 70, 33, 19, 0.5], [64, 45, 14.8, 10.5, 0], [32, 23, 7, 5, 0]]) {
    const plain = layout(W, H, w, h, { gap }), m = layout(W, H, w, h, { gap, mixed: true }), all = m.blocks.flatMap(b => Array.from({ length: b.cols * b.rows }, (_, i) => ({ x: b.x + i % b.cols * (b.w + gap), y: b.y + Math.floor(i / b.cols) * (b.h + gap), w: b.w, h: b.h })));
    assert.equal(all.length, m.ups); assert.ok(m.ups >= plain.ups); gained += m.ups - plain.ups;
    all.forEach((a, i) => { assert.ok(a.x + a.w <= W + 1e-6 && a.y + a.h <= H + 1e-6); for (const b of all.slice(i + 1)) assert.ok(a.x + a.w <= b.x + 1e-6 || b.x + b.w <= a.x + 1e-6 || a.y + a.h <= b.y + 1e-6 || b.y + b.h <= a.y + 1e-6); });
  }
  assert.ok(gained > 0);
  assert.deepEqual(usable(50, 70, { print_w: 72, print_h: 48 }, 1), [48, 70]);
});

const mat = (id, width, height, o = {}) => ({ id, name: `M${id}`, active: 1, form: 'sheet', category: 'Paper and board', gsm: 300, coating: '', brand: '', caliper: null, grain: '', width, height, unit: 'sheet', price: 1e6, qty: 1e6, ...o });
const press = { id: 1, name: 'SM74', kind: 'Offset press', active: 1, status: 'working', max_w: 74, max_h: 52, min_w: 60, min_h: 40, print_w: 73, print_h: 51, gsm_max: 350, colours: 4, setup_waste: 100, speed: 10000, setup_min: 30, hour_rate: 200000 };
const rate = (id, operation_id, basis, setup, run, o = {}) => ({ id, operation_id, basis, setup: setup * 1000, run: run * 1e6, minimum: 0, from_qty: 0, supplier_id: null, machine_id: null, starts: '2026-01-01', ...o });
const base = { dec: 2, branch: null, die: null, machines: [press], materials: [mat(1, 70, 100)], rates: [rate(1, 1, 'kclick', 50, 20), rate(2, 2, 'plate', 0, 25), rate(3, 3, 'ksheet', 60, 30), rate(4, 4, 'job', 0, 400)],
  operations: [{ id: 1, name: 'Offset printing', machine_kind: 'Offset press' }, { id: 2, name: 'Plate making', machine_kind: '' }, { id: 3, name: 'Die cutting', machine_kind: '' }, { id: 4, name: 'Die making', machine_kind: '' }] };
const box = { parts: [{ k: 'p1', name: 'Box', kind: 'sheet', w: '2*(L+W)+G', h: 'H+2*W', bleed: 0, gap: 0, gripper: 1, die: true }],
  steps: [{ k: 's1', name: 'Plates', ops: [2], part: 'p1', level: 'sheet' }, { k: 's2', name: 'Print', ops: [1], part: 'p1', level: 'sheet', print: true, waste: 2 }, { k: 's3', name: 'Cut', ops: [3], part: 'p1', level: 'sheet', waste: 5, setup: 20 }, { k: 's4', name: 'Die', ops: [4], level: 'once', tool: true }] };
const inp = o => ({ v: { L: 10, W: 5, H: 15, G: 2 }, mat: { p1: 1 }, own: {}, front: { p1: 4 }, back: { p1: 0 }, flat: {}, pick: {}, on: {}, src: {}, typed: {}, ...o });

test('carton worked by hand: layout, waste per step, plates, cost', () => {
  const r = estimate(base, box, inp(), 5000), p = r.parts[0];
  // Flat 32 × 25. A 70 × 100 sheet is too big for the press, so it is cut to 70 × 50; 70 × 49 can be used: 2 × 1 straight or 2 × 1 turned.
  assert.deepEqual([p.w, p.h, p.cut, p.sheet, p.ups, p.forms, p.plates], [32, 25, [1, 2], [70, 50], 2, 1, 4]);
  // 5000 / 2 = 2500; die cutting 5%: 2632 + 20 = 2652; printing 2%: 2707 + 100 = 2807 press sheets; two from each bought sheet: 1404.
  assert.deepEqual([p.net, p.steps[2].input, p.steps[1].input, p.gross, p.material_qty], [2500, 2652, 2807, 2807, 1404]);
  assert.deepEqual([p.material_cost, ...p.steps.map(s => s.cost), r.steps[0].cost], [1404000, 100000, 50000 + 56140, 60000 + 79560, 400000]);
  assert.equal(r.material + r.work, 1404000 + 100000 + 106140 + 139560 + 400000);
  assert.ok(Math.abs(p.kg - 1404 * 0.7 * 0.3) < 1e-9); assert.deepEqual(r.gaps, []);
});

test('rules: no fit, weight, broken press, grain, customer paper, missing prices', () => {
  assert.throws(() => estimate(base, box, inp({ v: { L: 60, W: 50, H: 15, G: 2 } }), 10), /cannot be made/);
  assert.throws(() => estimate({ ...base, materials: [mat(1, 70, 100, { gsm: 400 })] }, box, inp(), 10), /no machine takes/);
  assert.throws(() => estimate({ ...base, machines: [{ ...press, status: 'broken' }] }, box, inp(), 10), /no machine takes/);
  const grained = { ...box, parts: [{ ...box.parts[0], grain: 'h' }] };
  assert.throws(() => estimate(base, grained, inp(), 10), /grain of “M1” is not saved/);
  const long = estimate({ ...base, materials: [mat(1, 70, 100, { grain: 'long' })] }, grained, inp(), 5000).parts[0], short = estimate({ ...base, materials: [mat(1, 70, 100, { grain: 'short' })] }, grained, inp(), 5000).parts[0];
  // Fibres run along the 25 cm height: on long grain (fibres along 100) the 32 cm side lies along 70, on short grain the 25 cm side does.
  assert.deepEqual([long.blocks[0].w, short.blocks[0].w], [32, 25]);
  assert.equal(estimate(base, box, inp({ own: { p1: true } }), 5000).material, 0);
  assert.deepEqual(estimate({ ...base, rates: base.rates.slice(1), machines: [{ ...press, hour_rate: null }], materials: [mat(1, 70, 100, { price: null })] }, box, inp(), 10).gaps.map(g => g.name), ['M1', 'Offset printing']);
  const typed = estimate({ ...base, rates: base.rates.slice(1), machines: [{ ...press, hour_rate: null }] }, box, inp({ typed: { s2: 77000 } }), 10);
  assert.deepEqual([typed.gaps.length, typed.parts[0].steps[1].cost], [0, 77000]);
});

test('sources: machine by the hour, own machine rate first, tiers, supplier, chosen source', () => {
  const only = rates => estimate({ ...base, rates: [...rates, ...base.rates.slice(1)] }, box, inp(), 5000).parts[0].steps[1];
  assert.equal(only([]).cost, Math.round((0.5 + 2807 / 10000) * 200 * 100) * 10, 'setup half an hour, then 2807 sheets at 10,000 an hour');
  assert.equal(only([rate(1, 1, 'kclick', 50, 20), rate(9, 1, 'job', 0, 33, { machine_id: 1 })]).cost, 33000, 'never added to the general rate');
  const tiers = [rate(1, 1, 'click', 0, 1), rate(8, 1, 'click', 0, 0.5, { from_qty: 2807 })];
  assert.equal(only(tiers).cost, 1403500); assert.equal(only([tiers[0], { ...tiers[1], from_qty: 2808 }]).cost, 2807000);
  const both = { ...base, rates: [...base.rates, rate(7, 1, 'job', 0, 90, { supplier_id: 5, supplier: 'Shop' })] };
  assert.equal(estimate(both, box, inp(), 5000).parts[0].steps[1].who, 'Shop', 'cheapest');
  assert.equal(estimate(both, box, inp({ src: { s2: '1:m1' } }), 5000).parts[0].steps[1].who, 'SM74');
});

test('a finished die: no die cost, its own layout, must fit', () => {
  const die = { id: 3, ups: 4, sheet_w: 68, sheet_h: 48, open_w: 32.2, open_h: 25.1 }, r = estimate({ ...base, die }, box, inp(), 5000);
  assert.deepEqual([r.parts[0].ups, r.parts[0].w, r.steps.length], [4, 32.2, 0]);
  assert.throws(() => estimate({ ...base, die: { ...die, sheet_w: 80 } }, box, inp(), 5000), /die does not fit/);
});

test('book pages: every page side needs its own plates; roll: turning, panels', () => {
  const book = { parts: [{ k: 'p1', name: 'Text', kind: 'sheet', w: '21', h: '29.7', pieces: 'P/2', kinds: 'P/2', gripper: 1 }], steps: [{ k: 's2', name: 'Print', ops: [1], part: 'p1', level: 'sheet', print: true }] };
  const r = estimate({ ...base, machines: [{ ...press, setup_waste: 0 }], materials: [mat(1, 70, 50, { gsm: 80 })] }, book, inp({ v: { P: 64 }, back: { p1: 4 } }), 1000).parts[0];
  assert.deepEqual([r.ups, r.forms, r.plates, r.net, r.passes], [4, 8, 64, 8000, 2]); // 32 leaves, 4 on a sheet
  const roll = { parts: [{ k: 'p1', name: 'Banner', kind: 'roll', w: 'W*100', h: 'H*100', panels: true, overlap: 2 }], steps: [{ k: 's1', name: 'Print', ops: [1], part: 'p1', level: 'sheet', print: true }] };
  const ctx = { ...base, machines: [], materials: [mat(1, 160, null, { form: 'roll', unit: 'm²', gsm: 440 })], rates: [rate(1, 1, 'm2', 0, 10)] }, run = (W, H, n = 1) => estimate(ctx, roll, inp({ v: { W, H } }), n);
  assert.deepEqual([run(3, 1).parts[0].length, run(3, 1).parts[0].material_qty, run(3, 1).work], [3, 4.8, 30000]);
  const wide = run(3, 2).parts[0]; assert.deepEqual([wide.panels, wide.length], [2, 4], 'two panels of 2 m beat two of 3 m');
});

test('markup and margin', () => {
  assert.equal(sellingPrice(100, 'markup', 25), 125); assert.equal(sellingPrice(75, 'margin', 25), 100);
  assert.throws(() => sellingPrice(1, 'margin', 100)); assert.equal(marginOf(75, 100), 25); assert.equal(marginOf(5, 0), null);
});
