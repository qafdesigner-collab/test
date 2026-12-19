import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { bandOf, scalesById } from '../grading/scales';

/** Out of how many marks an exam is: the questions on its paper, or the total typed in for a "marks only" exam. */
export const examTotal = (alias = 'e') =>
  sql.raw(`(CASE WHEN ${alias}.mode = 'MARKS' THEN coalesce(${alias}.total_marks, 0) ELSE (SELECT coalesce(sum(i.marks), 0) FROM exam_items i WHERE i.exam_id = ${alias}.id) END)::float`);

/** Published exam results of one student (report cards, pupil and parent views). */
export async function examResultsFor(db: DbService, studentId: string) {
  const rows = (await db.q.execute(sql`SELECT e.id, e.title, e.term, e.exam_date AS "examDate", s.name AS subject, m.marks::float AS marks, m.absent, m.remarks,
      ${examTotal('e')} AS total, e.scale_id
    FROM exam_marks m JOIN exams e ON e.id = m.exam_id AND e.status = 'PUBLISHED' LEFT JOIN subjects s ON s.id = e.subject_id
    WHERE m.student_id = ${studentId} ORDER BY e.exam_date DESC NULLS LAST, e.title`)).rows as any[];
  if (!rows.length) return rows;
  const scaleOf = await scalesById(db, rows.map((r) => r.scale_id));
  return rows.map(({ scale_id, ...r }) => {
    const pct = r.absent || r.marks === null || !r.total ? null : Math.round((r.marks / r.total) * 1000) / 10;
    const b = bandOf(scaleOf(scale_id).bands, pct);
    return { ...r, percent: pct, grade: b?.grade ?? null, gradeLabel: b?.label ?? null };
  });
}
