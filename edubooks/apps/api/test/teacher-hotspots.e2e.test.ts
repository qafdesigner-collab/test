import { createApp, login, ownerPool } from './helpers';

const IMG = `data:image/jpeg;base64,${Buffer.alloc(300, 7).toString('base64')}`;

describe('Teachers add their own elements on book pages, only for their own classes', () => {
  let app: any; let editor: any; let teacher: any; let principal: any; let student1: any; let studentB: any; let otherSchool: any;
  let part1: string; let kg: string; let kgB: string; let kgC: string; let s3: string; const made: string[] = [];
  const o = ownerPool();
  beforeAll(async () => {
    app = await createApp();
    editor = await login(app, 'editor', 'Admin@12345');
    teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01'); principal = await login(app, 'principal', 'School@12345', 'SUN01');
    student1 = await login(app, 'student1', 'Student@123', 'SUN01'); studentB = await login(app, 'student2', 'Student@123', 'SUN01');
    otherSchool = await login(app, 'teacher1', 'Teacher@12345', 'GVS02');
    const ed = (await teacher.get('/api/teacher/books')).body.find((b: any) => b.title === 'KG English').editionId;
    part1 = (await teacher.get(`/api/reader/editions/${ed}`)).body.components[0].id;
    // a second section taught by teacher1 (KG B, with studentB moved into it) and a third section teacher1 does not teach
    const { rows: [c] } = await o.query(`SELECT c.* FROM classes c JOIN schools s ON s.id = c.school_id WHERE s.code = 'SUN01' AND c.name = 'KG' LIMIT 1`);
    kg = c.id;
    const mk = async (section: string) => (await o.query(`INSERT INTO classes (publisher_id, school_id, academic_year_id, grade_id, name, section) VALUES ($1,$2,$3,$4,'KG',$5) RETURNING id`,
      [c.publisher_id, c.school_id, c.academic_year_id, c.grade_id, section])).rows[0].id;
    kgB = await mk('B-hotspot-test'); kgC = await mk('C-hotspot-test');
    const { rows: [t] } = await o.query(`SELECT user_id FROM class_teachers WHERE class_id = $1 LIMIT 1`, [kg]);
    await o.query(`INSERT INTO class_teachers (class_id, user_id, publisher_id, school_id) VALUES ($1,$2,$3,$4)`, [kgB, t.user_id, c.publisher_id, c.school_id]);
    s3 = (await o.query(`SELECT u.id FROM users u JOIN enrolments e ON e.student_id = u.id WHERE u.username = 'student2' AND e.class_id = $1`, [kg])).rows[0].id;
    await o.query(`UPDATE enrolments SET class_id = $1 WHERE student_id = $2 AND class_id = $3`, [kgB, s3, kg]);
  });
  afterAll(async () => {
    await o.query(`UPDATE enrolments SET class_id = $1 WHERE student_id = $2 AND class_id = $3`, [kg, s3, kgB]);
    await o.query(`DELETE FROM page_work WHERE hotspot_id = ANY($1::uuid[])`, [made]); await o.query(`DELETE FROM page_hotspots WHERE id = ANY($1::uuid[])`, [made]);
    await o.query(`DELETE FROM notifications WHERE kind = 'BOOK_TASK'`);
    await o.query(`DELETE FROM classes WHERE id = ANY($1::uuid[])`, [[kgB, kgC]]); await o.end();
    await app.close();
  });
  const box = { page: 2, x: 0.2, y: 0.2, w: 0.3, h: 0.2 };
  const list = async (who: any) => { const r = await who.get(`/api/reader/components/${part1}/hotspots`); if (r.status !== 200 && process.env.DBG) console.log(r.status, r.body); return r.status === 200 ? r.body : []; };

  it('a teacher adds a read-aloud area for one section; only that section’s students see it', async () => {
    expect((await teacher.post(`/api/reader/components/${part1}/hotspots`).send({ ...box, kind: 'READ', title: 'Read this' })).status).toBe(400); // no class chosen
    expect((await teacher.post(`/api/reader/components/${part1}/hotspots`).send({ ...box, kind: 'READ', classIds: [kgC] })).status).toBe(403); // not their class
    expect((await teacher.post(`/api/reader/components/${part1}/hotspots`).send({ ...box, kind: 'IMAGE', classIds: [kgB] })).status).toBe(400); // publisher-only kind
    // teachers have five kinds only: read aloud, audio, drawing area, tracing, note or meaning
    for (const kind of ['GAME', 'VIDEO', 'LINK']) expect((await teacher.post(`/api/reader/components/${part1}/hotspots`).send({ ...box, kind, url: 'https://www.youtube.com/watch?v=abc', classIds: [kgB] })).status).toBe(400);
    const au = await teacher.post(`/api/reader/components/${part1}/hotspots`).send({ ...box, page: 5, kind: 'AUDIO', body: 'Listen: the sun is hot.', classIds: [kgB] });
    expect(au.status).toBe(201); made.push(au.body.id);
    const r = await teacher.post(`/api/reader/components/${part1}/hotspots`).send({ ...box, kind: 'READ', title: 'Read this aloud', classIds: [kgB] });
    expect(r.status).toBe(201); made.push(r.body.id);

    expect((await list(studentB)).find((h: any) => h.id === r.body.id)).toMatchObject({ kind: 'READ', byTeacher: true, mine: false, teacher: expect.any(String) });
    expect((await list(student1)).some((h: any) => h.id === r.body.id)).toBe(false); // another section
    expect((await list(teacher)).find((h: any) => h.id === r.body.id)).toMatchObject({ mine: true, classIds: [kgB] });
    expect((await list(principal)).some((h: any) => h.id === r.body.id)).toBe(false);
    expect((await list(editor)).some((h: any) => h.id === r.body.id)).toBe(false);
    expect((await list(otherSchool)).some((h: any) => h.id === r.body.id)).toBe(false);
    // the students of that section are told about it
    const { rows } = await o.query(`SELECT user_id FROM notifications WHERE kind = 'BOOK_TASK' AND link LIKE $1`, [`%component=${part1}&page=2`]);
    expect(rows.map((x: any) => x.user_id)).toContain(s3);
  });

  it('a teacher can give one element to several sections and change it; nobody else can change it', async () => {
    const r = await teacher.post(`/api/reader/components/${part1}/hotspots`).send({ ...box, page: 3, kind: 'DRAW', title: 'Colour the sun', classIds: [kg, kgB] });
    expect(r.status).toBe(201); made.push(r.body.id);
    expect((await list(student1)).some((h: any) => h.id === r.body.id)).toBe(true);
    expect((await list(studentB)).some((h: any) => h.id === r.body.id)).toBe(true);
    expect((await student1.post(`/api/reader/hotspots/${r.body.id}/work`).send({ image: IMG })).status).toBe(201);
    // narrowed to KG B only: student1 no longer sees it nor can send work to it
    expect((await teacher.patch(`/api/reader/hotspots/${r.body.id}`).send({ classIds: [kgB], title: 'Colour the big sun' })).status).toBe(200);
    expect((await list(student1)).some((h: any) => h.id === r.body.id)).toBe(false);
    expect((await student1.post(`/api/reader/hotspots/${r.body.id}/work`).send({ image: IMG })).status).toBe(404);
    expect((await teacher.patch(`/api/reader/hotspots/${r.body.id}`).send({ classIds: [kgC] })).status).toBe(403);
    // the publisher, the principal and another school's teacher cannot change or delete it
    expect((await editor.patch(`/api/reader/hotspots/${r.body.id}`).send({ title: 'x' })).status).toBeGreaterThanOrEqual(403);
    expect((await editor.delete(`/api/reader/hotspots/${r.body.id}`)).status).toBeGreaterThanOrEqual(403);
    expect((await principal.delete(`/api/reader/hotspots/${r.body.id}`)).status).toBe(403);
    expect((await otherSchool.delete(`/api/reader/hotspots/${r.body.id}`)).status).toBeGreaterThanOrEqual(403);
    expect((await list(studentB)).find((h: any) => h.id === r.body.id).title).toBe('Colour the big sun');
  });

  it('a teacher cannot change or delete the publisher’s elements, and can delete their own', async () => {
    const p = await editor.post(`/api/reader/components/${part1}/hotspots`).send({ ...box, page: 4, kind: 'NOTE', body: 'publisher note' });
    expect(p.status).toBe(201); made.push(p.body.id);
    expect((await list(teacher)).find((h: any) => h.id === p.body.id)).toMatchObject({ byTeacher: false, mine: false });
    expect((await teacher.patch(`/api/reader/hotspots/${p.body.id}`).send({ body: 'changed' })).status).toBe(403);
    expect((await teacher.delete(`/api/reader/hotspots/${p.body.id}`)).status).toBe(403);
    const mine = made[0];
    expect((await teacher.delete(`/api/reader/hotspots/${mine}`)).status).toBe(200);
    expect((await list(studentB)).some((h: any) => h.id === mine)).toBe(false);
  });
});
