import { Body, Controller, Get, HttpCode, Injectable, Logger, NotFoundException, Param, ParseUUIDPipe, Post, Put, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsIn, IsObject, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { sql } from 'drizzle-orm';
import { Roles } from '../common/decorators';
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { AiProviderService } from './provider.service';
import { RetrievalService } from './retrieval.service';
import { parseJson } from './tasks';
import { AiUnavailableError } from './providers/types';
import { BookLang, detectLanguage, langOf, standardsGuide, subjectKind } from './book-language';

/**
 * Sales → Book guide. Everything about one book, gathered from the platform (no AI needed): its parts (student book,
 * homework book, workbook, teacher guide, danglers, posters, CD…), units and lessons (scope and sequence), resources,
 * games and products. The AI answers questions about it and writes a complete introduction, using only these facts and
 * the book's own pages (title pages, introductions, contents), so the author or the standards come from the book.
 */

export const PART_LABEL: Record<string, string> = {
  STUDENT_BOOK: 'Student book', HOMEWORK_BOOK: 'Homework book', WORKBOOK: 'Workbook', TEACHER_GUIDE: 'Teacher guide', FLASHCARDS: 'Flashcards',
  TEACHER_CARDS: 'Teacher cards', DANGLERS: 'Danglers', POSTERS: 'Posters', OTHER: 'Other', CD: 'CD (interactive)', MOBILE_APP: 'Mobile app',
};

class Turn { @IsIn(['user', 'assistant']) role!: 'user' | 'assistant'; @IsString() @MaxLength(4000) text!: string; }
class AskDto {
  @IsString() @MaxLength(2000) question!: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => Turn) history?: Turn[];
}

const str = (v: unknown, n = 600) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const list = (v: unknown, n = 8, each = 200) => (Array.isArray(v) ? v.map((x) => str(x, each)).filter(Boolean).slice(0, n) : []);

/** The AI's introduction, cleaned: only the fields we show, with sensible lengths. */
export function cleanIntro(j: any) {
  return {
    tagline: str(j?.tagline, 160), overview: str(j?.overview, 1200), author: str(j?.author, 200) || null, series: str(j?.series, 200) || null,
    audience: str(j?.audience, 500), approach: str(j?.approach, 900),
    standards: (Array.isArray(j?.standards) ? j.standards : []).slice(0, 8).map((s: any) => ({ name: str(s?.name, 160), detail: str(s?.detail, 400), fromBook: s?.fromBook === true })).filter((s: any) => s.name),
    skills: list(j?.skills, 10, 160), features: list(j?.features, 10, 240), teacherSupport: str(j?.teacherSupport, 700), assessment: str(j?.assessment, 600),
    digital: str(j?.digital, 600), whyChoose: list(j?.whyChoose, 6, 240),
    unitHighlights: (Array.isArray(j?.unitHighlights) ? j.unitHighlights : []).slice(0, 16).map((u: any) => ({ unit: str(u?.unit, 160), summary: str(u?.summary, 300) })).filter((u: any) => u.unit),
    level: str(j?.level, 200),
    native: j?.native && typeof j.native === 'object' && (str(j.native.overview) || str(j.native.tagline))
      ? { tagline: str(j.native.tagline, 200), overview: str(j.native.overview, 1600), whyChoose: list(j.native.whyChoose, 6, 300) } : null,
  };
}

const cleanStandards = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 10).map((x: any) => ({ name: str(x?.name, 160), detail: str(x?.detail, 400) })).filter((x: any) => x.name);

/** The book-language version of "About this book" (for a book that is not in English). */
export function cleanNative(j: any, lang: BookLang | null) {
  if (!lang || lang.code === 'en' || !j || typeof j !== 'object') return null;
  const n = { lang: lang.code, name: lang.name, native: lang.native, rtl: lang.rtl, author: str(j.author, 300), introduction: str(j.introduction, 3000),
    learning: list(j.learning, 12, 300), skills: list(j.skills, 12, 120), standards: cleanStandards(j.standards), level: str(j.level, 200) };
  return n.introduction || n.learning.length ? n : null;
}

/** "About this book" as shown on the book's start screen, cleaned. */
export function cleanAbout(j: any) {
  return {
    show: j?.show === true, author: str(j?.author, 300), introduction: str(j?.introduction, 3000),
    learning: list(j?.learning, 12, 300), skills: list(j?.skills, 12, 120),
    standards: cleanStandards(j?.standards),
    showScope: j?.showScope !== false,
    level: str(j?.level, 200),
    language: langOf(j?.language)?.code ?? null,
    native: cleanNative(j?.native, langOf(j?.native?.lang ?? j?.language)),
  };
}

export class AboutDto {
  @IsOptional() show?: boolean;
  @IsOptional() @IsString() @MaxLength(300) author?: string;
  @IsOptional() @IsString() @MaxLength(3000) introduction?: string;
  @IsOptional() @IsArray() learning?: string[];
  @IsOptional() @IsArray() skills?: string[];
  @IsOptional() @IsArray() standards?: { name: string; detail: string }[];
  @IsOptional() showScope?: boolean;
  @IsOptional() @IsString() @MaxLength(200) level?: string;
  @IsOptional() @IsString() @MaxLength(8) language?: string;
  @IsOptional() @IsObject() native?: Record<string, unknown> | null;
}
class DraftDto { @IsOptional() @IsString() @MaxLength(8) language?: string; }

@Injectable()
export class BookGuideService {
  private readonly log = new Logger('BookGuide');
  constructor(private readonly db: DbService, private readonly audit: AuditService, private readonly ai: AiProviderService, private readonly retrieval: RetrievalService) {}
  private async rows(q: ReturnType<typeof sql>) { return (await this.db.q.execute(q)).rows as any[]; }

  /** Every book (not archived), for the picker. */
  books() {
    return this.rows(sql`SELECT b.id, b.title, g.name::text AS grade, s.name AS subject, cu.name AS curriculum, b.status, b.cover_version AS "coverVersion",
        (b.cover_key IS NOT NULL) AS "hasCover", (SELECT made_at FROM book_guides x WHERE x.package_id = b.id) AS "introAt"
      FROM book_packages b JOIN grades g ON g.id = b.grade_id JOIN subjects s ON s.id = b.subject_id LEFT JOIN curricula cu ON cu.id = g.curriculum_id
      WHERE b.status <> 'ARCHIVED' ORDER BY cu.sort NULLS LAST, cu.name, g.sort, g.name, b.title`);
  }

  /** All the facts about one book, gathered from the platform. */
  async facts(packageId: string) {
    const [b] = await this.rows(sql`SELECT b.id, b.title, b.description, b.status, b.cover_version AS "coverVersion", (b.cover_key IS NOT NULL) AS "hasCover",
        g.name::text AS grade, g.stage, s.name AS subject, cu.name AS curriculum, cu.description AS "curriculumInfo"
      FROM book_packages b JOIN grades g ON g.id = b.grade_id JOIN subjects s ON s.id = b.subject_id LEFT JOIN curricula cu ON cu.id = g.curriculum_id WHERE b.id = ${packageId}`);
    if (!b) throw new NotFoundException('Book not found');
    // the edition schools get: the newest published one, else the newest
    const [ed] = await this.rows(sql`SELECT id, label, edition_year AS year, status, notes FROM book_editions WHERE package_id = ${packageId} AND status <> 'ARCHIVED'
      ORDER BY (status = 'PUBLISHED') DESC, edition_year DESC, published_at DESC NULLS LAST, created_at DESC LIMIT 1`);
    const parts = ed ? await this.rows(sql`SELECT c.id, c.type, c.title, c.part_number AS "partNumber", c.description, c.page_count AS pages, c.visible_to AS "visibleTo",
        (c.book_asset_id IS NOT NULL OR EXISTS (SELECT 1 FROM flipbooks f WHERE f.component_id = c.id)) AS uploaded, (c.book_asset_id IS NOT NULL) AS "hasPdf",
        (SELECT count(*)::int FROM book_units u WHERE u.component_id = c.id) AS units,
        (SELECT count(*)::int FROM book_lessons l JOIN book_units u ON u.id = l.unit_id WHERE u.component_id = c.id) AS lessons,
        (SELECT count(*)::int FROM flipbooks f WHERE f.component_id = c.id AND f.unit_title IS NOT NULL) AS "cdUnits",
        (SELECT coalesce(json_agg(f.unit_title ORDER BY f.sort, f.unit_title), '[]') FROM (SELECT unit_title, sort FROM flipbooks WHERE component_id = c.id AND unit_title IS NOT NULL LIMIT 40) f) AS "cdUnitTitles"
      FROM book_components c WHERE c.edition_id = ${ed.id} ORDER BY c.sort, c.part_number NULLS LAST, c.title`) : [];
    const units = ed ? await this.rows(sql`SELECT u.component_id AS "componentId", u.number, u.title, u.description,
        coalesce(json_agg(json_build_object('number', l.number, 'title', l.title, 'objectives', left(l.objectives, 300), 'pageStart', l.page_start, 'pageEnd', l.page_end)
          ORDER BY l.sort, l.number) FILTER (WHERE l.id IS NOT NULL), '[]') AS lessons
      FROM book_units u JOIN book_components c ON c.id = u.component_id LEFT JOIN book_lessons l ON l.unit_id = u.id
      WHERE c.edition_id = ${ed.id} GROUP BY u.id ORDER BY min(c.sort), u.sort, u.number`) : [];
    const resources = ed ? await this.rows(sql`SELECT resource_type AS type, count(*)::int AS n, (array_agg(title ORDER BY sort, title))[1:6] AS examples
      FROM teaching_resources WHERE edition_id = ${ed.id} GROUP BY resource_type ORDER BY n DESC`) : [];
    const [{ games }] = ed ? await this.rows(sql`SELECT count(*)::int AS games FROM game_activities WHERE edition_id = ${ed.id}`) : [{ games: 0 }];
    const products = await this.rows(sql`SELECT p.name, p.kind, p.sku::text AS sku, v.price_minor AS "priceMinor", v.currency
      FROM products p LEFT JOIN product_versions v ON v.product_id = p.id AND v.status = 'ACTIVE'
      WHERE NOT p.archived AND (p.package_id = ${packageId} OR EXISTS (SELECT 1 FROM bundle_items bi JOIN book_editions e ON e.id = bi.edition_id
        WHERE bi.product_version_id = v.id AND e.package_id = ${packageId}))
      ORDER BY p.kind DESC, p.name LIMIT 20`);
    // the book's language: from the subject or title, else from its pages
    const [sample] = ed ? await this.rows(sql`SELECT left(string_agg(t, ' '), 20000) AS text FROM (SELECT regexp_replace(p.text_content, '\\s+', ' ', 'g') AS t
        FROM book_pages p JOIN book_components c ON c.id = p.component_id WHERE c.edition_id = ${ed.id} AND length(p.text_content) > 40
        ORDER BY (c.type = 'STUDENT_BOOK') DESC, c.sort, p.page_number LIMIT 40) s`) : [{ text: '' }];
    const language = detectLanguage(b.subject, b.title, sample?.text ?? '');
    const kind = subjectKind(b.subject);
    const scope = parts.filter((p) => p.units > 0).map((p) => ({ part: p.title, partId: p.id, type: p.type, units: units.filter((u) => u.componentId === p.id).map(({ componentId, ...u }) => u) }));
    return {
      book: { ...b, coverUrl: b.hasCover ? `/api/covers/${b.id}${b.coverVersion ? `?v=${b.coverVersion}` : ''}` : null },
      edition: ed ?? null,
      parts: parts.map((p) => ({ ...p, label: PART_LABEL[p.type] ?? p.type })),
      scope, resources, games: Number(games), products, language, kind,
      totals: { parts: parts.length, pages: parts.reduce((n, p) => n + (p.pages ?? 0), 0), units: units.length, lessons: units.reduce((n, u) => n + u.lessons.length, 0),
        resources: resources.reduce((n, r) => n + r.n, 0), games: Number(games) },
    };
  }

  /** The first pages of each part (title page, credits, introduction, contents): where the author, series and standards are printed. */
  private async frontPages(editionId: string, budget = 7000) {
    const rows = await this.rows(sql`SELECT c.title AS part, p.page_number AS page, left(regexp_replace(p.text_content, '\\s+', ' ', 'g'), 900) AS text
      FROM book_pages p JOIN book_components c ON c.id = p.component_id
      WHERE c.edition_id = ${editionId} AND p.page_number <= 6 AND length(p.text_content) > 20
      ORDER BY (c.type = 'TEACHER_GUIDE') DESC, (c.type = 'STUDENT_BOOK') DESC, c.sort, p.page_number LIMIT 24`);
    const out: string[] = []; let used = 0;
    for (const r of rows) { const t = `[${r.part}, page ${r.page}] ${r.text}`; if (used + t.length > budget) break; out.push(t); used += t.length; }
    return out.join('\n');
  }

  /** The facts as plain text for the AI (short, readable). */
  private factsText(f: Awaited<ReturnType<BookGuideService['facts']>>) {
    const b = f.book; const L: string[] = [];
    L.push(`Title: ${b.title}`, `Grade: ${b.grade}${b.stage ? ` (${b.stage})` : ''}`, `Subject: ${b.subject}`,
      `Language of the book: ${f.language.name}${f.language.code !== 'en' ? ` (${f.language.native})` : ''}`);
    if (b.curriculum) L.push(`Curriculum / series group: ${b.curriculum}${b.curriculumInfo ? ` — ${b.curriculumInfo}` : ''}`);
    if (b.description) L.push(`Publisher's description: ${b.description}`);
    if (f.edition) L.push(`Edition: ${f.edition.label} (${f.edition.year})${f.edition.notes ? ` — ${f.edition.notes}` : ''}`);
    L.push('', 'WHAT IS IN THE PACKAGE:');
    for (const p of f.parts) {
      const bits = [p.pages ? `${p.pages} pages` : '', p.units ? `${p.units} units` : '', p.lessons ? `${p.lessons} lessons` : '', p.cdUnits ? `${p.cdUnits} interactive units` : '',
        p.visibleTo === 'TEACHER' ? 'for teachers' : p.visibleTo === 'STUDENT' ? 'for students' : ''].filter(Boolean).join(', ');
      L.push(`- ${p.label}: "${p.title}"${bits ? ` (${bits})` : ''}${p.description ? ` — ${p.description.slice(0, 200)}` : ''}${p.cdUnitTitles?.length ? `; units: ${p.cdUnitTitles.slice(0, 20).join('; ')}` : ''}`);
    }
    if (f.resources.length) L.push(`Teaching resources: ${f.resources.map((r) => `${r.n} ${r.type.toLowerCase().replace(/_/g, ' ')}${r.n > 1 ? 's' : ''}`).join(', ')}`);
    if (f.games) L.push(`Learning games on the platform: ${f.games}`);
    L.push('Digital: the whole package is on the Knowledge Gate platform (reader for students and teachers, AI help for teachers, homework, assessments and reports).');
    if (f.scope.length) {
      L.push('', 'SCOPE AND SEQUENCE:');
      for (const s of f.scope) {
        L.push(`${s.part}:`);
        for (const u of s.units) L.push(`  Unit ${u.number}: ${u.title}${u.description ? ` — ${u.description.slice(0, 160)}` : ''}${u.lessons.length ? ` | Lessons: ${u.lessons.map((l: any) => l.title).slice(0, 12).join('; ')}` : ''}`);
      }
    }
    return L.join('\n').slice(0, 14000);
  }

  private async live() {
    const p = await this.ai.current();
    if (!p.live) throw new ServiceUnavailableException('No AI service is connected yet. Ask the super admin to connect one (Super admin → AI Assistant). The book facts above still work without it.');
    return p;
  }

  /** Answers any question about the book from its facts and pages. */
  async ask(packageId: string, d: AskDto) {
    const f = await this.facts(packageId); const provider = await this.live();
    const question = d.question.trim().slice(0, 2000);
    const front = f.edition ? await this.frontPages(f.edition.id, 5000) : '';
    const sources = f.edition ? await this.retrieval.sources({ editionId: f.edition.id, query: question }).catch(() => []) : [];
    const system = [
      'You help the sales team of an educational publisher answer questions about one of its books for schools, principals, coordinators and parents.',
      'Answer ONLY from the BOOK FACTS and the BOOK PAGES given. If something (for example the author or a standard) is not there, say plainly that it is not stated in the book and suggest asking the editorial team. Never invent names, numbers or standards.',
      'Be clear and persuasive but honest. Use short paragraphs and bullet lists. Answer in the language of the question.',
      `The book is written in ${f.language.name}. Read its pages in ${f.language.name}; when you quote the book, quote it in ${f.language.name} and give the English meaning.`,
      'For questions about standards or levels: compare the units and lessons with the frameworks below, name only those the content really matches (with the units that show it), '
        + 'estimate the level where a framework has levels (for example CEFR A1), and say clearly whether the book itself prints the standard or it is your analysis.',
      standardsGuide(f.language, f.kind, f.book.grade),
    ].join('\n');
    const history = (d.history ?? []).slice(-8).map((h) => `${h.role === 'user' ? 'Sales person' : 'Assistant'}: ${h.text.slice(0, 2500)}`).join('\n\n');
    const user = `BOOK FACTS:\n${this.factsText(f)}\n\nBOOK PAGES (title pages, introductions):\n${front || '(none read yet)'}\n\n`
      + `${sources.length ? `PAGES MATCHING THE QUESTION:\n${sources.map((x) => `[${x.component ?? 'book'}, page ${x.page}] ${x.text}`).join('\n')}\n\n` : ''}`
      + `${history ? `Conversation so far:\n${history}\n\n` : ''}Sales person: ${question}`;
    try {
      const res = await provider.generate({ system, user, maxTokens: 2000, json: false });
      if (res.refused) throw new UnprocessableEntityException('The AI declined this request. Try asking in a different way.');
      return { text: res.text.trim(), pages: sources.map((x) => ({ page: x.page, part: x.component })) };
    } catch (e: any) {
      if (e instanceof UnprocessableEntityException) throw e;
      this.log.warn(`Book guide answer failed: ${e.message}`);
      throw new ServiceUnavailableException(e instanceof AiUnavailableError ? e.message : 'The AI service failed. Please try again.');
    }
  }

  /** The saved introduction (if one was made) with fresh facts. */
  async get(packageId: string) {
    const facts = await this.facts(packageId);
    const [g] = await this.rows(sql`SELECT intro, made_at AS "madeAt", (SELECT display_name FROM users WHERE id = made_by) AS "madeBy" FROM book_guides WHERE package_id = ${packageId}`);
    const [p] = await this.rows(sql`SELECT about FROM book_packages WHERE id = ${packageId}`);
    return { facts, intro: g?.intro ?? null, madeAt: g?.madeAt ?? null, madeBy: g?.madeBy ?? null, about: p?.about ?? null, aiLive: (await this.ai.current()).live };
  }

  /** Saves "About this book" (shown on the book's start screen when "show" is on). */
  async saveAbout(packageId: string, d: AboutDto) {
    const about = { ...cleanAbout(d), updatedAt: new Date().toISOString() };
    const r = await this.rows(sql`UPDATE book_packages SET about = ${JSON.stringify(about)}::jsonb WHERE id = ${packageId} RETURNING title`);
    if (!r.length) throw new NotFoundException('Book not found');
    await this.audit.log('book.about', 'book_package', packageId, `About this book of ${r[0].title} saved${about.show ? ' (shown on the start screen)' : ' (hidden)'}`);
    return about;
  }

  /** The AI drafts "About this book" from the book's facts and pages; nothing is saved until the publisher saves it. */
  async draftAbout(packageId: string, d: DraftDto = {}) {
    const f = await this.facts(packageId); const provider = await this.live();
    const lang = langOf(d.language) ?? f.language;
    const front = f.edition ? await this.frontPages(f.edition.id, 9000) : '';
    const both = lang.code !== 'en';
    const system = 'You write the "About this book" section that teachers, parents and children see when they open a school book. You read books in any language '
      + '(English, Arabic, French, German, Urdu…) and know school curricula and learning standards well. Reply with JSON only.';
    const user = `BOOK FACTS:\n${this.factsText(f)}\n\nBOOK PAGES (title pages, credits, introductions, contents):\n${front || '(none read yet)'}\n\n`
      + 'TASK: Write "About this book" using ONLY the facts and pages above. '
      + 'author: the author(s) / editors exactly as printed in the pages, else an empty string (never guess a name). '
      + 'introduction: 2 short, warm paragraphs for teachers and parents: what the book is, how it teaches and what is in the package. '
      + 'learning: 5–8 short points on what a child will learn and how the child will improve by using this book (skills, knowledge, confidence, habits), based on the units and lessons. '
      + `The book is written in ${lang.name}${both ? ` (${lang.native})` : ''}: read it in that language.\n${standardsGuide(lang, f.kind, f.book.grade)}\n`
      + 'standards: up to 6 learning standards, curriculum frameworks or approaches the book follows, one line each saying what in the book matches it (which units or skills). '
      + 'Use "fromBook": true only for ones printed in the pages or facts; others are your analysis from the frameworks above, with "fromBook": false. '
      + 'level: the level the book matches where a framework has levels (for example "CEFR A1 · Cambridge Pre A1 Starters" or "Grade 2 · Common Core"), else an empty string. '
      + 'skills: up to 8 one-to-three-word skills. Write all of these in English.\n'
      + (both ? `native: the same "About this book" written in ${lang.name} (${lang.native}) for teachers, parents and children who read ${lang.name}: `
        + 'introduction, learning, skills, standards (framework names may stay as they are known, with the detail in that language) and level.\n' : '')
      + 'Reply as JSON: {"author": string, "introduction": string, "learning": [string], "standards": [{"name": string, "detail": string, "fromBook": boolean}], "skills": [string], "level": string'
      + (both ? ', "native": {"introduction": string, "learning": [string], "standards": [{"name": string, "detail": string}], "skills": [string], "level": string}}' : '}');
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await provider.generate({ system, user, maxTokens: both ? 6000 : 3000, json: true, timeoutMs: 180_000 });
        if (res.refused) throw new UnprocessableEntityException('The AI declined this request.');
        const j = parseJson(res.text);
        const about = cleanAbout({ ...j, show: true, language: lang.code, native: both && j?.native ? { ...j.native, author: j.native.author || j?.author, lang: lang.code } : null });
        const suggested = (Array.isArray(j?.standards) ? j.standards : []).filter((x: any) => x?.fromBook === false).map((x: any) => str(x?.name, 160)).filter(Boolean);
        if (about.introduction || about.learning.length) return { ...about, suggested };
      } catch (e: any) {
        if (e instanceof UnprocessableEntityException) throw e;
        if (e instanceof AiUnavailableError || attempt === 1) { this.log.warn(`About this book failed: ${e.message}`); throw new ServiceUnavailableException(e instanceof AiUnavailableError ? e.message : 'The AI could not write it. Please try again.'); }
      }
    }
    throw new ServiceUnavailableException('The AI could not write it. Please try again.');
  }

  /** The AI writes a complete introduction of the book (saved, so it opens at once next time). */
  async introduce(packageId: string) {
    const f = await this.facts(packageId); const provider = await this.live();
    const front = f.edition ? await this.frontPages(f.edition.id) : '';
    const lang = f.language; const both = lang.code !== 'en';
    const system = 'You write complete, attractive and accurate introductions of school books for an educational publisher\'s sales presentations. You read books in any language '
      + '(English, Arabic, French, German, Urdu…) and know school curricula and learning standards well. Reply with JSON only.';
    const user = `BOOK FACTS:\n${this.factsText(f)}\n\nBOOK PAGES (title pages, credits, introductions, contents):\n${front || '(none read yet)'}\n\n`
      + 'TASK: Write a complete introduction of this book package for schools. Use ONLY the facts and pages above. '
      + 'author / series: only if printed in the pages, else null. standards: learning standards, curriculum frameworks or approaches the book follows; '
      + 'set "fromBook": true only when the pages or facts name it; you may add up to 3 likely alignments with "fromBook": false (they are shown as "suggested, please confirm"). '
      + 'unitHighlights: one short line for each unit of the main book (what children learn). Write in English, warm and professional.\n'
      + `The book is written in ${lang.name}${both ? ` (${lang.native})` : ''}: read it in that language.\n${standardsGuide(lang, f.kind, f.book.grade)}\n`
      + 'For each standard, "detail" says what in the book matches it (which units or skills). level: the level the book matches where a framework has levels '
      + '(for example "CEFR A1 · DELF Prim A1" or "Grade 3 · Common Core"), else an empty string.\n'
      + (both ? `native: tagline, overview and whyChoose also written in ${lang.name} (${lang.native}), for schools that read ${lang.name}.\n` : '')
      + 'Reply as JSON: {"tagline": string, "overview": string, "author": string|null, "series": string|null, "audience": string, "approach": string, '
      + '"standards": [{"name": string, "detail": string, "fromBook": boolean}], "skills": [string], "features": [string], "teacherSupport": string, '
      + '"assessment": string, "digital": string, "whyChoose": [string], "unitHighlights": [{"unit": string, "summary": string}], "level": string'
      + (both ? ', "native": {"tagline": string, "overview": string, "whyChoose": [string]}}' : '}');
    let intro: ReturnType<typeof cleanIntro> | null = null;
    for (let attempt = 0; attempt < 2 && !intro; attempt++) {
      try {
        const res = await provider.generate({ system, user, maxTokens: both ? 6500 : 4000, json: true, timeoutMs: 180_000 });
        if (res.refused) throw new UnprocessableEntityException('The AI declined this request.');
        const j = cleanIntro(parseJson(res.text));
        if (!both) j.native = null;
        if (j.overview || j.features.length) intro = { ...j, language: lang.code } as any;
      } catch (e: any) {
        if (e instanceof UnprocessableEntityException) throw e;
        if (e instanceof AiUnavailableError || attempt === 1) { this.log.warn(`Book introduction failed: ${e.message}`); throw new ServiceUnavailableException(e instanceof AiUnavailableError ? e.message : 'The AI could not write the introduction. Please try again.'); }
      }
    }
    if (!intro) throw new ServiceUnavailableException('The AI could not write the introduction. Please try again.');
    const ctx = this.db.ctx;
    await this.rows(sql`INSERT INTO book_guides (package_id, publisher_id, intro, made_by) VALUES (${packageId}, ${ctx.publisherId}, ${JSON.stringify(intro)}::jsonb, ${ctx.userId})
      ON CONFLICT (package_id) DO UPDATE SET intro = EXCLUDED.intro, made_by = EXCLUDED.made_by, made_at = now()`);
    await this.audit.log('guide.introduction', 'book_package', packageId, `Made the AI introduction of ${f.book.title}`);
    return { facts: f, intro, madeAt: new Date().toISOString(), madeBy: null, aiLive: true };
  }
}

@ApiTags('ai')
@Controller('guide')
export class BookGuideController {
  constructor(private readonly svc: BookGuideService) {}
  @Roles('PUBLISHER_ADMIN', 'PUBLISHER_EDITOR', 'PUBLISHER_SALES') @Get('books') books() { return this.svc.books(); }
  @Roles('PUBLISHER_ADMIN', 'PUBLISHER_EDITOR', 'PUBLISHER_SALES') @Get('books/:id') get(@Param('id', ParseUUIDPipe) id: string) { return this.svc.get(id); }
  @Roles('PUBLISHER_ADMIN', 'PUBLISHER_EDITOR', 'PUBLISHER_SALES') @Post('books/:id/ask') @HttpCode(200) ask(@Param('id', ParseUUIDPipe) id: string, @Body() d: AskDto) { return this.svc.ask(id, d); }
  @Roles('PUBLISHER_ADMIN', 'PUBLISHER_EDITOR') @Put('books/:id/about') saveAbout(@Param('id', ParseUUIDPipe) id: string, @Body() d: AboutDto) { return this.svc.saveAbout(id, d); }
  @Roles('PUBLISHER_ADMIN', 'PUBLISHER_EDITOR') @Post('books/:id/about/draft') @HttpCode(200) draftAbout(@Param('id', ParseUUIDPipe) id: string, @Body() d: DraftDto) { return this.svc.draftAbout(id, d ?? {}); }
  @Roles('PUBLISHER_ADMIN', 'PUBLISHER_EDITOR', 'PUBLISHER_SALES') @Post('books/:id/introduction') @HttpCode(200) introduce(@Param('id', ParseUUIDPipe) id: string) { return this.svc.introduce(id); }
}
