import { createApp, login } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';

describe('Die lines for danglers, and page elements in a new edition', () => {
  let app: any; let admin: any; let pkg: any; let comp: any;
  beforeAll(async () => {
    app = await createApp(); admin = await login(app, 'admin', 'Admin@12345');
    const g = (await admin.get('/api/catalog/grades')).body; const s = (await admin.get('/api/catalog/subjects')).body;
    pkg = (await admin.post('/api/publishing/packages').send({ title: `Dangler Book ${Date.now() % 100000}`, gradeId: (g.items ?? g)[0].id, subjectId: (s.items ?? s)[0].id, editionLabel: '2026 Edition', editionYear: 2026, standardStructure: true })).body;
    comp = (await admin.get(`/api/publishing/editions/${pkg.editionId}`)).body.components[0];
  });
  afterAll(async () => { await admin.delete(`/api/publishing/packages/${pkg.id}`); await app.close(); });

  it('a part keeps its die line (mask + place on the page) and can drop it', async () => {
    const dl = { mask: PNG, x: 0.1, y: 0.05, w: 0.8, h: 0.6, mirrorBack: true, name: 'round.pdf' };
    const r = await admin.patch(`/api/publishing/components/${comp.id}`).send({ displayMode: 'DANGLER', dieLine: dl });
    expect(r.status).toBe(200); expect(r.body.dieLine).toMatchObject(dl);
    expect((await admin.patch(`/api/publishing/components/${comp.id}`).send({ dieLine: { ...dl, mask: 'data:image/svg+xml;base64,AAAA' } })).status).toBe(400);
    expect((await admin.patch(`/api/publishing/components/${comp.id}`).send({ dieLine: { ...dl, w: 0 } })).status).toBe(400);
    // back pages can have their own place on the page
    const withBack = await admin.patch(`/api/publishing/components/${comp.id}`).send({ dieLine: { ...dl, back: { x: 0.12, y: 0.05, w: 0.8, h: 0.6 } } });
    expect(withBack.status).toBe(200); expect(withBack.body.dieLine.back).toEqual({ x: 0.12, y: 0.05, w: 0.8, h: 0.6 });
    expect((await admin.patch(`/api/publishing/components/${comp.id}`).send({ dieLine: { ...dl, back: { x: 0.1, y: 0.1, w: 9, h: 0.5 } } })).status).toBe(400);
    expect((await admin.patch(`/api/publishing/components/${comp.id}`).send({ dieLine: dl })).status).toBe(200);
    const ed = (await admin.get(`/api/publishing/editions/${pkg.editionId}`)).body.components.find((c: any) => c.id === comp.id);
    expect(ed.dieLine.x).toBe(0.1);
  });

  it('a new edition copied from this one keeps the page elements and the die line', async () => {
    const h = await admin.post(`/api/reader/components/${comp.id}/hotspots`).send({ page: 2, x: 0.2, y: 0.2, w: 0.2, h: 0.2, kind: 'LINK', title: 'Song link', url: 'https://example.com/song' });
    expect(h.status).toBe(201);
    const e2 = await admin.post(`/api/publishing/packages/${pkg.id}/editions`).send({ label: '2027 Edition', editionYear: 2027, cloneFromEditionId: pkg.editionId });
    expect(e2.status).toBe(201);
    const c2 = (await admin.get(`/api/publishing/editions/${e2.body.id}`)).body.components.find((c: any) => c.type === comp.type && c.title === comp.title);
    expect(c2.dieLine).toMatchObject({ x: 0.1, mirrorBack: true });
    const hs = (await admin.get(`/api/reader/components/${c2.id}/hotspots`)).body;
    expect(hs.find((x: any) => x.title === 'Song link')).toMatchObject({ page: 2, kind: 'LINK' });
    // removing the die line
    expect((await admin.patch(`/api/publishing/components/${comp.id}`).send({ dieLine: null })).body.dieLine).toBeNull();
  });
});
