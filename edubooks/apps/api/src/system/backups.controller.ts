import { BadRequestException, Body, Controller, ForbiddenException, Get, Logger, NotFoundException, Param, Post, Put, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { eq } from 'drizzle-orm';
import { randomBytes } from 'crypto';
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import type { Response } from 'express';
import { Public, Roles } from '../common/decorators';
import { DbService } from '../db/db.service';
import { users } from '../db/schema';
import { verifyPassword } from '../auth/password';
import { AuditService } from '../audit/audit.service';

export class ScheduleDto {
  @IsOptional() @IsBoolean() on?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(23) hour?: number;
  @IsOptional() @IsString() @MaxLength(64) @Matches(/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$|^UTC$/) timeZone?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(30) keep?: number;
}
export class LinkDto {
  @IsString() @MaxLength(200) password!: string;
  /** a database snapshot file name, or "full" for everything (latest database + all files + settings) */
  @IsString() @MaxLength(80) @Matches(/^(full|edubooks-db-[0-9TZ]+\.tar\.gz)$/) what!: string;
}

const root = () => process.env.EDUBOOKS_APP_ROOT || '';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const edb = () => require(path.join(root(), 'embedded-db.js'));
const supported = () => !!root() && fs.existsSync(path.join(root(), 'embedded-db.js')) && process.env.DB_MODE === 'embedded';
/** One-time download links (10 minutes), so a download needs the password but works as a plain link. */
const links = new Map<string, { what: string; until: number; userId: string }>();

/**
 * Super admin → Backups: every night (default 12:00 midnight UAE time) the database, all uploaded files and the
 * settings are saved on the server. Shows the last result and lets the super admin run one now or download it.
 */
@ApiTags('system')
@Controller('system/backups')
export class BackupsController {
  private readonly log = new Logger('Backups');
  constructor(private readonly db: DbService, private readonly audit: AuditService) {}

  private need() { if (!supported()) throw new ForbiddenException('Automatic backups are part of the cPanel / CyberPanel package (built-in database). On this server, back up the database with your hosting tools.'); }

  @Roles('PUBLISHER_ADMIN') @Get()
  status() {
    if (!supported()) return { supported: false };
    return { supported: true, ...edb().backupStatus() };
  }

  @Roles('PUBLISHER_ADMIN') @Put('schedule')
  async setSchedule(@Body() d: ScheduleDto) {
    this.need();
    if (d.timeZone) { try { new Intl.DateTimeFormat('en', { timeZone: d.timeZone }); } catch { throw new BadRequestException('Unknown time zone'); } }
    const s = edb().setSchedule(d);
    await this.audit.log('system.backup_schedule', 'system', null, `Backups ${s.on ? `every night at ${String(s.hour).padStart(2, '0')}:00 ${s.timeZone}, keep ${s.keep}` : 'switched off'}`).catch(() => undefined);
    return edb().backupStatus();
  }

  /** Starts a full backup now (in the background; the database pauses for a few seconds). */
  @Roles('PUBLISHER_ADMIN') @Post('run')
  async run() {
    this.need();
    if (edb().backupStatus().running) throw new BadRequestException('A backup is running already.');
    await this.audit.log('system.backup_now', 'system', null, 'Backup started by hand').catch(() => undefined);
    const lg = (l: string, m: string) => (l === 'error' ? this.log.error(m) : this.log.log(m));
    setTimeout(() => { void edb().fullBackup(process.env.PG_SUPER_PASSWORD, lg, 'by hand'); }, 1500);
    return { started: true };
  }

  /** Checks the password and gives a one-time download link (10 minutes). */
  @Roles('PUBLISHER_ADMIN') @Post('link')
  async link(@Body() d: LinkDto) {
    this.need();
    const [u] = await this.db.q.select({ hash: users.passwordHash }).from(users).where(eq(users.id, this.db.ctx.userId!));
    if (!u || !(await verifyPassword(u.hash, d.password))) throw new BadRequestException('Your password is not correct.');
    if (d.what !== 'full' && !fs.existsSync(path.join(edb().BACKUPS, d.what))) throw new NotFoundException('That backup is no longer there.');
    for (const [k, v] of links) if (v.until < Date.now()) links.delete(k);
    const token = randomBytes(24).toString('base64url');
    links.set(token, { what: d.what, until: Date.now() + 10 * 60_000, userId: this.db.ctx.userId! });
    await this.audit.log('system.backup_download', 'system', null, d.what === 'full' ? 'Full backup downloaded' : `Database backup ${d.what} downloaded`).catch(() => undefined);
    return { url: `/api/system/backups/download/${token}` };
  }

  /** The download itself (one-time link). "full" is made on the fly: latest database + all files + settings. */
  @Public() @Get('download/:token')
  download(@Param('token') token: string, @Res() res: Response) {
    const l = links.get(token); links.delete(token);
    if (!l || l.until < Date.now() || !supported()) { res.status(404).send('This download link has expired. Open Super admin → Backups and download again.'); return; }
    const B: string = edb().BACKUPS;
    if (l.what !== 'full') {
      const f = path.join(B, path.basename(l.what));
      if (!fs.existsSync(f)) { res.status(404).send('Not found'); return; }
      res.setHeader('Content-Type', 'application/gzip'); res.setHeader('Content-Disposition', `attachment; filename="${path.basename(f)}"`); res.setHeader('Content-Length', String(fs.statSync(f).size));
      fs.createReadStream(f).on('error', () => res.destroy()).pipe(res); return;
    }
    const snaps = fs.readdirSync(B).filter((f) => /^edubooks-db-.*\.tar\.gz$/.test(f)).sort();
    const parts = [...(snaps.length ? [snaps[snaps.length - 1]] : []), ...['files', 'settings.env'].filter((p) => fs.existsSync(path.join(B, p)))];
    if (!parts.length) { res.status(404).send('There is no backup yet. Run one first.'); return; }
    const day = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/gzip'); res.setHeader('Content-Disposition', `attachment; filename="knowledge-gate-full-backup-${day}.tar.gz"`);
    const tar = spawn('tar', ['-czf', '-', '-C', B, ...parts], { stdio: ['ignore', 'pipe', 'ignore'] });
    tar.stdout.pipe(res); res.on('close', () => tar.kill());
  }
}
