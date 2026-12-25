import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { computeResults } from './compute';
import { scalesById } from './scales';

/** Published formula results of one student (pupil and parent views). */
export async function formulaResultsFor(db: DbService, studentId: string) {
  const fs = (await db.q.execute(sql`SELECT f.*, c.name AS class_name FROM grade_formulas f JOIN enrolments en ON en.class_id = f.class_id AND en.student_id = ${studentId}
    JOIN classes c ON c.id = f.class_id WHERE f.status = 'PUBLISHED' ORDER BY f.published_at DESC LIMIT 20`)).rows as any[];
  if (!fs.length) return [];
  const scaleOf = await scalesById(db, fs.map((f) => f.scale_id));
  const out = [];
  for (const f of fs) {
    try {
      const [r] = await computeResults(db, { classId: f.class_id, parts: f.parts, expression: f.expression, options: f.options }, scaleOf(f.scale_id), studentId);
      if (r) out.push({ id: f.id, name: f.name, term: f.term, className: f.class_name, parts: (f.parts as any[]).map((p) => ({ label: p.label, percent: r.values[p.key] ?? null })),
        percent: r.percent, grade: r.grade, label: r.label, points: r.points, result: r.result });
    } catch { /* a formula that no longer works is left out */ }
  }
  return out;
}
