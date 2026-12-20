import { Body, Controller, Delete, Get, HttpCode, Logger, Module, OnApplicationBootstrap, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { ManualTx, Public, Roles } from '../common/decorators';
import { DbService } from '../db/db.service';
import { config } from '../config';
import { AcademyService, FILE_MAX } from './academy.service';
import { installLibrary } from './academy.seed';
import * as D from './academy.dto';
import { GOALS, ROLES, STAGES } from './curriculum';

const Id = () => new ParseUUIDPipe();
const STAFF = ['PUBLISHER_ADMIN', 'PUBLISHER_EDITOR'];
const MANAGERS = [...STAFF, 'SCHOOL_ADMIN'];
/** The Academy is for teachers. The sales team sees it as teachers do (no reports). */
const LEARNERS = ['TEACHER', 'PUBLISHER_SALES'];
const EVERYONE = [...MANAGERS, ...LEARNERS];
const upload = (max: number) => UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: max, files: 1 } }));

@ApiTags('academy')
@Controller('academy')
export class AcademyController {
  constructor(private readonly svc: AcademyService, private readonly db: DbService) {}

  // reference lists for forms
  @Roles(...EVERYONE) @Get('meta') meta() { return { roles: ROLES.map(([key, label]) => ({ key, label })), stages: STAGES.map(([key, label]) => ({ key, label })), goals: GOALS.map(([key, label]) => ({ key, label })) }; }
  @Roles(...EVERYONE) @Get('settings') settings() { return this.svc.settings(); }
  @Roles('PUBLISHER_ADMIN') @Patch('settings') saveSettings(@Body() d: D.SettingsDto) { return this.svc.saveSettings(d); }
  @Roles(...STAFF) @Get('library/built-in') builtIn() { return this.svc.builtIn(); }
  @Roles('PUBLISHER_ADMIN') @Post('library/restore') @HttpCode(200) restore(@Body() d: D.RestoreDto) { return this.svc.restoreLibrary(d.codes); }

  // ---------------------------------------------------------------- managing (publisher staff: library; school admin: their school's courses)
  @Roles(...MANAGERS) @Get('manage/courses') manageList() { return this.svc.manageList(); }
  @Roles(...MANAGERS) @Post('manage/courses') createCourse(@Body() d: D.CourseDto) { return this.svc.createCourse(d); }
  @Roles(...MANAGERS) @Get('manage/courses/:id') manageGet(@Param('id', Id()) id: string) { return this.svc.manageGet(id); }
  @Roles(...MANAGERS) @Patch('manage/courses/:id') updateCourse(@Param('id', Id()) id: string, @Body() d: D.UpdateCourseDto) { return this.svc.updateCourse(id, d); }
  @Roles(...MANAGERS) @Delete('manage/courses/:id') deleteCourse(@Param('id', Id()) id: string) { return this.svc.deleteCourse(id); }
  @Roles(...MANAGERS) @Post('manage/courses/:id/copy') copyCourse(@Param('id', Id()) id: string) { return this.svc.copyCourse(id); }
  @Roles(...MANAGERS) @Post('manage/courses/:id/modules') addModule(@Param('id', Id()) id: string, @Body() d: D.ModuleDto) { return this.svc.addModule(id, d); }
  @Roles(...MANAGERS) @Post('manage/courses/:id/modules/order') @HttpCode(200) orderModules(@Param('id', Id()) id: string, @Body() d: D.OrderDto) { return this.svc.orderModules(id, d.ids); }
  @Roles(...MANAGERS) @Patch('manage/modules/:id') updateModule(@Param('id', Id()) id: string, @Body() d: D.UpdateModuleDto) { return this.svc.updateModule(id, d); }
  @Roles(...MANAGERS) @Delete('manage/modules/:id') deleteModule(@Param('id', Id()) id: string) { return this.svc.deleteModule(id); }
  @Roles(...MANAGERS) @Post('manage/modules/:id/lessons') addLesson(@Param('id', Id()) id: string, @Body() d: D.LessonDto) { return this.svc.addLesson(id, d); }
  @Roles(...MANAGERS) @Post('manage/modules/:id/lessons/order') @HttpCode(200) orderLessons(@Param('id', Id()) id: string, @Body() d: D.OrderDto) { return this.svc.orderLessons(id, d.ids); }
  @Roles(...MANAGERS) @Patch('manage/lessons/:id') updateLesson(@Param('id', Id()) id: string, @Body() d: D.UpdateLessonDto) { return this.svc.updateLesson(id, d); }
  @Roles(...MANAGERS) @Delete('manage/lessons/:id') deleteLesson(@Param('id', Id()) id: string) { return this.svc.deleteLesson(id); }
  @Roles(...MANAGERS) @Post('manage/courses/:id/questions') addQuestion(@Param('id', Id()) id: string, @Body() d: D.QuestionDto) { return this.svc.addQuestion(id, d); }
  @Roles(...MANAGERS) @Patch('manage/questions/:id') updateQuestion(@Param('id', Id()) id: string, @Body() d: D.UpdateQuestionDto) { return this.svc.updateQuestion(id, d); }
  @Roles(...MANAGERS) @Delete('manage/questions/:id') deleteQuestion(@Param('id', Id()) id: string) { return this.svc.deleteQuestion(id); }
  @Roles(...MANAGERS) @Get('manage/questions') bank(@Query('q') q?: string, @Query('kind') kind?: string, @Query('courseId') courseId?: string) {
    return this.svc.questionBank({ q: q?.slice(0, 100) || undefined, kind: D.Q_KINDS.includes(kind ?? '') ? kind : undefined, courseId: /^[0-9a-f-]{36}$/.test(courseId ?? '') ? courseId : undefined });
  }

  // ---------------------------------------------------------------- files (lesson PDFs and slides, thumbnails, assignment work)
  @Roles(...MANAGERS) @ManualTx() @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Post('files') @HttpCode(200) @upload(FILE_MAX)
  uploadContent(@UploadedFile() file: Express.Multer.File, @Req() req: any) { return this.db.withContext(req.ctx, () => this.svc.upload(file, 'content')); }
  @Roles(...LEARNERS) @ManualTx() @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Post('my/files') @HttpCode(200) @upload(FILE_MAX)
  uploadWork(@UploadedFile() file: Express.Multer.File, @Req() req: any) { return this.db.withContext(req.ctx, () => this.svc.upload(file, 'submission')); }
  @Roles(...EVERYONE) @Get('files/:id') async file(@Param('id', Id()) id: string, @Res() res: Response) {
    const f = await this.svc.file(id);
    res.setHeader('Content-Type', f.mime); res.setHeader('Cache-Control', 'private, max-age=300'); res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `${f.mime.startsWith('image/') || f.mime === 'application/pdf' ? 'inline' : 'attachment'}; filename="${encodeURIComponent(f.name)}"`);
    res.end(f.data);
  }

  // ---------------------------------------------------------------- learning (teachers)
  @Roles(...LEARNERS) @Get('me/profile') profile() { return this.svc.profile(); }
  @Roles(...LEARNERS) @Put('me/profile') saveProfile(@Body() d: D.ProfileDto) { return this.svc.saveProfile(d); }
  @Roles(...LEARNERS) @Get('me/dashboard') dashboard() { return this.svc.dashboard(); }
  @Roles(...LEARNERS) @Get('me/certificates') certificates() { return this.svc.myCertificates(); }
  @Roles(...LEARNERS) @Get('me/notes') notes() { return this.svc.myNotes(); }
  @Roles(...LEARNERS) @Get('catalogue') catalogue() { return this.svc.catalogue(); }
  @Roles(...LEARNERS) @Get('courses/:id') learn(@Param('id', Id()) id: string) { return this.svc.learn(id); }
  @Roles(...LEARNERS) @Post('courses/:id/start') @HttpCode(200) start(@Param('id', Id()) id: string) { return this.svc.start(id); }
  @Roles(...LEARNERS) @Post('lessons/:id/open') @HttpCode(200) open(@Param('id', Id()) id: string) { return this.svc.openLesson(id); }
  @Roles(...LEARNERS) @Post('lessons/:id/complete') @HttpCode(200) complete(@Param('id', Id()) id: string) { return this.svc.completeLesson(id); }
  @Roles(...LEARNERS) @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Post('courses/:id/modules/:mid/quiz') @HttpCode(200)
  quiz(@Param('id', Id()) id: string, @Param('mid', Id()) mid: string, @Body() d: D.AnswersDto) { return this.svc.submitAnswers(id, mid, d.answers); }
  @Roles(...LEARNERS) @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Post('courses/:id/final') @HttpCode(200)
  final(@Param('id', Id()) id: string, @Body() d: D.AnswersDto) { return this.svc.submitAnswers(id, null, d.answers); }
  @Roles(...LEARNERS) @Put('courses/:id/submission') submit(@Param('id', Id()) id: string, @Body() d: D.SubmissionDto) { return this.svc.submitWork(id, d); }
  @Roles(...LEARNERS) @Put('courses/:id/review') review(@Param('id', Id()) id: string, @Body() d: D.ReviewDto) { return this.svc.review(id, d); }
  @Roles(...LEARNERS) @Post('notes') addNote(@Body() d: D.NoteDto) { return this.svc.addNote(d); }
  @Roles(...LEARNERS) @Patch('notes/:id') updateNote(@Param('id', Id()) id: string, @Body() d: D.UpdateNoteDto) { return this.svc.updateNote(id, d.text); }
  @Roles(...LEARNERS) @Delete('notes/:id') deleteNote(@Param('id', Id()) id: string) { return this.svc.deleteNote(id); }
  @Roles(...EVERYONE) @Get('certificates/:id') certificate(@Param('id', Id()) id: string) { return this.svc.certificate(id); }
  @Roles(...EVERYONE) @Get('policies') policies() { return this.svc.policies(); }

  // ---------------------------------------------------------------- marking (school admin for their teachers; staff for teachers without a school)
  @Roles(...MANAGERS) @Get('grading') grading() { return this.svc.gradingQueue(); }
  @Roles(...MANAGERS) @Post('grading/attempts/:id') @HttpCode(200) gradeAttempt(@Param('id', Id()) id: string, @Body() d: D.GradeAttemptDto) { return this.svc.gradeAttempt(id, d); }
  @Roles(...MANAGERS) @Post('grading/submissions/:id') @HttpCode(200) gradeWork(@Param('id', Id()) id: string, @Body() d: D.GradeSubmissionDto) { return this.svc.gradeWork(id, d); }

  // ---------------------------------------------------------------- school admin
  @Roles('SCHOOL_ADMIN') @Get('school/report') schoolReport() { return this.svc.schoolReport(); }
  @Roles('SCHOOL_ADMIN') @Get('school/staff') staff() { return this.svc.staff(); }
  @Roles('SCHOOL_ADMIN') @Patch('school/staff/:id') setStaff(@Param('id', Id()) id: string, @Body() d: D.StaffDto) { return this.svc.setStaff(id, d); }
  @Roles('SCHOOL_ADMIN') @Get('school/assign') rules() { return this.svc.rules(); }
  @Roles('SCHOOL_ADMIN') @Post('school/assign') assign(@Body() d: D.AssignDto) { return this.svc.assign(d); }
  @Roles('SCHOOL_ADMIN') @Post('school/assign/suggested') @HttpCode(200) assignSuggested() { return this.svc.assignSuggested(); }
  @Roles('SCHOOL_ADMIN') @Delete('school/assign/:id') unassign(@Param('id', Id()) id: string) { return this.svc.unassign(id); }
  @Roles('SCHOOL_ADMIN') @Post('school/hidden/:id') @HttpCode(200) hide(@Param('id', Id()) id: string, @Body() d: D.HideDto) { return this.svc.hide(id, d.hidden); }
  @Roles('SCHOOL_ADMIN', ...STAFF) @Get('teachers/:id') teacher(@Param('id', Id()) id: string) { return this.svc.teacherReport(id); }

  // ---------------------------------------------------------------- publisher
  @Roles(...STAFF) @Get('admin/report') adminReport() { return this.svc.adminReport(); }
  @Roles('PUBLISHER_ADMIN') @Post('admin/certificates/:id/revoke') @HttpCode(200) revoke(@Param('id', Id()) id: string, @Body() d: { revoked?: boolean }) { return this.svc.revoke(id, d?.revoked !== false); }
  @Roles('PUBLISHER_ADMIN') @Delete('admin/enrolments/:userId/:courseId') reset(@Param('userId', Id()) u: string, @Param('courseId', Id()) c: string) { return this.svc.resetEnrolment(u, c); }

  // local policies (kept apart from the course text)
  @Roles(...MANAGERS) @Post('policies') addPolicy(@Body() d: D.PolicyDto) { return this.svc.savePolicy(null, d); }
  @Roles(...MANAGERS) @Put('policies/:id') savePolicy(@Param('id', Id()) id: string, @Body() d: D.PolicyDto) { return this.svc.savePolicy(id, d); }
  @Roles(...MANAGERS) @Delete('policies/:id') deletePolicy(@Param('id', Id()) id: string) { return this.svc.deletePolicy(id); }

  /** Anyone can check a certificate number (the QR code on the certificate opens this). */
  @Public() @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Get('verify/:number') verify(@Param('number') n: string) { return this.svc.verify(n); }
}

/** Puts the built-in courses (as drafts) into every publisher's library when the app starts; existing or removed courses are left alone. */
class AcademyInstaller implements OnApplicationBootstrap {
  private readonly log = new Logger('Academy');
  async onApplicationBootstrap() {
    if (process.env.ACADEMY_AUTO_INSTALL === 'off') return;
    const pool = new Pool({ connectionString: config.databaseOwnerUrl, max: 1 });
    try {
      const db = drizzle(pool);
      const pubs = (await db.execute(sql`SELECT id FROM publishers`)).rows as { id: string }[];
      for (const p of pubs) {
        const r = await db.transaction((tx) => installLibrary(tx, p.id));
        if (r.added.length) this.log.log(`Installed ${r.added.length} built-in academy course(s) as drafts`);
      }
    } catch (e) { this.log.warn(`Academy library not installed yet: ${(e as Error).message}`); }
    finally { await pool.end(); }
  }
}

@Module({ controllers: [AcademyController], providers: [AcademyService, AcademyInstaller] })
export class AcademyModule {}
