'use client';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BookOpen, Calculator, Compass, Lightbulb, ListChecks, Play, Sigma } from 'lucide-react';
import { api } from '@/lib/api';
import { evaluate, FormulaError, FUNCTIONS, parseFormula } from '@/lib/formula';
import type { Band } from '@/lib/grading';
import { startTour } from '@/components/tour';
import { Button, Card, Input, cn } from '@/components/ui';

/** A ready-made formula: what it is for, its parts and the formula. "Use it" opens a new result formula with these parts. */
export interface Recipe { id: string; title: string; when: string; parts: { key: string; label: string; kind: 'EXAMS' | 'WORK' | 'ATTENDANCE'; weight?: number }[]; expression: string; sample: Record<string, number | null> }

export const RECIPES: Recipe[] = [
  { id: 'weights', title: 'Mid-term 30% + final 70%', when: 'The most common: each exam counts a fixed share.', expression: '',
    parts: [{ key: 'mid', label: 'Mid-term exam', kind: 'EXAMS', weight: 30 }, { key: 'final', label: 'Final exam', kind: 'EXAMS', weight: 70 }], sample: { mid: 60, final: 80 } },
  { id: 'better-mid', title: 'The better of two mid-terms', when: 'Two mid-terms; only the better one counts (40%), the final counts 60%.', expression: 'max(mid1, mid2)*0.4 + final*0.6',
    parts: [{ key: 'mid1', label: 'Mid-term 1', kind: 'EXAMS' }, { key: 'mid2', label: 'Mid-term 2', kind: 'EXAMS' }, { key: 'final', label: 'Final exam', kind: 'EXAMS' }], sample: { mid1: 55, mid2: 75, final: 80 } },
  { id: 'drop-lowest', title: 'Drop the lowest test', when: 'Three class tests; the best two count half, the final the other half.', expression: 'best(2, t1, t2, t3)*0.5 + final*0.5',
    parts: [{ key: 't1', label: 'Test 1', kind: 'EXAMS' }, { key: 't2', label: 'Test 2', kind: 'EXAMS' }, { key: 't3', label: 'Test 3', kind: 'EXAMS' }, { key: 'final', label: 'Final exam', kind: 'EXAMS' }], sample: { t1: 40, t2: 70, t3: 90, final: 76 } },
  { id: 'continuous', title: 'Exams, homework and attendance', when: 'Final 60%, homework and tests 30%, attendance 10%.', expression: '',
    parts: [{ key: 'final', label: 'Final exam', kind: 'EXAMS', weight: 60 }, { key: 'hw', label: 'Homework and tests', kind: 'WORK', weight: 30 }, { key: 'att', label: 'Attendance', kind: 'ATTENDANCE', weight: 10 }], sample: { final: 70, hw: 85, att: 95 } },
  { id: 'bonus', title: 'Homework as a bonus (not above 100)', when: 'The exam is the result; good homework adds up to 10 more marks.', expression: 'cap(exam + hw*0.1, 100)',
    parts: [{ key: 'exam', label: 'Exam', kind: 'EXAMS' }, { key: 'hw', label: 'Homework', kind: 'WORK' }], sample: { exam: 88, hw: 90 } },
  { id: 'double-final', title: 'The final counts twice', when: 'Two tests and a final; the final counts as two tests.', expression: '(t1 + t2 + final*2) / 4',
    parts: [{ key: 't1', label: 'Test 1', kind: 'EXAMS' }, { key: 't2', label: 'Test 2', kind: 'EXAMS' }, { key: 'final', label: 'Final exam', kind: 'EXAMS' }], sample: { t1: 60, t2: 70, final: 80 } },
];

const STEPS_SCALE = [
  ['Open “Grading systems”', 'You see the standard grades (A* to E) and any the school has made.'],
  ['Press “New grading system”', 'Start from a ready-made one (A+ to F with GPA, Distinction / Merit / Pass, 9 to 1, Stars …) and change it.'],
  ['Write each grade', 'For each grade: the % it starts from, the grade (A+, 1, Merit …), a description and, if you like, points (for example GPA 4.0). The lowest grade starts at 0%.'],
  ['Set the pass mark and save', 'Use “Try a score” to check. School admins tick “For the whole school” and press “Make it the school default”.'],
];
const STEPS_FORMULA = [
  ['Make the exams first', 'On the Exams page: a question paper, or “Marks only” for a school exam on paper. Enter the marks (or upload the Excel marks sheet).'],
  ['Open “Result formulas” and choose the class', 'Press “New result formula”. Give it a name (for example “Final term result”) and the term.'],
  ['Add the parts', 'Each part is one score in %: one or more exams, marked homework / quizzes / tests, or attendance. Give each part a short name for the formula (mid, final, hw).'],
  ['Choose how they add up', '“By the weights”: give each part a % (30 and 70). Or “My own formula”: write it, for example max(mid1, mid2)*0.4 + final*0.6.'],
  ['Check the results on the right', 'Every student’s result appears as you type, with the grade, pass or not and position. A mistake is explained in red.'],
  ['Save, then publish', '“Publish to students and parents” shows the result in the student’s account and the parent portal, and on report cards. You can withdraw it again.'],
];
const FAQ: [string, string][] = [
  ['What is the % of a part with several exams?', 'Their marks are added up, out of their totals together. Maths 40/50 and Science 60/75 make 100/125 = 80%.'],
  ['A student was absent in an exam.', 'Normally that exam is left out of the student’s part. Tick “An absent student gets 0 for that exam” to count it as 0.'],
  ['A part has no marks yet.', 'Then the result waits and shows “Incomplete” (min, max, avg and best simply skip it). Tick “A part with no marks counts as 0” to count it as 0 instead.'],
  ['My weights do not add up to 100.', 'That is fine: they are scaled. 1, 1 and 2 means 25%, 25% and 50%.'],
  ['Can the result go above 100%?', 'No. Results are kept between 0 and 100. Use cap( ) to make it clear, for example cap(exam + bonus, 100).'],
  ['Which grading system is used?', 'The one you choose on the formula; otherwise the school default. For one exam, choose it on the exam’s Results tab.'],
  ['Who sees the results?', 'Only teachers, until you publish. Then the student (My results), the parents (parent portal) and the report cards.'],
  ['I changed marks after publishing.', 'The published result is worked out again from the latest marks, so students always see the up-to-date result.'],
];

const SHADES = ['bg-emerald-500', 'bg-emerald-400', 'bg-lime-400', 'bg-amber-300', 'bg-orange-300', 'bg-rose-300', 'bg-rose-400', 'bg-slate-300', 'bg-slate-400'];

/** How grades and result formulas work, with things to try. */
export function GradingGuide({ onUse, onOpen }: { onUse: (r: Recipe) => void; onOpen: (tab: 'scales' | 'formulas') => void }) {
  const scales = useQuery({ queryKey: ['gradeScales'], queryFn: () => api.get<any>('/grading/scales') });
  const def = scales.data ? (scales.data.scales.find((s: any) => s.id === scales.data.defaultId) ?? scales.data.builtin) : null;
  const bands: Band[] = def?.bands ?? [];
  const tour = () => startTour([
    { sel: '[data-tour="grading-tabs"]', title: 'Grading has three parts', text: 'This guide, your grading systems, and the result formulas of your classes.' },
    { sel: '[data-tour="tab-scales"]', title: 'Grading systems', text: 'Which grade a % gets (A+ from 90% …), with points and a pass mark. The school chooses its default; teachers can make their own.' },
    { sel: '[data-tour="tab-formulas"]', title: 'Result formulas', text: 'Make a term result from exams, homework and attendance: with weights, or with your own formula.' },
    { sel: '[data-tour="guide-grades"]', title: 'Try it', text: 'Move the slider to see which grade a score gets in your school.' },
    { sel: '[data-tour="guide-try"]', title: 'Practise a formula', text: 'Change the numbers or the formula and see the result at once. Nothing is saved here.' },
    { sel: '[data-tour="guide-recipes"]', title: 'Ready-made formulas', text: 'Pick one that fits your school and press “Use it” — the parts are filled in for you; then choose the exams.' },
  ]);
  return (
    <div className="space-y-6">
      <Card className="flex flex-wrap items-center gap-4 bg-gradient-to-r from-brand-50 to-white p-5">
        <div className="grid size-12 place-items-center rounded-2xl bg-brand-600 text-white"><BookOpen className="size-6" /></div>
        <div className="min-w-0 flex-1"><h2 className="text-lg font-semibold text-slate-900">How grading works</h2>
          <p className="text-sm text-slate-600">Every score becomes a <b>%</b>. A <b>result formula</b> puts several %s together into one result. The <b>grading system</b> turns that % into a grade.</p></div>
        <Button variant="secondary" onClick={tour}><Compass className="size-4" />Take the tour</Button>
      </Card>

      <Flow bands={bands} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4 p-5" data-tour="guide-grades">
          <H icon={<ListChecks className="size-5" />} title="1. Grades: from % to a grade" />
          <p className="text-sm text-slate-600">A grading system is a list of grades, each starting at a %. A score gets the highest grade it reaches. {def ? <>Your school uses <b>{def.name}</b> (pass mark {def.passPercent}%).</> : null}</p>
          {bands.length > 0 && <GradeSlider bands={bands} pass={def.passPercent} />}
          <ol className="space-y-2 text-sm">{STEPS_SCALE.map(([t, s], i) => <Step key={t} n={i + 1} title={t} text={s} />)}</ol>
          <Button size="sm" variant="secondary" onClick={() => onOpen('scales')}>Open grading systems<ArrowRight className="size-4" /></Button>
        </Card>

        <Card className="space-y-4 p-5">
          <H icon={<Calculator className="size-5" />} title="2. A result from several scores" />
          <Worked bands={bands} />
          <ol className="space-y-2 text-sm">{STEPS_FORMULA.map(([t, s], i) => <Step key={t} n={i + 1} title={t} text={s} />)}</ol>
          <Button size="sm" variant="secondary" onClick={() => onOpen('formulas')}>Open result formulas<ArrowRight className="size-4" /></Button>
        </Card>
      </div>

      <Card className="space-y-4 p-5" data-tour="guide-try">
        <H icon={<Sigma className="size-5" />} title="3. Writing your own formula" />
        <p className="text-sm text-slate-600">In “My own formula”, each part’s name stands for that part’s % (0–100). Use them like a calculator:</p>
        <CheatSheet />
        <Practice bands={bands} />
      </Card>

      <Card className="space-y-4 p-5" data-tour="guide-recipes">
        <H icon={<Lightbulb className="size-5" />} title="4. Ready-made formulas" />
        <p className="text-sm text-slate-600">Press <b>Use it</b> to start a new result formula with these parts, then choose the exams for each part.</p>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{RECIPES.map((r) => <RecipeCard key={r.id} r={r} bands={bands} onUse={() => onUse(r)} />)}</div>
      </Card>

      <Card className="space-y-3 p-5">
        <H icon={<BookOpen className="size-5" />} title="Questions teachers ask" />
        <div className="grid gap-2 md:grid-cols-2">{FAQ.map(([q, a]) => (
          <details key={q} className="rounded-lg border border-slate-200 p-3 text-sm open:bg-slate-50"><summary className="cursor-pointer font-medium text-slate-900">{q}</summary><p className="mt-2 text-slate-600">{a}</p></details>))}</div>
      </Card>
    </div>
  );
}

const H = ({ icon, title }: { icon: React.ReactNode; title: string }) => <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900"><span className="text-brand-600">{icon}</span>{title}</h3>;
const Step = ({ n, title, text }: { n: number; title: string; text: string }) => (
  <li className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-800">{n}</span><span><b className="text-slate-900">{title}.</b> <span className="text-slate-600">{text}</span></span></li>);

/** scores → parts in % → formula → result % → grade */
function Flow({ bands }: { bands: Band[] }) {
  const g = gradeOf(bands, 81.1);
  const box = 'rounded-xl border border-slate-200 bg-white px-3 py-2 text-center text-sm shadow-sm';
  const items: [string, string][] = [['Marks', 'Exams 36/50, 68/80\nHomework, attendance'], ['Parts in %', 'mid 72% · final 85%'], ['Formula', 'mid*0.3 + final*0.7'], ['Result', '81.1%'], ['Grade', g ? `${g.grade}${g.label ? ` · ${g.label}` : ''}` : 'A']];
  return (
    <div className="flex flex-wrap items-center gap-2">{items.map(([t, s], i) => (
      <div key={t} className="flex items-center gap-2"><div className={box}><div className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t}</div><div className="whitespace-pre-line text-slate-700">{s}</div></div>
        {i < items.length - 1 && <ArrowRight className="size-4 text-slate-400" />}</div>))}</div>
  );
}

const gradeOf = (bands: Band[], p: number | null) => (p === null ? null : bands.find((b) => p >= b.min) ?? bands[bands.length - 1] ?? null);

function GradeSlider({ bands, pass }: { bands: Band[]; pass: number }) {
  const [p, setP] = useState(75); const g = gradeOf(bands, p);
  const asc = [...bands].sort((a, b) => a.min - b.min);
  return (
    <div className="space-y-2">
      <div className="flex h-8 overflow-hidden rounded-lg ring-1 ring-slate-200">{asc.map((b, i) => { const to = asc[i + 1]?.min ?? 100; const shade = SHADES[Math.min(SHADES.length - 1, asc.length - 1 - i)]; return (
        <div key={b.min} title={`${b.grade}: ${b.min}%${asc[i + 1] ? `–${to}%` : '+'}`} style={{ width: `${Math.max(4, to - b.min + (asc[i + 1] ? 0 : 0.0001))}%` }}
          className={cn('grid place-items-center text-xs font-bold text-slate-900', shade, g === b && 'ring-2 ring-inset ring-slate-900')}>{b.grade}</div>); })}</div>
      <input aria-label="A score in %" type="range" min={0} max={100} value={p} onChange={(e) => setP(Number(e.target.value))} className="w-full accent-brand-600" />
      <p className="text-sm"><b className="text-2xl text-slate-900">{p}%</b> → grade <b className="text-2xl text-brand-700">{g?.grade}</b>{g?.label ? ` (${g.label})` : ''}{g?.points !== null && g?.points !== undefined ? ` · ${g.points} points` : ''} · {p >= pass ? <span className="text-emerald-700">passed</span> : <span className="text-red-600">not passed</span>}</p>
    </div>
  );
}

/** The worked example, step by step. */
function Worked({ bands }: { bands: Band[] }) {
  const g = gradeOf(bands, 81.1);
  return (
    <div className="rounded-lg bg-slate-50 p-3 text-sm">
      <div className="mb-1 font-semibold text-slate-900">Example: Final term result = 30% mid-term + 70% final</div>
      <table className="w-full"><tbody className="[&_td]:py-0.5">
        <tr><td className="text-slate-600">Mid-term exam</td><td>36 out of 50</td><td>→ 36 ÷ 50 = <b>72%</b></td></tr>
        <tr><td className="text-slate-600">Final exam</td><td>68 out of 80</td><td>→ 68 ÷ 80 = <b>85%</b></td></tr>
        <tr><td className="text-slate-600">Formula</td><td colSpan={2}><code>mid*0.3 + final*0.7</code> = 72 × 0.3 + 85 × 0.7 = 21.6 + 59.5 = <b>81.1%</b></td></tr>
        <tr><td className="text-slate-600">Grade</td><td colSpan={2}>81.1% → <b>{g?.grade ?? 'A'}</b>{g?.label ? ` (${g.label})` : ''}</td></tr>
      </tbody></table>
      <p className="mt-1 text-xs text-slate-500">With weights you do not write the formula: giving the parts 30 and 70 makes exactly this formula for you.</p>
    </div>
  );
}

function CheatSheet() {
  const rows: [string, string, string][] = [
    ['+  −', 'add, take away', 'mid + final'],
    ['×  or  *', 'times (a weight)', 'final*0.7  ·  final*70%'],
    ['÷  or  /', 'divide', '(t1 + t2) / 2'],
    ['( )', 'do this first', '(t1 + t2 + final*2) / 4'],
    ...Object.entries(FUNCTIONS).map(([k, v]) => [`${k}( )`, v.split(', e.g.')[0], v.includes('e.g.') ? v.split('e.g. ')[1] : `${k}(t1, t2)`] as [string, string, string]),
  ];
  return (
    <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs text-slate-500"><tr><th className="pb-1">Write</th><th className="pb-1">Means</th><th className="pb-1">Example</th></tr></thead>
      <tbody className="divide-y divide-slate-100">{rows.map(([a, b, c]) => <tr key={a}><td className="py-1 pe-3 font-mono font-semibold text-brand-800">{a}</td><td className="py-1 pe-3 text-slate-700">{b}</td><td className="py-1 font-mono text-xs text-slate-600">{c}</td></tr>)}</tbody></table></div>
  );
}

/** Try any formula with sample scores; nothing is saved. */
function Practice({ bands, initial, ideas }: { bands: Band[]; initial?: { vars: Record<string, string>; expr: string }; ideas?: string[] }) {
  const [vars, setVars] = useState<Record<string, string>>(initial?.vars ?? { mid1: '55', mid2: '75', final: '80', hw: '90', att: '' });
  const [expr, setExpr] = useState(initial?.expr ?? 'max(mid1, mid2)*0.4 + final*0.6');
  const names = Object.keys(vars);
  const res = useMemo(() => {
    try {
      const v = Object.fromEntries(names.map((k) => [k, vars[k].trim() === '' ? null : Number(vars[k])]));
      const r = evaluate(parseFormula(expr, names), v);
      return { value: r === null ? null : Math.round(Math.min(100, Math.max(0, r)) * 10) / 10, raw: r };
    } catch (e) { return { error: e instanceof FormulaError ? e.message : String(e) }; }
  }, [vars, expr]); // eslint-disable-line react-hooks/exhaustive-deps
  const g = 'value' in res ? gradeOf(bands, res.value ?? null) : null;
  return (
    <div className="rounded-xl border border-brand-200 bg-brand-50/40 p-4">
      <div className="mb-2 flex items-center gap-2 font-semibold text-slate-900"><Play className="size-4 text-brand-600" />Try it — change the scores or the formula</div>
      <div className="flex flex-wrap gap-2">{names.map((k) => (
        <label key={k} className="flex items-center gap-1.5 rounded-lg bg-white px-2 py-1 text-sm ring-1 ring-slate-200"><span className="font-mono font-semibold text-brand-800">{k}</span>
          <Input aria-label={`Score of ${k}`} inputMode="decimal" className="h-8 w-16 text-center" value={vars[k]} placeholder="none" onChange={(e) => setVars({ ...vars, [k]: e.target.value })} />%</label>))}</div>
      <Input aria-label="Practice formula" className="mt-3 font-mono" value={expr} onChange={(e) => setExpr(e.target.value)} />
      <div className="mt-2 text-sm">{'error' in res ? <span className="text-red-700">{res.error}</span>
        : res.value === null ? <span className="text-amber-700">Incomplete — a part used in + − × ÷ has no score. (Empty a box to see this.)</span>
          : <span>Result <b className="text-xl text-slate-900">{res.value}%</b>{g ? <> → grade <b className="text-xl text-brand-700">{g.grade}</b>{g.label ? ` (${g.label})` : ''}</> : null}
            {res.raw !== null && res.raw !== undefined && (res.raw > 100 || res.raw < 0) ? <span className="text-xs text-slate-500"> (worked out {Math.round(res.raw * 10) / 10}, kept between 0 and 100)</span> : null}</span>}</div>
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs"><span className="text-slate-500">Try:</span>{(ideas ?? ['(mid1 + mid2) / 2', 'avg(mid1, mid2)*0.4 + final*0.6', 'best(2, mid1, mid2, final)', 'cap(final + hw*0.1, 100)', 'final*0.6 + hw*0.3 + att*0.1', 'avg(final, att)']).map((f) => (
        <button key={f} type="button" onClick={() => setExpr(f)} className="rounded bg-white px-2 py-0.5 font-mono ring-1 ring-slate-200 hover:ring-brand-400">{f}</button>))}</div>
    </div>
  );
}

function RecipeCard({ r, bands, onUse }: { r: Recipe; bands: Band[]; onUse: () => void }) {
  const expr = r.expression || r.parts.filter((p) => p.weight).map((p) => `${p.key}*${(p.weight ?? 0) / 100}`).join(' + ');
  let out: number | null = null; try { out = evaluate(parseFormula(expr, r.parts.map((p) => p.key)), r.sample); } catch { /* shown as — */ }
  const g = gradeOf(bands, out === null ? null : Math.round(out * 10) / 10);
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-4">
      <b className="text-slate-900">{r.title}</b>
      <p className="text-sm text-slate-600">{r.when}</p>
      <div className="text-xs text-slate-500">Parts: {r.parts.map((p) => <span key={p.key} className="me-1 inline-block rounded bg-slate-100 px-1.5 py-0.5"><span className="font-mono text-brand-800">{p.key}</span> {p.label}{p.weight ? ` · ${p.weight}%` : ''}</span>)}</div>
      <code className="rounded bg-slate-50 px-2 py-1 text-xs">{expr}</code>
      <p className="text-xs text-slate-600">For example {r.parts.map((p) => `${p.key} ${r.sample[p.key]}%`).join(', ')} → <b>{out === null ? '—' : `${Math.round(out * 10) / 10}%`}</b>{g ? <> · grade <b>{g.grade}</b></> : null}</p>
      <span className="flex-1" />
      <Button size="sm" variant="secondary" onClick={onUse}>Use it<ArrowRight className="size-4" /></Button>
    </div>
  );
}

/** The cheat sheet and practice box in a dialog, for the formula editor. */
export function FormulaHelp({ names, initialExpr }: { names: string[]; initialExpr?: string }) {
  const scales = useQuery({ queryKey: ['gradeScales'], queryFn: () => api.get<any>('/grading/scales') });
  const def = scales.data ? (scales.data.scales.find((s: any) => s.id === scales.data.defaultId) ?? scales.data.builtin) : null;
  const keys = names.length ? names : ['mid', 'final'];
  const vars = Object.fromEntries(keys.map((k, i) => [k, String([70, 85, 90, 60, 75][i % 5])]));
  const [a, b = a] = keys; const last = keys[keys.length - 1];
  const ideas = [...new Set([`(${keys.join(' + ')}) / ${keys.length}`, `avg(${keys.join(', ')})`, `max(${a}, ${b})`, keys.length > 2 ? `best(${keys.length - 1}, ${keys.join(', ')})` : `min(${a}, ${b})`, `cap(${last} + ${a}*0.1, 100)`, `round(${a}*0.4 + ${last}*0.6)`])];
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Each name is that part’s % (0–100). The result is kept between 0 and 100 and gets a grade from the grading system.</p>
      <CheatSheet />
      <Practice bands={def?.bands ?? []} initial={{ vars, expr: initialExpr || (keys.length > 1 ? `${a}*0.3 + ${b}*0.7` : a) }} ideas={ideas} />
    </div>
  );
}
