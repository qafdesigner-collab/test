/** Same formula language as the server (apps/api/src/grading/formula.ts), so the guide can try formulas in the browser. Keep the two the same. */
/**
 * A small, safe formula language for results, e.g. "mid*0.3 + final*0.7" or "max(t1, t2)*0.4 + avg(hw, quiz)*0.6".
 * Numbers, names of the formula's parts (their % score), + - * / and brackets, and the functions below. Nothing is ever run as code.
 * A part with no score is "empty": arithmetic on it is empty too, while min / max / avg / sum / best skip it.
 */
type Node =
  | { k: 'num'; v: number }
  | { k: 'var'; name: string; at: number }
  | { k: 'neg'; a: Node }
  | { k: 'bin'; op: '+' | '-' | '*' | '/'; a: Node; b: Node }
  | { k: 'fn'; name: string; args: Node[]; at: number };

export const FUNCTIONS: Record<string, string> = {
  min: 'the smallest, e.g. min(t1, t2)',
  max: 'the biggest, e.g. max(t1, t2)',
  avg: 'the average, e.g. avg(t1, t2, t3)',
  sum: 'added together',
  best: 'the average of the best N, e.g. best(2, t1, t2, t3)',
  round: 'rounded, e.g. round(x) or round(x, 1)',
  cap: 'not above a limit, e.g. cap(x, 100)',
};

export class FormulaError extends Error {}

type Tok = { t: 'num' | 'id' | 'op'; v: string; at: number };

function tokens(src: string): Tok[] {
  const out: Tok[] = []; let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) { const m = /^\d*\.?\d+|^\d+\.?/.exec(src.slice(i))!; out.push({ t: 'num', v: m[0], at: i }); i += m[0].length; continue; }
    if (/[A-Za-z_]/.test(c)) { const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!; out.push({ t: 'id', v: m[0], at: i }); i += m[0].length; continue; }
    if ('+-*/(),%'.includes(c)) { out.push({ t: 'op', v: c, at: i }); i++; continue; }
    if (c === '×') { out.push({ t: 'op', v: '*', at: i }); i++; continue; }
    if (c === '÷') { out.push({ t: 'op', v: '/', at: i }); i++; continue; }
    throw new FormulaError(`“${c}” cannot be used in a formula (at character ${i + 1})`);
  }
  return out;
}

/** Reads a formula. Throws FormulaError with a plain message when it is not right. */
export function parseFormula(src: string, names: string[]): Node {
  if (src.length > 500) throw new FormulaError('The formula is too long');
  const ts = tokens(src); let p = 0;
  const known = new Set(names.map((n) => n.toLowerCase()));
  const peek = () => ts[p]; const isOp = (v: string) => ts[p]?.t === 'op' && ts[p].v === v;
  const expect = (v: string) => { if (!isOp(v)) throw new FormulaError(ts[p] ? `Expected “${v}” at character ${ts[p].at + 1}` : `Expected “${v}” at the end`); p++; };
  const expr = (): Node => { let a = term(); while (isOp('+') || isOp('-')) { const op = ts[p++].v as '+' | '-'; a = { k: 'bin', op, a, b: term() }; } return a; };
  const term = (): Node => { let a = unary(); while (isOp('*') || isOp('/')) { const op = ts[p++].v as '*' | '/'; a = { k: 'bin', op, a, b: unary() }; } return a; };
  const unary = (): Node => { if (isOp('-')) { p++; return { k: 'neg', a: unary() }; } if (isOp('+')) { p++; return unary(); } return atom(); };
  const atom = (): Node => {
    const t = peek(); if (!t) throw new FormulaError('The formula ends too early');
    if (t.t === 'num') { p++; let v = Number(t.v); if (!Number.isFinite(v)) throw new FormulaError(`“${t.v}” is not a number`); if (isOp('%')) { p++; v /= 100; } return { k: 'num', v }; }
    if (t.t === 'id') {
      p++; const name = t.v.toLowerCase();
      if (isOp('(')) {
        if (!FUNCTIONS[name]) throw new FormulaError(`There is no function “${t.v}”. Use: ${Object.keys(FUNCTIONS).join(', ')}`);
        p++; const args: Node[] = [];
        if (!isOp(')')) { args.push(expr()); while (isOp(',')) { p++; args.push(expr()); } }
        expect(')');
        if (!args.length) throw new FormulaError(`${name}( ) needs something inside the brackets`);
        if (name === 'best' && (args.length < 2 || args[0].k !== 'num')) throw new FormulaError('best needs a number first, e.g. best(2, t1, t2, t3)');
        if ((name === 'round' || name === 'cap') && args.length > 2) throw new FormulaError(`${name} takes one or two things`);
        if (name === 'cap' && args.length !== 2) throw new FormulaError('cap needs a limit, e.g. cap(x, 100)');
        return { k: 'fn', name, args, at: t.at };
      }
      if (!known.has(name)) throw new FormulaError(`Unknown name “${t.v}”. ${names.length ? `The parts are: ${names.join(', ')}` : 'Add a part first'}`);
      return { k: 'var', name, at: t.at };
    }
    if (isOp('(')) { p++; const e = expr(); expect(')'); return e; }
    throw new FormulaError(`Unexpected “${t.v}” at character ${t.at + 1}`);
  };
  if (!ts.length) throw new FormulaError('The formula is empty');
  const n = expr();
  if (p < ts.length) throw new FormulaError(`Unexpected “${ts[p].v}” at character ${ts[p].at + 1}`);
  return n;
}

/** Works the formula out for one student. Values are the parts' % scores (null when empty). */
export function evaluate(n: Node, vars: Record<string, number | null>): number | null {
  const ev = (x: Node): number | null => {
    switch (x.k) {
      case 'num': return x.v;
      case 'var': { const v = vars[x.name]; return v === undefined ? null : v; }
      case 'neg': { const a = ev(x.a); return a === null ? null : -a; }
      case 'bin': {
        const a = ev(x.a); const b = ev(x.b); if (a === null || b === null) return null;
        if (x.op === '+') return a + b; if (x.op === '-') return a - b; if (x.op === '*') return a * b;
        return b === 0 ? null : a / b;
      }
      case 'fn': {
        if (x.name === 'round') { const a = ev(x.args[0]); const d = x.args[1] ? ev(x.args[1]) ?? 0 : 0; if (a === null) return null; const f = 10 ** Math.max(0, Math.min(4, Math.round(d))); return Math.round(a * f) / f; }
        if (x.name === 'cap') { const a = ev(x.args[0]); const b = ev(x.args[1]); return a === null ? null : b === null ? a : Math.min(a, b); }
        if (x.name === 'best') {
          const k = Math.max(1, Math.round((x.args[0] as { v: number }).v));
          const vs = x.args.slice(1).map(ev).filter((v): v is number => v !== null).sort((a, b) => b - a).slice(0, k);
          return vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : null;
        }
        const vs = x.args.map(ev).filter((v): v is number => v !== null);
        if (!vs.length) return null;
        if (x.name === 'min') return Math.min(...vs); if (x.name === 'max') return Math.max(...vs);
        if (x.name === 'sum') return vs.reduce((s, v) => s + v, 0);
        return vs.reduce((s, v) => s + v, 0) / vs.length; // avg
      }
    }
  };
  const r = ev(n);
  return r === null || !Number.isFinite(r) ? null : r;
}

/** The weighted formula made from the parts' weights, e.g. "mid*0.3 + final*0.7". */
export function weightedFormula(parts: { key: string; weight: number }[]) {
  const w = parts.filter((p) => p.weight > 0); const total = w.reduce((s, p) => s + p.weight, 0);
  if (!w.length || !total) return '';
  return w.map((p) => `${p.key}*${Math.round((p.weight / total) * 10000) / 10000}`).join(' + ');
}
