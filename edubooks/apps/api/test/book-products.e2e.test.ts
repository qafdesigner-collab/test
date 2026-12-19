import { createApp, login } from './helpers';

describe('Every book is also a product of its own', () => {
  let app: any; let admin: any; let pkg: any; let ed2: string;
  const prod = async (q = '?withUnpublished=true&pageSize=1000') => (await admin.get(`/api/commerce/products${q}`)).body.items.find((x: any) => x.packageId === pkg.id);
  beforeAll(async () => {
    app = await createApp(); admin = await login(app, 'admin', 'Admin@12345');
    const g = (await admin.get('/api/catalog/grades')).body; const s = (await admin.get('/api/catalog/subjects')).body;
    pkg = (await admin.post('/api/publishing/packages').send({ title: `Product Book ${Date.now() % 100000}`, gradeId: (g.items ?? g)[0].id, subjectId: (s.items ?? s)[0].id, editionLabel: '2026 Edition', editionYear: 2026, standardStructure: true })).body;
  });
  afterAll(async () => { await admin.delete(`/api/publishing/packages/${pkg.id}`); await app.close(); });

  it('a draft book is not a product; publishing it makes one, on sale, with that edition', async () => {
    expect(await prod()).toBeUndefined();
    expect((await admin.post(`/api/publishing/editions/${pkg.editionId}/publish`)).status).toBe(201);
    const p = await prod();
    expect(p).toMatchObject({ kind: 'SINGLE', name: pkg.title, archived: false, bookArchived: false });
    expect(p.active).toMatchObject({ versionNo: 1, items: 1 });
    expect(await prod('?pageSize=1000')).toBeTruthy(); // offered in orders
    const full = (await admin.get(`/api/commerce/products/${p.id}`)).body;
    expect(full.versions[0].items[0].editionId).toBe(pkg.editionId);
    // bundles are still made by hand from several books
    expect((await admin.get('/api/commerce/products?kind=BUNDLE&withUnpublished=true')).status).toBe(200);
  });

  it('unticking “On sale” unpublishes it: hidden from new orders, still on the products page', async () => {
    const p = await prod();
    expect((await admin.patch(`/api/commerce/products/${p.id}`).send({ archived: true })).status).toBe(200);
    expect(await prod('?pageSize=1000')).toBeUndefined();
    expect((await prod()).archived).toBe(true);
    expect((await admin.patch(`/api/commerce/products/${p.id}`).send({ archived: false })).status).toBe(200);
    expect(await prod('?pageSize=1000')).toBeTruthy();
  });

  it('a new edition of the book moves the product to it (new version, same price)', async () => {
    const p = await prod();
    expect((await admin.patch(`/api/commerce/versions/${p.active.id}`).send({ priceMinor: 4500 })).status).toBe(200);
    const e2 = await admin.post(`/api/publishing/packages/${pkg.id}/editions`).send({ label: '2027 Edition', editionYear: 2027, cloneFromEditionId: pkg.editionId });
    expect(e2.status).toBe(201); ed2 = e2.body.id;
    expect((await admin.post(`/api/publishing/editions/${ed2}/publish`)).status).toBe(201);
    const after = await prod();
    expect(after.active).toMatchObject({ versionNo: 2, priceMinor: 4500, items: 1 });
    expect((await admin.get(`/api/commerce/products/${after.id}`)).body.versions.find((v: any) => v.status === 'ACTIVE').items[0].editionId).toBe(ed2);
  });

  it('archiving the book hides it and its product; restoring brings both back', async () => {
    expect((await admin.post(`/api/publishing/packages/${pkg.id}/archive`)).status).toBe(201);
    expect(await prod()).toBeUndefined(); // products page: archived books are hidden
    expect(await prod('?pageSize=1000')).toBeUndefined();
    expect((await prod('?includeArchived=true&pageSize=1000'))).toMatchObject({ archived: true, bookArchived: true });
    const list = (await admin.get('/api/publishing/packages?status=CURRENT&pageSize=100')).body;
    expect(list.items.some((x: any) => x.id === pkg.id)).toBe(false); expect(list.archived).toBeGreaterThan(0);
    expect((await admin.get('/api/publishing/packages?status=ARCHIVED&pageSize=100')).body.items.some((x: any) => x.id === pkg.id)).toBe(true);
    expect((await admin.post(`/api/publishing/packages/${pkg.id}/restore`)).status).toBe(201);
    expect((await prod())).toMatchObject({ archived: false, bookArchived: false });
  });

  it('a book whose product was never sold can still be deleted, product and all', async () => {
    const id = (await prod()).id;
    const r = await admin.delete(`/api/publishing/packages/${pkg.id}`); if (r.status !== 200) console.log(r.body);
    expect(r.status).toBe(200);
    expect((await admin.get(`/api/commerce/products/${id}`)).status).toBe(404);
  });
});
