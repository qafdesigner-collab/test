import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Injectable, Logger, Module, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Equals, IsArray, IsOptional, IsUUID } from 'class-validator';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import * as s from '../db/schema';
import { DbService } from '../db/db.service';
import { config } from '../config';
import { Roles } from '../common/decorators';
import { createDriver } from '../storage/storage.driver';
import { demoContent, demoExtras, LIVE_CODES, liveOptions } from '../db/demo-content';
import { asOwner, fillPersonalDemo } from '../db/demo-school';
import { SchoolsService } from '../schools/schools.service';
import { SchoolsModule } from '../schools/schools.module';

class RemoveDto {
  @Equals('REMOVE', { message: 'Type REMOVE to confirm' }) confirm!: string;
  /** Real schools where demo items that are in use (licences, books…) may be removed too. */
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) alsoSchools?: string[];
}
class UpdateDto {
  @Equals('UPDATE', { message: 'Type UPDATE to confirm' }) confirm!: string;
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) alsoSchools?: string[];
}

/** Plain words for the tables a real school can use demo items through. */
const WHAT: Record<string, string> = {
  license_adjustments: 'free or trial licences', license_pools: 'licences', license_seats: 'licence seats', license_assignments: 'licences given to users',
  class_books: 'books given to classes', school_books: 'books', class_games: 'games given to classes', enrolments: 'enrolments',
};

export const DEMO_LOGINS = [
  { who: 'School admin', school: 'DEMO1', username: 'principal', password: 'School@12345' },
  { who: 'Teacher', school: 'DEMO1', username: 'teacher1', password: 'Teacher@12345' },
  { who: 'Maths teacher', school: 'DEMO1', username: 'teacher2', password: 'Teacher@12345' },
  { who: 'Student', school: 'DEMO1', username: 'student1', password: 'Student@123' },
  { who: 'Parent', school: 'DEMO1', username: 'parent1', password: 'Parent@123' },
  { who: 'Other demo schools', school: 'DEMO2 / DEMO3', username: 'principal, teacher1, student1–3', password: 'as above' },
];

/** Loads sample data into the publisher's own account (clearly marked "Demo") and removes it again. */
@Injectable()
export class DemoService {
  private readonly log = new Logger('Demo');
  constructor(private readonly db: DbService, private readonly schools: SchoolsService) {}
  private get ctx() { return this.db.ctx; }

  /** The demo schools of the sales team and the super admins (Admin → My demo school). */
  async salesSchools() {
    // read as the owner: the games and children inside these schools are private to each school
    const P = this.ctx.publisherId;
    const rows = await asOwner(async (x) => (await x(sql`SELECT s.id, s.name, s.code::text AS code, u.display_name AS owner, s.demo_expires_at AS "expiresAt",
        (SELECT count(*)::int FROM enrolments e JOIN classes c ON c.id = e.class_id WHERE c.school_id = s.id) AS children,
        EXISTS (SELECT 1 FROM page_hotspots h WHERE h.school_id = s.id AND h.kind IN ('PUZZLE','MATCH','MEMORY')) AS games
      FROM schools s LEFT JOIN users u ON u.id = s.demo_owner_id WHERE s.publisher_id = ${P} AND s.is_demo AND s.demo_owner_id IS NOT NULL ORDER BY s.name`)).rows);
    return rows as any[];
  }
  /** Step 1 of updating the sales demo schools: trial licences for the books that are new since each was made. */
  async salesSchoolBooks() {
    const out: { name: string; books: string[] }[] = [];
    for (const sc of await this.salesSchools()) out.push({ name: sc.name, books: await this.schools.topUpDemoBooks(sc.id) });
    return { schools: out };
  }
  /** Step 2: adds the newest sample content to every sales demo school (each in its own step, so one problem does not stop the others). */
  async updateSalesSchools() {
    const out: { id: string; name: string; added: string[]; error?: string }[] = [];
    for (const sc of await this.salesSchools()) {
      try { out.push({ id: sc.id, name: sc.name, added: await asOwner((x) => fillPersonalDemo(x, sc.id)) }); }
      catch (e: any) { this.log.error(`Updating ${sc.name} failed: ${e.message}`); out.push({ id: sc.id, name: sc.name, added: [], error: 'Could not be updated' }); }
    }
    await this.db.q.execute(sql`INSERT INTO audit_logs (publisher_id, actor_user_id, action, entity_type, summary) VALUES (${this.ctx.publisherId}, ${this.ctx.userId}, 'system.demo.sales',
      'publisher', ${`Updated the sample content of ${out.length} sales demo school(s)`})`);
    return { schools: out, list: await this.salesSchools() };
  }
  async status() {
    const { rows } = await this.db.q.execute(sql`SELECT kind, count(*)::int AS n, min(created_at) AS at FROM demo_records WHERE publisher_id = ${this.ctx.publisherId} GROUP BY kind`);
    const counts = Object.fromEntries((rows as any[]).map((r) => [r.kind, r.n]));
    const at = (rows as any[]).map((r) => r.at).sort()[0] ?? null;
    return { loaded: rows.length > 0, loadedAt: at, counts, logins: rows.length ? DEMO_LOGINS : [] };
  }

  async load() {
    if ((await this.status()).loaded) throw new ConflictException('Demo data is already loaded. Remove it first to load it again.');
    await this.fill(async () => undefined);
    return this.status();
  }

  /** Loads the demo data in one transaction (as the database owner). `before` runs first in the same transaction. */
  private async fill<T>(before: (tx: any) => Promise<T>): Promise<T> {
    const pool = new Pool({ connectionString: config.databaseOwnerUrl, max: 2 });
    const db = drizzle(pool, { schema: s });
    const P = this.ctx.publisherId; const admin = { id: this.ctx.userId };
    try {
      return await db.transaction(async (tx) => {
        const first = await before(tx);
        const codes = Object.values(LIVE_CODES);
        const taken = await tx.execute(sql`SELECT code FROM schools WHERE code = ANY(${`{${codes.join(',')}}`}::citext[])`);
        if (taken.rows.length) throw new ConflictException(`The school code ${(taken.rows[0] as any).code} is already used by a real school, so demo data cannot be loaded.`);
        const o = liveOptions((kind, id) => tx.execute(sql`INSERT INTO demo_records (publisher_id, kind, ref_id) VALUES (${P}, ${kind}, ${id})`));
        const r = await demoContent(tx as any, P, admin, o);
        await demoExtras(tx as any, P, admin, r, o);
        await tx.execute(sql`INSERT INTO audit_logs (publisher_id, actor_user_id, action, entity_type, summary) VALUES (${P}, ${admin.id}, 'system.demo.load', 'publisher', 'Loaded demo data')`);
        return first;
      });
    } catch (e: any) {
      if (e instanceof ConflictException || e instanceof BadRequestException) throw e;
      this.log.error(`Loading demo data failed: ${e.message}`);
      throw new BadRequestException(`Demo data could not be loaded: ${e.message}`);
    } finally { await pool.end(); }
  }

  /** Runs remove_demo_data; a real school that uses a demo item comes back as 409 with that school, so the publisher can choose to clear it there too. */
  private async purge(q: { execute: (x: any) => Promise<any> }, alsoSchools: string[]) {
    try {
      const also = `{${alsoSchools.join(',')}}`;
      return ((await q.execute(sql`SELECT remove_demo_data(${this.ctx.publisherId}, ${this.ctx.userId}, ${also}::uuid[]) AS r`)).rows[0] as any).r;
    } catch (e: any) {
      const msg = String(e.cause?.message ?? e.message).replace(/^.*?Demo data/, 'Demo data');
      const detail = String(e.cause?.detail ?? e.detail ?? '');
      const name = /real school "(.*)"\. Remove/.exec(msg)?.[1];
      if (detail.startsWith('school:') && name) {
        const where = /\(([a-z_]+)\)\.?$/.exec(msg)?.[1];
        throw new ConflictException({ statusCode: 409, message: msg, inUse: { schoolId: detail.slice(7), school: name, what: where ? (WHAT[where] ?? where.replace(/_/g, ' ')) : null } });
      }
      throw new BadRequestException(msg);
    }
  }

  /** Deletes the sample files after the database change is committed (best effort; unused files are harmless). */
  private dropFiles(res: any) {
    const files: string[] = res?.files ?? []; const driver = createDriver();
    setTimeout(() => { for (const k of files) driver.remove(k).catch(() => undefined); }, 2000).unref();
    const { files: _f, ...counts } = res ?? {};
    return counts;
  }

  async remove(alsoSchools: string[] = []) {
    if (!(await this.status()).loaded) throw new BadRequestException('There is no demo data to remove.');
    const res = await this.purge(this.db.q, alsoSchools);
    return { removed: this.dropFiles(res), ...(await this.status()) };
  }

  /** Brings the demo data up to date with this version: the old demo data is removed and the newest loaded, all in one step (nothing changes if it fails). */
  async update(alsoSchools: string[] = []) {
    const loaded = (await this.status()).loaded;
    const P = this.ctx.publisherId; const U = this.ctx.userId;
    const res = await this.fill(async (tx) => {
      if (!loaded) return null;
      await tx.execute(sql`SELECT set_config('app.publisher_id', ${P}, true), set_config('app.user_id', ${U}, true), set_config('app.staff', 'on', true)`);
      return this.purge(tx, alsoSchools);
    });
    return { removed: res ? this.dropFiles(res) : null, updated: true, ...(await this.status()) };
  }
}

@ApiTags('demo')
@Controller('system/demo')
export class DemoController {
  constructor(private readonly svc: DemoService) {}
  @Roles('PUBLISHER_ADMIN') @Get() status() { return this.svc.status(); }
  @Roles('PUBLISHER_ADMIN') @Post('load') load() { return this.svc.load(); }
  @Roles('PUBLISHER_ADMIN') @Post('remove') remove(@Body() d: RemoveDto) { return this.svc.remove(d.alsoSchools); }
  @Roles('PUBLISHER_ADMIN') @Get('sales-schools') sales() { return this.svc.salesSchools(); }
  @Roles('PUBLISHER_ADMIN') @Post('sales-schools/books') @HttpCode(200) salesBooks() { return this.svc.salesSchoolBooks(); }
  @Roles('PUBLISHER_ADMIN') @Post('sales-schools/update') @HttpCode(200) updateSales() { return this.svc.updateSalesSchools(); }
  @Roles('PUBLISHER_ADMIN') @Post('update') update(@Body() d: UpdateDto) { return this.svc.update(d.alsoSchools); }
}

@Module({ imports: [SchoolsModule], controllers: [DemoController], providers: [DemoService] })
export class DemoModule {}
