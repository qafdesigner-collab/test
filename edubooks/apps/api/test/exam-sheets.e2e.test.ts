import { INestApplication } from '@nestjs/common';
import { createApp, login } from './helpers';

describe('School exams: marks-only exams, the bulk marks sheet, and exams given online', () => {
  let app: INestApplication; let teacher: any; let student: any; let classId: string;
  beforeAll(async () => {
    app = await createApp();
    teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    student = await login(app, 'student1', 'Student@123', 'SUN01');
    classId = (await teacher.get('/api/classes?mine=true')).body[0].id;
  });
  afterAll(async () => { await app.close(); });

  it('makes marks-only exams, fills a whole term from one sheet, and shows published results to the student', async () => {
    expect((await teacher.post('/api/exams').send({ classId, title: 'Final Maths', term: 'Final term', mode: 'MARKS' })).status).toBe(400); // needs a total
    const maths = (await teacher.post('/api/exams').send({ classId, title: 'Final Maths', term: 'Final term', mode: 'MARKS', totalMarks: 50 })).body;
    const sci = (await teacher.post('/api/exams').send({ classId, title: 'Final Science', term: 'Final term', mode: 'MARKS', totalMarks: 75 })).body;
    await teacher.post('/api/exams').send({ classId, title: 'Spring quiz', term: 'Other term', mode: 'MARKS', totalMarks: 10 });
    const e = (await teacher.get(`/api/exams/${maths.id}`)).body;
    expect(e).toMatchObject({ mode: 'MARKS', totalMarks: 50, total: 50, items: [] });
    // no question paper for a marks-only exam
    expect((await teacher.put(`/api/exams/${maths.id}/items`).send({ items: [{ type: 'SHORT', prompt: 'x', marks: 1 }] })).status).toBe(400);

    const sheet = (await teacher.get(`/api/exams/sheet?classId=${classId}&term=${encodeURIComponent('Final term')}`)).body;
    expect(sheet.exams.map((x: any) => x.title)).toEqual(['Final Maths', 'Final Science']);
    expect(sheet.exams[1]).toMatchObject({ total: 75, mode: 'MARKS' });
    expect(sheet.students.length).toBeGreaterThan(1);
    const s1 = sheet.students.find((s: any) => s.username === 'student1'); const s2 = sheet.students.find((s: any) => s.username !== 'student1');

    // over the total → nothing is saved
    expect((await teacher.put('/api/exams/sheet').send({ marks: [{ examId: maths.id, studentId: s1.id, marks: 40 }, { examId: sci.id, studentId: s1.id, marks: 80 }] })).status).toBe(400);
    expect((await teacher.get(`/api/exams/sheet?examId=${maths.id}`)).body.marks).toHaveLength(0);

    const r = await teacher.put('/api/exams/sheet').send({ marks: [
      { examId: maths.id, studentId: s1.id, marks: 42.5 }, { examId: sci.id, studentId: s1.id, marks: 60 }, { examId: maths.id, studentId: s2.id, absent: true },
    ] });
    expect(r.status).toBe(200); expect(r.body).toEqual({ saved: 3, exams: 2 });
    const one = (await teacher.get(`/api/exams/sheet?examId=${maths.id}`)).body;
    expect(one.exams).toHaveLength(1);
    expect(one.marks).toEqual(expect.arrayContaining([{ examId: maths.id, studentId: s1.id, marks: 42.5, absent: false }, { examId: maths.id, studentId: s2.id, marks: null, absent: true }]));
    const m = (await teacher.get(`/api/exams/${maths.id}/marks`)).body;
    expect(m.roster.find((x: any) => x.id === s1.id)).toMatchObject({ marks: 42.5, percent: 85, grade: 'A', result: 'PASS' });

    // the total cannot go below marks already given
    expect((await teacher.patch(`/api/exams/${maths.id}`).send({ totalMarks: 40 })).status).toBe(400);
    expect((await teacher.patch(`/api/exams/${maths.id}`).send({ totalMarks: 60 })).body.total).toBe(60);

    expect((await student.get('/api/student/report')).body.exams.find((x: any) => x.id === maths.id)).toBeUndefined();
    expect((await teacher.post(`/api/exams/${maths.id}/publish`)).status).toBe(201);
    expect((await student.get('/api/student/report')).body.exams.find((x: any) => x.id === maths.id)).toMatchObject({ marks: 42.5, total: 60 });
  });

  it('gives a paper online and brings the scores back as marks', async () => {
    const ex = (await teacher.post('/api/exams').send({ classId, title: 'Online English test', term: 'Final term' })).body;
    await teacher.put(`/api/exams/${ex.id}/items`).send({ items: [
      { type: 'MCQ', prompt: 'Which is a fruit?', options: ['Apple', 'Chair'], answer: [0], marks: 4 },
      { type: 'TRUE_FALSE', prompt: 'The sun is hot.', answer: [true], marks: 4 },
    ] });
    const on = await teacher.post(`/api/exams/${ex.id}/online`).send({ timeLimitMin: 30 });
    expect(on.status).toBe(201); expect(on.body.online).toMatchObject({ status: 'PUBLISHED', handed: 0 });
    expect((await teacher.post(`/api/exams/${ex.id}/online`).send({})).status).toBe(400); // only once

    const v = (await student.get(`/api/student/homework/${on.body.online.id}`)).body;
    expect(v.items).toHaveLength(2);
    const mcq = v.items.find((i: any) => i.type === 'MCQ'); const tf = v.items.find((i: any) => i.type === 'TRUE_FALSE');
    expect((await student.post(`/api/student/homework/${on.body.online.id}/submit`).send({ answers: [{ itemId: mcq.id, response: 0 }, { itemId: tf.id, response: false }] })).status).toBe(201);

    const got = await teacher.post(`/api/exams/${ex.id}/online-scores`);
    expect(got.body).toEqual({ imported: 1, waiting: 0 });
    const s1 = (await teacher.get(`/api/exams/${ex.id}/marks`)).body.roster.find((x: any) => x.username === 'student1');
    expect(s1).toMatchObject({ marks: 4, percent: 50 });
    expect((await teacher.get('/api/exams')).body.find((x: any) => x.id === ex.id)).toMatchObject({ online: true, total: 8 });
  });
});
