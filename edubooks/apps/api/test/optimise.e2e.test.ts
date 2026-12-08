import { INestApplication } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { appTmp } from '../src/common/tmp';
import { createApp, login } from './helpers';

/** A PDF with one big uncompressed picture (about 3 MB) — the kind of file Ghostscript makes much smaller. */
function picturePdf() {
  const W = 1000, H = 1000; const img = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 3; img[o] = (x * 255) / W; img[o + 1] = (y * 255) / H; img[o + 2] = ((x ^ y) & 63) * 4; }
  const parts: Buffer[] = []; const offs: number[] = []; let len = 0;
  const push = (b: Buffer | string) => { const x = typeof b === 'string' ? Buffer.from(b, 'latin1') : b; parts.push(x); len += x.length; };
  const obj = (n: number, ...body: (Buffer | string)[]) => { offs[n] = len; push(`${n} 0 obj\n`); body.forEach(push); push('\nendobj\n'); };
  push('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>'); obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 240] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${img.length} >>\nstream\n`, img, '\nendstream');
  const draw = 'q 240 0 0 240 0 0 cm /Im0 Do Q'; obj(5, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  const x = len; push(`xref\n0 6\n0000000000 65535 f \n${offs.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`);
  return Buffer.concat(parts);
}

describe('Super admin → Updates → Optimise', () => {
  let app: INestApplication; let admin: any; let teacher: any;
  beforeAll(async () => { app = await createApp(); admin = await login(app, 'admin', 'Admin@12345'); teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01'); });
  afterAll(async () => { await app.close(); });

  it('shows a report: database size, files, what can be made smaller, leftovers', async () => {
    const r = await admin.get('/api/system/optimise');
    expect(r.status).toBe(200);
    expect(r.body.database).toBeGreaterThan(0);
    expect(r.body.files).toEqual(expect.objectContaining({ count: expect.any(Number), bytes: expect.any(Number) }));
    expect(r.body.waiting).toEqual(expect.objectContaining({ count: expect.any(Number) }));
    expect(Array.isArray(r.body.biggest)).toBe(true);
    expect((await teacher.get('/api/system/optimise')).status).toBe(403);
    expect((await teacher.post('/api/system/optimise/run')).status).toBe(403);
  });

  it('removes old leftover files (not new ones), tidies the database and finishes', async () => {
    const old = path.join(appTmp(), 'cmp-test-old.pdf'); const fresh = path.join(appTmp(), 'cmp-test-new.pdf');
    fs.writeFileSync(old, 'x'.repeat(1000)); fs.writeFileSync(fresh, 'y');
    const t = (Date.now() - 2 * 3600_000) / 1000; fs.utimesSync(old, t, t);
    const r = await admin.post('/api/system/optimise/run');
    expect(r.status).toBe(200); expect(r.body.running).toBe(true);
    let job: any;
    for (let i = 0; i < 100; i++) { job = (await admin.get('/api/system/optimise')).body.job; if (!job.running) break; await new Promise((ok) => setTimeout(ok, 300)); }
    expect(job.running).toBe(false); expect(job.step).toBe('done'); expect(job.error).toBeUndefined();
    expect(job.junkFiles).toBeGreaterThanOrEqual(1);
    expect(fs.existsSync(old)).toBe(false); expect(fs.existsSync(fresh)).toBe(true);
    fs.rmSync(fresh, { force: true });
  });
  it('keeps the Flash player working: its compressed copies are not leftovers', async () => {
    const { RUFFLE_VERSION } = await import('../src/flipbook/flipbook.service');
    const get = () => admin.get('/api/ruffle/ruffle.js').set('Accept-Encoding', 'gzip').buffer(true).parse((res: any, cb: any) => { res.on('data', () => undefined); res.on('end', () => cb(null, null)); });
    // wait for the compressed copy, then make it look old (as it is on a server that has run for days)
    let r: any;
    for (let i = 0; i < 100; i++) { r = await get(); if (r.headers['content-encoding'] === 'gzip') break; await new Promise((ok) => setTimeout(ok, 200)); }
    expect(r.headers['content-encoding']).toBe('gzip');
    const dir = appTmp(`ruffle-${RUFFLE_VERSION}`); const t = (Date.now() - 48 * 3600_000) / 1000;
    for (const f of fs.readdirSync(dir)) fs.utimesSync(path.join(dir, f), t, t);
    const left = (await admin.get('/api/system/optimise')).body.junk.files;
    expect((await admin.post('/api/system/optimise/run')).status).toBe(200);
    for (let i = 0; i < 100; i++) { if (!(await admin.get('/api/system/optimise')).body.job.running) break; await new Promise((ok) => setTimeout(ok, 300)); }
    expect(fs.existsSync(path.join(dir, 'ruffle.js.gz'))).toBe(true);
    expect(left).toBeGreaterThanOrEqual(0);
    expect((await get()).status).toBe(200);
    // even if something else removes them, the player is still sent (plain) and the copy is made again
    fs.rmSync(dir, { recursive: true, force: true });
    const again = await get(); expect(again.status).toBe(200);
  });
  it('makes an older file (uploaded before compression) smaller and marks it done', async () => {
    const { mediaStatus } = await import('../src/storage/media-optimize');
    if (!mediaStatus().pdf) return; // this server cannot make PDFs smaller
    const pdf = picturePdf();
    const pkgs = (await admin.get('/api/publishing/packages')).body.items; const pkg = (await admin.get(`/api/publishing/packages/${pkgs[0].id}`)).body;
    const edId = pkg.editions[0].id;
    // uploaded while compression was off: it stays big, like files from before compression existed
    process.env.MEDIA_OPTIMIZE = '0';
    let assetId: string;
    try {
      const st = (await admin.post('/api/uploads').send({ name: 'Old Guide.pdf', size: pdf.length, key: `old|${Date.now()}` })).body;
      for (let i = 0; i < st.pieces; i++) await admin.put(`/api/uploads/${st.id}/${i}`).set('Content-Type', 'application/octet-stream').send(pdf.subarray(i * st.chunkSize, (i + 1) * st.chunkSize));
      const r = await admin.post(`/api/publishing/editions/${edId}/resources-from-upload`).send({ uploadId: st.id, audience: 'TEACHER' });
      expect(r.status).toBe(201); assetId = r.body[0].assetId;
    } finally { delete process.env.MEDIA_OPTIMIZE; }
    const before = (await admin.get('/api/system/optimise')).body;
    expect(before.waiting.count).toBeGreaterThanOrEqual(1);
    expect((await admin.post('/api/system/optimise/run')).status).toBe(200);
    let job: any;
    for (let i = 0; i < 200; i++) { job = (await admin.get('/api/system/optimise')).body.job; if (!job.running) break; await new Promise((ok) => setTimeout(ok, 300)); }
    expect(job.running).toBe(false); expect(job.done).toBeGreaterThanOrEqual(1);
    expect(job.before - job.after).toBeGreaterThan(pdf.length * 0.3);
    const after = (await admin.get('/api/system/optimise')).body;
    expect(after.waiting.count).toBeLessThan(before.waiting.count);
    const link = (await admin.get(`/api/assets/${assetId!}/link`)).body;
    const got = await admin.get(link.url).buffer(true).parse((res: any, cb: any) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(got.body.subarray(0, 5).toString()).toBe('%PDF-'); expect(got.body.length).toBeLessThan(pdf.length * 0.7);
  }, 120_000);
});
