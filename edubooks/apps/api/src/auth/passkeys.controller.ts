import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { sql } from 'drizzle-orm';
import { Public } from '../common/decorators';
import { ParseUUIDPipe } from '@nestjs/common';
const Id = () => new ParseUUIDPipe();
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { AuthService } from './auth.service';
import { setSessionCookie } from './auth.controller';
import { PasskeyLoginDto, PasskeyRegisterDto } from './auth.dto';
import { b64u, makeChallenge, readChallenge, siteOf, verifyAssertion, verifyRegistration } from './webauthn';

/**
 * Face / fingerprint sign-in. A signed-in person turns it on for the device in their hand; after that the sign-in page
 * offers “Sign in with face or fingerprint” on that device. Only the device's public key is kept.
 */
@ApiTags('auth')
@Controller('auth')
export class PasskeysController {
  constructor(private readonly db: DbService, private readonly auth: AuthService, private readonly audit: AuditService) {}

  private async me() {
    const { rows: [u] } = await this.db.q.execute(sql`SELECT id, username, display_name FROM users WHERE id = ${this.db.ctx.userId}`) as any;
    return u;
  }

  /** The devices this person turned face / fingerprint sign-in on for. */
  @Get('passkeys')
  async list() {
    const { rows } = await this.db.q.execute(sql`SELECT id, name, created_at AS "createdAt", last_used_at AS "lastUsedAt" FROM user_passkeys WHERE user_id = ${this.db.ctx.userId} ORDER BY created_at DESC`);
    return rows;
  }

  @Post('passkeys/options') @HttpCode(200)
  async registerOptions(@Req() req: any) {
    const u = await this.me(); const site = siteOf(req);
    const { rows } = await this.db.q.execute(sql`SELECT credential_id FROM user_passkeys WHERE user_id = ${u.id}`);
    const c = makeChallenge('register', u.id);
    return {
      token: c.token,
      publicKey: {
        challenge: c.challenge, rp: { id: site.rpId, name: 'Knowledge Gate' },
        user: { id: b64u(Buffer.from(u.id)), name: String(u.username), displayName: String(u.display_name) },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
        excludeCredentials: rows.map((r: any) => ({ type: 'public-key', id: r.credential_id })),
        attestation: 'none', timeout: 120_000,
      },
    };
  }

  @Post('passkeys')
  async register(@Body() d: PasskeyRegisterDto, @Req() req: any) {
    const u = await this.me();
    let reg;
    try { reg = verifyRegistration(d, readChallenge(d.token, 'register', u.id), siteOf(req)); } catch (e: any) { throw new BadRequestException(e.message); }
    const name = (d.name ?? '').trim().slice(0, 120) || deviceName(req.headers['user-agent']);
    const { rows: [k] } = await this.db.q.execute(sql`INSERT INTO user_passkeys (user_id, publisher_id, school_id, credential_id, public_key, sign_count, name)
      VALUES (${u.id}, ${this.db.ctx.publisherId}, ${this.db.ctx.schoolId}, ${reg.credentialId}, ${reg.publicKey}, ${reg.count}, ${name})
      ON CONFLICT (credential_id) DO NOTHING RETURNING id, name`) as any;
    if (!k) throw new BadRequestException('Face / fingerprint sign-in is already on for this device');
    await this.audit.log('auth.passkey_on', 'user', u.id, `Face / fingerprint sign-in turned on (${name})`);
    return k;
  }

  @Delete('passkeys/:id')
  async remove(@Param('id', Id()) id: string) {
    const { rows: [k] } = await this.db.q.execute(sql`DELETE FROM user_passkeys WHERE id = ${id} AND user_id = ${this.db.ctx.userId} RETURNING name`) as any;
    if (k) await this.audit.log('auth.passkey_off', 'user', this.db.ctx.userId, `Face / fingerprint sign-in turned off (${k.name})`);
    return { ok: !!k };
  }

  // ---- signing in (nobody is signed in yet)
  @Public() @Post('passkey-login/options') @HttpCode(200)
  loginOptions(@Req() req: any) {
    const c = makeChallenge('login'); const site = siteOf(req);
    return { token: c.token, publicKey: { challenge: c.challenge, rpId: site.rpId, userVerification: 'required', allowCredentials: [], timeout: 120_000 } };
  }

  @Public()
  @Throttle({ default: { limit: Number(process.env.LOGIN_RATE_LIMIT || 60), ttl: 60_000 } })
  @Post('passkey-login') @HttpCode(200)
  async login(@Body() d: PasskeyLoginDto, @Req() req: any, @Res({ passthrough: true }) res: Response) {
    const { rows } = await this.db.root.execute(sql`SELECT * FROM passkey_find(${d.credentialId})`);
    const k = rows[0] as any;
    if (!k) throw new UnauthorizedException('Face / fingerprint sign-in is not set up for this device any more — sign in with your password and turn it on again.');
    let count: number;
    try { count = verifyAssertion(d, readChallenge(d.token, 'login'), siteOf(req), k.public_key, Number(k.sign_count)); } catch (e: any) { throw new UnauthorizedException(e.message); }
    try { await this.auth.checkSchool(k); } catch (e) { throw e instanceof ForbiddenException ? e : new ForbiddenException('This account cannot sign in.'); }
    await this.db.root.execute(sql`SELECT passkey_used(${d.credentialId}, ${count})`);
    const remember = d.remember !== false;
    const s = await this.auth.startSession(k, req.ip, req.headers['user-agent'], remember, 'Signed in with face / fingerprint');
    setSessionCookie(res, s.token, s.expiresAt, remember);
    return { ok: true };
  }
}

/** A readable name for the device, from its browser (e.g. “iPhone”, “Android phone”, “Windows computer”). */
function deviceName(ua = '') {
  return /iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet')
    : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows computer' : /CrOS/.test(ua) ? 'Chromebook' : 'This device';
}
