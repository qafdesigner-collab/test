import { createApp, login } from './helpers';

describe('Intro pages: the publisher says which PDF page is the book\'s page 1', () => {
  let app: any; let admin: any; let teacher: any; let student: any; let ed: string; let part: any;
  beforeAll(async () => {
    app = await createApp(); admin = await login(app, 'admin', 'Admin@12345');
    teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01'); student = await login(app, 'student1', 'Student@123', 'SUN01');
    ed = (await teacher.get('/api/teacher/books')).body.find((b: any) => b.title === 'KG English').editionId;
    part = (await teacher.get(`/api/reader/editions/${ed}`)).body.components.find((c: any) => c.hasPdf && c.pageCount >= 3);
  });
  afterAll(async () => { await admin.patch(`/api/publishing/components/${part.id}`).send({ firstPage: 1 }); await app.close(); });

  it('starts at the first PDF page until the publisher changes it', async () => {
    expect(part.firstPage).toBe(1);
  });

  it('saves page 1 and every reader gets it', async () => {
    const r = await admin.patch(`/api/publishing/components/${part.id}`).send({ firstPage: 3 });
    expect(r.status).toBe(200); expect(r.body.firstPage).toBe(3);
    for (const who of [teacher, student]) expect((await who.get(`/api/reader/editions/${ed}`)).body.components.find((c: any) => c.id === part.id).firstPage).toBe(3);
  });

  it('refuses a page 1 beyond the end of the PDF, or below 1, and teachers cannot change it', async () => {
    expect((await admin.patch(`/api/publishing/components/${part.id}`).send({ firstPage: part.pageCount + 1 })).status).toBe(400);
    expect((await admin.patch(`/api/publishing/components/${part.id}`).send({ firstPage: 0 })).status).toBe(400);
    expect((await teacher.patch(`/api/publishing/components/${part.id}`).send({ firstPage: 2 })).status).toBe(403);
  });
});
