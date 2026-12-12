import { BadRequestException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import { diskStorage } from 'multer';
import { Response } from 'express';
import { createHash, randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { sql } from 'drizzle-orm';
import { ManualTx, PUBLISHER_STAFF, Roles } from '../common/decorators';
import { appTmp } from '../common/tmp';
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { AssetsService } from '../storage/assets.service';
import { StorageModule } from '../storage/storage.module';
import { LOGO_TYPES } from '../branding/branding.controller';
import { sharp, toolsDir } from '../storage/media-optimize';

/** Covers are shop-window pictures: at most this many pixels on the long side. */
const COVER_MAX_PX = 1200;
export const COVER_MAX_MB = 10;

/** SQL for a package's cover URL (null when no cover image was uploaded). */
export const coverUrlSql = (pkgAlias = 'p') => sql.raw(`CASE WHEN ${pkgAlias}.cover_version IS NOT NULL THEN '/api/covers/' || ${pkgAlias}.id || '?v=' || ${pkgAlias}.cover_version END`);

@Injectable()
export class CoversService {
  constructor(private readonly db: DbService, private readonly assets: AssetsService, private readonly audit: AuditService) {}

  async set(packageId: string, file: Express.Multer.File) {
    try {
      if (!file) throw new BadRequestException('Choose an image');
      let buf: Buffer = fs.readFileSync(file.path);
      let ext = Object.keys(LOGO_TYPES).find((k) => LOGO_TYPES[k].magic(buf));
      if (!ext) throw new BadRequestException(buf.subarray(0, 5).toString() === '%PDF-' ? 'Choose the cover page of the PDF in the cover window first' : 'The cover must be a PNG, JPG or WebP image, or a page of a PDF');
      // make it small: at most 1200 px, metadata removed, a good-quality JPEG (PNG with see-through parts stays PNG)
      const small = await shrinkCover(buf);
      if (small && small.buf.length < buf.length) { buf = small.buf; ext = small.ext; fs.writeFileSync(file.path, buf); }
      const { rows: [p] } = await this.db.q.execute(sql`SELECT id, title, cover_key FROM book_packages WHERE id = ${packageId}`) as any;
      if (!p) throw new NotFoundException('Book not found');
      const v = createHash('sha256').update(buf).digest('hex').slice(0, 16);
      const key = `${this.db.ctx.publisherId}/covers/${packageId}-${v}.${ext}`;
      await this.assets.driver.putFile(key, file.path, LOGO_TYPES[ext].mime);
      await this.db.q.execute(sql`UPDATE book_packages SET cover_key = ${key}, cover_mime = ${LOGO_TYPES[ext].mime}, cover_version = ${v}, updated_at = now() WHERE id = ${packageId}`);
      if (p.cover_key && p.cover_key !== key) this.assets.driver.remove(p.cover_key).catch(() => undefined);
      await this.audit.log('publishing.package.cover', 'book_package', packageId, `Uploaded a cover image for ${p.title}`);
      return { coverUrl: `/api/covers/${packageId}?v=${v}`, size: buf.length };
    } finally { if (file?.path) fs.promises.rm(file.path, { force: true }).catch(() => undefined); }
  }

  async remove(packageId: string) {
    const { rows: [p] } = await this.db.q.execute(sql`UPDATE book_packages SET cover_key = NULL, cover_mime = NULL, cover_version = NULL WHERE id = ${packageId} RETURNING title`) as any;
    if (!p) throw new NotFoundException('Book not found');
    return { coverUrl: null };
  }

  /** Any signed-in user of the publisher may see covers (they are shop-window images, not book content). */
  async read(packageId: string, width?: number) {
    const { rows: [p] } = await this.db.q.execute(sql`SELECT cover_key, cover_mime, cover_version FROM book_packages WHERE id = ${packageId}`) as any;
    if (!p?.cover_key) throw new NotFoundException('No cover');
    if (width) {
      const small = await this.thumb(packageId, p.cover_key, p.cover_version, width).catch(() => null);
      if (small) return { stream: fs.createReadStream(small), mime: 'image/webp' };
    }
    return { stream: await this.assets.driver.read(p.cover_key), mime: p.cover_mime };
  }

  /**
   * A small copy of the cover for lists and shelves (WebP, `width` px wide), made once and kept on disk.
   * Lists show covers 60–150 px wide, so this is a fraction of the full 1200 px picture.
   */
  private readonly making = new Map<string, Promise<string | null>>();
  private thumb(packageId: string, key: string, version: string, width: number): Promise<string | null> {
    const dir = path.join(path.dirname(toolsDir()), 'cache', 'covers');
    const file = path.join(dir, `${packageId}-${version}-${width}.webp`);
    if (fs.existsSync(file)) return Promise.resolve(file);
    const s = sharp(); if (!s) return Promise.resolve(null);
    let job = this.making.get(file);
    if (!job) {
      job = (async () => {
        fs.mkdirSync(dir, { recursive: true });
        const chunks: Buffer[] = [];
        for await (const c of await this.assets.driver.read(key)) chunks.push(c as Buffer);
        const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
        await s(Buffer.concat(chunks), { failOn: 'none' }).resize({ width, withoutEnlargement: true }).webp({ quality: 78, effort: 4 }).toFile(tmp);
        fs.renameSync(tmp, file);
        // small copies of this book's older covers are no longer used
        for (const f of fs.readdirSync(dir)) if (f.startsWith(`${packageId}-`) && !f.startsWith(`${packageId}-${version}-`)) fs.rmSync(path.join(dir, f), { force: true });
        return file;
      })().finally(() => this.making.delete(file));
      this.making.set(file, job);
    }
    return job;
  }
}

/** Widths the small covers come in (the browser asks for one; anything else is rounded up). */
export const COVER_WIDTHS = [160, 320, 640];

/** Resize and re-compress a cover picture with sharp; null when sharp is missing or the picture is broken. */
export async function shrinkCover(buf: Buffer): Promise<{ buf: Buffer; ext: 'jpg' | 'png' } | null> {
  const s = sharp(); if (!s) return null;
  try {
    const img = s(buf, { failOn: 'none' }).rotate();
    const meta = await img.metadata();
    const resized = img.resize({ width: COVER_MAX_PX, height: COVER_MAX_PX, fit: 'inside', withoutEnlargement: true });
    if (meta.hasAlpha && meta.format === 'png') {
      const st = await s(buf).stats().catch(() => null);
      if (st && !st.isOpaque) return { buf: await resized.png({ compressionLevel: 9, palette: true, quality: 85 }).toBuffer(), ext: 'png' };
    }
    return { buf: await resized.flatten({ background: '#ffffff' }).jpeg({ quality: 80, mozjpeg: true, progressive: true }).toBuffer(), ext: 'jpg' };
  } catch { return null; }
}

@ApiTags('covers')
@Controller()
export class CoversController {
  constructor(private readonly svc: CoversService, private readonly db: DbService) {}
  @SkipThrottle() @Get('covers/:id')
  async cover(@Param('id', new ParseUUIDPipe()) id: string, @Query('v') v: string | undefined, @Query('w') w: string | undefined, @Res() res: Response) {
    const want = Number(w) || 0;
    const width = want > 0 ? COVER_WIDTHS.find((x) => x >= want) ?? COVER_WIDTHS[COVER_WIDTHS.length - 1] : undefined;
    const c = await this.svc.read(id, width);
    // the link carries the cover's version (?v=…), so a new cover gets a new link: browsers may keep this one for a year
    res.setHeader('Content-Type', c.mime); res.setHeader('Cache-Control', v ? 'private, max-age=31536000, immutable' : 'private, max-age=604800'); res.setHeader('X-Content-Type-Options', 'nosniff');
    c.stream.on('error', () => res.destroy()).pipe(res);
  }
  @Roles(...PUBLISHER_STAFF) @ManualTx() @Post('publishing/packages/:id/cover')
  @UseInterceptors(FileInterceptor('file', { storage: diskStorage({ destination: appTmp('uploads'), filename: (_r: any, _f: any, cb: any) => cb(null, randomBytes(16).toString('hex')) }), limits: { fileSize: COVER_MAX_MB * 1048576, files: 1 } }))
  upload(@Param('id', new ParseUUIDPipe()) id: string, @UploadedFile() file: Express.Multer.File, @Req() req: any) { return this.db.withContext(req.ctx, () => this.svc.set(id, file)); }
  @Roles(...PUBLISHER_STAFF) @Delete('publishing/packages/:id/cover') remove(@Param('id', new ParseUUIDPipe()) id: string) { return this.svc.remove(id); }
}

@Module({ imports: [StorageModule], controllers: [CoversController], providers: [CoversService] })
export class CoversModule {}
