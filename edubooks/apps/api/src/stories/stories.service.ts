import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as fs from 'fs';
import { sql, SQL } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { AccessService } from '../lms/access.service';
import { AssetsService, UploadedTemp } from '../storage/assets.service';
import { shrinkCover } from '../covers/covers.controller';
import { extOf, FILE_TYPES } from '../storage/file-types';
import * as path from 'path';
import { randomBytes } from 'crypto';
import { appTmp } from '../common/tmp';
import { safeUnzip } from '../flipbook/safe-unzip';
import { findStories, isPack, packPlan, PackPlan, Section, SECTIONS, storyPages } from './story-import';
import { FlipbookService, FLIP_MIME } from '../flipbook/flipbook.service';

export interface StoryInput {
  title?: string; summary?: string; language?: string; level?: string; tags?: string[]; emoji?: string; color?: string;
  minutes?: number | null; published?: boolean; inShop?: boolean; price?: number | null;
}
export interface AccessInput { allSchools: boolean; gradeIds: string[]; schools: { schoolId: string; gradeIds: string[] }[] }

/** The kinds of file a story itself can be (the extra resources can be any file the platform allows). */
export const MAIN_EXTS = ['mp4', 'webm', 'swf', 'pdf', 'pptx', 'ppsx', 'mp3', 'm4a', 'html', 'htm', 'app'];

/** "The_Tempest-Pack.zip" → "The Tempest Pack" */
const prettyName = (zipName: string) => (zipName.replace(/\.zip$/i, '').replace(/\.app$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Story').slice(0, 160).padEnd(2, ' ');
const uniq = (a?: string[]) => [...new Set((a ?? []).filter(Boolean))];
const arr = (ids: string[]) => sql`ARRAY[${sql.join(ids.length ? ids.map((i) => sql`${i}::uuid`) : [sql`NULL::uuid`], sql`, `)}]::uuid[]`;
const uuidArr = (ids: string[]) => (ids.length ? arr(ids) : sql`'{}'::uuid[]`);

@Injectable()
export class StoriesService {
  constructor(private readonly db: DbService, private readonly audit: AuditService, private readonly assets: AssetsService, private readonly access: AccessService,
    private readonly flip: FlipbookService) {}
  private get q() { return this.db.q; }
  private get ctx() { return this.db.ctx; }
  private rows<T = any>(s: SQL) { return this.q.execute(s).then((r) => r.rows as T[]); }
  private is(role: string) { return this.ctx.roles.includes(role); }
  private sid() { if (!this.ctx.schoolId) throw new ForbiddenException('This is for school accounts'); return this.ctx.schoolId; }

  // ---------- who may see what (SQL pieces; `s` is the stories row) ----------
  /** The story is published and given to this school. */
  private offered(sid: string) {
    return sql`s.published AND (s.all_schools OR EXISTS (SELECT 1 FROM story_access a WHERE a.story_id = s.id AND a.school_id = ${sid}))`;
  }
  /** The grades this school may use the story for (empty = every grade). */
  private allowed(sid: string) {
    return sql`COALESCE(NULLIF((SELECT a.grade_ids FROM story_access a WHERE a.story_id = s.id AND a.school_id = ${sid}), '{}'::uuid[]), s.grade_ids)`;
  }
  /** The story is turned on (or assigned) for a class (its id and grade id as SQL). */
  private onForClass(sid: string, clsId: SQL, gradeId: SQL) {
    return sql`(${this.offered(sid)}) AND (
      EXISTS (SELECT 1 FROM school_stories ss WHERE ss.story_id = s.id AND ss.school_id = ${sid} AND ss.grade_id = ${gradeId}
        AND (cardinality(ss.class_ids) = 0 OR ${clsId} = ANY(ss.class_ids))
        AND (cardinality(${this.allowed(sid)}) = 0 OR ss.grade_id = ANY(${this.allowed(sid)})))
      OR EXISTS (SELECT 1 FROM story_assignments sa WHERE sa.story_id = s.id AND sa.class_id = ${clsId}))`;
  }
  /** The stories the signed-in school user can open: admins every story given to the school; teachers and students those turned on for their classes. */
  async visibleIds(): Promise<string[]> {
    const c = this.ctx;
    if (c.staff) return (await this.rows<{ id: string }>(sql`SELECT id FROM stories`)).map((r) => r.id);
    if (!c.schoolId) return [];
    if (this.is('SCHOOL_ADMIN')) return (await this.rows<{ id: string }>(sql`SELECT s.id FROM stories s WHERE ${this.offered(c.schoolId)}`)).map((r) => r.id);
    const classIds = [...(this.is('TEACHER') ? await this.access.teacherClassIds() : []), ...(this.is('STUDENT') ? await this.access.studentClassIds() : [])];
    return this.idsFor(c.schoolId, classIds, this.is('STUDENT') ? c.userId : null);
  }
  /** The stories a student (of this school) can open: those on for their classes, and their own story licences (bought, or given by the school). */
  async studentIds(studentId: string) {
    return this.idsFor(this.sid(), await this.access.studentClassIds(studentId), studentId);
  }
  private async idsFor(sid: string, classIds: string[], studentId: string | null) {
    const out = new Set<string>();
    if (classIds.length) for (const r of await this.rows<{ id: string }>(sql`SELECT DISTINCT s.id FROM stories s, classes cl
      WHERE cl.id = ANY(${uuidArr(classIds)}) AND NOT cl.archived AND ${this.onForClass(sid, sql`cl.id`, sql`cl.grade_id`)}`)) out.add(r.id);
    if (studentId) for (const r of await this.rows<{ id: string }>(sql`SELECT g.story_id AS id FROM story_grants g JOIN stories s ON s.id = g.story_id
      WHERE g.student_id = ${studentId} AND s.published`)) out.add(r.id);
    return [...out];
  }
  /** For the file links: the file belongs to a story this user can open (students: not the teachers-only files). */
  async canAccessAsset(assetId: string) {
    const ids = await this.visibleIds(); if (!ids.length) return false;
    const teacherSide = this.ctx.staff || this.is('SCHOOL_ADMIN') || this.is('TEACHER');
    const r = await this.rows<{ storyId: string; level: number | null }>(sql`SELECT r.story_id AS "storyId", r.level FROM story_resources r WHERE r.asset_id = ${assetId} AND r.story_id = ANY(${uuidArr(ids)})
      ${teacherSide ? sql`` : sql`AND r.audience = 'ALL' AND r.section <> 'HIDDEN'`}
      UNION ALL SELECT s.id, NULL FROM stories s WHERE s.cover_asset_id = ${assetId} AND s.id = ANY(${uuidArr(ids)})`);
    if (teacherSide || r.some((x) => x.level == null)) return r.length > 0;
    // only in a level of a pack: that level must be open for the student
    for (const x of r) if ((await this.levelStates(x.storyId)).some((l) => l.n === x.level && l.open)) return true;
    return false;
  }

  private card() {
    return sql`s.id, s.title, s.summary, s.language, s.level, s.tags, s.emoji, s.color, s.minutes, s.published, s.in_shop AS "inShop", s.price_cents AS "priceCents", s.all_schools AS "allSchools", s.grade_ids AS "gradeIds",
      CASE WHEN s.cover_asset_id IS NOT NULL THEN '/api/stories/' || s.id || '/cover?v=' || left(s.cover_asset_id::text, 8) END AS "coverUrl",
      (SELECT count(*)::int FROM story_resources r WHERE r.story_id = s.id AND r.section <> 'HIDDEN' AND NOT r.is_main) AS resources,
      CASE WHEN EXISTS (SELECT 1 FROM story_levels l WHERE l.story_id = s.id) THEN 'pack' ELSE
      (SELECT COALESCE(a.ext, CASE WHEN r.package_id IS NOT NULL THEN 'app' END) FROM story_resources r LEFT JOIN digital_assets a ON a.id = r.asset_id WHERE r.story_id = s.id AND r.is_main) END AS "mainExt"`;
  }

  // ===================== publisher library =====================
  async options() {
    const schools = await this.rows(sql`SELECT id, name, code, is_demo AS "isDemo" FROM schools WHERE status = 'ACTIVE' ORDER BY is_demo, name`);
    return { schools, grades: await this.grades() };
  }
  grades() {
    return this.rows(sql`SELECT g.id, g.name, g.stage, coalesce(c.name, '') AS curriculum FROM grades g LEFT JOIN curricula c ON c.id = g.curriculum_id ORDER BY c.name NULLS LAST, g.sort, g.name`);
  }
  list() {
    return this.rows(sql`SELECT ${this.card()}, s.updated_at AS "updatedAt",
      (SELECT count(*)::int FROM story_access a WHERE a.story_id = s.id) AS schools,
      (SELECT count(DISTINCT ss.school_id)::int FROM school_stories ss WHERE ss.story_id = s.id) AS "usedBy"
      FROM stories s ORDER BY s.updated_at DESC LIMIT 1000`);
  }
  private async story(id: string) {
    const [s] = await this.rows(sql`SELECT ${this.card()}, s.cover_asset_id AS "coverAssetId" FROM stories s WHERE s.id = ${id}`);
    if (!s) throw new NotFoundException('Story not found');
    return s;
  }
  private resources(id: string, studentSide = false) {
    return this.rows(sql`SELECT r.id, r.title, r.is_main AS "isMain", r.audience, r.sort, r.asset_id AS "assetId", r.game_id AS "gameId", r.package_id AS "packageId",
        r.path, r.section, r.level,
        COALESCE(a.ext, CASE WHEN r.path IS NOT NULL THEN lower(substring(r.path from '\.([A-Za-z0-9]+)$')) WHEN r.package_id IS NOT NULL THEN 'app' END) AS ext, COALESCE(a.size_bytes, f.total_bytes)::bigint AS size,
        COALESCE(a.original_name, f.original_name) AS "fileName", f.file_count AS "fileCount", g.title AS "gameTitle", g.engine AS "gameEngine"
      FROM story_resources r LEFT JOIN digital_assets a ON a.id = r.asset_id LEFT JOIN game_activities g ON g.id = r.game_id LEFT JOIN flipbooks f ON f.id = r.package_id
      WHERE r.story_id = ${id} ${studentSide ? sql`AND r.audience = 'ALL'` : sql``} ORDER BY r.is_main DESC, r.sort, r.created_at`);
  }
  async get(id: string) {
    const s = await this.story(id);
    const access = await this.rows(sql`SELECT a.school_id AS "schoolId", sc.name, a.grade_ids AS "gradeIds" FROM story_access a JOIN schools sc ON sc.id = a.school_id WHERE a.story_id = ${id} ORDER BY sc.name`);
    const usedBy = await this.rows(sql`SELECT sc.name AS school, g.name AS grade, cardinality(ss.class_ids)::int AS classes FROM school_stories ss JOIN schools sc ON sc.id = ss.school_id JOIN grades g ON g.id = ss.grade_id WHERE ss.story_id = ${id} ORDER BY sc.name, g.sort`);
    const levels = await this.rows(sql`SELECT n, title FROM story_levels WHERE story_id = ${id} ORDER BY n`);
    return { ...s, pack: levels.length > 0, levels, resourcesList: await this.resources(id), access, usedBy };
  }
  private clean(d: StoryInput) {
    const p: Record<string, SQL> = {};
    if (d.title !== undefined) { const t = d.title.trim(); if (t.length < 2) throw new BadRequestException('Give the story a title'); p.title = sql`${t}`; }
    if (d.summary !== undefined) p.summary = sql`${d.summary.trim()}`;
    if (d.language !== undefined) p.language = sql`${d.language.trim() || 'English'}`;
    if (d.level !== undefined) p.level = sql`${d.level.trim()}`;
    if (d.tags !== undefined) p.tags = sql`${`{${uniq(d.tags.map((t) => t.trim().replace(/[{}",\\]/g, ''))).slice(0, 12).map((t) => `"${t}"`).join(',')}}`}::text[]`;
    if (d.emoji !== undefined) p.emoji = sql`${d.emoji.trim() || '📖'}`;
    if (d.color !== undefined) p.color = sql`${d.color}`;
    if (d.minutes !== undefined) p.minutes = sql`${d.minutes}`;
    if (d.published !== undefined) p.published = sql`${d.published}`;
    if (d.inShop !== undefined) p.in_shop = sql`${d.inShop}`;
    if (d.price !== undefined) p.price_cents = sql`${d.price == null ? null : Math.round(d.price * 100)}`;
    return p;
  }
  async create(d: StoryInput) {
    if (!d.title?.trim()) throw new BadRequestException('Give the story a title');
    const p = this.clean(d);
    const cols = Object.keys(p);
    const names: Record<string, string> = { title: 'title', summary: 'summary', language: 'language', level: 'level', tags: 'tags', emoji: 'emoji', color: 'color', minutes: 'minutes', published: 'published', in_shop: 'in_shop', price_cents: 'price_cents' };
    const [s] = await this.rows<{ id: string; title: string }>(sql`INSERT INTO stories (publisher_id, created_by, ${sql.raw(cols.map((c) => names[c]).join(', '))})
      VALUES (${this.ctx.publisherId}, ${this.ctx.userId}, ${sql.join(cols.map((c) => p[c]), sql`, `)}) RETURNING id, title`);
    await this.audit.log('stories.create', 'story', s.id, `Created the story “${s.title}”`);
    return this.get(s.id);
  }
  async update(id: string, d: StoryInput) {
    await this.story(id);
    const p = this.clean(d);
    if (d.published) {
      const [m] = await this.rows(sql`SELECT 1 FROM story_resources WHERE story_id = ${id} AND is_main`);
      if (!m) throw new BadRequestException('Add the story file first (the video, flipbook or SWF), then publish.');
    }
    if (Object.keys(p).length) await this.q.execute(sql`UPDATE stories SET ${sql.join(Object.entries(p).map(([k, v]) => sql`${sql.raw(k)} = ${v}`), sql`, `)}, updated_at = now() WHERE id = ${id}`);
    if (d.published !== undefined) await this.audit.log(d.published ? 'stories.publish' : 'stories.unpublish', 'story', id, `${d.published ? 'Published' : 'Unpublished'} a story`);
    return this.get(id);
  }
  async remove(id: string) {
    const s = await this.story(id);
    const files = await this.packagesOf([id]);
    await this.q.execute(sql`DELETE FROM stories WHERE id = ${id}`);
    this.flip.dropFiles(files);
    await this.audit.log('stories.delete', 'story', id, `Deleted the story “${s.title}”`);
    return { ok: true };
  }

  /** Several stories at once (for example drafts from a zip imported twice). */
  async removeMany(ids: string[]) {
    const list = [...new Set(ids)];
    const files = await this.packagesOf(list);
    const gone = await this.rows(sql`DELETE FROM stories WHERE id = ANY(${uuidArr(list)}) RETURNING id, title`);
    this.flip.dropFiles(files);
    if (gone.length) await this.audit.log('stories.delete', 'story', gone[0].id, `Deleted ${gone.length} stories: ${gone.slice(0, 10).map((g: any) => `“${g.title}”`).join(', ')}${gone.length > 10 ? ' …' : ''}`);
    return { deleted: gone.length };
  }

  /** The stored files of the app / CD packages of these stories (removed once the stories are gone). */
  private async packagesOf(storyIds: string[]) {
    const ids = (await this.rows<{ id: string }>(sql`SELECT id FROM flipbooks WHERE story_id = ANY(${uuidArr(storyIds)})`)).map((r) => r.id);
    return this.flip.packageFiles(ids);
  }

  /**
   * Opening a story that is an app / CD package: the signed address of its first page and of every page in order.
   * Checked like the story's other files (students: not the teachers-only ones).
   */
  async packageLink(rid: string) {
    const [r] = await this.rows(sql`SELECT story_id AS "storyId", package_id AS "packageId", audience FROM story_resources WHERE id = ${rid}`);
    if (!r?.packageId) throw new NotFoundException('Not found');
    if (!this.ctx.staff) {
      if (!(await this.visibleIds()).includes(r.storyId)) throw new NotFoundException('Not found');
      const studentSide = !this.is('SCHOOL_ADMIN') && !this.is('TEACHER');
      if (studentSide && r.audience !== 'ALL') throw new ForbiddenException('This file is for teachers');
    }
    const l = await this.flip.packageLink(r.packageId);
    const pages = storyPages(l.files, null);
    const start = Math.max(0, pages.findIndex((p) => p.path === l.entry));
    return { url: l.url(l.entry), kind: l.kind, expiresAt: l.expiresAt, start, pages: pages.map((p) => ({ label: p.label, url: l.url(p.path) })) };
  }

  async addFile(id: string, file: UploadedTemp, d: { title?: string; main?: boolean; audience?: 'ALL' | 'TEACHER' }) {
    try {
      const s = await this.story(id);
      const ext = extOf(file.originalname);
      if (d.main && !MAIN_EXTS.includes(ext)) throw new BadRequestException('The story itself must be a video (MP4), SWF, PDF, PowerPoint, audio or HTML file.');
      const { asset } = await this.assets.ingest(file);
      if (d.main) await this.retireMain(id);
      const title = (d.title?.trim() || file.originalname.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')).slice(0, 160);
      const [r] = await this.rows(sql`INSERT INTO story_resources (publisher_id, story_id, title, asset_id, is_main, audience, sort)
        VALUES (${this.ctx.publisherId}, ${id}, ${d.main ? 'Story' : title}, ${asset.id}, ${!!d.main}, ${d.main ? 'ALL' : d.audience ?? 'ALL'},
          (SELECT coalesce(max(sort), 0) + 1 FROM story_resources WHERE story_id = ${id})) RETURNING id`);
      await this.q.execute(sql`UPDATE stories SET updated_at = now() WHERE id = ${id}`);
      await this.audit.log('stories.file', 'story', id, `Added ${d.main ? 'the story file' : 'a resource'} “${asset.originalName}” to “${s.title}”`);
      return { id: r.id, assetId: asset.id, kind: FILE_TYPES[ext]?.resourceType };
    } finally { fs.promises.rm(file.path, { force: true }).catch(() => undefined); }
  }
  /** Before a new story file: an app / CD package that was the story is removed; any other story file stays as a resource. */
  private async retireMain(id: string) {
    const old = (await this.rows<{ id: string }>(sql`SELECT package_id AS id FROM story_resources WHERE story_id = ${id} AND is_main AND package_id IS NOT NULL`)).map((r) => r.id);
    if (old.length) {
      const files = await this.flip.packageFiles(old);
      await this.q.execute(sql`DELETE FROM story_resources WHERE story_id = ${id} AND package_id = ANY(${uuidArr(old)})`);
      await this.q.execute(sql`DELETE FROM flipbooks WHERE id = ANY(${uuidArr(old)})`);
      this.flip.dropFiles(files);
    }
    // the old story file stays as a resource, named after its file
    await this.q.execute(sql`UPDATE story_resources r SET is_main = false,
        title = COALESCE(NULLIF(left(trim(regexp_replace(regexp_replace(a.original_name, '\\.[^.]+$', ''), '[_-]+', ' ', 'g')), 160), ''), r.title)
      FROM digital_assets a WHERE r.story_id = ${id} AND r.is_main AND a.id = r.asset_id`);
    await this.q.execute(sql`UPDATE story_resources SET is_main = false WHERE story_id = ${id}`);
    await this.dropPack(id);
  }
  /** A pack's levels and its files in levels (its pages went with its package). */
  private async dropPack(id: string) {
    await this.q.execute(sql`DELETE FROM story_resources WHERE story_id = ${id} AND level IS NOT NULL`);
    await this.q.execute(sql`DELETE FROM story_levels WHERE story_id = ${id}`);
  }
  private async dropEmptyLevels(id: string) {
    await this.q.execute(sql`DELETE FROM story_levels l WHERE l.story_id = ${id} AND NOT EXISTS (SELECT 1 FROM story_resources r WHERE r.story_id = ${id} AND r.level = l.n)
      AND EXISTS (SELECT 1 FROM story_resources r WHERE r.story_id = ${id} AND r.level IS NOT NULL)`);
  }

  /**
   * A zip for one story.
   * - As the story: an app (AIR) folder, or a story in parts (several SWF pages, also in unit folders) becomes one
   *   story played page by page; a zip with a single story file (SWF, MP4, PDF, slides…) uses that file.
   *   The other files a reader or teacher can open (worksheets, slides, audio…) become its resources.
   * - As resources: every file in it becomes a resource.
   */
  async addZip(id: string, zip: UploadedTemp, d: { main?: boolean; audience?: 'ALL' | 'TEACHER' }) {
    const dir = path.join(appTmp('story-import'), randomBytes(8).toString('hex'));
    try {
      const s = await this.story(id);
      const allow = (n: string) => !!FILE_TYPES[extOf(n)] || !!FLIP_MIME[extOf(n)];
      const { files } = await safeUnzip(zip.path, dir, { maxFiles: 20000, maxBytes: 8 * 1024 ** 3, allow });
      const paths = files.map((f) => f.path).filter((f) => !/(^|\/)(__MACOSX|\.)/.test(f) && !/(^|\/)thumbs\.db$/i.test(f));
      const abs = (rel: string, root = '.') => path.join(dir, ...(root === '.' ? [] : root.split('/')), ...rel.split('/'));
      const size = (rel: string, root = '.') => fs.statSync(abs(rel, root)).size;
      const copy = (rel: string) => { const p = abs(rel); const tmp = `${p}.${randomBytes(4).toString('hex')}`; fs.copyFileSync(p, tmp); return { path: tmp, originalname: path.posix.basename(rel), size: fs.statSync(tmp).size }; };
      const cmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
      const named = (rel: string) => rel.replace(/\.[^./]+$/, '').split('/').map((x) => x.replace(/[_-]+/g, ' ').trim()).filter(Boolean).join(' · ').slice(0, 160);
      const DOCS = ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'ppsx', 'xls', 'xlsx', 'mp3', 'm4a', 'wav'];
      const IMGS = ['jpg', 'jpeg', 'png', 'webp'];
      const addAll = async (list: string[], audience?: 'ALL' | 'TEACHER') => { for (const f of list) await this.addFile(id, copy(f), { title: named(f), audience }); };
      const coverFrom = async (rel: string | null | undefined) => { if (rel && !s.coverAssetId) await this.setCover(id, copy(rel)).catch(() => undefined); };
      const pictureCover = paths.find((f) => IMGS.includes(extOf(f)) && /^(cover|front|title|folder|thumb(nail)?|poster)\b/i.test(path.posix.basename(f)));

      if (!d.main) {
        const list = paths.filter((f) => !!FILE_TYPES[extOf(f)] && size(f) > 0).sort(cmp);
        if (!list.length) throw new BadRequestException('No files that the platform can show were found in the zip.');
        if (list.length > 300) throw new BadRequestException(`The zip has ${list.length} files: add up to 300 resources at a time.`);
        await addAll(list, d.audience);
        await this.audit.log('stories.file', 'story', id, `Added ${list.length} resources from “${zip.originalname}” to “${s.title}”`);
        return { resources: list.length };
      }

      const app = findStories(dir, paths, zip.originalname).stories.find((st) => st.pkg);
      if (!app) {
        // a story pack: its parts, activities, puzzles, games and flashcards, in levels
        const plan = packPlan(dir, paths);
        if (isPack(plan)) {
          const r = await this.importPack(id, dir, paths, plan, zip.originalname, copy);
          await this.audit.log('stories.file', 'story', id, `Added the story pack “${zip.originalname}” (${r.levels} levels, ${r.items} items) to “${s.title}”`);
          return { pages: r.pages, resources: r.items - r.pages, levels: r.levels, items: r.items };
        }
      }
      const pages = app ? [] : storyPages(paths.map((f) => ({ path: f, size: size(f) })));
      if (app) {
        // played page by page: an app (its own first screen left out), or the parts of a story (Unit 1/Part 1.swf …)
        const root = app?.pkg?.root ?? '.';
        const keep = (app ? app.pkg!.files.filter((f) => f !== app.pkg!.shell) : paths.filter((f) => !!FLIP_MIME[extOf(f)])).map((f) => ({ path: f, size: size(f, root) }));
        const entry = app ? app.pkg!.entry : pages[0].path;
        const n = storyPages(keep).length;
        await this.retireMain(id);
        const pid = await this.flip.storeStoryPackage(id, this.ctx.publisherId!, root === '.' ? dir : path.join(dir, ...root.split('/')), keep, entry, zip.originalname);
        await this.q.execute(sql`INSERT INTO story_resources (publisher_id, story_id, title, package_id, is_main, audience, sort)
          VALUES (${this.ctx.publisherId}, ${id}, 'Story', ${pid}, true, 'ALL', 0)`);
        const extra = app ? [] : paths.filter((f) => DOCS.includes(extOf(f))).sort(cmp);
        await addAll(extra);
        await coverFrom(app?.cover ?? pictureCover);
        await this.q.execute(sql`UPDATE stories SET updated_at = now() WHERE id = ${id}`);
        await this.audit.log('stories.file', 'story', id, `Added the story “${zip.originalname}” (${n} pages) to “${s.title}”`);
        return { pages: n, resources: extra.length };
      }
      // one story file in the zip: that file is the story, the rest are its resources
      const rank = ['swf', 'mp4', 'webm', 'pptx', 'ppsx', 'pdf', 'html', 'htm', 'mp3', 'm4a'];
      const mains = paths.filter((f) => rank.includes(extOf(f)) && size(f) > 0 && !(extOf(f) === 'swf' && size(f) < 1024))
        .sort((a, b) => rank.indexOf(extOf(a)) - rank.indexOf(extOf(b)) || size(b) - size(a));
      if (!mains.length) throw new BadRequestException('No story was found in the zip. It needs the story pages or parts (SWF files), or one MP4 video, PDF or slides.');
      await this.addFile(id, copy(mains[0]), { main: true });
      const extra = paths.filter((f) => f !== mains[0] && f !== pictureCover && !!FILE_TYPES[extOf(f)] && extOf(f) !== 'swf' && !['html', 'htm', 'js', 'css', 'xml', 'json', 'txt'].includes(extOf(f)) && size(f) > 0).sort(cmp);
      await addAll(extra.slice(0, 300));
      await coverFrom(pictureCover);
      return { pages: 0, resources: Math.min(extra.length, 300) };
    } finally {
      fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
      fs.promises.rm(zip.path, { force: true }).catch(() => undefined);
    }
  }
  /**
   * Keeps a story pack: all its files as the story's package, its levels, and an item for every page (in the package)
   * and every video or document (as a file of its own), each in its section and level.
   */
  private async importPack(id: string, dir: string, paths: string[], plan: PackPlan, zipName: string, copy: (rel: string) => UploadedTemp) {
    if (plan.items.length > 2000) throw new BadRequestException(`The zip has ${plan.items.length} pages and files: a pack can have up to 2000.`);
    await this.retireMain(id);
    const size = (f: string) => fs.statSync(path.join(dir, ...f.split('/'))).size;
    const first = plan.items.find((i) => i.kind === 'page' && i.section !== 'HIDDEN') ?? plan.items.find((i) => i.kind === 'page');
    let pid: string | null = null;
    if (first) {
      const keep = paths.filter((f) => !!FLIP_MIME[extOf(f)]).map((f) => ({ path: f, size: size(f) }));
      pid = await this.flip.storeStoryPackage(id, this.ctx.publisherId!, dir, keep, first.path, zipName);
      await this.q.execute(sql`INSERT INTO story_resources (publisher_id, story_id, title, package_id, is_main, audience, sort, section)
        VALUES (${this.ctx.publisherId}, ${id}, 'Story', ${pid}, true, 'ALL', 0, 'STORY')`);
    }
    for (const l of plan.levels) await this.q.execute(sql`INSERT INTO story_levels (publisher_id, story_id, n, title) VALUES (${this.ctx.publisherId}, ${id}, ${l.n}, ${l.title})`);
    let sort = 0;
    for (const it of plan.items) {
      sort++;
      if (it.kind === 'page') {
        await this.q.execute(sql`INSERT INTO story_resources (publisher_id, story_id, title, package_id, path, section, level, audience, sort)
          VALUES (${this.ctx.publisherId}, ${id}, ${it.title}, ${pid}, ${it.path}, ${it.section}, ${it.level}, 'ALL', ${sort})`);
      } else {
        const r = await this.addFile(id, copy(it.path), { title: it.title });
        await this.q.execute(sql`UPDATE story_resources SET section = ${it.section}, level = ${it.level}, sort = ${sort} WHERE id = ${r.id}`);
      }
    }
    const [c] = await this.rows(sql`SELECT cover_asset_id FROM stories WHERE id = ${id}`);
    if (plan.cover && !c?.cover_asset_id) await this.setCover(id, copy(plan.cover)).catch(() => undefined);
    await this.q.execute(sql`UPDATE stories SET updated_at = now() WHERE id = ${id}`);
    const shown = plan.items.filter((i) => i.section !== 'HIDDEN');
    return { pages: shown.filter((i) => i.kind === 'page').length, items: shown.length, levels: plan.levels.length };
  }

  /** Publisher: the names of a pack's levels. */
  async setLevels(id: string, levels: { n: number; title: string }[]) {
    await this.story(id);
    for (const l of levels) {
      const t = l.title.trim().slice(0, 80);
      if (t) await this.q.execute(sql`UPDATE story_levels SET title = ${t} WHERE story_id = ${id} AND n = ${l.n}`);
    }
    return this.get(id);
  }

  // ---------- story packs: levels that open on the teacher's dates ----------
  private studentSide() { return !this.ctx.staff && !this.is('SCHOOL_ADMIN') && !this.is('TEACHER'); }
  /**
   * The levels of a pack and whether each is open for the signed-in user. Staff, school admins and teachers see every
   * level. For a student a level is open unless a teacher of one of their classes planned it: then it opens on its date
   * and, when asked, only once every item of the level before it is done.
   */
  private async levelStates(storyId: string) {
    const levels = await this.rows<{ n: number; title: string }>(sql`SELECT n, title FROM story_levels WHERE story_id = ${storyId} ORDER BY n`);
    const counts = await this.rows<{ n: number; total: number; done: number }>(sql`SELECT r.level AS n, count(*)::int AS total,
        count(p.resource_id)::int AS done
      FROM story_resources r LEFT JOIN story_item_progress p ON p.resource_id = r.id AND p.user_id = ${this.ctx.userId || null}
      WHERE r.story_id = ${storyId} AND r.level IS NOT NULL AND r.section <> 'HIDDEN' AND r.audience = 'ALL' GROUP BY r.level`);
    const count = (n: number) => counts.find((c) => c.n === n) ?? { total: 0, done: 0 };
    if (!this.studentSide() || !this.ctx.schoolId) return levels.map((l) => ({ ...l, open: true, opensAt: null as string | null, waitsForPrevious: false, ...count(l.n) }));
    const classIds = await this.access.studentClassIds();
    const plans = classIds.length ? await this.rows<{ n: number; opensAt: Date | null; afterPrevious: boolean }>(sql`SELECT n, opens_at AS "opensAt", after_previous AS "afterPrevious"
      FROM story_level_plans WHERE story_id = ${storyId} AND class_id = ANY(${uuidArr(classIds)})`) : [];
    const now = Date.now(); const out: { n: number; title: string; open: boolean; opensAt: string | null; waitsForPrevious: boolean; total: number; done: number }[] = [];
    for (const l of levels) {
      const mine = plans.filter((p) => p.n === l.n); const prev = out[out.length - 1];
      const prevDone = !prev || (prev.open && prev.done >= prev.total);
      const time = (p: { opensAt: Date | null }) => (p.opensAt ? new Date(p.opensAt).getTime() : 0);
      let open = true; let opensAt: string | null = null; let waits = false;
      if (mine.length) {
        open = mine.some((p) => time(p) <= now && (!p.afterPrevious || prevDone));
        if (!open) {
          const next = mine.map(time).filter((t) => t > now).sort((a, b) => a - b)[0];
          opensAt = next ? new Date(next).toISOString() : null;
          waits = mine.some((p) => p.afterPrevious) && !prevDone;
        }
      }
      out.push({ ...l, open, opensAt, waitsForPrevious: waits, ...count(l.n) });
    }
    return out;
  }

  /** A story pack: its levels (open or not, and when) with their items, and what this student has done. */
  async pack(id: string) {
    if (!(await this.visibleIds()).includes(id)) throw new NotFoundException('Story not found');
    const levels = await this.levelStates(id);
    if (!levels.length) throw new NotFoundException('This story is not a pack');
    const studentSide = this.studentSide();
    const items = await this.rows(sql`SELECT r.id, r.title, r.section, r.level, r.audience, r.asset_id AS "assetId", (r.path IS NOT NULL) AS page,
        COALESCE(a.ext, lower(substring(r.path from '\.([A-Za-z0-9]+)$'))) AS ext,
        EXISTS (SELECT 1 FROM story_item_progress p WHERE p.resource_id = r.id AND p.user_id = ${this.ctx.userId || null}) AS done
      FROM story_resources r LEFT JOIN digital_assets a ON a.id = r.asset_id
      WHERE r.story_id = ${id} AND r.level IS NOT NULL AND r.section <> 'HIDDEN' ${studentSide ? sql`AND r.audience = 'ALL'` : sql``}
      ORDER BY r.level, r.sort, r.created_at`);
    return { levels: levels.map((l) => ({ ...l, items: items.filter((i: any) => i.level === l.n).map(({ level: _l, ...i }: any) => i) })) };
  }
  private async packItem(rid: string) {
    const [r] = await this.rows(sql`SELECT story_id AS "storyId", package_id AS "packageId", path, asset_id AS "assetId", level, audience, section FROM story_resources WHERE id = ${rid}`);
    if (!r || r.level == null || !(await this.visibleIds()).includes(r.storyId)) throw new NotFoundException('Not found');
    if (this.studentSide() && (r.audience !== 'ALL' || r.section === 'HIDDEN')) throw new NotFoundException('Not found');
    const open = (await this.levelStates(r.storyId)).filter((l) => l.open).map((l) => l.n);
    if (!open.includes(r.level)) throw new ForbiddenException('This level is not open yet');
    return { ...r, open };
  }
  /** Opening one item of a pack: a page gets its signed address (only the open levels' pages work with it); a file opens in the viewer. */
  async openItem(rid: string) {
    const r = await this.packItem(rid);
    if (r.path) {
      const l = await this.flip.packageLink(r.packageId, this.studentSide() ? r.open : null);
      return { url: l.url(r.path), expiresAt: l.expiresAt };
    }
    return { assetId: r.assetId };
  }
  /** A student did one item of a pack: the story's progress is the share of its items done. */
  async itemDone(rid: string) {
    const r = await this.packItem(rid);
    if (!this.is('STUDENT') || !this.ctx.schoolId) return { ok: true };
    await this.q.execute(sql`INSERT INTO story_item_progress (publisher_id, school_id, user_id, story_id, resource_id)
      VALUES (${this.ctx.publisherId}, ${this.ctx.schoolId}, ${this.ctx.userId}, ${r.storyId}, ${rid}) ON CONFLICT DO NOTHING`);
    const [c] = await this.rows<{ total: number; done: number }>(sql`SELECT count(*)::int AS total, count(p.resource_id)::int AS done
      FROM story_resources x LEFT JOIN story_item_progress p ON p.resource_id = x.id AND p.user_id = ${this.ctx.userId}
      WHERE x.story_id = ${r.storyId} AND x.level IS NOT NULL AND x.section <> 'HIDDEN' AND x.audience = 'ALL'`);
    const pct = c.total ? Math.round((c.done / c.total) * 100) : 100;
    await this.q.execute(sql`INSERT INTO story_progress (publisher_id, school_id, user_id, story_id, percent, finished_at)
      VALUES (${this.ctx.publisherId}, ${this.ctx.schoolId}, ${this.ctx.userId}, ${r.storyId}, ${pct}, ${pct >= 100 ? sql`now()` : sql`NULL`})
      ON CONFLICT (user_id, story_id) DO UPDATE SET percent = GREATEST(story_progress.percent, EXCLUDED.percent),
        finished_at = COALESCE(story_progress.finished_at, EXCLUDED.finished_at), updated_at = now()`);
    return { ok: true, percent: pct };
  }

  /** Teacher: a pack's levels for one class — the plan (dates, waits for the level before) and how far the students are. */
  async planGet(storyId: string, classId: string) {
    await this.assertOnForClass(storyId, classId);
    const levels = await this.rows<{ n: number; title: string }>(sql`SELECT n, title FROM story_levels WHERE story_id = ${storyId} ORDER BY n`);
    if (!levels.length) throw new BadRequestException('This story has no levels');
    const plans = await this.rows(sql`SELECT n, opens_at AS "opensAt", after_previous AS "afterPrevious" FROM story_level_plans WHERE story_id = ${storyId} AND class_id = ${classId}`);
    const [{ students }] = await this.rows(sql`SELECT count(*)::int AS students FROM enrolments WHERE class_id = ${classId}`);
    const stats = await this.rows<{ n: number; items: number; started: number; finished: number }>(sql`
      WITH items AS (SELECT id, level FROM story_resources WHERE story_id = ${storyId} AND level IS NOT NULL AND section <> 'HIDDEN' AND audience = 'ALL'),
      per AS (SELECT p.user_id, i.level, count(*) AS c FROM story_item_progress p JOIN items i ON i.id = p.resource_id
        JOIN enrolments e ON e.student_id = p.user_id AND e.class_id = ${classId} GROUP BY p.user_id, i.level)
      SELECT l.n, (SELECT count(*)::int FROM items WHERE items.level = l.n) AS items,
        (SELECT count(*)::int FROM per WHERE per.level = l.n) AS started,
        (SELECT count(*)::int FROM per WHERE per.level = l.n AND per.c >= (SELECT count(*) FROM items WHERE items.level = l.n)) AS finished
      FROM story_levels l WHERE l.story_id = ${storyId}`);
    return { students, levels: levels.map((l) => {
      const p = plans.find((x: any) => x.n === l.n); const st = stats.find((x) => x.n === l.n);
      return { ...l, opensAt: p?.opensAt ?? null, afterPrevious: !!p?.afterPrevious, items: st?.items ?? 0, started: st?.started ?? 0, finished: st?.finished ?? 0 };
    }) };
  }
  async planSet(storyId: string, classId: string, levels: { n: number; opensAt?: string | null; afterPrevious?: boolean }[]) {
    await this.assertOnForClass(storyId, classId);
    const known = (await this.rows<{ n: number }>(sql`SELECT n FROM story_levels WHERE story_id = ${storyId}`)).map((l) => l.n);
    await this.q.execute(sql`DELETE FROM story_level_plans WHERE story_id = ${storyId} AND class_id = ${classId}`);
    for (const l of levels) {
      if (!known.includes(l.n) || (!l.opensAt && !l.afterPrevious)) continue;
      await this.q.execute(sql`INSERT INTO story_level_plans (publisher_id, school_id, class_id, story_id, n, opens_at, after_previous, updated_by)
        VALUES (${this.ctx.publisherId}, ${this.sid()}, ${classId}, ${storyId}, ${l.n}, ${l.opensAt ?? null}, ${!!l.afterPrevious}, ${this.ctx.userId})`);
    }
    const [s] = await this.rows(sql`SELECT title FROM stories WHERE id = ${storyId}`);
    await this.audit.log('stories.plan', 'story', storyId, `Planned the levels of “${s?.title}” for a class`);
    return this.planGet(storyId, classId);
  }

  async addGame(id: string, gameId: string) {
    await this.story(id);
    const [g] = await this.rows(sql`SELECT title FROM game_activities WHERE id = ${gameId} AND school_id IS NULL`);
    if (!g) throw new BadRequestException('Choose a game from the Game library');
    await this.q.execute(sql`INSERT INTO story_resources (publisher_id, story_id, title, game_id, sort)
      VALUES (${this.ctx.publisherId}, ${id}, ${g.title}, ${gameId}, (SELECT coalesce(max(sort), 0) + 1 FROM story_resources WHERE story_id = ${id}))`);
    return this.get(id);
  }
  async updateResource(rid: string, d: { title?: string; audience?: 'ALL' | 'TEACHER'; main?: boolean; section?: Section; level?: number }) {
    const [r] = await this.rows(sql`SELECT r.story_id, r.path, r.is_main, COALESCE(a.ext, CASE WHEN r.package_id IS NOT NULL THEN 'app' END) AS ext FROM story_resources r LEFT JOIN digital_assets a ON a.id = r.asset_id WHERE r.id = ${rid}`);
    if (!r) throw new NotFoundException('Resource not found');
    if (d.section !== undefined || d.level !== undefined) {
      if (r.is_main) throw new BadRequestException('The story itself has no section');
      if (d.section !== undefined && !SECTIONS.includes(d.section)) throw new BadRequestException('Unknown section');
      if (d.section !== undefined) await this.q.execute(sql`UPDATE story_resources SET section = ${d.section} WHERE id = ${rid}`);
      if (d.level !== undefined) {
        const n = Math.max(1, Math.min(99, Math.round(d.level)));
        await this.q.execute(sql`INSERT INTO story_levels (publisher_id, story_id, n, title) VALUES (${this.ctx.publisherId}, ${r.story_id}, ${n}, ${`Level ${n}`}) ON CONFLICT DO NOTHING`);
        await this.q.execute(sql`UPDATE story_resources SET level = ${n} WHERE id = ${rid}`);
        await this.dropEmptyLevels(r.story_id);
      }
    }
    if (d.main && (r.path || r.is_main)) d.main = undefined;
    if (d.main) {
      if (!MAIN_EXTS.includes(r.ext)) throw new BadRequestException('Only a video, SWF, PDF, PowerPoint, audio or HTML file can be the story itself.');
      await this.q.execute(sql`UPDATE story_resources SET is_main = false WHERE story_id = ${r.story_id}`);
      await this.q.execute(sql`UPDATE story_resources SET is_main = true, audience = 'ALL' WHERE id = ${rid}`);
    }
    if (d.title?.trim()) await this.q.execute(sql`UPDATE story_resources SET title = ${d.title.trim().slice(0, 160)} WHERE id = ${rid}`);
    if (d.audience && !d.main) await this.q.execute(sql`UPDATE story_resources SET audience = ${d.audience} WHERE id = ${rid} AND NOT is_main`);
    return this.get(r.story_id);
  }
  async removeResource(rid: string) {
    const [pkg] = await this.rows<{ id: string }>(sql`SELECT package_id AS id FROM story_resources WHERE id = ${rid} AND package_id IS NOT NULL AND path IS NULL`);
    const files = pkg ? await this.flip.packageFiles([pkg.id]) : [];
    const [r] = await this.rows(sql`DELETE FROM story_resources WHERE id = ${rid} RETURNING story_id, is_main`);
    if (!r) throw new NotFoundException('Resource not found');
    if (pkg) { await this.q.execute(sql`DELETE FROM flipbooks WHERE id = ${pkg.id}`); this.flip.dropFiles(files); }
    // a story without its story file cannot stay published (a pack without its files is no pack)
    if (r.is_main) {
      await this.q.execute(sql`UPDATE stories SET published = false WHERE id = ${r.story_id}`);
      if (pkg) await this.dropPack(r.story_id);
    } else await this.dropEmptyLevels(r.story_id);
    return this.get(r.story_id);
  }
  async reorder(id: string, ids: string[]) {
    for (const [i, rid] of ids.entries()) await this.q.execute(sql`UPDATE story_resources SET sort = ${i} WHERE id = ${rid} AND story_id = ${id}`);
    return this.get(id);
  }

  async setCover(id: string, file: UploadedTemp | null) {
    try {
      await this.story(id);
      if (!file) { await this.q.execute(sql`UPDATE stories SET cover_asset_id = NULL, updated_at = now() WHERE id = ${id}`); return this.get(id); }
      const buf = fs.readFileSync(file.path);
      const small = await shrinkCover(buf);
      let name = file.originalname;
      if (small) { fs.writeFileSync(file.path, small.buf); name = `cover.${small.ext}`; file = { ...file, size: small.buf.length }; }
      if (FILE_TYPES[extOf(name)]?.resourceType !== 'IMAGE' || extOf(name) === 'svg') throw new BadRequestException('The cover must be a JPG, PNG or WebP picture.');
      const { asset } = await this.assets.ingest({ ...file, originalname: name });
      await this.q.execute(sql`UPDATE stories SET cover_asset_id = ${asset.id}, updated_at = now() WHERE id = ${id}`);
      return this.get(id);
    } finally { if (file) fs.promises.rm(file.path, { force: true }).catch(() => undefined); }
  }
  /** Covers are shop-window pictures: any signed-in user of the publisher may see them. */
  async cover(id: string) {
    const [r] = await this.rows(sql`SELECT a.storage_key, a.mime_type FROM stories s JOIN digital_assets a ON a.id = s.cover_asset_id WHERE s.id = ${id}`);
    if (!r) throw new NotFoundException('No cover');
    return { stream: await this.assets.driver.read(r.storage_key), mime: r.mime_type as string };
  }

  async setAccess(id: string, d: AccessInput) {
    const s = await this.story(id);
    await this.q.execute(sql`UPDATE stories SET all_schools = ${!!d.allSchools}, grade_ids = ${uuidArr(uniq(d.gradeIds))}, updated_at = now() WHERE id = ${id}`);
    await this.q.execute(sql`DELETE FROM story_access WHERE story_id = ${id}`);
    const seen = new Set<string>();
    for (const x of d.schools ?? []) {
      if (seen.has(x.schoolId)) continue; seen.add(x.schoolId);
      await this.q.execute(sql`INSERT INTO story_access (publisher_id, story_id, school_id, grade_ids)
        SELECT ${this.ctx.publisherId}, ${id}, sc.id, ${uuidArr(uniq(x.gradeIds))} FROM schools sc WHERE sc.id = ${x.schoolId}`);
    }
    await this.audit.log('stories.access', 'story', id, `“${s.title}”: ${d.allSchools ? 'given to all schools' : `given to ${seen.size} school(s)`}`);
    return this.get(id);
  }

  /**
   * A whole story CD at once (a zip of its folders): every story SWF becomes a draft story, with the files of the
   * same name beside it as its resources (audio, PDF…) and a picture of the same name as its cover.
   * A stories.csv in the zip (file, title, language, level, summary, tags) names the stories exactly.
   */
  async importZip(zip: UploadedTemp, d: { language?: string; level?: string; tags?: string[] }) {
    const dir = path.join(appTmp('story-import'), randomBytes(8).toString('hex'));
    try {
      if (extOf(zip.originalname) !== 'zip') throw new BadRequestException('Choose a .zip file (the CD folder, zipped).');
      // app / CD packages keep their own files too (xml, js, css, fonts …)
      const allow = (n: string) => !!FILE_TYPES[extOf(n)] || !!FLIP_MIME[extOf(n)] || /\.csv$/i.test(n);
      const { files } = await safeUnzip(zip.path, dir, { maxFiles: 20000, maxBytes: 8 * 1024 ** 3, allow });
      const all = files.map((f) => f.path);
      if (!all.some((f) => /(^|\/)META-INF\/AIR\/application\.xml$/i.test(f))) {
        // one story with its puzzles, games, activities and flashcards: one story pack
        const plan = packPlan(dir, all);
        if (isPack(plan, true)) {
          const title = prettyName(zip.originalname);
          const s = await this.create({ title, language: d.language ?? 'English', level: d.level ?? '', tags: d.tags ?? [], emoji: '📚' });
          const cp = (rel: string) => { const p = path.join(dir, ...rel.split('/')); const tmp = `${p}.${randomBytes(4).toString('hex')}`; fs.copyFileSync(p, tmp); return { path: tmp, originalname: path.posix.basename(rel), size: fs.statSync(tmp).size }; };
          const r = await this.importPack(s.id, dir, all, plan, zip.originalname, cp);
          await this.audit.log('stories.import', 'story', s.id, `Imported the story pack “${zip.originalname}” (${r.levels} levels, ${r.items} items)`);
          return { created: [{ id: s.id, title, file: zip.originalname, resources: r.items - r.pages, needs: [], pages: r.pages, levels: r.levels, items: r.items }], skipped: [] };
        }
      }
      const found = findStories(dir, all, zip.originalname);
      if (!found.stories.length) throw new BadRequestException(`No story SWF files were found in the zip${found.skipped.length ? ` (${found.skipped.length} SWF files looked like menus or buttons)` : ''}.`);
      const created: { id: string; title: string; file: string; resources: number; needs: string[]; pages?: number }[] = [];
      const colors = ['#fef3c7', '#dbeafe', '#dcfce7', '#fce7f3', '#e0e7ff', '#ffedd5', '#ccfbf1', '#f3e8ff'];
      const copy = (rel: string) => { const p = path.join(dir, ...rel.split('/')); const tmp = `${p}.${randomBytes(4).toString('hex')}`; fs.copyFileSync(p, tmp); return { path: tmp, originalname: path.posix.basename(rel), size: fs.statSync(tmp).size }; };
      for (const [i, st] of found.stories.entries()) {
        const tags = [...new Set([...(d.tags ?? []), ...(st.tags ?? []), ...(st.top ? [st.top.replace(/[_-]+/g, ' ').trim()] : [])])];
        const s = await this.create({ title: st.title, language: st.language ?? d.language ?? 'English', level: st.level ?? d.level ?? '', summary: st.summary ?? '', tags, color: colors[i % colors.length], emoji: '📖' });
        let pages = 0;
        if (st.pkg) {
          // an app / CD kept whole: its pages are played in order (its own first screen, made for the desktop, is left out)
          const rootDir = path.join(dir, ...(st.pkg.root === '.' ? [] : st.pkg.root.split('/')));
          const keep = st.pkg.files.filter((f) => f !== st.pkg!.shell).map((f) => ({ path: f, size: fs.statSync(path.join(rootDir, ...f.split('/'))).size }));
          pages = storyPages(keep).length;
          const pid = await this.flip.storeStoryPackage(s.id, this.ctx.publisherId!, rootDir, keep, st.pkg.entry, zip.originalname);
          await this.q.execute(sql`INSERT INTO story_resources (publisher_id, story_id, title, package_id, is_main, audience, sort)
            VALUES (${this.ctx.publisherId}, ${s.id}, 'Story', ${pid}, true, 'ALL', 1)`);
        } else await this.addFile(s.id, copy(st.file), { main: true });
        for (const r of st.resources) await this.addFile(s.id, copy(r), {});
        if (st.cover) await this.setCover(s.id, copy(st.cover)).catch(() => undefined);
        created.push({ id: s.id, title: st.title, file: st.file, resources: st.resources.length, needs: st.needs, ...(pages ? { pages } : {}) });
      }
      await this.audit.log('stories.import', 'story', created[0].id, `Imported ${created.length} stories from “${zip.originalname}”`);
      return { created, skipped: found.skipped };
    } finally {
      fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
      fs.promises.rm(zip.path, { force: true }).catch(() => undefined);
    }
  }

  // ===================== school admin =====================
  async schoolOptions() {
    const sid = this.sid();
    const classes = await this.rows(sql`SELECT c.id, c.name, c.section, c.grade_id AS "gradeId" FROM classes c WHERE c.school_id = ${sid} AND NOT c.archived ORDER BY c.name, c.section`);
    const gradeIds = uniq(classes.map((c: any) => c.gradeId));
    const grades = gradeIds.length ? await this.rows(sql`SELECT id, name FROM grades WHERE id = ANY(${uuidArr(gradeIds)}) ORDER BY sort, name`) : [];
    return { grades, classes };
  }
  async schoolList() {
    const sid = this.sid();
    const stories = await this.rows(sql`SELECT ${this.card()}, ${this.allowed(sid)} AS "allowedGradeIds" FROM stories s WHERE ${this.offered(sid)} ORDER BY s.title`);
    const on = await this.rows(sql`SELECT ss.story_id AS "storyId", ss.grade_id AS "gradeId", ss.class_ids AS "classIds" FROM school_stories ss WHERE ss.school_id = ${sid}`);
    const allGrades = await this.grades();
    const name = new Map(allGrades.map((g: any) => [g.id, g.name]));
    return stories.map((s: any) => ({
      ...s, allowedGrades: (s.allowedGradeIds as string[]).map((g) => ({ id: g, name: name.get(g) ?? '?' })),
      on: on.filter((o: any) => o.storyId === s.id).map((o: any) => ({ gradeId: o.gradeId, grade: name.get(o.gradeId) ?? '?', classIds: o.classIds })),
    }));
  }
  async schoolSet(storyId: string, rows: { gradeId: string; classIds: string[] }[]) {
    const sid = this.sid();
    const [s] = await this.rows(sql`SELECT s.title, ${this.allowed(sid)} AS allowed FROM stories s WHERE s.id = ${storyId} AND ${this.offered(sid)}`);
    if (!s) throw new NotFoundException('This story is not given to your school');
    const allowed: string[] = s.allowed ?? [];
    await this.q.execute(sql`DELETE FROM school_stories WHERE school_id = ${sid} AND story_id = ${storyId}`);
    for (const r of rows ?? []) {
      if (allowed.length && !allowed.includes(r.gradeId)) throw new BadRequestException('This story is not offered for one of the grades you chose');
      const cls = uniq(r.classIds);
      if (cls.length) {
        const ok = await this.rows(sql`SELECT id FROM classes WHERE id = ANY(${uuidArr(cls)}) AND school_id = ${sid} AND grade_id = ${r.gradeId}`);
        if (ok.length !== cls.length) throw new BadRequestException('Choose classes of that grade');
      }
      await this.q.execute(sql`INSERT INTO school_stories (publisher_id, school_id, story_id, grade_id, class_ids, updated_by)
        VALUES (${this.ctx.publisherId}, ${sid}, ${storyId}, ${r.gradeId}, ${uuidArr(cls)}, ${this.ctx.userId}) ON CONFLICT DO NOTHING`);
    }
    await this.audit.log('stories.school', 'story', storyId, rows?.length ? `Turned on “${s.title}” for ${rows.length} grade(s)` : `Turned off “${s.title}”`);
    return { ok: true };
  }

  // ===================== teacher =====================
  async teacherList() {
    const sid = this.sid();
    const classIds = await this.access.teacherClassIds();
    const classes = classIds.length ? await this.rows(sql`SELECT c.id, c.name, c.section, c.grade_id AS "gradeId", g.name AS grade,
        (SELECT count(*)::int FROM enrolments e WHERE e.class_id = c.id) AS students
      FROM classes c LEFT JOIN grades g ON g.id = c.grade_id WHERE c.id = ANY(${uuidArr(classIds)}) AND NOT c.archived ORDER BY c.name, c.section`) : [];
    const out: any[] = [];
    for (const c of classes as any[]) {
      const stories = await this.rows(sql`SELECT ${this.card()},
          sa.id AS "assignmentId", sa.due_at AS "dueAt",
          (SELECT count(*)::int FROM story_progress p JOIN enrolments e ON e.student_id = p.user_id AND e.class_id = ${c.id} WHERE p.story_id = s.id AND p.finished_at IS NOT NULL) AS finished
        FROM stories s LEFT JOIN story_assignments sa ON sa.story_id = s.id AND sa.class_id = ${c.id}
        WHERE ${this.onForClass(sid, sql`${c.id}::uuid`, sql`${c.gradeId}::uuid`)} ORDER BY sa.id IS NULL, s.title`);
      out.push({ ...c, stories });
    }
    return out;
  }
  private async assertOnForClass(storyId: string, classId: string) {
    const c = await this.access.assertTeaches(classId);
    const [ok] = await this.rows(sql`SELECT 1 FROM stories s WHERE s.id = ${storyId} AND ${this.onForClass(this.sid(), sql`${c.id}::uuid`, sql`${c.gradeId}::uuid`)}`);
    if (!ok) throw new ForbiddenException('This story is not turned on for that class');
    return c;
  }
  async assign(storyId: string, classId: string, dueAt?: string | null, note?: string) {
    await this.assertOnForClass(storyId, classId);
    await this.q.execute(sql`INSERT INTO story_assignments (publisher_id, school_id, story_id, class_id, due_at, note, created_by)
      VALUES (${this.ctx.publisherId}, ${this.sid()}, ${storyId}, ${classId}, ${dueAt ?? null}, ${(note ?? '').slice(0, 500)}, ${this.ctx.userId})
      ON CONFLICT (story_id, class_id) DO UPDATE SET due_at = EXCLUDED.due_at, note = EXCLUDED.note`);
    const [s] = await this.rows(sql`SELECT title FROM stories WHERE id = ${storyId}`);
    await this.audit.log('stories.assign', 'story', storyId, `Assigned the story “${s?.title}” to a class`);
    return { ok: true };
  }
  async unassign(assignmentId: string) {
    const [a] = await this.rows(sql`SELECT class_id FROM story_assignments WHERE id = ${assignmentId}`);
    if (!a) throw new NotFoundException('Assignment not found');
    await this.access.assertTeaches(a.class_id);
    await this.q.execute(sql`DELETE FROM story_assignments WHERE id = ${assignmentId}`);
    return { ok: true };
  }
  async results(storyId: string, classId: string) {
    await this.assertOnForClass(storyId, classId);
    return this.rows(sql`SELECT u.id, u.display_name AS name, coalesce(p.percent, 0) AS percent, p.finished_at AS "finishedAt", p.updated_at AS "lastSeen"
      FROM enrolments e JOIN users u ON u.id = e.student_id LEFT JOIN story_progress p ON p.user_id = u.id AND p.story_id = ${storyId}
      WHERE e.class_id = ${classId} ORDER BY u.display_name`);
  }

  // ===================== student =====================
  async studentList() {
    const ids = await this.visibleIds(); if (!ids.length) return [];
    const classIds = await this.access.studentClassIds();
    return this.rows(sql`SELECT ${this.card()}, coalesce(p.percent, 0) AS percent, p.finished_at AS "finishedAt", p.updated_at AS "lastSeen",
        (SELECT min(sa.due_at) FROM story_assignments sa WHERE sa.story_id = s.id AND sa.class_id = ANY(${uuidArr(classIds)})) AS "dueAt",
        EXISTS (SELECT 1 FROM story_assignments sa WHERE sa.story_id = s.id AND sa.class_id = ANY(${uuidArr(classIds)})) AS assigned
      FROM stories s LEFT JOIN story_progress p ON p.story_id = s.id AND p.user_id = ${this.ctx.userId}
      WHERE s.id = ANY(${uuidArr(ids)}) ORDER BY (p.finished_at IS NOT NULL), assigned DESC, s.title`);
  }
  async progress(storyId: string, percent: number) {
    if (!(await this.visibleIds()).includes(storyId)) throw new NotFoundException('Story not found');
    const pct = Math.max(0, Math.min(100, Math.round(percent)));
    await this.q.execute(sql`INSERT INTO story_progress (publisher_id, school_id, user_id, story_id, percent, finished_at)
      VALUES (${this.ctx.publisherId}, ${this.sid()}, ${this.ctx.userId}, ${storyId}, ${pct}, ${pct >= 90 ? sql`now()` : sql`NULL`})
      ON CONFLICT (user_id, story_id) DO UPDATE SET percent = GREATEST(story_progress.percent, EXCLUDED.percent),
        finished_at = COALESCE(story_progress.finished_at, EXCLUDED.finished_at), updated_at = now()`);
    return { ok: true, percent: pct };
  }

  // ===================== opening a story (everyone) =====================
  async view(id: string) {
    if (!(await this.visibleIds()).includes(id)) throw new NotFoundException('Story not found');
    const s = await this.story(id);
    const studentSide = !this.ctx.staff && !this.is('SCHOOL_ADMIN') && !this.is('TEACHER');
    const list = await this.resources(id, studentSide);
    const mine = this.ctx.schoolId && this.is('STUDENT')
      ? (await this.rows(sql`SELECT percent, finished_at AS "finishedAt" FROM story_progress WHERE user_id = ${this.ctx.userId} AND story_id = ${id}`))[0] ?? null : null;
    const { coverAssetId: _c, ...rest } = s;
    const [pk] = await this.rows(sql`SELECT 1 FROM story_levels WHERE story_id = ${id} LIMIT 1`);
    // a pack's items are shown by the pack itself (with its levels): the list keeps the other resources only
    return { ...rest, pack: !!pk, main: list.find((r: any) => r.isMain) ?? null, resourcesList: list.filter((r: any) => !r.isMain && r.level == null && r.section !== 'HIDDEN'), progress: mine };
  }
}
