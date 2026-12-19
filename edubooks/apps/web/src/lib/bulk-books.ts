/** Bulk books: spreadsheet columns, part names, and matching dropped file names to book parts. */

export const PART_COLUMNS: { type: string; label: string }[] = [
  { type: 'HOMEWORK_BOOK', label: 'Homework Book' }, { type: 'WORKBOOK', label: 'Workbook' }, { type: 'TEACHER_GUIDE', label: 'Teacher Guide' },
  { type: 'FLASHCARDS', label: 'Flashcards' }, { type: 'TEACHER_CARDS', label: 'Teacher Cards' }, { type: 'DANGLERS', label: 'Danglers' },
  { type: 'POSTERS', label: 'Posters' }, { type: 'CD', label: 'CD' }, { type: 'MOBILE_APP', label: 'Mobile App' }, { type: 'OTHER', label: 'Other' },
];

export const norm = (s: string) => (s ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const YES = /^(y|yes|1|true|x|✓|✔|ok|haan|han|نعم)$/i;
export const isYes = (v: string) => YES.test(String(v ?? '').trim());

export type BookRow = { title: string; curriculum?: string; grade: string; subject: string; editionLabel?: string; editionYear?: number; description?: string; coverColor?: string; studentParts?: number; parts: string[] };
export type IndexRow = { book: string; grade?: string; part: string; unit: string; unitNumber?: number; lesson?: string; lessonNumber?: number; pageStart?: number; pageEnd?: number };

const BOOK_HEADS: [keyof BookRow, RegExp][] = [
  ['title', /^(book|book name|title|book title|name)$/i], ['curriculum', /^curriculum/i], ['grade', /^(grade|class|level)/i], ['subject', /^subject/i],
  ['editionLabel', /^edition( name| label)?$/i], ['editionYear', /^(edition )?year$/i], ['description', /^description/i], ['coverColor', /^cover( colou?r)?$/i],
  ['studentParts', /^(student book|student book parts|sb parts|parts of student book)/i],
];
const INDEX_HEADS: [keyof IndexRow, RegExp][] = [
  ['book', /^(book|book name|title)$/i], ['grade', /^(grade|class|level)/i], ['part', /^part/i], ['unitNumber', /^unit (no|number|#)/i], ['unit', /^unit( name| title)?$/i],
  ['lessonNumber', /^lesson (no|number|#)/i], ['lesson', /^lesson( name| title)?$/i], ['pageStart', /^(page from|from page|first page|start page)/i], ['pageEnd', /^(page to|to page|last page|end page)/i],
];
const num = (v: string) => { const n = parseInt(String(v).replace(/[^\d]/g, ''), 10); return Number.isFinite(n) ? n : undefined; };
const cell = (v: unknown) => String(v ?? '').trim();

/** The Books sheet → rows. Throws a friendly error when the headings are not there. */
export function readBooks(table: string[][]): BookRow[] {
  if (table.length < 2) throw new Error('The Books sheet needs a heading row and at least one book.');
  const heads = table[0].map(cell);
  const map = heads.map((h) => BOOK_HEADS.find(([, re]) => re.test(h))?.[0] ?? null);
  const partCol = heads.map((h) => PART_COLUMNS.find((p) => norm(p.label) === norm(h) || norm(p.type.replace(/_/g, ' ')) === norm(h))?.type ?? null);
  for (const k of ['title', 'grade', 'subject'] as const) if (!map.includes(k)) throw new Error(`No “${k === 'title' ? 'Book name' : k[0].toUpperCase() + k.slice(1)}” column found on the Books sheet. Use the template headings.`);
  return table.slice(1).filter((r) => r.some((c) => cell(c))).map((r) => {
    const o: any = { parts: [] as string[] };
    heads.forEach((_, i) => {
      const v = cell(r[i]); const k = map[i];
      if (k === 'studentParts' || k === 'editionYear') { if (v) o[k] = /^(no|n|0|-)$/i.test(v) ? 0 : isYes(v) && k === 'studentParts' ? 1 : num(v); }
      else if (k && v) o[k] = v;
      else if (partCol[i] && isYes(v)) o.parts.push(partCol[i]);
    });
    if (o.studentParts === undefined) o.studentParts = 1;
    return o as BookRow;
  });
}

export function readIndex(table: string[][]): IndexRow[] {
  if (table.length < 2) return [];
  const heads = table[0].map(cell);
  const map = heads.map((h) => INDEX_HEADS.find(([, re]) => re.test(h))?.[0] ?? null);
  if (!map.includes('book') || !map.includes('unit')) throw new Error('The “Units and lessons” sheet needs at least the “Book” and “Unit” columns. Use the template headings.');
  let last: Partial<IndexRow> = {};
  return table.slice(1).filter((r) => r.some((c) => cell(c))).map((r) => {
    const o: any = {};
    heads.forEach((_, i) => { const k = map[i]; const v = cell(r[i]); if (!k || !v) return; o[k] = /Number$|^page/.test(k) ? num(v) : v; });
    // empty Book / Part / Unit cells repeat the row above (handy when typing many lessons of one unit)
    for (const k of ['book', 'grade', 'part', 'unit', 'unitNumber'] as const) if (o[k] === undefined && last[k] !== undefined && !(k === 'unitNumber' && o.unit && o.unit !== last.unit)) o[k] = last[k];
    if (!o.part) o.part = 'Student Book';
    last = o; return o as IndexRow;
  });
}

/** Names a part can be called by in a file name or the sheet: “Student Book Part 1”, “SB1”, “Workbook”, “WB”… */
export function partKeys(p: { type: string; part: string; partNumber: number | null }, single: boolean) {
  const keys = new Set([norm(p.part), norm(p.type.replace(/_/g, ' '))]);
  const short: Record<string, string[]> = { WORKBOOK: ['wb', 'work book'], HOMEWORK_BOOK: ['hw', 'homework', 'hwb'], TEACHER_GUIDE: ['tg', 'teacher guide', 'teachers guide', 'guide'],
    FLASHCARDS: ['fc', 'flash cards', 'flashcard', 'flash card'], TEACHER_CARDS: ['tc', 'teacher card', 'teachers cards'], DANGLERS: ['dangler'], POSTERS: ['poster'], MOBILE_APP: ['app'], CD: ['cd rom'], OTHER: [] };
  (short[p.type] ?? []).forEach((k) => keys.add(norm(k)));
  if (p.type === 'STUDENT_BOOK') {
    const n = p.partNumber ?? 1;
    [`student book ${n}`, `student book part ${n}`, `sb${n}`, `sb ${n}`, `part ${n}`, `p${n}`, `book ${n}`].forEach((k) => keys.add(norm(k)));
    if (single) ['student book', 'sb', 'student'].forEach((k) => keys.add(k));
  }
  return keys;
}

export type WaitingPart = { id: string; type: string; part: string; partNumber: number | null; editionId: string; edition: string; editionStatus: string; bookId: string; book: string; grade: string; subject: string; curriculum: string | null; coverColor: string };

/**
 * Finds the part a dropped file belongs to by its name, e.g. “KG English - Student Book Part 1.pdf”,
 * “kg_english_sb1.pdf” or “Grade 1 Maths Workbook.pdf”. Returns null when nothing fits well.
 */
export function matchFile(fileName: string, parts: WaitingPart[]): WaitingPart | null {
  const name = norm(fileName.replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' '));
  const squash = (s: string) => s.replace(/\s+/g, '');
  const sName = squash(name);
  const byBook = new Map<string, WaitingPart[]>();
  for (const p of parts) { const k = p.bookId; byBook.set(k, [...(byBook.get(k) ?? []), p]); }
  let best: { p: WaitingPart; score: number } | null = null;
  for (const list of byBook.values()) {
    const book = norm(list[0].book); const sBook = squash(book);
    if (!book || !sName.includes(sBook)) continue;
    let rest = name.replace(book, ' ').trim();
    if (rest === name) rest = sName.replace(sBook, '');
    const grade = norm(list[0].grade); if (grade && rest.includes(grade) && !book.includes(grade)) rest = rest.replace(grade, ' ').trim();
    const single = list.filter((p) => p.type === 'STUDENT_BOOK').length <= 1 && !list.some((p) => p.type === 'STUDENT_BOOK' && (p.partNumber ?? 1) > 1);
    for (const p of list) {
      let ps = 0;
      for (const k of partKeys(p, single)) {
        if (!k) continue;
        if (rest === k || squash(rest) === squash(k)) ps = Math.max(ps, 100 + k.length);
        else if (new RegExp(`(^|\\s)${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|\\s)`).test(rest)) ps = Math.max(ps, 50 + k.length);
      }
      if (!ps) continue;
      const score = sBook.length * 2 + ps;
      if (!best || score > best.score) best = { p, score };
    }
  }
  return best?.p ?? null;
}
