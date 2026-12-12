import { Body, Controller, Get, Injectable, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { sql } from 'drizzle-orm';
import { PUBLISHER_STAFF, Roles } from '../common/decorators';
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { COMPONENT_TYPES } from './publishing.dto';
import { heavyQueueStatus } from '../common/heavy-queue';

/**
 * Bulk books: many books with their parts (and optionally units and lessons) made from one spreadsheet.
 * Files are uploaded later, part by part, from the "Waiting for files" list.
 */

const EXTRA_TYPES = COMPONENT_TYPES.filter((t) => t !== 'STUDENT_BOOK');
export const PART_TITLES: Record<string, string> = {
  HOMEWORK_BOOK: 'Homework Book', WORKBOOK: 'Workbook', TEACHER_GUIDE: 'Teacher Guide', FLASHCARDS: 'Flashcards', TEACHER_CARDS: 'Teacher Cards',
  DANGLERS: 'Danglers', POSTERS: 'Posters', CD: 'CD', MOBILE_APP: 'Mobile App', OTHER: 'Other',
};
const teacherPart = (t: string) => t === 'TEACHER_GUIDE' || t === 'TEACHER_CARDS';

class BookRow {
  @IsString() @MaxLength(120) title: string;
  @IsOptional() @IsString() @MaxLength(80) curriculum?: string;
  @IsString() @MaxLength(60) grade: string;
  @IsString() @MaxLength(60) subject: string;
  @IsOptional() @IsString() @MaxLength(60) editionLabel?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1990) @Max(2100) editionYear?: number;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(20) coverColor?: string;
  /** how many Student Book parts (0–6) */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(6) studentParts?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsIn(EXTRA_TYPES, { each: true }) parts?: string[];
}
class IndexRow {
  @IsString() @MaxLength(120) book: string;
  @IsOptional() @IsString() @MaxLength(60) grade?: string;
  @IsString() @MaxLength(120) part: string;
  @IsString() @MaxLength(160) unit: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(999) unitNumber?: number;
  @IsOptional() @IsString() @MaxLength(160) lesson?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(999) lessonNumber?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5000) pageStart?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5000) pageEnd?: number;
}
export class BulkBooksDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => BookRow) books: BookRow[];
  @IsOptional() @IsArray() @ArrayMaxSize(10000) @ValidateNested({ each: true }) @Type(() => IndexRow) index?: IndexRow[];
}

type Issue = { sheet: 'Books' | 'Units and lessons'; row: number; level: 'error' | 'warning'; message: string };
const norm = (s: string) => (s ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'book';
const COLOR = /^#[0-9a-f]{6}$/i;

/** All the names a part can be called in the spreadsheet: its title, "Student Book 1", "SB1", "Part 1", the type… */
export function partKeys(p: { type: string; title: string; partNumber: number | null }, studentParts: number) {
  const keys = new Set([norm(p.title), norm(p.type.replace(/_/g, ' '))]);
  if (p.type === 'STUDENT_BOOK') {
    const n = p.partNumber ?? 1;
    for (const k of [`student book ${n}`, `student book part ${n}`, `sb${n}`, `sb ${n}`, `part ${n}`, `${n}`]) keys.add(norm(k));
    if (studentParts <= 1) { keys.add('student book'); keys.add('sb'); }
  }
  return keys;
}

@Injectable()
export class BulkBooksService {
  constructor(private readonly db: DbService, private readonly audit: AuditService) {}
  private get q() { return this.db.q; }
  private get pub() { return this.db.ctx.publisherId; }

  /** Checks everything; with dryRun nothing is written. A real run is all-or-nothing (one transaction). */
  async run(d: BulkBooksDto, dryRun: boolean) {
    const issues: Issue[] = [];
    const ex = async <T = any>(s: any) => (await this.q.execute(s)).rows as T[];
    const curricula = await ex<{ id: string; code: string; name: string }>(sql`SELECT id, code::text AS code, name FROM curricula`);
    const grades = await ex<{ id: string; name: string; curriculum_id: string }>(sql`SELECT id, name::text AS name, curriculum_id FROM grades`);
    const subjects = await ex<{ id: string; name: string }>(sql`SELECT id, name::text AS name FROM subjects`);
    const books = await ex<{ id: string; title: string; grade_id: string }>(sql`SELECT id, title, grade_id FROM book_packages WHERE status <> 'ARCHIVED'`);

    const findCurriculum = (s?: string) => (s?.trim() ? curricula.find((c) => norm(c.code) === norm(s) || norm(c.name) === norm(s)) : undefined);
    const newSubjects = new Map<string, string>(); const newGrades = new Map<string, { name: string; curriculumId: string }>();
    type Plan = { row: number; title: string; status: 'new' | 'exists' | 'error'; gradeKey?: string; gradeId?: string; subjectKey?: string; subjectId?: string; existingId?: string;
      grade: string; subject: string; curriculum: string; editionLabel: string; editionYear: number; description: string; coverColor: string; studentParts: number; parts: string[]; addParts?: number };
    const plan: Plan[] = []; const seen = new Set<string>();
    const year = new Date().getFullYear();

    d.books.forEach((b, i) => {
      const row = i + 2; const title = b.title?.trim() ?? '';
      const err = (message: string) => issues.push({ sheet: 'Books', row, level: 'error', message });
      const warn = (message: string) => issues.push({ sheet: 'Books', row, level: 'warning', message });
      if (title.length < 2) err('Book name is empty or too short');
      // grade: by name, inside the curriculum when one is given
      let cur = findCurriculum(b.curriculum);
      if (b.curriculum?.trim() && !cur) err(`Curriculum “${b.curriculum}” was not found. Use the code or name from Catalog → Curricula.`);
      const gName = b.grade?.trim() ?? '';
      const matches = grades.filter((g) => norm(g.name) === norm(gName) && (!cur || g.curriculum_id === cur.id));
      let gradeId: string | undefined; let gradeKey: string | undefined;
      if (!gName) err('Grade is empty');
      else if (matches.length === 1) gradeId = matches[0].id;
      else if (matches.length > 1) err(`Grade “${gName}” is in more than one curriculum — fill in the Curriculum column.`);
      else if (cur) { gradeKey = `${cur.id}|${norm(gName)}`; if (!newGrades.has(gradeKey)) { newGrades.set(gradeKey, { name: gName, curriculumId: cur.id }); warn(`Grade “${gName}” will be added to ${cur.name}.`); } }
      else err(`Grade “${gName}” was not found. Check the spelling, or fill in the Curriculum column to add it.`);
      if (!cur && gradeId) cur = curricula.find((c) => c.id === grades.find((g) => g.id === gradeId)!.curriculum_id);
      // subject: added when new
      const sName = b.subject?.trim() ?? ''; let subjectId: string | undefined; let subjectKey: string | undefined;
      if (!sName) err('Subject is empty');
      else { const s = subjects.find((x) => norm(x.name) === norm(sName)); if (s) subjectId = s.id; else { subjectKey = norm(sName); if (!newSubjects.has(subjectKey)) { newSubjects.set(subjectKey, sName); warn(`Subject “${sName}” will be added.`); } } }
      if (b.coverColor && !COLOR.test(b.coverColor.trim())) warn(`Cover colour “${b.coverColor}” is not like #f97316 — the standard colour is used.`);
      const studentParts = b.studentParts ?? 1;
      const parts = [...new Set(b.parts ?? [])];
      if (!studentParts && !parts.length) err('No parts chosen — write a number under “Student Book parts” or Yes under at least one part.');
      const key = `${norm(title)}|${gradeId ?? gradeKey}`;
      if (seen.has(key)) err('This book is in the file twice (same name and grade).');
      seen.add(key);
      const existing = gradeId ? books.find((x) => norm(x.title) === norm(title) && x.grade_id === gradeId) : undefined;
      const hasError = issues.some((x) => x.sheet === 'Books' && x.row === row && x.level === 'error');
      plan.push({ row, title, status: hasError ? 'error' : existing ? 'exists' : 'new', gradeId, gradeKey, subjectId, subjectKey, existingId: existing?.id,
        grade: gName, subject: sName, curriculum: cur?.name ?? '', editionLabel: b.editionLabel?.trim() || `${b.editionYear ?? year} Edition`, editionYear: b.editionYear ?? year,
        description: b.description?.trim() ?? '', coverColor: b.coverColor && COLOR.test(b.coverColor.trim()) ? b.coverColor.trim() : '#f97316', studentParts, parts });
    });

    // existing books: which parts are missing (only those are added)
    const existingIds = plan.filter((p) => p.existingId).map((p) => p.existingId!);
    const edRows = existingIds.length ? await ex<{ package_id: string; id: string; status: string }>(sql`SELECT DISTINCT ON (package_id) package_id, id, status::text AS status FROM book_editions WHERE package_id IN (${sql.join(existingIds.map((x) => sql`${x}`), sql`, `)}) AND status <> 'ARCHIVED' ORDER BY package_id, edition_year DESC, created_at DESC`) : [];
    const edOf = new Map(edRows.map((e) => [e.package_id, e]));
    const compRows = edRows.length ? await ex<{ id: string; edition_id: string; type: string; title: string; part_number: number | null }>(sql`SELECT id, edition_id, type::text AS type, title, part_number FROM book_components WHERE edition_id IN (${sql.join(edRows.map((e) => sql`${e.id}`), sql`, `)})`) : [];
    for (const p of plan.filter((x) => x.existingId)) {
      const ed = edOf.get(p.existingId!); const have = compRows.filter((c) => c.edition_id === ed?.id);
      const missing = this.wanted(p).filter((w) => !have.some((c) => c.type === w.type && (w.type !== 'STUDENT_BOOK' || (c.part_number ?? 1) === w.partNumber)));
      p.addParts = ed && ed.status === 'DRAFT' ? missing.length : 0;
      issues.push({ sheet: 'Books', row: p.row, level: 'warning', message: !ed ? 'This book already exists but has no edition — skipped.'
        : missing.length && ed.status !== 'DRAFT' ? `This book already exists and its edition is published — the ${missing.length} new part(s) are not added. Make a new edition first.`
          : missing.length ? `This book already exists — only the ${missing.length} missing part(s) will be added.` : 'This book already exists with all these parts — nothing to add.' });
    }

    // units and lessons: each row points to a book (and part) from the file or one that already exists
    const idx = d.index ?? [];
    type IdxPlan = { row: number; book: Plan; part: string; partNumber: number | null; type: string; unit: string; unitNumber?: number; lesson?: string; lessonNumber?: number; pageStart?: number; pageEnd?: number };
    const idxPlan: IdxPlan[] = [];
    idx.forEach((r, i) => {
      const row = i + 2; const err = (message: string) => issues.push({ sheet: 'Units and lessons', row, level: 'error', message });
      const cands = plan.filter((p) => norm(p.title) === norm(r.book) && (!r.grade?.trim() || norm(p.grade) === norm(r.grade)));
      if (!r.book?.trim()) return err('Book name is empty');
      if (!cands.length) return err(`Book “${r.book}” is not on the Books sheet.`);
      if (cands.length > 1) return err(`There are several books called “${r.book}” — fill in the Grade column.`);
      const book = cands[0];
      if (book.status === 'error') return err(`Book “${r.book}” has a problem on the Books sheet.`);
      const want = this.wanted(book).find((w) => partKeys(w, book.studentParts).has(norm(r.part)));
      const existingComp = book.existingId ? compRows.find((c) => c.edition_id === edOf.get(book.existingId!)?.id && partKeys({ type: c.type, title: c.title, partNumber: c.part_number }, book.studentParts).has(norm(r.part))) : undefined;
      if (!want && !existingComp) return err(`Part “${r.part}” is not one of this book's parts (for example “Student Book Part 1”, “Workbook”, “Flashcards”).`);
      if (!r.unit?.trim()) return err('Unit is empty');
      if (r.pageStart && r.pageEnd && r.pageEnd < r.pageStart) return err('“Page to” is before “Page from”.');
      if (book.existingId && edOf.get(book.existingId)?.status !== 'DRAFT') { issues.push({ sheet: 'Units and lessons', row, level: 'warning', message: 'The book\'s edition is published — this row is skipped.' }); return; }
      const t = existingComp ?? want!;
      idxPlan.push({ row, book, part: existingComp?.title ?? want!.title, partNumber: existingComp ? existingComp.part_number : want!.partNumber, type: t.type, unit: r.unit.trim(), unitNumber: r.unitNumber, lesson: r.lesson?.trim() || undefined, lessonNumber: r.lessonNumber, pageStart: r.pageStart, pageEnd: r.pageEnd });
    });

    const errors = issues.filter((x) => x.level === 'error').length;
    const ok = plan.filter((p) => p.status !== 'error');
    const summary = {
      newBooks: ok.filter((p) => p.status === 'new').length, existingBooks: ok.filter((p) => p.status === 'exists').length,
      parts: ok.reduce((n, p) => n + (p.status === 'new' ? this.wanted(p).length : p.addParts ?? 0), 0),
      units: new Set(idxPlan.map((x) => `${x.book.row}|${x.part}|${norm(x.unit)}`)).size, lessons: idxPlan.filter((x) => x.lesson).length,
      newGrades: [...newGrades.values()].map((g) => g.name), newSubjects: [...newSubjects.values()],
    };
    const books_ = plan.map((p) => ({ row: p.row, title: p.title, grade: p.grade, subject: p.subject, curriculum: p.curriculum, status: p.status, parts: this.wanted(p).map((w) => w.title) }));
    if (dryRun || errors) return { dryRun: true, errors, issues, summary, books: books_ };

    // ---- write (inside the request's transaction: all or nothing)
    const subjectIds = new Map<string, string>();
    for (const [k, name] of newSubjects) { const [r] = await ex(sql`INSERT INTO subjects (publisher_id, name) VALUES (${this.pub}, ${name}) RETURNING id`); subjectIds.set(k, r.id); }
    const gradeIds = new Map<string, string>();
    for (const [k, g] of newGrades) {
      const [r] = await ex(sql`INSERT INTO grades (publisher_id, curriculum_id, name, sort) VALUES (${this.pub}, ${g.curriculumId}, ${g.name}, (SELECT coalesce(max(sort), -1) + 1 FROM grades WHERE curriculum_id = ${g.curriculumId})) RETURNING id`);
      gradeIds.set(k, r.id);
    }
    const compOf = new Map<string, string>(); // `${row}|${type}|${partNumber}` → component id
    for (const c of compRows) {
      const p = plan.find((x) => x.existingId && edOf.get(x.existingId)?.id === c.edition_id);
      if (p) compOf.set(`${p.row}|${c.type}|${c.type === 'STUDENT_BOOK' ? c.part_number ?? 1 : ''}`, c.id);
    }
    let createdBooks = 0; let createdParts = 0;
    for (const p of ok) {
      let editionId: string;
      if (p.status === 'new') {
        let slug = slugify(p.title);
        const [clash] = await ex(sql`SELECT count(*)::int AS n FROM book_packages WHERE slug ILIKE ${slug + '%'}`);
        if (clash.n) slug = `${slug}-${clash.n + 1}`;
        const [pkg] = await ex(sql`INSERT INTO book_packages (publisher_id, grade_id, subject_id, title, slug, description, cover_color, created_by)
          VALUES (${this.pub}, ${p.gradeId ?? gradeIds.get(p.gradeKey!)}, ${p.subjectId ?? subjectIds.get(p.subjectKey!)}, ${p.title}, ${slug}, ${p.description}, ${p.coverColor}, ${this.db.ctx.userId}) RETURNING id`);
        const [ed] = await ex(sql`INSERT INTO book_editions (publisher_id, package_id, label, edition_year) VALUES (${this.pub}, ${pkg.id}, ${p.editionLabel}, ${p.editionYear}) RETURNING id`);
        editionId = ed.id; createdBooks++;
        await this.audit.log('publishing.package.create', 'book_package', pkg.id, `Created book package "${p.title}" (bulk import)`);
      } else {
        const ed = edOf.get(p.existingId!); if (!ed || ed.status !== 'DRAFT') continue; editionId = ed.id;
      }
      const [{ s }] = await ex(sql`SELECT coalesce(max(sort), -1) + 1 AS s FROM book_components WHERE edition_id = ${editionId}`);
      let sort = Number(s);
      for (const w of this.wanted(p)) {
        const key = `${p.row}|${w.type}|${w.type === 'STUDENT_BOOK' ? w.partNumber : ''}`;
        if (compOf.has(key)) continue;
        const [c] = await ex(sql`INSERT INTO book_components (publisher_id, edition_id, type, title, part_number, sort, visible_to)
          VALUES (${this.pub}, ${editionId}, ${w.type}, ${w.title}, ${w.partNumber}, ${sort++}, ${teacherPart(w.type) ? 'TEACHER' : 'ALL'}) RETURNING id`);
        compOf.set(key, c.id); createdParts++;
      }
    }
    // units and lessons, in the order of the sheet
    const unitIds = new Map<string, string>(); let createdUnits = 0; let createdLessons = 0;
    for (const x of idxPlan) {
      const compId = compOf.get(`${x.book.row}|${x.type}|${x.type === 'STUDENT_BOOK' ? x.partNumber ?? 1 : ''}`);
      if (!compId) continue;
      const uk = `${compId}|${norm(x.unit)}`;
      let unitId = unitIds.get(uk);
      if (!unitId) {
        const [found] = await ex(sql`SELECT id FROM book_units WHERE component_id = ${compId} AND lower(title) = lower(${x.unit}) LIMIT 1`);
        if (found) unitId = found.id;
        else {
          const [u] = await ex(sql`INSERT INTO book_units (publisher_id, component_id, title, number, sort)
            SELECT ${this.pub}, ${compId}, ${x.unit}, coalesce(${x.unitNumber ?? null}::int, coalesce(max(number), 0) + 1), coalesce(max(sort), -1) + 1 FROM book_units WHERE component_id = ${compId} RETURNING id`);
          unitId = u.id; createdUnits++;
        }
        unitIds.set(uk, unitId!);
      }
      if (x.lesson) {
        const [found] = await ex(sql`SELECT id FROM book_lessons WHERE unit_id = ${unitId} AND lower(title) = lower(${x.lesson}) LIMIT 1`);
        if (!found) {
          await ex(sql`INSERT INTO book_lessons (publisher_id, unit_id, title, number, page_start, page_end, sort)
            SELECT ${this.pub}, ${unitId}, ${x.lesson}, coalesce(${x.lessonNumber ?? null}::int, coalesce(max(number), 0) + 1), ${x.pageStart ?? null}, ${x.pageEnd ?? null}, coalesce(max(sort), -1) + 1 FROM book_lessons WHERE unit_id = ${unitId}`);
          createdLessons++;
        }
      }
    }
    await this.audit.log('publishing.bulk_books', 'book_package', null, `Bulk import: ${createdBooks} book(s), ${createdParts} part(s), ${createdUnits} unit(s), ${createdLessons} lesson(s)`);
    return { dryRun: false, errors: 0, issues, summary: { ...summary, created: { books: createdBooks, parts: createdParts, units: createdUnits, lessons: createdLessons } }, books: books_ };
  }

  /** The parts a book row asks for, in the standard order. */
  private wanted(p: { studentParts: number; parts: string[] }) {
    const out: { type: string; title: string; partNumber: number | null }[] = [];
    for (let n = 1; n <= p.studentParts; n++) out.push({ type: 'STUDENT_BOOK', title: p.studentParts === 1 ? 'Student Book' : `Student Book Part ${n}`, partNumber: n });
    for (const t of EXTRA_TYPES) if (p.parts.includes(t)) out.push({ type: t, title: PART_TITLES[t], partNumber: null });
    return out;
  }

  /** Book parts that have nothing uploaded yet (no PDF, flipbook, app or files). */
  async waiting(search?: string) {
    const s = search?.trim() ? `%${search.trim()}%` : null;
    const { rows } = await this.q.execute(sql`
      SELECT c.id, c.type::text AS type, c.title AS part, c.part_number AS "partNumber", c.sort, e.id AS "editionId", e.label AS edition, e.status::text AS "editionStatus",
        p.id AS "bookId", p.title AS book, p.cover_color AS "coverColor", g.name::text AS grade, s.name::text AS subject, cu.name AS curriculum
      FROM book_components c JOIN book_editions e ON e.id = c.edition_id JOIN book_packages p ON p.id = e.package_id
      JOIN grades g ON g.id = p.grade_id JOIN subjects s ON s.id = p.subject_id LEFT JOIN curricula cu ON cu.id = g.curriculum_id
      WHERE p.status <> 'ARCHIVED' AND e.status <> 'ARCHIVED' AND c.book_asset_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM flipbooks f WHERE f.component_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM book_apps a WHERE a.component_id = c.id AND (a.asset_id IS NOT NULL OR a.android_url IS NOT NULL OR a.ios_url IS NOT NULL))
        AND NOT EXISTS (SELECT 1 FROM teaching_resources r WHERE r.component_id = c.id OR r.unit_id IN (SELECT u.id FROM book_units u WHERE u.component_id = c.id)
          OR r.lesson_id IN (SELECT l.id FROM book_lessons l JOIN book_units u ON u.id = l.unit_id WHERE u.component_id = c.id))
        AND (${s}::text IS NULL OR p.title ILIKE ${s} OR c.title ILIKE ${s} OR g.name::text ILIKE ${s} OR s.name::text ILIKE ${s})
      ORDER BY cu.name NULLS LAST, g.sort, g.name, p.title, e.edition_year DESC, c.sort
      LIMIT 2000`);
    return rows;
  }
}

@ApiTags('publishing')
@Roles(...PUBLISHER_STAFF)
@Controller('publishing/bulk')
export class BulkBooksController {
  constructor(private readonly svc: BulkBooksService) {}
  @Roles('PUBLISHER_ADMIN', 'PUBLISHER_EDITOR') @Post('books') run(@Body() d: BulkBooksDto, @Query('dryRun') dry?: string) { return this.svc.run(d, dry === '1' || dry === 'true'); }
  /** Heavy background work after uploads (making PDFs smaller, reading text): how many run now and how many wait. */
  @Get('background') background() { return heavyQueueStatus(); }
  @Get('waiting') waiting(@Query('search') search?: string) { return this.svc.waiting(search); }
}
