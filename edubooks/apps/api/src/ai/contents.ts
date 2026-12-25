/**
 * Finds a book part's contents — where each unit and lesson begins — from the text of its pages.
 * First from headings (“Unit 2”, “Lesson 3”, “الوحدة ٢”, “سبق ۳”, “पाठ 4”…), and with the AI when one is connected.
 */
export type FoundLesson = { number: number; title: string; page: number; pageEnd?: number };
export type FoundUnit = { number: number; title: string; page: number; lessons: FoundLesson[] };
export type Contents = { source: 'AI' | 'HEADINGS'; units: FoundUnit[]; foundAt: string; applied?: boolean; result?: string; running?: boolean; error?: string; step?: string; tocPages?: number[] };
/** a unit or lesson the careful reading saw begin on a page */
export type Start = { page: number; kind: 'UNIT' | 'LESSON'; number?: number; title: string };
/** an entry of the book's own contents page: its printed page number may differ from the PDF page */
export type TocUnit = { number: number; title: string; page?: number; lessons: { number: number; title: string; page?: number }[] };

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const num = (s: string) => {
  const d = s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0)).replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x966));
  return /^\d+$/.test(d) ? Number(d) : WORDS[d.toLowerCase()] ?? NaN;
};
const N = '(\\d{1,2}|[٠-٩]{1,2}|[۰-۹]{1,2}|[०-९]{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
const UNIT = new RegExp(`(?:^|[\\s|/])(unit|chapter|module|theme|الوحدة|وحدة|یونٹ|باب|इकाई|अध्याय|unité|chapitre|einheit|kapitel|unidad)\\s*[:#.\\-–]?\\s*${N}(?![\\p{L}\\p{N}])\\s*[:.\\-–]?\\s*([^\\n|/]{0,60})`, 'iu');
const LESSON = new RegExp(`(?:^|[\\s|/])(lesson|topic|الدرس|درس|سبق|पाठ|leçon|lektion|lección)\\s*[:#.\\-–]?\\s*${N}(?![\\p{L}\\p{N}])\\s*[:.\\-–]?\\s*([^\\n|/]{0,60})`, 'iu');
const clean = (t: string) => t.replace(/\s{2,}.*$/, '').replace(/[.…·_\-–\s\d]+$/, '').trim().slice(0, 80);
/** the first lines of a page, where headings are */
export const headOf = (text: string, chars = 220) => text.split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 6).join(' | ').replace(/\s+/g, ' ').slice(0, chars);

export function fromHeadings(pages: { page: number; text: string }[], partTitle: string): FoundUnit[] {
  const units: FoundUnit[] = []; const seenU = new Set<number>(); const seenL = new Set<string>();
  for (const p of pages) {
    const all = p.text.slice(0, 3000);
    // a contents page lists many units / lessons: it is not where they begin
    const many = (all.match(new RegExp(UNIT.source, 'giu'))?.length ?? 0) + (all.match(new RegExp(LESSON.source, 'giu'))?.length ?? 0);
    if (many >= 4 || /^\s*(contents|table of contents|index|sommaire|table des matières|inhalt|inhaltsverzeichnis|índice|contenido|فهرس|المحتويات|فہرست|विषय[- ]?सूची)\b/i.test(headOf(p.text, 80))) continue;
    const head = headOf(p.text);
    const u = UNIT.exec(head);
    if (u) { const n = num(u[2]); if (n && !seenU.has(n)) { seenU.add(n); units.push({ number: n, title: clean(u[3]) || `Unit ${n}`, page: p.page, lessons: [] }); } }
    const l = LESSON.exec(head);
    if (l) {
      const n = num(l[2]); const cur = units[units.length - 1];
      if (n) {
        const unit = cur ?? (units.push({ number: 1, title: partTitle, page: p.page, lessons: [] }), units[0]);
        const key = `${unit.number}:${n}`;
        if (!seenL.has(key)) { seenL.add(key); unit.lessons.push({ number: n, title: clean(l[3]) || `Lesson ${n}`, page: p.page }); }
      }
    }
  }
  return units;
}

/** Keeps only sensible results: pages in the book, in order; works out where each lesson ends. */
export function tidy(units: FoundUnit[], lastPage: number): FoundUnit[] {
  const ok = units.filter((u) => Number.isInteger(u.page) && u.page >= 1 && u.page <= lastPage && u.title)
    .sort((a, b) => a.page - b.page).slice(0, 40)
    .map((u) => ({ ...u, number: Number.isInteger(u.number) && u.number > 0 ? u.number : 0, title: String(u.title).slice(0, 120), lessons: (u.lessons ?? []).filter((l) => Number.isInteger(l.page) && l.page >= u.page && l.page <= lastPage && l.title).sort((a, b) => a.page - b.page).slice(0, 40) }));
  ok.forEach((u, i) => {
    if (!u.number) u.number = i + 1;
    const end = (ok[i + 1]?.page ?? lastPage + 1) - 1;
    u.lessons = u.lessons.filter((l) => l.page <= end).map((l, k) => ({ number: Number.isInteger(l.number) && l.number > 0 ? l.number : k + 1, title: String(l.title).slice(0, 120), page: l.page }));
    if (!u.lessons.length) u.lessons = [{ number: 1, title: u.title, page: u.page }];
    u.lessons.forEach((l, k) => { l.pageEnd = Math.max(l.page, (u.lessons[k + 1]?.page ?? end + 1) - 1); });
  });
  return ok;
}

/** text compared without case, accents, punctuation or spacing */
export const norm = (s: string) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** a contents page: titled so, or listing many units / lessons, or many lines ending in a page number */
export function isTocPage(text: string) {
  const t = text.slice(0, 4000);
  if (/^\s*(contents|table of contents|index|scope and sequence|sommaire|table des matières|inhalt|inhaltsverzeichnis|índice|contenido|فهرس|المحتويات|فہرست|विषय[- ]?सूची|अनुक्रमणिका)\b/im.test(t.split(/\n+/).slice(0, 4).join('\n'))) return true;
  const many = (t.match(new RegExp(UNIT.source, 'giu'))?.length ?? 0) + (t.match(new RegExp(LESSON.source, 'giu'))?.length ?? 0);
  const numbered = t.split(/\n+/).filter((l) => /\p{L}{3}/u.test(l) && /^.{3,90}?(?:\s|[.…·_]{2,}|\s[\-–]\s?)\d{1,3}\s*$/u.test(l.trim())).length;
  return many >= 4 || numbered >= 6;
}

/** the page where a title is printed near the top, searched from near outwards (span pages each way), skipping contents pages */
export function locate(title: string, pages: { page: number; text: string }[], near: number, span: number, skip: Set<number> = new Set()) {
  const t = norm(title); if (t.length < 3) return null;
  const order = pages.filter((p) => !skip.has(p.page) && Math.abs(p.page - near) <= span).sort((a, b) => Math.abs(a.page - near) - Math.abs(b.page - near) || a.page - b.page);
  for (const p of order) if (norm(headOf(p.text, 600)).includes(t)) return p.page;
  return null;
}

/** turns the contents page (with printed page numbers) into real pages: finds the offset between printed and PDF pages from titles found on the pages */
export function fromToc(toc: TocUnit[], pages: { page: number; text: string }[], last: number, skip: Set<number> = new Set()): FoundUnit[] {
  const entries = toc.flatMap((u) => [{ title: u.title, page: u.page }, ...u.lessons.map((l) => ({ title: l.title, page: l.page }))]).filter((e) => e.page && e.page > 0);
  const offs = new Map<number, number>();
  for (const e of entries) { const q = locate(e.title, pages, e.page!, last, skip); if (q) offs.set(q - e.page!, (offs.get(q - e.page!) ?? 0) + 1); }
  const offset = [...offs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  let after = 1;
  const at = (title: string, printed?: number) => {
    const guess = printed ? printed + offset : undefined;
    const found = guess ? (locate(title, pages, guess, 3, skip) ?? guess) : (locate(title, pages.filter((p) => p.page >= after), after, last, skip) ?? NaN);
    if (Number.isInteger(found)) after = Math.max(after, found as number);
    return found as number;
  };
  return toc.map((u) => {
    const page = at(u.title, u.page);
    const lessons = u.lessons.map((l) => ({ number: l.number, title: l.title, page: at(l.title, l.page) }));
    return { number: u.number, title: u.title, page: Number.isInteger(page) ? page : lessons.find((l) => Number.isInteger(l.page))?.page ?? NaN, lessons };
  });
}

/** units from the starts seen on the pages, in page order */
export function fromStarts(starts: Start[], partTitle: string): FoundUnit[] {
  const units: FoundUnit[] = []; const seen = new Set<string>();
  for (const s of [...starts].sort((a, b) => a.page - b.page || (a.kind === 'UNIT' ? -1 : 1))) {
    const key = `${s.kind}:${norm(s.title)}:${s.number ?? ''}`; if (seen.has(key)) continue; seen.add(key);
    if (s.kind === 'UNIT') units.push({ number: s.number ?? units.length + 1, title: s.title, page: s.page, lessons: [] });
    else {
      if (!units.length) units.push({ number: 1, title: partTitle, page: s.page, lessons: [] });
      const u = units[units.length - 1]; u.lessons.push({ number: s.number ?? u.lessons.length + 1, title: s.title, page: s.page });
    }
  }
  return units;
}

/** reads a contents page without the AI: “Unit 1 My Family ..... 3” and “Lesson 2 My mum ..... 5” */
export function tocFromText(text: string, partTitle: string): TocUnit[] {
  const units: TocUnit[] = [];
  for (const line of text.split(/\n+/)) {
    const pg = /[\s.…·_\-–](\d{1,3})\s*$/.exec(line.trim()); const page = pg ? Number(pg[1]) : undefined;
    const body = pg ? line.trim().slice(0, pg.index) : line;
    const u = UNIT.exec(` ${body}`); const l = LESSON.exec(` ${body}`);
    if (u) { const n = num(u[2]); if (n) units.push({ number: n, title: clean(u[3]) || `Unit ${n}`, page, lessons: [] }); }
    if (l) { const n = num(l[2]); if (n) { if (!units.length) units.push({ number: 1, title: partTitle, lessons: [] }); units[units.length - 1].lessons.push({ number: n, title: clean(l[3]) || `Lesson ${n}`, page }); } }
  }
  return units;
}

/** how many units / lessons a result holds, for comparing */
export const size = (u: FoundUnit[]) => u.length + u.reduce((n, x) => n + x.lessons.length, 0);
