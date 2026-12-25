import { AssetsService } from '../storage/assets.service';
import { visibleFor } from '../common/visibility';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql, SQL } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { qc } from '../db/qualify';
import {
  academicYears, accessEntitlements, bookEditions, bookPackages, bundleItems, grades, licenseAdjustments, licenseAssignments, licensePools,
  licenseSeats, licenseTransfers, productVersions, products, schools, subjects, userRoles, users,
} from '../db/schema';
import { AuditService } from '../audit/audit.service';
import { CommerceService } from '../commerce/commerce.service';

type Pool = typeof licensePools.$inferSelect;
const LIVE = ['ACTIVE', 'SUSPENDED'] as const;

/** Days within which a school admin may take back (undo) a student seat it gave by mistake. */
export const UNDO_DAYS = Number(process.env.SEAT_UNDO_DAYS || 7);

import { assertMySchool, mySchoolIdIn } from '../common/sales-scope';

@Injectable()
export class LicensingService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Licensing');
  private timer?: NodeJS.Timeout;
  constructor(private readonly db: DbService, private readonly audit: AuditService, private readonly commerce: CommerceService, private readonly assets: AssetsService) {}
  private get q() { return this.db.q; }
  private get ctx() { return this.db.ctx; }

  // ---------- automatic expiry ----------
  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.DISABLE_JOBS === '1') return;
    const run = () => this.expireNow()
      .then(() => this.db.root.execute(sql`SELECT purge_sessions()`))
      .catch((e) => this.log.error(`maintenance job failed: ${e.message}`));
    run();
    this.timer = setInterval(run, Number(process.env.EXPIRY_JOB_MINUTES || 60) * 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  /** Marks ended licence periods as EXPIRED (history is kept). Access checks never depend on this job having run. */
  async expireNow() {
    const { rows } = await this.db.root.execute(sql`SELECT expire_licences() AS n`);
    const n = Number((rows[0] as any).n);
    if (n) this.log.log(`expired ${n} licence pool(s)`);
    return n;
  }

  // ---------- reading pools ----------
  private poolSelect() {
    return {
      id: licensePools.id, schoolId: licensePools.schoolId, seatType: licensePools.seatType, quantity: licensePools.quantity, status: licensePools.status,
      validFrom: licensePools.validFrom, validUntil: licensePools.validUntil, createdAt: licensePools.createdAt,
      source: sql<string>`CASE WHEN ${licensePools.fulfillmentId} IS NOT NULL THEN 'ORDER' ELSE 'ADJUSTMENT' END`,
      orderNo: sql<string | null>`(SELECT o.order_no FROM fulfillments f JOIN order_lines l ON l.id = f.order_line_id JOIN orders o ON o.id = l.order_id WHERE f.id = ${qc(licensePools.fulfillmentId)})`,
      adjustment: sql<any>`(SELECT json_build_object('kind', a.kind, 'reason', a.reason) FROM license_adjustments a WHERE a.id = ${qc(licensePools.adjustmentId)})`,
      productVersionId: licensePools.productVersionId, productName: products.name, sku: products.sku, productKind: products.kind, versionNo: productVersions.versionNo,
      schoolName: schools.name, schoolCode: schools.code, academicYear: academicYears.name,
      assigned: sql<number>`(SELECT count(*)::int FROM license_assignments a WHERE a.pool_id = ${qc(licensePools.id)} AND a.status = 'ACTIVE')`,
      suspended: sql<number>`(SELECT count(*)::int FROM license_assignments a WHERE a.pool_id = ${qc(licensePools.id)} AND a.status = 'SUSPENDED')`,
      available: sql<number>`(SELECT count(*)::int FROM license_seats s WHERE s.pool_id = ${qc(licensePools.id)} AND s.status = 'AVAILABLE')`,
      revoked: sql<number>`(SELECT count(*)::int FROM license_seats s WHERE s.pool_id = ${qc(licensePools.id)} AND s.status = 'REVOKED')`,
      books: sql<string[]>`(SELECT array_agg(bp.title ORDER BY bp.title) FROM bundle_items b JOIN book_editions e ON e.id = b.edition_id
        JOIN book_packages bp ON bp.id = e.package_id WHERE b.product_version_id = ${qc(licensePools.productVersionId)})`,
    };
  }

  async listPools(f: { schoolId?: string; status?: string; seatType?: string }) {
    const w: SQL[] = [];
    if (f.schoolId) w.push(eq(licensePools.schoolId, f.schoolId));
    if (f.status) w.push(eq(licensePools.status, f.status as any));
    if (f.seatType) w.push(eq(licensePools.seatType, f.seatType as any));
    w.push(mySchoolIdIn(this.ctx, sql`${licensePools.schoolId}`)); // sales team: only their schools
    return this.q.select(this.poolSelect()).from(licensePools)
      .innerJoin(productVersions, eq(productVersions.id, licensePools.productVersionId)).innerJoin(products, eq(products.id, productVersions.productId))
      .innerJoin(schools, eq(schools.id, licensePools.schoolId)).innerJoin(academicYears, eq(academicYears.id, licensePools.academicYearId))
      .where(w.length ? and(...w) : undefined).orderBy(asc(schools.name), desc(licensePools.validUntil), asc(products.name), asc(licensePools.seatType));
  }

  async getPool(id: string) {
    const [pool] = (await this.q.select(this.poolSelect()).from(licensePools)
      .innerJoin(productVersions, eq(productVersions.id, licensePools.productVersionId)).innerJoin(products, eq(products.id, productVersions.productId))
      .innerJoin(schools, eq(schools.id, licensePools.schoolId)).innerJoin(academicYears, eq(academicYears.id, licensePools.academicYearId))
      .where(eq(licensePools.id, id)));
    if (!pool) throw new NotFoundException('Licence pool not found');
    await assertMySchool(this.q as any, this.ctx, pool.schoolId);
    const assignments = await this.q.select({
      id: licenseAssignments.id, status: licenseAssignments.status, assignedAt: licenseAssignments.assignedAt, endedAt: licenseAssignments.endedAt,
      endReason: licenseAssignments.endReason, seatNo: licenseSeats.seatNo, userId: users.id, displayName: users.displayName, username: users.username,
      pendingTransfer: sql<boolean>`EXISTS (SELECT 1 FROM license_transfers t WHERE t.assignment_id = ${qc(licenseAssignments.id)} AND t.status = 'PENDING')`,
    }).from(licenseAssignments).innerJoin(licenseSeats, eq(licenseSeats.id, licenseAssignments.seatId)).innerJoin(users, eq(users.id, licenseAssignments.userId))
      .where(eq(licenseAssignments.poolId, id)).orderBy(asc(licenseSeats.seatNo), desc(licenseAssignments.assignedAt));
    return { ...pool, assignments, undoDays: UNDO_DAYS };
  }

  /** The grades a pool's book is for: the publisher's grade(s) plus any extra grades this school added. */
  private async gradeSets(pool: { id: string; schoolId: string; productVersionId: string }) {
    const { rows: [pv] } = await this.q.execute(sql`SELECT product_id FROM product_versions WHERE id = ${pool.productVersionId}`);
    const productId = (pv as any).product_id as string;
    const book = (await this.q.execute(sql`SELECT DISTINCT g.id, g.name, g.sort FROM grades g WHERE g.id IN (
        SELECT grade_id FROM products WHERE id = ${productId} AND grade_id IS NOT NULL
        UNION SELECT p.grade_id FROM bundle_items bi JOIN book_editions e ON e.id = bi.edition_id JOIN book_packages p ON p.id = e.package_id WHERE bi.product_version_id = ${pool.productVersionId})
      ORDER BY g.sort, g.name`)).rows as any[];
    const extra = (await this.q.execute(sql`SELECT g.id, g.name FROM school_book_grades m JOIN grades g ON g.id = m.grade_id
      WHERE m.school_id = ${pool.schoolId} AND m.product_id = ${productId} ORDER BY g.sort, g.name`)).rows as any[];
    return { productId, book: book.map((g) => ({ id: g.id, name: g.name })), extra: extra.map((g) => ({ id: g.id, name: g.name })) };
  }

  /** Book grades and the grades this school can add (grades used by its classes, plus all of the publisher's). */
  async poolGrades(poolId: string) {
    const [pool] = await this.q.select().from(licensePools).where(eq(licensePools.id, poolId));
    if (!pool) throw new NotFoundException('Licence pool not found');
    const g = await this.gradeSets(pool);
    const options = (await this.q.execute(sql`SELECT g.id, g.name, (SELECT cu.name FROM curricula cu WHERE cu.id = g.curriculum_id) AS curriculum, EXISTS (SELECT 1 FROM classes c WHERE c.grade_id = g.id AND c.school_id = ${pool.schoolId} AND NOT c.archived) AS "inSchool"
      FROM grades g WHERE g.publisher_id = ${pool.publisherId} ORDER BY g.sort, g.name`)).rows;
    return { book: g.book, extra: g.extra, options };
  }

  /** The school admin chooses extra grades for this book (e.g. a KG book also for KG2). */
  async setPoolGrades(poolId: string, gradeIds: string[]) {
    const [pool] = await this.q.select().from(licensePools).where(eq(licensePools.id, poolId));
    if (!pool) throw new NotFoundException('Licence pool not found');
    if (this.ctx.schoolId && pool.schoolId !== this.ctx.schoolId) throw new ForbiddenException();
    const { productId, book } = await this.gradeSets(pool);
    const ids = [...new Set(gradeIds)].filter((id) => !book.some((b) => b.id === id));
    if (ids.length) {
      const { rows } = await this.q.execute(sql`SELECT count(*)::int AS n FROM grades WHERE publisher_id = ${pool.publisherId} AND id = ANY(${`{${ids.join(',')}}`}::uuid[])`);
      if ((rows[0] as any).n !== ids.length) throw new BadRequestException('Unknown grade');
    }
    await this.q.execute(sql`DELETE FROM school_book_grades WHERE school_id = ${pool.schoolId} AND product_id = ${productId}`);
    for (const id of ids) await this.q.execute(sql`INSERT INTO school_book_grades (school_id, publisher_id, product_id, grade_id) VALUES (${pool.schoolId}, ${pool.publisherId}, ${productId}, ${id})`);
    await this.audit.log('licensing.book_grades', 'license_pool', pool.id, `Book also used for ${ids.length} more grade(s)`);
    return this.poolGrades(poolId);
  }

  /**
   * Users of the pool's school who could receive a seat from this pool, with their class and grade.
   * `match` is true when they are in (or teach) a class of the book's grade or one of the school's extra grades; those come first.
   */
  async eligibleUsers(poolId: string) {
    const [pool] = await this.q.select().from(licensePools).where(eq(licensePools.id, poolId));
    if (!pool) throw new NotFoundException('Licence pool not found');
    const g = await this.gradeSets(pool);
    const want = `{${[...g.book, ...g.extra].map((x) => x.id).join(',')}}`;
    const student = pool.seatType === 'STUDENT';
    const classesOf = student
      ? sql`SELECT c.id, c.name, c.section, c.grade_id FROM enrolments e JOIN classes c ON c.id = e.class_id JOIN academic_years y ON y.id = c.academic_year_id
          WHERE e.student_id = u.id AND NOT c.archived ORDER BY (current_date BETWEEN y.starts_on AND y.ends_on) DESC, y.starts_on DESC LIMIT 1`
      : sql`SELECT c.id, c.name, c.section, c.grade_id FROM class_teachers ct JOIN classes c ON c.id = ct.class_id
          WHERE ct.user_id = u.id AND NOT c.archived ORDER BY (c.grade_id = ANY(${want}::uuid[])) DESC NULLS LAST, c.name`;
    const { rows } = await this.q.execute(sql`SELECT u.id, u.display_name AS "displayName", u.username::text AS username,
        (SELECT string_agg(trim(x.name || ' ' || x.section), ', ') FROM (${classesOf}) x) AS "className",
        (SELECT string_agg(DISTINCT gr.name, ', ') FROM (${classesOf}) x JOIN grades gr ON gr.id = x.grade_id) AS "gradeName",
        coalesce((SELECT bool_or(x.grade_id = ANY(${want}::uuid[])) FROM (${classesOf}) x), false) AS match
      FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = ${student ? 'STUDENT' : 'TEACHER'}
      WHERE u.school_id = ${pool.schoolId} AND u.status = 'ACTIVE'
        AND NOT EXISTS (SELECT 1 FROM license_assignments a WHERE a.pool_id = ${pool.id} AND a.user_id = u.id AND a.status IN ('ACTIVE','SUSPENDED'))
      ORDER BY match DESC, "className" NULLS LAST, u.display_name`);
    return rows;
  }

  /** People of the chosen classes (empty = whole school) for a seat type: students enrolled, or their teachers. */
  private async peopleOf(schoolId: string, seatType: string, classIds: string[]) {
    const ids = `{${classIds.join(',')}}`;
    const all = !classIds.length;
    const { rows } = await this.q.execute(seatType === 'STUDENT'
      ? sql`SELECT DISTINCT u.id, u.display_name AS name FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = 'STUDENT'
          WHERE u.school_id = ${schoolId} AND u.status = 'ACTIVE' AND (${all} OR EXISTS (SELECT 1 FROM enrolments e WHERE e.student_id = u.id AND e.class_id = ANY(${ids}::uuid[]))) ORDER BY name`
      : sql`SELECT DISTINCT u.id, u.display_name AS name FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = 'TEACHER'
          WHERE u.school_id = ${schoolId} AND u.status = 'ACTIVE' AND (${all} OR EXISTS (SELECT 1 FROM class_teachers t WHERE t.user_id = u.id AND t.class_id = ANY(${ids}::uuid[]))) ORDER BY name`);
    return rows as { id: string; name: string }[];
  }

  private live(p: any) { return p.status === 'ACTIVE' && String(p.validUntil).slice(0, 10) >= new Date().toISOString().slice(0, 10); }

  /**
   * Many books to whole classes / sections (or the whole school) at once: students get student-seat licences, the
   * classes' teachers get teacher-seat licences. Per book: who already has it, who gets it now, who is left out because
   * the licence is full, and the seats left afterwards. `dryRun` only shows the plan.
   */
  async bulkAssign(schoolId: string, poolIds: string[], classIds: string[], dryRun: boolean) {
    const pools = (await this.listPools({ schoolId }) as any[]).filter((p) => poolIds.includes(p.id));
    if (pools.length !== new Set(poolIds).size) throw new BadRequestException('A licence was not found');
    const plan: any[] = [];
    let given = 0;
    for (const p of pools) {
      const base = { poolId: p.id, product: p.productName, books: p.books, seatType: p.seatType };
      if (!this.live(p)) { plan.push({ ...base, problem: 'This licence is not active (renewal needed)', free: p.available, left: p.available }); continue; }
      const people = await this.peopleOf(schoolId, p.seatType, classIds);
      const { rows: have } = await this.q.execute(sql`SELECT user_id FROM license_assignments WHERE pool_id = ${p.id} AND status IN ('ACTIVE','SUSPENDED')`) as { rows: any[] };
      const has = new Set(have.map((h) => h.user_id));
      const need = people.filter((k) => !has.has(k.id));
      const give = need.slice(0, Math.max(0, p.available));
      if (!dryRun && give.length) { await this.assign(p.id, give.map((g) => g.id)); given += give.length; }
      plan.push({ ...base, people: people.length, already: people.length - need.length, willGet: give.length, free: p.available,
        left: p.available - give.length, short: need.length - give.length, shortNames: need.slice(give.length, give.length + 30).map((k) => k.name) });
    }
    return { given, done: !dryRun, plan };
  }

  /** For the "Give books by class" page: grades → sections with head counts, and the school's licences with their grades. */
  async bookBoard(schoolId: string) {
    const { rows: cls } = await this.q.execute(sql`SELECT c.id, c.name, c.section, c.grade_id AS "gradeId", coalesce(g.name, 'No grade') AS grade, coalesce(g.sort, 9999) AS sort,
        (SELECT count(*)::int FROM enrolments e JOIN users u ON u.id = e.student_id AND u.status = 'ACTIVE' WHERE e.class_id = c.id) AS students,
        (SELECT count(*)::int FROM class_teachers t WHERE t.class_id = c.id) AS teachers
      FROM classes c LEFT JOIN grades g ON g.id = c.grade_id JOIN academic_years y ON y.id = c.academic_year_id
      WHERE c.school_id = ${schoolId} AND NOT c.archived AND current_date <= y.ends_on ORDER BY sort, grade, c.name, c.section`);
    const pools = [];
    const { rows: auto } = await this.q.execute(sql`SELECT pool_id FROM school_auto_books WHERE school_id = ${schoolId}`) as { rows: any[] };
    const { rows: bought } = await this.q.execute(sql`SELECT p.id FROM license_pools p JOIN license_adjustments a ON a.id = p.adjustment_id
      WHERE p.school_id = ${schoolId} AND a.kind = 'PARENT_PURCHASE'`) as { rows: any[] };
    const parentPools = new Set(bought.map((b) => b.id)); // books parents bought for one child: not school licences to hand out
    for (const p of await this.listPools({ schoolId }) as any[]) {
      if (!this.live(p) || parentPools.has(p.id)) continue;
      const g = await this.gradeSets({ id: p.id, schoolId, productVersionId: p.productVersionId });
      // How many people of each class already hold a seat of this licence.
      const { rows: held } = await this.q.execute(p.seatType === 'STUDENT'
        ? sql`SELECT e.class_id AS id, count(*)::int AS n FROM enrolments e JOIN license_assignments a ON a.user_id = e.student_id AND a.pool_id = ${p.id} AND a.status IN ('ACTIVE','SUSPENDED')
            WHERE e.school_id = ${schoolId} GROUP BY e.class_id`
        : sql`SELECT t.class_id AS id, count(*)::int AS n FROM class_teachers t JOIN license_assignments a ON a.user_id = t.user_id AND a.pool_id = ${p.id} AND a.status IN ('ACTIVE','SUSPENDED')
            WHERE t.school_id = ${schoolId} GROUP BY t.class_id`) as { rows: any[] };
      pools.push({ id: p.id, product: p.productName, books: p.books, seatType: p.seatType, quantity: p.quantity, free: p.available, used: p.assigned + p.suspended,
        validUntil: p.validUntil, gradeIds: [...g.book, ...g.extra].map((x) => x.id), grades: [...g.book, ...g.extra].map((x) => x.name),
        auto: auto.some((a) => a.pool_id === p.id), held: Object.fromEntries(held.map((h) => [h.id, h.n])) });
    }
    return { classes: cls, pools };
  }

  /** Switch "give automatically" for a licence; switching it on gives seats right away to everyone in the book's grade. */
  async setAuto(schoolId: string, poolId: string, on: boolean) {
    const [pool] = await this.q.select().from(licensePools).where(and(eq(licensePools.id, poolId), eq(licensePools.schoolId, schoolId)));
    if (!pool) throw new NotFoundException('Licence pool not found');
    await this.q.execute(sql`DELETE FROM school_auto_books WHERE pool_id = ${poolId}`);
    let given = 0;
    if (on) {
      await this.q.execute(sql`INSERT INTO school_auto_books (pool_id, school_id, publisher_id) VALUES (${poolId}, ${schoolId}, ${pool.publisherId})`);
      const g = await this.gradeSets(pool);
      const want = [...g.book, ...g.extra].map((x) => x.id);
      if (want.length) {
        const { rows } = await this.q.execute(sql`SELECT id FROM classes WHERE school_id = ${schoolId} AND NOT archived AND grade_id = ANY(${`{${want.join(',')}}`}::uuid[])`) as { rows: any[] };
        if (rows.length) given = (await this.bulkAssign(schoolId, [poolId], rows.map((r) => r.id), false)).given;
      }
    }
    await this.audit.log('licensing.auto', 'license_pool', poolId, on ? `Books given automatically to the grade (${given} now)` : 'Automatic giving switched off');
    return { auto: on, given };
  }

  /** Which classes each licence is assigned to. */
  async classBooks(schoolId: string) {
    const { rows } = await this.q.execute(sql`SELECT b.pool_id AS "poolId", c.id AS "classId", trim(c.name || ' ' || c.section) AS name, coalesce(g.name, '') AS grade
      FROM class_books b JOIN classes c ON c.id = b.class_id LEFT JOIN grades g ON g.id = c.grade_id WHERE b.school_id = ${schoolId} ORDER BY g.sort, c.name, c.section`);
    return rows;
  }

  /** Classes the school admin can assign books to (this year's), with head counts. */
  async assignableClasses(schoolId: string) {
    const { rows } = await this.q.execute(sql`SELECT c.id, trim(c.name || ' ' || c.section) AS name, coalesce(g.name, 'No grade') AS grade,
        (SELECT count(*)::int FROM enrolments e JOIN users u ON u.id = e.student_id AND u.status = 'ACTIVE' WHERE e.class_id = c.id) AS students,
        (SELECT count(*)::int FROM class_teachers t WHERE t.class_id = c.id) AS teachers
      FROM classes c LEFT JOIN grades g ON g.id = c.grade_id JOIN academic_years y ON y.id = c.academic_year_id
      WHERE c.school_id = ${schoolId} AND NOT c.archived AND current_date <= y.ends_on ORDER BY coalesce(g.sort, 9999), c.name, c.section`);
    return rows;
  }

  /**
   * Assign books to classes: the class's students get a student seat, its teachers a teacher seat (pass both pools
   * of a book), and the book stays on the class so new students / teachers get it too. `dryRun` only previews.
   */
  async assignToClasses(schoolId: string, poolIds: string[], classIds: string[], dryRun: boolean) {
    if (!classIds.length) throw new BadRequestException('Choose at least one class.');
    const { rows } = await this.q.execute(sql`SELECT id FROM classes WHERE school_id = ${schoolId} AND id = ANY(${`{${classIds.join(',')}}`}::uuid[])`) as { rows: any[] };
    if (rows.length !== new Set(classIds).size) throw new BadRequestException('A class was not found');
    const r = await this.bulkAssign(schoolId, poolIds, classIds, dryRun);
    if (!dryRun) {
      const pools = await this.q.select().from(licensePools).where(inArray(licensePools.id, poolIds));
      for (const p of pools) for (const c of classIds)
        await this.q.execute(sql`INSERT INTO class_books (class_id, pool_id, school_id, publisher_id) VALUES (${c}, ${p.id}, ${schoolId}, ${p.publisherId}) ON CONFLICT DO NOTHING`);
      await this.audit.log('licensing.class_books', 'school', schoolId, `Assigned ${pools.length} licence(s) to ${classIds.length} class(es); ${r.given} seat(s) given`);
    }
    return r;
  }

  /** Take a book off a class. With `takeBack`, the class's students (and its teachers, unless another class of theirs has the book) give their seats back. */
  async unassignClass(schoolId: string, poolId: string, classId: string, takeBack: boolean) {
    const [pool] = await this.q.select().from(licensePools).where(and(eq(licensePools.id, poolId), eq(licensePools.schoolId, schoolId)));
    if (!pool) throw new NotFoundException('Licence pool not found');
    await this.q.execute(sql`DELETE FROM class_books WHERE pool_id = ${poolId} AND class_id = ${classId}`);
    let released = 0; let kept = 0;
    if (takeBack) {
      const { rows } = await this.q.execute(pool.seatType === 'STUDENT'
        ? sql`SELECT a.id FROM license_assignments a JOIN enrolments e ON e.student_id = a.user_id AND e.class_id = ${classId} WHERE a.pool_id = ${poolId} AND a.status IN ('ACTIVE','SUSPENDED')`
        : sql`SELECT a.id FROM license_assignments a JOIN class_teachers t ON t.user_id = a.user_id AND t.class_id = ${classId} WHERE a.pool_id = ${poolId} AND a.status IN ('ACTIVE','SUSPENDED')
            AND NOT EXISTS (SELECT 1 FROM class_teachers t2 JOIN class_books b ON b.class_id = t2.class_id AND b.pool_id = ${poolId} WHERE t2.user_id = a.user_id)`) as { rows: any[] };
      for (const r of rows) {
        try { await this.release(r.id, 'Book taken off the class'); released++; } catch (e) { if (e instanceof ForbiddenException) kept++; else throw e; }
      }
    }
    return { released, kept };
  }

  /**
   * Called when students join a class or teachers are put on a class: every "give automatically" licence of the
   * class's grade gives them a seat while seats last. Never fails the enrolment.
   */
  async autoGive(classId: string, userIds: string[], seatType: 'STUDENT' | 'TEACHER') {
    if (!userIds.length) return 0;
    const { rows: [c] } = await this.q.execute(sql`SELECT school_id, grade_id FROM classes WHERE id = ${classId}`) as { rows: any[] };
    if (!c) return 0;
    const { rows: linked } = await this.q.execute(sql`SELECT pool_id FROM class_books WHERE class_id = ${classId}`) as { rows: any[] };
    const { rows: autos } = await this.q.execute(sql`SELECT pool_id FROM school_auto_books WHERE school_id = ${c.school_id}`) as { rows: any[] };
    if (!autos.length && !linked.length) return 0;
    let given = 0;
    const pools = (await this.listPools({ schoolId: c.school_id, seatType }) as any[]).filter((p) => [...autos, ...linked].some((a) => a.pool_id === p.id) && this.live(p));
    for (const p of pools) {
      if (!linked.some((l) => l.pool_id === p.id)) {
        if (!c.grade_id) continue;
        const g = await this.gradeSets({ id: p.id, schoolId: c.school_id, productVersionId: p.productVersionId });
        if (![...g.book, ...g.extra].some((x) => x.id === c.grade_id)) continue;
      }
      const { rows } = await this.q.execute(sql`SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = ${seatType}
        WHERE u.id = ANY(${`{${userIds.join(',')}}`}::uuid[]) AND u.school_id = ${c.school_id} AND u.status = 'ACTIVE'
          AND NOT EXISTS (SELECT 1 FROM license_assignments a WHERE a.pool_id = ${p.id} AND a.user_id = u.id AND a.status IN ('ACTIVE','SUSPENDED'))`) as { rows: any[] };
      const give = rows.slice(0, Math.max(0, p.available)).map((r) => r.id);
      if (give.length) { await this.assign(p.id, give); given += give.length; }
    }
    return given;
  }

  // ---------- core: atomic seat assignment ----------
  private async grantEntitlements(assignmentId: string, pool: Pool, userId: string) {
    const items = await this.q.select({ editionId: bundleItems.editionId }).from(bundleItems).where(eq(bundleItems.productVersionId, pool.productVersionId));
    if (!items.length) return;
    await this.q.insert(accessEntitlements).values(items.map((i) => ({
      publisherId: pool.publisherId, schoolId: pool.schoolId, userId, editionId: i.editionId, assignmentId, validUntil: pool.validUntil,
    }))).onConflictDoUpdate({ target: [accessEntitlements.assignmentId, accessEntitlements.editionId], set: { active: true } });
  }
  private async setEntitlements(assignmentId: string, active: boolean) {
    await this.q.update(accessEntitlements).set({ active }).where(eq(accessEntitlements.assignmentId, assignmentId));
  }

  private async lockablePool(poolId: string) {
    const [pool] = await this.q.select().from(licensePools).where(eq(licensePools.id, poolId));
    if (!pool) throw new NotFoundException('Licence pool not found');
    if (this.ctx.schoolId && pool.schoolId !== this.ctx.schoolId) throw new ForbiddenException();
    if (pool.status !== 'ACTIVE') throw new ConflictException(`This licence pool is ${pool.status.toLowerCase()} — seats cannot be assigned.`);
    if (pool.validUntil <= new Date()) throw new ConflictException('This licence period has ended. A renewal order is needed.');
    return pool;
  }

  private async assertEligible(pool: Pool, userIds: string[]) {
    const role = pool.seatType === 'STUDENT' ? 'STUDENT' : 'TEACHER';
    const rows = await this.q.select({ id: users.id, schoolId: users.schoolId, status: users.status, name: users.displayName,
      hasRole: sql<boolean>`EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = ${qc(users.id)} AND r.role = ${role})` })
      .from(users).where(inArray(users.id, userIds));
    for (const id of userIds) {
      const u = rows.find((r) => r.id === id);
      if (!u || u.schoolId !== pool.schoolId) throw new BadRequestException('One of the selected users does not belong to this school.');
      if (u.status !== 'ACTIVE') throw new BadRequestException(`${u.name} is not an active account.`);
      if (!u.hasRole) throw new BadRequestException(`${u.name} is not a ${role.toLowerCase()} — ${pool.seatType.toLowerCase()} seats can only go to ${role.toLowerCase()}s.`);
    }
    return rows;
  }

  /**
   * Assign seats to users — all or nothing, inside the request transaction.
   * Concurrency: each seat row is locked with FOR UPDATE SKIP LOCKED, so two simultaneous requests can never take
   * the same seat, and capacity can never be exceeded (seats are finite rows). Partial unique indexes back this up.
   */
  async assign(poolId: string, userIds: string[]) {
    const ids = [...new Set(userIds)];
    if (!ids.length) throw new BadRequestException('Select at least one person.');
    const pool = await this.lockablePool(poolId);
    const people = await this.assertEligible(pool, ids);
    const created = [];
    for (const userId of ids) {
      const [dup] = await this.q.select({ id: licenseAssignments.id }).from(licenseAssignments)
        .where(and(eq(licenseAssignments.poolId, pool.id), eq(licenseAssignments.userId, userId), inArray(licenseAssignments.status, [...LIVE])));
      if (dup) throw new ConflictException(`${people.find((p) => p.id === userId)!.name} already holds a seat in this licence.`);
      const { rows } = await this.q.execute(sql`SELECT id, seat_no FROM license_seats WHERE pool_id = ${pool.id} AND status = 'AVAILABLE'
        ORDER BY seat_no LIMIT 1 FOR UPDATE SKIP LOCKED`);
      const seat = rows[0] as { id: string; seat_no: number } | undefined;
      if (!seat) throw new ConflictException(`No ${pool.seatType.toLowerCase()} seats left in this licence (${pool.quantity} purchased). A new or additional order is needed.`);
      await this.q.update(licenseSeats).set({ status: 'ASSIGNED' }).where(eq(licenseSeats.id, seat.id));
      const [a] = await this.q.insert(licenseAssignments).values({
        publisherId: pool.publisherId, schoolId: pool.schoolId, poolId: pool.id, seatId: seat.id, userId, assignedBy: this.ctx.userId,
      }).returning();
      await this.grantEntitlements(a.id, pool, userId);
      created.push({ assignmentId: a.id, userId, seatNo: seat.seat_no });
    }
    await this.audit.log('licensing.seat.assign', 'license_pool', pool.id,
      `Assigned ${created.length} ${pool.seatType.toLowerCase()} seat(s): ${people.map((p) => p.name).join(', ')}`, undefined, created, pool.schoolId);
    return { assigned: created };
  }

  private async assignment(id: string) {
    const [a] = await this.q.select({ a: licenseAssignments, pool: licensePools, name: users.displayName }).from(licenseAssignments)
      .innerJoin(licensePools, eq(licensePools.id, licenseAssignments.poolId)).innerJoin(users, eq(users.id, licenseAssignments.userId))
      .where(eq(licenseAssignments.id, id)).for('update', { of: licenseAssignments });
    if (!a) throw new NotFoundException('Seat assignment not found');
    if (this.ctx.schoolId && a.a.schoolId !== this.ctx.schoolId) throw new ForbiddenException();
    return a;
  }
  private async endAssignment(id: string, status: 'RELEASED' | 'REVOKED' | 'TRANSFERRED', reason: string) {
    const { a, pool, name } = await this.assignment(id);
    if (!LIVE.includes(a.status as any)) throw new ConflictException(`This seat assignment is already ${a.status.toLowerCase()}.`);
    await this.q.update(licenseAssignments).set({ status, endedAt: new Date(), endReason: reason }).where(eq(licenseAssignments.id, id));
    await this.setEntitlements(id, false);
    if (status !== 'TRANSFERRED') await this.q.update(licenseSeats).set({ status: 'AVAILABLE' }).where(eq(licenseSeats.id, a.seatId));
    // Pending transfer requests for this assignment become moot.
    if (status !== 'TRANSFERRED') await this.q.update(licenseTransfers).set({ status: 'CANCELLED', decidedAt: new Date(), decisionNote: `Seat ${status.toLowerCase()}` })
      .where(and(eq(licenseTransfers.assignmentId, id), eq(licenseTransfers.status, 'PENDING')));
    return { a, pool, name };
  }

  /** School admins may free TEACHER seats (staff changes). Student seats move only through publisher-approved transfers. */
  /**
   * Right to erasure: ends every live seat of a student (seats return to the pool) and then removes the
   * student's personal data in the database. Callers: school admin (own school) or publisher admin.
   */
  async eraseStudent(schoolId: string, studentId: string, confirmUsername: string) {
    const [u] = await this.q.select({ username: users.username }).from(users).where(and(eq(users.id, studentId), eq(users.schoolId, schoolId)));
    if (!u) throw new NotFoundException('Student not found in this school');
    if (String(u.username).toLowerCase() !== String(confirmUsername ?? '').trim().toLowerCase()) throw new BadRequestException('Type the student\'s username exactly to confirm.');
    const live = await this.q.select({ id: licenseAssignments.id }).from(licenseAssignments)
      .where(and(eq(licenseAssignments.userId, studentId), sql`${licenseAssignments.status} IN ('ACTIVE', 'SUSPENDED')`));
    for (const a of live) await this.endAssignment(a.id, 'RELEASED', 'Student data erased');
    // Voice recordings: the child's own, and voice notes in chats about the child.
    // a voice message keeps a short note (a message may not be completely empty)
    await this.q.execute(sql`UPDATE messages SET body = '🎤 Voice message (removed)' WHERE body = '' AND audio_id IN (SELECT id FROM audio_clips WHERE owner_id = ${studentId})`);
    const { rows: clips } = await this.q.execute(sql`DELETE FROM audio_clips WHERE owner_id = ${studentId}
      OR id IN (SELECT m.audio_id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.student_id = ${studentId} AND m.audio_id IS NOT NULL) RETURNING storage_key`);
    // Mail: what the child received, and anything the child wrote (replies).
    await this.q.execute(sql`DELETE FROM progress_overrides WHERE student_id = ${studentId}`);
    await this.q.execute(sql`DELETE FROM mail_recipients WHERE user_id = ${studentId}`);
    await this.q.execute(sql`DELETE FROM mail_messages WHERE sender_id = ${studentId}`);
    const { rows } = await this.q.execute(sql`SELECT erase_student_data(${studentId}::uuid, ${schoolId}::uuid, ${this.ctx.userId}::uuid) AS anon`);
    for (const c of clips as any[]) this.assets.driver.remove(c.storage_key).catch(() => undefined);
    return { ok: true, seatsFreed: live.length, username: (rows[0] as any).anon, recordingsDeleted: clips.length };
  }

  /** A seat a parent paid for online: the school cannot take it back or move it (the publisher can). */
  private async parentBought(poolId: string) {
    const { rows } = await this.q.execute(sql`SELECT 1 FROM license_pools p JOIN license_adjustments a ON a.id = p.adjustment_id WHERE p.id = ${poolId} AND a.kind = 'PARENT_PURCHASE'`);
    return rows.length > 0;
  }
  private async guardParentSeat(poolId: string) {
    if (this.ctx.schoolId && await this.parentBought(poolId)) throw new ForbiddenException('A parent bought this book for their child, so the school cannot take it back or move it. Contact your publisher.');
  }

  async release(id: string, reason: string) {
    const { a } = await this.assignment(id);
    await this.guardParentSeat(a.poolId);
    if (this.ctx.schoolId && a.poolId) {
      const [p] = await this.q.select({ seatType: licensePools.seatType }).from(licensePools).where(eq(licensePools.id, a.poolId));
      // a student seat given by mistake can be taken back within a few days; after that it moves only by a publisher-approved transfer
      if (p.seatType === 'STUDENT' && Date.now() - new Date(a.assignedAt).getTime() > UNDO_DAYS * 864e5)
        throw new ForbiddenException(`This book was given more than ${UNDO_DAYS} days ago, so it can no longer be undone. Use “Transfer” — it needs publisher approval.`);
    }
    const { pool, name } = await this.endAssignment(id, 'RELEASED', reason || (this.ctx.schoolId ? 'Undone by school' : 'Released'));
    await this.audit.log('licensing.seat.release', 'license_pool', pool.id, `Released ${pool.seatType.toLowerCase()} seat of ${name}`, undefined, { assignmentId: id, reason }, pool.schoolId);
    return { ok: true };
  }

  async revoke(id: string, reason: string) {
    const { pool, name } = await this.endAssignment(id, 'REVOKED', reason);
    await this.audit.log('licensing.seat.revoke', 'license_pool', pool.id, `Revoked seat of ${name}: ${reason}`, undefined, { assignmentId: id }, pool.schoolId);
    return { ok: true };
  }

  async setAssignmentSuspended(id: string, suspend: boolean, reason?: string) {
    const { a, pool, name } = await this.assignment(id);
    if (a.status !== (suspend ? 'ACTIVE' : 'SUSPENDED')) throw new ConflictException(`Assignment is ${a.status.toLowerCase()}.`);
    await this.q.update(licenseAssignments).set({ status: suspend ? 'SUSPENDED' : 'ACTIVE' }).where(eq(licenseAssignments.id, id));
    await this.setEntitlements(id, !suspend);
    await this.audit.log(suspend ? 'licensing.seat.suspend' : 'licensing.seat.reactivate', 'license_pool', pool.id,
      `${suspend ? 'Suspended' : 'Reactivated'} seat of ${name}${reason ? `: ${reason}` : ''}`, undefined, { assignmentId: id }, pool.schoolId);
    return { ok: true };
  }

  async setPoolSuspended(id: string, suspend: boolean, reason?: string) {
    const [p] = await this.q.select().from(licensePools).where(eq(licensePools.id, id));
    if (!p) throw new NotFoundException('Licence pool not found');
    if (p.status !== (suspend ? 'ACTIVE' : 'SUSPENDED')) throw new ConflictException(`Pool is ${p.status.toLowerCase()}.`);
    await this.q.update(licensePools).set({ status: suspend ? 'SUSPENDED' : 'ACTIVE' }).where(eq(licensePools.id, id));
    await this.audit.log(suspend ? 'licensing.pool.suspend' : 'licensing.pool.reactivate', 'license_pool', id,
      `${suspend ? 'Suspended' : 'Reactivated'} ${p.quantity} ${p.seatType.toLowerCase()} seats${reason ? `: ${reason}` : ''}`, undefined, undefined, p.schoolId);
    return { ok: true };
  }

  /** Revoke unassigned seats (e.g. a partial refund). Capacity shrinks; history stays. */
  async revokeUnassignedSeats(poolId: string, count: number, reason: string) {
    const [p] = await this.q.select().from(licensePools).where(eq(licensePools.id, poolId));
    if (!p) throw new NotFoundException('Licence pool not found');
    const { rows } = await this.q.execute(sql`UPDATE license_seats SET status = 'REVOKED' WHERE id IN (
      SELECT id FROM license_seats WHERE pool_id = ${poolId} AND status = 'AVAILABLE' ORDER BY seat_no DESC LIMIT ${count} FOR UPDATE SKIP LOCKED) RETURNING id`);
    if (rows.length < count) throw new ConflictException(`Only ${rows.length} unassigned seat(s) are available to revoke.`);
    await this.audit.log('licensing.seat.revoke_unassigned', 'license_pool', poolId, `Revoked ${count} unassigned ${p.seatType.toLowerCase()} seat(s): ${reason}`, undefined, undefined, p.schoolId);
    return { ok: true };
  }

  // ---------- adjustments (traceable source for non-order seats) ----------
  async createAdjustment(d: { schoolId: string; academicYearId: string; productVersionId: string; seatType: 'STUDENT' | 'TEACHER'; quantity: number;
    kind: 'COMPLIMENTARY' | 'TRIAL' | 'CORRECTION'; reason: string; validUntil?: string }) {
    const [ay] = await this.q.select().from(academicYears).where(and(eq(academicYears.id, d.academicYearId), eq(academicYears.schoolId, d.schoolId)));
    if (!ay) throw new BadRequestException('Academic year does not belong to this school');
    const [v] = await this.q.select().from(productVersions).where(eq(productVersions.id, d.productVersionId));
    if (!v || v.status === 'DRAFT') throw new BadRequestException('Choose an active (or retired) product version');
    const validUntil = d.validUntil ? new Date(d.validUntil) : ay.endsOn;
    if (validUntil <= new Date()) throw new BadRequestException('The validity date must be in the future');
    const [adj] = await this.q.insert(licenseAdjustments).values({
      publisherId: this.ctx.publisherId, schoolId: d.schoolId, academicYearId: ay.id, productVersionId: v.id, seatType: d.seatType, quantity: d.quantity,
      kind: d.kind, reason: d.reason, validUntil, approvedBy: this.ctx.userId,
    }).returning();
    const [pool] = await this.q.insert(licensePools).values({
      publisherId: this.ctx.publisherId, schoolId: d.schoolId, academicYearId: ay.id, productVersionId: v.id, seatType: d.seatType, quantity: d.quantity,
      adjustmentId: adj.id, validFrom: new Date() < ay.startsOn ? ay.startsOn : new Date(Math.min(Date.now(), validUntil.getTime() - 1000)), validUntil,
    }).returning();
    await this.commerce.createSeats(pool.id, d.schoolId, d.quantity);
    await this.audit.log('licensing.adjustment.create', 'license_pool', pool.id, `${d.kind.toLowerCase()} adjustment: +${d.quantity} ${d.seatType.toLowerCase()} seats — ${d.reason}`, undefined, adj, d.schoolId);
    return { adjustment: adj, poolId: pool.id };
  }

  // ---------- transfers (publisher approval required) ----------
  async requestTransfer(assignmentId: string, toUserId: string, reason: string) {
    const { a, pool, name } = await this.assignment(assignmentId);
    await this.guardParentSeat(a.poolId);
    if (!LIVE.includes(a.status as any)) throw new ConflictException('Only a current seat can be transferred.');
    if (toUserId === a.userId) throw new BadRequestException('Choose a different person.');
    const [to] = await this.assertEligible(pool, [toUserId]);
    const [exists] = await this.q.select({ id: licenseAssignments.id }).from(licenseAssignments)
      .where(and(eq(licenseAssignments.poolId, pool.id), eq(licenseAssignments.userId, toUserId), inArray(licenseAssignments.status, [...LIVE])));
    if (exists) throw new ConflictException(`${to.name} already holds a seat in this licence.`);
    const [t] = await this.q.insert(licenseTransfers).values({
      publisherId: pool.publisherId, schoolId: pool.schoolId, assignmentId, toUserId, reason, requestedBy: this.ctx.userId,
    }).returning();
    await this.audit.log('licensing.transfer.request', 'license_transfer', t.id, `Requested transfer of ${name}'s seat to ${to.name}: ${reason}`, undefined, t, pool.schoolId);
    return t;
  }

  async listTransfers(f: { status?: string; schoolId?: string }) {
    const w: SQL[] = [];
    if (f.status) w.push(eq(licenseTransfers.status, f.status as any));
    if (f.schoolId) w.push(eq(licenseTransfers.schoolId, f.schoolId));
    w.push(mySchoolIdIn(this.ctx, sql`${licenseTransfers.schoolId}`));
    return this.q.select({
      id: licenseTransfers.id, status: licenseTransfers.status, reason: licenseTransfers.reason, requestedAt: licenseTransfers.requestedAt,
      decidedAt: licenseTransfers.decidedAt, decisionNote: licenseTransfers.decisionNote, assignmentId: licenseTransfers.assignmentId,
      schoolName: schools.name, schoolCode: schools.code,
      fromUser: sql<string>`(SELECT u.display_name FROM license_assignments a JOIN users u ON u.id = a.user_id WHERE a.id = ${qc(licenseTransfers.assignmentId)})`,
      toUser: sql<string>`(SELECT display_name FROM users WHERE id = ${qc(licenseTransfers.toUserId)})`,
      product: sql<string>`(SELECT p.name || ' v' || v.version_no FROM license_assignments a JOIN license_pools lp ON lp.id = a.pool_id
        JOIN product_versions v ON v.id = lp.product_version_id JOIN products p ON p.id = v.product_id WHERE a.id = ${qc(licenseTransfers.assignmentId)})`,
      requestedBy: sql<string>`(SELECT display_name FROM users WHERE id = ${qc(licenseTransfers.requestedBy)})`,
    }).from(licenseTransfers).innerJoin(schools, eq(schools.id, licenseTransfers.schoolId))
      .where(w.length ? and(...w) : undefined).orderBy(desc(licenseTransfers.requestedAt)).limit(200);
  }

  private async transfer(id: string) {
    const [t] = await this.q.select().from(licenseTransfers).where(eq(licenseTransfers.id, id)).for('update');
    if (!t) throw new NotFoundException('Transfer request not found');
    if (this.ctx.schoolId && t.schoolId !== this.ctx.schoolId) throw new ForbiddenException();
    if (t.status !== 'PENDING') throw new ConflictException(`This request was already ${t.status.toLowerCase()}.`);
    return t;
  }

  /** Approval moves the SAME seat to the new person in one transaction; the old assignment is kept as history. */
  async approveTransfer(id: string, note?: string) {
    const t = await this.transfer(id);
    const { a, pool, name } = await this.endAssignment(t.assignmentId, 'TRANSFERRED', `Transferred (request ${t.id.slice(0, 8)})`);
    if (pool.status !== 'ACTIVE' || pool.validUntil <= new Date()) throw new ConflictException('The licence pool is not active any more.');
    const [to] = await this.assertEligible(pool, [t.toUserId]);
    const [na] = await this.q.insert(licenseAssignments).values({
      publisherId: pool.publisherId, schoolId: pool.schoolId, poolId: pool.id, seatId: a.seatId, userId: t.toUserId, assignedBy: this.ctx.userId, transferredFromId: a.id,
    }).returning();
    await this.grantEntitlements(na.id, pool, t.toUserId);
    await this.q.update(licenseTransfers).set({ status: 'APPROVED', decidedBy: this.ctx.userId, decidedAt: new Date(), decisionNote: note ?? null, newAssignmentId: na.id })
      .where(eq(licenseTransfers.id, id));
    await this.audit.log('licensing.transfer.approve', 'license_transfer', id, `Approved transfer of seat from ${name} to ${to.name}`, undefined, { newAssignmentId: na.id }, pool.schoolId);
    return { ok: true, newAssignmentId: na.id };
  }

  async decideTransfer(id: string, status: 'REJECTED' | 'CANCELLED', note?: string) {
    const t = await this.transfer(id);
    if (status === 'CANCELLED' && !this.ctx.schoolId && !this.ctx.staff) throw new ForbiddenException();
    await this.q.update(licenseTransfers).set({ status, decidedBy: this.ctx.userId, decidedAt: new Date(), decisionNote: note ?? null }).where(eq(licenseTransfers.id, id));
    await this.audit.log(`licensing.transfer.${status.toLowerCase()}`, 'license_transfer', id, `${status === 'REJECTED' ? 'Rejected' : 'Cancelled'} transfer request${note ? `: ${note}` : ''}`, undefined, undefined, t.schoolId);
    return { ok: true };
  }

  // ---------- dashboard ----------
  async dashboard(schoolId?: string) {
    const pools = await this.listPools({ schoolId });
    const now = Date.now();
    const sum = (fn: (p: (typeof pools)[number]) => number) => pools.reduce((n, p) => n + fn(p), 0);
    const live = (p: (typeof pools)[number]) => p.status === 'ACTIVE' && new Date(p.validUntil).getTime() > now;
    const totals = (type: 'STUDENT' | 'TEACHER') => {
      const ps = pools.filter((p) => p.seatType === type);
      const s = (fn: (p: (typeof pools)[number]) => number) => ps.reduce((n, p) => n + fn(p), 0);
      return {
        purchased: s((p) => p.quantity),
        assigned: s((p) => (live(p) ? p.assigned : 0)),
        available: s((p) => (live(p) ? p.available : 0)),
        suspended: s((p) => (p.status === 'SUSPENDED' ? p.quantity - p.revoked : p.suspended)),
        expired: s((p) => (p.status === 'EXPIRED' || (p.status === 'ACTIVE' && !live(p)) ? p.quantity - p.revoked : 0)),
        revoked: s((p) => p.revoked),
      };
    };
    const soon = pools.filter((p) => live(p) && new Date(p.validUntil).getTime() - now < 45 * 864e5);
    const pending = await this.listTransfers({ status: 'PENDING', schoolId });
    return { students: totals('STUDENT'), teachers: totals('TEACHER'), poolCount: pools.length, expiringSoon: soon, pendingTransfers: pending.length, totalSeats: sum((p) => p.quantity) };
  }

  /** Usage report by school × product (CSV-friendly rows). */
  async usageReport() {
    const pools = await this.listPools({});
    const map = new Map<string, any>();
    for (const p of pools) {
      const k = `${p.schoolId}|${p.productVersionId}|${p.academicYear}`;
      const r = map.get(k) ?? { school: p.schoolName, code: p.schoolCode, product: `${p.productName} v${p.versionNo}`, sku: p.sku, academicYear: p.academicYear,
        validUntil: p.validUntil, studentSeats: 0, studentAssigned: 0, teacherSeats: 0, teacherAssigned: 0, status: p.status };
      if (p.seatType === 'STUDENT') { r.studentSeats += p.quantity - p.revoked; r.studentAssigned += p.assigned; } else { r.teacherSeats += p.quantity - p.revoked; r.teacherAssigned += p.assigned; }
      map.set(k, r);
    }
    return [...map.values()];
  }

  // ---------- library & content access ----------
  /** Editions the current user may open. Duplicate grants (e.g. a bundle + a single book) collapse to one entry. */
  async library() {
    const c = this.ctx;
    const isSchoolAdmin = c.roles.includes('SCHOOL_ADMIN');
    const editionIds = await this.entitledEditionIds(c.userId, isSchoolAdmin ? c.schoolId : null);
    if (!editionIds.length) return [];
    return this.q.select({
      editionId: bookEditions.id, editionLabel: bookEditions.label, packageId: bookPackages.id, title: bookPackages.title, coverUrl: sql<string | null>`CASE WHEN ${bookPackages.coverVersion} IS NOT NULL THEN '/api/covers/' || ${bookPackages.id} || '?v=' || ${bookPackages.coverVersion} END`, coverColor: bookPackages.coverColor,
      description: bookPackages.description, grade: grades.name, subject: subjects.name,
      validUntil: sql<string>`(SELECT max(e.valid_until) FROM access_entitlements e WHERE e.edition_id = ${qc(bookEditions.id)} AND e.user_id = ${c.userId})`,
    }).from(bookEditions).innerJoin(bookPackages, eq(bookPackages.id, bookEditions.packageId))
      .innerJoin(grades, eq(grades.id, bookPackages.gradeId)).innerJoin(subjects, eq(subjects.id, bookPackages.subjectId))
      .where(inArray(bookEditions.id, editionIds)).orderBy(asc(grades.sort), asc(subjects.sort));
  }

  /** Live entitlements = active entitlement + active assignment + active, unexpired pool (checked at query time). */
  async entitledEditionIds(userId: string, schoolAdminOf?: string | null): Promise<string[]> {
    if (schoolAdminOf) {
      const { rows } = await this.q.execute(sql`SELECT DISTINCT b.edition_id FROM license_pools p JOIN bundle_items b ON b.product_version_id = p.product_version_id
        WHERE p.school_id = ${schoolAdminOf} AND p.status = 'ACTIVE' AND p.valid_until > now()
          AND NOT EXISTS (SELECT 1 FROM school_book_blocks k JOIN book_editions be ON be.package_id = k.package_id WHERE be.id = b.edition_id AND k.school_id = p.school_id)`);
      return rows.map((r: any) => r.edition_id);
    }
    const { rows } = await this.q.execute(sql`SELECT DISTINCT e.edition_id FROM access_entitlements e
      JOIN license_assignments a ON a.id = e.assignment_id AND a.status = 'ACTIVE'
      JOIN license_pools p ON p.id = a.pool_id AND p.status = 'ACTIVE' AND p.valid_until > now()
      WHERE e.user_id = ${userId} AND e.active AND e.valid_until > now()
        AND NOT EXISTS (SELECT 1 FROM school_book_blocks k JOIN book_editions be ON be.package_id = k.package_id WHERE be.id = e.edition_id AND k.school_id = p.school_id)`);
    return rows.map((r: any) => r.edition_id);
  }

  /** May the current (school) user open this asset? Checks entitlement + resource audience. */
  async canAccessAsset(assetId: string): Promise<boolean> {
    const c = this.ctx;
    if (c.staff) return true;
    const isSchoolAdmin = c.roles.includes('SCHOOL_ADMIN');
    const editions = await this.entitledEditionIds(c.userId, isSchoolAdmin ? c.schoolId : null);
    if (!editions.length) return false;
    // parts, units and lessons can be hidden from teachers or from students ("Visible to"); their files with them
    const vis = visibleFor(c) ?? ['ALL', 'TEACHER', 'STUDENT']; const audiences = vis; // "Students only" resources are hidden from teachers too
    const { rows } = await this.q.execute(sql`SELECT 1 FROM teaching_resources r
        LEFT JOIN book_components rc ON rc.id = r.component_id LEFT JOIN book_units ru ON ru.id = r.unit_id LEFT JOIN book_lessons rl ON rl.id = r.lesson_id
        WHERE r.asset_id = ${assetId} AND r.edition_id IN ${editions} AND r.audience::text IN ${audiences}
        AND COALESCE(rc.visible_to::text, 'ALL') IN ${vis} AND COALESCE(ru.visible_to::text, 'ALL') IN ${vis} AND COALESCE(rl.visible_to::text, 'ALL') IN ${vis}
      UNION ALL SELECT 1 FROM book_components bc WHERE bc.book_asset_id = ${assetId} AND bc.edition_id IN ${editions} AND bc.visible_to::text IN ${vis}
      UNION ALL SELECT 1 FROM page_hotspots h JOIN book_components hc ON hc.id = h.component_id WHERE h.asset_id = ${assetId} AND hc.edition_id IN ${editions} AND hc.visible_to::text IN ${vis} LIMIT 1`);
    return rows.length > 0;
  }
}
