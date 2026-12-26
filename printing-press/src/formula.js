/* Formulas typed into product templates. They are parsed into a small tree and calculated here; nothing typed by a user is ever run as code.
   Allowed: numbers, names, + - * / ( ), < > <= >= = <>, and the functions below. */
import { t } from '../public/i18n.js';
import { UserError } from './util.js';

const FUNCS = { min: [1, 9, Math.min], max: [1, 9, Math.max], ceil: [1, 1, a => Math.ceil(a - 1e-9)], floor: [1, 1, a => Math.floor(a + 1e-9)], round: [1, 1, Math.round], abs: [1, 1, Math.abs], if: [3, 3] };
const OPS = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => a / b, '<': (a, b) => +(a < b), '>': (a, b) => +(a > b), '<=': (a, b) => +(a <= b), '>=': (a, b) => +(a >= b), '=': (a, b) => +(Math.abs(a - b) < 1e-9), '<>': (a, b) => +(Math.abs(a - b) >= 1e-9) };
const LEVELS = [['<', '>', '<=', '>=', '=', '<>'], ['+', '-'], ['*', '/']];
export const RESERVED = Object.keys(FUNCS);

export function compile(src) {
  const bad = () => { throw new UserError(t('The formula “{0}” is not written correctly', src)); };
  src = String(src).trim();
  if (!src || src.length > 200) bad();
  const tokens = [], re = /\s*(?:(\d+\.?\d*|\.\d+)|([A-Za-z_]\w*)|(<=|>=|<>|[-+*/(),<>=]))/y;
  while (re.lastIndex < src.length) { const m = re.exec(src); if (!m) bad(); tokens.push(m[1] ? { n: Number(m[1]) } : m[2] ? { v: m[2] } : { o: m[3] }); }
  let i = 0, depth = 0;
  const names = new Set(), is = o => tokens[i]?.o === o, eat = o => { if (!is(o)) bad(); i++; };
  const level = l => {
    if (l === LEVELS.length) return unary();
    let a = level(l + 1);
    while (LEVELS[l].includes(tokens[i]?.o)) { const o = tokens[i++].o; a = { o, a, b: level(l + 1) }; }
    return a;
  };
  const unary = () => { if (is('-')) { i++; if (++depth > 40) bad(); return { o: '-', a: { n: 0 }, b: unary() }; } return atom(); };
  const atom = () => {
    const x = tokens[i++];
    if (++depth > 100 || !x) bad();
    if (x.n !== undefined) return x;
    if (x.o === '(') { const a = level(0); eat(')'); return a; }
    if (!x.v) bad();
    if (!is('(')) { if (Object.hasOwn(FUNCS, x.v)) bad(); names.add(x.v); return x; }
    if (!Object.hasOwn(FUNCS, x.v)) bad();
    i++;
    const args = [level(0)]; while (is(',')) { i++; args.push(level(0)); } eat(')');
    if (args.length < FUNCS[x.v][0] || args.length > FUNCS[x.v][1]) bad();
    return { f: x.v, args };
  };
  const tree = level(0);
  if (i < tokens.length) bad();
  const calc = (x, vars) => {
    if (x.n !== undefined) return x.n;
    if (x.v) { if (!Object.hasOwn(vars, x.v)) throw new UserError(t('“{0}” in the formula “{1}” is not one of the fields', x.v, src)); return vars[x.v]; }
    if (x.f === 'if') return calc(x.args[calc(x.args[0], vars) ? 1 : 2], vars);
    if (x.f) return FUNCS[x.f][2](...x.args.map(a => calc(a, vars)));
    return OPS[x.o](calc(x.a, vars), calc(x.b, vars));
  };
  return { names, run(vars) { const v = calc(tree, vars); if (!Number.isFinite(v)) throw new UserError(t('The formula “{0}” gives no valid number with these values', src)); return v; } };
}
const cache = new Map();
export const evaluate = (src, vars) => {
  if (!cache.has(src)) { const c = compile(src); if (cache.size > 2000) cache.clear(); cache.set(src, c); }
  return cache.get(src).run(vars);
};
