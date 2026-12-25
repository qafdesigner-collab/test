import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, login, PDF } from './helpers';
import { CURRICULUM } from '../src/academy/curriculum';
import { markOne } from '../src/academy/academy.service';

/** Right answers for a list of questions (written answers get a long enough text). */
const key = (qs: any[]) => Object.fromEntries(qs.map((x) => [x.id, x.kind === 'WRITTEN' ? 'I changed my questioning: I now wait five seconds and cold call, and more pupils answer well.' : x.answer]));

describe('Teacher Academy', () => {
  let app: INestApplication; let admin: any; let editor: any; let teacher: any; let principal: any; let course: any; let courseId: string;
  beforeAll(async () => {
    app = await createApp();
    admin = await login(app, 'admin', 'Admin@12345');
    editor = await login(app, 'editor', 'Admin@12345');
    teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    principal = await login(app, 'principal', 'School@12345', 'SUN01');
  });
  afterAll(async () => { await app.close(); });

  it('installs the built-in library once, as drafts nobody but staff can see', async () => {
    const list = (await admin.get('/api/academy/manage/courses')).body;
    expect(list).toHaveLength(CURRICULUM.length);
    expect(new Set(list.map((c: any) => c.code)).size).toBe(CURRICULUM.length);
    expect(list.every((c: any) => c.status === 'DRAFT' && c.builtIn)).toBe(true);
    courseId = list.find((c: any) => c.code === 'ETT-101').id;
    expect((await admin.post('/api/academy/library/restore').send({})).body.added).toEqual([]); // nothing duplicated
    expect((await teacher.get('/api/academy/catalogue')).body).toEqual([]);
    expect((await teacher.get(`/api/academy/courses/${courseId}`)).status).toBe(404);
    // every module has content, objectives, a journal and a quiz: no empty lessons
    course = (await admin.get(`/api/academy/manage/courses/${courseId}`)).body;
    for (const m of course.modules) {
      expect(m.lessons.length).toBeGreaterThan(0); expect(m.questions.length).toBeGreaterThan(0); expect(m.objectives.length).toBeGreaterThan(0); expect(m.journal.length).toBeGreaterThan(0);
      for (const l of m.lessons) expect(l.body.length).toBeGreaterThan(200);
    }
  });

  it('only an academic admin publishes; editors edit', async () => {
    expect((await editor.patch(`/api/academy/manage/courses/${courseId}`).send({ status: 'PUBLISHED' })).status).toBe(403);
    expect((await editor.patch(`/api/academy/manage/courses/${courseId}`).send({ hours: 12.5 })).status).toBe(200);
    expect((await principal.patch(`/api/academy/manage/courses/${courseId}`).send({ title: 'Mine' })).status).toBe(403);
    expect((await teacher.post('/api/academy/manage/courses').send({ code: 'X-1', title: 'Nope' })).status).toBe(403);
    const r = await admin.patch(`/api/academy/manage/courses/${courseId}`).send({ status: 'PUBLISHED' });
    expect(r.status).toBe(200);
    expect((await admin.get(`/api/academy/manage/courses/${courseId}`)).body.reviewedAt).toBeTruthy();
  });

  it('teachers learn in order, quizzes are marked on the server and keys stay hidden', async () => {
    const cat = (await teacher.get('/api/academy/catalogue')).body;
    expect(cat.map((c: any) => c.code)).toEqual(['ETT-101']);
    const c = (await teacher.get(`/api/academy/courses/${courseId}`)).body;
    expect(JSON.stringify(c.modules.map((m: any) => m.quiz))).not.toContain('"answer"');
    expect(c.final.some((x: any) => 'answer' in x)).toBe(false);
    const [m1, m2] = c.modules;
    expect(m1.lessons[1].locked).toBe(true);
    expect((await teacher.post(`/api/academy/lessons/${m1.lessons[1].id}/complete`)).status).toBe(400);
    expect((await teacher.post(`/api/academy/courses/${courseId}/final`).send({ answers: {} })).status).toBe(400);
    for (const l of m1.lessons) expect((await teacher.post(`/api/academy/lessons/${l.id}/complete`)).status).toBe(200);
    expect((await teacher.post(`/api/academy/lessons/${m2.lessons[0].id}/complete`)).status).toBe(400); // quiz of module 1 first
    const adminM1 = course.modules[0].questions;
    const wrong = Object.fromEntries(adminM1.map((x: any) => [x.id, x.kind === 'MULTI' || x.kind === 'MATCH' ? [9] : 3]));
    const fail = (await teacher.post(`/api/academy/courses/${courseId}/modules/${m1.id}/quiz`).send({ answers: wrong })).body;
    expect(fail.status).toBe('FAILED');
    expect(fail.results[0].answer).toBeUndefined(); // no key after a fail
    const pass = (await teacher.post(`/api/academy/courses/${courseId}/modules/${m1.id}/quiz`).send({ answers: key(adminM1) })).body;
    expect(pass).toMatchObject({ status: 'PASSED', score: 100 });
    const after = (await teacher.get(`/api/academy/courses/${courseId}`)).body;
    expect(after.modules[1].lessons[0].locked).toBe(false);
    expect(after.progress).toBeGreaterThan(0);
  });

  it('marks matching and multi-answer questions fairly', () => {
    expect(markOne({ kind: 'MATCH', answer: [1, 0, 2], options: {}, points: 3 }, [1, 0, 0])).toBe(2);
    expect(markOne({ kind: 'MULTI', answer: [0, 2], options: [], points: 2 }, [2, 0])).toBe(2);
    expect(markOne({ kind: 'MULTI', answer: [0, 2], options: [], points: 2 }, [0])).toBe(0);
    expect(markOne({ kind: 'TF', answer: 1, options: [], points: 1 }, 1)).toBe(1);
    expect(markOne({ kind: 'WRITTEN', answer: null, options: [], points: 5 }, 'x')).toBeNull();
  });

  it('finishes with a final assessment, a marked written answer, an approved assignment and a verifiable certificate', async () => {
    for (const [i, m] of course.modules.entries()) {
      const c = (await teacher.get(`/api/academy/courses/${courseId}`)).body;
      for (const l of c.modules[i].lessons) if (!l.completedAt) expect((await teacher.post(`/api/academy/lessons/${l.id}/complete`)).status).toBe(200);
      if (!c.modules[i].quizResult || c.modules[i].quizResult.status !== 'PASSED') expect((await teacher.post(`/api/academy/courses/${courseId}/modules/${m.id}/quiz`).send({ answers: key(m.questions) })).body.status).toBe('PASSED');
    }
    const short = { ...key(course.final), [course.final.find((x: any) => x.kind === 'WRITTEN').id]: 'ok' };
    expect((await teacher.post(`/api/academy/courses/${courseId}/final`).send({ answers: short })).status).toBe(400);
    const fin = (await teacher.post(`/api/academy/courses/${courseId}/final`).send({ answers: key(course.final) })).body;
    expect(fin.status).toBe('PENDING');
    expect((await teacher.post(`/api/academy/courses/${courseId}/final`).send({ answers: key(course.final) })).status).toBe(400); // waiting to be marked

    const q = (await principal.get('/api/academy/grading')).body;
    const att = q.attempts.find((a: any) => a.courseId === courseId);
    const w = att.questions.find((x: any) => x.kind === 'WRITTEN');
    expect((await principal.post(`/api/academy/grading/attempts/${att.id}`).send({ marks: { [w.id]: 99 } })).status).toBe(400);
    expect((await principal.post(`/api/academy/grading/attempts/${att.id}`).send({ marks: { [w.id]: w.points }, feedback: 'Clear and specific.' })).body.status).toBe('PASSED');
    expect((await teacher.get(`/api/academy/courses/${courseId}`)).body.certificate).toBeNull(); // the assignment is still missing

    const up = await teacher.post('/api/academy/my/files').attach('file', PDF, 'plan.pdf');
    expect(up.status).toBe(200);
    expect((await teacher.post('/api/academy/my/files').attach('file', Buffer.from('MZ fake exe'), 'x.pdf')).status).toBe(400);
    expect((await teacher.put(`/api/academy/courses/${courseId}/submission`).send({ text: 'My lesson plan and reflection.', fileId: up.body.id })).status).toBe(200);
    const sub = (await principal.get('/api/academy/grading')).body.work.find((x: any) => x.courseId === courseId);
    expect((await principal.post(`/api/academy/grading/submissions/${sub.id}`).send({ status: 'REDO' })).status).toBe(400); // needs feedback
    expect((await principal.post(`/api/academy/grading/submissions/${sub.id}`).send({ status: 'APPROVED', feedback: 'Well evidenced.' })).status).toBe(200);
    const done = (await teacher.get(`/api/academy/courses/${courseId}`)).body;
    expect(done.progress).toBe(100); expect(done.certificate.number).toMatch(/^KGA-\d{4}-[0-9A-F]{8}$/);
    expect((await principal.get(`/api/academy/files/${up.body.id}`)).status).toBe(200);

    const v = await request(app.getHttpServer()).get(`/api/academy/verify/${done.certificate.number.toLowerCase()}`);
    expect(v.body).toMatchObject({ found: true, valid: true, name: 'Sample Teacher', course: 'Foundations of Effective Teaching', hours: 12.5, school: 'Sunrise Grammar School' });
    expect((await request(app.getHttpServer()).get('/api/academy/verify/KGA-0000-NOPE')).body).toEqual({ found: false });
    const cert = (await teacher.get(`/api/academy/certificates/${done.certificate.id}`)).body;
    expect(cert.settings.certNote).toMatch(/not a government approval/);
    expect((await admin.post(`/api/academy/admin/certificates/${done.certificate.id}/revoke`).send({})).status).toBe(200);
    expect((await request(app.getHttpServer()).get(`/api/academy/verify/${done.certificate.number}`)).body.valid).toBe(false);
    await admin.post(`/api/academy/admin/certificates/${done.certificate.id}/revoke`).send({ revoked: false });
    const dash = (await teacher.get('/api/academy/me/dashboard')).body;
    expect(dash.completed).toHaveLength(1); expect(dash.hours).toBe(12.5);
  });

  it('keeps notes private and saves journal answers and ratings', async () => {
    const m = course.modules[0];
    const n = (await teacher.post('/api/academy/notes').send({ courseId, moduleId: m.id, kind: 'JOURNAL', prompt: 0, text: 'First answer' })).body;
    await teacher.post('/api/academy/notes').send({ courseId, moduleId: m.id, kind: 'JOURNAL', prompt: 0, text: 'Second answer' });
    const mine = (await teacher.get('/api/academy/me/notes')).body.filter((x: any) => x.kind === 'JOURNAL');
    expect(mine).toHaveLength(1); expect(mine[0].text).toBe('Second answer');
    expect((await principal.patch(`/api/academy/notes/${n.id}`).send({ text: 'x' })).status).toBe(403);
    expect((await teacher.put(`/api/academy/courses/${courseId}/review`).send({ stars: 5, text: 'Practical and clear.' })).status).toBe(200);
    expect((await teacher.get(`/api/academy/courses/${courseId}`)).body.rating).toEqual({ avg: 5, n: 1 });
  });

  it('school admins assign courses, copy and edit their own, hide library courses and see compliance', async () => {
    const staff = (await principal.get('/api/academy/school/staff')).body;
    const t = staff.find((s: any) => s.name === 'Sample Teacher');
    expect((await principal.patch(`/api/academy/school/staff/${t.id}`).send({ department: 'English', role: 'PRIMARY_TEACHER' })).status).toBe(200);
    expect((await principal.post('/api/academy/school/assign').send({ courseId, target: 'DEPARTMENT', value: 'english', mandatory: true, dueOn: '2030-01-31' })).status).toBe(201);
    const rep = (await principal.get('/api/academy/school/report')).body;
    expect(rep.teachers.find((x: any) => x.id === t.id)).toMatchObject({ mandatory: 1, mandatoryDone: 1, completed: 1, certificates: 1 });
    expect(rep.departments.find((d: any) => d.name === 'English').compliance).toBe(100);
    expect((await teacher.get('/api/academy/me/dashboard')).body.assigned[0]).toMatchObject({ mandatory: true, due: '2030-01-31' });

    const copy = (await principal.post(`/api/academy/manage/courses/${courseId}/copy`)).body;
    const mine = (await principal.get(`/api/academy/manage/courses/${copy.id}`)).body;
    expect(mine.editable).toBe(true); expect(mine.status).toBe('DRAFT'); expect(mine.modules).toHaveLength(course.modules.length);
    expect((await principal.patch(`/api/academy/manage/modules/${mine.modules[0].id}`).send({ title: 'How children learn' })).status).toBe(200);
    expect((await principal.delete(`/api/academy/manage/lessons/${mine.modules[0].lessons[2].id}`)).status).toBe(200);
    expect((await principal.patch(`/api/academy/manage/courses/${copy.id}`).send({ status: 'PUBLISHED' })).status).toBe(200); // a school admin publishes their own
    const cat = (await teacher.get('/api/academy/catalogue')).body.map((c: any) => c.id);
    expect(cat).toContain(copy.id); expect(cat).not.toContain(courseId); // the original is hidden for this school
    const other = await login(app, 'principal', 'School@12345', 'GVS02');
    expect((await other.get(`/api/academy/manage/courses/${copy.id}`)).status).toBe(404);
    expect((await other.delete(`/api/academy/manage/courses/${copy.id}`)).status).toBe(404);
    expect((await principal.post(`/api/academy/school/hidden/${courseId}`).send({ hidden: false })).status).toBe(200);
    expect((await principal.post('/api/academy/manage/courses/' + copy.id + '/questions').send({ kind: 'MCQ', prompt: 'Pick one', options: ['a'], answer: 0 })).status).toBe(400);
    expect((await principal.post('/api/academy/manage/courses/' + copy.id + '/questions').send({ kind: 'MATCH', prompt: 'Match', options: { left: ['a', 'b'], right: ['1', '2'] }, answer: [1, 0] })).status).toBe(201);
    expect((await principal.delete(`/api/academy/manage/courses/${copy.id}`)).status).toBe(200);
  });

  it('keeps local policies separate and only publishes checked ones', async () => {
    expect((await principal.post('/api/academy/policies').send({ title: 'Our safeguarding contacts', status: 'PUBLISHED' })).status).toBe(400);
    expect((await principal.post('/api/academy/policies').send({ title: 'Our safeguarding contacts', body: 'Designated lead: …', source: 'School policy v3', status: 'PUBLISHED', verified: true })).status).toBe(201);
  });

  it('shows the sales team the academy as teachers see it, and nothing else', async () => {
    const sales = await login(app, 'sales', 'Admin@12345');
    expect((await sales.get('/api/academy/catalogue')).body.map((c: any) => c.code)).toContain('ETT-101');
    expect((await sales.get(`/api/academy/courses/${courseId}`)).status).toBe(200);
    for (const p of ['/api/academy/admin/report', '/api/academy/school/report', '/api/academy/manage/courses', '/api/academy/grading']) expect((await sales.get(p)).status).toBe(403);
    const student = await login(app, 'student1', 'Student@123', 'SUN01');
    expect((await student.get('/api/academy/catalogue')).status).toBe(403);
    expect((await principal.get('/api/academy/catalogue')).status).toBe(403); // the academy is for teachers
  });

  it('removes a built-in course for good until it is restored', async () => {
    expect((await admin.delete(`/api/academy/manage/courses/${courseId}`)).status).toBe(200);
    expect((await admin.post('/api/academy/library/restore').send({ codes: ['NOPE'] })).body.added).toEqual([]);
    expect((await admin.get('/api/academy/manage/courses')).body.find((c: any) => c.code === 'ETT-101')).toBeUndefined();
    // the certificate survives with its own copy of the details
    const certs = (await admin.get('/api/academy/admin/report')).body.certificates;
    expect(certs.find((c: any) => c.code === 'ETT-101')).toBeTruthy();
    expect((await admin.post('/api/academy/library/restore').send({ codes: ['ETT-101'] })).body.added).toEqual(['ETT-101']);
  });
});
