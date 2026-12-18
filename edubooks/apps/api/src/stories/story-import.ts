import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';

/**
 * Reading a story CD (a zip of its folders) for the Story library: which SWF files are stories, which are menus
 * or loaders, which files belong to each story, and which other files a story SWF loads from the CD.
 */
export interface FoundStory {
  file: string; title: string; folder: string; top: string;
  resources: string[]; cover: string | null; needs: string[];
  language?: string; level?: string; summary?: string; tags?: string[];
}
export interface Skipped { file: string; reason: string }

const IMG = ['jpg', 'jpeg', 'png', 'webp'];
const ext = (f: string) => (f.toLowerCase().match(/\.([a-z0-9]{1,5})$/)?.[1] ?? '');
const base = (f: string) => path.posix.basename(f).replace(/\.[^.]+$/, '').toLowerCase();

/** "03_the-brave_littleLion" → "The brave little lion" (numbers at the start are dropped). */
export function prettyTitle(name: string) {
  const t = name.replace(/\.[^.]+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.]+/g, ' ').replace(/^\s*\d+\s*/, '').replace(/\s+/g, ' ').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : name;
}

/** The SWF's own bytes, unpacked (FWS = plain, CWS = zlib). LZMA SWFs (ZWS) are read as they are. */
export function swfBody(buf: Buffer) {
  const sig = buf.subarray(0, 3).toString('latin1');
  if (sig === 'CWS') {
    try { return zlib.inflateSync(buf.subarray(8), { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch { return buf; }
  }
  return buf;
}

/** Simple CSV (commas, quotes, "" inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false;
  const t = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true; else if (c === ',' || c === ';') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

/**
 * Finds the stories in an unpacked CD. `files` are paths relative to `root` (with "/").
 * With a stories.csv (file, title, language, level, summary, tags) only the SWFs listed there are stories.
 */
export function findStories(root: string, files: string[], zipName = ''): { stories: FoundStory[]; skipped: Skipped[] } {
  const swfs = files.filter((f) => ext(f) === 'swf');
  const byFolder = new Map<string, string[]>();
  for (const f of files) { const d = path.posix.dirname(f); byFolder.set(d, [...(byFolder.get(d) ?? []), f]); }
  const manifestFile = files.find((f) => /(^|\/)stories\.csv$/i.test(f));
  let manifest: Map<string, Record<string, string>> | null = null;
  if (manifestFile) {
    const rows = parseCsv(fs.readFileSync(path.join(root, manifestFile), 'utf8'));
    const head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase());
    manifest = new Map();
    for (const r of rows) {
      const o: Record<string, string> = {}; head.forEach((h, i) => { o[h] = (r[i] ?? '').trim(); });
      if (o.file) manifest.set(o.file.replace(/\\/g, '/').toLowerCase(), o);
    }
  }
  const stories: FoundStory[] = []; const skipped: Skipped[] = [];
  for (const f of swfs) {
    const folder = path.posix.dirname(f); const siblings = byFolder.get(folder) ?? [];
    let size = fs.statSync(path.join(root, f)).size;
    // the other files of the folder this SWF loads by name (it plays well only together with them)
    let body = '';
    try { const raw = swfBody(fs.readFileSync(path.join(root, f))); size = Math.max(size, raw.length); body = raw.toString('latin1').toLowerCase(); } catch { /* unreadable: no links */ }
    const needs = siblings.filter((s) => s !== f && !/\.csv$/i.test(s) && body.includes(path.posix.basename(s).toLowerCase()));
    const m = manifest ? (manifest.get(f.toLowerCase()) ?? manifest.get(path.posix.basename(f).toLowerCase())) : undefined;
    if (manifest) { if (!m) { skipped.push({ file: f, reason: 'not in stories.csv' }); continue; } }
    else {
      const opensOthers = needs.filter((n) => ext(n) === 'swf');
      if (opensOthers.length >= 2) { skipped.push({ file: f, reason: `a menu (opens ${opensOthers.length} other SWF files)` }); continue; }
      if (size < 8 * 1024) { skipped.push({ file: f, reason: 'too small to be a story (a button or loader)' }); continue; }
      if (/(^|[^a-z])(menu|loader|preloader|intro|index|main|start|autorun|button|nav)([^a-z]|$)/i.test(base(f)) && opensOthers.length) { skipped.push({ file: f, reason: 'looks like a menu' }); continue; }
    }
    const same = siblings.filter((s) => s !== f && base(s) === base(f));
    const cover = same.find((s) => IMG.includes(ext(s))) ?? null;
    const resources = same.filter((s) => s !== cover && ext(s) !== 'swf' && !/\.csv$/i.test(s));
    const top = f.includes('/') ? f.split('/')[0] : '';
    const generic = /^(story|movie|video|swf|\d+)$/i.test(base(f).replace(/[\s_\-]+/g, ''));
    const named = folder !== '.' ? path.posix.basename(folder) : zipName.replace(/\.zip$/i, '');
    const title = (m?.title || (generic && named ? (folder === '.' || !/^\d+$/.test(base(f).replace(/[\s_\-]+/g, '')) ? prettyTitle(named) : `${prettyTitle(named)} ${prettyTitle(path.posix.basename(f))}`) : prettyTitle(path.posix.basename(f)))).slice(0, 160);
    stories.push({ file: f, title: title.length >= 2 ? title : `Story ${title}`, folder, top, resources, cover, needs: needs.filter((n) => !same.includes(n)),
      language: m?.language || undefined, level: m?.level || undefined, summary: m?.summary || undefined,
      tags: m?.tags ? m.tags.split(/[|,]/).map((t) => t.trim()).filter(Boolean) : undefined });
  }
  // A folder (or the whole zip) with just one story: everything else in it belongs to that story, whatever the names
  // (a story zip with its worksheets, audio and pictures). A picture called cover / front / title becomes the cover.
  const claimed = new Set(stories.flatMap((s) => [s.file, ...s.resources, ...(s.cover ? [s.cover] : [])]));
  const inside = (dir: string, f: string) => dir === '.' || f.startsWith(`${dir}/`);
  for (const s of stories) {
    if (stories.some((o) => o !== s && inside(s.folder, o.file))) continue;
    const mine = files.filter((f) => inside(s.folder, f) && !claimed.has(f) && ext(f) !== 'swf' && !/\.csv$/i.test(f));
    if (!s.cover) {
      const c = mine.find((f) => IMG.includes(ext(f)) && /^(cover|front|title|folder|thumb(nail)?|poster)\b/i.test(base(f)));
      if (c) { s.cover = c; mine.splice(mine.indexOf(c), 1); }
    }
    s.resources.push(...mine.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })));
    mine.forEach((f) => claimed.add(f));
    s.needs = s.needs.filter((n) => !mine.includes(n) && n !== s.cover);
  }
  stories.sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true }));
  return { stories, skipped };
}
