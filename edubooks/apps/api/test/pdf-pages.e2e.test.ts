import { createApp, login } from './helpers';

const lib = require('../vendor/pdf-lib.min.js');

/** A 4-page print PDF: each page has 9 pt of bleed around the finished (trim) size, like an InDesign export with marks. */
async function printPdf() {
  const d = await lib.PDFDocument.create(); const font = await d.embedFont(lib.StandardFonts.Helvetica);
  for (let i = 1; i <= 4; i++) {
    const p = d.addPage([613, 860]); p.setTrimBox(9, 9, 595, 842);
    p.drawText(i === 3 ? '' : `Page ${i}`, { x: 60, y: 760, size: 24, font });
    p.drawLine({ start: { x: 0, y: 9 }, end: { x: 6, y: 9 } }); // a trim mark in the bleed
  }
  return Buffer.from(await d.save());
}

describe('Book PDF pages: bleed removed on upload, a page can be deleted', () => {
  let app: any; let admin: any; let teacher: any; let part: any; let lessonId: string;
  beforeAll(async () => {
    app = await createApp(); admin = await login(app, 'admin', 'Admin@12345'); teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
    const g = (await admin.get('/api/catalog/grades')).body; const s = (await admin.get('/api/catalog/subjects')).body;
    const pkg = (await admin.post('/api/publishing/packages').send({ title: `Print test ${Date.now()}`, gradeId: (g.items ?? g)[0].id, subjectId: (s.items ?? s)[0].id, editionLabel: '2026 Edition', editionYear: 2026, standardStructure: true })).body;
    part = (await admin.get(`/api/publishing/editions/${pkg.editionId}`)).body.components[0];
    const unit = (await admin.post(`/api/publishing/components/${part.id}/units`).send({ title: 'Unit A' })).body;
    lessonId = (await admin.post(`/api/publishing/units/${unit.id}/lessons`).send({ title: 'L', pageStart: 3, pageEnd: 4 })).body.id;
  });
  afterAll(async () => { await app.close(); });

  const pdfOf = async () => {
    const link = (await admin.get(`/api/reader/components/${part.id}/pdf`)).body;
    const r = await admin.get(link.url).buffer(true).parse((res: any, cb: any) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
    return lib.PDFDocument.load(r.body);
  };

  it('upload: every page is cut to its finished size (bleed and trim marks removed)', async () => {
    const r = await admin.post(`/api/publishing/components/${part.id}/book-pdf`).attach('file', await printPdf(), 'print.pdf');
    expect(r.status).toBe(201); expect(r.body).toMatchObject({ pages: 4, trimmed: 4 });
    const doc = await pdfOf(); const box = doc.getPage(0).getMediaBox();
    expect([box.width, box.height]).toEqual([595, 842]);
    expect((await admin.post(`/api/publishing/components/${part.id}/trim`)).body.trimmed).toBe(0); // nothing left to cut
  });

  it('a page is deleted; elements and lesson pages after it move up', async () => {
    await admin.post(`/api/reader/components/${part.id}/hotspots`).send({ page: 3, x: 0.1, y: 0.1, w: 0.2, h: 0.2, kind: 'NOTE', body: 'on the empty page' });
    await admin.post(`/api/reader/components/${part.id}/hotspots`).send({ page: 4, x: 0.1, y: 0.1, w: 0.2, h: 0.2, kind: 'NOTE', body: 'on page four' });
    expect((await teacher.post(`/api/publishing/components/${part.id}/pages/3/delete`)).status).toBe(403);
    expect((await admin.post(`/api/publishing/components/${part.id}/pages/9/delete`)).status).toBe(400);
    const r = await admin.post(`/api/publishing/components/${part.id}/pages/3/delete`);
    expect(r.status).toBe(200); expect(r.body.pages).toBe(3);
    expect((await pdfOf()).getPageCount()).toBe(3);
    const hs = (await admin.get(`/api/reader/components/${part.id}/hotspots`)).body;
    expect(hs.map((h: any) => [h.page, h.body])).toEqual([[3, 'on page four']]);
    const tree = (await admin.get(`/api/publishing/editions/${part.editionId}`)).body;
    const lesson = tree.components[0].units[0].lessons.find((l: any) => l.id === lessonId);
    expect([lesson.pageStart, lesson.pageEnd]).toEqual([3, 3]);
  });
});
