import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { timezone } from '../common/region';
import { NotificationsService } from '../notifications/notifications.service';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { qc } from '../db/qualify';
import { DbService } from '../db/db.service';
import {
  assessments, bookComponents, bookEditions, bookLessons, bookPackages, bookUnits, bookmarks, digitalAssets, readerProgress, teachingResources,
} from '../db/schema';
import { AccessService } from '../lms/access.service';
import { AssetsService } from '../storage/assets.service';
import { checkUrl } from '../common/urls';
import { sees, visibleFor } from '../common/visibility';

@Injectable()
export class ReaderService {
  constructor(private readonly db: DbService, private readonly access: AccessService, private readonly assets: AssetsService, @Optional() private readonly notifications?: NotificationsService) {}
  private get q() { return this.db.q; }

  /** Everything the reader needs for one licensed edition. */
  /** Publisher team (admin, editors, sales): every book of the publisher, opened like a teacher sees it, with its resources. */
  async teamLibrary() {
    const { rows } = await this.q.execute(sql`SELECT e.id AS "editionId", e.label AS "editionLabel", e.status::text AS "editionStatus", p.id AS "packageId", p.title, p.description,
        CASE WHEN p.cover_version IS NOT NULL THEN '/api/covers/' || p.id || '?v=' || p.cover_version END AS "coverUrl", p.cover_color AS "coverColor",
        g.name AS grade, s.name AS subject, cu.name AS curriculum,
        (SELECT count(*)::int FROM teaching_resources r WHERE r.edition_id = e.id) AS resources,
        -- the parts a reader sees: those with something uploaded (a PDF, flipbook / CD, app or files)
        (SELECT coalesce(json_agg(x ORDER BY x.sort), '[]') FROM (SELECT c.id, c.title, c.type, c.sort FROM book_components c WHERE c.edition_id = e.id
          AND (c.book_asset_id IS NOT NULL OR EXISTS (SELECT 1 FROM flipbooks f WHERE f.component_id = c.id) OR EXISTS (SELECT 1 FROM teaching_resources r WHERE r.component_id = c.id)
            OR EXISTS (SELECT 1 FROM book_apps a WHERE a.component_id = c.id AND (a.asset_id IS NOT NULL OR a.android_url IS NOT NULL OR a.ios_url IS NOT NULL)))) x) AS "partList"
      FROM book_editions e JOIN book_packages p ON p.id = e.package_id JOIN grades g ON g.id = p.grade_id JOIN subjects s ON s.id = p.subject_id
        LEFT JOIN curricula cu ON cu.id = g.curriculum_id
      WHERE e.status <> 'ARCHIVED' AND p.status <> 'ARCHIVED'
      ORDER BY cu.name NULLS LAST, g.sort, s.sort, p.title, e.label`);
    return rows.map((r: any) => ({ ...r, parts: r.partList.length }));
  }

  async edition(editionId: string) {
    await this.access.assertEdition(editionId);
    const [ed] = await this.q.select({ id: bookEditions.id, label: bookEditions.label, title: bookPackages.title, coverUrl: sql<string | null>`CASE WHEN ${bookPackages.coverVersion} IS NOT NULL THEN '/api/covers/' || ${bookPackages.id} || '?v=' || ${bookPackages.coverVersion} END`, coverColor: bookPackages.coverColor, about: bookPackages.about })
      .from(bookEditions).innerJoin(bookPackages, eq(bookPackages.id, bookEditions.packageId)).where(eq(bookEditions.id, editionId));
    if (!ed) throw new NotFoundException('Book not found');
    const vis = visibleFor(this.db.ctx);
    let comps = await this.q.select({ id: bookComponents.id, visibleTo: bookComponents.visibleTo, type: bookComponents.type, title: bookComponents.title, partNumber: bookComponents.partNumber,
      pageCount: bookComponents.pageCount, indexedPages: bookComponents.indexedPages, indexStatus: bookComponents.indexStatus, hasPdf: sql<boolean>`${bookComponents.bookAssetId} IS NOT NULL`, displayMode: bookComponents.displayMode, flipLayout: bookComponents.flipLayout, readingDirection: bookComponents.readingDirection, firstPage: bookComponents.firstPage, dieLine: bookComponents.dieLine,
      flipbook: sql<string | null>`(SELECT f.kind FROM flipbooks f WHERE f.component_id = ${qc(bookComponents.id)} ORDER BY (f.unit_title IS NOT NULL), f.sort LIMIT 1)`,
      flipUnits: sql<number>`(SELECT count(*)::int FROM flipbooks f WHERE f.component_id = ${qc(bookComponents.id)})`,
      hasApp: sql<boolean>`EXISTS (SELECT 1 FROM book_apps a WHERE a.component_id = ${qc(bookComponents.id)} AND (a.asset_id IS NOT NULL OR a.android_url IS NOT NULL OR a.ios_url IS NOT NULL))` })
      .from(bookComponents).where(eq(bookComponents.editionId, editionId)).orderBy(asc(bookComponents.sort));
    const student = this.access.is('STUDENT') && !this.access.is('TEACHER');
    const resources = await this.q.select({ id: teachingResources.id, title: teachingResources.title, resourceType: teachingResources.resourceType, audience: teachingResources.audience,
      componentId: teachingResources.componentId, unitId: teachingResources.unitId, lessonId: teachingResources.lessonId, assetId: teachingResources.assetId, ext: digitalAssets.ext })
      .from(teachingResources).innerJoin(digitalAssets, eq(digitalAssets.id, teachingResources.assetId))
      .where(and(eq(teachingResources.editionId, editionId), vis ? inArray(teachingResources.audience, vis) : undefined))
      .orderBy(asc(teachingResources.sort));
    // Parts, units and lessons the publisher hid from this kind of user ("Visible to") are left out, with their resources.
    comps = comps.filter((c) => sees(vis, c.visibleTo));
    const allUnits = comps.length ? await this.q.select().from(bookUnits).where(inArray(bookUnits.componentId, comps.map((c) => c.id))).orderBy(asc(bookUnits.sort)) : [];
    const units = allUnits.filter((u) => sees(vis, u.visibleTo));
    const allLessons = units.length ? await this.q.select().from(bookLessons).where(inArray(bookLessons.unitId, units.map((u) => u.id))).orderBy(asc(bookLessons.sort)) : [];
    const lessons = allLessons.filter((l) => sees(vis, l.visibleTo));
    const unitOk = new Set(units.map((u) => u.id)); const lessonOk = new Set(lessons.map((l) => l.id));
    const compOk = new Set(comps.map((c) => c.id));
    const shown = resources.filter((r) => (!r.componentId || compOk.has(r.componentId)) && (!r.unitId || unitOk.has(r.unitId)) && (!r.lessonId || lessonOk.has(r.lessonId)));
    // Only parts the publisher actually uploaded something for are shown (pages, flipbook/CD, app, or resources).
    const withFiles = new Set(shown.map((r) => r.componentId).filter(Boolean));
    comps = comps.filter((c) => c.hasPdf || c.flipbook || c.hasApp || withFiles.has(c.id));
    const ids = comps.map((c) => c.id);
    const progress = ids.length && !this.db.ctx.staff ? await this.q.select().from(readerProgress).where(and(eq(readerProgress.userId, this.db.ctx.userId), inArray(readerProgress.componentId, ids))) : [];
    const marks = ids.length && !this.db.ctx.staff ? await this.q.select().from(bookmarks).where(and(eq(bookmarks.userId, this.db.ctx.userId), inArray(bookmarks.componentId, ids))).orderBy(asc(bookmarks.page)) : [];
    // Homework linked to this book for the current user's classes.
    const classIds = student ? await this.access.studentClassIds() : this.access.is('TEACHER') ? await this.access.teacherClassIds() : [];
    const linked = classIds.length ? await this.q.select({ id: assessments.id, title: assessments.title, kind: assessments.kind, lessonId: assessments.lessonId, unitId: assessments.unitId, dueAt: assessments.dueAt })
      .from(assessments).where(and(eq(assessments.editionId, editionId), eq(assessments.status, 'PUBLISHED'), inArray(assessments.classId, classIds))) : [];
    // Published games for this book (publisher library + this school's own).
    const { rows: games } = await this.q.execute(sql`SELECT id, title, engine, lesson_id AS "lessonId" FROM game_activities
      WHERE edition_id = ${editionId} AND ((school_id IS NULL AND published) OR school_id = ${this.db.ctx.schoolId ?? '00000000-0000-0000-0000-000000000000'}) ORDER BY title`);
    const { rows: [fs] } = await this.q.execute(sql`SELECT flip_sound() AS id`) as any;
    return {
      ...ed, about: (ed.about as any)?.show ? ed.about : null, student, games, flipSound: !!fs?.id,
      components: comps.map((c) => ({
        ...c, progress: progress.find((p) => p.componentId === c.id) ?? null, bookmarks: marks.filter((b) => b.componentId === c.id),
        units: units.filter((u) => u.componentId === c.id).map((u) => ({ id: u.id, number: u.number, title: u.title,
          lessons: lessons.filter((l) => l.unitId === u.id).map((l) => ({ id: l.id, number: l.number, title: l.title, pageStart: l.pageStart, pageEnd: l.pageEnd })) })),
      })),
      resources: shown.filter((r) => !r.componentId || ids.includes(r.componentId)), assessments: linked,
    };
  }

  private async component(id: string) {
    const [c] = await this.q.select().from(bookComponents).where(eq(bookComponents.id, id));
    if (!c) throw new NotFoundException('Book part not found');
    await this.access.assertEdition(c.editionId);
    if (!sees(visibleFor(this.db.ctx), c.visibleTo)) throw new ForbiddenException(`This part is for ${c.visibleTo === 'TEACHER' ? 'teachers' : 'students'} only`);
    return c;
  }

  /** The publisher's own page-turn sound for the flipbooks (null when the built-in sound is used). */
  async flipSoundFile() {
    const { rows: [a] } = await this.q.execute(sql`SELECT storage_key AS key, mime_type AS mime, size_bytes AS size FROM digital_assets WHERE id = flip_sound()`) as any;
    return a ? { stream: await this.assets.driver.read(a.key), mime: String(a.mime), size: Number(a.size) } : null;
  }

  // ---------- interactive page hotspots ----------
  async hotspots(componentId: string) {
    await this.component(componentId);
    const { rows } = await this.q.execute(sql`SELECT h.id, h.page, h.x, h.y, h.w, h.h, h.kind, h.title, h.body, h.url, h.game_id AS "gameId", g.title AS "gameTitle", g.engine AS "gameEngine",
        h.asset_id AS "assetId", h.inline, h.data, a.mime_type AS "mime", a.original_name AS "fileName",
        h.owner_id IS NOT NULL AS "byTeacher", COALESCE(h.owner_id = ${this.db.ctx.userId ?? null}, false) AS "mine", h.class_ids AS "classIds",
        CASE WHEN h.owner_id IS NOT NULL THEN (SELECT display_name FROM users WHERE id = h.owner_id) END AS "teacher"
      FROM page_hotspots h LEFT JOIN game_activities g ON g.id = h.game_id LEFT JOIN digital_assets a ON a.id = h.asset_id
      WHERE h.component_id = ${componentId} AND ${await this.hotspotScope()} ORDER BY h.page, h.y, h.x`);
    return rows;
  }
  /**
   * Who sees which elements: the publisher's are for everyone with the book. A teacher's own elements are seen only by
   * that teacher and by the students of the classes the teacher chose — never by other teachers, classes or schools.
   */
  private async hotspotScope() {
    if (this.db.ctx.staff) return sql`h.school_id IS NULL`;
    if (this.access.is('STUDENT')) {
      const mine = await this.access.studentClassIds();
      return sql`(h.school_id IS NULL OR (h.school_id = ${this.db.ctx.schoolId} AND h.class_ids && ${`{${(mine.length ? mine : ['00000000-0000-0000-0000-000000000000']).join(',')}}`}::uuid[]))`;
    }
    return sql`(h.school_id IS NULL OR (h.school_id = ${this.db.ctx.schoolId} AND h.owner_id = ${this.db.ctx.userId}))`;
  }
  /** Teachers: the classes an element is for — some of the teacher's own classes (at least one). */
  private async teacherClasses(ids: unknown) {
    const want = [...new Set(Array.isArray(ids) ? ids.map(String) : [])];
    if (!want.length) throw new BadRequestException('Choose the class(es) this is for');
    const mine = new Set(await this.access.teacherClassIds());
    if (want.some((id) => !mine.has(id))) throw new ForbiddenException('You can only give this to your own classes');
    return want;
  }
  private teacherMode() { return !this.db.ctx.staff && this.access.is('TEACHER'); }
  /** What a teacher may add for their classes: read aloud, audio (typed words read aloud), drawing area, tracing, note or meaning, and the page games. */
  private static TEACHER_KINDS = ['READ', 'AUDIO', 'DRAW', 'TRACE', 'NOTE', 'PUZZLE', 'MATCH', 'MEMORY'];
  /** Elements where a child does something on that page and can send it to the teacher. */
  private static WORK_KINDS = ['TRACE', 'DRAW', 'READ', 'PUZZLE', 'MATCH', 'MEMORY'];
  private static GAME_KINDS = ['PUZZLE', 'MATCH', 'MEMORY'];
  private async hotspotValues(d: { kind?: string; url?: string | null; gameId?: string | null; assetId?: string | null; x?: number; y?: number; w?: number; h?: number }, editionId: string) {
    if (d.x !== undefined && d.w !== undefined && d.x + d.w > 1.0001) throw new BadRequestException('The area goes past the right edge of the page');
    if (d.y !== undefined && d.h !== undefined && d.y + d.h > 1.0001) throw new BadRequestException('The area goes past the bottom of the page');
    // the publisher's own file: a video, audio or picture of the right kind, uploaded by this publisher
    let assetId: string | null = null;
    if (d.assetId && ['VIDEO', 'AUDIO', 'IMAGE'].includes(d.kind ?? '') && this.db.ctx.staff) {
      const { rows: [a] } = await this.q.execute(sql`SELECT mime_type AS mime FROM digital_assets WHERE id = ${d.assetId} AND publisher_id = ${this.db.ctx.publisherId}`) as any;
      const want = { VIDEO: 'video/', AUDIO: 'audio/', IMAGE: 'image/' }[d.kind as 'VIDEO' | 'AUDIO' | 'IMAGE'];
      if (!a || !String(a.mime).startsWith(want)) throw new BadRequestException(`Choose a ${d.kind === 'IMAGE' ? 'picture' : d.kind!.toLowerCase()} file for this element`);
      assetId = d.assetId;
    }
    if (d.kind === 'IMAGE' && !assetId) throw new BadRequestException('Upload a picture');
    const url = d.kind === 'VIDEO' && assetId ? null : d.kind ? checkUrl(d.kind, d.url) : undefined;
    if (d.kind === 'GAME') {
      if (!d.gameId) throw new BadRequestException('Choose a game');
      // the publisher's games for this book; a teacher may also choose the school's own games (e.g. a matching game they made)
      const { rows } = await this.q.execute(sql`SELECT 1 FROM game_activities WHERE id = ${d.gameId} AND (edition_id = ${editionId} OR edition_id IS NULL)
        AND (school_id IS NULL ${this.db.ctx.staff ? sql`` : sql`OR school_id = ${this.db.ctx.schoolId}`})`);
      if (!rows.length) throw new BadRequestException(this.db.ctx.staff ? 'Choose one of the publisher games for this book' : 'Choose a game for this book');
    }
    return { url, assetId, gameId: d.kind === 'GAME' ? d.gameId! : d.kind ? null : undefined };
  }
  /** Extra settings of an element: the writing path of a tracing area (lines drawn by the publisher, 0–1 inside the box). */
  private hotspotData(kind: string, d: any) {
    const out: Record<string, unknown> = this.kindData(kind, d);
    // a “master” element shows on every page of the part (a menu button, a “Back to contents” link…); not page work
    if (d?.everyPage && !ReaderService.WORK_KINDS.includes(kind)) out.everyPage = true;
    return out;
  }
  private kindData(kind: string, d: any): Record<string, unknown> {
    // “go to page”: an area (or button) that opens another page of the same book
    if (kind === 'GOTO') {
      const to = Math.round(Number(d?.toPage));
      if (!Number.isFinite(to) || to < 1 || to > 5000) throw new BadRequestException('Type the page number to go to');
      return { toPage: to, ...(d?.button ? { button: true } : {}), ...(typeof d?.label === 'string' && d.label.trim() ? { label: d.label.trim().slice(0, 40) } : {}) };
    }
    // video, audio and links can be shown as one clear button (“▶ Play video”, “🔊 Play sound”, “🔗 Open link”)
    if (ReaderService.GAME_KINDS.includes(kind)) return gameData(kind, d);
    if (['VIDEO', 'AUDIO', 'LINK'].includes(kind)) return d?.button ? { button: true, ...(typeof d.label === 'string' && d.label.trim() ? { label: d.label.trim().slice(0, 40) } : {}) } : {};
    if (kind !== 'TRACE' || !Array.isArray(d?.paths)) return {};
    const n = (v: unknown) => Math.round(Math.min(1, Math.max(0, Number(v) || 0)) * 10000) / 10000;
    const paths = d.paths.slice(0, 40).map((p: any) => (Array.isArray(p) ? p.slice(0, 500).map((pt: any) => [n(pt?.[0]), n(pt?.[1])]) : [])).filter((p: number[][]) => p.length >= 2);
    return paths.length ? { paths } : {};
  }

  async addHotspot(componentId: string, d: any) {
    const c = await this.component(componentId);
    if (outOfRange(c, d.page)) throw new BadRequestException('Page out of range');
    const teacher = this.teacherMode();
    if (teacher && !ReaderService.TEACHER_KINDS.includes(d.kind)) throw new BadRequestException('Teachers can add read aloud, audio, drawing area, tracing, note or meaning, puzzle, matching and memory game');
    const classIds = teacher ? await this.teacherClasses(d.classIds) : null;
    const v = await this.hotspotValues(d, c.editionId);
    if ((d.kind === 'NOTE' || (d.kind === 'AUDIO' && !v.assetId)) && !d.body?.trim()) throw new BadRequestException(d.kind === 'AUDIO' ? 'Type the words to read aloud, or upload an audio file' : 'Type the note');
    const { rows: [h] } = await this.q.execute(sql`INSERT INTO page_hotspots (publisher_id, component_id, page, x, y, w, h, kind, title, body, url, game_id, asset_id, inline, data, created_by, school_id, owner_id, class_ids)
      VALUES (${this.db.ctx.publisherId}, ${componentId}, ${d.page}, ${d.x}, ${d.y}, ${d.w}, ${d.h}, ${d.kind}, ${d.title?.trim() ?? ''}, ${d.body ?? ''}, ${v.url ?? null}, ${v.gameId ?? null}, ${v.assetId}, ${!!d.inline && ['VIDEO', 'IMAGE'].includes(d.kind)}, ${JSON.stringify(this.hotspotData(d.kind, d.data))}::jsonb, ${this.db.ctx.userId},
        ${teacher ? this.db.ctx.schoolId : null}, ${teacher ? this.db.ctx.userId : null}, ${classIds ? `{${classIds.join(',')}}` : null}::uuid[])
      RETURNING id`) as any;
    if (classIds) await this.tellStudents(classIds, c, d.page, d.kind, d.title);
    return h;
  }
  async updateHotspot(id: string, d: any) {
    const cur = await this.ownHotspot(id);
    if (cur.owner_id && !ReaderService.TEACHER_KINDS.includes(d.kind ?? cur.kind)) throw new BadRequestException('Teachers cannot add this kind of element');
    const classIds = cur.owner_id && d.classIds !== undefined ? await this.teacherClasses(d.classIds) : null;
    if (classIds) await this.q.execute(sql`UPDATE page_hotspots SET class_ids = ${`{${classIds.join(',')}}`}::uuid[] WHERE id = ${id}`);
    const m = { ...cur, ...Object.fromEntries(Object.entries(d).filter(([, x]) => x !== undefined)), gameId: d.gameId !== undefined ? d.gameId : cur.game_id, assetId: d.assetId !== undefined ? d.assetId : cur.asset_id };
    const v = await this.hotspotValues({ ...m, url: m.url }, cur.edition_id);
    if ((m.kind === 'NOTE' || (m.kind === 'AUDIO' && !v.assetId)) && !String(m.body ?? '').trim()) throw new BadRequestException(m.kind === 'AUDIO' ? 'Type the words to read aloud, or upload an audio file' : 'Type the note');
    await this.q.execute(sql`UPDATE page_hotspots SET page = ${m.page}, x = ${m.x}, y = ${m.y}, w = ${m.w}, h = ${m.h}, kind = ${m.kind}, title = ${(m.title ?? '').trim()},
      body = ${m.body ?? ''}, url = ${v.url ?? null}, game_id = ${v.gameId ?? null}, asset_id = ${v.assetId}, inline = ${!!m.inline && ['VIDEO', 'IMAGE'].includes(m.kind)},
      data = ${JSON.stringify(this.hotspotData(m.kind, d.data !== undefined ? d.data : cur.data))}::jsonb WHERE id = ${id}`);
    return { ok: true };
  }
  // ---------- work students send from book pages (tracing, drawing) ----------
  async sendWork(hotspotId: string, d: { image?: string; audioId?: string; stars?: number; result?: Record<string, unknown> }) {
    const { rows: [h] } = await this.q.execute(sql`SELECT id, component_id AS "componentId", page, kind FROM page_hotspots h WHERE id = ${hotspotId} AND ${await this.hotspotScope()}`) as any;
    if (!h || !ReaderService.WORK_KINDS.includes(h.kind)) throw new NotFoundException('Not found');
    await this.component(h.componentId);
    let image: string | null = null; let audio: string | null = null; let result: Record<string, unknown> | null = null;
    if (ReaderService.GAME_KINDS.includes(h.kind)) {
      result = gameResult(d.result);
      if (!result) throw new BadRequestException('Play the game first');
    } else if (h.kind === 'READ') {
      // the reading must be this student's own recording
      const { rows: [c] } = await this.q.execute(sql`SELECT id FROM audio_clips WHERE id = ${d.audioId ?? '00000000-0000-0000-0000-000000000000'} AND owner_id = ${this.db.ctx.userId} AND kind = 'READING'`) as any;
      if (!c) throw new BadRequestException('Record your reading first');
      audio = c.id;
    } else {
      if (!d.image || !/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(d.image) || d.image.length > 1_500_000) throw new BadRequestException('The picture could not be sent — please try again');
      image = d.image;
    }
    const { rows: [w] } = await this.q.execute(sql`INSERT INTO page_work (publisher_id, school_id, student_id, hotspot_id, component_id, page, kind, image, audio_id, stars, result)
      VALUES (${this.db.ctx.publisherId}, ${this.db.ctx.schoolId}, ${this.db.ctx.userId}, ${h.id}, ${h.componentId}, ${h.page}, ${h.kind}, ${image}, ${audio}, ${d.stars ?? null}, ${result ? JSON.stringify(result) : null}::jsonb) RETURNING id, created_at AS "createdAt"`) as any;
    return w;
  }
  /** The student's own last work on this element, with the teacher's comment, and how many times it was sent. */
  async myWork(hotspotId: string) {
    const { rows } = await this.q.execute(sql`SELECT id, stars, comment, verdict, result, audio_id AS "audioId", image IS NOT NULL AS "hasImage", created_at AS "createdAt",
        (SELECT count(*)::int FROM page_work x WHERE x.hotspot_id = w.hotspot_id AND x.student_id = w.student_id) AS tries
      FROM page_work w WHERE hotspot_id = ${hotspotId} AND student_id = ${this.db.ctx.userId} ORDER BY created_at DESC LIMIT 1`);
    return rows[0] ?? null;
  }
  /** The student's saved work on the pages of one book part: the newest try for each element (shown on the book page). */
  async myPageWork(componentId: string) {
    const { rows } = await this.q.execute(sql`SELECT DISTINCT ON (w.hotspot_id) w.id, w.hotspot_id AS "hotspotId", w.page, w.kind, w.verdict, w.stars, w.result, w.comment, w.image IS NOT NULL AS "hasImage", w.created_at AS "createdAt",
        (SELECT count(*)::int FROM page_work x WHERE x.hotspot_id = w.hotspot_id AND x.student_id = w.student_id) AS tries
      FROM page_work w WHERE w.component_id = ${componentId} AND w.student_id = ${this.db.ctx.userId} AND w.hotspot_id IS NOT NULL ORDER BY w.hotspot_id, w.created_at DESC`);
    return rows;
  }
  /** Everything the student has sent from their books, newest first, with each try (for "My book work"). */
  async myWorkAll() {
    const { rows } = await this.q.execute(sql`SELECT w.id, w.hotspot_id AS "hotspotId", w.kind, w.page, w.stars, w.comment, w.verdict, w.result, w.audio_id AS "audioId", w.image IS NOT NULL AS "hasImage", w.created_at AS "createdAt",
        (SELECT count(*)::int FROM page_work x WHERE x.hotspot_id = w.hotspot_id AND x.student_id = w.student_id AND x.created_at <= w.created_at) AS try,
        c.title AS part, c.id AS "componentId", e.id AS "editionId", b.title AS book, h.title AS element
      FROM page_work w LEFT JOIN book_components c ON c.id = w.component_id LEFT JOIN book_editions e ON e.id = c.edition_id
      LEFT JOIN book_packages b ON b.id = e.package_id LEFT JOIN page_hotspots h ON h.id = w.hotspot_id
      WHERE w.student_id = ${this.db.ctx.userId} ORDER BY w.created_at DESC LIMIT 500`);
    return rows;
  }
  /** The picture of one of the student's own pieces of work. */
  async myWorkImage(id: string) {
    const { rows: [w] } = await this.q.execute(sql`SELECT image FROM page_work WHERE id = ${id} AND student_id = ${this.db.ctx.userId}`) as any;
    if (!w?.image) throw new NotFoundException('Not found');
    const m = /^data:(image\/(?:jpeg|png));base64,(.*)$/.exec(w.image)!;
    return { mime: m[1], bytes: Buffer.from(m[2], 'base64') };
  }
  private async workScope(classId?: string) {
    if (classId) { await this.access.assertTeaches(classId); return sql`w.student_id IN (SELECT student_id FROM enrolments WHERE class_id = ${classId})`; }
    if (this.access.is('SCHOOL_ADMIN')) return sql`true`;
    const mine = await this.access.teacherClassIds();
    return sql`w.student_id IN (SELECT student_id FROM enrolments WHERE class_id = ANY(${`{${(mine.length ? mine : ['00000000-0000-0000-0000-000000000000']).join(',')}}`}::uuid[]))`;
  }
  /** Book work sent by students of the teacher's classes (newest first). */
  async workList(classId?: string) {
    const { rows } = await this.q.execute(sql`SELECT w.id, w.kind, w.page, w.stars, w.comment, w.verdict, w.result, w.audio_id AS "audioId", w.image IS NOT NULL AS "hasImage", w.seen_at AS "seenAt", w.created_at AS "createdAt", u.display_name AS student,
        (SELECT count(*)::int FROM page_work x WHERE x.hotspot_id = w.hotspot_id AND x.student_id = w.student_id AND x.created_at <= w.created_at) AS try,
        c.title AS part, b.title AS book, h.title AS element
      FROM page_work w JOIN users u ON u.id = w.student_id LEFT JOIN book_components c ON c.id = w.component_id LEFT JOIN book_editions e ON e.id = c.edition_id
      LEFT JOIN book_packages b ON b.id = e.package_id LEFT JOIN page_hotspots h ON h.id = w.hotspot_id
      WHERE ${await this.workScope(classId)} ORDER BY w.created_at DESC LIMIT 300`);
    return rows;
  }
  /** My classes for Book work, each with how many children sent their book work and homework. */
  async workClasses() {
    const admin = this.access.is('SCHOOL_ADMIN');
    const mine = admin ? [] : await this.access.teacherClassIds();
    if (!admin && !mine.length) return [];
    const { rows } = await this.q.execute(sql`WITH c AS (SELECT c.id, c.name, c.section FROM classes c WHERE NOT c.archived
        AND ${admin ? sql`c.school_id = ${this.db.ctx.schoolId}` : sql`c.id = ANY(${`{${mine.join(',')}}`}::uuid[])`}),
      kids AS (SELECT e.class_id, e.student_id FROM enrolments e JOIN users u ON u.id = e.student_id AND u.status = 'ACTIVE' WHERE e.class_id IN (SELECT id FROM c)),
      tasks AS (${this.classTasks(sql`(SELECT id FROM c)`)})
      SELECT c.id, c.name, c.section,
        (SELECT count(*)::int FROM kids WHERE kids.class_id = c.id) AS children,
        (SELECT count(*)::int FROM tasks t WHERE t.class_id = c.id) AS tasks,
        (SELECT count(*)::int FROM tasks t JOIN kids k ON k.class_id = t.class_id WHERE t.class_id = c.id AND ${this.sentBy(sql`t`, sql`k.student_id`)}) AS sent,
        (SELECT count(*)::int FROM page_work w JOIN kids k ON k.student_id = w.student_id AND k.class_id = c.id WHERE w.seen_at IS NULL) AS "new"
      FROM c ORDER BY c.name, c.section`);
    return rows;
  }
  /** The book tasks (teacher's work and games on book pages, and publisher tasks children of the class used) and the homework of classes. */
  private classTasks(classIds: ReturnType<typeof sql>) {
    const kinds = sql.raw(`'${ReaderService.WORK_KINDS.join("','")}'`);
    return sql`SELECT 'BOOK' AS type, h.id, cl.id AS class_id, h.kind, h.title, h.page, h.component_id, h.created_at, NULL::timestamptz AS due_at
        FROM page_hotspots h JOIN classes cl ON cl.id IN ${classIds}
        WHERE h.kind IN (${kinds}) AND ((h.school_id = cl.school_id AND (h.class_ids IS NULL OR cl.id = ANY(h.class_ids)))
          OR (h.school_id IS NULL AND EXISTS (SELECT 1 FROM page_work w JOIN enrolments e ON e.student_id = w.student_id AND e.class_id = cl.id WHERE w.hotspot_id = h.id)))
      UNION ALL
      SELECT 'HOMEWORK', a.id, a.class_id, a.kind::text, a.title, a.book_page, a.book_component_id, coalesce(a.published_at, a.created_at), a.due_at
        FROM assessments a WHERE a.class_id IN ${classIds} AND a.kind = 'HOMEWORK' AND a.status <> 'DRAFT'`;
  }
  private sentBy(t: ReturnType<typeof sql>, student: ReturnType<typeof sql>) {
    return sql`(CASE WHEN ${t}.type = 'BOOK' THEN EXISTS (SELECT 1 FROM page_work w WHERE w.hotspot_id = ${t}.id AND w.student_id = ${student})
      ELSE EXISTS (SELECT 1 FROM submissions sb WHERE sb.assessment_id = ${t}.id AND sb.student_id = ${student}) END)`;
  }
  /** One class: every child and every task — who sent it (with stars, "well done" or "do it again") and who did not yet. */
  async workClass(classId: string, date?: string) {
    const cl = await this.access.assertTeaches(classId);
    const tz = timezone();
    const day = sql`(t.created_at AT TIME ZONE ${tz})::date`;
    // the days on which work was given, newest first, for the date filter
    const dates = (await this.q.execute(sql`SELECT to_char(${day}, 'YYYY-MM-DD') AS date, count(*)::int AS tasks
      FROM (${this.classTasks(sql`(${classId}::uuid)`)}) t GROUP BY 1 ORDER BY 1 DESC LIMIT 60`)).rows as any[];
    const students = (await this.q.execute(sql`SELECT u.id, u.display_name AS name, u.avatar FROM enrolments e JOIN users u ON u.id = e.student_id
      WHERE e.class_id = ${classId} AND u.status = 'ACTIVE' ORDER BY u.display_name`)).rows as any[];
    const tasks = (await this.q.execute(sql`SELECT t.type, t.id, t.kind, t.title, t.page, t.created_at AS "createdAt", t.due_at AS "dueAt", b.title AS book
      FROM (${this.classTasks(sql`(${classId}::uuid)`)}) t LEFT JOIN book_components c ON c.id = t.component_id LEFT JOIN book_editions e ON e.id = c.edition_id
      LEFT JOIN book_packages b ON b.id = e.package_id ${date ? sql`WHERE ${day} = ${date}::date` : sql``} ORDER BY t.created_at DESC LIMIT 60`)).rows as any[];
    const ids = (type: string) => `{${tasks.filter((t) => t.type === type).map((t) => t.id).join(',')}}`;
    const kids = `{${students.map((k) => k.id).join(',')}}`;
    // the newest try of each child for each book task, and the newest homework attempt
    const works = (await this.q.execute(sql`SELECT DISTINCT ON (w.hotspot_id, w.student_id) w.id, w.hotspot_id AS "taskId", w.student_id AS "studentId", w.kind, w.page, w.stars, w.comment, w.verdict, w.result,
        w.audio_id AS "audioId", w.image IS NOT NULL AS "hasImage", w.seen_at AS "seenAt", w.created_at AS "createdAt", u.display_name AS student,
        (SELECT count(*)::int FROM page_work x WHERE x.hotspot_id = w.hotspot_id AND x.student_id = w.student_id) AS try,
        c.title AS part, b.title AS book, h.title AS element
      FROM page_work w JOIN users u ON u.id = w.student_id LEFT JOIN book_components c ON c.id = w.component_id LEFT JOIN book_editions e ON e.id = c.edition_id
      LEFT JOIN book_packages b ON b.id = e.package_id LEFT JOIN page_hotspots h ON h.id = w.hotspot_id
      WHERE w.hotspot_id = ANY(${ids('BOOK')}::uuid[]) AND w.student_id = ANY(${kids}::uuid[]) ORDER BY w.hotspot_id, w.student_id, w.created_at DESC`)).rows as any[];
    const subs = (await this.q.execute(sql`SELECT DISTINCT ON (s.assessment_id, s.student_id) s.id, s.assessment_id AS "taskId", s.student_id AS "studentId", s.status, s.score, s.max_score AS "maxScore",
        s.late, s.created_at AS "createdAt" FROM submissions s
      WHERE s.assessment_id = ANY(${ids('HOMEWORK')}::uuid[]) AND s.student_id = ANY(${kids}::uuid[]) ORDER BY s.assessment_id, s.student_id, s.attempt DESC, s.created_at DESC`)).rows as any[];
    return { class: { id: cl.id, name: cl.name, section: cl.section }, date: date ?? null, dates, students, tasks, works, homework: subs };
  }
  private async workFor(id: string) {
    const { rows: [w] } = await this.q.execute(sql`SELECT w.* FROM page_work w WHERE w.id = ${id} AND ${await this.workScope()}`) as any;
    if (!w) throw new NotFoundException('Not found');
    return w;
  }
  async workImage(id: string) {
    const w = await this.workFor(id);
    if (!w.seen_at) await this.q.execute(sql`UPDATE page_work SET seen_at = now() WHERE id = ${id}`);
    if (!w.image) throw new NotFoundException('This work has no picture');
    const m = /^data:(image\/(?:jpeg|png));base64,(.*)$/.exec(w.image)!;
    return { mime: m[1], bytes: Buffer.from(m[2], 'base64') };
  }
  async commentWork(id: string, d: { comment?: string; stars?: number; verdict?: 'OK' | 'REDO' }) {
    await this.workFor(id);
    await this.q.execute(sql`UPDATE page_work SET comment = coalesce(${d.comment?.trim().slice(0, 500) ?? null}, comment), stars = coalesce(${d.stars ?? null}, stars), verdict = coalesce(${d.verdict ?? null}, verdict), commented_by = ${this.db.ctx.userId}, seen_at = coalesce(seen_at, now()) WHERE id = ${id}`);
    return { ok: true };
  }

  /** An element the current user may change: publisher staff their publisher's; a teacher only their own. */
  private async ownHotspot(id: string) {
    const { rows: [cur] } = await this.q.execute(sql`SELECT h.*, c.edition_id FROM page_hotspots h JOIN book_components c ON c.id = h.component_id WHERE h.id = ${id}`) as any;
    if (!cur) throw new NotFoundException('Hotspot not found');
    if (this.db.ctx.staff ? cur.school_id : cur.owner_id !== this.db.ctx.userId) throw new ForbiddenException('Only the person who added this element can change it');
    return cur;
  }
  /** Students of the chosen classes hear about the new task on the page. */
  private async tellStudents(classIds: string[], c: { id: string; editionId: string; title: string }, page: number, kind: string, title?: string) {
    if (!this.notifications) return;
    const { rows } = await this.q.execute(sql`SELECT DISTINCT student_id AS id FROM enrolments WHERE class_id = ANY(${`{${classIds.join(',')}}`}::uuid[])`) as any;
    const what: Record<string, string> = { PUZZLE: '🧩 Puzzle', MATCH: '↔️ Matching', MEMORY: '🃏 Memory game', READ: '🎤 Read aloud', DRAW: '🖍️ Colour', TRACE: '✏️ Trace', GAME: '🎮 Play', AUDIO: '🔊 Listen', NOTE: '📝 A note', VIDEO: '🎬 Watch', LINK: '🔗 Open' };
    await this.notifications.notify(rows, { kind: 'BOOK_TASK', title: `${what[kind] ?? '⭐ New task'} — page ${page} of ${c.title}`.slice(0, 200), body: title?.trim() || 'Your teacher added a task on your book page.',
      link: `/read/${c.editionId}?component=${c.id}&page=${page}` }).catch(() => undefined);
  }

  async removeHotspot(id: string) {
    await this.ownHotspot(id);
    const { rows } = await this.q.execute(sql`DELETE FROM page_hotspots WHERE id = ${id} RETURNING id`);
    if (!rows.length) throw new NotFoundException('Hotspot not found');
    return { ok: true };
  }

  async pdfLink(componentId: string) {
    const c = await this.component(componentId);
    if (!c.bookAssetId) throw new NotFoundException('The digital pages for this part have not been uploaded yet');
    return this.assets.link(c.bookAssetId, false);
  }

  async saveProgress(componentId: string, page: number) {
    const c = await this.component(componentId);
    if (outOfRange(c, page)) throw new BadRequestException('Page out of range');
    const ctx = this.db.ctx;
    await this.q.insert(readerProgress).values({ publisherId: ctx.publisherId, schoolId: ctx.schoolId!, userId: ctx.userId, componentId, lastPage: page, maxPage: page })
      .onConflictDoUpdate({ target: [readerProgress.userId, readerProgress.componentId],
        set: { lastPage: page, maxPage: sql`greatest(${readerProgress.maxPage}, ${page})`, updatedAt: new Date() } });
    return { ok: true };
  }

  async addBookmark(componentId: string, page: number, note: string) {
    await this.component(componentId);
    const ctx = this.db.ctx;
    const [b] = await this.q.insert(bookmarks).values({ publisherId: ctx.publisherId, schoolId: ctx.schoolId!, userId: ctx.userId, componentId, page, note })
      .onConflictDoUpdate({ target: [bookmarks.userId, bookmarks.componentId, bookmarks.page], set: { note } }).returning();
    return b;
  }
  async removeBookmark(id: string) {
    await this.q.delete(bookmarks).where(and(eq(bookmarks.id, id), eq(bookmarks.userId, this.db.ctx.userId)));
    return { ok: true };
  }
}

/** A page beyond the part's pages. */
function outOfRange(c: { pageCount: number | null; bookAssetId: string | null; pagesChecked: boolean }, page: number) {
  if (!Number.isInteger(page) || page < 1 || page > 5000) return true;
  // a PDF whose pages were not counted yet: the stored number may be an old typed one, so it is not trusted
  if (c.bookAssetId && !c.pagesChecked) return false;
  return !!c.pageCount && page > c.pageCount;
}

// ---------- book-page games: puzzle, matching, memory ----------
const PUZZLE_SHAPES = ['SQUARE', 'JIGSAW', 'TRIANGLE', 'STRIP', 'ROUND'];
const frac = (v: unknown) => Math.round(Math.min(1, Math.max(0, Number(v) || 0)) * 10000) / 10000;
/** One card of a matching or memory game: a few words (an emoji is fine) and/or a picture cut from the book page (a box, 0–1). */
function gameCard(c: any): { t?: string; p?: { x: number; y: number; w: number; h: number } } | null {
  const t = typeof c?.t === 'string' ? c.t.trim().slice(0, 60) : '';
  let p: { x: number; y: number; w: number; h: number } | undefined;
  if (c?.p && typeof c.p === 'object') {
    const x = frac(c.p.x), y = frac(c.p.y); const w = Math.min(frac(c.p.w), 1 - x), h = Math.min(frac(c.p.h), 1 - y);
    if (w >= 0.01 && h >= 0.01) p = { x, y, w, h };
  }
  return t || p ? { ...(t ? { t } : {}), ...(p ? { p } : {}) } : null;
}
function gameData(kind: string, d: any): Record<string, unknown> {
  if (kind === 'PUZZLE') {
    return { shape: PUZZLE_SHAPES.includes(d?.shape) ? d.shape : 'SQUARE', level: Math.min(4, Math.max(1, Math.round(Number(d?.level) || 2))), hint: d?.hint !== false };
  }
  const raw = Array.isArray(d?.pairs) ? d.pairs.slice(0, 12) : [];
  const pairs = raw.map((x: any) => ({ a: gameCard(x?.a), b: gameCard(x?.b) }))
    .filter((x: any) => x.a && (x.b || kind === 'MEMORY'))
    .map((x: any) => (x.b ? x : { a: x.a }));
  if (pairs.length < 2) throw new BadRequestException(kind === 'MATCH' ? 'Write at least 2 pairs (left and right side)' : 'Add at least 2 cards');
  if (kind === 'MEMORY') return { pairs };
  const extras = (Array.isArray(d?.extras) ? d.extras : []).map((e: unknown) => String(e ?? '').trim().slice(0, 60)).filter(Boolean).slice(0, 6);
  return { pairs, ...(extras.length ? { extras } : {}) };
}
/** What a child sends from a game: only small whole numbers and whether it was finished. */
function gameResult(r: any): Record<string, unknown> | null {
  if (!r || typeof r !== 'object') return null;
  const out: Record<string, unknown> = { done: !!r.done };
  for (const k of ['placed', 'pieces', 'right', 'total', 'tries', 'moves', 'pairs', 'wrong', 'seconds']) {
    const n = Math.round(Number(r[k]));
    if (Number.isFinite(n) && n >= 0) out[k] = Math.min(n, 100000);
  }
  return Object.keys(out).length > 1 ? out : null;
}

