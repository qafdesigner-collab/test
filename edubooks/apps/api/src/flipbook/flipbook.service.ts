import { BadRequestException, ForbiddenException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { sees, visibleFor } from '../common/visibility';
import { detectFlipPages } from './flip-pages';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import * as fs from 'fs';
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
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', m4v: 'video/mp4',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', eot: 'application/vnd.ms-fontobject',
  pdf: 'application/pdf', swf: 'application/x-shockwave-flash', wasm: 'application/wasm', map: 'application/json',
};
const extOf = (p: string) => path.extname(p).slice(1).toLowerCase();
const RUFFLE_DIR = path.dirname(require.resolve('@ruffle-rs/ruffle'));
const TOKEN_HOURS = 6;

@Injectable()
export class FlipbookService {
  private readonly log = new Logger('Flipbook');
  constructor(private readonly db: DbService, private readonly assets: AssetsService, private readonly audit: AuditService, private readonly access: AccessService) {}
  private get q() { return this.db.q; }

  // ---------------------------------------------------------------- upload (publisher staff)
  /**
   * Upload a flipbook / CD. With no unit: replaces the part's main upload. With `unitTitle`: adds a unit
   * (e.g. one SWF per CD unit). With `replaceId`: replaces that one unit's files and keeps its name and place.
   */
  async upload(componentId: string, file: { path: string; originalname: string; size: number }, opts: { unitTitle?: string; replaceId?: string } = {}) {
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
      const sort = old ? old.sort : unitTitle ? Number(((await this.q.execute(sql`SELECT coalesce(max(sort), 0) + 1 AS n FROM flipbooks WHERE component_id = ${componentId}`)).rows[0] as any).n) : 0;
      const oldFiles = old ? await this.q.select({ path: flipbookFiles.path }).from(flipbookFiles).where(eq(flipbookFiles.flipbookId, old.id)) : [];
      if (old) await this.q.delete(flipbooks).where(eq(flipbooks.id, old.id));
      const total = files.reduce((n, f) => n + f.size, 0);
      const [row] = await this.q.insert(flipbooks).values({
        id, publisherId: c.publisherId, componentId, kind, storagePrefix: prefix, entry, fileCount: files.length, totalBytes: total,
        originalName: file.originalname.slice(0, 200), skippedFiles: skipped, uploadedBy: this.db.ctx.userId, unitTitle, sort,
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

  private async removeFiles(prefix: string, paths: string[]) {
    for (const p of paths) await this.assets.driver.remove(`${prefix}/${p}`).catch(() => undefined);
  }

  summary(f: typeof flipbooks.$inferSelect) {
    return { id: f.id, unitTitle: f.unitTitle, sort: f.sort, kind: f.kind, entry: f.entry, fileCount: f.fileCount, totalBytes: f.totalBytes, originalName: f.originalName, skippedFiles: f.skippedFiles, createdAt: f.createdAt };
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

  async updateUnit(id: string, d: { unitTitle?: string; sort?: number }) {
    const [f] = await this.q.select().from(flipbooks).where(eq(flipbooks.id, id));
    if (!f) throw new NotFoundException('Unit not found');
    const [row] = await this.q.update(flipbooks).set({ ...(d.unitTitle !== undefined ? { unitTitle: d.unitTitle.trim() || null } : {}), ...(d.sort !== undefined ? { sort: d.sort } : {}) })
      .where(eq(flipbooks.id, id)).returning();
    await this.audit.log('publishing.flipbook.unit', 'book_component', f.componentId, `Unit “${row.unitTitle ?? 'main'}” updated`);
    return this.summary(row);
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
    const exp = Math.floor(Date.now() / 1000) + TOKEN_HOURS * 3600;
    const prot = await protectionFor(this.db);
    const token = this.sign(f.id, f.publisherId, exp, prot.protect ? prot.watermark || ' ' : '', this.db.ctx.userId);
    // a whole CD package (several SWFs): every file becomes a button under the player — home first, the end / exit file last
    const files = f.kind === 'SWF' ? cdFiles((await this.q.select({ path: flipbookFiles.path }).from(flipbookFiles).where(eq(flipbookFiles.flipbookId, f.id))).map((r) => r.path), f.entry) : [];
    const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');
    return { url: `/api/flip/${token}/${enc(f.entry)}`, kind: f.kind, expiresAt: new Date(exp * 1000),
      id: f.id, units: all.map((x) => ({ id: x.id, title: x.unitTitle, file: fileLabel(x.originalName) })),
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
  private sign(id: string, pub: string, exp: number, watermark = '', userId = '') {
    const payload = Buffer.from(`${id}.${pub}.${exp}.u:${userId}${watermark ? `.${Buffer.from(watermark).toString('base64url')}` : ''}`).toString('base64url');
    return `${payload}.${this.mac(payload)}`;
  }
  verify(token: string) {
    const [payload, sig] = String(token).split('.');
    if (!payload || !sig) throw new NotFoundException();
    const a = Buffer.from(this.mac(payload)); const b = Buffer.from(sig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new NotFoundException();
    const [id, pub, exp, ...rest] = Buffer.from(payload, 'base64url').toString().split('.');
    if (!id || !pub || Number(exp) < Date.now() / 1000) throw new NotFoundException('This link has expired. Reopen the book.');
    const user = rest[0]?.startsWith('u:') ? rest.shift()!.slice(2) : ''; const wm = rest[0];
    return { id, pub, user, protect: wm !== undefined, watermark: wm ? Buffer.from(wm, 'base64url').toString().trim() : '' };
  }

  /** Finds one file of a flipbook (RLS: inside the flipbook's publisher). */
  async file(token: string, rel: string) {
    const t = this.verify(token);
    return this.db.withContext({ userId: '', publisherId: t.pub, schoolId: null, roles: [], staff: false }, async () => {
      const [f] = await this.q.select({ prefix: flipbooks.storagePrefix, kind: flipbooks.kind, entry: flipbooks.entry }).from(flipbooks).where(eq(flipbooks.id, t.id));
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
      return { key: `${f.prefix}/${file.path}`, path: file.path, mime: file.mimeType, size: file.sizeBytes, kind: f.kind, entry: f.entry };
    });
  }

  ruffleFile(name: string) {
    if (!/^(ruffle\.js|[\w.-]+\.wasm)$/.test(name)) throw new NotFoundException();
    const p = path.join(RUFFLE_DIR, name);
    if (!fs.existsSync(p)) throw new NotFoundException();
    return { path: p, mime: name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript; charset=utf-8' };
  }

  /** Adds the Flash player (Ruffle) to pages of SWF flipbooks, so <object>/<embed> SWFs play without Flash. */
  injectRuffle(html: string, base: string) {
    const tag = `<script>window.RufflePlayer=window.RufflePlayer||{};window.RufflePlayer.config=Object.assign({publicPath:${JSON.stringify(base + '/__ruffle/')},autoplay:"on",unmuteOverlay:"hidden",splashScreen:false,warnOnUnsupportedContent:false,letterbox:"on",allowScriptAccess:true,openUrlMode:"allow",contextMenu:"off"},window.RufflePlayer.config||{});(function(){var o=window.open;window.open=function(u){if(u&&!/^[a-z]+:/i.test(String(u))){location.href=u;return null}return o.apply(window,arguments)}})();</script><script src="${base}/__ruffle/ruffle.js"></script>`;
    return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + tag) : tag + html;
  }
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
export function playerPage(swf: string, home?: string) {
  const nav = home ? `<nav id="kgnav"><a href=${JSON.stringify(home)} title="Home" aria-label="Home">🏠</a><button type="button" onclick="history.back()" title="Back" aria-label="Back">◀</button></nav>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CD</title>
<style>html,body{margin:0;height:100%;background:#1e1b4b;overflow:hidden}#player{width:100%;height:100%}#player ruffle-player,#player ruffle-object,#player>*{width:100%!important;height:100%!important}
#kgnav{position:fixed;left:10px;top:10px;z-index:10;display:flex;gap:6px;opacity:.55;transition:opacity .2s}#kgnav:hover{opacity:1}
#kgnav a,#kgnav button{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;border:2px solid #fff;background:linear-gradient(135deg,#f97316,#ec4899);color:#fff;font:700 18px system-ui;text-decoration:none;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.35)}
#kgnav button{background:linear-gradient(135deg,#38bdf8,#6366f1)}</style></head>
<body><div id="player"></div>${nav}<script>
var HOME=${JSON.stringify(home ?? null)};
function kgGo(u){if(!u)return;u=String(u).replace(/\\\\/g,'/').replace(/^\\.?\\//,'');if(/^[a-z]+:/i.test(u))return;location.href=u.split('/').map(encodeURIComponent).join('/');}
window.addEventListener('load',function(){var r=window.RufflePlayer.newest();var p=r.createPlayer();
p.onFSCommand=function(c,a){c=String(c||'').toLowerCase();if(c==='exec'||c==='open'||c==='launch'||c==='run'){kgGo(a);return true}if(c==='quit'||c==='exit'||c==='home'){if(HOME)location.href=HOME;return true}return false};
document.getElementById('player').appendChild(p);p.load({url:${JSON.stringify(swf)}});});
</script></body></html>`;
}
