/* Story library: the publisher uploads a story with resources and gives it to a school; the school turns it on
   for a grade; the teacher assigns it; the student watches it; files open only for those who may see the story. */
import { INestApplication } from '@nestjs/common';
import { createApp, login, ownerPool } from './helpers';

let app: INestApplication;
beforeAll(async () => { app = await createApp(); });
afterAll(async () => { await app?.close(); });

async function upload(agent: any, name: string, buf: Buffer) {
  const st = (await agent.post('/api/uploads').send({ name, size: buf.length, key: `${name}|${buf.length}|${Math.random()}` }).expect(201)).body;
  await agent.put(`/api/uploads/${st.id}/0`).set('Content-Type', 'application/octet-stream').send(buf).expect(200);
  return st.id as string;
}
const mp4 = (n: number) => Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(200 + n, n)]);
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

describe('Story library', () => {
  it('goes from the publisher to the school, the teacher and the student', async () => {
    const admin = await login(app, 'admin', 'Admin@12345');
    const principal = await login(app, 'principal', 'School@12345', 'SUN01');
    const teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    const student = await login(app, 'student1', 'Student@123', 'SUN01');

    // the student's class (taught by teacher1) and its grade
    const pool = ownerPool();
    const { rows: [cls] } = await pool.query(`SELECT c.id, c.grade_id FROM classes c JOIN enrolments e ON e.class_id = c.id JOIN users u ON u.id = e.student_id
      JOIN class_teachers t ON t.class_id = c.id JOIN users tu ON tu.id = t.user_id WHERE u.username = 'student1' AND tu.username = 'teacher1' AND c.grade_id IS NOT NULL LIMIT 1`);
    const { rows: [sun] } = await pool.query(`SELECT id FROM schools WHERE code = 'SUN01'`);
    const { rows: [otherGrade] } = await pool.query(`SELECT id FROM grades WHERE id <> $1 LIMIT 1`, [cls.grade_id]);
    await pool.end();
    expect(cls).toBeTruthy();

    // 1. the publisher makes the story: details, the story video, a worksheet and a teachers-only guide
    let s = (await admin.post('/api/publishing/stories').send({ title: 'Camel in the Desert', language: 'Arabic', level: 'Level 1', tags: ['Animals'], emoji: '🐫' }).expect(201)).body;
    expect(s).toMatchObject({ title: 'Camel in the Desert', published: false, resources: 0 });
    await admin.patch(`/api/publishing/stories/${s.id}`).send({ published: true }).expect(400); // no story file yet
    await admin.post(`/api/publishing/stories/${s.id}/files`).send({ uploadId: await upload(admin, 'camel.mp4', mp4(1)), main: true }).expect(201);
    await admin.post(`/api/publishing/stories/${s.id}/files`).send({ uploadId: await upload(admin, 'Worksheet camel.pdf', pdf) }).expect(201);
    const guide = (await admin.post(`/api/publishing/stories/${s.id}/files`).send({ uploadId: await upload(admin, 'guide.mp4', mp4(2)), title: 'Teacher guide', audience: 'TEACHER' }).expect(201)).body;
    s = (await admin.patch(`/api/publishing/stories/${s.id}`).send({ published: true }).expect(200)).body;
    expect(s.resourcesList.map((r: any) => [r.title, r.isMain, r.audience])).toEqual([['Story', true, 'ALL'], ['Worksheet camel', false, 'ALL'], ['Teacher guide', false, 'TEACHER']]);
    const mainAsset = s.resourcesList[0].assetId;

    // not given to any school yet: the school does not see it, and its files do not open
    expect((await principal.get('/api/school/stories').expect(200)).body.find((x: any) => x.id === s.id)).toBeUndefined();
    await student.get(`/api/assets/${mainAsset}/link`).expect(403);

    // 2. given to SUN01 for the class's grade only
    s = (await admin.put(`/api/publishing/stories/${s.id}/access`).send({ allSchools: false, gradeIds: [], schools: [{ schoolId: sun.id, gradeIds: [cls.grade_id] }] }).expect(200)).body;
    expect(s.access).toHaveLength(1);
    const offered = (await principal.get('/api/school/stories').expect(200)).body.find((x: any) => x.id === s.id);
    expect(offered.allowedGrades.map((g: any) => g.id)).toEqual([cls.grade_id]);
    expect(offered.on).toEqual([]);
    // not yet turned on: teachers and students don't see it
    expect((await student.get('/api/student/stories').expect(200)).body).toEqual([]);
    await student.get(`/api/stories/${s.id}`).expect(404);

    // 3. the school turns it on for the grade (another grade is refused)
    if (otherGrade) await principal.put(`/api/school/stories/${s.id}`).send({ grades: [{ gradeId: otherGrade.id, classIds: [] }] }).expect(400);
    await principal.put(`/api/school/stories/${s.id}`).send({ grades: [{ gradeId: cls.grade_id, classIds: [cls.id] }] }).expect(200);
    await teacher.put(`/api/school/stories/${s.id}`).send({ grades: [] }).expect(403);

    // 4. the teacher sees it for the class, opens the teachers-only guide, and assigns it
    const tl = (await teacher.get('/api/teacher/stories').expect(200)).body;
    const myClass = tl.find((c: any) => c.id === cls.id);
    expect(myClass.stories.map((x: any) => x.id)).toContain(s.id);
    await teacher.get(`/api/assets/${guide.assetId}/link`).expect(200);
    await teacher.post(`/api/teacher/stories/${s.id}/assign`).send({ classId: cls.id, dueAt: new Date(Date.now() + 3 * 86400_000).toISOString() }).expect(201);

    // 5. the student: on the shelf, assigned; the story opens, the teachers-only guide does not
    const shelf = (await student.get('/api/student/stories').expect(200)).body;
    expect(shelf).toHaveLength(1); expect(shelf[0]).toMatchObject({ id: s.id, assigned: true, percent: 0 });
    const v = (await student.get(`/api/stories/${s.id}`).expect(200)).body;
    expect(v.main).toMatchObject({ ext: 'mp4' });
    expect(v.resourcesList.map((r: any) => r.title)).toEqual(['Worksheet camel']);
    await student.get(`/api/assets/${mainAsset}/link`).expect(200);
    await student.get(`/api/assets/${guide.assetId}/link`).expect(403);
    await student.post(`/api/student/stories/${s.id}/progress`).send({ percent: 40 }).expect(201);
    await student.post(`/api/student/stories/${s.id}/progress`).send({ percent: 20 }).expect(201); // never goes back
    await student.post(`/api/student/stories/${s.id}/progress`).send({ percent: 95 }).expect(201);
    const res = (await teacher.get(`/api/teacher/stories/${s.id}/results?classId=${cls.id}`).expect(200)).body;
    const me = res.find((r: any) => r.percent === 95);
    expect(me.finishedAt).toBeTruthy();

    // 6. the publisher unpublishes it: gone for the school and the student
    await admin.patch(`/api/publishing/stories/${s.id}`).send({ published: false }).expect(200);
    expect((await student.get('/api/student/stories').expect(200)).body).toEqual([]);
    await student.get(`/api/assets/${mainAsset}/link`).expect(403);
    // schools cannot change the library
    await principal.post('/api/publishing/stories').send({ title: 'Nope' }).expect(403);
    await admin.delete(`/api/publishing/stories/${s.id}`).expect(200);
  });
});
