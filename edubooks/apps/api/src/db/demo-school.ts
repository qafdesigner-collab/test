/* Fills one school with the newest sample content: a full class, attendance, a timetable, messages, exams with marks,
 * the school's grading system and term result, seating plans, book-page games with results, rewards, the Hall of Fame,
 * competitions and lesson plans. Used by "Load demo data" (Sunrise Grammar School (Demo)) and for the demo schools of the
 * sales team and the super admin (Admin → My demo school). Every part is added only when the school has none of it yet,
 * so it can run again after an update without making copies or touching what people made themselves.
 * Runs as the OWNER role (bypasses RLS). Sample content only — no real publisher content. */
import { createHash } from 'crypto';
import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as s from './schema';
import { config } from '../config';
import { hashPassword } from '../auth/password';
import { seal } from '../common/secret-box';
import { friendlyPassword } from '../common/creds';
import { addPlanToWeek } from '../classroom/week-sync';

type X = (q: ReturnType<typeof sql>) => Promise<{ rows: any[] }>;
type Box = { x: number; y: number; w: number; h: number };

/** The designation given to the sample children, so the demo logins list can leave them out. */
export const SAMPLE_CHILD = 'Sample child (demo)';

export interface SchoolFill {
  P: string; S: string; cls: string;
  u: { principal: string; teacher: string; students: string[]; parent?: string | null };
  /** Subject ids by name (English, Mathematics, Urdu, General Knowledge); missing ones are fine. */
  subj: Record<string, string>;
  /** The book used for lesson plans and the page games, when the school has one. */
  book?: { editionId: string; componentId: string; pages: number; farm: boolean } | null;
  /** The first announcement's text tells how to remove the samples. */
  removeHint: string;
  /** The Maths teacher's password: fixed in the publisher's demo data, a new one (shown in My demo school) elsewhere. */
  teacher2Password?: string;
}

const NAMES = ['Ayesha Khan', 'Bilal Ahmed', 'Chen Wei', 'Dua Fatima', 'Ethan Brown', 'Hamza Ali', 'Ibrahim Yusuf', 'Javeria Malik', 'Kiran Shah', 'Liam Smith',
  'Maryam Raza', 'Noah Patel', 'Omar Farooq', 'Priya Nair', 'Sara Iqbal', 'Usman Tariq', 'Zainab Hussain'];

/** Adds what is missing; returns the plain names of the parts it added. */
export async function fillSchool(x: X, f: SchoolFill): Promise<string[]> {
  const { P, S, cls } = f; const T = f.u.teacher; const added: string[] = [];
  const none = async (q: ReturnType<typeof sql>) => !(await x(q)).rows.length;
  const ay = (await x(sql`SELECT academic_year_id AS id FROM classes WHERE id = ${cls}`)).rows[0].id;

  // ---- a full class: 17 more children ----
  const enrolled = async () => (await x(sql`SELECT u.id, u.display_name AS name FROM enrolments e JOIN users u ON u.id = e.student_id
    WHERE e.class_id = ${cls} AND u.status = 'ACTIVE' ORDER BY u.display_name`)).rows as { id: string; name: string }[];
  if ((await enrolled()).length < 10) {
    const pw = await hashPassword(`Demo-${createHash('sha256').update(String(Math.random())).digest('hex').slice(0, 16)}`);
    for (const n of NAMES) {
      const username = n.toLowerCase().replace(/[^a-z]/g, '');
      if (!(await none(sql`SELECT 1 FROM users WHERE school_id = ${S} AND username = ${username}`))) continue;
      const row = (await x(sql`INSERT INTO users (publisher_id, school_id, username, display_name, password_hash, designation) VALUES (${P}, ${S}, ${username}, ${n}, ${pw}, ${SAMPLE_CHILD}) RETURNING id`)).rows[0];
      await x(sql`INSERT INTO user_roles (user_id, role, publisher_id, school_id) VALUES (${row.id}, 'STUDENT', ${P}, ${S})`);
      await x(sql`INSERT INTO enrolments (class_id, student_id, publisher_id, school_id, academic_year_id) VALUES (${cls}, ${row.id}, ${P}, ${S}, ${ay})`);
    }
    added.push('a full class of children');
  }
  const all = await enrolled();
  // the demo's own children first (student1, student2 …), then the sample children
  const st = [...f.u.students, ...all.map((k) => k.id).filter((id) => !f.u.students.includes(id))].slice(0, 3);
  const nameOf = async (id: string | null | undefined) => (id ? (await x(sql`SELECT display_name AS n FROM users WHERE id = ${id}`)).rows[0]?.n ?? '' : '');
  await x(sql`UPDATE classes SET class_teacher_id = ${T} WHERE id = ${cls} AND class_teacher_id IS NULL`);

  // ---- attendance: the last 5 school days ----
  if (await none(sql`SELECT 1 FROM attendance WHERE class_id = ${cls} LIMIT 1`)) {
    const days: string[] = []; for (let d = new Date(); days.length < 5; d = new Date(d.getTime() - 864e5)) if (![0, 6].includes(d.getDay())) days.push(d.toISOString().slice(0, 10));
    for (const [i, k] of all.entries()) for (const [j, day] of days.entries())
      await x(sql`INSERT INTO attendance (publisher_id, school_id, class_id, student_id, day, status, marked_by)
        VALUES (${P}, ${S}, ${cls}, ${k.id}, ${day}, ${(i * 3 + j) % 17 === 4 ? 'ABSENT' : (i + j) % 11 === 7 ? 'LATE' : 'PRESENT'}, ${T})`);
    added.push('attendance');
  }
  // ---- bell times and a weekly timetable ----
  const subj = ['English', 'Mathematics', 'Urdu', 'General Knowledge'].map((n) => f.subj[n] ?? null);
  if (await none(sql`SELECT 1 FROM timetable_periods WHERE school_id = ${S} LIMIT 1`)) {
    const bells = [['08:00', '08:40'], ['08:40', '09:20'], ['09:20', '09:40'], ['09:40', '10:20'], ['10:20', '11:00']];
    for (const [i, [a, b]] of bells.entries()) await x(sql`INSERT INTO timetable_periods (publisher_id, school_id, number, label, starts_at, ends_at, is_break) VALUES (${P}, ${S}, ${i + 1}, ${i === 2 ? 'Break' : ''}, ${a}, ${b}, ${i === 2})`);
    if (await none(sql`SELECT 1 FROM timetable_slots WHERE class_id = ${cls} LIMIT 1`))
      for (let d = 1; d <= 5; d++) for (const p of [1, 2, 4, 5]) await x(sql`INSERT INTO timetable_slots (publisher_id, school_id, class_id, weekday, period, subject_id, teacher_id, room)
        VALUES (${P}, ${S}, ${cls}, ${d}, ${p}, ${subj[(d + p) % 4]}, ${p === 1 ? T : null}, 'Room 1')`);
    added.push('timetable');
  }
  // ---- announcements, a live lesson and a parent conversation ----
  if (await none(sql`SELECT 1 FROM announcements WHERE school_id = ${S} LIMIT 1`)) {
    await x(sql`INSERT INTO announcements (publisher_id, school_id, class_id, author_id, title, body, audience, pinned) VALUES
      (${P}, ${S}, null, ${f.u.principal}, 'Welcome to the new term!', ${`This is sample data to try the system. ${f.removeHint}`}, 'BOTH', true),
      (${P}, ${S}, ${cls}, ${T}, 'Bring your reading book tomorrow', 'We will read pages 2 to 5 together.', 'BOTH', false)`);
    added.push('announcements');
  }
  if (await none(sql`SELECT 1 FROM live_sessions WHERE school_id = ${S} LIMIT 1`)) {
    await x(sql`INSERT INTO live_sessions (publisher_id, school_id, class_id, teacher_id, title, starts_at, duration_min, url, notes)
      VALUES (${P}, ${S}, ${cls}, ${T}, 'Phonics revision (demo)', date_trunc('day', now()) + interval '1 day 10 hours', 40, 'https://meet.google.com/demo-lesson', 'Demo link — it does not open a real meeting.')`);
    added.push('a live lesson');
  }
  if (f.u.parent && await none(sql`SELECT 1 FROM conversations WHERE school_id = ${S} LIMIT 1`)) {
    const child = (await x(sql`SELECT student_id AS id FROM parent_students WHERE parent_id = ${f.u.parent} LIMIT 1`)).rows[0]?.id ?? st[0];
    const conv = (await x(sql`INSERT INTO conversations (publisher_id, school_id, parent_id, staff_id, student_id) VALUES (${P}, ${S}, ${f.u.parent}, ${T}, ${child}) RETURNING id`)).rows[0];
    await x(sql`INSERT INTO messages (publisher_id, school_id, conversation_id, sender_id, body, created_at) VALUES
      (${P}, ${S}, ${conv.id}, ${f.u.parent}, 'Hello! How is my child doing with reading?', now() - interval '2 hours'),
      (${P}, ${S}, ${conv.id}, ${T}, 'Very well — and loves the picture books!', now() - interval '1 hour')`);
    added.push('a parent conversation');
  }
  // ---- skill ratings and an online test with published marks ----
  if (await none(sql`SELECT 1 FROM evaluations WHERE school_id = ${S} LIMIT 1`)) {
    for (const [skill, rating] of [['Reading', 4], ['Speaking', 5], ['Writing', 3]] as const)
      await x(sql`INSERT INTO evaluations (publisher_id, school_id, teacher_id, student_id, class_id, subject_id, term, skill, rating, remarks) VALUES (${P}, ${S}, ${T}, ${st[0]}, ${cls}, ${subj[0]}, 'Term 1', ${skill}, ${rating}, 'Good progress')`);
    added.push('skill ratings');
  }
  if (await none(sql`SELECT 1 FROM exams WHERE school_id = ${S} AND mode <> 'MARKS' LIMIT 1`)) {
    const exam = (await x(sql`INSERT INTO exams (publisher_id, school_id, class_id, subject_id, edition_id, created_by, title, term, exam_date, duration_min, status, results_published_at)
      VALUES (${P}, ${S}, ${cls}, ${subj[0]}, ${f.book?.editionId ?? null}, ${T}, 'Term 1 English test', 'Term 1', current_date - 3, 45, 'PUBLISHED', now()) RETURNING id`)).rows[0];
    const items: [string, string, unknown[], unknown[], number][] = [['MCQ', 'Which word starts with A?', ['Ball', 'Apple', 'Cat'], [1], 2], ['TRUE_FALSE', 'A cat says meow.', [], [true], 1],
      ['FILL_BLANK', 'D is for ___ (an animal that barks).', [], ['dog'], 2], ['LONG', 'Draw your family and write their names.', [], [], 5]];
    for (const [i, [type, prompt, options, answer, marks]] of items.entries())
      await x(sql`INSERT INTO exam_items (publisher_id, school_id, exam_id, section, position, type, prompt, options, answer, marks, lines) VALUES (${P}, ${S}, ${exam.id}, ${type === 'LONG' ? 'B' : 'A'}, ${i}, ${type}, ${prompt}, ${JSON.stringify(options)}::jsonb, ${JSON.stringify(answer)}::jsonb, ${marks}, ${type === 'LONG' ? 6 : 0})`);
    for (const [k, m] of [[0, 9], [1, 7.5], [2, null]] as const) if (st[k])
      await x(sql`INSERT INTO exam_marks (exam_id, student_id, publisher_id, school_id, marks, absent, entered_by) VALUES (${exam.id}, ${st[k]}, ${P}, ${S}, ${m}, ${m === null}, ${T})`);
    added.push('an online test');
  }
  // Ask Owl switched on
  await x(sql`INSERT INTO tutor_settings (school_id, publisher_id, enabled, daily_limit) VALUES (${S}, ${P}, true, 20) ON CONFLICT (school_id) DO NOTHING`);

  // ---- stickers and a note on homework, a drawing from the book ----
  const [hw] = (await x(sql`SELECT id FROM assessments WHERE class_id = ${cls} AND kind = 'HOMEWORK' ORDER BY created_at LIMIT 1`)).rows;
  if (hw && await none(sql`SELECT 1 FROM work_feedback WHERE school_id = ${S} AND target_kind = 'SUBMISSION' LIMIT 1`)) {
    const sub = (await x(sql`INSERT INTO submissions (publisher_id, school_id, assessment_id, student_id, answers, score, max_score, status, graded_at, graded_by, feedback)
      VALUES (${P}, ${S}, ${hw.id}, ${st[0]}, '[]'::jsonb, 4, 5, 'RETURNED', now() - interval '1 day', ${T}, 'Lovely work!') ON CONFLICT DO NOTHING RETURNING id`)).rows[0];
    if (sub) await x(sql`INSERT INTO work_feedback (publisher_id, school_id, student_id, teacher_id, target_kind, target_id, stickers, note)
      VALUES (${P}, ${S}, ${st[0]}, ${T}, 'SUBMISSION', ${sub.id}, '{GREAT,READING}'::text[], 'Super reading this week — keep it up!')`);
  }
  if (await none(sql`SELECT 1 FROM page_work WHERE school_id = ${S} AND kind = 'DRAW' LIMIT 1`)) {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const work = (await x(sql`INSERT INTO page_work (publisher_id, school_id, student_id, component_id, page, kind, image, stars, comment, commented_by, created_at)
      VALUES (${P}, ${S}, ${st[1] ?? st[0]}, ${f.book?.componentId ?? null}, 3, 'DRAW', ${png}, 3, 'Beautiful colours!', ${T}, now() - interval '2 days') RETURNING id`)).rows[0];
    await x(sql`INSERT INTO work_feedback (publisher_id, school_id, student_id, teacher_id, target_kind, target_id, stickers, note)
      VALUES (${P}, ${S}, ${st[1] ?? st[0]}, ${T}, 'PAGE_WORK', ${work.id}, '{CREATIVE,SUPER_STAR}'::text[], 'What a lovely drawing!')`);
  }
  // ---- puzzle, matching and memory games on a book page ----
  if (f.book && await none(sql`SELECT 1 FROM page_hotspots WHERE school_id = ${S} AND kind IN ('PUZZLE','MATCH','MEMORY') LIMIT 1`)) {
    await pageGames(x, f, st, all.map((k) => k.id));
    added.push('puzzle, matching and memory games');
  }
  // ---- rewards, a class goal, the Hall of Fame, competitions ----
  if (await none(sql`SELECT 1 FROM school_rewards WHERE school_id = ${S} LIMIT 1`))
    await x(sql`INSERT INTO school_rewards (publisher_id, school_id, emoji, title, created_by) VALUES
      (${P}, ${S}, '🍦', 'Ice-cream Friday', ${f.u.principal}), (${P}, ${S}, '🌳', 'Lesson in the garden', ${T}), (${P}, ${S}, '🦁', 'Trip to the zoo', ${f.u.principal})`);
  if (await none(sql`SELECT 1 FROM class_goals WHERE class_id = ${cls} LIMIT 1`))
    await x(sql`INSERT INTO class_goals (publisher_id, school_id, class_id, teacher_id, reward, emoji, target, starts_at)
      VALUES (${P}, ${S}, ${cls}, ${T}, 'Science experiment day', '🔬', 60, now() - interval '10 days')`);
  if (await none(sql`SELECT 1 FROM hall_of_fame WHERE school_id = ${S} LIMIT 1`)) {
    const [pn, tn, s1, s2, s3] = [await nameOf(f.u.principal), await nameOf(T), await nameOf(st[0]), await nameOf(st[1]), await nameOf(st[2])];
    await x(sql`INSERT INTO hall_of_fame (publisher_id, school_id, kind, user_id, name, title, achievement, year, emoji, avatar, sort) VALUES
      (${P}, ${S}, 'LEADER', ${f.u.principal}, ${pn}, 'Principal', 'Leading our school with care and big dreams for every child', '', '🎖️', NULL, 1),
      (${P}, ${S}, 'LEADER', NULL, 'Mrs. Fatima Noor', 'Vice Principal', 'Always there for every child and every family', '', '🎖️', 'teacher-woman-2', 2),
      (${P}, ${S}, 'LEADER', ${T}, ${tn}, 'Teacher of the Year', 'Made reading fun for the whole class', '2026', '🎖️', NULL, 3)`);
    for (const [i, [id, n, title, what]] of ([[st[0], s1, 'Reading Champion', 'Read 40 books this term and helped friends to read'], [st[1], s2, 'Maths Star', 'Top score in every maths test this term'],
      [st[2], s3, 'Kindness Award', 'Helps every new friend in class']] as const).entries()) if (id)
      await x(sql`INSERT INTO hall_of_fame (publisher_id, school_id, kind, user_id, name, title, achievement, year, emoji, avatar, sort) VALUES (${P}, ${S}, 'STUDENT', ${id}, ${n}, ${title}, ${what}, '2026', '🏆', NULL, ${i + 1})`);
    added.push('rewards and the Hall of Fame');
  }
  if (await none(sql`SELECT 1 FROM competitions WHERE school_id = ${S} LIMIT 1`)) {
    const poem = (await x(sql`INSERT INTO competitions (publisher_id, school_id, title, category, emoji, description, entry_kind, status, created_by)
      VALUES (${P}, ${S}, 'Little Poets 2026', 'POETRY', '📜', 'Write a short poem (4 to 8 lines) about something you love. The best poems will be read in the assembly!', 'TEXT', 'VOTING', ${f.u.principal}) RETURNING id`)).rows[0];
    await x(sql`INSERT INTO competition_entries (publisher_id, school_id, competition_id, student_id, title, description) VALUES
      (${P}, ${S}, ${poem.id}, ${st[0]}, 'My Cat', 'My cat is soft, my cat is grey,\nshe sleeps in the sun the whole long day.\nAt night she plays with a ball of string,\nmy cat is the best of everything!'),
      (${P}, ${S}, ${poem.id}, ${st[1]}, 'The Rain', 'Pitter patter on the ground,\nraindrops make a happy sound.\nPuddles here and puddles there,\nsplashing, splashing everywhere!')`);
    const bee = (await x(sql`INSERT INTO competitions (publisher_id, school_id, title, category, emoji, description, entry_kind, status, results_at, results_note, created_by)
      VALUES (${P}, ${S}, 'Spelling Bee', 'SPELLING', '🐝', 'Spell 10 words from our books.', 'TEXT', 'RESULTS', now() - interval '3 days', 'Well done to everyone who took part!', ${f.u.principal}) RETURNING id`)).rows[0];
    await x(sql`INSERT INTO competition_entries (publisher_id, school_id, competition_id, student_id, title, description, place) VALUES
      (${P}, ${S}, ${bee.id}, ${st[2]}, 'My words', 'apple, ball, cat, dog, egg, fish, goat, hat, ink, jam', 1),
      (${P}, ${S}, ${bee.id}, ${st[0]}, 'My words', 'apple, ball, cat, dog, egg, fish, goat, hat, igloo, jug', 2)`);
    added.push('competitions');
  }
  // ---- three lesson plans this week and a library visit ----
  if (f.book && await none(sql`SELECT 1 FROM lesson_plans WHERE school_id = ${S} LIMIT 1`)) {
    const ed = f.book.editionId;
    const ls = (await x(sql`SELECT l.id, l.title, l.number, u.number AS unit FROM book_lessons l JOIN book_units u ON u.id = l.unit_id JOIN book_components c ON c.id = u.component_id
      WHERE c.edition_id = ${ed} ORDER BY c.sort, u.sort, l.sort LIMIT 3`)).rows;
    const mon = new Date(); mon.setUTCHours(8, 0, 0, 0); mon.setUTCDate(mon.getUTCDate() - ((mon.getUTCDay() + 6) % 7));
    let weekId: string | null = null;
    for (const [i, l] of ls.entries()) {
      const date = new Date(mon.getTime() + [0, 1, 3][i] * 864e5);
      const title = `Unit ${l.unit} · Lesson ${l.number}: ${l.title}`;
      const content = { objectives: 'Children can name the letters and sounds of the lesson and use them in words.', homework: i === 1 ? 'Trace the letters on page 4' : '' };
      const plan = (await x(sql`INSERT INTO lesson_plans (publisher_id, school_id, teacher_id, class_id, edition_id, lesson_id, title, plan_date, duration_min, content, status)
        VALUES (${P}, ${S}, ${T}, ${cls}, ${ed}, ${l.id}, ${title}, ${date}, 40, ${JSON.stringify(content)}::jsonb, 'READY') RETURNING id`)).rows[0];
      weekId = await addPlanToWeek((q) => x(q) as any, { publisherId: P, schoolId: S, userId: T }, { id: plan.id, classId: cls, editionId: ed, lessonId: l.id, planDate: date, title, content });
    }
    if (weekId) await x(sql`UPDATE weekly_plans SET title = 'This week — Letters and sounds', notes = 'Bring crayons on Tuesday. Library books go home on Wednesday.',
      entries = entries || ${JSON.stringify([{ day: 3, editionId: null, componentId: null, lessonId: null, pageFrom: null, pageTo: null, resourceIds: [], title: 'Library visit', activity: 'Each child chooses a book to take home', homework: 'Read the library book with a grown-up' }])}::jsonb
      WHERE id = ${weekId}`);
    if (ls.length) added.push('lesson plans');
  }
  // ---- a Maths teacher, the school's grading system, term exams with marks, a term result, seating plans ----
  added.push(...await classroom(x, f, all));
  return added;
}

async function classroom(x: X, f: SchoolFill, all: { id: string; name: string }[]): Promise<string[]> {
  const { P, S, cls } = f; const T = f.u.teacher; const added: string[] = [];
  const none = async (q: ReturnType<typeof sql>) => !(await x(q)).rows.length;
  // a Maths teacher next to the class teacher (who teaches English)
  let t2 = (await x(sql`SELECT id FROM users WHERE school_id = ${S} AND username = 'teacher2'`)).rows[0]?.id as string | undefined;
  if (!t2) {
    const pw = f.teacher2Password ?? friendlyPassword();
    t2 = (await x(sql`INSERT INTO users (publisher_id, school_id, username, display_name, password_hash, issued_password, avatar) VALUES (${P}, ${S}, 'teacher2', 'Mr. Ali Raza', ${await hashPassword(pw)}, ${f.teacher2Password ? null : seal(pw)}, 'teacher-man') RETURNING id`)).rows[0].id as string;
    await x(sql`INSERT INTO user_roles (user_id, role, publisher_id, school_id) VALUES (${t2}, 'TEACHER', ${P}, ${S})`);
    added.push('a Maths teacher (teacher2)');
  }
  await x(sql`INSERT INTO class_teachers (class_id, user_id, publisher_id, school_id, subject_id) VALUES (${cls}, ${t2}, ${P}, ${S}, ${f.subj.Mathematics ?? null}) ON CONFLICT DO NOTHING`);

  if (await none(sql`SELECT 1 FROM grading_scales WHERE school_id = ${S} LIMIT 1`)) {
    // the school's own grading system, used by default
    const bands = [[90, 'A+', 'Outstanding', 4], [80, 'A', 'Excellent', 3.7], [70, 'B', 'Very good', 3], [60, 'C', 'Good', 2.5], [50, 'D', 'Fair', 2], [40, 'E', 'Pass', 1], [0, 'F', 'Needs support', 0]]
      .map(([min, grade, label, points]) => ({ min, grade, label, points }));
    const scale = (await x(sql`INSERT INTO grading_scales (publisher_id, school_id, owner_id, name, bands, pass_percent, is_default) VALUES (${P}, ${S}, null, 'School grades (GPA)', ${JSON.stringify(bands)}::jsonb, 40, true) RETURNING id`)).rows[0];
    // term exams given on paper, marks only, entered for every child and published
    const score = (i: number, salt: number, total: number) => Math.round(total * Math.min(0.99, 0.45 + (((i * 37 + salt * 11) % 50) / 100)) * 2) / 2;
    const exams: Record<string, string> = {};
    for (const [key, title, total, ago, sid] of [['mid', 'Mid-term exam', 50, 40, f.subj.English], ['final', 'Final term exam', 100, 6, f.subj.English], ['maths', 'Maths term test', 40, 10, f.subj.Mathematics]] as const) {
      const by = key === 'maths' ? t2 : T;
      const e = (await x(sql`INSERT INTO exams (publisher_id, school_id, class_id, subject_id, created_by, title, term, exam_date, duration_min, status, results_published_at, mode, total_marks, scale_id)
        VALUES (${P}, ${S}, ${cls}, ${sid ?? null}, ${by}, ${title}, 'Term 1', current_date - ${ago}::int, 60, 'PUBLISHED', now() - interval '1 day', 'MARKS', ${total}, ${scale.id}) RETURNING id`)).rows[0];
      exams[key] = e.id;
      for (const [i, k] of all.entries()) {
        const absent = key === 'final' && i === 6;
        await x(sql`INSERT INTO exam_marks (exam_id, student_id, publisher_id, school_id, marks, absent, entered_by) VALUES (${e.id}, ${k.id}, ${P}, ${S}, ${absent ? null : score(i, key.length, total)}, ${absent}, ${by})`);
      }
    }
    // the term result: 30% mid-term, 60% final, 10% attendance — published to students and parents
    const parts = [{ key: 'mid', label: 'Mid-term exam', kind: 'EXAMS', examIds: [exams.mid], weight: 30 }, { key: 'final', label: 'Final term exam', kind: 'EXAMS', examIds: [exams.final], weight: 60 },
      { key: 'att', label: 'Attendance', kind: 'ATTENDANCE', weight: 10 }];
    await x(sql`INSERT INTO grade_formulas (publisher_id, school_id, class_id, created_by, scale_id, name, term, parts, expression, options, status, published_at)
      VALUES (${P}, ${S}, ${cls}, ${T}, ${scale.id}, 'Term 1 result (English)', 'Term 1', ${JSON.stringify(parts)}::jsonb, '', '{}'::jsonb, 'PUBLISHED', now())`);
    await x(sql`INSERT INTO grade_formulas (publisher_id, school_id, class_id, created_by, scale_id, name, term, parts, expression, options, status)
      VALUES (${P}, ${S}, ${cls}, ${T}, null, 'Best of mid-term and final (draft)', 'Term 1', ${JSON.stringify(parts.slice(0, 2).map((p) => ({ ...p, weight: 0 })))}::jsonb, 'max(mid, final)', '{}'::jsonb, 'DRAFT')`);
    added.push('grading system, term exams with marks and a term result');
  }

  // seating: the class plan (rows of desks for two, everyone seated A to Z) and the Maths teacher's group tables
  const plan = (await x(sql`SELECT seats FROM seating_plans WHERE class_id = ${cls} AND is_main`)).rows[0];
  if (!plan || Object.keys(plan.seats ?? {}).length < 4) {
    const fixed = [{ id: 'board', type: 'board', x: 25, y: 0.5, w: 30, h: 2, rot: 0, seats: 0 }, { id: 'tdesk', type: 'teacher', x: 58, y: 4, w: 14, h: 7, rot: 0, seats: 0 },
      { id: 'door', type: 'door', x: 2, y: 0, w: 9, h: 1.5, rot: 0, seats: 0 }, { id: 'win', type: 'window', x: 33, y: 63.8, w: 14, h: 1.2, rot: 0, seats: 0 },
      { id: 'shelf', type: 'shelf', x: 62, y: 59, w: 16, h: 4, rot: 0, seats: 0 }, { id: 'plant', type: 'plant', x: 2, y: 59, w: 4, h: 4, rot: 0, seats: 0 }];
    const desks = [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => ({ id: `d${r * 4 + c + 1}`, type: 'desk', x: 9 + c * 17, y: 15 + r * 13, w: 12, h: 4.5, rot: 0, seats: 2 })));
    const rows = Object.fromEntries(all.slice(0, 24).map((k, i) => [`d${Math.floor(i / 2) + 1}:${i % 2}`, k.id]));
    await x(sql`INSERT INTO seating_plans (publisher_id, school_id, class_id, owner_id, name, room, items, seats, is_main)
      VALUES (${P}, ${S}, ${cls}, ${T}, 'Our classroom', '{"w":80,"h":65}'::jsonb, ${JSON.stringify([...fixed, ...desks])}::jsonb, ${JSON.stringify(rows)}::jsonb, true)
      ON CONFLICT (class_id) WHERE is_main DO UPDATE SET name = EXCLUDED.name, room = EXCLUDED.room, items = EXCLUDED.items, seats = EXCLUDED.seats`);
    if (await none(sql`SELECT 1 FROM seating_plans WHERE class_id = ${cls} AND owner_id = ${t2} AND NOT is_main`)) {
      const tables = [[8, 17], [48, 17], [8, 41], [48, 41]].map(([tx, ty], i) => ({ id: `g${i + 1}`, type: 'rect', x: tx, y: ty, w: 21, h: 9, rot: 0, seats: 6, label: `Group ${'ABCD'[i]}` }));
      const groups = Object.fromEntries(all.slice(0, 24).map((k, i) => [`g${(i % 4) + 1}:${Math.floor(i / 4)}`, k.id]));
      await x(sql`INSERT INTO seating_plans (publisher_id, school_id, class_id, owner_id, name, room, items, seats, is_main)
        VALUES (${P}, ${S}, ${cls}, ${t2}, 'Maths group work', '{"w":80,"h":65}'::jsonb, ${JSON.stringify([...fixed, ...tables])}::jsonb, ${JSON.stringify(groups)}::jsonb, false)`);
    }
    added.push('seating plans');
  }
  return added;
}

/** A jigsaw, a matching task and a memory game on one book page, with some children's results. On the sample books
 *  they go on the farm picture (page 4); on another book on page 2 (or the first page). */
async function pageGames(x: X, f: SchoolFill, st: string[], everyone: string[]) {
  const { P, S, cls } = f; const T = f.u.teacher; const b = f.book!;
  const page = b.farm ? 4 : Math.min(2, Math.max(1, b.pages));
  const pic: Box = b.farm ? { x: 0.07, y: 0.405, w: 0.858, h: 0.418 } : { x: 0.08, y: 0.12, w: 0.84, h: 0.62 };
  const animals: [string, string][] = [['🐄 Cow', 'Calf'], ['🐔 Hen', 'Chick'], ['🐑 Sheep', 'Lamb'], ['🐎 Horse', 'Foal'], ['🦆 Duck', 'Duckling'], ['🐐 Goat', 'Kid']];
  const memory = b.farm
    ? [{ a: { t: 'Barn', p: { x: 0.07, y: 0.43, w: 0.38, h: 0.3 } }, b: { t: 'Barn' } }, { a: { t: '☀️ Sun' }, b: { t: 'Sun' } }, { a: { t: '🌳' }, b: { t: 'Tree' } },
      { a: { t: '🦆' }, b: { t: 'Duck' } }, { a: { t: '🐄' }, b: { t: 'Cow' } }, { a: { t: '☁️' }, b: { t: 'Cloud' } }]
    : [{ a: { t: '🍎' }, b: { t: 'Apple' } }, { a: { t: '☀️' }, b: { t: 'Sun' } }, { a: { t: '🌳' }, b: { t: 'Tree' } },
      { a: { t: '🦆' }, b: { t: 'Duck' } }, { a: { t: '🐄' }, b: { t: 'Cow' } }, { a: { t: '⭐' }, b: { t: 'Star' } }];
  const games: [string, string, Box, Record<string, unknown>][] = [
    ['PUZZLE', b.farm ? 'Put the farm picture back together' : 'Put the page back together', pic, { shape: 'JIGSAW', level: 2, hint: true }],
    ['MATCH', 'Match each animal to its baby', { x: 0.07, y: b.farm ? 0.2 : 0.8, w: 0.4, h: 0.08 }, { pairs: animals.map(([a, c]) => ({ a: { t: a }, b: { t: c } })), extras: ['Puppy'] }],
    ['MEMORY', b.farm ? 'Find the farm pairs' : 'Find the pairs', { x: 0.53, y: b.farm ? 0.2 : 0.8, w: 0.4, h: 0.08 }, { pairs: memory }],
  ];
  const ids: Record<string, string> = {};
  for (const [kind, title, bx, data] of games)
    ids[kind] = (await x(sql`INSERT INTO page_hotspots (publisher_id, component_id, page, x, y, w, h, kind, title, data, created_by, school_id, owner_id, class_ids)
      VALUES (${P}, ${b.componentId}, ${page}, ${bx.x}, ${bx.y}, ${bx.w}, ${bx.h}, ${kind}, ${title}, ${JSON.stringify(data)}::jsonb, ${T}, ${S}, ${T}, ${`{${cls}}`}::uuid[]) RETURNING id`)).rows[0].id;
  const results: [number, string, number, Record<string, unknown>, string | null][] = [
    [0, 'PUZZLE', 3, { done: true, placed: 9, pieces: 9, wrong: 1, seconds: 74 }, 'Well done! You finished the picture.'],
    [1, 'PUZZLE', 2, { done: true, placed: 9, pieces: 9, wrong: 5, seconds: 132 }, null],
    [0, 'MATCH', 3, { done: true, right: 6, total: 6, tries: 1 }, null],
    [2, 'MATCH', 1, { done: false, right: 4, total: 6, tries: 3 }, null],
    [1, 'MEMORY', 3, { done: true, pairs: 6, moves: 9, seconds: 61 }, 'Great memory!'],
  ];
  const put = (kid: string, kind: string, stars: number, result: Record<string, unknown>, comment: string | null, verdict: string | null, seen: boolean, hours: number) =>
    x(sql`INSERT INTO page_work (publisher_id, school_id, student_id, hotspot_id, component_id, page, kind, stars, result, comment, commented_by, verdict, seen_at, created_at)
      VALUES (${P}, ${S}, ${kid}, ${ids[kind]}, ${b.componentId}, ${page}, ${kind}, ${stars}, ${JSON.stringify(result)}::jsonb, ${comment ?? ''}, ${comment || verdict ? T : null}, ${verdict},
        ${seen ? sql`now() - make_interval(hours => ${hours - 1})` : null}, now() - make_interval(hours => ${hours}))`);
  for (const [k, kind, stars, result, comment] of results) if (st[k]) await put(st[k], kind, stars, result, comment, comment ? 'OK' : null, !!comment, 24);
  // the rest of the class: most did the puzzle, half the matching, some the memory game; a few have not started yet
  for (const [i, kid] of everyone.filter((id) => !st.includes(id)).entries()) {
    const h = 2 + ((i * 7) % 40); const seen = i % 3 !== 0;
    if (i % 4 !== 3) await put(kid, 'PUZZLE', 1 + (i % 3), { done: i % 5 !== 4, placed: i % 5 !== 4 ? 9 : 6, pieces: 9, wrong: i % 6, seconds: 60 + i * 9 }, null, seen && i % 5 === 0 ? 'OK' : null, seen, h);
    if (i % 2 === 0) await put(kid, 'MATCH', i % 6 === 2 ? 1 : 3, { done: i % 6 !== 2, right: i % 6 === 2 ? 4 : 6, total: 6, tries: 1 + (i % 3) }, null, i % 6 === 2 ? 'REDO' : null, seen, h + 3);
    if (i % 3 === 1) await put(kid, 'MEMORY', 2 + (i % 2), { done: true, pairs: 6, moves: 8 + i, seconds: 50 + i * 4 }, null, null, seen, h + 1);
  }
}

/** The book of a school used for the samples: a licensed book with digital pages (the sample "KG English" first, for its farm picture). */
export async function schoolBook(x: X, S: string): Promise<SchoolFill['book']> {
  const r = (await x(sql`SELECT DISTINCT c.edition_id AS "editionId", c.id AS "componentId", coalesce(c.page_count, 1) AS pages, c.sort,
      coalesce(a.original_name, '') LIKE '%(sample).pdf' AS farm, p.title, (p.title ILIKE 'KG English%') AS kg
    FROM license_pools lp JOIN bundle_items bi ON bi.product_version_id = lp.product_version_id
    JOIN book_components c ON c.edition_id = bi.edition_id AND c.book_asset_id IS NOT NULL
    JOIN book_editions e ON e.id = c.edition_id JOIN book_packages p ON p.id = e.package_id
    LEFT JOIN digital_assets a ON a.id = c.book_asset_id
    WHERE lp.school_id = ${S} ORDER BY farm DESC, kg DESC, p.title, c.sort LIMIT 1`)).rows[0];
  return r ? { editionId: r.editionId, componentId: r.componentId, pages: Number(r.pages), farm: !!r.farm && Number(r.pages) >= 4 } : null;
}

/** Subject ids of the publisher by name. */
export async function subjectIds(x: X, P: string) {
  return Object.fromEntries((await x(sql`SELECT name::text AS name, id FROM subjects WHERE publisher_id = ${P}`)).rows.map((r) => [r.name, r.id])) as Record<string, string>;
}

/** Adds the newest samples to a sales person's (or the super admin's) own demo school. Returns what was added. */
export async function fillPersonalDemo(x: X, schoolId: string): Promise<string[]> {
  const sc = (await x(sql`SELECT id, publisher_id FROM schools WHERE id = ${schoolId} AND is_demo AND demo_owner_id IS NOT NULL`)).rows[0];
  if (!sc) return [];
  const role = async (r: string) => (await x(sql`SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id WHERE u.school_id = ${sc.id} AND ur.role = ${r}::role
    AND u.designation IS DISTINCT FROM ${SAMPLE_CHILD} AND u.username <> 'teacher2' ORDER BY u.created_at, u.username`)).rows.map((u) => u.id as string);
  const [principal] = await role('SCHOOL_ADMIN'); const [teacher] = await role('TEACHER'); const students = await role('STUDENT'); const [parent] = await role('PARENT');
  const cls = (await x(sql`SELECT c.id FROM classes c WHERE c.school_id = ${sc.id} AND NOT c.archived ORDER BY c.created_at LIMIT 1`)).rows[0]?.id;
  if (!principal || !teacher || !cls) return [];
  return fillSchool(x, {
    P: sc.publisher_id, S: sc.id, cls, u: { principal, teacher, students: students.slice(0, 2), parent: parent ?? null },
    subj: await subjectIds(x, sc.publisher_id), book: await schoolBook(x, sc.id), removeHint: 'It belongs to this demo school only.',
  });
}

/** Runs `fn` in one transaction as the database owner (the samples go into tables a sales person cannot write to). */
export async function asOwner<T>(fn: (x: X) => Promise<T>): Promise<T> {
  const pool = new Pool({ connectionString: config.databaseOwnerUrl, max: 2 });
  const db = drizzle(pool, { schema: s });
  try { return await db.transaction(async (tx) => fn((q) => tx.execute(q) as any)); } finally { await pool.end(); }
}
