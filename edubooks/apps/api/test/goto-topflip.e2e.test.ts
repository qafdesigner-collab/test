import { createApp, login } from './helpers';

describe('Top flip and “go to page” elements', () => {
  let app: any; let editor: any; let student: any; let part1: string; let made: string | null = null; let before: string;
  beforeAll(async () => {
    app = await createApp(); editor = await login(app, 'editor', 'Admin@12345');
    const teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01'); student = await login(app, 'student1', 'Student@123', 'SUN01');
    const ed = (await teacher.get('/api/teacher/books')).body.find((b: any) => b.title === 'KG English').editionId;
    const comp = (await student.get(`/api/reader/editions/${ed}`)).body.components[0]; part1 = comp.id; before = comp.readingDirection;
  });
  afterAll(async () => {
    if (made) await editor.delete(`/api/reader/hotspots/${made}`);
    await editor.patch(`/api/publishing/components/${part1}`).send({ readingDirection: before ?? 'AUTO' }); await app.close();
  });

  it('a flipbook can turn its pages upwards (top flip)', async () => {
    const r = await editor.patch(`/api/publishing/components/${part1}`).send({ readingDirection: 'TOP' });
    expect(r.status).toBe(200); expect(r.body.readingDirection).toBe('TOP');
  });

  it('a “go to page” area needs a page number and keeps it', async () => {
    const box = { page: 1, x: 0, y: 0.9, w: 1, h: 0.1 };
    expect((await editor.post(`/api/reader/components/${part1}/hotspots`).send({ ...box, kind: 'GOTO', data: {} })).status).toBe(400);
    expect((await editor.post(`/api/reader/components/${part1}/hotspots`).send({ ...box, kind: 'GOTO', data: { toPage: 0 } })).status).toBe(400);
    const r = await editor.post(`/api/reader/components/${part1}/hotspots`).send({ ...box, kind: 'GOTO', title: 'Contents', data: { toPage: 7, button: true, label: ' Back to contents ' } });
    expect(r.status).toBe(201); made = r.body.id;
    const seen = (await student.get(`/api/reader/components/${part1}/hotspots`)).body.find((h: any) => h.id === made);
    expect(seen).toMatchObject({ kind: 'GOTO', data: { toPage: 7, button: true, label: 'Back to contents' } });
  });

  it('a master element is kept for every page; moving it keeps that; page work cannot be one', async () => {
    expect((await editor.patch(`/api/reader/hotspots/${made}`).send({ data: { toPage: 7, button: true, label: 'Contents', everyPage: true } })).status).toBe(200);
    const get = async () => (await student.get(`/api/reader/components/${part1}/hotspots`)).body.find((h: any) => h.id === made);
    expect((await get()).data).toMatchObject({ everyPage: true, label: 'Contents' });
    expect((await editor.patch(`/api/reader/hotspots/${made}`).send({ y: 0.85 })).status).toBe(200);
    expect((await get()).data.everyPage).toBe(true);
    const d = await editor.post(`/api/reader/components/${part1}/hotspots`).send({ page: 2, x: 0.1, y: 0.1, w: 0.3, h: 0.3, kind: 'DRAW', data: { everyPage: true } });
    expect(d.status).toBe(201);
    expect((await get()) && (await student.get(`/api/reader/components/${part1}/hotspots`)).body.find((h: any) => h.id === d.body.id).data.everyPage).toBeUndefined();
    await editor.delete(`/api/reader/hotspots/${d.body.id}`);
  });
});

describe('School timeline photos follow the 2 MB photo limit', () => {
  let app: any; let teacher: any;
  beforeAll(async () => { app = await createApp(); teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01'); });
  afterAll(async () => { await app.close(); });
  const jpeg = (bytes: number) => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(bytes - 4, 7)]).toString('base64')}`;
  it('a 1.5 MB photo is accepted, a 2.1 MB photo is refused with a clear message', async () => {
    const ok = await teacher.post('/api/timeline/uploads').send({ image: jpeg(1.5 * 1048576) });
    expect(ok.status).toBe(200);
    const big = await teacher.post('/api/timeline/uploads').send({ image: jpeg(Math.round(2.1 * 1048576)) });
    expect(big.status).toBe(413); expect(big.body.message).toMatch(/Photos can be up to 2 MB/);
  });
});
