import sharp from 'sharp';
import { createApp, login, ownerPool } from './helpers';

describe('Book covers: up to 10 MB, made small automatically', () => {
  let app: any; let admin: any; let pkg: string; let before: any;
  const o = ownerPool();
  beforeAll(async () => {
    app = await createApp(); admin = await login(app, 'admin', 'Admin@12345');
    const { rows: [p] } = await o.query(`SELECT id, cover_key, cover_mime, cover_version FROM book_packages WHERE title = 'KG English' LIMIT 1`); pkg = p.id; before = p;
  });
  afterAll(async () => {
    await o.query(`UPDATE book_packages SET cover_key = $2, cover_mime = $3, cover_version = $4 WHERE id = $1`, [pkg, before.cover_key, before.cover_mime, before.cover_version]);
    await o.end(); await app.close();
  });

  it('a big camera photo is resized to 1200 px and saved as a small JPEG', async () => {
    // a 3000×4000 photo full of detail (noise) — several MB as a camera JPEG
    const raw = Buffer.alloc(600 * 800 * 3); for (let i = 0; i < raw.length; i++) raw[i] = (i * 2654435761) >>> 24;
    const big = await sharp(raw, { raw: { width: 600, height: 800, channels: 3 } }).resize(3000, 4000).jpeg({ quality: 100 }).toBuffer();
    expect(big.length).toBeGreaterThan(3 * 1048576); expect(big.length).toBeLessThan(10 * 1048576);
    const r = await admin.post(`/api/publishing/packages/${pkg}/cover`).attach('file', big, 'photo.jpg');
    expect(r.status).toBe(201); expect(r.body.size).toBeLessThan(big.length / 4);
    const img = await admin.get(r.body.coverUrl).buffer(true).parse((res: any, cb: any) => { const b: Buffer[] = []; res.on('data', (c: Buffer) => b.push(c)); res.on('end', () => cb(null, Buffer.concat(b))); });
    expect(img.headers['content-type']).toBe('image/jpeg');
    const m = await sharp(img.body).metadata(); expect(Math.max(m.width!, m.height!)).toBe(1200); expect(m.height).toBe(1200); expect(m.width).toBe(900);
  });

  it('refuses a PDF sent directly, and files over 10 MB', async () => {
    const pdf = await admin.post(`/api/publishing/packages/${pkg}/cover`).attach('file', Buffer.from('%PDF-1.4\n%%EOF'), 'book.pdf');
    expect(pdf.status).toBe(400); expect(String(pdf.body.message)).toMatch(/cover page/i);
    expect((await admin.post(`/api/publishing/packages/${pkg}/cover`).attach('file', Buffer.alloc(10 * 1048576 + 10, 1), 'huge.jpg')).status).toBe(413);
  });
});
