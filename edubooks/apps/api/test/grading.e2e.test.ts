import { INestApplication } from '@nestjs/common';
import { createApp, login } from './helpers';

describe('A school’s own grading systems and result formulas', () => {
  let app: INestApplication; let teacher: any; let principal: any; let student: any; let classId: string;
  beforeAll(async () => {
    app = await createApp();
    teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    principal = await login(app, 'principal', 'School@12345', 'SUN01');
    student = await login(app, 'student1', 'Student@123', 'SUN01');
    classId = (await teacher.get('/api/classes?mine=true')).body[0].id;
  });
  afterAll(async () => { await principal.post('/api/grading/default').send({ id: null }); await app.close(); });

  const bands = [{ min: 85, grade: 'A+', label: 'Excellent', points: 4 }, { min: 70, grade: 'A', label: 'Very good', points: 3.5 }, { min: 50, grade: 'B', label: 'Good', points: 3 }, { min: 0, grade: 'F', label: 'Not passed', points: 0 }];

  it('school admin makes the school’s grading system; teachers make their own', async () => {
    const before = (await teacher.get('/api/grading/scales')).body;
    expect(before.builtin.bands[0]).toMatchObject({ min: 90, grade: 'A*' });
    expect((await teacher.post('/api/grading/scales').send({ name: 'School GPA', bands, schoolWide: true })).status).toBe(403);
    const bad = await principal.post('/api/grading/scales').send({ name: 'Broken', bands: [{ min: 50, grade: 'P' }, { min: 20, grade: 'F' }], schoolWide: true });
    expect(bad.status).toBe(400); expect(bad.body.message).toMatch(/0%/);
    const school = (await principal.post('/api/grading/scales').send({ name: 'School GPA', bands, passPercent: 50, schoolWide: true })).body;
    expect(school).toMatchObject({ schoolWide: true, canEdit: true });
    expect((await teacher.post('/api/grading/default').send({ id: school.id })).status).toBe(403);
    expect((await principal.post('/api/grading/default').send({ id: school.id })).body.defaultId).toBe(school.id);
    const mine = (await teacher.post('/api/grading/scales').send({ name: 'My pass / merit', bands: [{ min: 75, grade: 'Merit' }, { min: 40, grade: 'Pass' }, { min: 0, grade: 'Try again' }], passPercent: 40 })).body;
    expect(mine).toMatchObject({ schoolWide: false, mine: true });
    const t = (await teacher.get('/api/grading/scales')).body;
    expect(t.scales.find((s: any) => s.id === school.id)).toMatchObject({ canEdit: false, isDefault: true });
    expect((await teacher.put(`/api/grading/scales/${school.id}`).send({ name: 'Hack', bands })).status).toBe(403);
    expect((await principal.get('/api/grading/scales')).body.scales.find((s: any) => s.id === mine.id)).toBeUndefined(); // a teacher's own stays theirs
    expect((await teacher.get('/api/grading/default')).body).toMatchObject({ name: 'School GPA', passPercent: 50 });
  });

  it('exam grades follow the school default, or the grading system chosen for the exam', async () => {
    const ex = (await teacher.post('/api/exams').send({ classId, title: 'Grading check', mode: 'MARKS', totalMarks: 100, term: 'T9' })).body;
    const roster = (await teacher.get(`/api/exams/${ex.id}/marks`)).body.roster;
    const s1 = roster.find((r: any) => r.username === 'student1');
    await teacher.put(`/api/exams/${ex.id}/marks`).send({ marks: [{ studentId: s1.id, marks: 86 }] });
    let m = (await teacher.get(`/api/exams/${ex.id}/marks`)).body;
    expect(m.scale.name).toBe('School GPA');
    expect(m.roster.find((r: any) => r.id === s1.id)).toMatchObject({ grade: 'A+', gradeLabel: 'Excellent', points: 4 });
    const mine = (await teacher.get('/api/grading/scales')).body.scales.find((s: any) => s.mine);
    await teacher.patch(`/api/exams/${ex.id}`).send({ scaleId: mine.id });
    m = (await teacher.get(`/api/exams/${ex.id}/marks`)).body;
    expect(m.roster.find((r: any) => r.id === s1.id).grade).toBe('Merit');
    await teacher.post(`/api/exams/${ex.id}/publish`);
    expect((await student.get('/api/student/report')).body.exams.find((x: any) => x.id === ex.id)).toMatchObject({ percent: 86, grade: 'Merit' });
  });

  it('a teacher builds a result formula from exams, previews it, and publishes it to students', async () => {
    const mk = async (title: string) => (await teacher.post('/api/exams').send({ classId, title, mode: 'MARKS', totalMarks: 50, term: 'T10' })).body.id;
    const mid1 = await mk('Mid 1'); const mid2 = await mk('Mid 2'); const fin = await mk('Final');
    const sheet = (await teacher.get(`/api/exams/sheet?classId=${classId}&term=T10`)).body;
    const s1 = sheet.students.find((s: any) => s.username === 'student1'); const s2 = sheet.students.find((s: any) => s.username !== 'student1');
    await teacher.put('/api/exams/sheet').send({ marks: [
      { examId: mid1, studentId: s1.id, marks: 30 }, { examId: mid2, studentId: s1.id, marks: 40 }, { examId: fin, studentId: s1.id, marks: 45 },
      { examId: mid1, studentId: s2.id, marks: 20 }, { examId: mid2, studentId: s2.id, absent: true },
    ] });
    const parts = [
      { key: 'm1', label: 'Mid-term 1', kind: 'EXAMS', examIds: [mid1], weight: 20 },
      { key: 'm2', label: 'Mid-term 2', kind: 'EXAMS', examIds: [mid2], weight: 20 },
      { key: 'final', label: 'Final', kind: 'EXAMS', examIds: [fin], weight: 60 },
      { key: 'hw', label: 'Homework and tests', kind: 'WORK', weight: 0 },
    ];
    // a mistake in the formula is explained
    const wrong = await teacher.post('/api/grading/formulas/preview').send({ classId, name: 'Term result', parts, expression: 'max(m1, m2)*0.4 + fnal*0.6' });
    expect(wrong.status).toBe(400); expect(wrong.body.message).toMatch(/Unknown name “fnal”/);
    // weights alone
    let p = (await teacher.post('/api/grading/formulas/preview').send({ classId, name: 'Term result', parts })).body;
    expect(p.used).toBe('m1*0.2 + m2*0.2 + final*0.6');
    expect(p.results.find((r: any) => r.id === s1.id)).toMatchObject({ values: { m1: 60, m2: 80, final: 90 }, percent: 82, grade: 'A', result: 'PASS', rank: 1 });
    expect(p.results.find((r: any) => r.id === s2.id)).toMatchObject({ percent: null, result: 'INCOMPLETE' });
    // the teacher's own formula: the better mid-term counts 40%
    const f = (await teacher.post('/api/grading/formulas').send({ classId, name: 'Term result', term: 'T10', parts, expression: 'max(m1, m2)*0.4 + final*0.6', options: { emptyAsZero: true } })).body;
    expect(f.results.find((r: any) => r.id === s1.id)).toMatchObject({ percent: 86, grade: 'A+', points: 4 });
    expect(f.results.find((r: any) => r.id === s2.id)).toMatchObject({ values: { m1: 40, m2: 0, final: 0 }, percent: 16, grade: 'F', result: 'FAIL' });
    expect(f.stats).toMatchObject({ passed: 1, failed: expect.any(Number) });
    // the formula's own grading system
    const mine = (await teacher.get('/api/grading/scales')).body.scales.find((s: any) => s.mine);
    const g = (await teacher.put(`/api/grading/formulas/${f.id}`).send({ classId, name: 'Term result', term: 'T10', parts, expression: 'max(m1, m2)*0.4 + final*0.6', scaleId: mine.id, options: { emptyAsZero: true } })).body;
    expect(g.results.find((r: any) => r.id === s1.id).grade).toBe('Merit');
    expect((await teacher.get(`/api/grading/formulas?classId=${classId}`)).body.find((x: any) => x.id === f.id)).toMatchObject({ scale: 'My pass / merit', status: 'DRAFT' });

    expect((await student.get('/api/student/report')).body.results).toEqual([]);
    expect((await teacher.post(`/api/grading/formulas/${f.id}/publish`)).status).toBe(201);
    const rep = (await student.get('/api/student/report')).body.results;
    expect(rep).toHaveLength(1);
    expect(rep[0]).toMatchObject({ name: 'Term result', percent: 86, grade: 'Merit', result: 'PASS', parts: expect.arrayContaining([{ label: 'Final', percent: 90 }]) });
    // exams of another class cannot be used
    const other = await principal.get('/api/classes');
    const otherClass = other.body.find((c: any) => c.id !== classId);
    if (otherClass) expect((await principal.post('/api/grading/formulas/preview').send({ classId: otherClass.id, name: 'x', parts: [{ key: 'a', label: 'A', kind: 'EXAMS', examIds: [fin], weight: 1 }] })).status).toBe(400);
  });
});
