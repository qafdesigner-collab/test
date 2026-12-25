import { BadRequestException, ForbiddenException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { sees, visibleFor } from '../common/visibility';
import { detectFlipPages } from './flip-pages';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import * as fs from 'fs';
import * as zlib from 'zlib';
import * as os from 'os';
import * as path from 'path';
import { config } from '../config';
import { DbService } from '../db/db.service';
import { bookComponents, bookEditions, flipbookFiles, flipbooks } from '../db/schema';
import { AuditService } from '../audit/audit.service';
import { AssetsService } from '../storage/assets.service';
import { AccessService } from '../lms/access.service';
import { safeUnzip } from './safe-unzip';
import { guardScript, protectionFor } from '../common/protection';
import { appTmp } from '../common/tmp';

/** File types a flipbook may contain. Anything else (programs, server scripts…) is left out. */
export const FLIP_MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', xhtml: 'application/xhtml+xml', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json', xml: 'application/xml', txt: 'text/plain; charset=utf-8', csv: 'text/csv',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', m4v: 'video/mp4', flv: 'video/x-flv', f4v: 'video/mp4',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', eot: 'application/vnd.ms-fontobject',
  pdf: 'application/pdf', swf: 'application/x-shockwave-flash', wasm: 'application/wasm', map: 'application/json',
};
const extOf = (p: string) => path.extname(p).slice(1).toLowerCase();
const RUFFLE_DIR = path.dirname(require.resolve('@ruffle-rs/ruffle'));
const TOKEN_HOURS = 6;

@Injectable()
export class FlipbookService {
  private readonly log = new Logger('Flipbook');
  constructor(private readonly db: DbService, private readonly assets: AssetsService, private readonly audit: AuditService, private readonly access: AccessService) { warmRuffle(); }
  private get q() { return this.db.q; }

  // ---------------------------------------------------------------- upload (publisher staff)
  /**
   * Upload a flipbook / CD. With no unit: replaces the part's main upload. With `unitTitle`: adds a unit
   * (e.g. one SWF per CD unit). With `replaceId`: replaces that one unit's files and keeps its name and place.
   */
  async upload(componentId: string, file: { path: string; originalname: string; size: number }, opts: { unitTitle?: string; groupTitle?: string; replaceId?: string } = {}) {
    const tmp = fs.mkdtempSync(path.join(appTmp(), 'flip-'));
    try {
      const [c] = await this.q.select({ id: bookComponents.id, title: bookComponents.title, editionId: bookComponents.editionId, publisherId: bookComponents.publisherId })
        .from(bookComponents).where(eq(bookComponents.id, componentId));
      if (!c) throw new NotFoundException('Book part not found');
      const [e] = await this.q.select({ status: bookEditions.status }).from(bookEditions).where(eq(bookEditions.id, c.editionId));
      if (e?.status === 'ARCHIVED') throw new ConflictException('This edition is archived.');

      const head = Buffer.alloc(4); const fd = fs.openSync(file.path, 'r'); fs.readSync(fd, head, 0, 4, 0); fs.closeSync(fd);
      const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
      const isSwf = ['FWS', 'CWS', 'ZWS'].includes(head.subarray(0, 3).toString('latin1'));
      let files: { path: string; size: number }[]; let skipped = 0;
      if (isZip) {
        ({ files, skipped } = await safeUnzip(file.path, tmp, {
          maxFiles: Number(process.env.FLIPBOOK_MAX_FILES || 20000), maxBytes: Number(process.env.FLIPBOOK_MAX_UNPACKED_MB || 3072) * 1048576,
          allow: (n) => !!FLIP_MIME[extOf(n)],
        }).catch((e: Error) => {
          const m = String(e.message);
          throw new BadRequestException(/relative path|absolute path|unsafe/i.test(m) ? `Unsafe path in the zip: ${m.replace(/^.*?: /, '')}` : m);
        }));
      } else if (isSwf) {
        const name = (path.basename(file.originalname).replace(/[^\w.-]+/g, '_') || 'book.swf').replace(/\.swf$/i, '') + '.swf';
        fs.copyFileSync(file.path, path.join(tmp, name)); files = [{ path: name, size: file.size }];
      } else throw new BadRequestException('Upload a .zip (HTML or Flash flipbook) or a .swf file.');
      if (!files.length) throw new BadRequestException('The zip contains no usable flipbook files.');

      // main page: the shallowest index.html (any case); else start/default/main.html; else the only .html file; else a player for the main .swf
      const depth = (p: string) => p.split('/').length;
      const byDepth = (a: { path: string }, b: { path: string }) => depth(a.path) - depth(b.path) || a.path.length - b.path.length;
      const swfs = files.filter((f) => extOf(f.path) === 'swf').sort((a, b) => byDepth(a, b) || b.size - a.size);
      let entry = files.filter((f) => /^index\.html?$/i.test(path.posix.basename(f.path))).sort(byDepth)[0]?.path;
      const htmls = files.filter((f) => ['html', 'htm'].includes(extOf(f.path)));
      if (!entry) entry = htmls.filter((f) => /^(start|default|main|book|flipbook)\.html?$/i.test(path.posix.basename(f.path))).sort(byDepth)[0]?.path;
      if (!entry && htmls.length === 1) entry = htmls[0].path;
      // a Flash CD: it opens on its home / menu SWF; the SWFs it links to open when clicked (see playerPage)
      if (!entry && swfs.length) entry = mainSwf(swfs.map((x) => x.path));
      if (!entry) throw new BadRequestException(htmls.length
        ? `Could not tell which page opens the flipbook. Rename the main page to index.html (found: ${htmls.slice(0, 5).map((h) => h.path).join(', ')}${htmls.length > 5 ? ', …' : ''}).`
        : 'No index.html found. The main page of the flipbook must be called index.html.');
      const kind: 'HTML' | 'SWF' = swfs.length ? 'SWF' : 'HTML';

      // store every file, then switch the part to the new flipbook (old files are removed afterwards)
      const id = randomUUID(); const prefix = `${c.publisherId}/flipbooks/${id}`;
      const queue = [...files];
      await Promise.all(Array.from({ length: 6 }, async () => {
        for (let f = queue.shift(); f; f = queue.shift()) await this.assets.driver.putFile(`${prefix}/${f.path}`, path.join(tmp, ...f.path.split('/')), FLIP_MIME[extOf(f.path)]);
      }));
      const [old] = opts.replaceId
        ? await this.q.select().from(flipbooks).where(and(eq(flipbooks.id, opts.replaceId), eq(flipbooks.componentId, componentId)))
        : opts.unitTitle ? [] as (typeof flipbooks.$inferSelect)[]
        : await this.q.select().from(flipbooks).where(and(eq(flipbooks.componentId, componentId), isNull(flipbooks.unitTitle)));
      if (opts.replaceId && !old) throw new NotFoundException('That unit was not found');
      const unitTitle = old ? old.unitTitle : opts.unitTitle?.trim() || null;
      const groupTitle = old ? old.groupTitle : (unitTitle && opts.groupTitle?.trim().slice(0, 120)) || null;
      const sort = old ? old.sort : unitTitle ? Number(((await this.q.execute(sql`SELECT coalesce(max(sort), 0) + 1 AS n FROM flipbooks WHERE component_id = ${componentId}`)).rows[0] as any).n) : 0;
      const oldFiles = old ? await this.q.select({ path: flipbookFiles.path }).from(flipbookFiles).where(eq(flipbookFiles.flipbookId, old.id)) : [];
      if (old) await this.q.delete(flipbooks).where(eq(flipbooks.id, old.id));
      const total = files.reduce((n, f) => n + f.size, 0);
      const [row] = await this.q.insert(flipbooks).values({
        id, publisherId: c.publisherId, componentId, kind, storagePrefix: prefix, entry, fileCount: files.length, totalBytes: total,
        originalName: file.originalname.slice(0, 200), skippedFiles: skipped, uploadedBy: this.db.ctx.userId, unitTitle, groupTitle, sort,
      }).returning();
      for (let i = 0; i < files.length; i += 1000) {
        await this.q.insert(flipbookFiles).values(files.slice(i, i + 1000).map((f) => ({ flipbookId: id, publisherId: c.publisherId, path: f.path, sizeBytes: f.size, mimeType: FLIP_MIME[extOf(f.path)] })));
      }
      await this.audit.log('publishing.flipbook.upload', 'book_component', componentId, `Uploaded ${kind === 'SWF' ? 'Flash' : 'HTML'} ${unitTitle ? `unit “${unitTitle}”` : 'flipbook'} for “${c.title}” (${files.length} files)`, old ? { entry: old.entry, files: old.fileCount } : undefined, { entry, files: files.length, skipped });
      if (old) setTimeout(() => this.removeFiles(old.storagePrefix, oldFiles.map((f) => f.path)), 2000);
      return this.summary(row);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.rmSync(file.path, { force: true });
    }
  }

  // ---------------------------------------------------------------- story packages (an app / CD kept whole for one story)
  /** Keeps the files of a story's app / CD package (already unpacked in `dir`, paths relative to it). Returns its id. */
  async storeStoryPackage(storyId: string, publisherId: string, dir: string, files: { path: string; size: number }[], entry: string, originalName: string) {
    const usable = files.filter((f) => !!FLIP_MIME[extOf(f.path)]);
    const id = randomUUID(); const prefix = `${publisherId}/story-packages/${id}`;
    const queue = [...usable];
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let f = queue.shift(); f; f = queue.shift()) await this.assets.driver.putFile(`${prefix}/${f.path}`, path.join(dir, ...f.path.split('/')), FLIP_MIME[extOf(f.path)]);
    }));
    await this.q.insert(flipbooks).values({
      id, publisherId, componentId: null, storyId, kind: usable.some((f) => extOf(f.path) === 'swf') ? 'SWF' : 'HTML', storagePrefix: prefix, entry,
      fileCount: usable.length, totalBytes: usable.reduce((n, f) => n + f.size, 0), originalName: originalName.slice(0, 200),
      skippedFiles: files.length - usable.length, uploadedBy: this.db.ctx.userId,
    });
    for (let i = 0; i < usable.length; i += 1000) {
      await this.q.insert(flipbookFiles).values(usable.slice(i, i + 1000).map((f) => ({ flipbookId: id, publisherId, path: f.path, sizeBytes: f.size, mimeType: FLIP_MIME[extOf(f.path)] })));
    }
    return id;
  }

  /**
   * Signed address of a story package and its files (the caller has checked that the story may be opened).
   * `levels`: for a story pack opened by a student, the levels open to them — the pages of the other levels are refused.
   */
  async packageLink(id: string, levels: number[] | null = null) {
    const [f] = await this.q.select().from(flipbooks).where(eq(flipbooks.id, id));
    if (!f || !f.storyId) throw new NotFoundException('This story package was not found');
    const step = 3 * 3600; const exp = (Math.floor(Date.now() / 1000 / step) + 1) * step + (TOKEN_HOURS - 3) * 3600;
    const prot = await protectionFor(this.db);
    const token = this.sign(f.id, f.publisherId, exp, prot.protect ? prot.watermark || ' ' : '', this.db.ctx.userId, levels);
    const files = await this.q.select({ path: flipbookFiles.path, size: flipbookFiles.sizeBytes }).from(flipbookFiles).where(eq(flipbookFiles.flipbookId, f.id));
    const url = (p: string) => `/api/flip/${token}/${p.split('/').map(encodeURIComponent).join('/')}`;
    return { entry: f.entry, kind: f.kind, expiresAt: new Date(exp * 1000), files: files.map((x) => ({ path: x.path, size: Number(x.size) })), url };
  }

  /** The stored files of these packages, to remove after their rows are gone. */
  async packageFiles(ids: string[]) {
    const out: { prefix: string; paths: string[] }[] = [];
    for (const id of ids) {
      const [f] = await this.q.select({ prefix: flipbooks.storagePrefix }).from(flipbooks).where(eq(flipbooks.id, id));
      if (f) out.push({ prefix: f.prefix, paths: (await this.q.select({ path: flipbookFiles.path }).from(flipbookFiles).where(eq(flipbookFiles.flipbookId, id))).map((x) => x.path) });
    }
    return out;
  }
  dropFiles(list: { prefix: string; paths: string[] }[]) {
    setTimeout(() => { for (const x of list) void this.removeFiles(x.prefix, x.paths); }, 1000);
  }

  private async removeFiles(prefix: string, paths: string[]) {
    for (const p of paths) await this.assets.driver.remove(`${prefix}/${p}`).catch(() => undefined);
  }

  summary(f: typeof flipbooks.$inferSelect) {
    return { id: f.id, unitTitle: f.unitTitle, groupTitle: f.groupTitle, sort: f.sort, kind: f.kind, entry: f.entry, fileCount: f.fileCount, totalBytes: f.totalBytes, originalName: f.originalName, skippedFiles: f.skippedFiles, createdAt: f.createdAt };
  }

  /** All uploads of a part: the main one first, then the units in order. */
  async list(componentId: string) {
    const rows = await this.q.select().from(flipbooks).where(eq(flipbooks.componentId, componentId));
    return rows.sort((a, b) => Number(!!a.unitTitle) - Number(!!b.unitTitle) || a.sort - b.sort || +a.createdAt - +b.createdAt).map((f) => this.summary(f));
  }

  /** The SWF files of a CD package, and the one it opens on (the publisher can choose another). */
  async startFiles(id: string) {
    const [f] = await this.q.select().from(flipbooks).where(eq(flipbooks.id, id));
    if (!f) throw new NotFoundException('Unit not found');
    const rows = await this.q.select({ path: flipbookFiles.path }).from(flipbookFiles).where(eq(flipbookFiles.flipbookId, id));
    const swfs = rows.map((r) => r.path).filter((p) => /\.swf$/i.test(p)).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
    return { entry: f.entry, swfs: swfs.slice(0, 500), total: swfs.length };
  }
  async setStart(id: string, file: string) {
    const [f] = await this.q.select().from(flipbooks).where(eq(flipbooks.id, id));
    if (!f) throw new NotFoundException('Unit not found');
    const [ok] = await this.q.select({ path: flipbookFiles.path }).from(flipbookFiles).where(and(eq(flipbookFiles.flipbookId, id), eq(flipbookFiles.path, file)));
    if (!ok || !/\.(swf|html?)$/i.test(file)) throw new BadRequestException('Choose a .swf or .html file of this CD');
    const [row] = await this.q.update(flipbooks).set({ entry: file }).where(eq(flipbooks.id, id)).returning();
    await this.audit.log('publishing.flipbook.start', 'book_component', f.componentId, `CD now opens on “${file}”`, { entry: f.entry }, { entry: file });
    return this.summary(row);
  }

  async updateUnit(id: string, d: { unitTitle?: string; groupTitle?: string | null; sort?: number }) {
    const [f] = await this.q.select().from(flipbooks).where(eq(flipbooks.id, id));
    if (!f) throw new NotFoundException('Unit not found');
    const [row] = await this.q.update(flipbooks).set({ ...(d.unitTitle !== undefined ? { unitTitle: d.unitTitle.trim() || null } : {}), ...(d.sort !== undefined ? { sort: d.sort } : {}),
      ...(d.groupTitle !== undefined && f.unitTitle ? { groupTitle: d.groupTitle?.trim() || null } : {}) })
      .where(eq(flipbooks.id, id)).returning();
    await this.audit.log('publishing.flipbook.unit', 'book_component', f.componentId, `Unit “${row.unitTitle ?? 'main'}” updated`);
    return this.summary(row);
  }

  /** Puts the lessons (units) of a CD / flipbook part in this order, in one go: the first id gets place 1. */
  async orderUnits(componentId: string, ids: string[]) {
    const want = [...new Set(ids)];
    const rows = await this.q.select({ id: flipbooks.id }).from(flipbooks).where(and(eq(flipbooks.componentId, componentId), isNotNull(flipbooks.unitTitle)));
    const have = new Set(rows.map((r) => r.id));
    if (!rows.length) throw new NotFoundException('This part has no units');
    if (want.length !== rows.length || want.some((id) => !have.has(id))) throw new BadRequestException('The list must name every unit of this part once. Reload the page and try again.');
    await this.q.execute(sql`UPDATE flipbooks f SET sort = o.n FROM unnest(${`{${want.join(",")}}`}::uuid[]) WITH ORDINALITY AS o(id, n) WHERE f.id = o.id AND f.component_id = ${componentId}`);
    await this.audit.log('publishing.flipbook.order', 'book_component', componentId, `Units put in a new order (${want.length})`, undefined, { ids: want });
    return { ok: true };
  }

  async removeOne(id: string) {
    const [f] = await this.q.select().from(flipbooks).where(eq(flipbooks.id, id));
    if (!f) throw new NotFoundException('Unit not found');
    const files = await this.q.select({ path: flipbookFiles.path }).from(flipbookFiles).where(eq(flipbookFiles.flipbookId, f.id));
    await this.q.delete(flipbooks).where(eq(flipbooks.id, f.id));
    await this.audit.log('publishing.flipbook.remove', 'book_component', f.componentId, `Removed ${f.unitTitle ? `unit “${f.unitTitle}”` : 'the flipbook'}`, this.summary(f));
    setTimeout(() => this.removeFiles(f.storagePrefix, files.map((x) => x.path)), 1000);
    return { ok: true };
  }

  async remove(componentId: string) {
    const [f] = await this.q.select().from(flipbooks).where(and(eq(flipbooks.componentId, componentId), isNull(flipbooks.unitTitle)));
    if (!f) throw new NotFoundException('This part has no flipbook');
    const files = await this.q.select({ path: flipbookFiles.path }).from(flipbookFiles).where(eq(flipbookFiles.flipbookId, f.id));
    await this.q.delete(flipbooks).where(eq(flipbooks.id, f.id));
    await this.audit.log('publishing.flipbook.remove', 'book_component', componentId, 'Removed the flipbook', this.summary(f));
    setTimeout(() => this.removeFiles(f.storagePrefix, files.map((x) => x.path)), 1000);
    return { ok: true };
  }

  // ---------------------------------------------------------------- reading (licence checked)
  /** Signed, time-limited address of the flipbook; staff preview or a licensed reader only. */
  async link(componentId: string, flipbookId?: string) {
    const all = await this.list(componentId);
    const pick = flipbookId ? all.find((x) => x.id === flipbookId) : all[0];
    const [f] = pick ? await this.q.select().from(flipbooks).where(eq(flipbooks.id, pick.id)) : [];
    if (!f) throw new NotFoundException(flipbookId ? 'That unit was not found' : 'No flipbook has been uploaded for this part');
    if (!this.db.ctx.staff) {
      const [c] = await this.q.select({ editionId: bookComponents.editionId, visibleTo: bookComponents.visibleTo }).from(bookComponents).where(eq(bookComponents.id, componentId));
      await this.access.assertEdition(c.editionId);
      if (!sees(visibleFor(this.db.ctx), c.visibleTo)) throw new ForbiddenException(`This part is for ${c.visibleTo === 'TEACHER' ? 'teachers' : 'students'} only`);
    }
    // the link stays the same for 3 hours (it is valid 6–9 hours), so the CD's files can come from the browser's cache when opened again
    const step = 3 * 3600; const exp = (Math.floor(Date.now() / 1000 / step) + 1) * step + (TOKEN_HOURS - 3) * 3600;
    const prot = await protectionFor(this.db);
    const token = this.sign(f.id, f.publisherId, exp, prot.protect ? prot.watermark || ' ' : '', this.db.ctx.userId);
    // a whole CD package (several SWFs): every file becomes a button under the player — home first, the end / exit file last
    const files = f.kind === 'SWF' ? cdFiles((await this.q.select({ path: flipbookFiles.path }).from(flipbookFiles).where(eq(flipbookFiles.flipbookId, f.id))).map((r) => r.path), f.entry) : [];
    const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');
    return { url: `/api/flip/${token}/${enc(f.entry)}`, kind: f.kind, expiresAt: new Date(exp * 1000),
      id: f.id, units: all.map((x) => ({ id: x.id, title: x.unitTitle, group: x.groupTitle ?? null, file: fileLabel(x.originalName) })),
      files: files.length > 1 ? files.map((x) => ({ ...x, url: `/api/flip/${token}/${enc(x.path)}` })) : [] };
  }

  /** Page pictures of the part's HTML5 flipbook (main upload first, then units), for page choosing and reading text. */
  async pageFiles(componentId: string) {
    const all = (await this.q.select().from(flipbooks).where(eq(flipbooks.componentId, componentId)))
      .filter((f) => f.kind === 'HTML').sort((a, b) => Number(!!a.unitTitle) - Number(!!b.unitTitle) || a.sort - b.sort);
    for (const f of all) {
      const files = await this.q.select({ path: flipbookFiles.path }).from(flipbookFiles).where(eq(flipbookFiles.flipbookId, f.id));
      const pages = detectFlipPages(files.map((x) => x.path));
      if (pages.length) return { flipbook: f, pages };
    }
    return null;
  }
  /** Page pictures with signed addresses, for the page picker (licence and "Visible to" are checked by link()). */
  async pages(componentId: string) {
    const found = await this.pageFiles(componentId);
    if (!found) return { pages: [] as { n: number; src: string; thumb: string }[] };
    const l = await this.link(componentId, found.flipbook.id);
    const base = l.url.slice(0, l.url.indexOf('/', '/api/flip/'.length) + 1);
    const enc = (p: string) => base + p.split('/').map(encodeURIComponent).join('/');
    return { pages: found.pages.map((p) => ({ n: p.n, src: enc(p.path), thumb: enc(p.thumb ?? p.path) })), expiresAt: l.expiresAt };
  }

  private mac(payload: string) { return createHmac('sha256', config.fileUrlSecret).update(`flip:${payload}`).digest('base64url').slice(0, 32); }
  private sign(id: string, pub: string, exp: number, watermark = '', userId = '', levels: number[] | null = null) {
    // levels: a bit for each open level (1…99) in base 36
    const lv = levels ? `.l:${levels.reduce((m, n) => m | (1n << BigInt(n)), 0n).toString(36)}` : '';
    const payload = Buffer.from(`${id}.${pub}.${exp}.u:${userId}${lv}${watermark ? `.${Buffer.from(watermark).toString('base64url')}` : ''}`).toString('base64url');
    return `${payload}.${this.mac(payload)}`;
  }
  verify(token: string) {
    const [payload, sig] = String(token).split('.');
    if (!payload || !sig) throw new NotFoundException();
    const a = Buffer.from(this.mac(payload)); const b = Buffer.from(sig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new NotFoundException();
    const [id, pub, exp, ...rest] = Buffer.from(payload, 'base64url').toString().split('.');
    if (!id || !pub || Number(exp) < Date.now() / 1000) throw new NotFoundException('This link has expired. Reopen the book.');
    const user = rest[0]?.startsWith('u:') ? rest.shift()!.slice(2) : '';
    let levels: number[] | null = null;
    if (rest[0]?.startsWith('l:')) {
      const m = [...rest.shift()!.slice(2)].reduce((v, c) => v * 36n + BigInt(parseInt(c, 36)), 0n);
      levels = Array.from({ length: 99 }, (_, i) => i + 1).filter((n) => (m >> BigInt(n)) & 1n);
    }
    const wm = rest[0];
    return { id, pub, user, levels, protect: wm !== undefined, watermark: wm ? Buffer.from(wm, 'base64url').toString().trim() : '' };
  }

  /** Finds one file of a flipbook (RLS: inside the flipbook's publisher). */
  async file(token: string, rel: string) {
    const t = this.verify(token);
    return this.db.withContext({ userId: '', publisherId: t.pub, schoolId: null, roles: [], staff: false }, async () => {
      const [f] = await this.q.select({ prefix: flipbooks.storagePrefix, kind: flipbooks.kind, entry: flipbooks.entry, storyId: flipbooks.storyId }).from(flipbooks).where(eq(flipbooks.id, t.id));
      if (!f) throw new NotFoundException();
      let [file] = await this.q.select().from(flipbookFiles).where(and(eq(flipbookFiles.flipbookId, t.id), eq(flipbookFiles.path, rel)));
      if (!file && f.kind === 'SWF') {
        // CDs were made on Windows: a menu may ask for “Unit1\\A.SWF” or start “A.exe” (a projector) — find the SWF by name
        const want = rel.replace(/\\/g, '/').toLowerCase(); const asSwf = want.replace(/\.(exe|app)$/, '.swf');
        const base = path.posix.basename(asSwf);
        const rows = await this.q.select().from(flipbookFiles).where(and(eq(flipbookFiles.flipbookId, t.id),
          sql`(lower(${flipbookFiles.path}) IN (${want}, ${asSwf}) OR lower(${flipbookFiles.path}) = ${base} OR right(lower(${flipbookFiles.path}), ${base.length + 1}) = ${'/' + base})`));
        file = rows.find((r) => r.path.toLowerCase() === want) ?? rows.find((r) => r.path.toLowerCase() === asSwf)
          ?? rows.sort((a, b) => a.path.split('/').length - b.path.split('/').length)[0];
      }
      if (!file) throw new NotFoundException();
      // a story pack: a page of a level that is not open (yet) for this student is refused
      if (f.storyId && t.levels) {
        const [lock] = await this.q.execute(sql`SELECT level FROM story_resources WHERE package_id = ${t.id} AND path = ${file.path}
          AND section <> 'HIDDEN' AND level IS NOT NULL AND NOT (level = ANY(${`{${t.levels.join(',')}}`}::int[])) LIMIT 1`).then((r) => r.rows);
        if (lock) throw new NotFoundException('This level is not open yet');
      }
      return { key: `${f.prefix}/${file.path}`, path: file.path, mime: file.mimeType, size: file.sizeBytes, kind: f.kind, entry: f.entry, story: !!f.storyId };
    });
  }

  ruffleFile(name: string, acceptEncoding = '') {
    if (!/^(ruffle\.js|[\w.-]+\.wasm)$/.test(name)) throw new NotFoundException();
    const p = path.join(RUFFLE_DIR, name);
    if (!fs.existsSync(p)) throw new NotFoundException();
    const mime = name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript; charset=utf-8';
    // the player is big (the .wasm is ~14 MB): send a compressed copy (~4 MB) when the browser takes one
    for (const [enc, ext] of [['br', '.br'], ['gzip', '.gz']] as const) {
      if (!new RegExp(`\\b${enc}\\b`).test(acceptEncoding)) continue;
      const z = ruffleCompressed(name, ext);
      if (z) return { path: z, raw: p, mime, encoding: enc };
    }
    return { path: p, raw: p, mime, encoding: null as string | null };
  }

  /** Adds the Flash player (Ruffle) to pages of SWF flipbooks, so <object>/<embed> SWFs play without Flash. */
  injectRuffle(html: string, base: string) {
    // the player comes from one fixed address (not inside the signed link), so the browser keeps it and does not download 14 MB again
    void base;
    const pub = `/api/ruffle/v${RUFFLE_VERSION}/`;
    const tag = `<script>window.RufflePlayer=window.RufflePlayer||{};window.RufflePlayer.config=Object.assign({publicPath:${JSON.stringify(pub)},autoplay:(navigator.maxTouchPoints>0?"auto":"on"),unmuteOverlay:"hidden",splashScreen:false,warnOnUnsupportedContent:false,letterbox:"on",allowScriptAccess:true,openUrlMode:"allow",contextMenu:"off"},window.RufflePlayer.config||{});(function(){var o=window.open;window.open=function(u){if(u&&!/^[a-z]+:/i.test(String(u))){if(window.kgGo)window.kgGo(u);else location.href=u;return null}return o.apply(window,arguments)}})();${AUDIO_UNLOCK}</script><script src="${pub}ruffle.js"></script>`;
    return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + tag) : tag + html;
  }
}

/**
 * Sound for Flash on iPad / iPhone. Safari keeps Web Audio (which the Flash player uses) silent until the reader taps,
 * and the ring / silent switch mutes it too. This script, run before the player:
 * - asks for "playback" sound (plays even with the silent switch on; iPadOS 17+, older ones get a silent HTML sound on the first tap);
 * - turns the sound on at the first tap, key or click anywhere (not only on the player's own area);
 * - keeps that one unlocked sound for every SWF opened later on the same page (a new player would start silent again);
 * - window.kgAudio.ready() says whether sound can play now, so the page can ask for a tap before the lesson starts.
 */
/** A quarter second of silence (WAV): played in a loop on iPads without audioSession, so the mute switch does not silence Flash. */
const SILENT_WAV = (() => {
  const n = 2000; const b = Buffer.alloc(44 + n, 0x80); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write('data', 36); b.writeUInt32LE(n, 40); return `data:audio/wav;base64,${b.toString('base64')}`;
})();
export const AUDIO_UNLOCK = `(function(){if(window.kgAudio)return;var A=window.AudioContext||window.webkitAudioContext;var touch=(navigator.maxTouchPoints||0)>0;
var K={touch:touch,shared:null,all:[],log:[],taps:0,ready:function(){return !A||!touch||!!(K.shared&&K.shared.state==='running')}};window.kgAudio=K;
function note(m){try{K.log.push((performance.now()/1000).toFixed(1)+'s '+m);if(K.log.length>40)K.log.shift()}catch(e){}}
if(!A){note('this browser has no Web Audio');return}
try{if(navigator.audioSession){navigator.audioSession.type='playback';note('audio session: playback')}}catch(e){note('audio session: '+e)}
function keep(c){if(!c.__kg){c.__kg=1;c.close=function(){return Promise.resolve()};try{c.addEventListener('statechange',function(){note('sound engine: '+c.state)})}catch(e){}}return c}
function W(o){if(K.shared&&K.shared.state!=='closed'){note('player uses the unlocked sound ('+K.shared.state+')');return K.shared}var c=o===undefined?new A():new A(o);K.all.push(c);K.shared=keep(c);note('player made its sound engine: '+c.state);return c}
W.prototype=A.prototype;try{Object.setPrototypeOf(W,A)}catch(e){}window.AudioContext=W;if('webkitAudioContext' in window)window.webkitAudioContext=W;
var loop=null;function silent(){if(!touch||navigator.audioSession||loop)return;try{loop=new Audio(${JSON.stringify(SILENT_WAV)});loop.loop=true;loop.setAttribute('playsinline','');var q=loop.play();if(q&&q.then)q.then(function(){note('silent loop on')},function(){loop=null})}catch(e){loop=null}}
function wake(c){if(c.state==='running'||c.state==='closed')return;try{var p=c.resume();if(p&&p.then)p.then(function(){note('resumed: '+c.state)},function(e){note('resume refused: '+e)})}catch(e){note('resume failed: '+e)}
try{var b=c.createBuffer(1,Math.max(1,Math.round(c.sampleRate/20)),c.sampleRate),s=c.createBufferSource();s.buffer=b;s.connect(c.destination);s.start(0)}catch(e){}}
function unlock(ev){K.taps++;silent();if(K.shared&&K.all.every(function(c){return c.state==='running'||c.state==='closed'}))return;
if(!K.shared){try{K.shared=keep(new A());K.all.push(K.shared);note('tap ('+(ev&&ev.type)+') made the sound engine: '+K.shared.state)}catch(e){note('sound engine failed: '+e)}}
K.all.forEach(wake)}
['touchend','click','keydown'].forEach(function(t){document.addEventListener(t,unlock,true)});
document.addEventListener('visibilitychange',function(){if(!document.hidden)K.all.forEach(wake)});K.unlock=unlock;K.note=note;})();`;

/** Version of the Flash player files: part of their address, so browsers keep them for a year and fetch them again only after an update. */
export const RUFFLE_VERSION = (() => { try { return String(JSON.parse(fs.readFileSync(path.join(RUFFLE_DIR, 'package.json'), 'utf8')).version).replace(/[^\w.-]/g, ''); } catch { return '1'; } })();
const ruffleZ = new Map<string, 'busy' | string>();
/** Compressed copies of the player files, made once in the background (served plain until ready). */
function ruffleCompressed(name: string, ext: '.br' | '.gz'): string | null {
  const key = name + ext; const have = ruffleZ.get(key);
  // a copy that was made earlier but has since been removed (a tidy-up of the temp folder) is made again
  if (have && have !== 'busy') { if (fs.existsSync(have)) return have; ruffleZ.delete(key); return ruffleCompressed(name, ext); }
  if (have === 'busy') return null;
  const dir = appTmp(`ruffle-${RUFFLE_VERSION}`); const out = path.join(dir, key);
  if (fs.existsSync(out)) { ruffleZ.set(key, out); return out; }
  ruffleZ.set(key, 'busy');
  const src = fs.createReadStream(path.join(RUFFLE_DIR, name)); const tmp = `${out}.${process.pid}.tmp`;
  const z = ext === '.br' ? zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: fs.statSync(path.join(RUFFLE_DIR, name)).size } }) : zlib.createGzip({ level: 9 });
  src.pipe(z).pipe(fs.createWriteStream(tmp)).on('finish', () => { try { fs.renameSync(tmp, out); ruffleZ.set(key, out); } catch { ruffleZ.delete(key); } })
    .on('error', () => { ruffleZ.delete(key); fs.rmSync(tmp, { force: true }); });
  return null;
}
/** Starts making the compressed player files (called once at start-up). */
export function warmRuffle() {
  try { for (const f of fs.readdirSync(RUFFLE_DIR)) if (/^(ruffle\.js|[\w.-]+\.wasm)$/.test(f)) { ruffleCompressed(f, '.br'); ruffleCompressed(f, '.gz'); } } catch { /* no player installed */ }
}

/** “unit_03-ABCD.swf” → “unit 03 ABCD”: the uploaded file's name, shown on the unit buttons under the CD player. */
export function fileLabel(name?: string | null) {
  return (name ?? '').replace(/\.(swf|zip|html?)$/i, '').replace(/[_]+/g, ' ').replace(/\s+-\s+|-{2,}/g, ' – ').replace(/\s+/g, ' ').trim().slice(0, 80) || null;
}

/**
 * The SWF files of a CD package in button order: the home file first, then the others in natural order
 * (A, B … Z; 1, 2 … 10), and end / exit / credits files last. Each with a short label (“abc_home.swf” → “Abc home”).
 */
export function cdFiles(paths: string[], entry: string) {
  const swfs = paths.filter((p) => /\.swf$/i.test(p)).slice(0, 300);
  const base = (p: string) => path.posix.basename(p).replace(/\.swf$/i, '');
  const last = (p: string) => /^(end|exit|quit|close|credits?|bye|goodbye|the[ _-]?end)$/i.test(base(p));
  const home = (p: string) => p === entry ? 0 : /^(index|main|home|menu|start|intro)$/i.test(base(p)) ? 1 : /home|menu|index/i.test(base(p)) ? 2 : 3;
  const coll = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  return swfs.sort((a, b) => Number(last(a)) - Number(last(b)) || home(a) - home(b) || coll.compare(base(a), base(b)) || a.localeCompare(b))
    .map((p) => { const l = fileLabel(base(p)) || base(p); return { path: p, label: l.charAt(0).toUpperCase() + l.slice(1), home: home(p) < 2 && !last(p), end: last(p) }; });
}

/** The CD's home SWF: one called index / main / home / menu / start… (nearest the top), else the top-most, biggest SWF. */
export function mainSwf(paths: string[]) {
  const depth = (p: string) => p.split('/').length;
  const named = paths.filter((p) => /(^|\/)(index|main|home|menu|start|intro|default|autorun|launcher|book|flipbook)\.swf$/i.test(p)).sort((a, b) => depth(a) - depth(b));
  return named[0] ?? paths[0];
}

/**
 * Full-screen page that plays one SWF with Ruffle. In a CD package the home SWF's buttons open the other SWFs:
 * getURL / window.open to a .swf, fscommand("exec", "A.exe") and loadMovie all land here, and a 🏠 button goes back home.
 */
export function playerPage(swf: string, home?: string, opts: { prefetch?: boolean } = {}) {
  // the player's files and the lesson are fetched first with a progress bar; the player then takes them from the browser's cache
  const wasm = (() => { try { const w = fs.readdirSync(RUFFLE_DIR).filter((f) => f.endsWith('.wasm')); return w.find((f) => !/mvp/.test(f)) ?? w[0] ?? null; } catch { return null; } })();
  const pre = [...(opts.prefetch !== false ? [swf] : []), ...(wasm ? [`/api/ruffle/v${RUFFLE_VERSION}/${wasm}`] : [])];
  const loader = `<div id="kgload" role="status" aria-live="polite"><div class="disc"><span></span></div><div class="dots"><i></i><i></i><i></i></div>
<p id="kgmsg">Loading…</p><div class="bar"><div id="kgbar"></div></div><button type="button" id="kgtap" hidden>▶ Tap to start 🔊</button></div>`;
  const loaderCss = `#kgload{position:fixed;inset:0;z-index:20;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:radial-gradient(circle at 50% 40%,#4338ca,#1e1b4b 70%);color:#fff;font:700 18px system-ui,sans-serif;transition:opacity .4s}
#kgload.done{opacity:0;pointer-events:none}
#kgtap{margin-top:6px;padding:18px 34px;border:4px solid #fff;border-radius:99px;background:linear-gradient(135deg,#f97316,#ec4899);color:#fff;font:800 24px system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 30px rgba(236,72,153,.6);animation:kgpulse 1.4s ease-in-out infinite}
@keyframes kgpulse{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
#kgload .disc{width:92px;height:92px;border-radius:50%;background:conic-gradient(#f97316,#ec4899,#8b5cf6,#38bdf8,#22c55e,#facc15,#f97316);animation:kgspin 1.4s linear infinite;display:grid;place-items:center;box-shadow:0 0 40px rgba(236,72,153,.55)}
#kgload .disc span{width:26px;height:26px;border-radius:50%;background:#1e1b4b;border:4px solid #e0e7ff}
#kgload .dots{display:flex;gap:8px}#kgload .dots i{width:12px;height:12px;border-radius:50%;background:#facc15;animation:kgbounce 1s ease-in-out infinite}
#kgload .dots i:nth-child(2){background:#f472b6;animation-delay:.15s}#kgload .dots i:nth-child(3){background:#38bdf8;animation-delay:.3s}
#kgload .bar{width:min(320px,70vw);height:12px;border-radius:99px;background:rgba(255,255,255,.18);overflow:hidden}
#kgbar{height:100%;width:8%;border-radius:99px;background:linear-gradient(90deg,#facc15,#f472b6,#38bdf8);transition:width .3s}
#kgbar.indef{width:35%;animation:kgslide 1.2s ease-in-out infinite}
@keyframes kgspin{to{transform:rotate(360deg)}}@keyframes kgbounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-12px)}}@keyframes kgslide{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}
@media (prefers-reduced-motion:reduce){#kgload .disc,#kgload .dots i,#kgbar.indef,#kgtap{animation:none}}`;
  // the 🏠 / ◀ buttons show on every SWF of a CD except its home
  const nav = home ? `<nav id="kgnav"${swf === home ? ' hidden' : ''}><a href=${JSON.stringify(home)} onclick="return kgHome()" title="Home" aria-label="Home">🏠</a><button type="button" onclick="history.back()" title="Back" aria-label="Back">◀</button></nav>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CD</title>
<style>html,body{margin:0;height:100%;background:#1e1b4b;overflow:hidden}#player{width:100%;height:100%}#player ruffle-player,#player ruffle-object,#player>*{width:100%!important;height:100%!important}
#kgnav{position:fixed;left:10px;top:10px;z-index:10;display:flex;gap:6px;opacity:.55;transition:opacity .2s}#kgnav:hover{opacity:1}
#kgnav a,#kgnav button{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;border:2px solid #fff;background:linear-gradient(135deg,#f97316,#ec4899);color:#fff;font:700 18px system-ui;text-decoration:none;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.35)}
#kgnav button{background:linear-gradient(135deg,#38bdf8,#6366f1)}${loaderCss}</style></head>
<body><div id="player"></div>${nav}${loader}<script>
var HOME=${JSON.stringify(home ?? null)},P=null,NAV=document.getElementById('kgnav');
function kgSame(a,b){try{return decodeURIComponent(new URL(a,location.href).pathname)===decodeURIComponent(new URL(b,location.href).pathname)}catch(e){return a===b}}
/* another SWF of the CD opens in this same player, so the sound that the reader's tap turned on stays on (on iPad a new page starts silent) */
function kgLoad(u,push){if(push)history.pushState({kg:1},'',u);if(NAV)NAV.hidden=!HOME||kgSame(u,HOME);P.load({url:u}).catch(function(){})}
function kgGo(u){if(!u)return;u=String(u).replace(/\\\\/g,'/').replace(/^\\.?\\//,'');if(/^[a-z]+:/i.test(u))return;var e=u.split('/').map(encodeURIComponent).join('/');
if(P&&/\\.(swf|exe|app)$/i.test(u)){kgLoad(new URL(e.replace(/\\.(exe|app)$/i,'.swf'),location.href).href,true);return}location.href=e;}
function kgHome(){if(P&&HOME){kgLoad(new URL(HOME,location.href).href,true);return false}return true}
window.addEventListener('popstate',function(){if(P)kgLoad(location.href,false)});
var PRE=${JSON.stringify(pre)},L=document.getElementById('kgload'),M=document.getElementById('kgmsg'),BAR=document.getElementById('kgbar'),TAP=document.getElementById('kgtap');
function kgDone(){if(L&&!L.classList.contains('done')){L.classList.add('done');setTimeout(function(){L.remove()},500)}}
function kgPct(n){BAR.classList.remove('indef');BAR.style.width=Math.max(8,Math.min(100,n))+'%';M.textContent='Loading… '+Math.round(n)+'%'}
/* fetches the files with progress; the player then finds them in the browser's cache */
function kgPrefetch(){if(!PRE.length||!window.fetch||!window.ReadableStream){BAR.classList.add('indef');return Promise.resolve()}
var got=PRE.map(function(){return 0}),tot=PRE.map(function(){return 0});
function show(){var t=0,g=0;for(var i=0;i<PRE.length;i++){t+=tot[i]||0;g+=got[i]}if(t)kgPct(Math.min(99,g/t*100))}
return Promise.all(PRE.map(function(u,i){return fetch(u,{credentials:'omit'}).then(function(r){tot[i]=+(r.headers.get('x-raw-length')||r.headers.get('content-length'))||0;if(!r.body||!tot[i])return r.arrayBuffer();var rd=r.body.getReader();
function step(){return rd.read().then(function(x){if(x.done)return;got[i]+=x.value.length;show();return step()})}return step()}).catch(function(){})})).then(function(){kgPct(100);M.textContent='Starting…'})}
function kgStart(){var r=window.RufflePlayer.newest();var p=r.createPlayer();P=p;
p.onFSCommand=function(c,a){c=String(c||'').toLowerCase();if(c==='exec'||c==='open'||c==='launch'||c==='run'){kgGo(a);return true}if(c==='quit'||c==='exit'||c==='home'){if(HOME&&!kgSame(location.href,HOME))kgHome();return true}return false};
p.addEventListener('loadedmetadata',kgDone);p.addEventListener('loadeddata',kgDone);setTimeout(kgDone,45000);
document.getElementById('player').appendChild(p);p.load({url:${JSON.stringify(swf)}}).catch(function(){M.textContent='This file could not be played.';BAR.style.width='0'});}
/* iPad / iPhone: the sound can only start after a tap, so ask for one first; otherwise the lesson's first words are lost */
window.addEventListener('load',function(){kgPrefetch().then(function(){var K=window.kgAudio;if(!K||K.ready()){kgStart();return}
M.textContent='Ready!';BAR.parentNode.style.display='none';TAP.hidden=false;TAP.focus();
TAP.addEventListener('click',function(){if(K.unlock)K.unlock();TAP.hidden=true;M.textContent='Starting…';kgStart()},{once:true})})});
</script></body></html>`;
}
