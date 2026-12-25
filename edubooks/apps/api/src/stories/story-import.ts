import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import { FILE_TYPES } from '../storage/file-types';

/**
 * Reading a story CD (a zip of its folders) for the Story library: which SWF files are stories, which are menus
 * or loaders, which files belong to each story, and which other files a story SWF loads from the CD.
 */
export interface FoundStory {
  file: string; title: string; folder: string; top: string;
  /** a whole app / CD package kept together: its folder (inside the zip), every file in it (relative to that folder) and the page it opens on */
  pkg?: { root: string; files: string[]; entry: string; shell: string | null };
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
export function findStories(root: string, all: string[], zipName = ''): { stories: FoundStory[]; skipped: Skipped[] } {
  // Adobe AIR apps (a CD made into a desktop app): each is one story, kept whole
  const apps = airApps(root, all);
  const inApp = (f: string) => apps.some((a) => a.root === '.' || f.startsWith(`${a.root}/`));
  const files = all.filter((f) => !inApp(f));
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
    const resources = same.filter((s) => s !== cover && ext(s) !== 'swf' && !!FILE_TYPES[ext(s)]);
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
    const mine = files.filter((f) => inside(s.folder, f) && !claimed.has(f) && ext(f) !== 'swf' && !!FILE_TYPES[ext(f)]);
    if (!s.cover) {
      const c = mine.find((f) => IMG.includes(ext(f)) && /^(cover|front|title|folder|thumb(nail)?|poster)\b/i.test(base(f)));
      if (c) { s.cover = c; mine.splice(mine.indexOf(c), 1); }
    }
    s.resources.push(...mine.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })));
    mine.forEach((f) => claimed.add(f));
    s.needs = s.needs.filter((n) => !mine.includes(n) && n !== s.cover);
  }
  for (const a of apps) stories.push(a.story);
  stories.sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true }));
  return { stories, skipped };
}

const xmlText = (xml: string, tag: string) => (xml.match(new RegExp(`<${tag}>\\s*(?:<text[^>]*>)?([^<]+)`, 'i'))?.[1] ?? '').trim();

/**
 * Adobe AIR apps in an unpacked zip (found by META-INF/AIR/application.xml): the app's name, its icon as the cover
 * and its pages. The app's own first screen (often a barcode / activation check made for the desktop) is not used:
 * the story opens on its first page and the reader goes through the pages in order.
 */
function airApps(root: string, files: string[]) {
  const out: { root: string; story: FoundStory }[] = [];
  for (const x of files.filter((f) => /(^|\/)META-INF\/AIR\/application\.xml$/i.test(f))) {
    const r = x.split('/').slice(0, -3).join('/') || '.';
    const rel = (f: string) => (r === '.' ? f : f.slice(r.length + 1));
    const mine = files.filter((f) => r === '.' || f.startsWith(`${r}/`)).map(rel).filter((f) => !/^META-INF\//i.test(f));
    let xml = ''; try { xml = fs.readFileSync(path.join(root, x), 'utf8').replace(/<!--[\s\S]*?-->/g, ''); } catch { /* unreadable: names from the folder */ }
    let shell: string | null = null;
    try { shell = decodeURIComponent(xmlText(xml, 'content')).replace(/^\/+/, '') || null; } catch { shell = xmlText(xml, 'content') || null; }
    if (shell && !mine.includes(shell)) shell = mine.find((f) => f.toLowerCase() === shell!.toLowerCase()) ?? null;
    const sizes = new Map(mine.map((f) => [f, fs.statSync(path.join(root, ...(r === '.' ? [] : r.split('/')), ...f.split('/'))).size]));
    const pages = storyPages(mine.map((f) => ({ path: f, size: sizes.get(f) ?? 0 })), shell);
    if (!pages.length) continue;
    const icon = xml.match(/<image(?:128x128|256x256|512x512|48x48|32x32)>([^<]+)</i)?.[1]?.trim();
    const cover = (icon && mine.find((f) => f.toLowerCase() === icon.toLowerCase())) ?? mine.find((f) => !f.includes('/') && IMG.includes(ext(f))) ?? null;
    const name = xmlText(xml, 'name') || xmlText(xml, 'filename') || path.posix.basename(r === '.' ? 'Story' : r).replace(/\.app$/i, '');
    const top = r.includes('/') ? r.split('/')[0] : '';
    out.push({ root: r, story: {
      file: r === '.' ? (shell ?? pages[0].path) : `${r}/`, title: name.slice(0, 160), folder: r, top, resources: [], cover: cover ? (r === '.' ? cover : `${r}/${cover}`) : null, needs: [],
      pkg: { root: r, files: mine, entry: pages[0].path, shell },
    } });
  }
  return out;
}

/**
 * The pages of an app / CD package in reading order, with a name for each: the opening (logo / intro) first, then the
 * pages by number (p8, then 8 — its activity — then p10 …; p4_1, p4_2 are the parts of page 4), then the workbook, and
 * the end last. The app's own first screen and tiny helper files (backgrounds, loaders) are left out.
 */
export function storyPages(files: { path: string; size: number }[], shell: string | null = null) {
  const swfs = files.filter((f) => ext(f.path) === 'swf' && f.path !== shell && f.size >= 1024);
  const num = /^(p(?:age)?)?[_\s-]?(\d+)(?:[_\s-](\d+))?$/;
  // a plain number beside a "p" page of the same number is that page's activity (8 next to p8); alone it is a page
  const pNums = new Set(swfs.map((f) => [path.posix.dirname(f.path), base(f.path).match(num)] as const).filter(([, m]) => m?.[1]).map(([d, m]) => `${d}|${Number(m![2])}`));
  const dirOf = (p: string) => path.posix.dirname(p);
  const folders = new Set(swfs.map((f) => dirOf(f.path)));
  // pages in several folders (Unit 1/…, Unit 2/…): each unit in turn, its name before the page's
  const many = folders.size > 1;
  const info = (p: string) => {
    const b = base(p); const unit = many && dirOf(p) !== '.' ? `${prettyTitle(path.posix.basename(dirOf(p)))} · ` : '';
    if (/^(logo|intro|opening|start|title)\b/.test(b)) return { e: -1, g: 0, n: 0, k: 0, act: 0, label: 'Start' };
    if (/^(end|the_?end|credits|finish)\b/.test(b)) return { e: 1, g: 4, n: 0, k: 0, act: 0, label: 'The end' };
    if (/work_?book|exercises?|activities|practice/.test(b)) return { e: 0, g: 3, n: 0, k: 0, act: 0, label: unit + prettyTitle(path.posix.basename(p)) };
    const m = b.match(num);
    if (m) {
      const n = Number(m[2]); const k = m[3] ? Number(m[3]) : 0; const act = !m[1] && pNums.has(`${dirOf(p)}|${n}`) ? 1 : 0;
      return { e: 0, g: 1, n, k, act, label: `${unit}Page ${n}${k ? ` · part ${k}` : ''}${act ? ' · activity' : ''}` };
    }
    return { e: 0, g: 2, n: 0, k: 0, act: 0, label: unit + prettyTitle(path.posix.basename(p)) };
  };
  const cmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  return swfs.map((f) => ({ path: f.path, dir: dirOf(f.path), ...info(f.path) }))
    .sort((a, b) => a.e - b.e || (many ? cmp(a.dir, b.dir) : 0) || a.g - b.g || a.n - b.n || a.act - b.act || a.k - b.k || cmp(a.path, b.path))
    .map(({ path: p, label }) => ({ path: p, label }));
}

// ---------------------------------------------------------------- story packs
export const SECTIONS = ['STORY', 'ACTIVITY', 'PUZZLE', 'GAME', 'FLASHCARD', 'WORKSHEET', 'RESOURCE', 'HIDDEN'] as const;
export type Section = typeof SECTIONS[number];
export interface PackItem { path: string; title: string; section: Section; level: number; kind: 'page' | 'file' }
export interface PackPlan { levels: { n: number; title: string }[]; items: PackItem[]; cover: string | null }

const SECTION_WORDS: [Section, RegExp][] = [
  ['FLASHCARD', /^(flash|flashcards?|cards?|vocab\w*|words?|wordlist|glossary)$/],
  ['PUZZLE', /^(puzzles?|jigsaws?|match\w*|crosswords?|wordsearch|mazes?|sudoku)$/],
  ['GAME', /^(games?|gaming|play|quiz\w*|fun)$/],
  ['ACTIVITY', /^(activit\w*|exercises?|practi[cs]e\w*|workbook|tasks?|drills?)$/],
  ['WORKSHEET', /^worksheets?$/],
];
/** The pack's own opening, ending and menus: the platform shows its own start and end screens instead. */
const LEFT_OUT = /^(the ?)?(logo|intro|introduction|opening|start|splash|end|ending|credits?|finish|menu|main ?menu|main|index|home|loader|preloader|button|nav|bg|background|shell|autorun|setup|exit|close)( ?\d+)?$/;
const LEVEL_FOLDER = /^(unit|level|lesson|chapter|part|module|week|stage|day|section|theme)[\s._-]*(\d+)\b/i;
const VIDEO = ['mp4', 'webm', 'm4v'];
const DOCS = ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'ppsx', 'xls', 'xlsx'];
const wordsOf = (p: string) => p.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const sectionOf = (segs: string[]): Section | null => {
  // the file's own name first, then its folders from the nearest up
  for (const seg of [...segs].reverse()) for (const [sec, re] of SECTION_WORDS) if (wordsOf(seg.replace(/\.[^.]+$/, '')).some((w) => re.test(w))) return sec;
  return null;
};
const spaced = (s: string) => s.replace(/\.[^./]+$/, '').replace(/[_.]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([a-z])(\d)/gi, '$1 $2').replace(/\s+/g, ' ').trim();
const NOUN: Record<Section, string> = { STORY: 'Part', ACTIVITY: 'Activity', PUZZLE: 'Puzzle', GAME: 'Game', FLASHCARD: 'Flashcards', WORKSHEET: 'Worksheet', RESOURCE: 'File', HIDDEN: 'File' };
function itemTitle(rel: string, section: Section) {
  const segs = rel.split('/'); let name = segs[segs.length - 1];
  if (/^index\.html?$/i.test(name) && segs.length > 1) name = segs[segs.length - 2];
  const s = spaced(name);
  if (/^\d+$/.test(s)) return `${NOUN[section]} ${Number(s)}`;
  const t = prettyTitle(s.replace(/-/g, ' '));
  return (/[a-z]/i.test(t) ? t : s || name).slice(0, 160);
}

/**
 * A story pack in an unpacked zip: its levels (from unit / level / lesson folders), and every story part, activity,
 * puzzle, game, flashcard set and worksheet in it, in its section (from the folder and file names). The zip's own
 * logo, start, end and menu files are left out (kept as "Left out", so they can be put back by hand).
 */
export function packPlan(root: string, all: string[]): PackPlan {
  let files = all.filter((f) => !/(^|\/)(__MACOSX|\.)/.test(f));
  // one folder around everything (the zip of a folder): not a level of its own
  const top = files.length && files.every((f) => f.includes('/')) ? files[0].split('/')[0] : null;
  const wrap = top && files.every((f) => f.startsWith(`${top}/`)) ? `${top}/` : '';
  const rel = (f: string) => f.slice(wrap.length);
  const size = (f: string) => { try { return fs.statSync(path.join(root, ...f.split('/'))).size; } catch { return 0; } };
  files = files.filter((f) => size(f) > 0);
  // pages: SWF files, and HTML games (an index.html, or the only HTML page of its folder)
  const htmlDirs = new Map<string, string[]>();
  for (const f of files.filter((x) => /\.html?$/i.test(x))) { const d = path.posix.dirname(f); htmlDirs.set(d, [...(htmlDirs.get(d) ?? []), f]); }
  const underIndex = (f: string) => [...htmlDirs.entries()].some(([d, l]) => d !== path.posix.dirname(f) && (d === '.' || f.startsWith(`${d}/`)) && l.some((x) => /\/?index\.html?$/i.test(x)));
  const pages = files.filter((f) => (ext(f) === 'swf' && size(f) >= 1024)
    || (/\.html?$/i.test(f) && !underIndex(f) && (/(^|\/)index\.html?$/i.test(f) || (htmlDirs.get(path.posix.dirname(f)) ?? []).length === 1)));
  // menus (a SWF that opens two or more others) and the pieces a page loads by itself are not items of their own
  const bodies = new Map<string, string>();
  for (const f of pages.filter((p) => ext(p) === 'swf')) { try { bodies.set(f, swfBody(fs.readFileSync(path.join(root, ...f.split('/')))).toString('latin1').toLowerCase()); } catch { bodies.set(f, ''); } }
  const opens = (f: string) => pages.filter((o) => o !== f && ext(o) === 'swf' && (bodies.get(f) ?? '').includes(path.posix.basename(o).toLowerCase()));
  const menus = new Set(pages.filter((f) => opens(f).length >= 2));
  // an HTML game is named by its folder (its page is always index.html)
  const nameOf = (f: string) => (/(^|\/)index\.html?$/i.test(f) && f.includes('/') ? path.posix.basename(path.posix.dirname(f)) : path.posix.basename(f));
  const leftOut = (f: string) => menus.has(f) || LEFT_OUT.test(spaced(nameOf(f)).toLowerCase());
  const pieces = new Set(pages.filter((f) => !leftOut(f)).flatMap((f) => opens(f)));
  // levels: the unit / level / lesson folders (or numbered folders), in their number order
  const levelKey = (f: string) => {
    const segs = rel(f).split('/').slice(0, -1);
    // "Story/Unit 1" and "Games/Unit 1" are the same level
    const seg = segs.find((s) => LEVEL_FOLDER.test(s) || /^\d+([\s._-]|$)/.test(s));
    return seg ? spaced(seg).toLowerCase() : null;
  };
  const candidates = [...pages, ...files.filter((f) => VIDEO.includes(ext(f)) || DOCS.includes(ext(f)))];
  const keys = [...new Set(candidates.map(levelKey).filter((k): k is string => !!k))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  const levels = keys.map((k, i) => {
    const name = spaced(candidates.map((f) => rel(f).split('/').slice(0, -1).find((s) => spaced(s).toLowerCase() === k)).find(Boolean) ?? k); const t = prettyTitle(name);
    return { n: i + 1, title: (LEVEL_FOLDER.test(name) ? name.charAt(0).toUpperCase() + name.slice(1) : /[a-z]/i.test(t) ? t : `Level ${i + 1}`).slice(0, 80) };
  });
  let extra = 0; // things outside every level folder (a "Games" folder beside the units): a last level of their own
  const items: PackItem[] = [];
  for (const f of candidates) {
    const segs = rel(f).split('/');
    const isPage = pages.includes(f);
    const named = sectionOf(segs);
    let section: Section = named ?? (DOCS.includes(ext(f)) ? 'WORKSHEET' : 'STORY');
    if (isPage && (leftOut(f) || pieces.has(f))) section = 'HIDDEN';
    else if (!isPage && LEFT_OUT.test(spaced(path.posix.basename(f)).toLowerCase())) continue; // the zip's own intro / ending video
    const k = levelKey(f);
    let level = k ? keys.indexOf(k) + 1 : 1;
    if (!k && keys.length && section !== 'STORY' && section !== 'HIDDEN') { if (!extra) extra = keys.length + 1; level = extra; }
    items.push({ path: f, title: itemTitle(rel(f), section), section, level, kind: isPage ? 'page' : 'file' });
  }
  if (!levels.length) levels.push({ n: 1, title: 'Level 1' });
  if (extra) levels.push({ n: extra, title: 'More to do' });
  const order = (s: Section) => SECTIONS.indexOf(s);
  items.sort((a, b) => a.level - b.level || order(a.section) - order(b.section) || a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' }));
  const cover = files.find((f) => IMG.includes(ext(f)) && /^(cover|front|title|folder|thumb(nail)?|poster)\b/i.test(path.posix.basename(f))) ?? null;
  return { levels, items, cover };
}

/** A zip is a pack when it has more than the story itself: puzzles, games, activities or flashcards beside it, or several units. */
export function isPack(plan: PackPlan, strict = false) {
  const shown = plan.items.filter((i) => i.section !== 'HIDDEN');
  const others = shown.some((i) => ['ACTIVITY', 'PUZZLE', 'GAME', 'FLASHCARD'].includes(i.section));
  return strict ? others && shown.some((i) => i.section === 'STORY') : others || shown.filter((i) => i.kind === 'page').length >= 2;
}
