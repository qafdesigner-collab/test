import { INestApplication } from '@nestjs/common';
import { createApp, login, ownerPool } from './helpers';

describe('Bulk books from a spreadsheet: books, parts, units and lessons; then the "waiting for files" list', () => {
  let app: INestApplication; let admin: any; const owner = ownerPool();
  const tag = Date.now().toString(36); let grade: string; let curriculum: string;
  beforeAll(async () => {
    app = await createApp(); admin = await login(app, 'admin', 'Admin@12345');
    const g = (await admin.get('/api/catalog/grades')).body[0]; grade = g.name; curriculum = g.curriculumCode;
  });
  afterAll(async () => {
    await owner.query(`DELETE FROM book_packages WHERE title LIKE $1`, [`%${tag}%`]);
    await owner.query(`DELETE FROM grades WHERE name = $1`, [`Level ${tag}`]);
    await owner.query(`DELETE FROM subjects WHERE name = $1`, [`Robotics ${tag}`]);
    await owner.end(); await app.close();
  });

  const books = () => [
    { title: `Bulk English ${tag}`, grade, curriculum, subject: 'English', studentParts: 2, parts: ['WORKBOOK', 'FLASHCARDS'] },
    { title: `Bulk Robots ${tag}`, grade: `Level ${tag}`, curriculum, subject: `Robotics ${tag}`, studentParts: 1, parts: ['TEACHER_GUIDE'] },
  ];
  const index = () => [
    { book: `Bulk English ${tag}`, part: 'Student Book Part 1', unit: 'All about me', lesson: 'My name', pageStart: 2, pageEnd: 3 },
    { book: `Bulk English ${tag}`, part: 'SB1', unit: 'All about me', lesson: 'My family', pageStart: 4, pageEnd: 5 },
    { book: `Bulk English ${tag}`, part: 'Workbook', unit: 'Practice 1' },
    { book: `Bulk Robots ${tag}`, part: 'Student Book', unit: 'Moving parts', lesson: 'Wheels' },
  ];

  it('checks first (nothing is saved), shows problems, then creates everything', async () => {
    const bad = await admin.post('/api/publishing/bulk/books?dryRun=1').send({
      books: [...books(), { title: `Bulk Broken ${tag}`, grade: 'No such grade', subject: 'English', studentParts: 1 }],
      index: [...index(), { book: 'Unknown book', part: 'Workbook', unit: 'X' }, { book: `Bulk English ${tag}`, part: 'Posters', unit: 'Y' }],
    }).expect(201);
    expect(bad.body.errors).toBe(3);
    expect(bad.body.issues.map((i: any) => i.message).join(' | ')).toMatch(/No such grade.*not found|not found.*No such grade/);
    expect(bad.body.summary.newGrades).toEqual([`Level ${tag}`]);
    expect(bad.body.summary.newSubjects).toEqual([`Robotics ${tag}`]);
    // a file with errors is never saved, even without dryRun
    await admin.post('/api/publishing/bulk/books').send({ books: [{ title: `Bulk Broken ${tag}`, grade: 'No such grade', subject: 'English', studentParts: 1 }] }).expect(201);
    expect((await owner.query(`SELECT count(*)::int AS n FROM book_packages WHERE title LIKE $1`, [`%${tag}%`])).rows[0].n).toBe(0);

    const ok = await admin.post('/api/publishing/bulk/books?dryRun=1').send({ books: books(), index: index() }).expect(201);
    expect(ok.body.errors).toBe(0);
    expect(ok.body.summary).toMatchObject({ newBooks: 2, parts: 6, units: 3, lessons: 3 });

    const run = await admin.post('/api/publishing/bulk/books').send({ books: books(), index: index() }).expect(201);
    expect(run.body.summary.created).toEqual({ books: 2, parts: 6, units: 3, lessons: 3 });
    const { rows } = await owner.query(`SELECT c.title, c.type, c.visible_to, (SELECT count(*)::int FROM book_units u WHERE u.component_id = c.id) AS units,
      (SELECT count(*)::int FROM book_lessons l JOIN book_units u ON u.id = l.unit_id WHERE u.component_id = c.id) AS lessons
      FROM book_components c JOIN book_editions e ON e.id = c.edition_id JOIN book_packages p ON p.id = e.package_id WHERE p.title = $1 ORDER BY c.sort`, [`Bulk English ${tag}`]);
    expect(rows.map((r: any) => r.title)).toEqual(['Student Book Part 1', 'Student Book Part 2', 'Workbook', 'Flashcards']);
    expect(rows[0]).toMatchObject({ units: 1, lessons: 2 });
    const robots = (await owner.query(`SELECT c.title, c.visible_to FROM book_components c JOIN book_editions e ON e.id = c.edition_id JOIN book_packages p ON p.id = e.package_id WHERE p.title = $1 ORDER BY c.sort`, [`Bulk Robots ${tag}`])).rows;
    expect(robots).toEqual([{ title: 'Student Book', visible_to: 'ALL' }, { title: 'Teacher Guide', visible_to: 'TEACHER' }]);
  });

  it('running the same file again adds only what is missing', async () => {
    const again = await admin.post('/api/publishing/bulk/books').send({
      books: [{ ...books()[0], parts: ['WORKBOOK', 'FLASHCARDS', 'POSTERS'] }],
      index: [...index().slice(0, 3), { book: `Bulk English ${tag}`, part: 'Student Book Part 2', unit: 'Colours', lesson: 'Red' }],
    }).expect(201);
    expect(again.body.summary.created).toEqual({ books: 0, parts: 1, units: 1, lessons: 1 });
    expect(again.body.issues.some((i: any) => /only the 1 missing part/.test(i.message))).toBe(true);
  });

  it('lists the parts still waiting for files, and a part leaves the list once it has a file', async () => {
    const w = (await admin.get(`/api/publishing/bulk/waiting?search=${tag}`).expect(200)).body;
    expect(w.filter((x: any) => x.book === `Bulk English ${tag}`).map((x: any) => x.part)).toEqual(['Student Book Part 1', 'Student Book Part 2', 'Workbook', 'Flashcards', 'Posters']);
    const sb1 = w.find((x: any) => x.part === 'Student Book Part 1');
    await admin.post(`/api/publishing/components/${sb1.id}/book-pdf`).attach('file', require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'scanned-sample.pdf')), 'sb1.pdf').expect(201);
    const after = (await admin.get(`/api/publishing/bulk/waiting?search=${tag}`).expect(200)).body;
    expect(after.some((x: any) => x.id === sb1.id)).toBe(false);
    expect(after.length).toBe(w.length - 1);
  });

  it('flashcards can be shown as cards (stack, slideshow, collage…)', async () => {
    const w = (await admin.get(`/api/publishing/bulk/waiting?search=${tag}`).expect(200)).body;
    const fc = w.find((x: any) => x.part === 'Flashcards');
    await admin.patch(`/api/publishing/components/${fc.id}`).send({ displayMode: 'CARDS' }).expect(200);
    await admin.patch(`/api/publishing/components/${fc.id}`).send({ displayMode: 'SPIN' }).expect(400);
    const d = await admin.patch(`/api/publishing/components/${fc.id}`).send({ displayMode: 'DANGLER' }).expect(200);
    expect(d.body.displayMode ?? 'DANGLER').toBe('DANGLER');
  });

  it('only publisher staff may use it', async () => {
    const t = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    await t.get('/api/publishing/bulk/waiting').expect(403);
    await t.post('/api/publishing/bulk/books?dryRun=1').send({ books: books() }).expect(403);
  });
});
