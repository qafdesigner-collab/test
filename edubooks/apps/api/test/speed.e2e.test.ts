import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import * as http from 'http';
import { AddressInfo } from 'net';
import { gunzipSync } from 'zlib';
import { sharp } from '../src/storage/media-optimize';
import { createApp, login } from './helpers';

const raw = (res: any, cb: any) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); };

describe('Faster pages: small covers, long caching, compressed answers', () => {
  let app: INestApplication; let admin: any; let teacher: any;
  beforeAll(async () => { app = await createApp(); admin = await login(app, 'admin', 'Admin@12345'); teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01'); });
  afterAll(async () => { await app.close(); });

  it('lists get a small WebP copy of the cover, which browsers may keep for a year', async () => {
    const s = sharp(); if (!s) return; // no image library on this server: covers are sent as they are
    const W = 900, H = 1200, px = Buffer.alloc(W * H * 3);
    for (let i = 0; i < px.length; i++) px[i] = (i * 7 + (i >> 9)) & 255;
    const jpg = await s(px, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 92 }).toBuffer();
    const pkg = (await admin.get('/api/publishing/packages')).body.items[0];
    const up = await admin.post(`/api/publishing/packages/${pkg.id}/cover`).attach('file', jpg, 'cover.jpg');
    expect(up.status).toBe(201);
    const url: string = up.body.coverUrl; expect(url).toMatch(/\?v=/);
    const full = await admin.get(url).buffer(true).parse(raw);
    const small = await admin.get(`${url}&w=300`).buffer(true).parse(raw); // rounded up to 320
    expect(full.status).toBe(200); expect(small.status).toBe(200);
    expect(small.headers['content-type']).toBe('image/webp');
    expect(small.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect(small.body.length).toBeLessThan(full.body.length / 4);
    const meta = await s(small.body).metadata(); expect(meta.width).toBe(320);
    // the second time it comes from the kept copy, the same bytes
    const again = await admin.get(`${url}&w=320`).buffer(true).parse(raw);
    expect(Buffer.compare(again.body, small.body)).toBe(0);
    // a teacher sees covers too; without a version in the link the cache time stays short
    expect((await teacher.get(`${url}&w=160`)).status).toBe(200);
    expect((await admin.get(`/api/covers/${pkg.id}`)).headers['cache-control']).toBe('private, max-age=604800');
  });

  it('JSON answers are compressed when the browser accepts it; small ones and files are not', async () => {
    // the raw bytes as a browser receives them (the test client would unpack them itself)
    const r = await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'admin', password: 'Admin@12345' });
    const cookie = (r.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
    const srv = app.getHttpServer(); if (!srv.listening) await new Promise<void>((ok) => srv.listen(0, ok));
    const get = (enc: string) => new Promise<{ headers: http.IncomingHttpHeaders; body: Buffer }>((ok, fail) => http.get({ port: (srv.address() as AddressInfo).port, path: '/api/publishing/packages', headers: { cookie, 'accept-encoding': enc } },
      (res) => { const c: Buffer[] = []; res.on('data', (d) => c.push(d)); res.on('end', () => ok({ headers: res.headers, body: Buffer.concat(c) })); }).on('error', fail));
    const big = await get('gzip'); const plain = await get('identity');
    expect(big.headers['content-encoding']).toBe('gzip'); expect(big.headers.vary).toMatch(/Accept-Encoding/);
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(gunzipSync(big.body).toString()).toBe(plain.body.toString());
    expect(big.body.length).toBeLessThan(plain.body.length / 2);
    expect((await get('br')).headers['content-encoding']).toBe('br');
    const tiny = await request(app.getHttpServer()).get('/api/health').set('Accept-Encoding', 'gzip');
    expect(tiny.headers['content-encoding']).toBeUndefined();
  });
});
