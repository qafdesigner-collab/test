/* One whole school year of sample history for the demo schools of the sales team and the super admin, so every
 * report, chart and progress page has a year to show: attendance on every school day (holidays left out), weekly
 * homework with marks, a test every month, a term exam with a published term result, games played all year, reading
 * and login days, and the school's past events. The class's academic year is moved to start a year ago (its end stays,
 * so the demo keeps working until it expires). Added once; it is skipped when the class already has old attendance.
 * Sample content only. */
import { sql } from 'drizzle-orm';

type X = (q: ReturnType<typeof sql>) => Promise<{ rows: any[] }>;
export interface YearFill {
  P: string; S: string; cls: string;
  u: { principal: string; teacher: string };
  kids: string[];
}

const DAY = 864e5;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const arr = (xs: string[]) => `{${xs.join(',')}}`;
/** A steady pseudo-random number in [0, 1) from a few integers, so the samples look the same every time. */
const rnd = (...n: number[]) => { let h = 2166136261; for (const v of n) { h ^= v + 0x9e3779b9; h = Math.imul(h, 16777619); h ^= h >>> 13; } return ((h >>> 0) % 10000) / 10000; };

const ENGLISH: [string, string, unknown[], unknown[], number][] = [
  ['MCQ', 'Which word starts with the same sound as “sun”?', ['Sock', 'Hat', 'Bed'], [0], 1], ['TRUE_FALSE', '“Cat” and “hat” rhyme.', [], [true], 1],
  ['FILL_BLANK', 'The cow says ___.', [], ['moo'], 1], ['MCQ', 'Which one is a fruit?', ['Chair', 'Mango', 'Pencil'], [1], 1],
  ['FILL_BLANK', 'A baby hen is a ___.', [], ['chick'], 1], ['TRUE_FALSE', 'We read a book from right to left in English.', [], [false], 1],
  ['MCQ', 'Which word has three letters?', ['Dog', 'Horse', 'Goat'], [0], 1], ['FILL_BLANK', 'I ___ to school every day. (go / goes)', [], ['go'], 1],
];
const MATHS: [string, string, unknown[], unknown[], number][] = [
  ['FILL_BLANK', '4 + 3 = ___', [], ['7'], 1], ['MCQ', 'Which number is the biggest?', ['12', '21', '9'], [1], 1], ['TRUE_FALSE', '10 − 4 = 6', [], [true], 1],
  ['FILL_BLANK', '5, 10, 15, ___', [], ['20'], 1], ['MCQ', 'How many sides has a triangle?', ['3', '4', '5'], [0], 1], ['FILL_BLANK', '2 × 3 = ___', [], ['6'], 1],
  ['TRUE_FALSE', 'A square has 5 corners.', [], [false], 1], ['MCQ', 'What comes after 49?', ['48', '50', '40'], [1], 1],
];
const EN_TOPICS = ['Letters and sounds', 'Rhyming words', 'My family', 'Animals on the farm', 'Fruits and colours', 'Action words', 'Opposites', 'Naming words', 'Story time', 'Days of the week'];
const MA_TOPICS = ['Numbers to 20', 'Adding', 'Taking away', 'Shapes', 'Counting in fives', 'Bigger and smaller', 'Numbers to 50', 'Times tables of 2', 'Money', 'Telling the time'];

export async function wholeYear(x: X, f: YearFill): Promise<string[]> {
  const { P, S, cls, kids } = f; const T = f.u.teacher;
  if (!kids.length) return [];
  if ((await x(sql`SELECT 1 FROM attendance WHERE class_id = ${cls} AND day < current_date - 60 LIMIT 1`)).rows.length) return [];

  // the class's year starts a year ago; the terms are cut in three as on the progress page
  const today = new Date(`${iso(Date.now())}T00:00:00Z`).getTime();
  const start = today - 364 * DAY;
  await x(sql`UPDATE academic_years SET starts_on = ${iso(start)}::date WHERE id = (SELECT academic_year_id FROM classes WHERE id = ${cls}) AND starts_on > ${iso(start)}::date`);
  const ay = (await x(sql`SELECT to_char(y.starts_on, 'YYYY-MM-DD') AS s, to_char(y.ends_on, 'YYYY-MM-DD') AS e FROM classes c JOIN academic_years y ON y.id = c.academic_year_id WHERE c.id = ${cls}`)).rows[0];
  const ys = new Date(`${ay.s}T00:00:00Z`).getTime(); const third = (new Date(`${ay.e}T23:59:59Z`).getTime() - ys) / 3;
  const termOf = (t: number) => (t <= ys + third ? 1 : t <= ys + 2 * third + DAY ? 2 : 3);
  // the samples made before (all called Term 1) now fall in the term of their date
  const now = `Term ${termOf(today)}`;
  await x(sql`UPDATE exams SET term = 'Term ' || CASE WHEN coalesce(exam_date, created_at::date) <= ${iso(ys + third)}::date THEN 1 WHEN coalesce(exam_date, created_at::date) <= ${iso(ys + 2 * third + DAY)}::date THEN 2 ELSE 3 END
    WHERE class_id = ${cls}`);
  await x(sql`UPDATE exams SET title = replace(title, 'Term 1', term) WHERE class_id = ${cls} AND title = 'Term 1 English test'`);
  await x(sql`UPDATE grade_formulas SET term = ${now}, name = replace(name, 'Term 1', ${now}) WHERE class_id = ${cls} AND term = 'Term 1'`);
  await x(sql`UPDATE checklists SET term = ${now} WHERE class_id = ${cls} AND term = 'Term 1'`);
  await x(sql`UPDATE evaluations SET term = ${now} WHERE class_id = ${cls} AND term = 'Term 1'`);

  // ---- holidays in the school calendar, and the school days between them ----
  const holidays: [string, number, number][] = [];
  for (const y of [new Date(start).getUTCFullYear(), new Date(today).getUTCFullYear()]) {
    holidays.push(['Winter holidays', Date.UTC(y - 1, 11, 22), Date.UTC(y, 0, 2)], ['Spring break', Date.UTC(y, 2, 23), Date.UTC(y, 2, 29)],
      ['Summer holidays', Date.UTC(y, 5, 1), Date.UTC(y, 7, 3)], ['Winter holidays', Date.UTC(y, 11, 22), Date.UTC(y + 1, 0, 2)]);
  }
  const seen = new Set<string>(); const hol = holidays.filter(([n, a, z]) => z >= start && a <= today && !seen.has(`${n}${a}`) && seen.add(`${n}${a}`));
  const off = (t: number) => hol.some(([, a, z]) => t >= a && t <= z);
  for (const [name, a, z] of hol)
    if (!(await x(sql`SELECT 1 FROM calendar_events WHERE school_id = ${S} AND kind = 'HOLIDAY' AND starts_on = ${iso(a)}::date`)).rows.length)
      await x(sql`INSERT INTO calendar_events (publisher_id, school_id, title, kind, starts_on, ends_on, description, created_by)
        VALUES (${P}, ${S}, ${name}, 'HOLIDAY', ${iso(a)}::date, ${iso(z)}::date, 'School is closed.', ${f.u.principal})`);
  const days: number[] = [];
  for (let t = start; t < today; t += DAY) { const wd = new Date(t).getUTCDay(); if (wd !== 0 && wd !== 6 && !off(t)) days.push(t); }

  // each child has a steady level, and everyone gets a little better through the year
  const level = kids.map((_, i) => 0.55 + rnd(i, 7) * 0.38);
  const pct = (i: number, t: number, salt: number) => Math.max(0.2, Math.min(1, level[i] + ((t - start) / (365 * DAY)) * 0.1 + (rnd(i, salt, t / DAY) - 0.5) * 0.25));

  // ---- attendance on every school day: some children are away more often than others ----
  await x(sql`INSERT INTO attendance (publisher_id, school_id, class_id, student_id, day, status, marked_by)
    SELECT ${P}, ${S}, ${cls}, k.id, d.day, (CASE WHEN z.h % (14 + (k.i::int * 7) % 23) = 0 THEN 'ABSENT' WHEN z.h % 29 = 1 THEN 'LATE' WHEN z.h % 113 = 2 THEN 'EXCUSED' ELSE 'PRESENT' END)::attendance_status, ${T}
    FROM unnest(${arr(kids)}::uuid[]) WITH ORDINALITY k(id, i) CROSS JOIN unnest(${arr(days.map(iso))}::date[]) d(day)
    CROSS JOIN LATERAL (SELECT abs(hashtext(k.id::text || d.day::text)) AS h) z
    ON CONFLICT DO NOTHING`);

  // ---- logins, reading, games and homework by day (the activity charts and reading days) ----
  await x(sql`INSERT INTO user_activity (user_id, day, publisher_id, school_id, logins, reading, games, homework)
    SELECT k.id, d.day, ${P}, ${S}, 1 + z.h % 2, CASE WHEN z.h % 5 < 3 THEN 1 + z.h % 4 ELSE 0 END, CASE WHEN z.h % 7 < 3 THEN 1 + z.h % 3 ELSE 0 END, CASE WHEN extract(isodow FROM d.day) IN (2, 4) THEN 1 ELSE 0 END
    FROM unnest(${arr(kids)}::uuid[]) k(id) CROSS JOIN unnest(${arr(days.map(iso))}::date[]) d(day)
    CROSS JOIN LATERAL (SELECT abs(hashtext(d.day::text || k.id::text)) AS h) z
    WHERE z.h % 10 < 7
    ON CONFLICT (user_id, day) DO NOTHING`);
  await x(sql`INSERT INTO user_activity (user_id, day, publisher_id, school_id, logins)
    SELECT u.id, d.day, ${P}, ${S}, 1 FROM unnest(${arr([T, f.u.principal])}::uuid[]) u(id) CROSS JOIN unnest(${arr(days.map(iso))}::date[]) d(day) ON CONFLICT (user_id, day) DO NOTHING`);

  // ---- homework every school week: English and Maths in turn, marked ----
  const mondays = days.filter((t) => new Date(t).getUTCDay() === 1 && t < today - 7 * DAY);
  for (const [w, mon] of mondays.entries()) {
    const maths = w % 2 === 1; const pool = maths ? MATHS : ENGLISH; const topics = maths ? MA_TOPICS : EN_TOPICS;
    const title = `${maths ? 'Maths' : 'English'}: ${topics[Math.floor(w / 2) % topics.length]} (week ${w + 1})`;
    const given = new Date(mon + 8 * 3600e3); const due = new Date(mon + 4 * DAY + 18 * 3600e3);
    const a = (await x(sql`INSERT INTO assessments (publisher_id, school_id, teacher_id, class_id, kind, title, instructions, status, published_at, created_at, due_at)
      VALUES (${P}, ${S}, ${T}, ${cls}, 'HOMEWORK', ${title}, 'Do it at home and send it by Friday.', 'PUBLISHED', ${given}, ${given}, ${due}) RETURNING id`)).rows[0];
    const its = [0, 1, 2, 3].map((j) => pool[(w * 3 + j) % pool.length]);
    const items: { id: string; type: string; answer: unknown[]; points: number }[] = [];
    for (const [j, [type, prompt, options, answer, points]] of its.entries())
      items.push({ ...(await x(sql`INSERT INTO assessment_items (publisher_id, school_id, assessment_id, position, type, prompt, options, answer, points)
        VALUES (${P}, ${S}, ${a.id}, ${j}, ${type}, ${prompt}, ${JSON.stringify(options)}::jsonb, ${JSON.stringify(answer)}::jsonb, ${points}) RETURNING id`)).rows[0], type, answer, points });
    const rows = kids.flatMap((kid, i) => {
      if (rnd(i, w, 3) > 0.62 + level[i] * 0.35) return []; // not sent
      const p = pct(i, mon, w);
      const answers = items.map((it, j) => { const ok = rnd(i, w, j, 11) < p; return { itemId: it.id, response: ok ? it.answer[0] : it.type === 'TRUE_FALSE' ? !it.answer[0] : it.type === 'MCQ' ? 2 : '?', correct: ok, awarded: ok ? it.points : 0 }; });
      const score = answers.reduce((n, r) => n + r.awarded, 0);
      const sent = new Date(mon + (1 + Math.floor(rnd(i, w, 5) * 4.5)) * DAY + (15 + (i % 5)) * 3600e3);
      return [sql`(${P}, ${S}, ${a.id}, ${kid}, ${JSON.stringify(answers)}::jsonb, ${score}, ${items.length}, 'GRADED', ${sent > due}, ${score === items.length ? 'Excellent!' : ''}, ${sent}, ${new Date(sent.getTime() + DAY)}, ${T})`];
    });
    if (rows.length) await x(sql`INSERT INTO submissions (publisher_id, school_id, assessment_id, student_id, answers, score, max_score, status, late, feedback, created_at, graded_at, graded_by)
      VALUES ${sql.join(rows, sql`, `)} ON CONFLICT DO NOTHING`);
  }

  // ---- a test every month in English and Maths, and a term exam at the end of each finished term ----
  const subj = Object.fromEntries((await x(sql`SELECT name::text AS n, id FROM subjects WHERE publisher_id = ${P}`)).rows.map((r) => [r.n, r.id]));
  const t2 = (await x(sql`SELECT id FROM users WHERE school_id = ${S} AND username = 'teacher2'`)).rows[0]?.id ?? T;
  const scale = (await x(sql`SELECT id FROM grading_scales WHERE school_id = ${S} AND is_default LIMIT 1`)).rows[0]?.id ?? null;
  const exam = async (title: string, sid: string | null, by: string, t: number, total: number, salt: number) => {
    const e = (await x(sql`INSERT INTO exams (publisher_id, school_id, class_id, subject_id, created_by, title, term, exam_date, duration_min, status, results_published_at, mode, total_marks, scale_id)
      VALUES (${P}, ${S}, ${cls}, ${sid}, ${by}, ${title}, ${`Term ${termOf(t)}`}, ${iso(t)}::date, ${total >= 50 ? 90 : 40}, 'PUBLISHED', ${new Date(t + 3 * DAY)}, 'MARKS', ${total}, ${scale}) RETURNING id`)).rows[0];
    const rows = kids.map((kid, i) => { const absent = rnd(i, salt, 17) < 0.04; return sql`(${e.id}, ${kid}, ${P}, ${S}, ${absent ? null : Math.round(total * pct(i, t, salt) * 2) / 2}, ${absent}, ${by})`; });
    await x(sql`INSERT INTO exam_marks (exam_id, student_id, publisher_id, school_id, marks, absent, entered_by) VALUES ${sql.join(rows, sql`, `)} ON CONFLICT DO NOTHING`);
    return e.id as string;
  };
  const byTerm: Record<number, { tests: string[]; exams: string[] }> = { 1: { tests: [], exams: [] }, 2: { tests: [], exams: [] }, 3: { tests: [], exams: [] } };
  const monthKey = (t: number) => iso(t).slice(0, 7);
  const months = [...new Set(days.map(monthKey))].slice(0, -1); // not this month: its test is still to come
  let tested = 0;
  for (const [m, key] of months.entries()) {
    const inMonth = days.filter((t) => monthKey(t) === key);
    if (inMonth.length < 8) continue; // mostly holidays
    tested++;
    const t = inMonth[Math.min(inMonth.length - 1, 14)];
    const name = new Date(t).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' });
    byTerm[termOf(t)].tests.push(await exam(`${name} test – English`, subj.English ?? null, T, t, 20, m * 2 + 1));
    byTerm[termOf(t)].tests.push(await exam(`${name} test – Maths`, subj.Mathematics ?? null, t2, t + DAY, 20, m * 2 + 2));
  }
  let results = 0;
  for (const term of [1, 2, 3]) {
    const end = ys + term * third;
    if (end > today) break;
    const last = days.filter((t) => t <= end - 7 * DAY).slice(-3);
    if (last.length < 3) continue;
    for (const [j, [name, sid, by]] of ([['English', subj.English, T], ['Maths', subj.Mathematics, t2], ['Urdu', subj.Urdu, T]] as const).entries())
      byTerm[term].exams.push(await exam(`Term ${term} exam – ${name}`, sid ?? null, by, last[j], 100, 100 + term * 10 + j));
    const parts = [{ key: 'tests', label: 'Monthly tests', kind: 'EXAMS', examIds: byTerm[term].tests, weight: 30 },
      { key: 'exam', label: `Term ${term} exam`, kind: 'EXAMS', examIds: byTerm[term].exams, weight: 60 }, { key: 'att', label: 'Attendance', kind: 'ATTENDANCE', weight: 10 }];
    await x(sql`INSERT INTO grade_formulas (publisher_id, school_id, class_id, created_by, scale_id, name, term, parts, expression, options, status, published_at)
      VALUES (${P}, ${S}, ${cls}, ${T}, ${scale}, ${`Term ${term} result`}, ${`Term ${term}`}, ${JSON.stringify(parts)}::jsonb, '', '{}'::jsonb, 'PUBLISHED', ${new Date(end)})`);
    await x(sql`INSERT INTO calendar_events (publisher_id, school_id, title, kind, starts_on, ends_on, description, created_by)
      VALUES (${P}, ${S}, ${`Term ${term} exams`}, 'EXAM', ${iso(last[0])}::date, ${iso(last[2])}::date, 'English, Maths and Urdu.', ${f.u.principal})`);
    results++;
  }

  // ---- the school's games, played all through the year ----
  const acts = (await x(sql`SELECT id FROM game_activities WHERE school_id = ${S} AND published ORDER BY created_at`)).rows as { id: string }[];
  if (acts.length) {
    const rows = [];
    for (const [i, kid] of kids.entries()) for (const [w, mon] of mondays.entries()) if (rnd(i, w, 23) < 0.55) {
      const max = 6; const score = Math.max(1, Math.min(max, Math.round(max * pct(i, mon, w + 50))));
      rows.push(sql`(${P}, ${S}, ${kid}, ${acts[(i + w) % acts.length].id}, ${score}, ${max}, ${score === max ? 3 : score >= 4 ? 2 : 1}, ${30000 + Math.floor(rnd(i, w) * 90000)}, ${new Date(mon + (1 + (i % 4)) * DAY + 16 * 3600e3)})`);
    }
    for (let k = 0; k < rows.length; k += 300)
      await x(sql`INSERT INTO game_attempts (publisher_id, school_id, student_id, activity_id, score, max_score, stars, duration_ms, created_at) VALUES ${sql.join(rows.slice(k, k + 300), sql`, `)}`);
  }

  // ---- what happened during the year: events, notices and timeline posts ----
  const at = (n: number) => days[Math.min(days.length - 1, Math.max(0, Math.round(days.length * n)))];
  const past: [string, string, number, string, string][] = [
    ['EVENT', 'First day of school', 0, 'Welcome back! The children met their new teacher and classroom.', '🎒'], ['MEETING', 'Parent–teacher meeting', 0.12, 'We talked about how the year has started.', '🤝'],
    ['SPORTS', 'Sports week', 0.3, 'Races, tug of war and a lot of smiles. Well done, everyone!', '🏃'], ['EVENT', 'Book fair', 0.45, 'Every child chose a new story book.', '📚'],
    ['MEETING', 'Parent–teacher meeting', 0.55, 'Term results were shared with every family.', '🤝'], ['EVENT', 'Art exhibition', 0.7, 'Our paintings of the farm animals were on show in the hall.', '🎨'],
    ['OTHER', 'Visit to the zoo', 0.85, 'We saw lions, camels and a big family of ducks.', '🦁'],
  ];
  for (const [kind, title, n, text, emoji] of past) {
    const t = at(n);
    await x(sql`INSERT INTO calendar_events (publisher_id, school_id, title, kind, starts_on, ends_on, description, created_by)
      VALUES (${P}, ${S}, ${title}, ${kind}::calendar_kind, ${iso(t)}::date, ${iso(t)}::date, ${text}, ${f.u.principal})`);
    await x(sql`INSERT INTO timeline_posts (publisher_id, school_id, author_id, kind, title, body, created_at, updated_at)
      VALUES (${P}, ${S}, ${f.u.principal}, 'POST', ${`${emoji} ${title}`}, ${text}, ${new Date(t + 14 * 3600e3)}, ${new Date(t + 14 * 3600e3)})`);
    await x(sql`INSERT INTO announcements (publisher_id, school_id, class_id, author_id, title, body, audience, pinned, created_at)
      VALUES (${P}, ${S}, null, ${f.u.principal}, ${title}, ${`${text}`}, 'BOTH', false, ${new Date(t + 9 * 3600e3)})`);
  }
  return [`a whole year of history: ${days.length} school days of attendance, ${mondays.length} homeworks, ${tested * 2} monthly tests, ${results} term result${results === 1 ? '' : 's'}, games and school events`];
}
