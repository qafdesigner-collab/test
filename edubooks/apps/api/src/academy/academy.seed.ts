import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { CURRICULUM, SeedCourse } from './curriculum';

type Exec = Pick<NodePgDatabase<any>, 'execute'>;
const rows = async (db: Exec, s: ReturnType<typeof sql>) => (await db.execute(s)).rows as any[];

/**
 * Installs the built-in courses that a publisher does not have yet. Safe to run any number of times:
 * a course is matched by its code, so nothing is duplicated and a course someone has edited is never overwritten.
 * Built-in courses a publisher removed (academy_settings.removed_codes) are skipped until they are restored.
 * Everything is installed as DRAFT for an academic admin to review.
 */
export async function installLibrary(db: Exec, publisherId: string, opts: { only?: string[] } = {}) {
  await db.execute(sql`INSERT INTO academy_settings (publisher_id) VALUES (${publisherId}) ON CONFLICT DO NOTHING`);
  const [st] = await rows(db, sql`SELECT removed_codes FROM academy_settings WHERE publisher_id = ${publisherId}`);
  const removed = new Set<string>((st?.removed_codes ?? []).map((c: string) => c.toUpperCase()));
  const have = new Set((await rows(db, sql`SELECT upper(code) AS code FROM academy_courses WHERE publisher_id = ${publisherId} AND school_id IS NULL`)).map((r) => r.code));
  const added: string[] = [];
  for (const [i, c] of CURRICULUM.entries()) {
    const code = c.code.toUpperCase();
    if (have.has(code) || (removed.has(code) && !opts.only?.includes(code)) || (opts.only && !opts.only.includes(code))) continue;
    await insertCourse(db, publisherId, c, i + 1);
    added.push(c.code);
  }
  return { added, total: CURRICULUM.length };
}

async function insertCourse(db: Exec, P: string, c: SeedCourse, sort: number) {
  const arr = (a: string[]) => `{${a.map((x) => `"${x.replace(/"/g, '')}"`).join(',')}}`;
  const [course] = await rows(db, sql`INSERT INTO academy_courses (publisher_id, built_in, code, title, description, level, difficulty, audience, roles, stages, goals, hours,
      outcomes, prerequisites, mandatory, status, color, icon, assignment, sort)
    VALUES (${P}, true, ${c.code}, ${c.title}, ${c.desc}, ${c.level}, ${c.difficulty}, ${c.audience}, ${arr(c.roles)}::text[], ${arr(c.stages)}::text[], ${arr(c.goals)}::text[], ${c.hours},
      ${JSON.stringify(c.outcomes)}::jsonb, ${JSON.stringify(c.prereq)}::jsonb, ${c.mandatory}, 'DRAFT', ${c.color}, ${c.icon}, ${JSON.stringify(c.assignment)}::jsonb, ${sort})
    ON CONFLICT DO NOTHING RETURNING id`);
  if (!course) return;
  for (const [mi, m] of c.modules.entries()) {
    const [mod] = await rows(db, sql`INSERT INTO academy_modules (publisher_id, course_id, sort, title, intro, objectives, case_study, activity, worksheet, journal, summary)
      VALUES (${P}, ${course.id}, ${mi + 1}, ${m.t}, ${m.intro}, ${JSON.stringify(m.obj)}::jsonb, ${m.cs}, ${m.act}, ${JSON.stringify(m.ws)}::jsonb, ${JSON.stringify(m.jq)}::jsonb, ${m.sum}) RETURNING id`);
    for (const [ti, t] of m.topics.entries()) {
      const minutes = Math.max(5, Math.min(60, Math.round((t.body.split(/\s+/).length + t.ex.split(/\s+/).length + t.str.join(' ').split(/\s+/).length) / 30) + 5));
      await db.execute(sql`INSERT INTO academy_lessons (publisher_id, course_id, module_id, sort, title, kind, body, example, strategies, minutes)
        VALUES (${P}, ${course.id}, ${mod.id}, ${ti + 1}, ${t.t}, 'TEXT', ${t.body}, ${t.ex}, ${JSON.stringify(t.str)}::jsonb, ${minutes})`);
    }
    for (const [qi, q] of m.q.entries()) await addQuestion(db, P, course.id, mod.id, qi + 1, q);
  }
  for (const [qi, q] of c.final.entries()) await addQuestion(db, P, course.id, null, qi + 1, q);
}

function addQuestion(db: Exec, P: string, courseId: string, moduleId: string | null, sort: number, q: SeedCourse['final'][number]) {
  return db.execute(sql`INSERT INTO academy_questions (publisher_id, course_id, module_id, sort, kind, prompt, options, answer, explanation, points)
    VALUES (${P}, ${courseId}, ${moduleId}, ${sort}, ${q.kind}, ${q.prompt}, ${JSON.stringify(q.options)}::jsonb, ${JSON.stringify(q.answer)}::jsonb, ${q.explanation}, ${q.points})`);
}
