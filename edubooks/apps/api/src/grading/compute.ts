import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { examTotal } from '../exams/results';
import { evaluate, parseFormula, weightedFormula } from './formula';
import { bandOf, type Scale } from './scales';

/**
 * A part of a result formula, named by `key` in the formula:
 *  EXAMS — the % of one or more exams together (marks added up, out of their totals)
 *  WORK — the % of marked homework, quizzes and tests of the class (choose which kinds)
 *  ATTENDANCE — the % of days present (or late) in the class
 */
export interface Part { key: string; label: string; kind: 'EXAMS' | 'WORK' | 'ATTENDANCE'; examIds?: string[]; kinds?: string[]; weight?: number }
export interface FormulaDef { classId: string; parts: Part[]; expression: string; options?: { absentAsZero?: boolean; emptyAsZero?: boolean } }

const arr = (ids: string[]) => `{${ids.join(',') || '00000000-0000-0000-0000-000000000000'}}`;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** The expression actually used: the teacher's own, or the weighted one made from the parts' weights. */
export const expressionOf = (f: Pick<FormulaDef, 'parts' | 'expression'>) => f.expression.trim() || weightedFormula(f.parts.map((p) => ({ key: p.key, weight: Number(p.weight) || 0 })));

/** Each student's part scores, the formula's result, grade and position. `only` limits it to one student. */
export async function computeResults(db: DbService, f: FormulaDef, scale: Scale, only?: string) {
  const rows = async (s: ReturnType<typeof sql>) => (await db.q.execute(s)).rows as any[];
  const ast = parseFormula(expressionOf(f), f.parts.map((p) => p.key));
  const students = await rows(sql`SELECT u.id, u.display_name AS "displayName", u.username FROM enrolments en JOIN users u ON u.id = en.student_id
    WHERE en.class_id = ${f.classId} AND u.status = 'ACTIVE' AND ${only ? sql`u.id = ${only}` : sql`true`} ORDER BY u.display_name`);
  const ids = arr(students.map((s) => s.id));
  const values: Record<string, Record<string, number | null>> = Object.fromEntries(students.map((s) => [s.id, {}]));
  const absentZero = !!f.options?.absentAsZero;
  for (const p of f.parts) {
    const key = p.key.toLowerCase();
    const per = new Map<string, { got: number; of: number }>();
    if (p.kind === 'EXAMS' && p.examIds?.length) {
      const ms = await rows(sql`SELECT m.student_id, m.marks::float AS marks, m.absent, ${examTotal('e')} AS total
        FROM exam_marks m JOIN exams e ON e.id = m.exam_id WHERE e.class_id = ${f.classId} AND e.id = ANY(${arr(p.examIds)}::uuid[]) AND m.student_id = ANY(${ids}::uuid[])`);
      for (const m of ms) {
        if (!m.total || (m.marks === null && !(m.absent && absentZero))) continue;
        const x = per.get(m.student_id) ?? { got: 0, of: 0 }; x.got += m.absent ? 0 : m.marks; x.of += m.total; per.set(m.student_id, x);
      }
    } else if (p.kind === 'WORK') {
      const kinds = p.kinds?.length ? p.kinds : ['HOMEWORK', 'QUIZ', 'TEST'];
      const ss = await rows(sql`SELECT s.student_id, s.score, s.max_score FROM submissions s JOIN assessments a ON a.id = s.assessment_id
        WHERE a.class_id = ${f.classId} AND a.kind::text = ANY(${`{${kinds.join(',')}}`}::text[]) AND s.score IS NOT NULL AND s.max_score > 0 AND s.student_id = ANY(${ids}::uuid[])`);
      for (const s of ss) { const x = per.get(s.student_id) ?? { got: 0, of: 0 }; x.got += s.score; x.of += s.max_score; per.set(s.student_id, x); }
    } else if (p.kind === 'ATTENDANCE' && (await rows(sql`SELECT to_regclass('attendance') IS NOT NULL AS ok`))[0].ok) {
      const as = await rows(sql`SELECT student_id, count(*) FILTER (WHERE status IN ('PRESENT', 'LATE'))::int AS got, count(*)::int AS of
        FROM attendance WHERE class_id = ${f.classId} AND student_id = ANY(${ids}::uuid[]) GROUP BY student_id`);
      for (const a of as) per.set(a.student_id, { got: a.got, of: a.of });
    }
    for (const s of students) { const x = per.get(s.id); values[s.id][key] = x && x.of ? r1((x.got / x.of) * 100) : f.options?.emptyAsZero ? 0 : null; }
  }
  const out = students.map((s) => {
    const raw = evaluate(ast, values[s.id]);
    const percent = raw === null ? null : r1(Math.min(100, Math.max(0, raw)));
    const band = bandOf(scale.bands, percent);
    return { ...s, values: values[s.id], percent, grade: band?.grade ?? null, label: band?.label ?? null, points: band?.points ?? null,
      result: percent === null ? 'INCOMPLETE' : percent >= scale.passPercent ? 'PASS' : 'FAIL', rank: null as number | null };
  });
  const sorted = out.filter((r) => r.percent !== null).map((r) => r.percent!).sort((a, b) => b - a);
  for (const r of out) if (r.percent !== null) r.rank = sorted.indexOf(r.percent) + 1;
  return out;
}
