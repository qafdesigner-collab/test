import { createApp, login } from './helpers';

describe('The publisher team (admin, editors, sales) sees every book like a teacher', () => {
  let app: any; let sales: any; let editor: any; let teacher: any;
  beforeAll(async () => {
    app = await createApp();
    sales = await login(app, 'sales', 'Admin@12345'); editor = await login(app, 'editor', 'Admin@12345');
    teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
  });
  afterAll(async () => { await app.close(); });

  it('lists all books with parts and resources for the team, and they can open each book with its resources', async () => {
    const r = await sales.get('/api/reader/team-library');
    expect(r.status).toBe(200);
    const kg = r.body.find((b: any) => b.title === 'KG English');
    expect(kg).toMatchObject({ editionId: expect.any(String), grade: expect.any(String), parts: expect.any(Number), resources: expect.any(Number) });
    expect(kg.partList.length).toBe(kg.parts);
    expect((await editor.get('/api/reader/team-library')).body.length).toBe(r.body.length);
    // opened in the reader like a teacher: every part and the teacher resources
    const ed = (await sales.get(`/api/reader/editions/${kg.editionId}`));
    expect(ed.status).toBe(200); expect(ed.body.components.length).toBe(kg.parts);
    expect((await sales.get(`/api/reader/components/${ed.body.components[0].id}/hotspots`)).status).toBe(200);
    // sales can look but not change the book's elements
    expect((await sales.post(`/api/reader/components/${ed.body.components[0].id}/hotspots`).send({ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.2, kind: 'NOTE', body: 'x' })).status).toBe(403);
  });

  it('is only for the publisher team', async () => {
    expect((await teacher.get('/api/reader/team-library')).status).toBe(403);
  });
});
