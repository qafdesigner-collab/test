import { extractPdfPages } from '../ai/extract';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, getTableColumns, ilike, inArray, max, or, sql, SQL } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { qc } from '../db/qualify';
import {
  accessEntitlements, bookComponents, bookEditions, bookLessons, bookPackages, bookPages, bookUnits, bundleItems, digitalAssets, grades, products, productVersions, subjects, teachingResources,
} from '../db/schema';
import { AuditService } from '../audit/audit.service';
import { AssetsService, UploadedTemp } from '../storage/assets.service';
import { pdfLib, trimPdfFile } from '../storage/media-optimize';
import { appTmp } from '../common/tmp';
import * as fsx from 'fs';
import * as pathx from 'path';
import { pipeline as pipe } from 'stream/promises';
import { randomBytes as rnd } from 'crypto';
import {
  CreateComponentDto, CreateEditionDto, CreateLessonDto, CreatePackageDto, CreateUnitDto, PackageQuery, ReorderDto, UpdateUnitDto,
  UpdateComponentDto, UpdateEditionDto, UpdateLessonDto, UpdatePackageDto, UpdateResourceDto, UploadResourcesDto,
  BulkPackagesDto,
} from './publishing.dto';

type Edition = typeof bookEditions.$inferSelect;
/** part = add/remove whole parts (allowed on published editions too); structure = units, units, lessons, page ranges; text = titles/descriptions; resources = attach/detach files */
type Change = 'structure' | 'part' | 'text' | 'resources';

const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'book';

const STANDARD_EXTRAS = [
  { type: 'HOMEWORK_BOOK', title: 'Homework Book' },
  { type: 'TEACHER_GUIDE', title: 'Teacher Guide' },
  { type: 'FLASHCARDS', title: 'Flashcards' },
  { type: 'TEACHER_CARDS', title: 'Teacher Cards' },
  { type: 'DANGLERS', title: 'Danglers' },
  { type: 'CD', title: 'CD' },
  { type: 'MOBILE_APP', title: 'Mobile App' },
] as const;

/** Teacher guides and teacher cards start hidden from students (the publisher can change it). */
const teacherPart = (type: string) => type === 'TEACHER_GUIDE' || type === 'TEACHER_CARDS';

@Injectable()
export class PublishingService {
  constructor(private readonly db: DbService, private readonly audit: AuditService, private readonly assets: AssetsService) {}
  private get q() { return this.db.q; }
  private get pub() { return this.db.ctx.publisherId; }

  // =============== dashboard ===============
  /**
   * Removes one page (e.g. an empty white page) from a book part's PDF. The shortened PDF becomes the part's file,
   * and everything that points at later pages moves up by one: page elements, lesson page ranges, the search text.
   */
  async deletePage(componentId: string, page: number) {
    const [c] = await this.q.select().from(bookComponents).where(eq(bookComponents.id, componentId));
    if (!c) throw new NotFoundException('Book part not found');
    if (!c.bookAssetId) throw new BadRequestException('This part has no PDF.');
    const [a] = await this.q.select().from(digitalAssets).where(eq(digitalAssets.id, c.bookAssetId));
    if (!a) throw new NotFoundException('The PDF file was not found');
    const lib = pdfLib(); if (!lib) throw new BadRequestException('Deleting pages is not available on this server.');
    const tag = rnd(6).toString('hex'); const src = pathx.join(appTmp(), `del-${tag}.pdf`); const out = pathx.join(appTmp(), `del-${tag}.out.pdf`);
    try {
      await pipe(await this.assets.driver.read(a.storageKey), fsx.createWriteStream(src));
      const doc = await lib.PDFDocument.load(await fsx.promises.readFile(src), { updateMetadata: false, ignoreEncryption: true });
      const total = doc.getPageCount();
      if (page < 1 || page > total) throw new BadRequestException(`Page ${page} does not exist (the PDF has ${total} pages).`);
      if (total <= 1) throw new BadRequestException('A book part needs at least one page.');
      doc.removePage(page - 1);
      await fsx.promises.writeFile(out, await doc.save({ useObjectStreams: true, addDefaultPage: false }));
      const { asset } = await this.assets.ingest({ path: out, originalname: a.originalName, size: (await fsx.promises.stat(out)).size });
      const n = total - 1;
      await this.q.update(bookComponents).set({ bookAssetId: asset.id, pageCount: n, pagesChecked: true }).where(eq(bookComponents.id, componentId));
      // page elements: the deleted page's are removed, later ones move up
      await this.q.execute(sql`DELETE FROM page_hotspots WHERE component_id = ${componentId} AND page = ${page}`);
      await this.q.execute(sql`UPDATE page_hotspots SET page = page - 1 WHERE component_id = ${componentId} AND page > ${page}`);
      // search text (two steps, so the unique page numbers never collide)
      await this.q.execute(sql`DELETE FROM book_pages WHERE component_id = ${componentId} AND page_number = ${page}`);
      await this.q.execute(sql`UPDATE book_pages SET page_number = -(page_number - 1) WHERE component_id = ${componentId} AND page_number > ${page}`);
      await this.q.execute(sql`UPDATE book_pages SET page_number = -page_number WHERE component_id = ${componentId} AND page_number < 0`);
      // lesson page ranges
      await this.q.execute(sql`UPDATE book_lessons l SET
          page_start = CASE WHEN l.page_start > ${page} THEN l.page_start - 1 ELSE l.page_start END,
          page_end = CASE WHEN l.page_end IS NULL THEN NULL ELSE GREATEST(CASE WHEN l.page_start > ${page} THEN l.page_start - 1 ELSE l.page_start END, CASE WHEN l.page_end >= ${page} THEN l.page_end - 1 ELSE l.page_end END) END
        FROM book_units u WHERE u.id = l.unit_id AND u.component_id = ${componentId} AND (l.page_start > ${page} OR l.page_end >= ${page})`);
      await this.audit.log('publishing.page.delete', 'book_component', componentId, `Deleted page ${page} of “${c.title}” (now ${n} pages)`);
      return { pages: n, assetId: asset.id };
    } finally { fsx.rmSync(src, { force: true }); fsx.rmSync(out, { force: true }); }
  }

  /** Removes bleed and trim marks from the PDF a part already has (pages cut to their finished size). */
  async trimBookPdf(componentId: string) {
    const [c] = await this.q.select().from(bookComponents).where(eq(bookComponents.id, componentId));
    if (!c?.bookAssetId) throw new BadRequestException('This part has no PDF.');
    const [a] = await this.q.select().from(digitalAssets).where(eq(digitalAssets.id, c.bookAssetId));
    if (!a) throw new NotFoundException('The PDF file was not found');
    const tag = rnd(6).toString('hex'); const src = pathx.join(appTmp(), `trim-${tag}.pdf`); const out = pathx.join(appTmp(), `trim-${tag}.out.pdf`);
    try {
      await pipe(await this.assets.driver.read(a.storageKey), fsx.createWriteStream(src));
      const cut = await trimPdfFile(src, out);
      if (!cut) return { trimmed: 0 };
      const { asset } = await this.assets.ingest({ path: out, originalname: a.originalName, size: fsx.statSync(out).size });
      await this.q.update(bookComponents).set({ bookAssetId: asset.id }).where(eq(bookComponents.id, componentId));
      await this.audit.log('publishing.component.trim', 'book_component', componentId, `Removed bleed and trim marks from “${c.title}” (${cut} pages)`);
      return { trimmed: cut };
    } finally { fsx.rmSync(src, { force: true }); fsx.rmSync(out, { force: true }); }
  }

  async stats() {
    const byStatus = await this.q.select({ status: bookPackages.status, n: count() }).from(bookPackages).groupBy(bookPackages.status);
    const [{ editions }] = await this.q.select({ editions: count() }).from(bookEditions);
    const [{ resources }] = await this.q.select({ resources: count() }).from(teachingResources);
    const [{ files, bytes }] = await this.q.select({ files: count(), bytes: sql<number>`coalesce(sum(${digitalAssets.sizeBytes}),0)::bigint` }).from(digitalAssets);
    const [{ lessons }] = await this.q.select({ lessons: count() }).from(bookLessons);
    const recent = await this.q.select({ id: bookPackages.id, title: bookPackages.title, status: bookPackages.status, updatedAt: bookPackages.updatedAt, coverUrl: sql<string | null>`CASE WHEN ${bookPackages.coverVersion} IS NOT NULL THEN '/api/covers/' || ${bookPackages.id} || '?v=' || ${bookPackages.coverVersion} END`, coverColor: bookPackages.coverColor })
      .from(bookPackages).orderBy(desc(bookPackages.updatedAt)).limit(6);
    const packages = Object.fromEntries(byStatus.map((r) => [r.status, r.n]));
    return { packages: { DRAFT: 0, PUBLISHED: 0, ARCHIVED: 0, ...packages }, editions, resources, lessons, files, storageBytes: Number(bytes), recent };
  }

  // =============== packages ===============
  private packageWhere(f: PackageQuery) {
    const w: SQL[] = [];
    if (f.search) w.push(or(ilike(bookPackages.title, `%${f.search}%`), ilike(bookPackages.description, `%${f.search}%`))!);
    if (f.gradeId) w.push(eq(bookPackages.gradeId, f.gradeId));
    if (f.curriculumId) w.push(sql`${bookPackages.gradeId} IN (SELECT g.id FROM grades g WHERE g.curriculum_id = ${f.curriculumId})`);
    if (f.subjectId) w.push(eq(bookPackages.subjectId, f.subjectId));
    if (f.status === 'CURRENT') w.push(sql`${bookPackages.status} <> 'ARCHIVED'`);
    else if (f.status) w.push(eq(bookPackages.status, f.status));
    return w.length ? and(...w) : undefined;
  }

  /** The book before and after this one in the list as the user has it filtered (for Previous / Next book). */
  async packageNeighbours(id: string, f: PackageQuery) {
    const rows = await this.q.select({ id: bookPackages.id, title: bookPackages.title }).from(bookPackages)
      .innerJoin(grades, eq(grades.id, bookPackages.gradeId)).innerJoin(subjects, eq(subjects.id, bookPackages.subjectId))
      .where(this.packageWhere(f)).orderBy(asc(grades.sort), asc(subjects.sort), asc(bookPackages.title));
    const i = rows.findIndex((r) => r.id === id);
    if (i < 0) return { prev: null, next: null, position: null, total: rows.length };
    return { prev: rows[i - 1] ?? null, next: rows[i + 1] ?? null, position: i + 1, total: rows.length };
  }

  async listPackages(f: PackageQuery) {
    const where = this.packageWhere(f);
    const items = await this.q.select({
      id: bookPackages.id, title: bookPackages.title, slug: bookPackages.slug, status: bookPackages.status, coverUrl: sql<string | null>`CASE WHEN ${bookPackages.coverVersion} IS NOT NULL THEN '/api/covers/' || ${bookPackages.id} || '?v=' || ${bookPackages.coverVersion} END`, coverColor: bookPackages.coverColor,
      description: bookPackages.description, updatedAt: bookPackages.updatedAt,
      grade: { id: grades.id, name: grades.name, stage: grades.stage },
      curriculum: sql<string>`(SELECT c.name FROM curricula c WHERE c.id = ${qc(grades.curriculumId)})`, subject: { id: subjects.id, name: subjects.name, color: subjects.color },
      editionCount: sql<number>`(SELECT count(*)::int FROM ${bookEditions} e WHERE e.package_id = ${qc(bookPackages.id)})`,
      // for bundles made from the list: the edition schools would get
      publishedEditionId: sql<string | null>`(SELECT e.id FROM ${bookEditions} e WHERE e.package_id = ${qc(bookPackages.id)} AND e.status = 'PUBLISHED' ORDER BY e.published_at DESC NULLS LAST, e.created_at DESC LIMIT 1)`,
      draftEditionId: sql<string | null>`(SELECT e.id FROM ${bookEditions} e WHERE e.package_id = ${qc(bookPackages.id)} AND e.status = 'DRAFT' ORDER BY e.edition_year DESC, e.created_at DESC LIMIT 1)`,
      gradeId: bookPackages.gradeId,
      latestEdition: sql<string | null>`(SELECT e.label FROM ${bookEditions} e WHERE e.package_id = ${qc(bookPackages.id)} ORDER BY e.edition_year DESC, e.created_at DESC LIMIT 1)`,
      resourceCount: sql<number>`(SELECT count(*)::int FROM ${teachingResources} r JOIN ${bookEditions} e ON e.id = r.edition_id WHERE e.package_id = ${qc(bookPackages.id)})`,
    }).from(bookPackages)
      .innerJoin(grades, eq(grades.id, bookPackages.gradeId)).innerJoin(subjects, eq(subjects.id, bookPackages.subjectId))
      .where(where).orderBy(asc(grades.sort), asc(subjects.sort), asc(bookPackages.title))
      .limit(f.pageSize).offset((f.page - 1) * f.pageSize);
    const [{ n }] = await this.q.select({ n: count() }).from(bookPackages).where(where);
    // how many archived books are hidden (the list shows them with “Archived”)
    const [{ a }] = await this.q.select({ a: count() }).from(bookPackages).where(eq(bookPackages.status, 'ARCHIVED'));
    return { items, total: n, page: f.page, pageSize: f.pageSize, archived: a };
  }

  async createPackage(dto: CreatePackageDto) {
    let slug = slugify(dto.title);
    const [clash] = await this.q.select({ n: count() }).from(bookPackages).where(ilike(bookPackages.slug, `${slug}%`));
    if (clash.n) slug = `${slug}-${clash.n + 1}`;
    const [pkg] = await this.q.insert(bookPackages).values({
      publisherId: this.pub, gradeId: dto.gradeId, subjectId: dto.subjectId, title: dto.title.trim(), slug,
      description: dto.description ?? '', coverColor: dto.coverColor ?? '#f97316', createdBy: this.db.ctx.userId,
    }).returning();
    const [edition] = await this.q.insert(bookEditions).values({
      publisherId: this.pub, packageId: pkg.id, label: dto.editionLabel.trim(), editionYear: dto.editionYear,
    }).returning();
    if (dto.standardStructure) {
      const parts = dto.parts ?? 3;
      const wanted = dto.extras ? new Set(dto.extras) : null;
      const rows = [
        ...Array.from({ length: parts }, (_, i) => ({ type: 'STUDENT_BOOK' as const, title: `Student Book Part ${i + 1}`, partNumber: i + 1 })),
        ...STANDARD_EXTRAS.filter((x) => !wanted || wanted.has(x.type)).map((x) => ({ ...x, partNumber: null })),
      ];
      await this.q.insert(bookComponents).values(rows.map((r, i) => ({ publisherId: this.pub, editionId: edition.id, sort: i, visibleTo: teacherPart(r.type) ? 'TEACHER' as const : 'ALL' as const, ...r })));
    }
    await this.audit.log('publishing.package.create', 'book_package', pkg.id, `Created book package "${pkg.title}" with ${edition.label}`, undefined, pkg);
    return { ...pkg, editionId: edition.id };
  }

  async getPackage(id: string) {
    const [pkg] = await this.q.select({
      id: bookPackages.id, title: bookPackages.title, slug: bookPackages.slug, status: bookPackages.status, description: bookPackages.description,
      coverUrl: sql<string | null>`CASE WHEN ${bookPackages.coverVersion} IS NOT NULL THEN '/api/covers/' || ${bookPackages.id} || '?v=' || ${bookPackages.coverVersion} END`, coverColor: bookPackages.coverColor, createdAt: bookPackages.createdAt, updatedAt: bookPackages.updatedAt,
      gradeId: bookPackages.gradeId, subjectId: bookPackages.subjectId, gradeName: grades.name, subjectName: subjects.name,
      curriculumName: sql<string>`(SELECT c.name FROM curricula c WHERE c.id = ${qc(grades.curriculumId)})`,
    }).from(bookPackages).innerJoin(grades, eq(grades.id, bookPackages.gradeId)).innerJoin(subjects, eq(subjects.id, bookPackages.subjectId))
      .where(eq(bookPackages.id, id));
    if (!pkg) throw new NotFoundException('Book package not found');
    const editions = await this.listEditions(id);
    return { ...pkg, editions };
  }

  async updatePackage(id: string, dto: UpdatePackageDto) {
    const [before] = await this.q.select().from(bookPackages).where(eq(bookPackages.id, id));
    if (!before) throw new NotFoundException('Book package not found');
    if (before.status === 'ARCHIVED') throw new ConflictException('Archived packages are read-only. Restore it first.');
    const [row] = await this.q.update(bookPackages).set({ ...dto, updatedAt: new Date() }).where(eq(bookPackages.id, id)).returning();
    await this.audit.log('publishing.package.update', 'book_package', id, `Updated details of "${row.title}"`, before, row);
    return row;
  }

  /** Several books at once. Each book gets its own result line; one book that cannot be done does not stop the others. */
  async bulkPackages(d: BulkPackagesDto) {
    const rows = await this.q.select({ id: bookPackages.id, title: bookPackages.title, status: bookPackages.status }).from(bookPackages).where(inArray(bookPackages.id, [...new Set(d.ids)]));
    const results: { id: string; title: string; ok: boolean; message: string }[] = [];
    for (const p of rows) {
      const done = (ok: boolean, message: string) => results.push({ id: p.id, title: p.title, ok, message });
      if (d.action === 'archive') { if (p.status === 'ARCHIVED') done(true, 'Already archived'); else { await this.setPackageArchived(p.id, true); done(true, 'Archived'); } continue; }
      if (d.action === 'restore') { if (p.status !== 'ARCHIVED') done(true, 'Not archived'); else { await this.setPackageArchived(p.id, false); done(true, 'Restored'); } continue; }
      // publish: the newest draft edition, when it has at least one part
      if (p.status === 'ARCHIVED') { done(false, 'Archived — restore it first'); continue; }
      const [draft] = await this.q.select({ id: bookEditions.id, label: bookEditions.label }).from(bookEditions)
        .where(and(eq(bookEditions.packageId, p.id), eq(bookEditions.status, 'DRAFT'))).orderBy(desc(bookEditions.editionYear), desc(bookEditions.createdAt)).limit(1);
      if (!draft) { done(p.status === 'PUBLISHED', p.status === 'PUBLISHED' ? 'Already published' : 'No draft edition to publish'); continue; }
      const [{ n }] = await this.q.select({ n: count() }).from(bookComponents).where(eq(bookComponents.editionId, draft.id));
      if (!n) { done(false, `${draft.label} has no parts yet`); continue; }
      await this.publishEdition(draft.id); done(true, `${draft.label} published`);
    }
    return { done: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
  }

  async setPackageArchived(id: string, archived: boolean) {
    const [before] = await this.q.select().from(bookPackages).where(eq(bookPackages.id, id));
    if (!before) throw new NotFoundException('Book package not found');
    let status: 'ARCHIVED' | 'PUBLISHED' | 'DRAFT' = 'ARCHIVED';
    if (!archived) {
      const [{ n }] = await this.q.select({ n: count() }).from(bookEditions).where(and(eq(bookEditions.packageId, id), eq(bookEditions.status, 'PUBLISHED')));
      status = n ? 'PUBLISHED' : 'DRAFT';
    }
    await this.q.update(bookPackages).set({ status, updatedAt: new Date() }).where(eq(bookPackages.id, id));
    // the book's own product is hidden with it (licences already sold stay valid); restoring brings it back
    await this.q.execute(sql`UPDATE products SET archived = ${archived}, updated_at = now() WHERE package_id = ${id}`);
    if (!archived) await this.q.execute(sql`SELECT ensure_book_product(${id})`);
    await this.audit.log(archived ? 'publishing.package.archive' : 'publishing.package.restore', 'book_package', id,
      `${archived ? 'Archived' : 'Restored'} "${before.title}"`, { status: before.status }, { status });
    return { status };
  }

  /**
   * Deletes a book with all its editions, parts, pages and resources. Not possible while it is sold in a product or
   * schools have licences for it — schools would lose a book they paid for (archive it instead, which hides it).
   */
  async deletePackage(id: string) {
    const [p] = await this.q.select().from(bookPackages).where(eq(bookPackages.id, id));
    if (!p) throw new NotFoundException('Book not found');
    const eds = (await this.q.select({ id: bookEditions.id }).from(bookEditions).where(eq(bookEditions.packageId, id))).map((e) => e.id);
    if (eds.length) {
      const [{ n }] = await this.q.select({ n: count() }).from(accessEntitlements).where(inArray(accessEntitlements.editionId, eds));
      if (n) throw new ConflictException(`Schools have licences for "${p.title}" (${n} user${n === 1 ? '' : 's'}), so it cannot be deleted. Use Archive to hide it instead.`);
      // the book's own automatic product goes with it when no school ever ordered or licensed it
      const { rows: auto } = await this.q.execute(sql`SELECT pr.id FROM products pr WHERE pr.package_id = ${id}
        AND NOT EXISTS (SELECT 1 FROM product_versions v WHERE v.product_id = pr.id AND product_version_sold(v.id))`);
      for (const r of auto as { id: string }[]) {
        await this.q.execute(sql`DELETE FROM product_versions WHERE product_id = ${r.id}`);
        await this.q.execute(sql`DELETE FROM products WHERE id = ${r.id}`);
      }
      const inProducts = await this.q.selectDistinct({ name: products.name }).from(bundleItems)
        .innerJoin(productVersions, eq(productVersions.id, bundleItems.productVersionId)).innerJoin(products, eq(products.id, productVersions.productId))
        .where(inArray(bundleItems.editionId, eds));
      if (inProducts.length) throw new ConflictException(`"${p.title}" is part of the product${inProducts.length === 1 ? '' : 's'} ${inProducts.map((x) => `"${x.name}"`).join(', ')}. Delete ${inProducts.length === 1 ? 'that product' : 'those products'} first (Products page), then delete the book.`);
    }
    await this.q.delete(bookPackages).where(eq(bookPackages.id, id));
    await this.audit.log('publishing.package.delete', 'book_package', id, `Deleted the book "${p.title}"`, p);
    return { ok: true };
  }

  // =============== editions ===============
  listEditions(packageId: string) {
    return this.q.select({
      id: bookEditions.id, label: bookEditions.label, editionYear: bookEditions.editionYear, status: bookEditions.status,
      notes: bookEditions.notes, publishedAt: bookEditions.publishedAt, clonedFromId: bookEditions.clonedFromId, createdAt: bookEditions.createdAt,
      componentCount: sql<number>`(SELECT count(*)::int FROM ${bookComponents} c WHERE c.edition_id = ${qc(bookEditions.id)})`,
      resourceCount: sql<number>`(SELECT count(*)::int FROM ${teachingResources} r WHERE r.edition_id = ${qc(bookEditions.id)})`,
    }).from(bookEditions).where(eq(bookEditions.packageId, packageId)).orderBy(desc(bookEditions.editionYear), desc(bookEditions.createdAt));
  }

  private async edition(id: string): Promise<Edition> {
    const [e] = await this.q.select().from(bookEditions).where(eq(bookEditions.id, id));
    if (!e) throw new NotFoundException('Edition not found');
    return e;
  }

  /** Enforces the content-immutability rules. */
  private async editable(editionId: string, change: Change) {
    const e = await this.edition(editionId);
    const [pkg] = await this.q.select({ status: bookPackages.status }).from(bookPackages).where(eq(bookPackages.id, e.packageId));
    if (e.status === 'ARCHIVED' || pkg.status === 'ARCHIVED') throw new ConflictException('This edition is archived and read-only.');
    if (e.status === 'PUBLISHED' && change === 'structure') {
      throw new ConflictException('This edition is published, so its structure is locked (schools may already hold licences for it). You can still add or remove whole parts and rename things; create a new edition to change units, lessons or page ranges.');
    }
    return e;
  }
  private async touch(editionId: string) {
    const e = await this.edition(editionId);
    await this.q.update(bookPackages).set({ updatedAt: new Date() }).where(eq(bookPackages.id, e.packageId));
  }

  async createEdition(packageId: string, dto: CreateEditionDto) {
    const [pkg] = await this.q.select().from(bookPackages).where(eq(bookPackages.id, packageId));
    if (!pkg) throw new NotFoundException('Book package not found');
    if (pkg.status === 'ARCHIVED') throw new ConflictException('Archived packages are read-only.');
    let source: Edition | null = null;
    if (dto.cloneFromEditionId) {
      source = await this.edition(dto.cloneFromEditionId);
      if (source.packageId !== packageId) throw new BadRequestException('You can only copy an edition of the same book package');
    }
    const [ed] = await this.q.insert(bookEditions).values({
      publisherId: this.pub, packageId, label: dto.label.trim(), editionYear: dto.editionYear, notes: dto.notes ?? '', clonedFromId: source?.id ?? null,
    }).returning();
    if (source) await this.cloneInto(source.id, ed.id);
    await this.touch(ed.id);
    await this.audit.log('publishing.edition.create', 'book_edition', ed.id,
      `Created ${ed.label} of "${pkg.title}"${source ? ` (copied from ${source.label})` : ''}`, undefined, ed);
    return ed;
  }

  /** Deep-copies structure + resource links. Files (digital_assets) are shared, never duplicated. */
  private async cloneInto(fromId: string, toId: string) {
    const pub = this.pub;
    const comps = await this.q.select().from(bookComponents).where(eq(bookComponents.editionId, fromId));
    const compMap = new Map<string, string>(); const unitMap = new Map<string, string>(); const lessonMap = new Map<string, string>();
    for (const c of comps) {
      const { id, editionId, ...rest } = c;
      const [n] = await this.q.insert(bookComponents).values({ ...rest, editionId: toId, publisherId: pub }).returning({ id: bookComponents.id });
      compMap.set(id, n.id);
    }
    const units = comps.length ? await this.q.select().from(bookUnits).where(inArray(bookUnits.componentId, [...compMap.keys()])) : [];
    for (const u of units) {
      const { id, componentId, ...rest } = u;
      const [n] = await this.q.insert(bookUnits).values({ ...rest, componentId: compMap.get(componentId)! }).returning({ id: bookUnits.id });
      unitMap.set(id, n.id);
    }
    const lessons = units.length ? await this.q.select().from(bookLessons).where(inArray(bookLessons.unitId, [...unitMap.keys()])) : [];
    for (const l of lessons) {
      const { id, unitId, ...rest } = l;
      const [n] = await this.q.insert(bookLessons).values({ ...rest, unitId: unitMap.get(unitId)! }).returning({ id: bookLessons.id });
      lessonMap.set(id, n.id);
    }
    if (comps.length) {
      const pages = await this.q.select().from(bookPages).where(inArray(bookPages.componentId, [...compMap.keys()]));
      if (pages.length) await this.q.insert(bookPages).values(pages.map(({ id, ...p }) => ({
        ...p, componentId: compMap.get(p.componentId)!, lessonId: p.lessonId ? lessonMap.get(p.lessonId) ?? null : null,
      })));
    }
    // the publisher's elements on the pages (videos, links, games…) come along; teachers' own ones stay with the old edition
    if (compMap.size) await this.q.execute(sql`INSERT INTO page_hotspots (publisher_id, component_id, page, x, y, w, h, kind, title, body, url, game_id, created_by, asset_id, inline, data)
      SELECT h.publisher_id, m.n, h.page, h.x, h.y, h.w, h.h, h.kind, h.title, h.body, h.url, h.game_id, h.created_by, h.asset_id, h.inline, h.data
      FROM page_hotspots h JOIN (SELECT unnest(${sql.raw(`ARRAY[${[...compMap.keys()].map((k) => `'${k}'`).join(',')}]`)}::uuid[]) AS o, unnest(${sql.raw(`ARRAY[${[...compMap.values()].map((k) => `'${k}'`).join(',')}]`)}::uuid[]) AS n) m ON m.o = h.component_id
      WHERE h.school_id IS NULL AND h.owner_id IS NULL ORDER BY h.created_at`);
    const res = await this.q.select().from(teachingResources).where(eq(teachingResources.editionId, fromId));
    if (res.length) await this.q.insert(teachingResources).values(res.map(({ id, createdAt, ...r }) => ({
      ...r, editionId: toId,
      componentId: r.componentId ? compMap.get(r.componentId)! : null,
      unitId: r.unitId ? unitMap.get(r.unitId)! : null,
      lessonId: r.lessonId ? lessonMap.get(r.lessonId)! : null,
    })));
  }

  async getEditionTree(id: string) {
    const e = await this.edition(id);
    const [pkg] = await this.q.select({ id: bookPackages.id, title: bookPackages.title, status: bookPackages.status, coverUrl: sql<string | null>`CASE WHEN ${bookPackages.coverVersion} IS NOT NULL THEN '/api/covers/' || ${bookPackages.id} || '?v=' || ${bookPackages.coverVersion} END`, coverColor: bookPackages.coverColor })
      .from(bookPackages).where(eq(bookPackages.id, e.packageId));
    const comps = await this.q.select({ ...getTableColumns(bookComponents), bookFile: sql<any>`(SELECT json_build_object('id', a.id, 'name', a.original_name, 'size', a.size_bytes) FROM digital_assets a WHERE a.id = ${qc(bookComponents.bookAssetId)})`,
      flipbook: sql<any>`(SELECT json_build_object('id', f.id, 'kind', f.kind, 'entry', f.entry, 'fileCount', f.file_count, 'totalBytes', f.total_bytes, 'originalName', f.original_name, 'skippedFiles', f.skipped_files, 'createdAt', f.created_at) FROM flipbooks f WHERE f.component_id = ${qc(bookComponents.id)} AND f.unit_title IS NULL)`,
      flipUnits: sql<any>`(SELECT coalesce(json_agg(json_build_object('id', f.id, 'unitTitle', f.unit_title, 'groupTitle', f.group_title, 'sort', f.sort, 'kind', f.kind, 'fileCount', f.file_count, 'totalBytes', f.total_bytes, 'originalName', f.original_name, 'createdAt', f.created_at) ORDER BY f.sort, f.created_at), '[]'::json) FROM flipbooks f WHERE f.component_id = ${qc(bookComponents.id)} AND f.unit_title IS NOT NULL)` })
      .from(bookComponents).where(eq(bookComponents.editionId, id)).orderBy(asc(bookComponents.sort), asc(bookComponents.partNumber));
    const compIds = comps.map((c) => c.id);
    const units = compIds.length ? await this.q.select().from(bookUnits).where(inArray(bookUnits.componentId, compIds)).orderBy(asc(bookUnits.sort), asc(bookUnits.number)) : [];
    const unitIds = units.map((u) => u.id);
    const lessons = unitIds.length ? await this.q.select().from(bookLessons).where(inArray(bookLessons.unitId, unitIds)).orderBy(asc(bookLessons.sort), asc(bookLessons.number)) : [];
    const resources = await this.q.select({
      id: teachingResources.id, title: teachingResources.title, resourceType: teachingResources.resourceType, audience: teachingResources.audience,
      componentId: teachingResources.componentId, unitId: teachingResources.unitId, lessonId: teachingResources.lessonId, sort: teachingResources.sort,
      createdAt: teachingResources.createdAt,
      asset: { id: digitalAssets.id, originalName: digitalAssets.originalName, ext: digitalAssets.ext, sizeBytes: digitalAssets.sizeBytes, scanStatus: digitalAssets.scanStatus },
      sharedWith: sql<number>`(SELECT count(*)::int - 1 FROM ${teachingResources} r2 WHERE r2.asset_id = ${qc(teachingResources.assetId)})`,
    }).from(teachingResources).innerJoin(digitalAssets, eq(digitalAssets.id, teachingResources.assetId))
      .where(eq(teachingResources.editionId, id)).orderBy(asc(teachingResources.sort), asc(teachingResources.createdAt));
    return {
      ...e, package: pkg,
      locked: { structure: e.status !== 'DRAFT' || pkg.status === 'ARCHIVED', all: e.status === 'ARCHIVED' || pkg.status === 'ARCHIVED' },
      components: comps.map((c) => ({
        ...c, units: units.filter((u) => u.componentId === c.id).map((u) => ({ ...u, lessons: lessons.filter((l) => l.unitId === u.id) })),
      })),
      resources,
    };
  }

  async updateEdition(id: string, dto: UpdateEditionDto) {
    const before = await this.editable(id, 'text');
    const [row] = await this.q.update(bookEditions).set({ ...dto, updatedAt: new Date() }).where(eq(bookEditions.id, id)).returning();
    await this.touch(id);
    await this.audit.log('publishing.edition.update', 'book_edition', id, `Updated edition ${row.label}`, before, row);
    return row;
  }

  async publishEdition(id: string) {
    const e = await this.edition(id);
    if (e.status !== 'DRAFT') throw new ConflictException(`Only draft editions can be published (this one is ${e.status.toLowerCase()}).`);
    const [{ n }] = await this.q.select({ n: count() }).from(bookComponents).where(eq(bookComponents.editionId, id));
    if (!n) throw new BadRequestException('Add at least one book component (e.g. Student Book Part 1) before publishing.');
    const [row] = await this.q.update(bookEditions).set({ status: 'PUBLISHED', publishedAt: new Date(), publishedBy: this.db.ctx.userId, updatedAt: new Date() })
      .where(eq(bookEditions.id, id)).returning();
    await this.q.update(bookPackages).set({ status: 'PUBLISHED', updatedAt: new Date() })
      .where(and(eq(bookPackages.id, e.packageId), eq(bookPackages.status, 'DRAFT')));
    // every book is also a product of its own: made (or moved to this edition) automatically
    await this.q.execute(sql`SELECT ensure_book_product(${e.packageId})`);
    await this.audit.log('publishing.edition.publish', 'book_edition', id, `Published ${row.label}`, { status: e.status }, { status: 'PUBLISHED' });
    return row;
  }

  async archiveEdition(id: string) {
    const e = await this.edition(id);
    if (e.status === 'ARCHIVED') return e;
    const [row] = await this.q.update(bookEditions).set({ status: 'ARCHIVED', updatedAt: new Date() }).where(eq(bookEditions.id, id)).returning();
    await this.touch(id);
    await this.audit.log('publishing.edition.archive', 'book_edition', id, `Archived ${row.label}`, { status: e.status }, { status: 'ARCHIVED' });
    return row;
  }

  async deleteEdition(id: string) {
    const e = await this.edition(id);
    if (e.status !== 'DRAFT') throw new ConflictException('Only draft editions can be deleted. Archive published editions instead.');
    const [{ n }] = await this.q.select({ n: count() }).from(bookEditions).where(eq(bookEditions.packageId, e.packageId));
    if (n <= 1) throw new ConflictException('A book package needs at least one edition.');
    await this.q.delete(bookEditions).where(eq(bookEditions.id, id));
    await this.audit.log('publishing.edition.delete', 'book_edition', id, `Deleted draft ${e.label}`, e);
    return { ok: true };
  }

  // =============== structure: components / units / lessons ===============
  async addComponent(editionId: string, dto: CreateComponentDto) {
    await this.editable(editionId, 'part');
    const [{ m }] = await this.q.select({ m: max(bookComponents.sort) }).from(bookComponents).where(eq(bookComponents.editionId, editionId));
    const [row] = await this.q.insert(bookComponents).values({ publisherId: this.pub, editionId, visibleTo: teacherPart(dto.type) ? 'TEACHER' : 'ALL', ...dto, sort: (m ?? -1) + 1 }).returning();
    await this.touch(editionId);
    await this.audit.log('publishing.component.create', 'book_component', row.id, `Added "${row.title}"`, undefined, row);
    return row;
  }
  private async component(id: string) {
    const [c] = await this.q.select().from(bookComponents).where(eq(bookComponents.id, id));
    if (!c) throw new NotFoundException('Component not found');
    return c;
  }
  async updateComponent(id: string, dto: UpdateComponentDto) {
    const before = await this.component(id);
    const structural = dto.pageCount !== undefined && dto.pageCount !== before.pageCount;
    const part = (dto.type && dto.type !== before.type) || (dto.partNumber !== undefined && dto.partNumber !== before.partNumber);
    await this.editable(before.editionId, structural ? 'structure' : part ? 'part' : 'text');
    const pages = dto.pageCount ?? before.pageCount;
    if (dto.firstPage !== undefined && pages && dto.firstPage > pages) throw new BadRequestException(`This PDF has only ${pages} pages`);
    const [row] = await this.q.update(bookComponents).set(dto).where(eq(bookComponents.id, id)).returning();
    await this.touch(before.editionId);
    await this.audit.log('publishing.component.update', 'book_component', id, `Updated "${row.title}"`, before, row);
    return row;
  }
  async deleteComponent(id: string) {
    const c = await this.component(id);
    await this.editable(c.editionId, 'part');
    await this.q.delete(bookComponents).where(eq(bookComponents.id, id));
    await this.touch(c.editionId);
    await this.audit.log('publishing.component.delete', 'book_component', id, `Removed "${c.title}" (with its units, lessons and resource links)`, c);
    return { ok: true };
  }

  async addUnit(componentId: string, dto: CreateUnitDto) {
    const c = await this.component(componentId);
    await this.editable(c.editionId, 'structure');
    const [agg] = await this.q.select({ m: max(bookUnits.sort), n: max(bookUnits.number) }).from(bookUnits).where(eq(bookUnits.componentId, componentId));
    const [row] = await this.q.insert(bookUnits).values({
      publisherId: this.pub, componentId, title: dto.title, description: dto.description ?? '', number: dto.number ?? (agg.n ?? 0) + 1, sort: (agg.m ?? -1) + 1,
    }).returning();
    await this.touch(c.editionId);
    await this.audit.log('publishing.unit.create', 'book_unit', row.id, `Added Unit ${row.number}: ${row.title}`, undefined, row);
    return row;
  }
  private async unit(id: string) {
    const [u] = await this.q.select({ unit: bookUnits, editionId: bookComponents.editionId }).from(bookUnits)
      .innerJoin(bookComponents, eq(bookComponents.id, bookUnits.componentId)).where(eq(bookUnits.id, id));
    if (!u) throw new NotFoundException('Unit not found');
    return u;
  }
  async updateUnit(id: string, dto: UpdateUnitDto) {
    const { unit, editionId } = await this.unit(id);
    await this.editable(editionId, dto.number !== undefined && dto.number !== unit.number ? 'structure' : 'text');
    const [row] = await this.q.update(bookUnits).set(dto).where(eq(bookUnits.id, id)).returning();
    await this.touch(editionId);
    await this.audit.log('publishing.unit.update', 'book_unit', id, `Updated Unit ${row.number}: ${row.title}`, unit, row);
    return row;
  }
  async deleteUnit(id: string) {
    const { unit, editionId } = await this.unit(id);
    await this.editable(editionId, 'structure');
    await this.q.delete(bookUnits).where(eq(bookUnits.id, id));
    await this.touch(editionId);
    await this.audit.log('publishing.unit.delete', 'book_unit', id, `Removed Unit ${unit.number}: ${unit.title}`, unit);
    return { ok: true };
  }

  async addLesson(unitId: string, dto: CreateLessonDto) {
    const { editionId } = await this.unit(unitId);
    await this.editable(editionId, 'structure');
    const [agg] = await this.q.select({ m: max(bookLessons.sort), n: max(bookLessons.number) }).from(bookLessons).where(eq(bookLessons.unitId, unitId));
    const [row] = await this.q.insert(bookLessons).values({
      publisherId: this.pub, unitId, title: dto.title, objectives: dto.objectives ?? '', pageStart: dto.pageStart ?? null, pageEnd: dto.pageEnd ?? null,
      number: dto.number ?? (agg.n ?? 0) + 1, sort: (agg.m ?? -1) + 1,
    }).returning();
    await this.touch(editionId);
    await this.audit.log('publishing.lesson.create', 'book_lesson', row.id, `Added Lesson ${row.number}: ${row.title}`, undefined, row);
    return row;
  }
  private async lesson(id: string) {
    const [l] = await this.q.select({ lesson: bookLessons, editionId: bookComponents.editionId, componentId: bookComponents.id }).from(bookLessons)
      .innerJoin(bookUnits, eq(bookUnits.id, bookLessons.unitId)).innerJoin(bookComponents, eq(bookComponents.id, bookUnits.componentId))
      .where(eq(bookLessons.id, id));
    if (!l) throw new NotFoundException('Lesson not found');
    return l;
  }
  async updateLesson(id: string, dto: UpdateLessonDto) {
    const { lesson, editionId } = await this.lesson(id);
    const structural = (['number', 'pageStart', 'pageEnd'] as const).some((k) => dto[k] !== undefined && dto[k] !== lesson[k]);
    await this.editable(editionId, structural ? 'structure' : 'text');
    const [row] = await this.q.update(bookLessons).set(dto).where(eq(bookLessons.id, id)).returning();
    await this.touch(editionId);
    await this.audit.log('publishing.lesson.update', 'book_lesson', id, `Updated Lesson ${row.number}: ${row.title}`, lesson, row);
    return row;
  }
  async deleteLesson(id: string) {
    const { lesson, editionId } = await this.lesson(id);
    await this.editable(editionId, 'structure');
    await this.q.delete(bookLessons).where(eq(bookLessons.id, id));
    await this.touch(editionId);
    await this.audit.log('publishing.lesson.delete', 'book_lesson', id, `Removed Lesson ${lesson.number}: ${lesson.title}`, lesson);
    return { ok: true };
  }

  async reorder(dto: ReorderDto) {
    const ids = [...new Set(dto.ids)];
    const tables = { component: bookComponents, unit: bookUnits, lesson: bookLessons, resource: teachingResources } as const;
    const t = tables[dto.kind];
    const parentCol = { component: bookComponents.editionId, unit: bookUnits.componentId, lesson: bookLessons.unitId, resource: teachingResources.editionId }[dto.kind];
    const rows = await this.q.select({ id: t.id, parent: parentCol }).from(t as any).where(inArray(t.id, ids));
    if (rows.length !== ids.length || new Set(rows.map((r) => r.parent)).size !== 1) throw new BadRequestException('Items must exist and share the same parent');
    const editionId = dto.kind === 'component' || dto.kind === 'resource' ? rows[0].parent
      : dto.kind === 'unit' ? (await this.component(rows[0].parent)).editionId : (await this.unit(rows[0].parent)).editionId;
    await this.editable(editionId, dto.kind === 'resource' ? 'resources' : dto.kind === 'component' ? 'part' : 'structure');
    for (const [i, id] of ids.entries()) await this.q.update(t as any).set({ sort: i }).where(eq(t.id, id));
    await this.touch(editionId);
    await this.audit.log(`publishing.${dto.kind}.reorder`, 'book_edition', editionId, `Reordered ${dto.kind}s`, undefined, { ids });
    return { ok: true };
  }

  // =============== the book's own PDF (digital reader) ===============
  /** The publisher's own page-turn sound for the flipbooks (null: the built-in sound). */
  async setFlipSound(file: UploadedTemp | null) {
    if (!file) { await this.q.execute(sql`SELECT set_flip_sound(NULL)`); await this.audit.log('publishing.flip_sound', 'publisher', this.pub, 'Page-turn sound: back to the built-in sound'); return { flipSound: null }; }
    const { asset, kind } = await this.assets.ingest(file);
    if (kind.resourceType !== 'AUDIO') throw new BadRequestException('Choose an audio file (MP3, M4A or WAV).');
    await this.q.execute(sql`SELECT set_flip_sound(${asset.id}::uuid)`);
    await this.audit.log('publishing.flip_sound', 'publisher', this.pub, `Page-turn sound: “${asset.originalName}”`);
    return { flipSound: { id: asset.id, name: asset.originalName } };
  }
  async flipSoundInfo() {
    const { rows: [r] } = await this.q.execute(sql`SELECT a.id, a.original_name AS name FROM digital_assets a WHERE a.id = flip_sound()`) as any;
    return { flipSound: r ?? null };
  }

  /** A video, audio or picture file for the elements on a book's pages (flipbook / page hotspots). */
  async addPageMedia(componentId: string, file: UploadedTemp) {
    const c = await this.component(componentId);
    const e = await this.edition(c.editionId);
    if (e.status === 'ARCHIVED') throw new ConflictException('This edition is archived.');
    const { asset, kind } = await this.assets.ingest(file);
    if (!['VIDEO', 'AUDIO', 'IMAGE'].includes(kind.resourceType)) throw new BadRequestException('Choose a video (MP4, WebM), an audio file (MP3, M4A) or a picture (JPG, PNG, GIF).');
    await this.audit.log('publishing.page_media', 'book_component', componentId, `Added ${kind.resourceType.toLowerCase()} “${asset.originalName}” for the pages of “${c.title}”`);
    return { assetId: asset.id, kind: kind.resourceType as 'VIDEO' | 'AUDIO' | 'IMAGE', name: asset.originalName, mime: asset.mimeType, size: Number(asset.sizeBytes) };
  }

  async setBookPdf(componentId: string, file: UploadedTemp) {
    try {
      const c = await this.component(componentId);
      const e = await this.edition(c.editionId);
      if (e.status === 'ARCHIVED') throw new ConflictException('This edition is archived.');
      // Replacing the PDF changes only the pages: the elements on the pages (videos, links, games…) stay where they are.
      if (!/\.pdf$/i.test(file.originalname)) throw new BadRequestException('The digital book must be a PDF file');
      const head = require('fs').readFileSync(file.path);
      // the real number of pages (modern PDFs keep their pages in compressed parts the quick count cannot see)
      let checked = false;
      let pages = (head.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length || null;
      try { const n = (await extractPdfPages(file.path, { maxPages: 1, timeoutMs: 60_000 })).numPages; if (n) { pages = n; checked = true; } } catch { /* keep the quick count */ }
      // print PDFs: cut each page to its finished size (bleed and trim marks removed)
      let trimmed = 0;
      try { trimmed = await trimPdfFile(file.path, `${file.path}.trim`); if (trimmed) { fsx.renameSync(`${file.path}.trim`, file.path); file = { ...file, size: fsx.statSync(file.path).size }; } }
      catch { fsx.rmSync(`${file.path}.trim`, { force: true }); }
      const { asset, reused } = await this.assets.ingest(file);
      await this.q.update(bookComponents).set({ bookAssetId: asset.id, pageCount: pages ?? c.pageCount, pagesChecked: checked })
        .where(eq(bookComponents.id, componentId));
      await this.touch(c.editionId);
      const { rows: [kept] } = await this.q.execute(sql`SELECT count(*)::int AS n, count(*) FILTER (WHERE page > ${pages ?? 1e9})::int AS beyond FROM page_hotspots WHERE component_id = ${componentId}`);
      await this.audit.log('publishing.component.book_pdf', 'book_component', componentId, `Attached the book PDF to "${c.title}" (${pages ?? '?'} pages${trimmed ? `, bleed and trim marks removed on ${trimmed} pages` : ''}${reused ? ', existing file reused' : ''})`);
      return { ok: true, pages, reused, trimmed, replaced: !!c.bookAssetId, elementsKept: Number((kept as any)?.n ?? 0), elementsBeyond: Number((kept as any)?.beyond ?? 0) };
    } finally {
      require('fs').promises.rm(file.path, { force: true }).catch(() => undefined);
    }
  }
  async removeBookPdf(componentId: string) {
    const c = await this.component(componentId);
    await this.editable(c.editionId, 'structure');
    await this.q.update(bookComponents).set({ bookAssetId: null }).where(eq(bookComponents.id, componentId));
    await this.audit.log('publishing.component.book_pdf_remove', 'book_component', componentId, `Removed the book PDF of "${c.title}"`);
    return { ok: true };
  }

  // =============== resources ===============
  /** Resolve the narrowest given scope and verify the whole chain belongs to this edition. */
  private async resolveScope(editionId: string, s: { componentId?: string | null; unitId?: string | null; lessonId?: string | null }) {
    if (s.lessonId) {
      const l = await this.lesson(s.lessonId);
      if (l.editionId !== editionId) throw new BadRequestException('Lesson is not part of this edition');
      return { componentId: l.componentId, unitId: l.lesson.unitId, lessonId: l.lesson.id };
    }
    if (s.unitId) {
      const u = await this.unit(s.unitId);
      if (u.editionId !== editionId) throw new BadRequestException('Unit is not part of this edition');
      return { componentId: u.unit.componentId, unitId: u.unit.id, lessonId: null };
    }
    if (s.componentId) {
      const c = await this.component(s.componentId);
      if (c.editionId !== editionId) throw new BadRequestException('Component is not part of this edition');
      return { componentId: c.id, unitId: null, lessonId: null };
    }
    return { componentId: null, unitId: null, lessonId: null };
  }

  async uploadResources(editionId: string, files: UploadedTemp[], dto: UploadResourcesDto) {
    try {
      await this.editable(editionId, 'resources');
      if (!files?.length) throw new BadRequestException('Choose at least one file');
      const scope = await this.resolveScope(editionId, dto);
      const [{ m }] = await this.q.select({ m: max(teachingResources.sort) }).from(teachingResources).where(eq(teachingResources.editionId, editionId));
      let sort = (m ?? -1) + 1;
      const created = [];
      for (const f of files) {
        const { asset, reused, kind } = await this.assets.ingest(f);
        const [row] = await this.q.insert(teachingResources).values({
          publisherId: this.pub, editionId, ...scope, assetId: asset.id,
          title: (files.length === 1 && dto.title?.trim()) || f.originalname.replace(/\.[^.]+$/, '').slice(0, 200),
          resourceType: (dto.resourceType ?? kind.resourceType) as any, audience: dto.audience ?? 'TEACHER', sort: sort++, createdBy: this.db.ctx.userId,
        }).returning();
        created.push({ ...row, reusedExistingFile: reused, scanStatus: asset.scanStatus });
        await this.audit.log('publishing.resource.add', 'teaching_resource', row.id,
          `Attached "${row.title}" (${asset.ext.toUpperCase()}, ${reused ? 'existing file reused' : 'new file'})`, undefined, { ...row, assetId: asset.id });
      }
      await this.touch(editionId);
      return created;
    } finally {
      // Any temp files not yet consumed (e.g. validation failed early) are removed.
      for (const f of files ?? []) require('fs').promises.rm(f.path, { force: true }).catch(() => undefined);
    }
  }

  private async resource(id: string) {
    const [r] = await this.q.select().from(teachingResources).where(eq(teachingResources.id, id));
    if (!r) throw new NotFoundException('Resource not found');
    return r;
  }
  async updateResource(id: string, dto: UpdateResourceDto) {
    const before = await this.resource(id);
    await this.editable(before.editionId, 'resources');
    const patch: Record<string, unknown> = {};
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.resourceType !== undefined) patch.resourceType = dto.resourceType;
    if (dto.audience !== undefined) patch.audience = dto.audience;
    if ('componentId' in dto || 'unitId' in dto || 'lessonId' in dto) Object.assign(patch, await this.resolveScope(before.editionId, dto));
    const [row] = await this.q.update(teachingResources).set(patch).where(eq(teachingResources.id, id)).returning();
    await this.audit.log('publishing.resource.update', 'teaching_resource', id, `Updated resource "${row.title}"`, before, row);
    return row;
  }
  async deleteResource(id: string) {
    const r = await this.resource(id);
    await this.editable(r.editionId, 'resources');
    await this.q.delete(teachingResources).where(eq(teachingResources.id, id));
    await this.touch(r.editionId);
    await this.audit.log('publishing.resource.remove', 'teaching_resource', id, `Removed resource "${r.title}" (file kept for other editions)`, r);
    return { ok: true };
  }
}
