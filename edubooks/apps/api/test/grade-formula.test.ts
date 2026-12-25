import { evaluate, FormulaError, parseFormula, weightedFormula } from '../src/grading/formula';
import { bandOf, BUILTIN, cleanBands } from '../src/grading/scales';

const run = (f: string, v: Record<string, number | null>) => evaluate(parseFormula(f, Object.keys(v)), v);

describe('result formulas', () => {
  it('works out weights, brackets, percentages and functions', () => {
    expect(run('mid*0.3 + final*0.7', { mid: 60, final: 80 })).toBeCloseTo(74);
    expect(run('(mid + final) / 2', { mid: 60, final: 80 })).toBe(70);
    expect(run('mid*30% + final*70%', { mid: 60, final: 80 })).toBeCloseTo(74);
    expect(run('max(t1, t2)*0.4 + final*0.6', { t1: 50, t2: 70, final: 90 })).toBeCloseTo(82);
    expect(run('best(2, t1, t2, t3)', { t1: 50, t2: 70, t3: 90 })).toBe(80);
    expect(run('round(avg(a, b), 1)', { a: 33.33, b: 50 })).toBe(41.7);
    expect(run('cap(hw + 10, 100)', { hw: 95 })).toBe(100);
    expect(run('Mid × 0.5 + Final ÷ 2', { mid: 60, final: 80 })).toBe(70); // names are not case-sensitive; × and ÷ work
  });

  it('treats a part with no score as empty: arithmetic is empty, functions skip it', () => {
    expect(run('mid*0.3 + final*0.7', { mid: null, final: 80 })).toBeNull();
    expect(run('avg(mid, final)', { mid: null, final: 80 })).toBe(80);
    expect(run('max(a, b)', { a: null, b: null })).toBeNull();
    expect(run('a / b', { a: 10, b: 0 })).toBeNull();
  });

  it('explains mistakes in plain words and never runs code', () => {
    const bad = (f: string, names = ['mid', 'final']) => { try { parseFormula(f, names); return ''; } catch (e) { expect(e).toBeInstanceOf(FormulaError); return (e as Error).message; } };
    expect(bad('mid + exam')).toMatch(/Unknown name “exam”.*mid, final/);
    expect(bad('mid +')).toMatch(/ends too early/);
    expect(bad('(mid + final')).toMatch(/Expected “\)”/);
    expect(bad('sqrt(mid)')).toMatch(/no function “sqrt”/);
    expect(bad('process.exit(1)')).toMatch(/Unknown name|cannot be used/);
    expect(bad('mid; final')).toMatch(/cannot be used/);
    expect(bad('best(t1, t2)', ['t1', 't2'])).toMatch(/best needs a number first/);
    expect(bad('')).toMatch(/empty/);
  });

  it('makes the weighted formula from weights', () => {
    expect(weightedFormula([{ key: 'mid', weight: 30 }, { key: 'final', weight: 70 }, { key: 'x', weight: 0 }])).toBe('mid*0.3 + final*0.7');
    expect(weightedFormula([{ key: 'a', weight: 1 }, { key: 'b', weight: 2 }])).toBe('a*0.3333 + b*0.6667');
  });

  it('checks grading bands and finds the grade', () => {
    const b = cleanBands([{ min: 0, grade: 'F', label: 'Fail' }, { min: 85, grade: 'A+', label: 'Top', points: 4 }, { min: 50, grade: 'C', label: '' }]);
    expect(b.map((x) => x.grade)).toEqual(['A+', 'C', 'F']);
    expect(bandOf(b, 85)?.grade).toBe('A+'); expect(bandOf(b, 84.9)?.grade).toBe('C'); expect(bandOf(b, 3)?.grade).toBe('F'); expect(bandOf(b, null)).toBeNull();
    expect(() => cleanBands([{ min: 50, grade: 'P', label: '' }, { min: 10, grade: 'F', label: '' }])).toThrow(/start at 0%/);
    expect(() => cleanBands([{ min: 0, grade: 'P', label: '' }, { min: 0, grade: 'F', label: '' }])).toThrow(/same %/);
    expect(bandOf(BUILTIN.bands, 90)?.grade).toBe('A*');
  });
});
