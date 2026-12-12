import { ConflictException, Controller, Get, HttpCode, Logger, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm';
import * as fs from 'fs';
import * as path from 'path';
import { Roles } from '../common/decorators';
import { appTmp } from '../common/tmp';
import { RUFFLE_VERSION } from '../flipbook/flipbook.service';
import { DbService } from '../db/db.service';
import { digitalAssets } from '../db/schema';
import { AuditService } from '../audit/audit.service';
import { AssetsService } from './assets.service';
import { mediaStatus, toolsDir } from './media-optimize';

/** Leftover files in the app's private working folder: pieces of uploads that never finished, half-made files. */
function junk(remove: boolean): { files: number; bytes: number } {
  let files = 0; let bytes = 0;
  const base = appTmp();
  const walk = (dir: string, maxAgeMs: number) => {
    let list: fs.Dirent[] = []; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        // the Flash player's compressed copies are a cache, not leftovers: keep the current player's, tidy older versions
        if (dir === base && e.name === `ruffle-${RUFFLE_VERSION}`) continue;
        if (dir === base) walk(p, e.name === 'chunked' ? 24 * 3600_000 : 3600_000);
        continue;
      }
      if (!e.isFile() || e.name === 'restart.txt') continue;
      try {
        const st = fs.statSync(p);
        if (Date.now() - st.mtimeMs < maxAgeMs) continue; // something arriving or being made right now
        files++; bytes += st.size;
        if (remove) fs.rmSync(p, { force: true });
      } catch { /* gone meanwhile */ }
    }
  };
  walk(base, 3600_000);
  return { files, bytes };
}

interface Job {
  running: boolean; stop: boolean; step: 'clean' | 'database' | 'files' | 'done';
  startedAt: string; finishedAt?: string; by?: string;
  junkFiles: number; junkBytes: number; sessions: number; notifications: number; messages: number;
  total: number; done: number; current?: string; before: number; after: number; failed: number; stopped?: boolean; error?: string;
}

/**
 * Super admin → Updates → Optimise: one button that makes the whole site lighter and quicker —
 * removes leftover temporary files, tidies the database, and makes older uploads (made before compression
 * existed, or before video compression was added) smaller, one file at a time in the background.
 */
@ApiTags('system')
@Roles('PUBLISHER_ADMIN')
@Controller('system/optimise')
export class OptimiseController {
  private readonly log = new Logger('Optimise');
  private job: Job | null = null;
  constructor(private readonly db: DbService, private readonly assets: AssetsService, private readonly audit: AuditService) {
    try { this.job = { ...JSON.parse(fs.readFileSync(this.stateFile(), 'utf8')), running: false }; } catch { /* never run */ }
  }
  private stateFile() { return path.join(path.dirname(toolsDir()), 'optimise.json'); }
  private save() { try { fs.writeFileSync(this.stateFile(), JSON.stringify({ ...this.job, stop: false })); } catch { /* not important */ } }

  /** Files not made smaller yet that this server can make smaller. */
  private async waiting() {
    const rows = await this.db.q.select({ id: digitalAssets.id, ext: digitalAssets.ext, size: digitalAssets.sizeBytes }).from(digitalAssets)
      .where(and(isNull(digitalAssets.optimizedAt), ne(digitalAssets.scanStatus, 'INFECTED')));
    return rows.filter((r) => AssetsService.plan(r.ext, Number(r.size)));
  }

  @Get()
  async report() {
    const [{ db }] = (await this.db.q.execute(sql`SELECT pg_database_size(current_database())::bigint AS db`)).rows as any[];
    const [files] = await this.db.q.select({ count: sql<number>`count(*)::int`, bytes: sql<number>`coalesce(sum(${digitalAssets.sizeBytes}), 0)::bigint` }).from(digitalAssets);
    const biggest = await this.db.q.select({ name: digitalAssets.originalName, ext: digitalAssets.ext, size: digitalAssets.sizeBytes, optimized: digitalAssets.optimizedAt })
      .from(digitalAssets).orderBy(desc(digitalAssets.sizeBytes)).limit(10);
    const w = await this.waiting();
    return {
      database: Number(db), files: { count: Number(files.count), bytes: Number(files.bytes) },
      waiting: { count: w.length, bytes: w.reduce((n, r) => n + Number(r.size), 0) },
      junk: junk(false), biggest: biggest.map((b) => ({ ...b, size: Number(b.size), optimized: !!b.optimized })),
      tools: mediaStatus(), job: this.job,
    };
  }

  @Post('run') @HttpCode(200)
  async run() {
    if (this.job?.running) throw new ConflictException('Optimise is already running.');
    const ctx = { ...this.db.ctx };
    const list = (await this.waiting()).sort((a, b) => Number(b.size) - Number(a.size)); // biggest first: most saved soonest
    this.job = { running: true, stop: false, step: 'clean', startedAt: new Date().toISOString(), junkFiles: 0, junkBytes: 0, sessions: 0, notifications: 0, messages: 0,
      total: list.length, done: 0, before: 0, after: 0, failed: 0 };
    await this.audit.log('system.optimise', 'system', null, `Optimise started (${list.length} files to make smaller)`).catch(() => undefined);
    setImmediate(() => this.work(ctx, list.map((r) => r.id)).catch((e) => { if (this.job) { this.job.error = String(e.message).slice(0, 300); this.finish(); } }));
    return this.job;
  }

  @Post('stop') @HttpCode(200)
  stop() { if (this.job?.running) this.job.stop = true; return this.job; }

  private finish() { if (!this.job) return; this.job.running = false; this.job.step = 'done'; this.job.current = undefined; this.job.finishedAt = new Date().toISOString(); this.save(); }

  private async work(ctx: any, ids: string[]) {
    const j = this.job!;
    // 1. leftover temporary files
    const g = junk(true); j.junkFiles = g.files; j.junkBytes = g.bytes;
    // 2. database tidy-up
    j.step = 'database';
    const [t] = (await this.db.detached(ctx, () => this.db.q.execute(sql`SELECT * FROM kg_tidy_database()`))).rows as any[];
    j.sessions = Number(t?.sessions_removed ?? 0); j.notifications = Number(t?.notifications_removed ?? 0); j.messages = Number(t?.messages_removed ?? 0);
    // 3. older files made smaller, one at a time (the site stays quick meanwhile)
    j.step = 'files'; this.save();
    for (const id of ids) {
      if (j.stop) { j.stopped = true; break; }
      const [row] = await this.db.detached(ctx, () => this.db.q.select().from(digitalAssets).where(eq(digitalAssets.id, id)));
      if (!row || row.optimizedAt) { j.done++; continue; }
      j.current = row.originalName;
      try { const r = await this.assets.compressNow(row, ctx); j.before += r.before; j.after += r.after; }
      catch (e: any) { j.failed++; this.log.warn(`${row.originalName}: ${e.message}`); }
      j.done++;
      if (j.done % 5 === 0) this.save();
    }
    this.finish();
    await this.db.detached(ctx, () => this.audit.log('system.optimise', 'system', null,
      `Optimise ${j.stopped ? 'stopped' : 'finished'}: ${j.done} files, saved ${((j.before - j.after) / 1048576).toFixed(1)} MB; removed ${j.junkFiles} leftover files, ${j.sessions} old sign-ins, ${j.notifications} old notifications`)).catch(() => undefined);
  }
}
