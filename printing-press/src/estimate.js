/* The estimator. No database and no pages: everything it needs comes in through ctx, so the same input always gives the same result.
   Sizes in cm, weights in kg, money in thousandths. ctx: { materials, machines, operations, rates, branch, die, dec }.
   materials[].price and rates[].run are millionths of the currency. */
import { t } from '../public/i18n.js';
import { UserError, toMills } from './util.js';
import { BASES, charge } from './masters.js';
import { evaluate } from './formula.js';

const E = 1e-9;
const up = n => Math.ceil(n - E);
const fit = (room, size, gap) => size > 0 ? Math.max(0, Math.floor((room + gap) / (size + gap) + E)) : 0;
const sorted = (a, b) => a >= b ? [a, b] : [b, a];

/* Pieces w × h on an area W × H. straight / turned say which directions are allowed.
   mixed also tries one block straight with a turned block beside or below it. */
export function layout(W, H, w, h, { gap = 0, straight = true, turned = true, mixed = false } = {}) {
  const grid = (x, y, rw, rh, a, b) => ({ x, y, w: a, h: b, cols: fit(rw, a, gap), rows: fit(rh, b, gap) }), count = l => l.reduce((s, b) => s + b.cols * b.rows, 0);
  let best = [];
  const offer = l => { l = l.filter(b => b.cols * b.rows > 0); if (count(l) > count(best)) best = l; };
  if (straight) offer([grid(0, 0, W, H, w, h)]);
  if (turned) offer([grid(0, 0, W, H, h, w)]);
  if (mixed && straight && turned) for (const [a, b] of [[w, h], [h, w]]) {
    for (let c = 1; c < fit(W, a, gap); c++) { const at = c * (a + gap); offer([{ ...grid(0, 0, W, H, a, b), cols: c }, grid(at, 0, W - at, H, b, a)]); }
    for (let r = 1; r < fit(H, b, gap); r++) { const at = r * (b + gap); offer([{ ...grid(0, 0, W, H, a, b), rows: r }, grid(0, at, W, H - at, b, a)]); }
  }
  return { ups: count(best), blocks: best, gap };
}

// The area a press can print on: the gripper comes off the short side, and the machine's own printable size is the limit.
export function usable(w, h, machine, gripper = 0) {
  let [long, short] = sorted(w, h); short -= gripper;
  if (machine?.print_w && machine?.print_h) { const [a, b] = sorted(machine.print_w, machine.print_h); long = Math.min(long, a); short = Math.min(short, b); }
  return w >= h ? [long, short] : [short, long];
}
const takes = (m, dims, gsm) => {
  if (dims) {
    const [a, b] = sorted(...dims);
    if (m.max_w && m.max_h) { const [x, y] = sorted(m.max_w, m.max_h); if (a > x + E || b > y + E) return false; }
    if (m.min_w && m.min_h) { const [x, y] = sorted(m.min_w, m.min_h); if (a < x - E || b < y - E) return false; }
  }
  return !(gsm && ((m.gsm_min && gsm < m.gsm_min) || (m.gsm_max && gsm > m.gsm_max)));
};

/* Who can do an operation: our machines, our press without naming a machine, or a supplier.
   A machine is charged by its own rates, else by our general rates for the operation, else by its cost per hour. Never two of these together. */
function sourcesOf(ctx, opId, dims, gsm) {
  const op = ctx.operations.find(o => o.id === opId), rates = ctx.rates.filter(r => r.operation_id === opId), own = rates.filter(r => !r.supplier_id), general = own.filter(r => !r.machine_id);
  if (!op) return [];
  const all = op.machine_kind ? ctx.machines.filter(m => m.kind === op.machine_kind && m.active && (!m.branch_id || !ctx.branch || m.branch_id === ctx.branch)) : [], out = [];
  for (const m of all) if (m.status !== 'broken' && takes(m, dims, gsm)) {
    const mine = own.filter(r => r.machine_id === m.id);
    out.push({ key: `${op.id}:m${m.id}`, op, machine: m, name: m.name, rates: mine.length ? mine : general, hourly: !mine.length && !general.length });
  }
  if (!all.length) out.push({ key: `${op.id}:i`, op, machine: null, name: '', rates: general });
  for (const id of new Set(rates.filter(r => r.supplier_id).map(r => r.supplier_id))) { const list = rates.filter(r => r.supplier_id === id); out.push({ key: `${op.id}:s${id}`, op, machine: null, supplier: id, name: list[0].supplier, rates: list }); }
  return out;
}
// Cost of one source for the quantities q, or null when a price or a quantity it needs is not known. Different ways of charging add up.
function costOf(src, q, count, setups) {
  const m = src.machine, hours = m?.speed ? (m.setup_min ?? 0) / 60 * setups + count / m.speed : undefined;
  if (src.hourly) return hours === undefined || m.hour_rate == null ? null : { cost: m.hour_rate * hours, hours, lines: [{ basis: 'hour', qty: hours, run: m.hour_rate * 1000, setup: 0, minimum: 0 }] };
  if (!src.rates.length) return null;
  let cost = 0; const lines = [];
  for (const basis of new Set(src.rates.map(r => r.basis))) {
    const amount = basis === 'hour' ? hours : q[basis];
    if (amount === undefined) return null;
    const rate = src.rates.filter(r => r.basis === basis && r.from_qty <= amount + E).sort((a, b) => b.from_qty - a.from_qty)[0];
    if (!rate) return null;
    cost += charge(rate, amount); lines.push({ basis, qty: amount, rate: rate.id, setup: rate.setup, run: rate.run, minimum: rate.minimum, starts: rate.starts });
  }
  return { cost, hours, lines };
}
const times = (q, k) => Object.fromEntries(Object.entries(q).map(([b, v]) => [b, b === 'job' || v === undefined ? v : v * k]));

/* One step of work. want: the source chosen by the user, else the cheapest. typed: a cost entered for this job only. */
function doStep(ctx, step, at, q, { dims, gsm, want, typed, only, setups = 1, factor }) {
  const base = { k: step.k, name: step.name, part: step.part, level: step.level, input: at.input, output: at.output }, qs = times(q, factor);
  const list = (only ?? step.ops.flatMap(id => sourcesOf(ctx, id, dims, gsm))).map(s => ({ s, c: costOf(s, qs, at.input * (q.passes ?? 1) * factor, setups) }));
  const ok = list.filter(x => x.c).sort((a, b) => a.c.cost - b.c.cost), options = list.map(({ s, c }) => ({ key: s.key, op: s.op.name, name: s.name, supplier: Boolean(s.supplier), cost: c && toMills(c.cost / 1000, ctx.dec) }));
  const pick = want ? ok.find(x => x.s.key === want) : ok[0], src = pick?.s ?? list.find(x => x.s.key === want)?.s ?? list[0]?.s;
  const done = { ...base, op: src?.op.name ?? step.name, op_id: src?.op.id, source: src?.key, who: src?.name ?? '', supplier: src?.supplier ?? null, machine: src?.machine?.id ?? null, hours: pick?.c.hours, lines: pick?.c.lines ?? [], options };
  if (typed != null) return { ...done, cost: typed, typed: true, lines: [] };
  return pick ? { ...done, cost: toMills(pick.c.cost / 1000, ctx.dec) } : { ...done, cost: 0, missing: true };
}

// From the good output back to the input each step needs. setup comes on top of the percentage.
function backwards(steps, out, round, setupOf = s => s.setup ?? 0) {
  const at = {};
  for (const s of steps.toReversed()) { const input = round(out / (1 - (s.waste ?? 0) / 100)) + setupOf(s); at[s.k] = { input, output: out }; out = input; }
  return { at, need: out };
}

export const isSame = (a, b) => ['form', 'category', 'gsm', 'coating', 'brand', 'caliper'].every(k => (a[k] ?? '') === (b[k] ?? ''));
const CUTS = [1, 2, 3, 4].flatMap(a => [1, 2, 3, 4].map(b => [a, b])).filter(([a, b]) => a * b <= 8).sort((x, y) => x[0] * x[1] - y[0] * y[1]);

/* input: { v, mat, own, front, back, flat, pick, on, src, typed } keyed by the template's field, part (p1…) and step (s1…) names. */
export function estimate(ctx, spec, input, qty) {
  const vars = { ...input.v, qty }, val = (f, def) => f === undefined || f === '' ? def : evaluate(f, vars);
  const active = spec.steps.filter(s => (s.optional ? input.on[s.k] : true) && val(s.when, 1) && !(s.tool && ctx.die));
  const ofPart = (p, level) => active.filter(s => s.part === p.k && s.level === level), opts = s => ({ want: input.src[s.k], typed: input.typed[s.k], factor: val(s.times, 1) });
  const whole = active.filter(s => s.level === 'product'), products = backwards(whole, qty, up), warnings = [];
  const parts = spec.parts.filter(p => val(p.when, 1)).map(p => {
    const each = val(p.pieces, 1), late = ofPart(p, 'piece'), pieces = backwards(late, up(products.need * each), up), material = ctx.materials.find(m => m.id === input.mat[p.k]);
    if (!(each > 0)) throw new UserError(t('“{0}”: the number of pieces must be more than zero', t(p.name)));
    if (!material) throw new UserError(t('Choose the material for “{0}”', t(p.name)));
    const own = Boolean(input.own[p.k]), part = { k: p.k, name: p.name, kind: p.kind, each, need: pieces.need, own };
    const materialCost = (m, q) => own ? 0 : m.price == null ? null : toMills(q * m.price / 1e6, ctx.dec);
    if (p.kind === 'count') {
      const cost = materialCost(material, pieces.need);
      return { ...part, material: material.id, material_name: material.name, unit: material.unit, material_qty: pieces.need, price: material.price, price_from: material.price_from, material_cost: cost ?? 0, material_missing: cost == null, stock: material.qty,
        steps: late.map(s => doStep(ctx, s, pieces.at[s.k], { job: 1, piece: pieces.at[s.k].input, kpiece: pieces.at[s.k].input }, opts(s))) };
    }
    const flat = input.flat[p.k], die = p.die && ctx.die, w = flat?.w || (die?.open_w ?? val(p.w)), h = flat?.h || (die?.open_h ?? val(p.h));
    if (!(w > 0 && h > 0)) throw new UserError(t('“{0}”: the flat size must be more than zero', t(p.name)));
    const front = input.front[p.k] ?? 0, back = input.back[p.k] ?? 0, print = ofPart(p, 'sheet').find(s => s.print), gap = p.gap ?? 0, bw = w + 2 * (p.bleed ?? 0), bh = h + 2 * (p.bleed ?? 0);
    const pieceSteps = gsm => late.map(s => { const a = pieces.at[s.k], area = a.input * w * h / 1e4; return doStep(ctx, s, a, { job: 1, piece: a.input, kpiece: a.input, m2: area, kg: gsm ? area * gsm / 1000 : undefined }, { ...opts(s), gsm }); });
    const why = new Map(), no = text => why.set(text, (why.get(text) ?? 0) + 1), options = [];
    const presses = (dims, gsm) => {
      if (!print) return [null];
      const list = print.ops.flatMap(id => sourcesOf(ctx, id, dims, gsm));
      if (!list.length) no(t('no machine takes this sheet size and weight'));
      return list;
    };
    const cost = (m, qtyUsed, steps, x) => { // one complete way to make this part
      const mc = materialCost(m, qtyUsed), all = [...steps, ...pieceSteps(m.gsm)];
      options.push({ ...part, w, h, front, back, material: m.id, material_name: m.name, unit: m.unit, material_qty: qtyUsed, price: m.price, price_from: m.price_from, material_cost: mc ?? 0, material_missing: mc == null, stock: m.qty, steps: all, ...x,
        total: (mc ?? 0) + all.reduce((a, s) => a + s.cost, 0), gaps: (mc == null ? 1 : 0) + all.filter(s => s.missing).length });
    };
    for (const m of ctx.materials.filter(m => m.id === material.id || (m.active && isSame(m, material)))) {
      if (!m.width || (p.kind === 'sheet' && !m.height)) { no(t('“{0}” has no size saved', m.name)); continue; }
      const steps = ofPart(p, 'sheet');
      if (p.kind === 'roll') {
        for (const s of presses(null, m.gsm)) {
          const room = Math.min(m.width, s?.machine?.print_w || s?.machine?.max_w || m.width) - 2 * (p.margin ?? 0);
          const ways = p.turn === false ? [[bw, bh]] : [[bw, bh], [bh, bw]], oneWide = ways.some(([a]) => fit(room, a, gap));
          for (const [a, b] of ways) {
            const across = fit(room, a, gap), over = p.overlap ?? 0;
            // Too wide for the roll both ways round: made in panels that overlap, if the template allows it. Never a seam when one piece is possible.
            const panels = across ? 1 : p.panels && !oneWide && room > over ? up((a - over) / (room - over)) : 0;
            if (!panels) { no(t('the piece is wider than the roll or the machine')); continue; }
            const net = (across ? up(pieces.need / across) : pieces.need * panels) * (b + gap) / 100, r = backwards(steps, net, x => Math.ceil(x * 100 - 1e-6) / 100), len = r.need, used = Math.ceil(len * m.width / 100 * 1000 - 1e-6) / 1000;
            const area = pieces.need * w * h / 1e4;
            cost(m, used, steps.filter(x => !x.only || x.only.includes(s?.op.id)).map(x => {
              const at = r.at[x.k], g = area * at.input / net;
              return doStep(ctx, x, at, { job: 1, metre: at.input, m2: g, piece: pieces.need, kpiece: pieces.need, kg: m.gsm ? g * m.gsm / 1000 : undefined }, { ...opts(x), ...x === print && { want: undefined }, gsm: m.gsm, only: x === print ? [s] : undefined });
            }), { pick: `${m.id}`, across: across || 1, panels, length: len, roll: m.width, util: area / used, press: s?.name ?? '', kg: m.gsm ? used * m.gsm / 1000 : null });
          }
        }
        continue;
      }
      // Fibre direction on the sheet as bought. A rule in the template then allows only one way round.
      const fibreY = m.grain ? (m.grain === 'long') === (m.height >= m.width) : null;
      if (p.grain && fibreY === null) { no(t('the grain of “{0}” is not saved', m.name)); continue; }
      const straight = !p.grain || (p.grain === 'h') === fibreY, turned = p.grain ? !straight : p.turn !== false;
      for (const [ca, cb] of CUTS) {
        const pick = `${m.id}/${ca}x${cb}`, cw = m.width / ca, ch = m.height / cb;
        if (Math.min(cw, ch) < Math.min(bw, bh) - E) continue;
        for (const s of presses([cw, ch], m.gsm)) {
          const [uw, uh] = usable(cw, ch, s?.machine, p.gripper ?? 0);
          let l;
          if (die?.ups && die.sheet_w && die.sheet_h) { // a finished die fixes the layout
            const [a, b] = sorted(uw, uh), [x, y] = sorted(die.sheet_w, die.sheet_h);
            l = { ups: a >= x - E && b >= y - E ? die.ups : 0, blocks: [], gap: 0 };
          } else l = layout(uw, uh, bw, bh, { gap, straight, turned, mixed: p.mixed });
          if (!l.ups) { no(die ? t('the die does not fit the sheet') : t('the piece does not fit the sheet')); continue; }
          // Different pages share a sheet; more pages than places need more sheets and more plates.
          const kinds = Math.max(1, up(val(p.kinds, 1))), forms = up(kinds / l.ups), net = kinds > l.ups ? forms * up(pieces.need / kinds) : up(pieces.need / (Math.floor(l.ups / kinds) * kinds));
          const mine = steps.filter(x => !x.only || x.only.includes(s?.op.id)), r = backwards(mine, net, up, x => x === print ? (s?.machine?.setup_waste ?? x.setup ?? 0) * forms : x.setup ?? 0);
          const perPass = s?.machine?.colours || Infinity, passes = (front ? up(front / perPass) || 1 : 0) + (back ? up(back / perPass) || 1 : 0), gross = r.need, sheets = up(gross / (ca * cb)), area = cw * ch / 1e4;
          cost(m, sheets, mine.map(x => {
            const at = r.at[x.k], i = at.input, q = { job: 1, sheet: i, ksheet: i, click: i * passes, kclick: i * passes, kcolour: i * (front + back), plate: forms * (front + back), colour: front + back, side: i * ((front > 0) + (back > 0)), piece: i * l.ups, kpiece: i * l.ups, m2: i * area, kg: m.gsm ? i * area * m.gsm / 1000 : undefined };
            return doStep(ctx, x, at, x === print ? { ...q, passes } : q, { ...opts(x), ...x === print && { want: undefined }, dims: [cw, ch], gsm: m.gsm, only: x === print && s ? [s] : undefined, setups: x === print ? Math.max(1, forms * passes) : 1 });
          }), { pick, cut: [ca, cb], sheet: [cw, ch], room: [uw, uh], blocks: l.blocks, gap, ups: l.ups, forms, plates: forms * (front + back), passes, net, gross, util: pieces.need * w * h / 1e4 / (sheets * m.width * m.height / 1e4), press: s?.name ?? '', kg: m.gsm ? sheets * m.width * m.height / 1e4 * m.gsm / 1000 : null });
        }
      }
    }
    // The user's own choice of sheet and press decides; every other way stays in the list to compare.
    const sourceOf = o => o.steps.find(s => s.k === print?.k)?.source ?? '', wanted = o => (!input.pick[p.k] || o.pick === input.pick[p.k]) && (!print || !input.src[print.k] || sourceOf(o) === input.src[print.k]);
    if (!options.some(wanted)) throw new UserError(t('“{0}” cannot be made: {1}', t(p.name), [...why.keys()].slice(0, 3).join(t(', ')) || t('the choice made before is no longer possible')));
    options.sort((a, b) => a.gaps - b.gaps || a.total - b.total || (a.cut ? a.cut[0] * a.cut[1] - b.cut[0] * b.cut[1] : 0));
    const slim = o => ({ pick: o.pick, source: sourceOf(o), material: o.material_name, stock: o.stock, qty: o.material_qty, unit: o.unit, cut: o.cut, sheet: o.sheet, ups: o.ups, across: o.across, panels: o.panels, press: o.press, util: o.util, total: o.total, gaps: o.gaps });
    const seen = new Set(), unique = options.filter(o => { const k = `${o.pick} ${sourceOf(o)}`; return !seen.has(k) && seen.add(k); }), chosen = options.find(wanted);
    const others = unique.filter((o, i) => i < 6 || (o.pick === chosen.pick && sourceOf(o) === sourceOf(chosen))).map(slim);
    const makers = new Map(); for (const o of options) { const s = o.steps.find(s => s.k === print?.k); if (s && !makers.has(s.source)) makers.set(s.source, { ...s.options[0], cost: s.missing ? null : s.cost }); }
    return { ...chosen, steps: chosen.steps.map(s => s.k === print?.k ? { ...s, options: [...makers.values()] } : s), options: others, width: p.kind };
  });
  const steps = [...whole.map(s => { const a = products.at[s.k]; return doStep(ctx, s, a, { job: 1, piece: a.input, kpiece: a.input }, opts(s)); }), ...active.filter(s => s.level === 'once').map(s => doStep(ctx, s, { input: 1, output: 1 }, { job: 1 }, opts(s)))];
  const material = parts.reduce((a, p) => a + p.material_cost, 0), work = [...parts.flatMap(p => p.steps), ...steps].reduce((a, s) => a + s.cost, 0);
  for (const p of parts) if (!p.own && p.stock < p.material_qty) warnings.push(['stock', p.material_name, p.material_qty, p.stock, p.unit]);
  const gaps = [...parts.filter(p => p.material_missing).map(p => ({ material: p.material, name: p.material_name })), ...[...parts.flatMap(p => p.steps), ...steps].filter(s => s.missing).map(s => ({ step: s.k, name: s.op }))];
  return { qty, produce: products.need, parts, steps, material, work, warnings, gaps };
}

// Selling price from cost: markup is a share of the cost, margin a share of the price.
export function sellingPrice(cost, how, percent) {
  if (how === 'margin') { if (percent >= 100) throw new UserError(t('The profit margin must be below 100%')); return cost / (1 - percent / 100); }
  return cost * (1 + percent / 100);
}
export const marginOf = (cost, price) => price > 0 ? (price - cost) / price * 100 : null;
