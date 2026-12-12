import { INestApplication } from '@nestjs/common';
import { cleanPlan } from '../src/seating/seating.controller';
import { createApp, login } from './helpers';

describe('Class teacher and seating plans', () => {
  let app: INestApplication; let teacher: any; let principal: any; let student: any; let other: any; let classId: string; let me: string; let otherId: string; let roster: any[]; let before: any[];
  const room = { w: 80, h: 60 };
  const items = [{ id: 'b', type: 'board', x: 25, y: 0.5, w: 30, h: 2, rot: 0, seats: 0 }, { id: 'd1', type: 'desk', x: 10, y: 15, w: 12, h: 4.5, rot: 0, seats: 2 }, { id: 'r1', type: 'round', x: 40, y: 30, w: 12, h: 12, rot: 0, seats: 6 }];
  beforeAll(async () => {
    app = await createApp();
    teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    principal = await login(app, 'principal', 'School@12345', 'SUN01');
    student = await login(app, 'student1', 'Student@123', 'SUN01');
    classId = (await teacher.get('/api/classes?mine=true')).body[0].id;
    before = (await teacher.get(`/api/classes/${classId}`)).body.teachers;
    me = before.find((t: any) => t.displayName === 'Sample Teacher')?.id ?? before[0].id;
    roster = (await teacher.get(`/api/classes/${classId}`)).body.roster;
    const u = `seat${Date.now() % 100000}`;
    await principal.post('/api/school/users').send({ role: 'TEACHER', users: [{ displayName: 'Seating Test Teacher', username: u, password: 'Seating@12345' }] });
    otherId = (await principal.get('/api/classes/staff')).body.find((t: any) => t.displayName === 'Seating Test Teacher').id;
    other = await login(app, u, 'Seating@12345', 'SUN01');
  });
  afterAll(async () => {
    await principal.post(`/api/classes/${classId}/class-teacher`).send({ userId: me });
    await principal.post(`/api/classes/${classId}/teachers`).send({ teachers: before.map((t: any) => ({ userId: t.id, subjectId: t.subjectId })) });
    await app.close();
  });

  it('only the school admin chooses the class teacher; the class teacher then manages the class', async () => {
    await principal.post(`/api/classes/${classId}/class-teacher`).send({ userId: null });
    expect((await teacher.get(`/api/classes/${classId}/unplaced`)).status).toBe(403);
    expect((await teacher.post(`/api/classes/${classId}/class-teacher`).send({ userId: me })).status).toBe(403);
    expect((await principal.post(`/api/classes/${classId}/class-teacher`).send({ userId: me })).status).toBe(201);
    const c = (await teacher.get(`/api/classes/${classId}`)).body;
    expect(c).toMatchObject({ isClassTeacher: true, canManage: true, classTeacherId: me });
    expect((await teacher.get(`/api/classes/${classId}/unplaced`)).status).toBe(200);
    // the class teacher adds a subject teacher; the class teacher stays even when left out
    expect((await teacher.post(`/api/classes/${classId}/teachers`).send({ teachers: [{ userId: otherId }] })).status).toBe(201);
    const t = (await teacher.get(`/api/classes/${classId}`)).body.teachers.map((x: any) => x.id);
    expect(t).toEqual(expect.arrayContaining([me, otherId]));
    // a subject teacher cannot manage the class
    expect((await other.post(`/api/classes/${classId}/students`).send({ studentIds: [] })).status).toBe(403);
    expect((await other.get(`/api/classes/${classId}`)).body).toMatchObject({ isClassTeacher: false, canManage: false });
  });

  it('teachers keep their own plans; the class teacher sees all and chooses the class plan; students see their seat', async () => {
    const seats = { 'd1:0': roster[0].id, 'd1:1': roster[1].id, 'r1:9': roster[2].id, 'zz:0': roster[2].id };
    const mine = (await other.post('/api/seating').send({ classId, name: 'Maths room', room, items, seats })).body;
    expect(mine).toMatchObject({ name: 'Maths room', mine: true, canEdit: true, isMain: false, canSetMain: false });
    expect(Object.keys(mine.seats)).toEqual(['d1:0', 'd1:1']); // seats that do not exist are dropped
    expect((await other.post(`/api/seating/${mine.id}/main`).send({ on: true })).status).toBe(403);

    const ct = (await teacher.post('/api/seating').send({ classId, name: 'Class plan', room, items, seats: { 'r1:0': roster[0].id }, main: true })).body;
    expect(ct.isMain).toBe(true);
    const list = (await teacher.get(`/api/seating?classId=${classId}`)).body;
    expect(list.manager).toBe(true);
    expect(list.plans.map((p: any) => p.name)).toEqual(expect.arrayContaining(['Maths room', 'Class plan']));
    // the subject teacher sees their own and the class plan, and can open (not change) the class plan
    const theirs = (await other.get(`/api/seating?classId=${classId}`)).body.plans;
    expect(theirs.every((p: any) => p.mine || p.isMain)).toBe(true);
    expect((await other.get(`/api/seating/${ct.id}`)).body.canEdit).toBe(false);
    expect((await other.put(`/api/seating/${ct.id}`).send({ classId, name: 'Hack', room, items })).status).toBe(403);
    // the class teacher can change another teacher's plan
    expect((await teacher.put(`/api/seating/${mine.id}`).send({ classId, name: 'Maths room 2', room, items, seats: {} })).body.name).toBe('Maths room 2');
    // the school admin sees every class with its class teacher and class plan
    const ov = (await principal.get('/api/seating/overview')).body.find((c: any) => c.id === classId);
    expect(ov).toMatchObject({ classTeacherId: me, main: expect.objectContaining({ name: 'Class plan' }) });
    // the student sees the class plan with their seat
    const s = (await student.get('/api/seating/mine')).body;
    expect(s.name).toBe('Class plan');
    expect(s.seats['r1:0']).toBe(roster[0].id);
    expect((await student.get(`/api/seating?classId=${classId}`)).status).toBe(403);
    await teacher.delete(`/api/seating/${mine.id}`); await teacher.delete(`/api/seating/${ct.id}`);
  });

  it('cleans what is saved', () => {
    const p = cleanPlan({ w: 5000, h: 'x' }, [{ id: 'a', type: 'desk', x: 9999, y: 1, w: 12, h: 4, rot: 97, seats: 40 }, { id: 'a', type: 'desk' }, { id: 'bad id!', type: 'desk' }, { id: 'c', type: 'spaceship' }],
      { 'a:3': 's1', 'a:99': 's2', 'a:4': 's1' }, new Set(['s1', 's2']));
    expect(p.room).toEqual({ w: 300, h: 60 });
    expect(p.items).toHaveLength(1);
    expect(p.items[0]).toMatchObject({ seats: 12, rot: 90, x: 294 });
    expect(p.seats).toEqual({ 'a:3': 's1' });
  });
});
