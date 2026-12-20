import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { checkUrl } from '../common/urls';
import { installLibrary } from './academy.seed';
import { CURRICULUM, MIDDLE, SENIOR, SUPPORT, TEACHERS } from './curriculum';
import type * as D from './academy.dto';

export const FILE_MAX = 15 * 1048576;
const STAFF = ['PUBLISHER_ADMIN', 'PUBLISHER_EDITOR'];
const pgArr = (a?: string[] | null) => (a ? `{${a.map((x) => `"${String(x).replace(/["\\{}]/g, '')}"`).join(',')}}` : null);
const json = (v: unknown) => (v === undefined ? null : JSON.stringify(v));

/** What a file is, from its first bytes (never from the name alone). */
export function fileType(b: Buffer, name: string): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (b.length > 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (b.length > 4 && b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    const ext = name.toLowerCase().match(/\.(pptx|docx|xlsx)$/)?.[1];
    return ext ? { pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }[ext]! : null;
  }
  return null;
}

/** Points earned on one auto-marked question; null for written answers (marked by a person). */
export function markOne(q: { kind: string; answer: any; options: any; points: number }, resp: any): number | null {
  if (q.kind === 'WRITTEN') return null;
  if (resp === undefined || resp === null) return 0;
  if (q.kind === 'MULTI') {
    const a = [...(q.answer as number[])].sort().join(','); const r = Array.isArray(resp) ? [...new Set(resp.map(Number))].sort().join(',') : '';
    return a === r ? q.points : 0;
  }
  if (q.kind === 'MATCH') {
    const a = q.answer as number[]; if (!Array.isArray(resp) || !a.length) return 0;
    const right = a.filter((x, i) => Number(resp[i]) === x).length;
    return Math.round((right / a.length) * q.points * 100) / 100;
  }
  return Number(resp) === Number(q.answer) ? q.points : 0;
}

@Injectable()
export class AcademyService {
  constructor(private readonly db: DbService, private readonly audit: AuditService) {}
  private get q() { return this.db.q; }
  private get ctx() { return this.db.ctx; }
  private async rows(s: ReturnType<typeof sql>) { return (await this.q.execute(s)).rows as any[]; }
  private async one(s: ReturnType<typeof sql>) { return (await this.rows(s))[0]; }
  private get isStaff() { return this.ctx.roles.some((r) => STAFF.includes(r)); }
  private get isSchoolAdmin() { return this.ctx.roles.includes('SCHOOL_ADMIN'); }

  // ================================================================ settings
  async settings() {
    await this.q.execute(sql`INSERT INTO academy_settings (publisher_id) SELECT ${this.ctx.publisherId} WHERE ${this.isStaff}
      ON CONFLICT DO NOTHING`);
    const s = await this.one(sql`SELECT academy_name AS "academyName", pass_mark AS "passMark", cert_title AS "certTitle", cert_line AS "certLine", cert_note AS "certNote",
        signer1_name AS "signer1Name", signer1_title AS "signer1Title", signer2_name AS "signer2Name", signer2_title AS "signer2Title", removed_codes AS "removedCodes"
      FROM academy_settings WHERE publisher_id = ${this.ctx.publisherId}`);
    return s ?? { academyName: 'Teacher Professional Development Academy', passMark: 70, certTitle: 'Certificate of Completion', certLine: 'has successfully completed the professional development course',
      certNote: 'This certificate records completion of an internal professional development course. It is not a government approval or an accredited qualification.',
      signer1Name: '', signer1Title: 'Academy Director', signer2Name: '', signer2Title: 'Head of School', removedCodes: [] };
  }
  async saveSettings(d: D.SettingsDto) {
    await this.q.execute(sql`INSERT INTO academy_settings (publisher_id) VALUES (${this.ctx.publisherId}) ON CONFLICT DO NOTHING`);
    await this.q.execute(sql`UPDATE academy_settings SET academy_name = coalesce(${d.academyName ?? null}, academy_name), pass_mark = coalesce(${d.passMark ?? null}::int, pass_mark),
      cert_title = coalesce(${d.certTitle ?? null}, cert_title), cert_line = coalesce(${d.certLine ?? null}, cert_line), cert_note = coalesce(${d.certNote ?? null}, cert_note),
      signer1_name = coalesce(${d.signer1Name ?? null}, signer1_name), signer1_title = coalesce(${d.signer1Title ?? null}, signer1_title),
      signer2_name = coalesce(${d.signer2Name ?? null}, signer2_name), signer2_title = coalesce(${d.signer2Title ?? null}, signer2_title), updated_at = now()
      WHERE publisher_id = ${this.ctx.publisherId}`);
    await this.audit.log('academy.settings', 'academy', null, 'Changed the Teacher Academy settings');
    return this.settings();
  }
  /** Install the built-in courses that are missing (and bring back removed ones when asked). */
  async restoreLibrary(codes?: string[]) {
    const up = codes?.map((c) => c.toUpperCase());
    if (up?.length) await this.q.execute(sql`UPDATE academy_settings SET removed_codes = ARRAY(SELECT x FROM unnest(removed_codes) x WHERE upper(x) <> ALL(${pgArr(up)}::text[])) WHERE publisher_id = ${this.ctx.publisherId}`);
    else await this.q.execute(sql`UPDATE academy_settings SET removed_codes = '{}' WHERE publisher_id = ${this.ctx.publisherId}`);
    const r = await installLibrary(this.q, this.ctx.publisherId, up?.length ? { only: up } : {});
    if (r.added.length) await this.audit.log('academy.library.install', 'academy', null, `Installed built-in courses: ${r.added.join(', ')}`);
    return r;
  }
  builtIn() { return CURRICULUM.map((c) => ({ code: c.code, title: c.title, level: c.level, modules: c.modules.length })); }

  // ================================================================ ownership
  private async course(id: string) {
    const c = await this.one(sql`SELECT * FROM academy_courses WHERE id = ${id}`);
    if (!c) throw new NotFoundException('Course not found');
    return c;
  }
  /** The course, if the caller may change it: staff change library courses, a school admin their school's own. */
  private async editable(id: string) {
    const c = await this.course(id);
    if (c.school_id ? !(this.isSchoolAdmin && c.school_id === this.ctx.schoolId) : !this.isStaff)
      throw new ForbiddenException(c.school_id ? 'Only this school\'s admin can change this course' : 'This is a library course. Make your own copy to change it.');
    return c;
  }
  private async moduleOf(id: string) { const m = await this.one(sql`SELECT id, course_id FROM academy_modules WHERE id = ${id}`); if (!m) throw new NotFoundException('Module not found'); await this.editable(m.course_id); return m; }
  private async lessonOf(id: string) { const l = await this.one(sql`SELECT id, course_id, module_id, kind, url FROM academy_lessons WHERE id = ${id}`); if (!l) throw new NotFoundException('Lesson not found'); await this.editable(l.course_id); return l; }
  private async questionOf(id: string) { const x = await this.one(sql`SELECT id, course_id FROM academy_questions WHERE id = ${id}`); if (!x) throw new NotFoundException('Question not found'); await this.editable(x.course_id); return x; }
  private touch(courseId: string) { return this.q.execute(sql`UPDATE academy_courses SET updated_at = now() WHERE id = ${courseId}`); }
  private owner() { return this.isStaff ? null : this.ctx.schoolId; }

  // ================================================================ managing courses
  async manageList() {
    const school = this.isStaff ? null : this.ctx.schoolId;
    const list = await this.rows(sql`SELECT c.id, c.code, c.title, c.level, c.difficulty, c.status, c.mandatory, c.hours, c.color, c.icon, c.school_id AS "schoolId", c.built_in AS "builtIn",
        c.copied_from AS "copiedFrom", c.reviewed_at AS "reviewedAt", c.updated_at AS "updatedAt", c.roles,
        (SELECT count(*) FROM academy_modules m WHERE m.course_id = c.id)::int AS modules,
        (SELECT count(*) FROM academy_lessons l WHERE l.course_id = c.id)::int AS lessons,
        (SELECT count(*) FROM academy_questions x WHERE x.course_id = c.id)::int AS questions,
        (SELECT count(*) FROM academy_enrolments e WHERE e.course_id = c.id AND (${school}::uuid IS NULL OR e.school_id = ${school}))::int AS learners,
        (SELECT count(*) FROM academy_enrolments e WHERE e.course_id = c.id AND e.completed_at IS NOT NULL AND (${school}::uuid IS NULL OR e.school_id = ${school}))::int AS completed,
        EXISTS (SELECT 1 FROM academy_school_hidden h WHERE h.course_id = c.id AND h.school_id = ${school}) AS hidden
      FROM academy_courses c
      WHERE ${this.isStaff ? sql`c.school_id IS NULL` : sql`(c.school_id = ${school} OR (c.school_id IS NULL AND c.status = 'PUBLISHED'))`}
      ORDER BY c.school_id NULLS LAST, c.level, c.sort, c.code`);
    return list.map((c) => ({ ...c, hours: Number(c.hours), editable: this.isStaff ? !c.schoolId : !!c.schoolId }));
  }
  async manageGet(id: string) {
    const c = await this.course(id);
    if (c.school_id && c.school_id !== this.ctx.schoolId && !this.isStaff) throw new NotFoundException('Course not found');
    if (!c.school_id && !this.isStaff && c.status !== 'PUBLISHED') throw new NotFoundException('Course not found');
    const modules = await this.rows(sql`SELECT id, sort, title, intro, objectives, case_study AS "caseStudy", activity, worksheet, journal, summary FROM academy_modules WHERE course_id = ${id} ORDER BY sort, title`);
    const lessons = await this.rows(sql`SELECT l.id, l.module_id AS "moduleId", l.sort, l.title, l.kind, l.body, l.example, l.strategies, l.url, l.file_id AS "fileId", f.name AS "fileName", l.minutes
      FROM academy_lessons l LEFT JOIN academy_files f ON f.id = l.file_id WHERE l.course_id = ${id} ORDER BY l.sort`);
    const questions = await this.rows(sql`SELECT id, module_id AS "moduleId", sort, kind, prompt, options, answer, explanation, points FROM academy_questions WHERE course_id = ${id} ORDER BY sort`);
    const reviewer = c.reviewed_by ? await this.one(sql`SELECT display_name AS name FROM users WHERE id = ${c.reviewed_by}`) : null;
    return {
      ...this.courseOut(c), reviewedBy: reviewer?.name ?? null, editable: c.school_id ? c.school_id === this.ctx.schoolId && this.isSchoolAdmin : this.isStaff,
      modules: modules.map((m) => ({ ...m, lessons: lessons.filter((l) => l.moduleId === m.id), questions: questions.filter((x) => x.moduleId === m.id) })),
      final: questions.filter((x) => !x.moduleId),
    };
  }
  private courseOut(c: any) {
    return { id: c.id, code: c.code, title: c.title, description: c.description, level: c.level, difficulty: c.difficulty, audience: c.audience, roles: c.roles, stages: c.stages,
      goals: c.goals, hours: Number(c.hours), outcomes: c.outcomes, prerequisites: c.prerequisites, mandatory: c.mandatory, status: c.status, mode: c.mode, passMark: c.pass_mark,
      lang: c.lang, color: c.color, icon: c.icon, thumbFileId: c.thumb_file_id, assignment: c.assignment, schoolId: c.school_id, builtIn: c.built_in, reviewedAt: c.reviewed_at, updatedAt: c.updated_at };
  }
  async createCourse(d: D.CourseDto) {
    const school = this.owner();
    const dup = await this.one(sql`SELECT 1 FROM academy_courses WHERE publisher_id = ${this.ctx.publisherId} AND school_id IS NOT DISTINCT FROM ${school}::uuid AND lower(code) = lower(${d.code})`);
    if (dup) throw new ConflictException(`There is already a course with the code ${d.code}`);
    const c = await this.one(sql`INSERT INTO academy_courses (publisher_id, school_id, code, title, description, level, difficulty, audience, roles, stages, goals, hours, outcomes, prerequisites,
        mandatory, mode, pass_mark, lang, color, icon, assignment, created_by, sort)
      VALUES (${this.ctx.publisherId}, ${school}, ${d.code.toUpperCase()}, ${d.title.trim()}, ${d.description ?? ''}, ${d.level ?? 1}, ${d.difficulty ?? 'BEGINNER'}, ${d.audience ?? ''},
        ${pgArr(d.roles ?? [])}::text[], ${pgArr(d.stages ?? ['ALL'])}::text[], ${pgArr(d.goals ?? [])}::text[], ${d.hours ?? 1}, ${json(d.outcomes ?? [])}::jsonb, ${json(d.prerequisites ?? [])}::jsonb,
        ${d.mandatory ?? false}, ${d.mode ?? 'SEQUENTIAL'}, ${d.passMark ?? null}, ${d.lang ?? 'en'}, ${d.color ?? '#4f46e5'}, ${d.icon ?? 'GraduationCap'}, ${json(d.assignment ?? {})}::jsonb, ${this.ctx.userId},
        (SELECT coalesce(max(sort), 0) + 1 FROM academy_courses WHERE publisher_id = ${this.ctx.publisherId}))
      RETURNING id, title`);
    await this.audit.log('academy.course.create', 'academy_course', c.id, `Created academy course ${c.title}`);
    return c;
  }
  async updateCourse(id: string, d: D.UpdateCourseDto) {
    const cur = await this.editable(id);
    if (d.code && d.code.toLowerCase() !== cur.code.toLowerCase()) {
      const dup = await this.one(sql`SELECT 1 FROM academy_courses WHERE publisher_id = ${this.ctx.publisherId} AND school_id IS NOT DISTINCT FROM ${cur.school_id}::uuid AND lower(code) = lower(${d.code}) AND id <> ${id}`);
      if (dup) throw new ConflictException(`There is already a course with the code ${d.code}`);
    }
    let review = sql``;
    if (d.status === 'PUBLISHED' && cur.status !== 'PUBLISHED') {
      // only an academic admin publishes library content: the publisher's admin, or the school admin for the school's own courses
      if (!cur.school_id && !this.ctx.roles.includes('PUBLISHER_ADMIN')) throw new ForbiddenException('Only an academic admin (publisher admin) can review and publish library courses');
      const n = await this.one(sql`SELECT count(*)::int AS n FROM academy_lessons WHERE course_id = ${id}`);
      if (!n.n) throw new BadRequestException('Add at least one lesson before publishing');
      review = sql`, reviewed_by = ${this.ctx.userId}, reviewed_at = now()`;
    }
    const c = await this.one(sql`UPDATE academy_courses SET code = coalesce(${d.code?.toUpperCase() ?? null}, code), title = coalesce(${d.title?.trim() ?? null}, title),
        description = coalesce(${d.description ?? null}, description), level = coalesce(${d.level ?? null}::int, level), difficulty = coalesce(${d.difficulty ?? null}, difficulty),
        audience = coalesce(${d.audience ?? null}, audience), roles = coalesce(${pgArr(d.roles)}::text[], roles), stages = coalesce(${pgArr(d.stages)}::text[], stages),
        goals = coalesce(${pgArr(d.goals)}::text[], goals), hours = coalesce(${d.hours ?? null}::numeric, hours), outcomes = coalesce(${json(d.outcomes)}::jsonb, outcomes),
        prerequisites = coalesce(${json(d.prerequisites)}::jsonb, prerequisites), mandatory = coalesce(${d.mandatory ?? null}::boolean, mandatory), mode = coalesce(${d.mode ?? null}, mode),
        pass_mark = ${d.passMark !== undefined ? sql`${d.passMark}::int` : sql`pass_mark`}, lang = coalesce(${d.lang ?? null}, lang), color = coalesce(${d.color ?? null}, color),
        icon = coalesce(${d.icon ?? null}, icon), thumb_file_id = ${d.thumbFileId !== undefined ? sql`${d.thumbFileId}::uuid` : sql`thumb_file_id`},
        assignment = coalesce(${json(d.assignment)}::jsonb, assignment), status = coalesce(${d.status ?? null}, status), updated_at = now() ${review}
      WHERE id = ${id} RETURNING id, title, status`);
    if (d.status && d.status !== cur.status) await this.audit.log(`academy.course.${d.status.toLowerCase()}`, 'academy_course', id, `${{ PUBLISHED: 'Reviewed and published', ARCHIVED: 'Archived', DRAFT: 'Moved back to draft' }[d.status]} academy course ${c.title}`);
    return c;
  }
  /** Removes a course. Certificates already earned keep their own copy of the course name and hours. */
  async deleteCourse(id: string) {
    const c = await this.editable(id);
    if (c.built_in && !c.school_id) await this.q.execute(sql`UPDATE academy_settings SET removed_codes = array_append(removed_codes, ${c.code}) WHERE publisher_id = ${this.ctx.publisherId} AND NOT (${c.code} = ANY(removed_codes))`);
    await this.q.execute(sql`DELETE FROM academy_courses WHERE id = ${id}`);
    await this.audit.log('academy.course.delete', 'academy_course', id, `Removed academy course ${c.title}`);
    return { ok: true };
  }
  /** A full copy to edit: a school admin copies a library course for their school (the original is then hidden there). */
  async copyCourse(id: string) {
    const src = await this.manageGet(id);
    const school = this.owner();
    let code = src.code;
    for (let i = 2; await this.one(sql`SELECT 1 FROM academy_courses WHERE publisher_id = ${this.ctx.publisherId} AND school_id IS NOT DISTINCT FROM ${school}::uuid AND lower(code) = lower(${code})`); i++) code = `${src.code}-${i}`;
    const c = await this.one(sql`INSERT INTO academy_courses (publisher_id, school_id, copied_from, code, title, description, level, difficulty, audience, roles, stages, goals, hours, outcomes,
        prerequisites, mandatory, mode, pass_mark, lang, color, icon, assignment, created_by, sort)
      SELECT publisher_id, ${school}, id, ${code}, title, description, level, difficulty, audience, roles, stages, goals, hours, outcomes, prerequisites, mandatory, mode, pass_mark, lang, color, icon,
        assignment, ${this.ctx.userId}, sort FROM academy_courses WHERE id = ${id} RETURNING id, title`);
    for (const m of src.modules) {
      const nm = await this.one(sql`INSERT INTO academy_modules (publisher_id, school_id, course_id, sort, title, intro, objectives, case_study, activity, worksheet, journal, summary)
        VALUES (${this.ctx.publisherId}, ${school}, ${c.id}, ${m.sort}, ${m.title}, ${m.intro}, ${json(m.objectives)}::jsonb, ${m.caseStudy}, ${m.activity}, ${json(m.worksheet)}::jsonb, ${json(m.journal)}::jsonb, ${m.summary}) RETURNING id`);
      for (const l of m.lessons) await this.q.execute(sql`INSERT INTO academy_lessons (publisher_id, school_id, course_id, module_id, sort, title, kind, body, example, strategies, url, file_id, minutes)
        VALUES (${this.ctx.publisherId}, ${school}, ${c.id}, ${nm.id}, ${l.sort}, ${l.title}, ${l.kind}, ${l.body}, ${l.example}, ${json(l.strategies)}::jsonb, ${l.url}, ${l.fileId}, ${l.minutes})`);
      for (const x of m.questions) await this.copyQuestion(c.id, nm.id, x, school);
    }
    for (const x of src.final) await this.copyQuestion(c.id, null, x, school);
    if (school && !src.schoolId) await this.q.execute(sql`INSERT INTO academy_school_hidden (school_id, course_id, publisher_id) VALUES (${school}, ${id}, ${this.ctx.publisherId}) ON CONFLICT DO NOTHING`);
    await this.audit.log('academy.course.copy', 'academy_course', c.id, `Copied academy course ${src.title} to edit`);
    return c;
  }
  private copyQuestion(courseId: string, moduleId: string | null, x: any, school: string | null) {
    return this.q.execute(sql`INSERT INTO academy_questions (publisher_id, school_id, course_id, module_id, sort, kind, prompt, options, answer, explanation, points)
      VALUES (${this.ctx.publisherId}, ${school}, ${courseId}, ${moduleId}, ${x.sort}, ${x.kind}, ${x.prompt}, ${json(x.options)}::jsonb, ${json(x.answer)}::jsonb, ${x.explanation}, ${x.points})`);
  }
  async hide(courseId: string, hidden: boolean) {
    const c = await this.course(courseId);
    if (c.school_id) throw new BadRequestException('Only library courses can be hidden. Remove your own course instead.');
    if (hidden) await this.q.execute(sql`INSERT INTO academy_school_hidden (school_id, course_id, publisher_id) VALUES (${this.ctx.schoolId}, ${courseId}, ${this.ctx.publisherId}) ON CONFLICT DO NOTHING`);
    else await this.q.execute(sql`DELETE FROM academy_school_hidden WHERE school_id = ${this.ctx.schoolId} AND course_id = ${courseId}`);
    await this.audit.log(hidden ? 'academy.course.hide' : 'academy.course.show', 'academy_course', courseId, `${hidden ? 'Hid' : 'Showed'} ${c.title} for this school's teachers`);
    return { ok: true };
  }

  // ---------------------------------------------------------------- modules, lessons, questions
  async addModule(courseId: string, d: D.ModuleDto) {
    const c = await this.editable(courseId);
    const m = await this.one(sql`INSERT INTO academy_modules (publisher_id, school_id, course_id, sort, title, intro, objectives, case_study, activity, worksheet, journal, summary)
      VALUES (${this.ctx.publisherId}, ${c.school_id}, ${courseId}, (SELECT coalesce(max(sort), 0) + 1 FROM academy_modules WHERE course_id = ${courseId}), ${d.title.trim()}, ${d.intro ?? ''},
        ${json(d.objectives ?? [])}::jsonb, ${d.caseStudy ?? ''}, ${d.activity ?? ''}, ${json(d.worksheet ?? {})}::jsonb, ${json(d.journal ?? [])}::jsonb, ${d.summary ?? ''}) RETURNING id`);
    await this.touch(courseId); return m;
  }
  async updateModule(id: string, d: D.UpdateModuleDto) {
    const m = await this.moduleOf(id);
    await this.q.execute(sql`UPDATE academy_modules SET title = coalesce(${d.title?.trim() ?? null}, title), intro = coalesce(${d.intro ?? null}, intro), objectives = coalesce(${json(d.objectives)}::jsonb, objectives),
      case_study = coalesce(${d.caseStudy ?? null}, case_study), activity = coalesce(${d.activity ?? null}, activity), worksheet = coalesce(${json(d.worksheet)}::jsonb, worksheet),
      journal = coalesce(${json(d.journal)}::jsonb, journal), summary = coalesce(${d.summary ?? null}, summary) WHERE id = ${id}`);
    await this.touch(m.course_id); return { ok: true };
  }
  async deleteModule(id: string) { const m = await this.moduleOf(id); await this.q.execute(sql`DELETE FROM academy_modules WHERE id = ${id}`); await this.touch(m.course_id); return { ok: true }; }
  async orderModules(courseId: string, ids: string[]) {
    await this.editable(courseId);
    for (const [i, mid] of ids.entries()) await this.q.execute(sql`UPDATE academy_modules SET sort = ${i + 1} WHERE id = ${mid} AND course_id = ${courseId}`);
    await this.touch(courseId); return { ok: true };
  }
  private async lessonFields(kind: string, d: D.LessonDto | D.UpdateLessonDto, cur?: any) {
    const url = kind === 'VIDEO' || kind === 'LINK' ? checkUrl(kind, d.url !== undefined ? d.url : cur?.url) : null;
    if ((kind === 'PDF' || kind === 'PPT') && d.fileId) {
      const f = await this.one(sql`SELECT mime FROM academy_files WHERE id = ${d.fileId}`);
      if (!f) throw new BadRequestException('Upload the file again');
      if (kind === 'PDF' && f.mime !== 'application/pdf') throw new BadRequestException('Choose a PDF file');
      if (kind === 'PPT' && !f.mime.includes('presentation')) throw new BadRequestException('Choose a PowerPoint (.pptx) file');
    }
    return url;
  }
  async addLesson(moduleId: string, d: D.LessonDto) {
    const m = await this.moduleOf(moduleId); const c = await this.course(m.course_id);
    const kind = d.kind ?? 'TEXT'; const url = await this.lessonFields(kind, d);
    const l = await this.one(sql`INSERT INTO academy_lessons (publisher_id, school_id, course_id, module_id, sort, title, kind, body, example, strategies, url, file_id, minutes)
      VALUES (${this.ctx.publisherId}, ${c.school_id}, ${c.id}, ${moduleId}, (SELECT coalesce(max(sort), 0) + 1 FROM academy_lessons WHERE module_id = ${moduleId}), ${d.title.trim()}, ${kind},
        ${d.body ?? ''}, ${d.example ?? ''}, ${json(d.strategies ?? [])}::jsonb, ${url}, ${d.fileId ?? null}, ${d.minutes ?? 10}) RETURNING id`);
    await this.touch(c.id); return l;
  }
  async updateLesson(id: string, d: D.UpdateLessonDto) {
    const cur = await this.lessonOf(id); const kind = d.kind ?? cur.kind;
    const url = await this.lessonFields(kind, d, cur);
    await this.q.execute(sql`UPDATE academy_lessons SET title = coalesce(${d.title?.trim() ?? null}, title), kind = ${kind}, body = coalesce(${d.body ?? null}, body), example = coalesce(${d.example ?? null}, example),
      strategies = coalesce(${json(d.strategies)}::jsonb, strategies), url = ${url}, file_id = ${d.fileId !== undefined ? sql`${d.fileId}::uuid` : sql`file_id`}, minutes = coalesce(${d.minutes ?? null}::int, minutes) WHERE id = ${id}`);
    await this.touch(cur.course_id); return { ok: true };
  }
  async deleteLesson(id: string) { const l = await this.lessonOf(id); await this.q.execute(sql`DELETE FROM academy_lessons WHERE id = ${id}`); await this.touch(l.course_id); return { ok: true }; }
  async orderLessons(moduleId: string, ids: string[]) {
    const m = await this.moduleOf(moduleId);
    for (const [i, lid] of ids.entries()) await this.q.execute(sql`UPDATE academy_lessons SET sort = ${i + 1} WHERE id = ${lid} AND module_id = ${moduleId}`);
    await this.touch(m.course_id); return { ok: true };
  }
  /** Checks a question is complete and answerable before it is saved. */
  private checkQuestion(kind: string, options: any, answer: any) {
    const bad = (m: string) => { throw new BadRequestException(m); };
    if (kind === 'WRITTEN') return { options: [], answer: null };
    if (kind === 'TF') { if (answer !== 0 && answer !== 1) bad('Choose True or False as the right answer'); return { options: ['True', 'False'], answer }; }
    if (kind === 'MATCH') {
      const l = options?.left, r = options?.right;
      if (!Array.isArray(l) || !Array.isArray(r) || l.length < 2 || l.length !== r.length || l.length > 8) bad('A matching question needs 2–8 pairs');
      if (!Array.isArray(answer) || answer.length !== l.length || new Set(answer).size !== l.length || answer.some((x: any) => !Number.isInteger(x) || x < 0 || x >= r.length)) bad('Match every item to a different answer');
      if ([...l, ...r].some((x: any) => typeof x !== 'string' || !x.trim() || x.length > 300)) bad('Fill in every pair (up to 300 characters)');
      return { options: { left: l, right: r }, answer };
    }
    if (!Array.isArray(options) || options.length < 2 || options.length > 8 || options.some((x: any) => typeof x !== 'string' || !x.trim() || x.length > 400)) bad('Give 2–8 answer choices');
    if (kind === 'MULTI') {
      if (!Array.isArray(answer) || !answer.length || answer.some((x: any) => !Number.isInteger(x) || x < 0 || x >= options.length)) bad('Tick every right answer');
      return { options, answer: [...new Set(answer as number[])].sort() };
    }
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) bad('Choose the right answer');
    return { options, answer };
  }
  async addQuestion(courseId: string, d: D.QuestionDto) {
    const c = await this.editable(courseId);
    if (d.moduleId && !(await this.one(sql`SELECT 1 FROM academy_modules WHERE id = ${d.moduleId} AND course_id = ${courseId}`))) throw new BadRequestException('That module is not in this course');
    const v = this.checkQuestion(d.kind, d.options, d.answer);
    const x = await this.one(sql`INSERT INTO academy_questions (publisher_id, school_id, course_id, module_id, sort, kind, prompt, options, answer, explanation, points)
      VALUES (${this.ctx.publisherId}, ${c.school_id}, ${courseId}, ${d.moduleId ?? null}, (SELECT coalesce(max(sort), 0) + 1 FROM academy_questions WHERE course_id = ${courseId}),
        ${d.kind}, ${d.prompt.trim()}, ${json(v.options)}::jsonb, ${json(v.answer)}::jsonb, ${d.explanation ?? ''}, ${d.points ?? (d.kind === 'WRITTEN' ? 5 : 1)}) RETURNING id`);
    await this.touch(courseId); return x;
  }
  async updateQuestion(id: string, d: D.UpdateQuestionDto) {
    const x = await this.questionOf(id);
    const cur = await this.one(sql`SELECT kind, options, answer FROM academy_questions WHERE id = ${id}`);
    const kind = d.kind ?? cur.kind;
    const v = this.checkQuestion(kind, d.options !== undefined ? d.options : cur.options, d.answer !== undefined ? d.answer : cur.answer);
    await this.q.execute(sql`UPDATE academy_questions SET kind = ${kind}, prompt = coalesce(${d.prompt?.trim() ?? null}, prompt), options = ${json(v.options)}::jsonb, answer = ${json(v.answer)}::jsonb,
      explanation = coalesce(${d.explanation ?? null}, explanation), points = coalesce(${d.points ?? null}::int, points),
      module_id = ${d.moduleId !== undefined ? sql`${d.moduleId}::uuid` : sql`module_id`} WHERE id = ${id}`);
    await this.touch(x.course_id); return { ok: true };
  }
  async deleteQuestion(id: string) { const x = await this.questionOf(id); await this.q.execute(sql`DELETE FROM academy_questions WHERE id = ${id}`); await this.touch(x.course_id); return { ok: true }; }
  /** Every question the caller can manage, across courses (the question bank). */
  questionBank(f: { q?: string; kind?: string; courseId?: string }) {
    const school = this.isStaff ? null : this.ctx.schoolId;
    return this.rows(sql`SELECT x.id, x.kind, x.prompt, x.options, x.answer, x.explanation, x.points, x.module_id AS "moduleId", m.title AS module, c.id AS "courseId", c.code, c.title AS course,
        (c.school_id IS NULL) AS library
      FROM academy_questions x JOIN academy_courses c ON c.id = x.course_id LEFT JOIN academy_modules m ON m.id = x.module_id
      WHERE ${school ? sql`c.school_id = ${school}` : sql`c.school_id IS NULL`}
        AND (${f.kind ?? null}::text IS NULL OR x.kind = ${f.kind ?? null}) AND (${f.courseId ?? null}::uuid IS NULL OR c.id = ${f.courseId ?? null}::uuid)
        AND (${f.q ?? null}::text IS NULL OR x.prompt ILIKE '%' || ${f.q ?? null} || '%')
      ORDER BY c.level, c.code, m.sort NULLS LAST, x.sort LIMIT 1000`);
  }

  // ---------------------------------------------------------------- files
  async upload(file: Express.Multer.File | undefined, purpose: 'content' | 'submission') {
    if (!file?.buffer?.length) throw new BadRequestException('Choose a file');
    if (file.buffer.length > FILE_MAX) throw new BadRequestException('The file is too big (up to 15 MB)');
    const mime = fileType(file.buffer, file.originalname || '');
    if (!mime) throw new BadRequestException('Use a PDF, PowerPoint (.pptx), Word (.docx), Excel (.xlsx), JPG, PNG or WebP file');
    if (purpose === 'content' && !this.isStaff && !this.isSchoolAdmin) throw new ForbiddenException();
    const school = purpose === 'content' && this.isStaff ? null : this.ctx.schoolId;
    const name = (file.originalname || 'file').replace(/[\\/\r\n"]/g, '_').slice(0, 160);
    const f = await this.one(sql`INSERT INTO academy_files (publisher_id, school_id, owner_id, name, mime, size, data)
      VALUES (${this.ctx.publisherId}, ${school}, ${this.ctx.userId}, ${name}, ${mime}, ${file.buffer.length}, ${file.buffer}) RETURNING id, name, mime, size`);
    return f;
  }
  async file(id: string) {
    const f = await this.one(sql`SELECT name, mime, data, owner_id FROM academy_files WHERE id = ${id}`);
    if (!f) throw new NotFoundException('File not found');
    // assignment files: only their owner, school admins and publisher staff
    const content = await this.one(sql`SELECT 1 FROM academy_lessons WHERE file_id = ${id} UNION ALL SELECT 1 FROM academy_courses WHERE thumb_file_id = ${id} LIMIT 1`);
    if (!content && f.owner_id !== this.ctx.userId && !this.isStaff && !this.isSchoolAdmin) throw new NotFoundException('File not found');
    return f;
  }

  // ================================================================ learners
  private visible(alias = 'c') {
    const school = this.ctx.schoolId;
    const c = sql.raw(alias);
    return sql`${c}.status = 'PUBLISHED' AND ((${c}.school_id IS NULL AND NOT EXISTS (SELECT 1 FROM academy_school_hidden h WHERE h.course_id = ${c}.id AND h.school_id = ${school}::uuid))
      OR ${c}.school_id = ${school}::uuid)`;
  }
  async profile(userId = this.ctx.userId) {
    const p = await this.one(sql`SELECT role, stage, department, goals FROM academy_profiles WHERE user_id = ${userId}`);
    return p ?? { role: '', stage: '', department: '', goals: [] };
  }
  async saveProfile(d: D.ProfileDto) {
    await this.q.execute(sql`INSERT INTO academy_profiles (user_id, publisher_id, school_id, role, stage, department, goals)
      VALUES (${this.ctx.userId}, ${this.ctx.publisherId}, ${this.ctx.schoolId}, ${d.role ?? ''}, ${d.stage ?? ''}, ${d.department ?? ''}, ${pgArr(d.goals ?? [])}::text[])
      ON CONFLICT (user_id) DO UPDATE SET role = coalesce(${d.role ?? null}, academy_profiles.role), stage = coalesce(${d.stage ?? null}, academy_profiles.stage),
        department = coalesce(${d.department ?? null}, academy_profiles.department), goals = coalesce(${pgArr(d.goals)}::text[], academy_profiles.goals), updated_at = now()`);
    return this.profile();
  }
  /** Courses assigned to one person by their school: by person, department or everyone. */
  private async assigned(userId: string, dept: string) {
    if (!this.ctx.schoolId) return new Map<string, { mandatory: boolean; due: string | null }>();
    const rs = await this.rows(sql`SELECT r.course_id, bool_or(r.mandatory) AS mandatory, min(r.due_on)::text AS due FROM academy_assign_rules r
      WHERE r.school_id = ${this.ctx.schoolId} AND (r.target = 'ALL' OR (r.target = 'USER' AND r.target_value = ${userId}) OR (r.target = 'DEPARTMENT' AND lower(r.target_value) = lower(${dept}) AND ${dept} <> ''))
      GROUP BY r.course_id`);
    return new Map(rs.map((r) => [r.course_id as string, { mandatory: r.mandatory as boolean, due: r.due as string | null }]));
  }
  /** Every visible course with the caller's progress, assignment and rating. */
  async catalogue() {
    const me = this.ctx.userId;
    const list = await this.rows(sql`SELECT c.id, c.code, c.title, c.description, c.level, c.difficulty, c.audience, c.roles, c.stages, c.goals, c.hours, c.mandatory AS "suggested", c.color, c.icon,
        c.thumb_file_id AS "thumbFileId", c.lang, c.mode, c.school_id AS "schoolId",
        (SELECT count(*) FROM academy_modules m WHERE m.course_id = c.id)::int AS modules,
        (SELECT count(*) FROM academy_lessons l WHERE l.course_id = c.id)::int AS lessons,
        (SELECT count(*) FROM academy_progress p WHERE p.course_id = c.id AND p.user_id = ${me})::int AS done,
        e.started_at AS "startedAt", e.completed_at AS "completedAt", e.last_at AS "lastAt",
        (SELECT round(avg(stars), 1) FROM academy_reviews r WHERE r.course_id = c.id)::float AS rating,
        (SELECT count(*) FROM academy_reviews r WHERE r.course_id = c.id)::int AS ratings
      FROM academy_courses c LEFT JOIN academy_enrolments e ON e.course_id = c.id AND e.user_id = ${me}
      WHERE ${this.visible()} ORDER BY c.level, c.sort, c.code`);
    const p = await this.profile();
    const asg = await this.assigned(me, p.department);
    return list.map((c) => {
      const a = asg.get(c.id);
      return { ...c, hours: Number(c.hours), progress: c.completedAt ? 100 : c.lessons ? Math.round((c.done / c.lessons) * 100) : 0,
        assigned: !!a, mandatory: !!a?.mandatory, due: a?.due ?? null, match: this.score(c, p) };
    });
  }
  /** How well a course fits the person's role, stage and goals (0 = no particular fit). */
  private score(c: any, p: { role: string; stage: string; goals: string[] }) {
    let s = 0;
    if (p.role && c.roles?.includes(p.role)) s += 3;
    if (p.stage && (c.stages?.includes(p.stage) || c.stages?.includes('ALL'))) s += 1;
    s += 2 * (p.goals ?? []).filter((g) => c.goals?.includes(g)).length;
    const band = SUPPORT.includes(p.role) || TEACHERS.includes(p.role) ? [1, 2] : MIDDLE.includes(p.role) ? [2, 3] : SENIOR.includes(p.role) ? [3, 2] : [1];
    if (band[0] === c.level) s += 2; else if (band.includes(c.level)) s += 1;
    return s;
  }
  async dashboard() {
    const all = await this.catalogue();
    const p = await this.profile();
    const certs = await this.myCertificates();
    const results = await this.rows(sql`SELECT a.id, a.score, a.status, a.feedback, a.created_at AS "at", a.graded_at AS "gradedAt", c.title AS course, c.id AS "courseId", m.title AS module
      FROM academy_attempts a JOIN academy_courses c ON c.id = a.course_id LEFT JOIN academy_modules m ON m.id = a.module_id
      WHERE a.user_id = ${this.ctx.userId} ORDER BY a.created_at DESC LIMIT 30`);
    const subs = await this.rows(sql`SELECT s.status, s.feedback, s.updated_at AS "at", c.title AS course, c.id AS "courseId" FROM academy_submissions s JOIN academy_courses c ON c.id = s.course_id
      WHERE s.user_id = ${this.ctx.userId} ORDER BY s.updated_at DESC`);
    const open = all.filter((c) => !c.completedAt);
    const recommended = open.filter((c) => !c.assigned && !c.startedAt && c.match > 0).sort((a, b) => b.match - a.match || a.level - b.level).slice(0, 6);
    const ladder = [
      { key: 'SUPPORT', label: 'Support staff', roles: SUPPORT }, { key: 'TEACHER', label: 'Classroom teacher', roles: TEACHERS },
      { key: 'MIDDLE', label: 'Middle leader', roles: MIDDLE }, { key: 'SENIOR', label: 'Senior leader', roles: SENIOR },
    ];
    const at = Math.max(0, ladder.findIndex((s) => s.roles.includes(p.role)));
    const pathway = ladder.map((s, i) => {
      const cs = all.filter((c) => c.roles?.some((r: string) => s.roles.includes(r)) && (i === 0 ? c.level === 1 : i === 1 ? c.level <= 2 : c.level >= 2));
      return { key: s.key, label: s.label, current: i === at && !!p.role, courses: cs.map((c) => ({ id: c.id, code: c.code, title: c.title, level: c.level, done: !!c.completedAt })) };
    });
    return {
      profile: p, assigned: all.filter((c) => c.assigned), inProgress: open.filter((c) => c.startedAt), completed: all.filter((c) => c.completedAt), recommended,
      hours: certs.reduce((s, c) => s + Number(c.hours), 0), certificates: certs, results, submissions: subs, pathway,
      mandatoryLeft: all.filter((c) => c.mandatory && !c.completedAt).length,
    };
  }
  /** The learner's view of a course: everything but the answer keys. */
  async learn(id: string) {
    const c = await this.one(sql`SELECT * FROM academy_courses c WHERE c.id = ${id} AND ${this.visible()}`);
    if (!c) throw new NotFoundException('Course not found');
    const me = this.ctx.userId;
    const modules = await this.rows(sql`SELECT id, sort, title, intro, objectives, case_study AS "caseStudy", activity, worksheet, journal, summary FROM academy_modules WHERE course_id = ${id} ORDER BY sort`);
    const lessons = await this.rows(sql`SELECT l.id, l.module_id AS "moduleId", l.title, l.kind, l.body, l.example, l.strategies, l.url, l.file_id AS "fileId", f.name AS "fileName", f.mime AS "fileMime", l.minutes,
        p.completed_at AS "completedAt" FROM academy_lessons l LEFT JOIN academy_files f ON f.id = l.file_id
        LEFT JOIN academy_progress p ON p.lesson_id = l.id AND p.user_id = ${me} WHERE l.course_id = ${id} ORDER BY l.sort`);
    const qs = await this.rows(sql`SELECT id, module_id AS "moduleId", kind, prompt, options, points FROM academy_questions WHERE course_id = ${id} ORDER BY sort`);
    const attempts = await this.rows(sql`SELECT id, module_id AS "moduleId", score, status, feedback, marks, created_at AS "at" FROM academy_attempts WHERE user_id = ${me} AND course_id = ${id} ORDER BY created_at`);
    const enrol = await this.one(sql`SELECT started_at AS "startedAt", last_lesson_id AS "lastLessonId", completed_at AS "completedAt" FROM academy_enrolments WHERE user_id = ${me} AND course_id = ${id}`);
    const sub = await this.one(sql`SELECT s.text, s.file_id AS "fileId", f.name AS "fileName", s.status, s.feedback, s.updated_at AS "at" FROM academy_submissions s LEFT JOIN academy_files f ON f.id = s.file_id
      WHERE s.user_id = ${me} AND s.course_id = ${id}`);
    const notes = await this.rows(sql`SELECT id, module_id AS "moduleId", lesson_id AS "lessonId", kind, prompt, text, updated_at AS "at" FROM academy_notes WHERE user_id = ${me} AND course_id = ${id} ORDER BY created_at`);
    const review = await this.one(sql`SELECT stars, text FROM academy_reviews WHERE user_id = ${me} AND course_id = ${id}`);
    const reviews = await this.rows(sql`SELECT r.stars, r.text, r.created_at AS "at", u.display_name AS name FROM academy_reviews r JOIN users u ON u.id = r.user_id
      WHERE r.course_id = ${id} AND r.text <> '' ORDER BY r.created_at DESC LIMIT 20`);
    const rating = await this.one(sql`SELECT round(avg(stars), 1)::float AS avg, count(*)::int AS n FROM academy_reviews WHERE course_id = ${id}`);
    const cert = await this.one(sql`SELECT id, number FROM academy_certificates WHERE user_id = ${me} AND course_id = ${id} AND revoked_at IS NULL`);
    const pass = c.pass_mark ?? (await this.settings()).passMark;
    /** the attempt that counts: a pass (best score), else one waiting to be marked, else the latest */
    const best = (mid: string | null) => {
      const list = attempts.filter((a) => a.moduleId === mid);
      return list.filter((a) => a.status === 'PASSED').sort((a, b) => b.score - a.score)[0] ?? list.find((a) => a.status === 'PENDING') ?? list.at(-1) ?? null;
    };

    // sequential courses: a lesson opens when everything before it (including earlier module quizzes) is done
    let open = true;
    const outModules = modules.map((m) => {
      const ls = lessons.filter((l) => l.moduleId === m.id).map((l) => { const locked = c.mode === 'SEQUENTIAL' && !open; if (!l.completedAt) open = false; return { ...l, locked }; });
      const quiz = qs.filter((x) => x.moduleId === m.id);
      const b = quiz.length ? best(m.id) : null;
      const quizLocked = c.mode === 'SEQUENTIAL' && ls.some((l) => !l.completedAt);
      if (quiz.length && b?.status !== 'PASSED' && c.mode === 'SEQUENTIAL') open = false;
      return { ...m, lessons: ls, quiz, quizLocked, quizResult: b };
    });
    const final = qs.filter((x) => !x.moduleId);
    const allLessons = lessons.every((l) => l.completedAt);
    const allQuizzes = outModules.every((m) => !m.quiz.length || m.quizResult?.status === 'PASSED');
    const steps = lessons.length + outModules.filter((m) => m.quiz.length).length + (final.length ? 1 : 0) + (c.assignment?.title ? 1 : 0);
    const stepsDone = lessons.filter((l) => l.completedAt).length + outModules.filter((m) => m.quizResult?.status === 'PASSED').length
      + (final.length && best(null)?.status === 'PASSED' ? 1 : 0) + (c.assignment?.title && sub?.status === 'APPROVED' ? 1 : 0);
    const policies = await this.rows(sql`SELECT id, region, topic, title, body, source, verified_at AS "verifiedAt" FROM academy_policies
      WHERE status = 'PUBLISHED' AND (school_id IS NULL OR school_id = ${this.ctx.schoolId}::uuid) ORDER BY region, title`);
    return {
      ...this.courseOut(c), passMark: pass, modules: outModules, final, finalLocked: !allLessons || !allQuizzes, finalResult: final.length ? best(null) : null,
      enrolment: enrol ?? null, submission: sub ?? null, notes, review: review ?? null, reviews, rating, certificate: cert ?? null,
      progress: enrol?.completedAt ? 100 : steps ? Math.round((stepsDone / steps) * 100) : 0, policies: (c.goals as string[]).includes('WELLBEING') || c.level === 3 ? policies : [],
    };
  }
  private async enrol(courseId: string, lessonId?: string) {
    await this.q.execute(sql`INSERT INTO academy_enrolments (user_id, course_id, publisher_id, school_id, last_lesson_id)
      VALUES (${this.ctx.userId}, ${courseId}, ${this.ctx.publisherId}, ${this.ctx.schoolId}, ${lessonId ?? null})
      ON CONFLICT (user_id, course_id) DO UPDATE SET last_lesson_id = coalesce(${lessonId ?? null}::uuid, academy_enrolments.last_lesson_id), last_at = now()`);
  }
  async start(courseId: string) {
    const c = await this.one(sql`SELECT id FROM academy_courses c WHERE c.id = ${courseId} AND ${this.visible()}`);
    if (!c) throw new NotFoundException('Course not found');
    await this.enrol(courseId); return { ok: true };
  }
  private async lessonFor(lessonId: string) {
    const l = await this.one(sql`SELECT l.id, l.course_id FROM academy_lessons l JOIN academy_courses c ON c.id = l.course_id WHERE l.id = ${lessonId} AND ${this.visible()}`);
    if (!l) throw new NotFoundException('Lesson not found');
    return l;
  }
  /** Remembers where the teacher is, so they can carry on later. */
  async openLesson(lessonId: string) { const l = await this.lessonFor(lessonId); await this.enrol(l.course_id, lessonId); return { ok: true }; }
  async completeLesson(lessonId: string) {
    const l = await this.lessonFor(lessonId);
    const course = await this.learn(l.course_id);
    const les = course.modules.flatMap((m: any) => m.lessons).find((x: any) => x.id === lessonId);
    if (les?.locked) throw new BadRequestException('Finish the earlier lessons and module quizzes first');
    await this.enrol(l.course_id, lessonId);
    await this.q.execute(sql`INSERT INTO academy_progress (user_id, lesson_id, course_id, publisher_id, school_id) VALUES (${this.ctx.userId}, ${lessonId}, ${l.course_id}, ${this.ctx.publisherId}, ${this.ctx.schoolId})
      ON CONFLICT DO NOTHING`);
    return { ok: true, completed: await this.tryComplete(this.ctx.userId, l.course_id) };
  }
  /** Marks a module quiz (moduleId) or the final assessment (moduleId = null). */
  async submitAnswers(courseId: string, moduleId: string | null, answers: Record<string, unknown>) {
    const course = await this.learn(courseId);
    if (moduleId) {
      const m = course.modules.find((x: any) => x.id === moduleId);
      if (!m || !m.quiz.length) throw new NotFoundException('Quiz not found');
      if (m.quizLocked) throw new BadRequestException('Finish this module\'s lessons first');
    } else {
      if (!course.final.length) throw new NotFoundException('This course has no final assessment');
      if (course.finalLocked) throw new BadRequestException('Finish every lesson and module quiz before the final assessment');
      if (course.finalResult?.status === 'PENDING') throw new BadRequestException('Your last attempt is waiting to be marked');
    }
    const qs = await this.rows(sql`SELECT id, kind, options, answer, explanation, points FROM academy_questions WHERE course_id = ${courseId} AND module_id IS NOT DISTINCT FROM ${moduleId}::uuid ORDER BY sort`);
    if (qs.some((x) => answers[x.id] === undefined || answers[x.id] === null || answers[x.id] === '')) throw new BadRequestException('Answer every question');
    const marks: Record<string, number | null> = {}; let got = 0; let total = 0; let manual = false;
    for (const x of qs) {
      total += x.points;
      const m = markOne(x, answers[x.id]);
      if (m === null) { manual = true; marks[x.id] = null; if (typeof answers[x.id] !== 'string' || String(answers[x.id]).trim().length < 20) throw new BadRequestException('Write at least a few sentences for each written answer'); }
      else { marks[x.id] = m; got += m; }
    }
    const score = total ? Math.round((got / total) * 100) : 0;
    const status = manual ? 'PENDING' : score >= course.passMark ? 'PASSED' : 'FAILED';
    const a = await this.one(sql`INSERT INTO academy_attempts (user_id, course_id, module_id, publisher_id, school_id, answers, marks, score, status)
      VALUES (${this.ctx.userId}, ${courseId}, ${moduleId}, ${this.ctx.publisherId}, ${this.ctx.schoolId}, ${json(answers)}::jsonb, ${json(marks)}::jsonb, ${manual ? null : score}, ${status}) RETURNING id`);
    await this.enrol(courseId);
    const completed = status === 'PASSED' ? await this.tryComplete(this.ctx.userId, courseId) : false;
    return {
      id: a.id, status, score: manual ? null : score, pass: course.passMark, completed,
      results: qs.map((x) => ({ id: x.id, marks: marks[x.id], points: x.points, correct: marks[x.id] === null ? null : marks[x.id] === x.points, answer: status === 'FAILED' ? undefined : x.answer, explanation: x.explanation })),
    };
  }
  async submitWork(courseId: string, d: D.SubmissionDto) {
    const c = await this.one(sql`SELECT id, assignment FROM academy_courses c WHERE c.id = ${courseId} AND ${this.visible()}`);
    if (!c?.assignment?.title) throw new NotFoundException('This course has no practical assignment');
    if (!d.text?.trim() && !d.fileId) throw new BadRequestException('Write your answer or attach a file');
    if (d.fileId && !(await this.one(sql`SELECT 1 FROM academy_files WHERE id = ${d.fileId} AND owner_id = ${this.ctx.userId}`))) throw new BadRequestException('Upload the file again');
    const cur = await this.one(sql`SELECT status FROM academy_submissions WHERE user_id = ${this.ctx.userId} AND course_id = ${courseId}`);
    if (cur?.status === 'APPROVED') throw new BadRequestException('Your assignment has already been approved');
    await this.q.execute(sql`INSERT INTO academy_submissions (user_id, course_id, publisher_id, school_id, text, file_id) VALUES (${this.ctx.userId}, ${courseId}, ${this.ctx.publisherId}, ${this.ctx.schoolId}, ${d.text ?? ''}, ${d.fileId ?? null})
      ON CONFLICT (user_id, course_id) DO UPDATE SET text = excluded.text, file_id = coalesce(excluded.file_id, academy_submissions.file_id), status = 'SUBMITTED', updated_at = now()`);
    await this.enrol(courseId);
    return { ok: true };
  }
  // ---------------------------------------------------------------- notes, bookmarks, journal, reviews
  async addNote(d: D.NoteDto) {
    await this.learn(d.courseId);
    if (d.kind === 'BOOKMARK' && d.lessonId) {
      const ex = await this.one(sql`SELECT id FROM academy_notes WHERE user_id = ${this.ctx.userId} AND lesson_id = ${d.lessonId} AND kind = 'BOOKMARK'`);
      if (ex) { await this.q.execute(sql`DELETE FROM academy_notes WHERE id = ${ex.id}`); return { removed: true }; }
    }
    if (d.kind === 'JOURNAL' && d.moduleId && d.prompt !== undefined && d.prompt !== null) {
      const ex = await this.one(sql`SELECT id FROM academy_notes WHERE user_id = ${this.ctx.userId} AND module_id = ${d.moduleId} AND kind = 'JOURNAL' AND prompt = ${d.prompt}`);
      if (ex) { await this.q.execute(sql`UPDATE academy_notes SET text = ${d.text ?? ''}, updated_at = now() WHERE id = ${ex.id}`); return { id: ex.id }; }
    }
    return this.one(sql`INSERT INTO academy_notes (user_id, publisher_id, course_id, module_id, lesson_id, kind, prompt, text)
      VALUES (${this.ctx.userId}, ${this.ctx.publisherId}, ${d.courseId}, ${d.moduleId ?? null}, ${d.lessonId ?? null}, ${d.kind}, ${d.prompt ?? null}, ${d.text ?? ''}) RETURNING id`);
  }
  async updateNote(id: string, text: string) {
    const n = await this.one(sql`UPDATE academy_notes SET text = ${text}, updated_at = now() WHERE id = ${id} AND user_id = ${this.ctx.userId} RETURNING id`);
    if (!n) throw new NotFoundException('Note not found'); return n;
  }
  async deleteNote(id: string) { await this.q.execute(sql`DELETE FROM academy_notes WHERE id = ${id} AND user_id = ${this.ctx.userId}`); return { ok: true }; }
  myNotes() {
    return this.rows(sql`SELECT n.id, n.kind, n.text, n.prompt, n.updated_at AS "at", c.id AS "courseId", c.title AS course, m.title AS module, l.title AS lesson, n.lesson_id AS "lessonId"
      FROM academy_notes n JOIN academy_courses c ON c.id = n.course_id LEFT JOIN academy_modules m ON m.id = n.module_id LEFT JOIN academy_lessons l ON l.id = n.lesson_id
      WHERE n.user_id = ${this.ctx.userId} ORDER BY n.updated_at DESC LIMIT 500`);
  }
  async review(courseId: string, d: D.ReviewDto) {
    const e = await this.one(sql`SELECT 1 FROM academy_enrolments WHERE user_id = ${this.ctx.userId} AND course_id = ${courseId}`);
    if (!e) throw new BadRequestException('Start the course before rating it');
    await this.q.execute(sql`INSERT INTO academy_reviews (user_id, course_id, publisher_id, school_id, stars, text) VALUES (${this.ctx.userId}, ${courseId}, ${this.ctx.publisherId}, ${this.ctx.schoolId}, ${d.stars}, ${d.text ?? ''})
      ON CONFLICT (user_id, course_id) DO UPDATE SET stars = excluded.stars, text = excluded.text, created_at = now()`);
    return { ok: true };
  }

  // ================================================================ completion and certificates
  /** When everything is done (lessons, module quizzes, final assessment, practical assignment), the course is complete and a certificate is issued. */
  async tryComplete(userId: string, courseId: string): Promise<boolean> {
    const c = await this.one(sql`SELECT id, code, title, hours, assignment, school_id FROM academy_courses WHERE id = ${courseId}`);
    if (!c) return false;
    const r = await this.one(sql`SELECT
        (SELECT count(*) FROM academy_lessons WHERE course_id = ${courseId})::int AS lessons,
        (SELECT count(*) FROM academy_progress WHERE course_id = ${courseId} AND user_id = ${userId})::int AS done,
        (SELECT count(DISTINCT module_id) FROM academy_questions WHERE course_id = ${courseId} AND module_id IS NOT NULL)::int AS quizzes,
        (SELECT count(DISTINCT module_id) FROM academy_attempts WHERE course_id = ${courseId} AND user_id = ${userId} AND module_id IS NOT NULL AND status = 'PASSED'
          AND module_id IN (SELECT module_id FROM academy_questions WHERE course_id = ${courseId}))::int AS passed,
        EXISTS (SELECT 1 FROM academy_questions WHERE course_id = ${courseId} AND module_id IS NULL) AS has_final,
        EXISTS (SELECT 1 FROM academy_attempts WHERE course_id = ${courseId} AND user_id = ${userId} AND module_id IS NULL AND status = 'PASSED') AS final_ok,
        EXISTS (SELECT 1 FROM academy_submissions WHERE course_id = ${courseId} AND user_id = ${userId} AND status = 'APPROVED') AS work_ok`);
    const ok = r.lessons > 0 && r.done >= r.lessons && r.passed >= r.quizzes && (!r.has_final || r.final_ok) && (!c.assignment?.title || r.work_ok);
    if (!ok) return false;
    const u = await this.one(sql`SELECT u.display_name AS name, u.school_id, s.name AS school FROM users u LEFT JOIN schools s ON s.id = u.school_id WHERE u.id = ${userId}`);
    const fin = await this.one(sql`SELECT max(score)::int AS s FROM academy_attempts WHERE course_id = ${courseId} AND user_id = ${userId} AND module_id IS NULL AND status = 'PASSED'`);
    await this.q.execute(sql`UPDATE academy_enrolments SET completed_at = coalesce(completed_at, now()) WHERE user_id = ${userId} AND course_id = ${courseId}`);
    const has = await this.one(sql`SELECT 1 FROM academy_certificates WHERE user_id = ${userId} AND course_id = ${courseId}`);
    if (!has) {
      for (let i = 0; i < 5; i++) {
        const number = `KGA-${new Date().getFullYear()}-${randomBytes(4).toString('hex').toUpperCase()}`;
        const ins = await this.one(sql`INSERT INTO academy_certificates (number, publisher_id, school_id, user_id, course_id, teacher_name, course_title, course_code, hours, school_name, score)
          VALUES (${number}, ${this.ctx.publisherId}, ${u?.school_id ?? null}, ${userId}, ${courseId}, ${u?.name ?? ''}, ${c.title}, ${c.code}, ${c.hours}, ${u?.school ?? ''}, ${fin?.s ?? null})
          ON CONFLICT DO NOTHING RETURNING id`);
        if (ins) break;
      }
    }
    return true;
  }
  myCertificates(userId = this.ctx.userId) {
    return this.rows(sql`SELECT id, number, course_id AS "courseId", course_title AS course, course_code AS code, hours::float AS hours, issued_at AS "issuedAt", school_name AS school, score, teacher_name AS name
      FROM academy_certificates WHERE user_id = ${userId} AND revoked_at IS NULL ORDER BY issued_at DESC`);
  }
  async certificate(id: string) {
    const c = await this.one(sql`SELECT id, number, user_id AS "userId", teacher_name AS name, course_title AS course, course_code AS code, hours::float AS hours, school_name AS school, issued_at AS "issuedAt",
        revoked_at AS "revokedAt", score FROM academy_certificates WHERE id = ${id}`);
    if (!c || (c.userId !== this.ctx.userId && !this.isStaff && !this.isSchoolAdmin)) throw new NotFoundException('Certificate not found');
    return { ...c, settings: await this.settings() };
  }
  async verify(number: string) {
    const r = (await this.db.root.execute(sql`SELECT * FROM academy_verify(${String(number).slice(0, 40)})`)).rows[0] as any;
    if (!r) return { found: false };
    return { found: true, valid: !r.revoked, number: r.number, name: r.teacher_name, course: r.course_title, code: r.course_code, hours: Number(r.hours), school: r.school_name, issuedAt: r.issued_at, academy: r.academy };
  }
  async revoke(id: string, revoked: boolean) {
    const c = await this.one(sql`UPDATE academy_certificates SET revoked_at = ${revoked ? sql`now()` : sql`NULL`} WHERE id = ${id} RETURNING number`);
    if (!c) throw new NotFoundException('Certificate not found');
    await this.audit.log(revoked ? 'academy.certificate.revoke' : 'academy.certificate.restore', 'academy_certificate', id, `${revoked ? 'Withdrew' : 'Restored'} certificate ${c.number}`);
    return { ok: true };
  }

  // ================================================================ marking
  async gradingQueue() {
    const where = this.isStaff ? sql`x.school_id IS NULL` : sql`x.school_id = ${this.ctx.schoolId}`;
    const attempts = await this.rows(sql`SELECT x.id, x.created_at AS "at", x.answers, x.marks, u.display_name AS teacher, c.id AS "courseId", c.title AS course, c.pass_mark AS "passMark"
      FROM academy_attempts x JOIN users u ON u.id = x.user_id JOIN academy_courses c ON c.id = x.course_id WHERE ${where} AND x.status = 'PENDING' ORDER BY x.created_at`);
    for (const a of attempts) a.questions = await this.rows(sql`SELECT id, kind, prompt, options, answer, points, explanation FROM academy_questions WHERE course_id = ${a.courseId} AND module_id IS NULL ORDER BY sort`);
    const work = await this.rows(sql`SELECT x.id, x.updated_at AS "at", x.text, x.file_id AS "fileId", f.name AS "fileName", x.status, u.display_name AS teacher, c.id AS "courseId", c.title AS course, c.assignment
      FROM academy_submissions x JOIN users u ON u.id = x.user_id JOIN academy_courses c ON c.id = x.course_id LEFT JOIN academy_files f ON f.id = x.file_id
      WHERE ${where} AND x.status = 'SUBMITTED' ORDER BY x.updated_at`);
    return { attempts, work };
  }
  private async gradable(table: 'academy_attempts' | 'academy_submissions', id: string) {
    const x = await this.one(sql`SELECT * FROM ${sql.raw(table)} WHERE id = ${id}`);
    if (!x || (this.isStaff ? x.school_id !== null : x.school_id !== this.ctx.schoolId)) throw new NotFoundException('Not found');
    if (x.user_id === this.ctx.userId) throw new ForbiddenException('You cannot mark your own work');
    return x;
  }
  async gradeAttempt(id: string, d: D.GradeAttemptDto) {
    const a = await this.gradable('academy_attempts', id);
    if (a.status !== 'PENDING') throw new BadRequestException('This attempt has already been marked');
    const qs = await this.rows(sql`SELECT id, kind, points FROM academy_questions WHERE course_id = ${a.course_id} AND module_id IS NOT DISTINCT FROM ${a.module_id}::uuid`);
    const marks = { ...(a.marks ?? {}) } as Record<string, number | null>; let got = 0; let total = 0;
    for (const x of qs) {
      total += x.points;
      if (x.kind === 'WRITTEN') {
        const m = Number(d.marks[x.id]);
        if (!Number.isFinite(m) || m < 0 || m > x.points) throw new BadRequestException(`Give each written answer 0–${x.points} marks`);
        marks[x.id] = m;
      }
      got += Number(marks[x.id] ?? 0);
    }
    const c = await this.one(sql`SELECT pass_mark FROM academy_courses WHERE id = ${a.course_id}`);
    const pass = c?.pass_mark ?? (await this.settings()).passMark;
    const score = total ? Math.round((got / total) * 100) : 0;
    const status = score >= pass ? 'PASSED' : 'FAILED';
    await this.q.execute(sql`UPDATE academy_attempts SET marks = ${json(marks)}::jsonb, score = ${score}, status = ${status}, feedback = ${d.feedback ?? ''}, graded_by = ${this.ctx.userId}, graded_at = now() WHERE id = ${id}`);
    if (status === 'PASSED') await this.tryComplete(a.user_id, a.course_id);
    await this.audit.log('academy.attempt.mark', 'academy_attempt', id, `Marked a final assessment: ${score}% (${status.toLowerCase()})`);
    return { score, status };
  }
  async gradeWork(id: string, d: D.GradeSubmissionDto) {
    const s = await this.gradable('academy_submissions', id);
    if (d.status === 'REDO' && !d.feedback?.trim()) throw new BadRequestException('Tell the teacher what to improve');
    await this.q.execute(sql`UPDATE academy_submissions SET status = ${d.status}, feedback = ${d.feedback ?? ''}, graded_by = ${this.ctx.userId}, graded_at = now(), updated_at = now() WHERE id = ${id}`);
    if (d.status === 'APPROVED') await this.tryComplete(s.user_id, s.course_id);
    await this.audit.log('academy.assignment.mark', 'academy_submission', id, d.status === 'APPROVED' ? 'Approved a practical assignment' : 'Asked for a practical assignment to be improved');
    return { ok: true };
  }

  // ================================================================ school admin
  async staff() {
    const s = this.ctx.schoolId;
    const people = await this.rows(sql`SELECT u.id, u.display_name AS name, u.username, u.designation, coalesce(p.role, '') AS role, coalesce(p.stage, '') AS stage, coalesce(p.department, '') AS department
      FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = 'TEACHER' LEFT JOIN academy_profiles p ON p.user_id = u.id
      WHERE u.school_id = ${s} AND u.status = 'ACTIVE' ORDER BY u.display_name`);
    return people;
  }
  async setStaff(userId: string, d: D.StaffDto) {
    const u = await this.one(sql`SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = 'TEACHER' WHERE u.id = ${userId} AND u.school_id = ${this.ctx.schoolId}`);
    if (!u) throw new NotFoundException('Teacher not found');
    await this.q.execute(sql`INSERT INTO academy_profiles (user_id, publisher_id, school_id, role, stage, department) VALUES (${userId}, ${this.ctx.publisherId}, ${this.ctx.schoolId}, ${d.role ?? ''}, ${d.stage ?? ''}, ${d.department?.trim() ?? ''})
      ON CONFLICT (user_id) DO UPDATE SET role = coalesce(${d.role ?? null}, academy_profiles.role), stage = coalesce(${d.stage ?? null}, academy_profiles.stage),
        department = coalesce(${d.department?.trim() ?? null}, academy_profiles.department), updated_at = now()`);
    return { ok: true };
  }
  rules() {
    return this.rows(sql`SELECT r.id, r.course_id AS "courseId", c.title AS course, c.code, r.target, r.target_value AS value, r.mandatory, r.due_on::text AS "dueOn", r.created_at AS "at",
        CASE WHEN r.target = 'USER' THEN (SELECT display_name FROM users WHERE id::text = r.target_value) END AS "userName"
      FROM academy_assign_rules r JOIN academy_courses c ON c.id = r.course_id WHERE r.school_id = ${this.ctx.schoolId} ORDER BY c.level, c.code, r.target`);
  }
  async assign(d: D.AssignDto) {
    const c = await this.one(sql`SELECT id, title FROM academy_courses c WHERE c.id = ${d.courseId} AND ${this.visible()}`);
    if (!c) throw new BadRequestException('Choose a published course your teachers can see');
    const value = d.target === 'ALL' ? '' : (d.value ?? '').trim();
    if (d.target !== 'ALL' && !value) throw new BadRequestException(d.target === 'USER' ? 'Choose a teacher' : 'Type the department');
    if (d.target === 'USER' && !(await this.one(sql`SELECT 1 FROM users WHERE id::text = ${value} AND school_id = ${this.ctx.schoolId}`))) throw new BadRequestException('Choose a teacher of this school');
    const r = await this.one(sql`INSERT INTO academy_assign_rules (publisher_id, school_id, course_id, target, target_value, mandatory, due_on, created_by)
      VALUES (${this.ctx.publisherId}, ${this.ctx.schoolId}, ${d.courseId}, ${d.target}, ${value}, ${d.mandatory ?? true}, ${d.dueOn ?? null}, ${this.ctx.userId})
      ON CONFLICT (school_id, course_id, target, target_value) DO UPDATE SET mandatory = excluded.mandatory, due_on = excluded.due_on RETURNING id`);
    await this.audit.log('academy.assign', 'academy_course', d.courseId, `Assigned ${c.title} (${d.mandatory ?? true ? 'mandatory' : 'optional'}) to ${d.target === 'ALL' ? 'all teachers' : d.target === 'DEPARTMENT' ? `the ${value} department` : 'a teacher'}`);
    return r;
  }
  /** One click: every course the publisher marks as mandatory, assigned to all teachers. */
  async assignSuggested() {
    const cs = await this.rows(sql`SELECT id FROM academy_courses c WHERE c.mandatory AND ${this.visible()}`);
    for (const c of cs) await this.q.execute(sql`INSERT INTO academy_assign_rules (publisher_id, school_id, course_id, target, target_value, mandatory, created_by)
      VALUES (${this.ctx.publisherId}, ${this.ctx.schoolId}, ${c.id}, 'ALL', '', true, ${this.ctx.userId}) ON CONFLICT DO NOTHING`);
    return { assigned: cs.length };
  }
  async unassign(id: string) { await this.q.execute(sql`DELETE FROM academy_assign_rules WHERE id = ${id} AND school_id = ${this.ctx.schoolId}`); return { ok: true }; }

  /** Training compliance for the school: every teacher, every course, departments and certificates. */
  async schoolReport() {
    const s = this.ctx.schoolId;
    const people = await this.staff();
    const courses = await this.rows(sql`SELECT c.id, c.code, c.title, c.level, c.hours::float AS hours FROM academy_courses c WHERE ${this.visible()} ORDER BY c.level, c.sort, c.code`);
    const rules = await this.rows(sql`SELECT course_id, target, target_value, mandatory, due_on::text AS due FROM academy_assign_rules WHERE school_id = ${s}`);
    const enr = await this.rows(sql`SELECT e.user_id, e.course_id, e.started_at, e.completed_at, (SELECT count(*) FROM academy_progress p WHERE p.user_id = e.user_id AND p.course_id = e.course_id)::int AS done,
        (SELECT count(*) FROM academy_lessons l WHERE l.course_id = e.course_id)::int AS lessons FROM academy_enrolments e WHERE e.school_id = ${s}`);
    const scores = await this.rows(sql`SELECT user_id, round(avg(score))::int AS avg, count(*)::int AS n FROM academy_attempts WHERE school_id = ${s} AND score IS NOT NULL GROUP BY user_id`);
    const certs = await this.rows(sql`SELECT id, number, user_id AS "userId", teacher_name AS name, course_title AS course, course_code AS code, hours::float AS hours, issued_at AS "issuedAt", revoked_at AS "revokedAt"
      FROM academy_certificates WHERE school_id = ${s} ORDER BY issued_at DESC`);
    const vis = new Set(courses.map((c) => c.id));
    const teachers = people.map((p) => {
      const mine = new Map<string, { mandatory: boolean; due: string | null }>();
      for (const r of rules) if (vis.has(r.course_id) && (r.target === 'ALL' || (r.target === 'USER' && r.target_value === p.id) || (r.target === 'DEPARTMENT' && p.department && r.target_value.toLowerCase() === p.department.toLowerCase()))) {
        const cur = mine.get(r.course_id); mine.set(r.course_id, { mandatory: (cur?.mandatory ?? false) || r.mandatory, due: [cur?.due, r.due].filter(Boolean).sort()[0] ?? null });
      }
      const e = enr.filter((x) => x.user_id === p.id);
      const done = new Set(e.filter((x) => x.completed_at).map((x) => x.course_id));
      const mand = [...mine].filter(([, v]) => v.mandatory).map(([k]) => k);
      const overdue = [...mine].filter(([k, v]) => v.due && !done.has(k) && v.due < new Date().toISOString().slice(0, 10)).length;
      const sc = scores.find((x) => x.user_id === p.id);
      return { ...p, assigned: mine.size, mandatory: mand.length, mandatoryDone: mand.filter((k) => done.has(k)).length, inProgress: e.filter((x) => !x.completed_at).length,
        completed: done.size, overdue, hours: certs.filter((c) => c.userId === p.id && !c.revokedAt).reduce((a, c) => a + c.hours, 0), avgScore: sc?.avg ?? null, certificates: certs.filter((c) => c.userId === p.id && !c.revokedAt).length,
        courses: Object.fromEntries(e.map((x) => [x.course_id, x.completed_at ? 100 : x.lessons ? Math.round((x.done / x.lessons) * 100) : 0])), assignedIds: [...mine.keys()] };
    });
    const depts = [...new Set(teachers.map((t) => t.department || 'No department'))].sort().map((d) => {
      const ts = teachers.filter((t) => (t.department || 'No department') === d);
      const m = ts.reduce((a, t) => a + t.mandatory, 0); const md = ts.reduce((a, t) => a + t.mandatoryDone, 0);
      return { name: d, teachers: ts.length, completed: ts.reduce((a, t) => a + t.completed, 0), inProgress: ts.reduce((a, t) => a + t.inProgress, 0), hours: ts.reduce((a, t) => a + t.hours, 0), compliance: m ? Math.round((md / m) * 100) : null };
    });
    const m = teachers.reduce((a, t) => a + t.mandatory, 0); const md = teachers.reduce((a, t) => a + t.mandatoryDone, 0);
    return {
      teachers, departments: depts, certificates: certs,
      courses: courses.map((c) => ({ ...c, assigned: teachers.filter((t) => t.assignedIds.includes(c.id)).length, started: enr.filter((e) => e.course_id === c.id).length, completed: enr.filter((e) => e.course_id === c.id && e.completed_at).length })),
      totals: { teachers: teachers.length, compliance: m ? Math.round((md / m) * 100) : null, mandatory: m, mandatoryDone: md, hours: teachers.reduce((a, t) => a + t.hours, 0), certificates: certs.filter((c) => !c.revokedAt).length,
        avgScore: scores.length ? Math.round(scores.reduce((a, x) => a + x.avg, 0) / scores.length) : null, overdue: teachers.reduce((a, t) => a + t.overdue, 0), pending: (await this.gradingQueue()).attempts.length },
    };
  }
  async teacherReport(userId: string) {
    const u = await this.one(sql`SELECT id, display_name AS name, username FROM users WHERE id = ${userId} AND (${this.isStaff} OR school_id = ${this.ctx.schoolId})`);
    if (!u) throw new NotFoundException('Teacher not found');
    const courses = await this.rows(sql`SELECT c.id, c.code, c.title, c.hours::float AS hours, e.started_at AS "startedAt", e.completed_at AS "completedAt", e.last_at AS "lastAt",
        (SELECT count(*) FROM academy_progress p WHERE p.user_id = e.user_id AND p.course_id = c.id)::int AS done, (SELECT count(*) FROM academy_lessons l WHERE l.course_id = c.id)::int AS lessons
      FROM academy_enrolments e JOIN academy_courses c ON c.id = e.course_id WHERE e.user_id = ${userId} ORDER BY e.started_at DESC`);
    const attempts = await this.rows(sql`SELECT a.score, a.status, a.created_at AS "at", c.title AS course, m.title AS module FROM academy_attempts a JOIN academy_courses c ON c.id = a.course_id
      LEFT JOIN academy_modules m ON m.id = a.module_id WHERE a.user_id = ${userId} ORDER BY a.created_at DESC LIMIT 100`);
    return { ...u, profile: await this.profile(userId), courses, attempts, certificates: await this.myCertificates(userId) };
  }

  // ================================================================ publisher reports
  async adminReport() {
    const schools = await this.rows(sql`SELECT s.id, s.name, s.city,
        (SELECT count(*) FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = 'TEACHER' WHERE u.school_id = s.id AND u.status = 'ACTIVE')::int AS teachers,
        (SELECT count(DISTINCT user_id) FROM academy_enrolments e WHERE e.school_id = s.id)::int AS learners,
        (SELECT count(*) FROM academy_enrolments e WHERE e.school_id = s.id AND e.completed_at IS NOT NULL)::int AS completed,
        (SELECT count(*) FROM academy_certificates c WHERE c.school_id = s.id AND c.revoked_at IS NULL)::int AS certificates,
        (SELECT coalesce(sum(hours), 0) FROM academy_certificates c WHERE c.school_id = s.id AND c.revoked_at IS NULL)::float AS hours,
        (SELECT count(*) FROM academy_courses c WHERE c.school_id = s.id)::int AS "ownCourses"
      FROM schools s WHERE s.status = 'ACTIVE' ORDER BY s.name`);
    const courses = await this.rows(sql`SELECT c.id, c.code, c.title, c.level, c.status,
        (SELECT count(*) FROM academy_enrolments e WHERE e.course_id = c.id)::int AS enrolled,
        (SELECT count(*) FROM academy_enrolments e WHERE e.course_id = c.id AND e.completed_at IS NOT NULL)::int AS completed,
        (SELECT round(avg(score))::int FROM academy_attempts a WHERE a.course_id = c.id AND a.module_id IS NULL AND a.score IS NOT NULL) AS "avgFinal",
        (SELECT round(avg(stars), 1)::float FROM academy_reviews r WHERE r.course_id = c.id) AS rating,
        (SELECT count(*) FROM academy_reviews r WHERE r.course_id = c.id)::int AS ratings
      FROM academy_courses c WHERE c.school_id IS NULL ORDER BY c.level, c.sort, c.code`);
    const certificates = await this.rows(sql`SELECT c.id, c.number, c.teacher_name AS name, c.course_title AS course, c.course_code AS code, c.hours::float AS hours, c.school_name AS school, c.issued_at AS "issuedAt", c.revoked_at AS "revokedAt"
      FROM academy_certificates c ORDER BY c.issued_at DESC LIMIT 1000`);
    const enrolments = await this.rows(sql`SELECT e.user_id AS "userId", u.display_name AS name, s.name AS school, c.title AS course, c.id AS "courseId", e.started_at AS "startedAt", e.completed_at AS "completedAt",
        (SELECT count(*) FROM academy_progress p WHERE p.user_id = e.user_id AND p.course_id = e.course_id)::int AS done, (SELECT count(*) FROM academy_lessons l WHERE l.course_id = e.course_id)::int AS lessons
      FROM academy_enrolments e JOIN users u ON u.id = e.user_id JOIN academy_courses c ON c.id = e.course_id LEFT JOIN schools s ON s.id = e.school_id ORDER BY e.last_at DESC LIMIT 1000`);
    const reviews = await this.rows(sql`SELECT r.stars, r.text, r.created_at AS "at", c.title AS course FROM academy_reviews r JOIN academy_courses c ON c.id = r.course_id WHERE r.text <> '' ORDER BY r.created_at DESC LIMIT 100`);
    return { schools, courses, certificates, enrolments, reviews };
  }
  /** Staff: remove someone's progress on a course so they can start again. */
  async resetEnrolment(userId: string, courseId: string) {
    await this.q.execute(sql`DELETE FROM academy_progress WHERE user_id = ${userId} AND course_id = ${courseId}`);
    await this.q.execute(sql`DELETE FROM academy_attempts WHERE user_id = ${userId} AND course_id = ${courseId}`);
    await this.q.execute(sql`DELETE FROM academy_enrolments WHERE user_id = ${userId} AND course_id = ${courseId}`);
    await this.audit.log('academy.enrolment.reset', 'academy_course', courseId, 'Reset a teacher\'s progress on an academy course');
    return { ok: true };
  }

  // ================================================================ local policies
  policies() {
    const school = this.isStaff ? null : this.ctx.schoolId;
    return this.rows(sql`SELECT p.id, p.region, p.topic, p.title, p.body, p.source, p.status, p.school_id AS "schoolId", p.verified_at AS "verifiedAt", u.display_name AS "verifiedBy", p.updated_at AS "updatedAt"
      FROM academy_policies p LEFT JOIN users u ON u.id = p.verified_by WHERE ${school ? sql`(p.school_id = ${school} OR (p.school_id IS NULL AND p.status = 'PUBLISHED'))` : sql`p.school_id IS NULL`}
      ORDER BY p.region, p.title`);
  }
  async savePolicy(id: string | null, d: D.PolicyDto) {
    const school = this.owner();
    if (id) {
      const cur = await this.one(sql`SELECT school_id FROM academy_policies WHERE id = ${id}`);
      if (!cur || cur.school_id !== school) throw new NotFoundException('Policy not found');
    }
    const publish = d.status === 'PUBLISHED';
    if (publish && (!d.verified || !d.source?.trim())) throw new BadRequestException('Before publishing, add the official source and confirm you have checked the text against it');
    const p = id
      ? await this.one(sql`UPDATE academy_policies SET title = ${d.title}, region = ${d.region ?? ''}, topic = ${d.topic ?? ''}, body = ${d.body ?? ''}, source = ${d.source ?? ''}, status = ${d.status ?? 'DRAFT'},
          verified_by = ${publish ? this.ctx.userId : null}, verified_at = ${publish ? sql`now()` : sql`NULL`}, updated_at = now() WHERE id = ${id} RETURNING id`)
      : await this.one(sql`INSERT INTO academy_policies (publisher_id, school_id, region, topic, title, body, source, status, verified_by, verified_at)
          VALUES (${this.ctx.publisherId}, ${school}, ${d.region ?? ''}, ${d.topic ?? ''}, ${d.title}, ${d.body ?? ''}, ${d.source ?? ''}, ${d.status ?? 'DRAFT'}, ${publish ? this.ctx.userId : null}, ${publish ? sql`now()` : sql`NULL`}) RETURNING id`);
    await this.audit.log('academy.policy.save', 'academy_policy', p.id, `${publish ? 'Published' : 'Saved'} local policy ${d.title}`);
    return p;
  }
  async deletePolicy(id: string) {
    const r = await this.one(sql`DELETE FROM academy_policies WHERE id = ${id} AND school_id IS NOT DISTINCT FROM ${this.owner()}::uuid RETURNING title`);
    if (!r) throw new NotFoundException('Policy not found');
    return { ok: true };
  }
}
