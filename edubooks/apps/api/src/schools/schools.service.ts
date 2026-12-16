import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, inArray, or, sql, SQL } from 'drizzle-orm';
import { randomInt } from 'crypto';
import { DbService } from '../db/db.service';
import { qc } from '../db/qualify';
import { academicYears, productVersions, products, schools, sessions, users } from '../db/schema';
import { AuditService } from '../audit/audit.service';
import { LicensingService } from '../licensing/licensing.service';
import { SchoolUsersService } from './school-users.service';
import { NotificationsService } from '../notifications/notifications.service';
import { assertMySchool, mySchoolsWhere, salesOnly } from '../common/sales-scope';

/** How long a prospect's demo school works. */
export const DEMO_DAYS = 5;

@Injectable()
export class SchoolsService {
  constructor(private readonly db: DbService, private readonly audit: AuditService, private readonly users: SchoolUsersService, private readonly licensing: LicensingService, private readonly notifications: NotificationsService) {}
  private get q() { return this.db.q; }
  private mine(id: string) { return assertMySchool(this.q as any, this.db.ctx, id); }

  // ---------- one school's books: switch a book off (INACTIVE) or take it away (REMOVED), and undo ----------
  async books(schoolId: string) {
    await this.mine(schoolId);
    const [sc] = await this.q.select({ id: schools.id }).from(schools).where(eq(schools.id, schoolId));
    if (!sc) throw new NotFoundException('School not found');
    const { rows } = await this.q.execute(sql`SELECT bp.id, bp.title, bp.cover_color AS "coverColor",
        CASE WHEN bp.cover_version IS NOT NULL THEN '/api/covers/' || bp.id || '?v=' || bp.cover_version END AS "coverUrl",
        g.name AS grade, sj.name AS subject, bool_or(p.status = 'ACTIVE' AND p.valid_until > now()) AS licensed, max(p.valid_until) AS "validUntil",
        (SELECT count(DISTINCT ae.user_id)::int FROM access_entitlements ae JOIN book_editions e2 ON e2.id = ae.edition_id
          WHERE ae.school_id = ${schoolId} AND e2.package_id = bp.id AND ae.active) AS users,
        k.status AS block, k.reason, k.created_at AS "blockedAt"
      FROM license_pools p JOIN bundle_items b ON b.product_version_id = p.product_version_id
      JOIN book_editions e ON e.id = b.edition_id JOIN book_packages bp ON bp.id = e.package_id
      LEFT JOIN grades g ON g.id = bp.grade_id LEFT JOIN subjects sj ON sj.id = bp.subject_id
      LEFT JOIN school_book_blocks k ON k.school_id = p.school_id AND k.package_id = bp.id
      WHERE p.school_id = ${schoolId} AND p.status <> 'REVOKED'
      GROUP BY bp.id, bp.title, bp.cover_color, bp.cover_version, g.name, g.sort, sj.name, sj.sort, k.status, k.reason, k.created_at
      ORDER BY g.sort NULLS LAST, sj.sort NULLS LAST, bp.title`);
    return rows;
  }

  async setBook(schoolId: string, packageId: string, status: 'ACTIVE' | 'INACTIVE' | 'REMOVED', reason = '') {
    const [sc] = await this.q.select({ id: schools.id, name: schools.name }).from(schools).where(eq(schools.id, schoolId));
    if (!sc) throw new NotFoundException('School not found');
    const { rows: [bk] } = await this.q.execute(sql`SELECT id, title FROM book_packages WHERE id = ${packageId}`) as any;
    if (!bk) throw new NotFoundException('Book not found');
    if (status === 'ACTIVE') await this.q.execute(sql`DELETE FROM school_book_blocks WHERE school_id = ${schoolId} AND package_id = ${packageId}`);
    else await this.q.execute(sql`INSERT INTO school_book_blocks (school_id, publisher_id, package_id, status, reason, created_by)
      VALUES (${schoolId}, ${this.db.ctx.publisherId}, ${packageId}, ${status}, ${reason.slice(0, 300)}, ${this.db.ctx.userId})
      ON CONFLICT (school_id, package_id) DO UPDATE SET status = EXCLUDED.status, reason = EXCLUDED.reason, created_by = EXCLUDED.created_by, created_at = now()`);
    const what = status === 'ACTIVE' ? 'Gave back / switched on' : status === 'INACTIVE' ? 'Switched off' : 'Removed';
    await this.audit.log(`schools.book.${status.toLowerCase()}`, 'school', schoolId, `${what} "${bk.title}" for ${sc.name}${reason ? ` — ${reason}` : ''}`);
    return { status };
  }

  async list(f: { search?: string; status?: string; demo?: string; salesOwnerId?: string; page: number; pageSize: number }) {
    const w: SQL[] = [];
    if (f.search) w.push(or(ilike(schools.name, `%${f.search}%`), ilike(schools.code, `%${f.search}%`), ilike(schools.city, `%${f.search}%`))!);
    if (f.status) w.push(eq(schools.status, f.status as any));
    if (f.demo) w.push(eq(schools.isDemo, f.demo === 'true'));
    const mine = mySchoolsWhere(this.db.ctx); if (mine) w.push(mine);
    if (f.salesOwnerId) w.push(f.salesOwnerId === 'none' ? sql`${schools.salesOwnerId} IS NULL` : eq(schools.salesOwnerId, f.salesOwnerId));
    const where = w.length ? and(...w) : undefined;
    const items = await this.q.select({
      id: schools.id, name: schools.name, code: schools.code, city: schools.city, status: schools.status, isDemo: schools.isDemo, demoExpiresAt: schools.demoExpiresAt,
      curriculumId: schools.curriculumId, curriculumName: sql<string | null>`(SELECT c.name FROM curricula c WHERE c.id = ${qc(schools.curriculumId)})`,
      createdAt: schools.createdAt, salesOwnerId: schools.salesOwnerId, salesLocked: schools.salesLocked, convertRequestedAt: schools.convertRequestedAt, convertRequestedBy: schools.convertRequestedBy,
      salesOwnerName: sql<string | null>`(SELECT u.display_name FROM users u WHERE u.id = ${qc(schools.salesOwnerId)})`,
      students: sql<number>`(SELECT count(*)::int FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = 'STUDENT' WHERE u.school_id = ${qc(schools.id)})`,
      teachers: sql<number>`(SELECT count(*)::int FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = 'TEACHER' WHERE u.school_id = ${qc(schools.id)})`,
      seats: sql<number>`(SELECT coalesce(sum(quantity),0)::int FROM license_pools p WHERE p.school_id = ${qc(schools.id)} AND p.status = 'ACTIVE' AND p.valid_until > now() AND p.seat_type = 'STUDENT')`,
      assigned: sql<number>`(SELECT count(*)::int FROM license_assignments a JOIN license_pools p ON p.id = a.pool_id
        WHERE a.school_id = ${qc(schools.id)} AND a.status = 'ACTIVE' AND p.status = 'ACTIVE' AND p.valid_until > now() AND p.seat_type = 'STUDENT')`,
    }).from(schools).where(where).orderBy(asc(schools.name)).limit(f.pageSize).offset((f.page - 1) * f.pageSize);
    const [{ n }] = await this.q.select({ n: count() }).from(schools).where(where);
    return { items, total: n, page: f.page, pageSize: f.pageSize };
  }

  /** The curriculum must be visible in this publisher (RLS); a foreign id is rejected. */
  private async checkCurriculum(id?: string | null) {
    if (!id) return;
    const { rows } = await this.q.execute(sql`SELECT 1 FROM curricula WHERE id = ${id}`);
    if (!rows.length) throw new BadRequestException('Unknown curriculum');
  }

  async create(d: { name: string; code: string; city?: string; phone?: string; address?: string; curriculumId?: string; adminName: string; adminUsername: string; adminPassword: string }) {
    await this.checkCurriculum(d.curriculumId);
    const code = d.code.toUpperCase();
    const [dup] = await this.q.execute(sql`SELECT 1 FROM schools WHERE code = ${code}`).then((r) => r.rows);
    if (dup) throw new ConflictException(`School code ${code} is already taken`);
    const [s] = await this.q.insert(schools).values({
      publisherId: this.db.ctx.publisherId, name: d.name.trim(), code, city: d.city, phone: d.phone, address: d.address, curriculumId: d.curriculumId ?? null, createdBy: this.db.ctx.userId,
      salesOwnerId: salesOnly(this.db.ctx) ? this.db.ctx.userId : null, // a salesperson's new school is theirs
    }).returning();
    const [admin] = await this.users.create(s.id, 'SCHOOL_ADMIN', [{ displayName: d.adminName, username: d.adminUsername, password: d.adminPassword }]);
    await this.audit.log('school.create', 'school', s.id, `Registered school ${s.name} (${code})`, undefined, s, s.id);
    return { ...s, admin: { username: admin.username } };
  }

  async get(id: string) {
    await this.mine(id);
    const [s] = await this.q.select().from(schools).where(eq(schools.id, id));
    if (!s) throw new NotFoundException('School not found');
    const years = await this.q.select().from(academicYears).where(eq(academicYears.schoolId, id)).orderBy(desc(academicYears.startsOn));
    const admins = await this.q.select({ id: users.id, username: users.username, displayName: users.displayName, status: users.status, lastLoginAt: users.lastLoginAt })
      .from(users).where(and(eq(users.schoolId, id), sql`EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = ${qc(users.id)} AND r.role = 'SCHOOL_ADMIN')`));
    const roleCounts = await this.q.execute(sql`SELECT r.role::text AS role, count(*)::int AS n FROM users u JOIN user_roles r ON r.user_id = u.id WHERE u.school_id = ${id} GROUP BY r.role`);
    const licences = await this.licensing.dashboard(id);
    const [cur] = s.curriculumId ? (await this.q.execute(sql`SELECT name, code FROM curricula WHERE id = ${s.curriculumId}`)).rows as any[] : [];
    return { ...s, curriculumName: cur?.name ?? null, academicYears: years, admins, counts: Object.fromEntries(roleCounts.rows.map((r: any) => [r.role, r.n])), licences };
  }

  async update(id: string, d: { name?: string; city?: string; phone?: string; address?: string; curriculumId?: string | null }) {
    await this.mine(id);
    const [before] = await this.q.select().from(schools).where(eq(schools.id, id));
    if (!before) throw new NotFoundException('School not found');
    await this.checkCurriculum(d.curriculumId);
    const [row] = await this.q.update(schools).set({ ...d, updatedAt: new Date() }).where(eq(schools.id, id)).returning();
    await this.audit.log('school.update', 'school', id, `Updated profile of ${row.name}`, before, row, id);
    return row;
  }

  /** Sales team members (for the "Salesperson" choice), with how many schools each has. */
  async salesTeam() {
    const { rows } = await this.q.execute(sql`SELECT u.id, u.display_name AS name, u.username::text AS username,
        (SELECT count(*)::int FROM schools s WHERE s.sales_owner_id = u.id) AS schools
      FROM users u WHERE u.school_id IS NULL AND u.status = 'ACTIVE' AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'PUBLISHER_SALES')
      ORDER BY u.display_name`);
    return rows;
  }

  /** The super admin gives a school to a salesperson (or takes it back with null). */
  async setSalesOwner(ids: string[], userId: string | null) {
    let name = 'nobody';
    if (userId) {
      const { rows } = await this.q.execute(sql`SELECT u.display_name AS n FROM users u WHERE u.id = ${userId} AND u.school_id IS NULL AND u.status = 'ACTIVE'
        AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role IN ('PUBLISHER_SALES', 'PUBLISHER_ADMIN'))`);
      if (!rows.length) throw new BadRequestException('Choose an active member of the sales team.');
      name = (rows[0] as any).n;
    }
    const rows = await this.q.update(schools).set({ salesOwnerId: userId, updatedAt: new Date() }).where(inArray(schools.id, ids)).returning({ id: schools.id, name: schools.name });
    if (rows.length !== new Set(ids).size) throw new NotFoundException('School not found');
    for (const r of rows) await this.audit.log('school.sales_owner', 'school', r.id, `${r.name} assigned to ${name}`, undefined, { salesOwnerId: userId }, r.id);
    return { updated: rows.length };
  }

  async setStatus(id: string, status: 'ACTIVE' | 'SUSPENDED', reason?: string) {
    const [s] = await this.q.select().from(schools).where(eq(schools.id, id));
    if (!s) throw new NotFoundException('School not found');
    await this.q.update(schools).set({ status, updatedAt: new Date() }).where(eq(schools.id, id));
    // Session lookups already refuse suspended schools; revoking also cleans up existing sessions.
    if (status === 'SUSPENDED') await this.q.execute(sql`UPDATE sessions SET revoked_at = now() WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM users WHERE school_id = ${id})`);
    await this.audit.log(status === 'SUSPENDED' ? 'school.suspend' : 'school.reactivate', 'school', id, `${status === 'SUSPENDED' ? 'Suspended' : 'Reactivated'} ${s.name}${reason ? `: ${reason}` : ''}`, undefined, undefined, id);
    return { ok: true };
  }

  async addAcademicYear(schoolId: string, d: { name: string; startsOn: string; endsOn: string }) {
    await this.mine(schoolId);
    const [s] = await this.q.select().from(schools).where(eq(schools.id, schoolId));
    if (!s) throw new NotFoundException('School not found');
    const startsOn = new Date(d.startsOn); const endsOn = new Date(d.endsOn);
    if (!(endsOn > startsOn)) throw new BadRequestException('The end date must be after the start date');
    if (endsOn.getTime() - startsOn.getTime() > 400 * 864e5) throw new BadRequestException('An academic year can be at most ~13 months long');
    const [y] = await this.q.insert(academicYears).values({ publisherId: s.publisherId, schoolId, name: d.name.trim(), startsOn, endsOn }).returning();
    await this.audit.log('school.academic_year.create', 'school', schoolId, `Added academic year ${y.name}`, undefined, y, schoolId);
    return y;
  }

  async resetAdminPassword(schoolId: string, userId: string) { return this.users.resetPassword(schoolId, userId); }

  /**
   * Sales demo: a ready-to-use trial school. Trial seats come from a TRIAL adjustment (traceable licence source),
   * logins are generated and returned once, and the school stops working at the demo expiry date.
   */
  async createDemo(d: { name: string; city?: string; contact?: string; address?: string; phone?: string; email?: string; curriculumId?: string;
    adminName?: string; adminEmail?: string; adminPhone?: string; adminUsername?: string; adminPassword?: string; productVersionIds: string[]; days?: number }, personal?: { ownerId: string }) {
    // a prospect's demo school works for DEMO_DAYS days at most (a salesperson's own demo account is separate)
    const days = personal ? (d.days ?? 365) : Math.min(DEMO_DAYS, Math.max(1, d.days ?? DEMO_DAYS));
    const vs = personal
      ? await this.q.select({ id: productVersions.id, status: productVersions.status, name: products.name }).from(productVersions)
        .innerJoin(products, eq(products.id, productVersions.productId)).where(eq(productVersions.status, 'ACTIVE')).limit(20)
      : await this.q.select({ id: productVersions.id, status: productVersions.status, name: products.name }).from(productVersions)
        .innerJoin(products, eq(products.id, productVersions.productId)).where(inArray(productVersions.id, d.productVersionIds));
    if (!personal && (!vs.length || vs.length !== new Set(d.productVersionIds).size || vs.some((v) => v.status !== 'ACTIVE'))) throw new BadRequestException('Choose active products to demo');
    let code: string;
    do { code = `DEMO${randomInt(10000, 99999)}`; } while ((await this.q.execute(sql`SELECT 1 FROM schools WHERE code = ${code}`)).rows.length);
    const expires = new Date(Date.now() + days * 864e5);
    const [s] = await this.q.insert(schools).values({
      publisherId: this.db.ctx.publisherId, name: d.name.trim(), code, city: d.city || null, phone: d.phone || d.contact || null, address: d.address || null, email: d.email?.trim().toLowerCase() || null,
      curriculumId: d.curriculumId || null, isDemo: true, demoExpiresAt: expires, createdBy: this.db.ctx.userId,
      demoOwnerId: personal?.ownerId ?? null,
    }).returning();
    const [ay] = await this.q.insert(academicYears).values({ publisherId: s.publisherId, schoolId: s.id, name: `Trial ${new Date().toISOString().slice(0, 10)}`, startsOn: new Date(), endsOn: expires }).returning();
    const free = (u: string) => (u === (d.adminUsername || 'principal') ? undefined : u); // the admin's own login ID wins
    const logins = [
      ...(await this.users.create(s.id, 'SCHOOL_ADMIN', [{ displayName: d.adminName?.trim() || 'Principal (demo)', username: d.adminUsername || 'principal', password: d.adminPassword,
        email: d.adminEmail, phone: d.adminPhone }])).map((x) => ({ ...x, role: 'School admin' })),
      ...(await this.users.create(s.id, 'TEACHER', [{ displayName: 'Demo Teacher', username: free('teacher') }])).map((x) => ({ ...x, role: 'Teacher' })),
      ...(await this.users.create(s.id, 'STUDENT', [{ displayName: 'Demo Student 1', username: free('student1') }, { displayName: 'Demo Student 2', username: free('student2') }])).map((x) => ({ ...x, role: 'Student' })),
    ];
    const teacher = logins.find((l) => l.role === 'Teacher')!; const students = logins.filter((l) => l.role === 'Student');
    if (personal) {
      // a ready class (teacher + students) and a parent, so every part of the platform can be shown; no "change your password" step
      logins.push(...(await this.users.create(s.id, 'PARENT', [{ displayName: 'Demo Parent', username: 'parent1' }])).map((x) => ({ ...x, role: 'Parent' })));
      const parent = logins.find((l) => l.role === 'Parent')!;
      await this.q.execute(sql`SELECT setup_personal_demo(${s.id}, ${ay.id}, ${teacher.id}, ${`{${students.map((x) => x.id).join(',')}}`}::uuid[], ${parent.id})`);
    }
    for (const v of vs) {
      for (const [seatType, quantity, holders] of [['STUDENT', 5, students], ['TEACHER', 1, [teacher]]] as const) {
        const { poolId } = await this.licensing.createAdjustment({ schoolId: s.id, academicYearId: ay.id, productVersionId: v.id, seatType, quantity, kind: 'TRIAL',
          reason: `Sales demo for ${s.name}`, validUntil: expires.toISOString() });
        await this.licensing.assign(poolId, holders.map((h) => h.id));
      }
    }
    await this.audit.log('school.demo.create', 'school', s.id, `Created demo school ${s.name} (${code}) until ${expires.toISOString().slice(0, 10)} with ${vs.map((v) => v.name).join(', ')}`, undefined, undefined, s.id);
    return { schoolId: s.id, code, expiresAt: expires, logins: logins.map(({ role, displayName, username, password }) => ({ role, displayName, username, password })) };
  }

  /** Trial licences in a sales person's own demo school for the books that are new since it was made (the same 5 + 1 seats as at the start). */
  async topUpDemoBooks(schoolId: string) {
    const [sc] = (await this.q.execute(sql`SELECT id, name, demo_expires_at AS "expiresAt" FROM schools WHERE id = ${schoolId} AND is_demo AND demo_owner_id IS NOT NULL`)).rows as any[];
    if (!sc) return [];
    const [ay] = (await this.q.execute(sql`SELECT id FROM academic_years WHERE school_id = ${sc.id} ORDER BY starts_on DESC LIMIT 1`)).rows as any[];
    if (!ay) return [];
    const holders = async (role: string, n: number) => ((await this.q.execute(sql`SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id
      WHERE u.school_id = ${sc.id} AND r.role = ${role}::role AND u.status = 'ACTIVE' AND u.designation IS DISTINCT FROM 'Sample child (demo)' AND u.username <> 'teacher2'
      ORDER BY u.created_at, u.username LIMIT ${n}`)).rows as any[]).map((u) => u.id as string);
    const teachers = await holders('TEACHER', 1); const students = await holders('STUDENT', 2);
    const missing = (await this.q.execute(sql`SELECT v.id, p.name FROM product_versions v JOIN products p ON p.id = v.product_id
      WHERE v.status = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM license_pools lp WHERE lp.school_id = ${sc.id} AND lp.product_version_id = v.id)
        AND NOT EXISTS (SELECT 1 FROM license_pools lp JOIN product_versions v2 ON v2.id = lp.product_version_id WHERE lp.school_id = ${sc.id} AND v2.product_id = v.product_id AND lp.valid_until > now())
      ORDER BY p.name LIMIT 20`)).rows as any[];
    const validUntil = new Date(Math.max(Date.now() + 864e5, new Date(sc.expiresAt ?? Date.now() + 365 * 864e5).getTime())).toISOString();
    for (const v of missing)
      for (const [seatType, quantity, who] of [['STUDENT', 5, students], ['TEACHER', 1, teachers]] as const) {
        const { poolId } = await this.licensing.createAdjustment({ schoolId: sc.id, academicYearId: ay.id, productVersionId: v.id, seatType, quantity, kind: 'TRIAL', reason: `Sales demo for ${sc.name}`, validUntil });
        if (who.length) await this.licensing.assign(poolId, who);
      }
    return missing.map((v) => v.name as string);
  }

  async convertDemo(id: string) {
    const [s] = await this.q.select().from(schools).where(eq(schools.id, id));
    if (!s) throw new NotFoundException('School not found');
    if (!s.isDemo) throw new ConflictException('This school is already a customer.');
    // approved: the sales team still sees it in their list, but cannot open it until the super admin allows it
    await this.q.update(schools).set({ isDemo: false, demoExpiresAt: null, salesLocked: true, convertRequestedAt: null, convertRequestedBy: null, convertNote: null, updatedAt: new Date() }).where(eq(schools.id, id));
    await this.audit.log('school.demo.convert', 'school', id, `Approved demo ${s.name} as a customer school (closed to the sales team; trial seats keep their own expiry)`, undefined, undefined, id);
    return { ok: true };
  }

  /**
   * The sales team (for their demo schools) or the demo school's own admin asks the super admin to make it a customer.
   * The super admins get a notification; the request shows on their Schools page until they approve or decline it.
   */
  async requestConversion(id: string, note?: string) {
    if (salesOnly(this.db.ctx)) await this.mine(id);
    const [s] = await this.q.select({ isDemo: schools.isDemo, at: schools.convertRequestedAt }).from(schools).where(eq(schools.id, id));
    if (!s) throw new NotFoundException('School not found');
    if (!s.isDemo) throw new ConflictException('This school is already a customer.');
    const rows = (await this.q.execute(sql`SELECT * FROM request_demo_conversion(${id}, ${note ?? null})`)).rows as any[];
    const name = rows[0]?.school_name ?? 'A demo school'; const who = rows[0]?.who ?? '';
    await this.audit.log('school.demo.convert_request', 'school', id, `${who} asked to make demo ${name} a customer${note?.trim() ? `: ${note.trim().slice(0, 200)}` : ''}`, undefined, undefined, id);
    await this.notifications.notify(rows.map((r) => ({ id: r.admin_id })), { kind: 'DEMO_CONVERT_REQUEST', title: `Make ${name} a customer?`,
      body: `${who} asks to turn this demo school into a customer account.${note?.trim() ? ` “${note.trim().slice(0, 300)}”` : ''}`, link: `/admin/schools/${id}` }, { schoolId: id }).catch(() => undefined);
    return { ok: true, requestedAt: new Date() };
  }

  /** Super admin: the open requests to make a demo a customer. */
  convertRequests() {
    return this.q.select({ id: schools.id, name: schools.name, code: schools.code, city: schools.city, demoExpiresAt: schools.demoExpiresAt,
      requestedAt: schools.convertRequestedAt, requestedBy: schools.convertRequestedBy, note: schools.convertNote })
      .from(schools).where(and(eq(schools.isDemo, true), sql`${schools.convertRequestedAt} IS NOT NULL`)).orderBy(desc(schools.convertRequestedAt));
  }

  async declineConversion(id: string, reason?: string) {
    const [s] = await this.q.update(schools).set({ convertRequestedAt: null, convertRequestedBy: null, convertNote: null }).where(eq(schools.id, id)).returning({ name: schools.name });
    if (!s) throw new NotFoundException('School not found');
    await this.audit.log('school.demo.convert_decline', 'school', id, `Declined the request to make ${s.name} a customer${reason?.trim() ? `: ${reason.trim()}` : ''}`, undefined, undefined, id);
    return { ok: true };
  }

  /** Super admin: let the sales team open this school (its page and data), or close it to them again. */
  async setSalesAccess(id: string, allowed: boolean) {
    const [s] = await this.q.update(schools).set({ salesLocked: !allowed, updatedAt: new Date() }).where(eq(schools.id, id)).returning({ name: schools.name });
    if (!s) throw new NotFoundException('School not found');
    await this.audit.log(allowed ? 'school.sales.allow' : 'school.sales.lock', 'school', id,
      allowed ? `Let the sales team open ${s.name}` : `Closed ${s.name} to the sales team`, undefined, undefined, id);
    return { salesLocked: !allowed };
  }

  async extendDemo(id: string, days: number) {
    await this.mine(id);
    const [s] = await this.q.select().from(schools).where(eq(schools.id, id));
    if (!s?.isDemo) throw new ConflictException('Not a demo school');
    const base = Math.max(Date.now(), s.demoExpiresAt?.getTime() ?? 0);
    const until = new Date(base + days * 864e5);
    await this.q.update(schools).set({ demoExpiresAt: until }).where(eq(schools.id, id));
    // the demo's trial books keep working for the extra days too
    await this.q.execute(sql`UPDATE license_pools SET valid_until = greatest(valid_until, ${until.toISOString().slice(0, 10)}::date) WHERE school_id = ${id}`);
    await this.audit.log('school.demo.extend', 'school', id, `Extended demo until ${until.toISOString().slice(0, 10)}`, undefined, undefined, id);
    return { demoExpiresAt: until };
  }
}
