import { createApp, login, ownerPool } from './helpers';

describe('The newest sample content in the sales team’s demo schools, and Book work by class', () => {
  let app: any; let admin: any; let sales: any; let staffId = ''; const uname = `fill${Date.now() % 1e7}`;
  const o = ownerPool();
  beforeAll(async () => {
    app = await createApp(); admin = await login(app, 'admin', 'Admin@12345');
    const add = (await admin.post('/api/admin/team').send({ displayName: 'Fill Sales', username: uname, role: 'PUBLISHER_SALES' })).body;
    staffId = add.id; sales = await login(app, uname, add.password);
  });
  afterAll(async () => {
    const gone = `(SELECT id FROM schools WHERE demo_owner_id = $1)`;
    for (const t of ['access_entitlements', 'license_assignments', 'license_seats', 'license_transfers', 'license_pools', 'license_adjustments']) await o.query(`DELETE FROM ${t} WHERE school_id IN ${gone}`, [staffId]);
    await o.query(`DELETE FROM schools WHERE demo_owner_id = $1`, [staffId]);
    await o.query(`DELETE FROM audit_logs WHERE actor_user_id = $1`, [staffId]).catch(() => undefined);
    await o.query(`DELETE FROM users WHERE id = $1`, [staffId]);
    await o.end(); await app.close();
  });

  it('a sales person’s demo school gets a full class, exams, seating and book-page games — once, without copies', async () => {
    const d = (await sales.post('/api/sales/my-demo')).body;
    expect(d.school.code).toMatch(/^DEMO\d+$/);
    expect(Array.isArray((await sales.post('/api/sales/my-demo/books')).body.books)).toBe(true);
    const r = await sales.post('/api/sales/my-demo/update');
    expect(r.status).toBe(200);
    expect(r.body.added).toEqual(expect.arrayContaining(['a full class of children', 'attendance', 'puzzle, matching and memory games', 'seating plans', 'a Maths teacher (teacher2)']));
    // the sample children have no sign-in of their own, so they are not in the logins list; the Maths teacher is
    expect(r.body.logins.map((l: any) => l.username).sort()).toEqual(['parent1', 'principal', 'student1', 'student2', 'teacher', 'teacher2']);
    expect(r.body.logins.find((l: any) => l.username === 'teacher2').password).toBeTruthy();
    const S = d.school.id;
    const n = async (t: string) => Number((await o.query(`SELECT count(*) FROM ${t} WHERE school_id = $1`, [S])).rows[0].count);
    const before = { kids: await n('enrolments'), games: await n('page_hotspots'), exams: await n('exams'), seats: await n('seating_plans') };
    expect(before.kids).toBeGreaterThanOrEqual(19); expect(before.games).toBe(3); expect(before.exams).toBe(4); expect(before.seats).toBe(2);
    // a second run adds nothing
    expect((await sales.post('/api/sales/my-demo/update')).body.added).toEqual([]);
    expect({ kids: await n('enrolments'), games: await n('page_hotspots'), exams: await n('exams'), seats: await n('seating_plans') }).toEqual(before);
    // only for the sales person's own demo school
    const teacher1 = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    expect((await teacher1.post('/api/sales/my-demo/update')).status).toBe(403);
  });

  it('the super admin sees every sales demo school and updates them all in one go', async () => {
    const list = (await admin.get('/api/system/demo/sales-schools')).body;
    const mine = list.find((x: any) => x.owner === 'Fill Sales');
    expect(mine).toMatchObject({ games: true }); expect(mine.children).toBeGreaterThanOrEqual(19);
    expect((await sales.get('/api/system/demo/sales-schools')).status).toBe(403);
    expect((await admin.post('/api/system/demo/sales-schools/books')).status).toBe(200);
    const up = await admin.post('/api/system/demo/sales-schools/update');
    expect(up.status).toBe(200);
    expect(up.body.schools.find((x: any) => x.id === mine.id)).toMatchObject({ added: [] });
  });

  it('Book work by class: every child and every task, who sent it and who did not', async () => {
    const d = (await sales.get('/api/sales/my-demo')).body;
    const t = d.logins.find((l: any) => l.username === 'teacher');
    const teacher = await login(app, 'teacher', t.password, d.school.code);
    const classes = (await teacher.get('/api/reader/work/classes')).body;
    expect(classes).toHaveLength(1);
    expect(classes[0].children).toBeGreaterThanOrEqual(19); expect(classes[0].tasks).toBeGreaterThanOrEqual(3); expect(classes[0].sent).toBeGreaterThanOrEqual(5);
    const c = (await teacher.get(`/api/reader/work/classes/${classes[0].id}`)).body;
    expect(c.students.length).toBe(classes[0].children);
    expect(c.tasks.map((x: any) => x.kind)).toEqual(expect.arrayContaining(['PUZZLE', 'MATCH', 'MEMORY']));
    const puzzle = c.tasks.find((x: any) => x.kind === 'PUZZLE');
    const sent = c.works.filter((w: any) => w.taskId === puzzle.id);
    expect(sent.length).toBeGreaterThanOrEqual(2); // several children sent the puzzle; the others have not yet
    expect(sent[0]).toMatchObject({ kind: 'PUZZLE', result: { done: true } });
    // a teacher of another school cannot open this class
    const teacher1 = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    expect([403, 404]).toContain((await teacher1.get(`/api/reader/work/classes/${classes[0].id}`)).status);
    // the class view of a normal class also lists its homework
    const kg = (await teacher1.get('/api/reader/work/classes')).body.find((x: any) => x.name.startsWith('KG'));
    expect(kg).toBeTruthy();
    const view = (await teacher1.get(`/api/reader/work/classes/${kg.id}`)).body;
    expect(view.students.length).toBe(kg.children);
    expect(view.tasks.every((x: any) => ['BOOK', 'HOMEWORK'].includes(x.type))).toBe(true);
  });
});
