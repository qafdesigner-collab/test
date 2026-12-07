import { INestApplication } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { appTmp } from '../src/common/tmp';
import { createApp, login } from './helpers';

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
});
