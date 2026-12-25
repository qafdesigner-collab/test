import { FLIP_PAGE_REPORTER, guardScript } from '../common/protection';
import { AiModule } from '../ai/ai.module';
import { IndexerService } from '../ai/indexer.service';
import { bookComponents } from '../db/schema';
import { eq } from 'drizzle-orm';
import { denied, sameUser } from '../storage/files.controller';
import { BadRequestException, Body, Controller, Delete, Get, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import { diskStorage } from 'multer';
import { Request, Response } from 'express';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ManualTx, PUBLISHER_STAFF, Public, Roles } from '../common/decorators';
import { DbService } from '../db/db.service';
import { LmsModule } from '../lms/lms.module';
import { StorageModule } from '../storage/storage.module';
import { AUDIO_UNLOCK, FlipbookService, playerPage } from './flipbook.service';
import { SOUND_PROBE, TONE_SWF, soundCheckPage } from './sound-check';

const API_VERSION = (() => { try { return String(JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'package.json'), 'utf8')).version); } catch { return ''; } })();
import { appTmp } from '../common/tmp';

const TMP = appTmp('uploads');
const MAX_MB = Number(process.env.FLIPBOOK_MAX_MB || 1024);

/** Sends a Flash player file (compressed when the browser takes it); usable from the sandboxed CD player frame. */
function sendRuffle(svc: FlipbookService, file: string, req: Request, res: Response, cache: string) {
  let r = svc.ruffleFile(file, String(req.headers['accept-encoding'] ?? ''));
  // the compressed copy vanished between the check and now: send the plain file rather than fail every SWF
  if (r.encoding && !fs.existsSync(r.path)) r = { ...r, path: r.raw, encoding: null };
  res.setHeader('Content-Type', r.mime); res.setHeader('Cache-Control', cache); res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); res.setHeader('Vary', 'Accept-Encoding');
  // the real size too, so the CD player's loading bar shows true progress while a compressed copy arrives
  if (r.encoding) { res.setHeader('Content-Encoding', r.encoding); res.setHeader('X-Raw-Length', String(fs.statSync(r.raw).size)); res.setHeader('Access-Control-Expose-Headers', 'X-Raw-Length'); }
  res.setHeader('Content-Length', String(fs.statSync(r.path).size));
  fs.createReadStream(r.path).on('error', () => res.destroy()).pipe(res);
}

/** Headers for every flipbook response: framed only by the LMS, scripts sandboxed into an opaque origin. */
function flipHeaders(res: Response, mime: string) {
  res.setHeader('Content-Type', mime);
  res.removeHeader('X-Frame-Options');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); // loaded by the sandboxed (opaque-origin) page
  res.setHeader('Access-Control-Allow-Origin', '*');              // no cookies are ever sent or needed
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // a CD's SWF is the Flash file when the player loads it, and a player page when a menu opens it: never mix the two up in the cache
  res.setHeader('Vary', 'Sec-Fetch-Dest');
  const active = /html|svg|xml/.test(mime);
  res.setHeader('Content-Security-Policy', active
    ? "sandbox allow-scripts allow-popups allow-forms allow-modals allow-pointer-lock allow-downloads allow-presentation; frame-ancestors 'self'"
    : "frame-ancestors 'self'");
}

class UploadQuery { @IsOptional() @IsString() @Length(1, 120) unit?: string; @IsOptional() @IsString() @Length(0, 120) group?: string; @IsOptional() @IsUUID() replace?: string; }
class LinkQuery { @IsOptional() @IsUUID() unit?: string; }
class StartDto { @IsString() @Length(1, 500) file!: string; }
class UnitOrderDto { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @IsUUID('all', { each: true }) ids!: string[]; }
class UnitDto { @IsOptional() @IsString() @Length(0, 120) unitTitle?: string; @IsOptional() @IsString() @Length(0, 120) groupTitle?: string; @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10000) sort?: number; }

@ApiTags('flipbooks')
@Controller()
export class FlipbookController {
  constructor(private readonly svc: FlipbookService, private readonly db: DbService, private readonly indexer: IndexerService) {}

  @Roles(...PUBLISHER_STAFF) @ManualTx()
  @Post('publishing/components/:id/flipbook')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', {
    storage: diskStorage({ destination: TMP, filename: (_r: any, _f: any, cb: any) => cb(null, randomBytes(16).toString('hex')) }),
    limits: { fileSize: MAX_MB * 1048576, files: 1 },
  }))
  upload(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File, @Req() req: any, @Query() q: UploadQuery) {
    if (!file) throw new BadRequestException('Choose the flipbook (.zip with index.html, or .swf)');
    return this.db.withContext(req.ctx, async () => {
      const r = await this.svc.upload(id, file, { unitTitle: q.unit, groupTitle: q.group, replaceId: q.replace });
      // a part without a PDF: read its flipbook pages for the AI in the background (when the flipbook has page pictures)
      const [c] = await this.db.q.select({ pdf: bookComponents.bookAssetId }).from(bookComponents).where(eq(bookComponents.id, id));
      if (!c?.pdf && await this.svc.pageFiles(id)) await this.indexer.start(id).catch(() => undefined);
      return r;
    });
  }

  /** Every upload of a part: the main one and its units (e.g. one SWF per CD unit). */
  @Roles(...PUBLISHER_STAFF) @Get('publishing/components/:id/flipbooks')
  list(@Param('id', ParseUUIDPipe) id: string) { return this.svc.list(id); }
  @Roles(...PUBLISHER_STAFF) @Patch('publishing/flipbooks/:fid')
  updateUnit(@Param('fid', ParseUUIDPipe) fid: string, @Body() d: UnitDto) { return this.svc.updateUnit(fid, d); }
  /** A CD package: its SWF files, and the one it opens on. */
  @Roles(...PUBLISHER_STAFF) @Get('publishing/flipbooks/:fid/start-files')
  startFiles(@Param('fid', ParseUUIDPipe) fid: string) { return this.svc.startFiles(fid); }
  @Roles(...PUBLISHER_STAFF) @Put('publishing/components/:id/flipbook-order')
  orderUnits(@Param('id', ParseUUIDPipe) id: string, @Body() d: UnitOrderDto) { return this.svc.orderUnits(id, d.ids); }

  @Roles(...PUBLISHER_STAFF) @Patch('publishing/flipbooks/:fid/start')
  setStart(@Param('fid', ParseUUIDPipe) fid: string, @Body() d: StartDto) { return this.svc.setStart(fid, d.file); }
  @Roles(...PUBLISHER_STAFF) @Delete('publishing/flipbooks/:fid')
  removeOne(@Param('fid', ParseUUIDPipe) fid: string) { return this.svc.removeOne(fid); }

  @Roles(...PUBLISHER_STAFF)
  @Delete('publishing/components/:id/flipbook')
  remove(@Param('id', ParseUUIDPipe) id: string) { return this.svc.remove(id); }

  /** Signed address for the reader (licence checked). */
  /** The page pictures of an HTML5 flipbook (for choosing pages and previews). */
  @Get('reader/components/:id/flip-pages')
  flipPages(@Param('id', ParseUUIDPipe) id: string) { return this.svc.pages(id); }

  @Get('reader/components/:id/flipbook')
  link(@Param('id', ParseUUIDPipe) id: string, @Query() q: LinkQuery) { return this.svc.link(id, q.unit); }

  /** The Flash player (Ruffle) itself, for SWF resources opened in the platform's viewer. Open-source player files only. */
  @Public() @SkipThrottle() @ManualTx() @Get('ruffle/:file')
  ruffle(@Param('file') file: string, @Req() req: Request, @Res() res: Response) {
    // sound for Flash on iPad / iPhone (see AUDIO_UNLOCK); loaded before ruffle.js
    // Sound check: a page to open on a tablet when Flash lessons are silent (see sound-check.ts)
    if (file === 'sound-check') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); return void res.end(soundCheckPage(API_VERSION)); }
    if (file === 'sound-check-player') {
      // the same player and the same sandbox as a real lesson, with the sound meter added
      const html = this.svc.injectRuffle(playerPage('/api/ruffle/kg-tone.swf', undefined, { prefetch: true }), '').replace(/<head[^>]*>/i, (m) => `${m}<script>${SOUND_PROBE}</script>`);
      flipHeaders(res, 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); return void res.end(html);
    }
    if (file === 'kg-tone.swf') { res.setHeader('Content-Type', 'application/x-shockwave-flash'); res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Cache-Control', 'public, max-age=3600'); return void res.end(TONE_SWF); }
    if (file === 'kg-audio.js') { res.setHeader('Content-Type', 'text/javascript; charset=utf-8'); res.setHeader('Cache-Control', 'public, max-age=3600'); return void res.end(AUDIO_UNLOCK); }
    sendRuffle(this.svc, file, req, res, 'public, max-age=604800');
  }
  /** The same, at an address with the player's version: kept by browsers for a year (a new version gets a new address). */
  @Public() @SkipThrottle() @ManualTx() @Get('ruffle/:ver/:file')
  ruffleV(@Param('file') file: string, @Req() req: Request, @Res() res: Response) { sendRuffle(this.svc, file, req, res, 'public, max-age=31536000, immutable'); }

  @Public() @SkipThrottle() @ManualTx()
  @Get('flip/:token/*path')
  async serve(@Param('token') token: string, @Req() req: Request, @Res() res: Response) {
    const raw = (req.params as any).path;
    const segs: string[] = (Array.isArray(raw) ? raw : String(raw).split('/')).map((s: string) => { try { return decodeURIComponent(s); } catch { return '\0'; } });
    if (!segs.length || segs.some((s) => !s || s === '.' || s === '..' || s.includes('\0') || s.includes('/') || s.includes('\\'))) throw new NotFoundException();
    const base = `/api/flip/${token}`;
    if (segs[0] === '__ruffle' && segs.length === 2) {
      this.svc.verify(token);
      return sendRuffle(this.svc, segs[1], req, res, 'public, max-age=86400');
    }
    const t = this.svc.verify(token);
    // The link belongs to the person it was made for. Opened as a page (copied into another browser, a private window
    // or another device) it asks for that login. Parts of the book loaded by the book itself come from a sandboxed frame,
    // which browsers send without the sign-in cookie, so those are checked by the signed link alone.
    const dest = String(req.headers['sec-fetch-dest'] ?? (/text\/html/.test(String(req.headers.accept ?? '')) ? 'document' : ''));
    if ((req as any).ctx && !sameUser(req, t.user)) { denied(req, res); return; }
    if (!(req as any).ctx && dest === 'document') { denied(req, res); return; }
    // Protected readers: the flipbook works only inside the reader's frame, not opened as a page of its own.
    if (t.protect && String(req.headers['sec-fetch-dest'] ?? '') === 'document') { res.status(403).type('text/plain').send('This book can only be read inside the platform.'); return; }
    const f = await this.svc.file(token, segs.join('/'));
    // a SWF opened as a page (the CD's home, or a SWF its menu links to) gets the Flash player around it
    if (/\.swf$/i.test(f.path) && ['iframe', 'frame', 'document'].includes(dest)) {
      const enc = (p: string) => `${base}/${p.split('/').map(encodeURIComponent).join('/')}`;
      // a story app's pages: the story page has its own Back / Next, so no 🏠 here (on the CD's home page the 🏠 is hidden)
      let html = this.svc.injectRuffle(playerPage(enc(f.path), f.story ? undefined : enc(f.entry), { prefetch: !t.protect }), base);
      if (t.protect) html = html.replace(/<head[^>]*>/i, (m) => m + guardScript(t.watermark));
      flipHeaders(res, 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Length', String(Buffer.byteLength(html)));
      return res.end(html);
    }
    flipHeaders(res, f.mime);
    if (t.protect) res.setHeader('Cache-Control', 'no-store');
    const stream = await this.svc['assets'].driver.read(f.key);
    if (f.mime.startsWith('text/html')) {
      const chunks: Buffer[] = [];
      for await (const c of stream) chunks.push(c as Buffer);
      let html = Buffer.concat(chunks).toString('utf8');
      if (t.protect) html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + guardScript(t.watermark)) : guardScript(t.watermark) + html;
      if (f.kind === 'SWF') html = this.svc.injectRuffle(html, base);
      else html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, (m) => FLIP_PAGE_REPORTER + m) : html + FLIP_PAGE_REPORTER;
      res.setHeader('Content-Length', String(Buffer.byteLength(html)));
      return res.end(html);
    }
    res.setHeader('Content-Length', String(f.size));
    stream.on('error', () => res.destroy()).pipe(res);
  }
}

@Module({ imports: [LmsModule, StorageModule, AiModule], controllers: [FlipbookController], providers: [FlipbookService], exports: [FlipbookService] })
export class FlipbookModule {}
