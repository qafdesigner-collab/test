import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DbService, TenantCtx } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { AiProviderService } from './provider.service';
import { Contents, FoundUnit, Start, TocUnit, fromHeadings, fromStarts, fromToc, isTocPage, size, tidy, tocFromText } from './contents';
import { parseJson } from './tasks';

/**
 * The contents (index) of a book part, found from its pages: where each unit and lesson begins.
 * A part with no units yet gets them automatically; otherwise the publisher sees them as a suggestion.
 * Allowed on published editions too: it only adds what is missing and fills empty page numbers, never changes what is there.
 */
@Injectable()
export class ContentsService {
  private readonly log = new Logger('BookContents');
  constructor(private readonly db: DbService, private readonly audit: AuditService, private readonly ai: AiProviderService) {}

  private async rows(q: any) { return (await this.db.q.execute(q)).rows as any[]; }

  /**
   * Careful reading, step by step (it may take a few minutes for a long book):
   * 1. the book's own contents page, read whole; 2. every page, a few at a time, looking for where units and lessons begin;
   * 3. both put together, with the printed page numbers turned into the real page numbers of the file.
   */
  async detect(componentId: string, useAi = true, onStep?: (step: string) => Promise<unknown>, inTx: <T>(fn: () => Promise<T>) => Promise<T> = (fn) => fn()): Promise<Contents> {
    // the database is read in one short step; the AI then works without holding a transaction open
    const { c, pages, provider } = await inTx(async () => {
      const [c] = await this.rows(sql`SELECT id, title, page_count AS "pageCount" FROM book_components WHERE id = ${componentId}`);
      if (!c) throw new NotFoundException('Book part not found');
      const pages = (await this.rows(sql`SELECT page_number AS page, text_content AS text FROM book_pages WHERE component_id = ${componentId} AND length(text_content) > 0 ORDER BY page_number`))
        .map((p) => ({ page: Number(p.page), text: String(p.text) }));
      const provider = useAi ? await this.ai.current().catch(() => null) : null;
      return { c, pages, provider };
    });
    if (!pages.length) throw new BadRequestException('This part has no page text yet. Upload its PDF or flipbook and wait until it has been read (with OCR for picture pages).');
    const last = Math.max(c.pageCount ?? 0, ...pages.map((p) => p.page));
    const step = async (t: string) => { try { await onStep?.(t); } catch { /* progress only */ } };
    // the contents page(s): near the front of the book
    const front = Math.max(20, Math.ceil(last * 0.12));
    const tocPages = pages.filter((p) => p.page <= front && isTocPage(p.text)).map((p) => p.page);
    const skip = new Set(tocPages);
    const tocText = tocPages.map((n) => `--- page ${n} ---\n${pages.find((p) => p.page === n)!.text.slice(0, 5000)}`).join('\n').slice(0, 16000);
    const headings = tidy(fromHeadings(pages, c.title), last);
    let toc: TocUnit[] = tocText ? tocFromText(tocText, c.title) : [];
    const best = (...lists: FoundUnit[][]) => lists.reduce((a, b) => (size(b) > size(a) ? b : a), [] as FoundUnit[]);
    const done = (units: FoundUnit[], source: Contents['source']): Contents => ({ source, units, foundAt: new Date().toISOString(), tocPages });

    if (!provider?.live) return done(best(headings, tidy(fromToc(toc, pages, last, skip), last)), 'HEADINGS');

    const ask = async (system: string, user: string, maxTokens: number) => {
      const res = await provider.generate({ system, user, maxTokens, json: true, timeoutMs: 240_000 });
      return parseJson(res.text) as any;
    };
    const str = (v: any) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const int = (v: any) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : undefined; };
    let calls = 0, failed = 0;

    // 1. the contents page, read whole by the AI
    if (tocText) {
      await step('Reading the contents page');
      try {
        calls++;
        const j = await ask('You read the table of contents of a school book. Reply with JSON only.',
          `BOOK PART: "${c.title}" (${last} pages in the file)\nTEXT OF ITS CONTENTS PAGE(S):\n${tocText}\n\n`
          + 'TASK: List every unit (or chapter / module / theme) in order, and inside each one every lesson (or topic) in order, exactly as printed. '
          + '"page" is the page number printed next to it (leave it out when none is printed). Keep the printed titles; do not add anything that is not listed. '
          + 'If the contents lists lessons without units, put them in one unit titled with the book part name.\n'
          + 'Reply as JSON: {"units": [{"number": 1, "title": string, "page": number, "lessons": [{"number": 1, "title": string, "page": number}]}]}', 6000);
        const t: TocUnit[] = (Array.isArray(j?.units) ? j.units : []).map((u: any, i: number) => ({ number: int(u.number) ?? i + 1, title: str(u.title), page: int(u.page),
          lessons: (Array.isArray(u.lessons) ? u.lessons : []).map((l: any, k: number) => ({ number: int(l.number) ?? k + 1, title: str(l.title), page: int(l.page) })).filter((l: any) => l.title) })).filter((u: TocUnit) => u.title);
        const n = (x: TocUnit[]) => x.length + x.reduce((m, u) => m + u.lessons.length, 0);
        if (n(t) >= n(toc)) toc = t;
      } catch (e: any) { failed++; this.log.warn(`contents page of ${componentId} not read: ${e.message}`); }
    }
    const fromContents = tidy(fromToc(toc, pages, last, skip), last);

    // 2. every page, a few at a time
    const starts: Start[] = [];
    const hint = toc.length ? `\nTHE CONTENTS PAGE LISTS: ${toc.map((u) => `Unit ${u.number} "${u.title}"${u.lessons.length ? ` (lessons: ${u.lessons.map((l) => `"${l.title}"`).join(', ')})` : ''}`).join('; ').slice(0, 4000)}\n` : '';
    const body = pages.filter((p) => !skip.has(p.page)).slice(0, 900);
    const CH = 25;
    for (let i = 0; i < body.length; i += CH) {
      const chunk = body.slice(i, i + CH); const have = new Set(chunk.map((p) => p.page));
      await step(`Reading pages ${chunk[0].page}–${chunk[chunk.length - 1].page} of ${last}`);
      const list = chunk.map((p) => `=== PAGE ${p.page} ===\n${p.text.split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 14).join('\n').slice(0, 800)}`).join('\n');
      try {
        calls++;
        const j = await ask('You find where units and lessons begin in the pages of a school book. Reply with JSON only.',
          `BOOK PART: "${c.title}" (${last} pages)${hint}\nTHE TOP OF EACH PAGE:\n${list}\n\n`
          + 'TASK: List each page above on which a unit (or chapter / module / theme) or a lesson (or topic) BEGINS — its title is printed there as a heading. '
          + 'A running header repeated on every page of the unit is not a new beginning. Exercises, activities and questions inside a lesson are not lessons. '
          + 'Use the printed titles (the titles from the contents page when they match) and the printed numbers. Only use page numbers from the list. If none begins here, return {"starts": []}.\n'
          + 'Reply as JSON: {"starts": [{"page": number, "kind": "UNIT" | "LESSON", "number": number, "title": string}]}', 2500);
        for (const x of Array.isArray(j?.starts) ? j.starts : []) {
          const page = int(x.page); const kind = String(x.kind).toUpperCase() === 'UNIT' ? 'UNIT' : 'LESSON'; const title = str(x.title);
          if (page && have.has(page) && title) starts.push({ page, kind, number: int(x.number), title });
        }
      } catch (e: any) { failed++; this.log.warn(`pages ${chunk[0].page}+ of ${componentId} not read: ${e.message}`); }
    }
    const scan = tidy(fromStarts(starts, c.title), last);
    if (failed === calls) return done(best(headings, fromContents), 'HEADINGS');

    // 3. both put together
    await step('Putting the units and lessons together');
    const show = (u: FoundUnit[]) => JSON.stringify(u.map((x) => ({ number: x.number, title: x.title, page: x.page, lessons: x.lessons.map((l) => ({ number: l.number, title: l.title, page: l.page })) })));
    let final: FoundUnit[] = [];
    try {
      const j = await ask('You build the final table of contents of a school book from careful notes. Reply with JSON only.',
        `BOOK PART: "${c.title}" (${last} pages)\n`
        + `A) FROM THE BOOK'S CONTENTS PAGE (page numbers already turned into page numbers of the file; may be slightly off): ${fromContents.length ? show(fromContents) : 'none'}\n`
        + `B) WHERE EACH ONE WAS SEEN BEGINNING ON THE PAGES: ${scan.length ? show(scan) : 'none'}\n`
        + `C) FROM HEADINGS LIKE "Unit 2" / "Lesson 3": ${headings.length ? show(headings) : 'none'}\n\n`
        + 'TASK: Give the complete, correct list of units and their lessons, in book order. Titles: as printed (A is the best source for titles and for which lessons belong to which unit). '
        + 'Pages: the page of the file where each one begins (B is the best source for pages; use A when B missed one). Do not invent units or lessons that are in none of the notes. Do not repeat one.\n'
        + 'Reply as JSON: {"units": [{"number": 1, "title": string, "page": number, "lessons": [{"number": 1, "title": string, "page": number}]}]}', 8000);
      final = tidy((Array.isArray(j?.units) ? j.units : []).map((u: any) => ({ number: Number(u.number), title: str(u.title), page: Number(u.page),
        lessons: (Array.isArray(u.lessons) ? u.lessons : []).map((l: any) => ({ number: Number(l.number), title: str(l.title), page: Number(l.page) })) })), last);
    } catch (e: any) { this.log.warn(`contents of ${componentId} not put together: ${e.message}`); }
    // the final list must not lose much of what was found; otherwise the fuller of the two careful readings
    const fallback = size(fromContents) >= size(scan) * 0.8 && fromContents.length ? fromContents : best(scan, fromContents, headings);
    return done(size(final) >= size(fallback) * 0.7 && final.length ? final : fallback, 'AI');
  }

  /**
   * Adds the found units / lessons that are missing and fills empty page numbers.
   * With replace: the part's contents become exactly the found ones — units and lessons are matched in order and get the found
   * titles and pages (so homework, plans and games linked to them stay linked); left-over ones are removed unless they hold teaching files.
   */
  async apply(componentId: string, found?: Contents, replace = false) {
    const [c] = await this.rows(sql`SELECT c.id, c.title, c.publisher_id AS pub, c.page_count AS "pageCount", c.contents_suggestion AS s, e.status AS "edStatus", b.status AS "pkgStatus"
      FROM book_components c JOIN book_editions e ON e.id = c.edition_id JOIN book_packages b ON b.id = e.package_id WHERE c.id = ${componentId}`);
    if (!c) throw new NotFoundException('Book part not found');
    if (c.edStatus === 'ARCHIVED' || c.pkgStatus === 'ARCHIVED') throw new ConflictException('This edition is archived and read-only.');
    const s: Contents | null = found ?? c.s;
    if (!s?.units?.length) throw new BadRequestException('No contents were found for this part yet.');
    const existing = await this.rows(sql`SELECT id, number, sort FROM book_units WHERE component_id = ${componentId} ORDER BY sort, number`);
    let unitsAdded = 0, lessonsAdded = 0, pagesSet = 0, changed = 0, removed = 0, kept = 0; let sort = Math.max(-1, ...existing.map((u) => Number(u.sort)));
    if (replace) {
      // numbers must stay unique while they are being changed: move the old ones out of the way first
      await this.db.q.execute(sql`UPDATE book_lessons l SET number = l.number + 100000 FROM book_units u WHERE u.id = l.unit_id AND u.component_id = ${componentId}`);
      await this.db.q.execute(sql`UPDATE book_units SET number = number + 100000 WHERE component_id = ${componentId}`);
      const used = new Set<string>();
      for (const [i, u] of s.units.entries()) {
        let unit = existing[i];
        if (unit) { await this.db.q.execute(sql`UPDATE book_units SET number = ${u.number}, title = ${u.title}, sort = ${i} WHERE id = ${unit.id}`); changed++; }
        else { [unit] = await this.rows(sql`INSERT INTO book_units (publisher_id, component_id, number, title, sort) VALUES (${c.pub}, ${componentId}, ${u.number}, ${u.title}, ${i}) RETURNING id`); unitsAdded++; }
        used.add(unit.id);
        const lessons = await this.rows(sql`SELECT id FROM book_lessons WHERE unit_id = ${unit.id} ORDER BY sort, number`);
        for (const [k, l] of u.lessons.entries()) {
          if (lessons[k]) { await this.db.q.execute(sql`UPDATE book_lessons SET number = ${l.number}, title = ${l.title}, page_start = ${l.page}, page_end = ${l.pageEnd ?? l.page}, sort = ${k} WHERE id = ${lessons[k].id}`); changed++; }
          else { await this.db.q.execute(sql`INSERT INTO book_lessons (publisher_id, unit_id, number, title, page_start, page_end, sort) VALUES (${c.pub}, ${unit.id}, ${l.number}, ${l.title}, ${l.page}, ${l.pageEnd ?? l.page}, ${k})`); lessonsAdded++; }
        }
        for (const extra of lessons.slice(u.lessons.length)) {
          const [{ n }] = await this.rows(sql`SELECT count(*)::int AS n FROM teaching_resources WHERE lesson_id = ${extra.id}`);
          if (n) { await this.db.q.execute(sql`UPDATE book_lessons SET number = (SELECT coalesce(max(number), 0) + 1 FROM book_lessons WHERE unit_id = ${unit.id} AND number < 100000), page_start = NULL, page_end = NULL, sort = 1000 WHERE id = ${extra.id}`); kept++; }
          else { await this.db.q.execute(sql`DELETE FROM book_lessons WHERE id = ${extra.id}`); removed++; }
        }
      }
      for (const extra of existing.slice(s.units.length)) {
        const [{ n }] = await this.rows(sql`SELECT count(*)::int AS n FROM teaching_resources r LEFT JOIN book_lessons l ON l.id = r.lesson_id WHERE r.unit_id = ${extra.id} OR l.unit_id = ${extra.id}`);
        if (n) {
          await this.db.q.execute(sql`UPDATE book_units SET number = (SELECT coalesce(max(number), 0) + 1 FROM book_units WHERE component_id = ${componentId} AND number < 100000), sort = 1000 WHERE id = ${extra.id}`);
          await this.db.q.execute(sql`UPDATE book_lessons l SET number = l.number - 100000, page_start = NULL, page_end = NULL WHERE l.unit_id = ${extra.id} AND l.number >= 100000`);
          kept++;
        } else { await this.db.q.execute(sql`DELETE FROM book_units WHERE id = ${extra.id}`); removed++; }
      }
      await this.db.q.execute(sql`UPDATE book_pages SET lesson_id = NULL WHERE component_id = ${componentId}`);
    } else {
      for (const u of s.units) {
        let unit = existing.find((x) => Number(x.number) === u.number);
        if (!unit) {
          [unit] = await this.rows(sql`INSERT INTO book_units (publisher_id, component_id, number, title, sort) VALUES (${c.pub}, ${componentId}, ${u.number}, ${u.title}, ${++sort}) RETURNING id, number`);
          existing.push(unit); unitsAdded++;
        }
        const lessons = await this.rows(sql`SELECT id, number, page_start AS "pageStart", sort FROM book_lessons WHERE unit_id = ${unit.id}`);
        let ls = Math.max(-1, ...lessons.map((l) => Number(l.sort)));
        for (const l of u.lessons) {
          const have = lessons.find((x) => Number(x.number) === l.number);
          if (!have) {
            await this.db.q.execute(sql`INSERT INTO book_lessons (publisher_id, unit_id, number, title, page_start, page_end, sort) VALUES (${c.pub}, ${unit.id}, ${l.number}, ${l.title}, ${l.page}, ${l.pageEnd ?? l.page}, ${++ls})`);
            lessonsAdded++;
          } else if (have.pageStart == null) {
            await this.db.q.execute(sql`UPDATE book_lessons SET page_start = ${l.page}, page_end = ${l.pageEnd ?? l.page} WHERE id = ${have.id}`); pagesSet++;
          }
        }
      }
    }
    // each page now knows its lesson (used by the AI assistant and the reader)
    await this.db.q.execute(sql`UPDATE book_pages bp SET lesson_id = l.id FROM book_lessons l JOIN book_units u ON u.id = l.unit_id
      WHERE u.component_id = ${componentId} AND bp.component_id = ${componentId} AND bp.lesson_id IS NULL AND l.page_start IS NOT NULL AND bp.page_number BETWEEN l.page_start AND coalesce(l.page_end, l.page_start)`);
    const result = replace
      ? `contents replaced: ${s.units.length} unit(s), ${s.units.reduce((n, u) => n + u.lessons.length, 0)} lesson(s)${removed ? `, ${removed} old one(s) removed` : ''}${kept ? `, ${kept} old one(s) kept because teaching files are attached` : ''}`
      : `${unitsAdded} unit(s) and ${lessonsAdded} lesson(s) added, ${pagesSet} lesson page(s) filled in`;
    await this.db.q.execute(sql`UPDATE book_components SET contents_suggestion = ${JSON.stringify({ ...s, applied: true, result })}::jsonb WHERE id = ${componentId}`);
    await this.audit.log('publishing.contents.apply', 'book_component', componentId, `Contents of “${c.title}” from its pages (${s.source === 'AI' ? 'AI' : 'headings'}): ${result}`);
    return { unitsAdded, lessonsAdded, pagesSet, changed, removed, kept, replaced: replace };
  }

  /** Marks by hand: “a unit / a lesson starts on this page”. Page ranges follow (each lesson ends where the next starts). */
  async mark(componentId: string, d: { kind: 'UNIT' | 'LESSON'; page: number; title: string }) {
    const [c] = await this.rows(sql`SELECT c.id, c.title, c.publisher_id AS pub, c.page_count AS "pageCount", e.status AS "edStatus" FROM book_components c JOIN book_editions e ON e.id = c.edition_id WHERE c.id = ${componentId}`);
    if (!c) throw new NotFoundException('Book part not found');
    if (c.edStatus === 'ARCHIVED') throw new ConflictException('This edition is archived and read-only.');
    const title = d.title.trim().slice(0, 120); if (!title) throw new BadRequestException('Type a title');
    const lessons = await this.lessonsOf(componentId);
    if (lessons.some((l) => l.pageStart === d.page)) throw new ConflictException(`Something already starts on page ${d.page}. Remove it first.`);
    if (d.kind === 'UNIT') {
      const [{ n, s }] = await this.rows(sql`SELECT coalesce(max(number), 0)::int + 1 AS n, coalesce(max(sort), -1)::int + 1 AS s FROM book_units WHERE component_id = ${componentId}`);
      const [u] = await this.rows(sql`INSERT INTO book_units (publisher_id, component_id, number, title, sort) VALUES (${c.pub}, ${componentId}, ${n}, ${title}, ${s}) RETURNING id`);
      await this.db.q.execute(sql`INSERT INTO book_lessons (publisher_id, unit_id, number, title, page_start, page_end, sort) VALUES (${c.pub}, ${u.id}, 1, ${title}, ${d.page}, ${d.page}, 0)`);
    } else {
      // the unit that has started by this page (or the first unit; or a new one when there is none)
      const before = lessons.filter((l) => l.pageStart !== null && l.pageStart < d.page).sort((a, b) => b.pageStart - a.pageStart)[0];
      let unitId = before?.unitId ?? (await this.rows(sql`SELECT id FROM book_units WHERE component_id = ${componentId} ORDER BY sort, number LIMIT 1`))[0]?.id;
      if (!unitId) unitId = (await this.rows(sql`INSERT INTO book_units (publisher_id, component_id, number, title, sort) VALUES (${c.pub}, ${componentId}, 1, ${c.title}, 0) RETURNING id`))[0].id;
      const [{ n, s }] = await this.rows(sql`SELECT coalesce(max(number), 0)::int + 1 AS n, coalesce(max(sort), -1)::int + 1 AS s FROM book_lessons WHERE unit_id = ${unitId}`);
      await this.db.q.execute(sql`INSERT INTO book_lessons (publisher_id, unit_id, number, title, page_start, page_end, sort) VALUES (${c.pub}, ${unitId}, ${n}, ${title}, ${d.page}, ${d.page}, ${s})`);
    }
    await this.reflow(componentId, c.pageCount);
    await this.audit.log('publishing.contents.mark', 'book_component', componentId, `${d.kind === 'UNIT' ? 'Unit' : 'Lesson'} “${title}” starts on page ${d.page} of “${c.title}”`);
    return this.lessonsOf(componentId);
  }

  /** Removes a lesson marked on a page (and its unit when nothing is left in it). */
  async unmark(componentId: string, lessonId: string) {
    const [l] = await this.rows(sql`SELECT l.id, l.unit_id AS "unitId", l.title FROM book_lessons l JOIN book_units u ON u.id = l.unit_id WHERE l.id = ${lessonId} AND u.component_id = ${componentId}`);
    if (!l) throw new NotFoundException('Not found');
    try {
      await this.db.q.execute(sql`UPDATE book_pages SET lesson_id = NULL WHERE lesson_id = ${lessonId}`);
      await this.db.q.execute(sql`DELETE FROM book_lessons WHERE id = ${lessonId}`);
      await this.db.q.execute(sql`DELETE FROM book_units u WHERE u.id = ${l.unitId} AND NOT EXISTS (SELECT 1 FROM book_lessons x WHERE x.unit_id = u.id)`);
    } catch { throw new ConflictException(`“${l.title}” is used by homework, plans or games, so it cannot be removed. Rename it in Book structure instead.`); }
    const [c] = await this.rows(sql`SELECT page_count AS "pageCount", title FROM book_components WHERE id = ${componentId}`);
    await this.reflow(componentId, c?.pageCount);
    await this.audit.log('publishing.contents.unmark', 'book_component', componentId, `Removed “${l.title}” from the contents of “${c?.title}”`);
    return this.lessonsOf(componentId);
  }

  async lessonsOf(componentId: string) {
    return (await this.rows(sql`SELECT l.id, l.title, l.number, l.page_start AS "pageStart", l.page_end AS "pageEnd", u.id AS "unitId", u.number AS "unitNumber", u.title AS "unitTitle",
        (l.number = (SELECT min(number) FROM book_lessons x WHERE x.unit_id = u.id)) AS "firstInUnit"
      FROM book_lessons l JOIN book_units u ON u.id = l.unit_id WHERE u.component_id = ${componentId} ORDER BY l.page_start NULLS LAST, u.sort, l.sort`))
      .map((r) => ({ ...r, pageStart: r.pageStart === null ? null : Number(r.pageStart), pageEnd: r.pageEnd === null ? null : Number(r.pageEnd) }));
  }

  /** Each lesson ends where the next one starts; pages are linked to their lesson. */
  private async reflow(componentId: string, pageCount?: number | null) {
    const ls = (await this.lessonsOf(componentId)).filter((l) => l.pageStart !== null);
    const [{ last }] = await this.rows(sql`SELECT greatest(coalesce(${pageCount ?? null}::int, 0), coalesce((SELECT max(page_number) FROM book_pages WHERE component_id = ${componentId}), 0)) AS last`);
    for (let i = 0; i < ls.length; i++) {
      const end = Math.max(ls[i].pageStart!, (ls[i + 1]?.pageStart ?? (Number(last) || ls[i].pageStart!) + 1) - 1);
      if (end !== ls[i].pageEnd) await this.db.q.execute(sql`UPDATE book_lessons SET page_end = ${end} WHERE id = ${ls[i].id}`);
    }
    await this.db.q.execute(sql`UPDATE book_pages bp SET lesson_id = l.id FROM book_lessons l JOIN book_units u ON u.id = l.unit_id
      WHERE u.component_id = ${componentId} AND bp.component_id = ${componentId} AND l.page_start IS NOT NULL AND bp.page_number BETWEEN l.page_start AND coalesce(l.page_end, l.page_start)`);
  }

  async save(componentId: string, found: Contents) {
    await this.db.q.execute(sql`UPDATE book_components SET contents_suggestion = ${JSON.stringify(found)}::jsonb WHERE id = ${componentId}`);
    return found;
  }

  async dismiss(componentId: string) {
    await this.db.q.execute(sql`UPDATE book_components SET contents_suggestion = NULL WHERE id = ${componentId}`);
    return { ok: true };
  }

  /** Finds the contents in the background: each database step in its own short transaction, the AI in between. */
  async find(componentId: string, ctx: TenantCtx) {
    const tx = <T>(fn: () => Promise<T>) => this.db.detached(ctx, fn);
    try {
      const found = await this.detect(componentId, true, (step) => tx(() => this.save(componentId, { source: 'HEADINGS', units: [], foundAt: new Date().toISOString(), running: true, step })), tx);
      await tx(() => this.save(componentId, found));
    } catch (e: any) {
      await tx(() => this.save(componentId, { source: 'HEADINGS', units: [], foundAt: new Date().toISOString(), error: String(e.message).slice(0, 300) })).catch(() => undefined);
    }
  }

  /** After a part's pages have been read: find its contents; a part without units gets them straight away. */
  async auto(componentId: string, ctx: TenantCtx) {
    const tx = <T>(fn: () => Promise<T>) => this.db.detached(ctx, fn);
    try {
      const found = await this.detect(componentId, true, (step) => tx(() => this.save(componentId, { source: 'HEADINGS', units: [], foundAt: new Date().toISOString(), running: true, step })), tx);
      await tx(async () => {
        if (!found.units.length) { await this.dismiss(componentId); return; }
        const [{ n }] = await this.rows(sql`SELECT count(*)::int AS n FROM book_units WHERE component_id = ${componentId}`);
        await this.save(componentId, found);
        if (!n) await this.apply(componentId, found);
        this.log.log(`contents of ${componentId}: ${found.units.length} unit(s) found (${found.source})${n ? ' — saved as a suggestion' : ' — added'}`);
      });
    } catch (e: any) {
      this.log.warn(`contents of ${componentId} not found: ${e.message}`);
      await tx(() => this.save(componentId, { source: 'HEADINGS', units: [], foundAt: new Date().toISOString(), error: String(e.message).slice(0, 300) })).catch(() => undefined);
    }
  }
}
