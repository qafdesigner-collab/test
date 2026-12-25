import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash } from 'crypto';
import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { IS_PUBLIC, ROLES } from '../common/decorators';
import { config } from '../config';

export const SESSION_COOKIE = 'eb_session';
export const hashToken = (t: string) => createHash('sha256').update(t).digest();
export const STAFF_ROLES = ['PUBLISHER_ADMIN', 'PUBLISHER_EDITOR', 'PUBLISHER_SALES'];

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly db: DbService, private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    const token: string | undefined = req.cookies?.[SESSION_COOKIE];
    if (token && token.length < 200) {
      const { rows } = await this.db.root.execute(sql`SELECT * FROM auth_session(${hashToken(token)}, ${config.sessionIdleMinutes})`);
      const s = rows[0] as any;
      if (s) {
        req.me = s;
        req.ctx = {
          userId: s.user_id, publisherId: s.publisher_id, schoolId: s.school_id, roles: s.roles,
          staff: s.roles.some((r: string) => STAFF_ROLES.includes(r)), ip: req.ip, sessionId: s.session_id, impersonatorId: s.impersonator_id ?? undefined,
        };
      }
    }
    if (isPublic) return true;
    if (!req.ctx) throw new UnauthorizedException('Please log in');
    // Parent accounts: default-deny. Only their own portal, notifications, messages, announcements, live lessons, the school calendar, the school timeline, the story shop, their own photo and welcome window, and sign-in/out.
    if (req.ctx.roles.length && req.ctx.roles.every((r: string) => r === 'PARENT')) {
      const p = String(req.path || req.url).replace(/\?.*$/, '');
      const ok = /^\/api\/(parent|notifications|auth|messages|chat|assistant|announcements|live|mail|me|timeline|feedback|feedback-stickers|fame|competitions|shop)(\/|$)/.test(p) || (req.method === 'GET' && (/^\/api\/calendar\/?$/.test(p) || /^\/api\/users\/[0-9a-f-]{36}\/photo$/.test(p) || /^\/api\/stories\/[0-9a-f-]{36}\/cover$/.test(p)));
      if (!ok) throw new ForbiddenException('This area is not available for parent accounts');
    }
    const required = this.reflector.getAllAndOverride<string[]>(ROLES, [context.getHandler(), context.getClass()]);
    if (required?.length && !req.ctx.roles.some((r: string) => required.includes(r))) {
      throw new ForbiddenException('You do not have permission for this action');
    }
    return true;
  }
}
