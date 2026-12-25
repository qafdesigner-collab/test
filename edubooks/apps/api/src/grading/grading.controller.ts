import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { Roles } from '../common/decorators';
import { AccessService } from '../lms/access.service';
import { LmsModule } from '../lms/lms.module';
import { FUNCTIONS, FormulaError, parseFormula } from './formula';
import { BUILTIN, cleanBands, defaultScale, scalesById, type Band } from './scales';
import { computeResults, expressionOf, type FormulaDef } from './compute';

const Id = () => new ParseUUIDPipe();

class BandDto {
  @Type(() => Number) @IsNumber() @Min(0) @Max(100) min!: number;
  @IsString() @Length(1, 12) grade!: string;
  @IsOptional() @IsString() @MaxLength(60) label?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(100) points?: number | null;
}
class ScaleDto {
  @IsString() @Length(2, 80) name!: string;
  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => BandDto) bands!: BandDto[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100) passPercent?: number;
  /** school admins: for the whole school (otherwise it is the teacher's own) */
  @IsOptional() @IsBoolean() schoolWide?: boolean;
}
class PartDto {
  @Matches(/^[a-z][a-z0-9_]{0,19}$/, { message: 'A part name is 1–20 small letters, digits or _, starting with a letter (e.g. mid, final, hw)' }) key!: string;
  @IsString() @Length(1, 80) label!: string;
  @IsIn(['EXAMS', 'WORK', 'ATTENDANCE']) kind!: 'EXAMS' | 'WORK' | 'ATTENDANCE';
  @IsOptional() @IsArray() @ArrayMaxSize(40) @IsUUID('all', { each: true }) examIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(3) @IsIn(['HOMEWORK', 'QUIZ', 'TEST'], { each: true }) kinds?: string[];
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(1000) weight?: number;
}
class FormulaDto {
  @IsUUID() classId!: string;
  @IsString() @Length(2, 120) name!: string;
  @IsOptional() @IsString() @MaxLength(60) term?: string;
  @IsOptional() @IsUUID() scaleId?: string | null;
  @IsArray() @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => PartDto) parts!: PartDto[];
  @IsOptional() @IsString() @MaxLength(500) expression?: string;
  @IsOptional() @IsObject() options?: { absentAsZero?: boolean; emptyAsZero?: boolean };
}

@Injectable()
export class GradingService {
  constructor(private readonly db: DbService, private readonly access: AccessService, private readonly audit: AuditService, private readonly notifications: NotificationsService) {}
  private get ctx() { return this.db.ctx; }
  private async rows(s: ReturnType<typeof sql>) { return (await this.db.q.execute(s)).rows as any[]; }
  private async one(s: ReturnType<typeof sql>) { return (await this.rows(s))[0]; }
  private admin() { return this.access.is('SCHOOL_ADMIN'); }

  // ------------------------------------------------------------ grading systems
  private view(r: any) {
    return { id: r.id, name: r.name, bands: r.bands as Band[], passPercent: r.pass_percent, isDefault: r.is_default, schoolWide: !r.owner_id, mine: r.owner_id === this.ctx.userId,
      canEdit: r.owner_id ? r.owner_id === this.ctx.userId : this.admin() };
  }
  async scales() {
    const rows = await this.rows(sql`SELECT * FROM grading_scales WHERE owner_id IS NULL OR owner_id = ${this.ctx.userId} ORDER BY owner_id NULLS FIRST, name`);
    const def = rows.find((r) => r.is_default);
    return { scales: rows.map((r) => this.view(r)), builtin: { ...BUILTIN, id: null }, defaultId: def?.id ?? null, canSetDefault: this.admin(), functions: FUNCTIONS };
  }
  async defaultScale() { return defaultScale(this.db); }

  private async scaleRow(id: string, edit = false) {
    const r = await this.one(sql`SELECT * FROM grading_scales WHERE id = ${id} AND (owner_id IS NULL OR owner_id = ${this.ctx.userId})`);
    if (!r) throw new NotFoundException('Grading system not found');
    if (edit && !(r.owner_id ? r.owner_id === this.ctx.userId : this.admin())) throw new ForbiddenException('Only the school admin can change the school’s grading systems');
    return r;
  }
  async createScale(d: ScaleDto) {
    if (d.schoolWide && !this.admin()) throw new ForbiddenException('Only the school admin can make a grading system for the whole school');
    const bands = cleanBands(d.bands as Band[]);
    const r = await this.one(sql`INSERT INTO grading_scales (publisher_id, school_id, owner_id, name, bands, pass_percent)
      VALUES (${this.ctx.publisherId}, ${this.ctx.schoolId}, ${d.schoolWide ? null : this.ctx.userId}, ${d.name.trim()}, ${JSON.stringify(bands)}::jsonb, ${d.passPercent ?? 40}) RETURNING *`);
    await this.audit.log('school.grading.create', 'grading_scale', r.id, `Made grading system ${r.name}`);
    return this.view(r);
  }
  async updateScale(id: string, d: ScaleDto) {
    await this.scaleRow(id, true);
    const bands = cleanBands(d.bands as Band[]);
    const r = await this.one(sql`UPDATE grading_scales SET name = ${d.name.trim()}, bands = ${JSON.stringify(bands)}::jsonb, pass_percent = ${d.passPercent ?? 40}, updated_at = now() WHERE id = ${id} RETURNING *`);
    await this.audit.log('school.grading.update', 'grading_scale', id, `Changed grading system ${r.name}`);
    return this.view(r);
  }
  async removeScale(id: string) {
    const r = await this.scaleRow(id, true);
    await this.db.q.execute(sql`DELETE FROM grading_scales WHERE id = ${id}`);
    await this.audit.log('school.grading.delete', 'grading_scale', id, `Deleted grading system ${r.name}`);
    return { ok: true };
  }
  /** The school's default (null: back to the built-in one). */
  async setDefault(id: string | null) {
    if (!this.admin()) throw new ForbiddenException('Only the school admin can choose the school’s grading system');
    if (id) { const r = await this.scaleRow(id); if (r.owner_id) throw new BadRequestException('Only a grading system for the whole school can be the default'); }
    await this.db.q.execute(sql`UPDATE grading_scales SET is_default = false WHERE is_default`);
    if (id) await this.db.q.execute(sql`UPDATE grading_scales SET is_default = true WHERE id = ${id}`);
    await this.audit.log('school.grading.default', 'grading_scale', id ?? '', id ? 'Chose the school’s grading system' : 'Back to the standard grading system');
    return this.scales();
  }

  // ------------------------------------------------------------ result formulas
  private async checkDef(d: FormulaDto) {
    await this.access.assertTeaches(d.classId);
    if (!d.parts.length) throw new BadRequestException('Add at least one part (for example the mid-term and the final exam)');
    const keys = d.parts.map((p) => p.key);
    if (new Set(keys).size !== keys.length) throw new BadRequestException('Two parts have the same name');
    const clash = keys.find((k) => FUNCTIONS[k]); if (clash) throw new BadRequestException(`“${clash}” is a function name; call the part something else`);
    const examIds = [...new Set(d.parts.flatMap((p) => (p.kind === 'EXAMS' ? p.examIds ?? [] : [])))];
    for (const p of d.parts) if (p.kind === 'EXAMS' && !p.examIds?.length) throw new BadRequestException(`${p.label}: choose at least one exam`);
    if (examIds.length) {
      const ok = await this.rows(sql`SELECT id FROM exams WHERE class_id = ${d.classId} AND id = ANY(${`{${examIds.join(',')}}`}::uuid[])`);
      if (ok.length !== examIds.length) throw new BadRequestException('Some exams are not of this class');
    }
    if (d.scaleId) await this.scaleRow(d.scaleId);
    const expr = expressionOf({ parts: d.parts, expression: d.expression ?? '' });
    if (!expr) throw new BadRequestException('Give the parts a weight, or write a formula');
    try { parseFormula(expr, keys); } catch (e) { if (e instanceof FormulaError) throw new BadRequestException(`Formula: ${e.message}`); throw e; }
    return { classId: d.classId, parts: d.parts, expression: (d.expression ?? '').trim(), options: { absentAsZero: !!d.options?.absentAsZero, emptyAsZero: !!d.options?.emptyAsZero } } as FormulaDef;
  }

  private async formulaRow(id: string) {
    const f = await this.one(sql`SELECT * FROM grade_formulas WHERE id = ${id}`);
    if (!f) throw new NotFoundException('Result formula not found');
    await this.access.assertTeaches(f.class_id);
    return f;
  }
  private defOf(f: any): FormulaDef { return { classId: f.class_id, parts: f.parts, expression: f.expression, options: f.options }; }

  async formulas(classId?: string) {
    const classIds = this.admin() ? null : await this.access.teacherClassIds();
    if (classIds && !classIds.length) return [];
    return this.rows(sql`SELECT f.id, f.name, f.term, f.status, f.class_id AS "classId", c.name AS "className", c.section, f.parts, f.expression, f.updated_at AS "updatedAt",
        coalesce(s.name, ${'(school default)'}) AS scale
      FROM grade_formulas f JOIN classes c ON c.id = f.class_id LEFT JOIN grading_scales s ON s.id = f.scale_id
      WHERE ${classId ? sql`f.class_id = ${classId}` : sql`true`} AND ${classIds ? sql`f.class_id = ANY(${`{${classIds.join(',')}}`}::uuid[])` : sql`true`}
      ORDER BY f.updated_at DESC`);
  }
  async createFormula(d: FormulaDto) {
    const def = await this.checkDef(d);
    const r = await this.one(sql`INSERT INTO grade_formulas (publisher_id, school_id, class_id, created_by, scale_id, name, term, parts, expression, options)
      VALUES (${this.ctx.publisherId}, ${this.ctx.schoolId}, ${def.classId}, ${this.ctx.userId}, ${d.scaleId ?? null}, ${d.name.trim()}, ${d.term ?? ''},
        ${JSON.stringify(def.parts)}::jsonb, ${def.expression}, ${JSON.stringify(def.options)}::jsonb) RETURNING id`);
    await this.audit.log('school.formula.create', 'grade_formula', r.id, `Made result formula ${d.name.trim()}`);
    return this.formula(r.id);
  }
  async updateFormula(id: string, d: FormulaDto) {
    const f = await this.formulaRow(id);
    if (d.classId !== f.class_id) throw new BadRequestException('The class of a formula cannot change');
    const def = await this.checkDef(d);
    await this.db.q.execute(sql`UPDATE grade_formulas SET name = ${d.name.trim()}, term = ${d.term ?? ''}, scale_id = ${d.scaleId ?? null}, parts = ${JSON.stringify(def.parts)}::jsonb,
      expression = ${def.expression}, options = ${JSON.stringify(def.options)}::jsonb, updated_at = now() WHERE id = ${id}`);
    return this.formula(id);
  }
  async removeFormula(id: string) {
    const f = await this.formulaRow(id);
    await this.db.q.execute(sql`DELETE FROM grade_formulas WHERE id = ${id}`);
    await this.audit.log('school.formula.delete', 'grade_formula', id, `Deleted result formula ${f.name}`);
    return { ok: true };
  }
  /** One formula with every student's result. */
  async formula(id: string) {
    const f = await this.formulaRow(id);
    const scale = (await scalesById(this.db, [f.scale_id]))(f.scale_id);
    const meta = await this.one(sql`SELECT c.name AS "className", c.section AS "classSection", sc.name AS school, y.name AS "academicYear"
      FROM classes c JOIN schools sc ON sc.id = c.school_id JOIN academic_years y ON y.id = c.academic_year_id WHERE c.id = ${f.class_id}`);
    const results = await computeResults(this.db, this.defOf(f), scale);
    return { id: f.id, classId: f.class_id, name: f.name, term: f.term, scaleId: f.scale_id, parts: f.parts, expression: f.expression, used: expressionOf(this.defOf(f)),
      options: f.options, status: f.status, scale, ...meta, results, stats: stats(results) };
  }
  /** Results of a formula that is not saved yet (the editor's live preview). */
  async preview(d: FormulaDto) {
    const def = await this.checkDef(d);
    const scale = (await scalesById(this.db, [d.scaleId]))(d.scaleId);
    const results = await computeResults(this.db, def, scale);
    return { used: expressionOf(def), scale, results, stats: stats(results) };
  }
  async publish(id: string, on: boolean) {
    const f = await this.formulaRow(id);
    await this.db.q.execute(sql`UPDATE grade_formulas SET status = ${on ? 'PUBLISHED' : 'DRAFT'}, published_at = ${on ? new Date() : null}, updated_at = now() WHERE id = ${id}`);
    await this.audit.log(on ? 'school.formula.publish' : 'school.formula.unpublish', 'grade_formula', id, `${on ? 'Published' : 'Withdrew'} results ${f.name}`);
    if (on && f.status !== 'PUBLISHED') {
      const kids = (await this.rows(sql`SELECT student_id FROM enrolments WHERE class_id = ${f.class_id}`)).map((k) => k.student_id);
      if (kids.length) {
        const parents = await this.rows(sql`SELECT DISTINCT u.id, u.phone FROM parent_students ps JOIN users u ON u.id = ps.parent_id WHERE ps.student_id = ANY(${`{${kids.join(',')}}`}::uuid[]) AND u.status = 'ACTIVE'`);
        await this.notifications.notify(kids.map((x) => ({ id: x })), { kind: 'EXAM', title: `Results: ${f.name}`, body: 'Your result is ready.', link: '/learn/me' });
        if (parents.length) await this.notifications.notify(parents, { kind: 'EXAM', title: `Results: ${f.name}`, body: 'Results are ready in the parent portal.', link: '/parent' }, { phone: true });
      }
    }
    return this.formula(id);
  }
}

function stats(rs: { percent: number | null; result: string }[]) {
  const ps = rs.map((r) => r.percent).filter((p): p is number => p !== null);
  if (!ps.length) return null;
  return { count: ps.length, average: Math.round((ps.reduce((a, b) => a + b, 0) / ps.length) * 10) / 10, highest: Math.max(...ps), lowest: Math.min(...ps),
    passed: rs.filter((r) => r.result === 'PASS').length, failed: rs.filter((r) => r.result === 'FAIL').length, incomplete: rs.filter((r) => r.result === 'INCOMPLETE').length };
}

const T = ['SCHOOL_ADMIN', 'TEACHER'];
@ApiTags('grading')
@Controller('grading')
export class GradingController {
  constructor(private readonly svc: GradingService) {}
  @Roles(...T) @Get('scales') scales() { return this.svc.scales(); }
  @Roles(...T) @Get('default') def() { return this.svc.defaultScale(); }
  @Roles(...T) @Post('scales') createScale(@Body() d: ScaleDto) { return this.svc.createScale(d); }
  @Roles(...T) @Put('scales/:id') updateScale(@Param('id', Id()) id: string, @Body() d: ScaleDto) { return this.svc.updateScale(id, d); }
  @Roles(...T) @Delete('scales/:id') removeScale(@Param('id', Id()) id: string) { return this.svc.removeScale(id); }
  @Roles('SCHOOL_ADMIN') @Post('default') setDefault(@Body() d: { id?: string | null }) {
    if (d?.id && !/^[0-9a-f-]{36}$/i.test(d.id)) throw new BadRequestException('Bad id');
    return this.svc.setDefault(d?.id ?? null);
  }
  @Roles(...T) @Get('formulas') formulas(@Query('classId', new ParseUUIDPipe({ optional: true })) classId?: string) { return this.svc.formulas(classId); }
  @Roles(...T) @Post('formulas/preview') preview(@Body() d: FormulaDto) { return this.svc.preview(d); }
  @Roles(...T) @Post('formulas') create(@Body() d: FormulaDto) { return this.svc.createFormula(d); }
  @Roles(...T) @Get('formulas/:id') get(@Param('id', Id()) id: string) { return this.svc.formula(id); }
  @Roles(...T) @Put('formulas/:id') update(@Param('id', Id()) id: string, @Body() d: FormulaDto) { return this.svc.updateFormula(id, d); }
  @Roles(...T) @Delete('formulas/:id') remove(@Param('id', Id()) id: string) { return this.svc.removeFormula(id); }
  @Roles(...T) @Post('formulas/:id/publish') publish(@Param('id', Id()) id: string) { return this.svc.publish(id, true); }
  @Roles(...T) @Post('formulas/:id/unpublish') unpublish(@Param('id', Id()) id: string) { return this.svc.publish(id, false); }
}

@Module({ imports: [LmsModule], controllers: [GradingController], providers: [GradingService] })
export class GradingModule {}
