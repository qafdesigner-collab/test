import { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { config } from '../src/config';
import { BUILTIN_TRAINING } from '../src/training/builtin-courses';
import { installPlatformCourses } from '../src/training/training.controller';
import { createApp, login } from './helpers';

describe('Built-in platform courses', () => {
  it('are well formed', () => {
    const keys = new Set<string>();
    for (const c of BUILTIN_TRAINING) {
      expect(keys.has(c.key)).toBe(false); keys.add(c.key);
      expect(c.title.length).toBeLessThanOrEqual(120); expect(c.description.length).toBeLessThanOrEqual(2000);
      expect(c.lessons.some((l) => l.kind === 'QUIZ')).toBe(true);
      for (const l of c.lessons) {
        expect(l.title.length).toBeLessThanOrEqual(160);
        if (l.kind === 'TEXT') expect((l.body ?? '').length).toBeGreaterThan(50);
        for (const q of l.quiz ?? []) { expect(q.options.length).toBeGreaterThanOrEqual(2); expect(q.options.length).toBeLessThanOrEqual(6); expect(q.answer).toBeLessThan(q.options.length); }
      }
      expect(JSON.stringify(c)).not.toMatch(/\bpigs?\b|piglet|\bpork\b|\bbacon\b|swine|\bboar\b/i);
    }
  });

  describe('installed for a publisher', () => {
    let app: INestApplication; let pool: Pool; let P: string;
    beforeAll(async () => {
      app = await createApp();
      pool = new Pool({ connectionString: config.databaseOwnerUrl, max: 1 });
      P = ((await pool.query(`SELECT id FROM publishers ORDER BY created_at LIMIT 1`)).rows[0]).id;
    });
    afterAll(async () => { await pool.end(); await app.close(); });

    it('appear for teachers, once, and a deleted one is not put back', async () => {
      const db = drizzle(pool) as any;
      await installPlatformCourses(db, P);
      expect((await installPlatformCourses(db, P)).added).toEqual([]);
      const teacher = await login(app, 'teacher1', 'Teacher@12345', 'SUN01');
      const titles = (await teacher.get('/api/training/courses')).body.map((c: any) => c.title);
      expect(titles).toContain('Your day on Knowledge Gate');
      expect(titles).not.toContain('Setting up your school'); // school admins only
      const principal = await login(app, 'principal', 'School@12345', 'SUN01');
      expect((await principal.get('/api/training/courses')).body.map((c: any) => c.title)).toContain('Setting up your school');
      const admin = await login(app, 'admin', 'Admin@12345');
      const c = (await admin.get('/api/training/admin/courses')).body.find((x: any) => x.title === 'Using the AI helpers well');
      expect((await admin.delete(`/api/training/admin/courses/${c.id}`)).status).toBe(200);
      expect((await installPlatformCourses(db, P)).added).toEqual([]);
      expect((await db.execute(sql`SELECT count(*)::int AS n FROM training_courses WHERE publisher_id = ${P} AND title = 'Using the AI helpers well'`)).rows[0].n).toBe(0);
    });
  });
});
