import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { DbService, TenantCtx } from '../db/db.service';
import { sessions, userRoles, users } from '../db/schema';
import { AuditService } from '../audit/audit.service';
import { config } from '../config';
import { dummyHash, hashPassword, verifyPassword } from './password';
import { hashToken, STAFF_ROLES } from './auth.guard';

@Injectable()
export class AuthService {
  constructor(private readonly db: DbService, private readonly audit: AuditService) {}

  async login(schoolCode: string | undefined, username: string, password: string, ip?: string, userAgent?: string, remember = false) {
    const { rows } = await this.db.root.execute(sql`SELECT * FROM auth_find_login(${schoolCode?.trim() || ''}, ${username.trim()})`);
    const u = rows.length === 1 ? (rows[0] as any) : null;
    const lockedFor = (until: Date) => new HttpException(`Too many wrong passwords. This account is locked — try again in ${Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60_000))} minute(s), or ask your school admin to reset the password.`, HttpStatus.TOO_MANY_REQUESTS);
    if (u?.locked_until && new Date(u.locked_until) > new Date()) { await dummyHash(); throw lockedFor(new Date(u.locked_until)); }
    const ok = await verifyPassword(u?.password_hash ?? (await dummyHash()), password);
    if (u) {
      const { rows: r } = await this.db.root.execute(sql`SELECT auth_login_result(${u.user_id}, ${ok}) AS until`);
      const until = (r[0] as any).until;
      if (!ok && until) throw lockedFor(new Date(until));
    }
    if (!u || !ok) throw new UnauthorizedException('Wrong school code, username or password');
    if (u.school_id && u.school_status !== 'ACTIVE') {
      const { rows: [r] } = await this.db.root.execute(sql`SELECT school_registration_status(${u.school_id}) AS s`) as any;
      if (r?.s === 'PENDING') throw new ForbiddenException('Your school registration has been received and is waiting for approval by the publisher. You will be able to sign in once it is approved.');
      if (r?.s === 'REJECTED') throw new ForbiddenException('Your school registration was not approved. Please contact the publisher.');
      await this.demoExpired(u.school_id);
      throw new ForbiddenException('This school account is suspended. Please contact the publisher.');
    }
    if (u.user_status !== 'ACTIVE') throw new ForbiddenException('This account is not active.');
    return this.startSession(u, ip, userAgent, remember, 'Signed in');
  }

  /** A demo school past its end date: tell its people the demo is over and how to ask again. */
  private async demoExpired(schoolId: string) {
    const { rows: [d] } = await this.db.root.execute(sql`SELECT * FROM demo_school_expired(${schoolId})`) as any;
    if (!d?.expired) return;
    throw new ForbiddenException(`Your demo has expired. Please send your enquiry again to our sales team${d.email ? ` or by email to ${d.email}` : ' or by email'}.`);
  }

  /** Accounts of suspended or not yet approved schools cannot sign in (also with face / fingerprint). */
  async checkSchool(u: { school_id: string | null; school_status: string | null; user_status: string }) {
    if (u.school_id && u.school_status !== 'ACTIVE') {
      const { rows: [r] } = await this.db.root.execute(sql`SELECT school_registration_status(${u.school_id}) AS s`) as any;
      if (r?.s === 'PENDING') throw new ForbiddenException('Your school registration has been received and is waiting for approval by the publisher. You will be able to sign in once it is approved.');
      if (r?.s === 'REJECTED') throw new ForbiddenException('Your school registration was not approved. Please contact the publisher.');
      await this.demoExpired(u.school_id);
      throw new ForbiddenException('This school account is suspended. Please contact the publisher.');
    }
    if (u.user_status !== 'ACTIVE') throw new ForbiddenException('This account is not active.');
  }

  /**
   * A new session. Remember me: it lasts REMEMBER_DAYS (default 90) and survives closing the browser;
   * otherwise it lasts the usual time and ends when the browser is closed.
   */
  async startSession(u: { user_id: string; publisher_id: string; school_id: string | null }, ip: string | undefined, userAgent: string | undefined, remember: boolean, what: string) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + (remember ? Number(process.env.REMEMBER_DAYS || 90) * 24 : config.sessionTtlHours) * 3600_000);
    const base: TenantCtx = { userId: u.user_id, publisherId: u.publisher_id, schoolId: u.school_id, roles: [], staff: false, ip };
    await this.db.withContext(base, async () => {
      const roles = (await this.db.q.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.userId, u.user_id))).map((r) => r.role);
      if (!roles.length) throw new ForbiddenException('This account has no role assigned.');
      base.roles = roles; base.staff = roles.some((r) => STAFF_ROLES.includes(r));
      await this.db.refreshContext();
      await this.db.q.insert(sessions).values({ userId: u.user_id, tokenHash: hashToken(token), expiresAt, ip, userAgent: userAgent?.slice(0, 300) });
      await this.db.q.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, u.user_id));
      await this.audit.log('auth.login', 'user', u.user_id, remember ? `${what} (remember me)` : what);
    });
    return { token, expiresAt, remember };
  }

  async logout(ctx: TenantCtx & { sessionId?: string }) {
    if (ctx.sessionId) await this.db.q.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, ctx.sessionId));
  }

  async changePassword(ctx: TenantCtx & { sessionId?: string }, current: string, next: string) {
    const [u] = await this.db.q.select().from(users).where(eq(users.id, ctx.userId));
    if (!u || !(await verifyPassword(u.passwordHash, current))) throw new BadRequestException('Current password is wrong');
    if (current === next) throw new BadRequestException('Choose a different password');
    // the user's own password: no readable copy is kept
    await this.db.q.update(users).set({ passwordHash: await hashPassword(next), issuedPassword: null, mustChangePassword: false, updatedAt: new Date() }).where(eq(users.id, ctx.userId));
    // Sign out every other device.
    await this.db.q.update(sessions).set({ revokedAt: new Date() })
      .where(and(eq(sessions.userId, ctx.userId), isNull(sessions.revokedAt), ne(sessions.id, ctx.sessionId ?? '00000000-0000-0000-0000-000000000000')));
    await this.audit.log('auth.password_changed', 'user', ctx.userId, 'Changed password');
  }
}
