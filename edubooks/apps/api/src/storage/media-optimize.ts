import { execFile, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { inflateSync } from 'zlib';
import { ghostscript, compressPdf } from './pdf-compress';

/**
 * Makes uploaded files smaller for the screen, in the background, without changing what people see:
 *  - photos (jpg, png, webp): at most 1920 px on the long side, metadata removed, 72 dpi, good-quality compression
 *  - PDFs: Ghostscript when the server has it; otherwise the built-in way (pictures inside the PDF are
 *    re-saved at screen size; text and vector drawings stay sharp)
 *  - videos (mp4): 720p H.264 for the web, when ffmpeg is available (the super admin can add it with one click)
 * The original stays when the result is not clearly smaller. Off with MEDIA_OPTIMIZE=0.
 */
const IMG_MAX = Number(process.env.IMAGE_MAX_PX || 1920);
const PDF_IMG_MAX = Number(process.env.PDF_IMAGE_MAX_PX || 2000);
const JPEG_Q = Number(process.env.IMAGE_QUALITY || 80);
const PDF_JPEG_Q = Number(process.env.PDF_IMAGE_QUALITY || 72);

export const optimizeOn = () => process.env.MEDIA_OPTIMIZE !== '0';

let sharpMod: any | null | undefined;
/** sharp (image library) ships with the web app; without it photos are simply kept as they are. */
export function sharp(): any | null {
  if (sharpMod === undefined) {
    sharpMod = null;
    // the app's own copy (packages for cPanel / CyberPanel carry it beside the API), then the usual place
    const candidates = [path.join(__dirname, '..', '..', 'vendor', 'img', 'node_modules', 'sharp'), path.join(process.cwd(), 'vendor', 'img', 'node_modules', 'sharp'), 'sharp'];
    for (const c of candidates) {
      if (c !== 'sharp' && !fs.existsSync(c)) continue;
      try { sharpMod = require(c); sharpMod.cache(false); sharpMod.concurrency(1); break; } catch { sharpMod = null; }
    }
  }
  return sharpMod;
}

let pdfLibMod: any | null | undefined;
export function pdfLib(): any | null {
  if (pdfLibMod === undefined) {
    const candidates = [path.join(__dirname, '..', '..', 'vendor', 'pdf-lib.min.js'), path.join(process.cwd(), 'vendor', 'pdf-lib.min.js')];
    pdfLibMod = null;
    for (const c of candidates) if (fs.existsSync(c)) { try { pdfLibMod = require(c); break; } catch { /* try next */ } }
  }
  return pdfLibMod;
}

// ---------- ffmpeg: from FFMPEG_PATH, the app's own tools folder (one-click download), or the server ----------
export function toolsDir() {
  const base = process.env.EDUBOOKS_APP_ROOT || process.env.STORAGE_DIR || path.join(process.cwd(), '.data');
  const d = path.join(base, 'tools'); fs.mkdirSync(d, { recursive: true }); return d;
}
let ffFound: { path: string; version: string } | null | undefined;
export function ffmpeg(refresh = false): { path: string; version: string } | null {
  if (process.env.VIDEO_COMPRESS === '0') return null;
  if (ffFound !== undefined && !refresh) return ffFound;
  ffFound = null;
  for (const p of [process.env.FFMPEG_PATH, path.join(toolsDir(), 'ffmpeg'), 'ffmpeg'].filter(Boolean) as string[]) {
    try {
      const r = spawnSync(p, ['-version'], { timeout: 8000, encoding: 'utf8' });
      if (r.status === 0) { ffFound = { path: p, version: String(r.stdout).split('\n')[0].replace(/ Copyright.*/, '') }; break; }
    } catch { /* not this one */ }
  }
  return ffFound;
}

/** One heavy job at a time, so compressing never slows the whole server. */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> { const job = queue.then(fn); queue = job.catch(() => undefined); return job; }

// ---------- photos ----------
export async function optimizeImage(src: string, out: string, ext: string): Promise<void> {
  const s = sharp(); if (!s) throw new Error('image library not available');
  await serial(async () => {
    let img = s(src, { failOn: 'none', limitInputPixels: 268_402_689 }).rotate().resize({ width: IMG_MAX, height: IMG_MAX, fit: 'inside', withoutEnlargement: true }).withMetadata({ density: 72 });
    if (ext === 'png') img = img.png({ compressionLevel: 9, adaptiveFiltering: true, palette: false });
    else if (ext === 'webp') img = img.webp({ quality: JPEG_Q });
    else img = img.jpeg({ quality: JPEG_Q, mozjpeg: true, progressive: true });
    await img.toFile(out);
  });
}

// ---------- PDFs ----------
export async function optimizePdf(src: string, out: string): Promise<string> {
  if (ghostscript()) { await compressPdf(src, out); return 'Ghostscript'; }
  await serial(() => optimizePdfBuiltin(src, out));
  return 'built-in';
}

/** Re-saves the pictures inside a PDF (JPEG and plain RGB/grey pictures) at screen size; everything else is kept. */
export async function optimizePdfBuiltin(src: string, out: string): Promise<{ images: number; changed: number }> {
  const lib = pdfLib(); const s = sharp();
  if (!lib || !s) throw new Error('PDF compression is not available on this server');
  const { PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFDict, PDFArray } = lib;
  const doc = await PDFDocument.load(await fs.promises.readFile(src), { ignoreEncryption: false, updateMetadata: false, throwOnInvalidObject: false });
  let images = 0; let changed = 0;
  const name = (d: any, k: string) => { const v = d.get(PDFName.of(k)); return v ? (doc.context.lookup(v) ?? v) : undefined; };
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const dict = obj.dict;
    if (String(name(dict, 'Subtype')) !== '/Image') continue;
    images++;
    try {
      if (name(dict, 'ImageMask') || name(dict, 'Decode') || name(dict, 'SMaskInData')) continue;
      const w = Number(name(dict, 'Width')?.asNumber?.() ?? 0); const h = Number(name(dict, 'Height')?.asNumber?.() ?? 0);
      const bpc = Number(name(dict, 'BitsPerComponent')?.asNumber?.() ?? 8);
      if (!w || !h || bpc !== 8) continue;
      let filter: any = name(dict, 'Filter'); if (filter instanceof PDFArray) { if (filter.size() !== 1) continue; filter = doc.context.lookup(filter.get(0)) ?? filter.get(0); }
      const f = String(filter ?? '');
      let cs: any = name(dict, 'ColorSpace'); let channels = 0;
      const csName = String(cs ?? '');
      if (csName === '/DeviceRGB' || csName === '/CalRGB') channels = 3;
      else if (csName === '/DeviceGray' || csName === '/CalGray') channels = 1;
      else if (cs instanceof PDFArray && String(cs.get(0)) === '/ICCBased') { const icc = doc.context.lookup(cs.get(1)); const n = icc?.dict ? Number(icc.dict.get(PDFName.of('N'))?.asNumber?.() ?? 0) : 0; if (n === 1 || n === 3) channels = n; }
      if (!channels) continue; // CMYK, indexed and others: kept as they are
      const bytes: Uint8Array = obj.contents;
      let input: any;
      if (f === '/DCTDecode') input = s(Buffer.from(bytes), { failOn: 'none' });
      else if (f === '/FlateDecode') {
        if (name(dict, 'DecodeParms')) continue; // predictors: kept
        const raw = inflateSync(Buffer.from(bytes));
        if (raw.length !== w * h * channels) continue;
        input = s(raw, { raw: { width: w, height: h, channels } });
      } else if (!f) {
        if (bytes.length !== w * h * channels) continue; // plain, uncompressed picture
        input = s(Buffer.from(bytes), { raw: { width: w, height: h, channels } });
      } else continue;
      if (bytes.length < 40_000) continue; // small pictures are not worth it
      const scale = Math.min(1, PDF_IMG_MAX / Math.max(w, h));
      const nw = Math.max(1, Math.round(w * scale)); const nh = Math.max(1, Math.round(h * scale));
      let pipe = input; if (scale < 1) pipe = pipe.resize(nw, nh, { fit: 'fill' });
      if (channels === 1) pipe = pipe.toColourspace('b-w');
      const jpg: Buffer = await pipe.jpeg({ quality: PDF_JPEG_Q, mozjpeg: true, chromaSubsampling: '4:2:0' }).toBuffer();
      if (jpg.length > bytes.length * 0.85) continue;
      const nd = PDFDict.withContext(doc.context);
      for (const [k, v] of dict.entries()) nd.set(k, v);
      nd.set(PDFName.of('Width'), PDFNumber.of(nw)); nd.set(PDFName.of('Height'), PDFNumber.of(nh));
      nd.set(PDFName.of('Filter'), PDFName.of('DCTDecode')); nd.delete(PDFName.of('DecodeParms')); nd.set(PDFName.of('Length'), PDFNumber.of(jpg.length));
      if (channels === 1 && !(cs instanceof PDFArray)) nd.set(PDFName.of('ColorSpace'), PDFName.of('DeviceGray'));
      doc.context.assign(ref, PDFRawStream.of(nd, new Uint8Array(jpg)));
      changed++;
    } catch { /* this picture is kept */ }
  }
  const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
  await fs.promises.writeFile(out, bytes);
  return { images, changed };
}

// ---------- videos ----------
export function optimizeVideo(src: string, out: string): Promise<void> {
  const ff = ffmpeg(); if (!ff) return Promise.reject(new Error('ffmpeg is not available'));
  return serial(() => new Promise<void>((ok, fail) => {
    execFile(ff.path, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src,
      '-vf', "scale='min(1280,iw)':'-2'", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(process.env.VIDEO_CRF || 28), '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-movflags', '+faststart', '-threads', '2', out],
    { timeout: 90 * 60_000, maxBuffer: 16 * 1048576 }, (err, _o, stderr) => {
      if (err) { fs.rmSync(out, { force: true }); return fail(new Error(err.killed ? 'video compression timed out' : String(stderr || err.message).slice(0, 200))); }
      ok();
    });
  }));
}

/** Which of the file types this server can make smaller (for the super admin's “File compression” card). */
export function mediaStatus() {
  const gs = ghostscript(); const ff = ffmpeg(true);
  return {
    enabled: optimizeOn(),
    images: !!sharp(),
    pdf: gs ? `Ghostscript ${gs}` : pdfLib() && sharp() ? 'built-in' : null,
    video: ff ? ff.version : null,
    videoTool: ff?.path ?? null,
  };
}

/**
 * Print PDFs often carry bleed and trim (crop) marks around the real page. Their pages say where the finished page
 * is (TrimBox); cutting each page to it removes the bleed and the marks. Returns how many pages were cut.
 */
export function trimToTrimBox(doc: any): number {
  let cut = 0;
  for (const p of doc.getPages()) {
    const m = p.getMediaBox(); const t = p.node.TrimBox?.() ? p.getTrimBox() : null;
    if (!t || t.width <= 0 || t.height <= 0) continue;
    const bigger = m.width - t.width > 2 || m.height - t.height > 2;
    if (!bigger) continue;
    p.setMediaBox(t.x, t.y, t.width, t.height); p.setCropBox(t.x, t.y, t.width, t.height);
    cut++;
  }
  return cut;
}

/** Cuts a PDF file to its trim boxes (bleed and trim marks removed). Returns the pages cut (0 = file unchanged). */
export async function trimPdfFile(src: string, out: string): Promise<number> {
  const lib = pdfLib(); if (!lib) return 0;
  const doc = await lib.PDFDocument.load(await fs.promises.readFile(src), { updateMetadata: false, ignoreEncryption: true, throwOnInvalidObject: false });
  const cut = trimToTrimBox(doc);
  if (cut) await fs.promises.writeFile(out, await doc.save({ useObjectStreams: true, addDefaultPage: false }));
  return cut;
}
