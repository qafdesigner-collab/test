import { createApp, login } from './helpers';

describe('Book packages: tick several books and act on them together', () => {
  let app: any; let admin: any; const made: any[] = [];
  const mk = async (title: string, standardStructure: boolean) => {
    const g = (await admin.get('/api/catalog/grades')).body; const s = (await admin.get('/api/catalog/subjects')).body;
    const r = await admin.post('/api/publishing/packages').send({ title: `${title} ${Date.now() % 100000}`, gradeId: (g.items ?? g)[0].id, subjectId: (s.items ?? s)[0].id, editionLabel: '2026 Edition', editionYear: 2026, standardStructure });
    expect(r.status).toBe(201); made.push(r.body); return r.body;
  };
  const listed = async (id: string) => (await admin.get('/api/publishing/packages?pageSize=100&status=CURRENT')).body.items.find((x: any) => x.id === id);
  beforeAll(async () => { app = await createApp(); admin = await login(app, 'admin', 'Admin@12345'); });
  afterAll(async () => { for (const p of made) await admin.delete(`/api/publishing/packages/${p.id}`); await app.close(); });

  it('publishes several drafts at once and explains the ones it could not', async () => {
    const a = await mk('Bulk A', true); const b = await mk('Bulk B', true); const empty = await mk('Bulk Empty', false);
    expect((await listed(a.id)).draftEditionId).toBe(a.editionId);
    const r = await admin.post('/api/publishing/packages/bulk').send({ ids: [a.id, b.id, empty.id], action: 'publish' });
    expect(r.status).toBe(200);
    const by = (id: string) => r.body.results.find((x: any) => x.id === id);
    expect(by(a.id).ok).toBe(true); expect(by(b.id).ok).toBe(true);
    if (by(empty.id).ok) expect(by(empty.id).message).toMatch(/published/); else expect(by(empty.id).message).toMatch(/no parts/);
    const la = await listed(a.id);
    expect(la).toMatchObject({ status: 'PUBLISHED', publishedEditionId: a.editionId, draftEditionId: null });
    expect(la.gradeId).toBeTruthy();
    // again: nothing to do, still fine
    const again = await admin.post('/api/publishing/packages/bulk').send({ ids: [a.id], action: 'publish' });
    expect(again.body.results[0]).toMatchObject({ ok: true, message: 'Already published' });
  });

  it('ticked published books make one bundle product', async () => {
    const [a, b] = made;
    const r = await admin.post('/api/commerce/products').send({ kind: 'BUNDLE', sku: `BUN-${Date.now() % 100000}`, name: 'Bulk bundle', editionIds: [a.editionId, b.editionId] });
    if (r.status !== 201) console.log(r.body); expect(r.status).toBe(201);
    const full = (await admin.get(`/api/commerce/products/${r.body.id}`)).body;
    expect(full.versions[0].items.map((i: any) => i.editionId).sort()).toEqual([a.editionId, b.editionId].sort());
    await admin.delete(`/api/commerce/products/${r.body.id}`);
  });

  it('archives and restores several books at once', async () => {
    const ids = made.map((p) => p.id);
    const r = await admin.post('/api/publishing/packages/bulk').send({ ids, action: 'archive' });
    expect(r.body).toMatchObject({ done: 3, failed: 0 });
    expect(await listed(ids[0])).toBeUndefined(); // hidden from the normal list
    expect((await admin.post('/api/publishing/packages/bulk').send({ ids, action: 'publish' })).body.failed).toBe(3);
    expect((await admin.post('/api/publishing/packages/bulk').send({ ids, action: 'restore' })).body.done).toBe(3);
    expect((await listed(ids[0])).status).toBe('PUBLISHED');
  });

  it('rejects an empty or bad request', async () => {
    expect((await admin.post('/api/publishing/packages/bulk').send({ ids: [], action: 'publish' })).status).toBe(400);
    expect((await admin.post('/api/publishing/packages/bulk').send({ ids: [made[0].id], action: 'delete' })).status).toBe(400);
  });
});

describe('Previous / next book on a book page', () => {
  let app: any; let admin: any;
  beforeAll(async () => { app = await createApp(); admin = await login(app, 'admin', 'Admin@12345'); });
  afterAll(async () => { await app.close(); });
  it('follows the order and filters of the Book packages list', async () => {
    const list = (await admin.get('/api/publishing/packages?status=CURRENT&pageSize=100')).body.items;
    expect(list.length).toBeGreaterThan(1);
    const mid = list[1];
    const r = (await admin.get(`/api/publishing/packages/${mid.id}/neighbours?status=CURRENT`)).body;
    expect(r).toMatchObject({ position: 2, total: list.length, prev: { id: list[0].id }, next: list[2] ? { id: list[2].id } : null });
    const first = (await admin.get(`/api/publishing/packages/${list[0].id}/neighbours?status=CURRENT`)).body;
    expect(first.prev).toBeNull();
    // a filter that leaves the book out: no neighbours
    expect((await admin.get(`/api/publishing/packages/${mid.id}/neighbours?search=zzzz-none`)).body).toMatchObject({ position: null, prev: null, next: null });
  });
});
