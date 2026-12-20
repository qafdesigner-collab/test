import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { GOALS, ROLES, STAGES } from './curriculum/types';

export const ROLE_KEYS = ROLES.map((r) => r[0]) as string[];
export const STAGE_KEYS = STAGES.map((r) => r[0]) as string[];
export const GOAL_KEYS = GOALS.map((r) => r[0]) as string[];
export const Q_KINDS = ['MCQ', 'TF', 'MULTI', 'MATCH', 'SCENARIO', 'WRITTEN'];
export const L_KINDS = ['TEXT', 'VIDEO', 'PDF', 'PPT', 'LINK'];

class AssignmentDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(5000) brief?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) @MaxLength(300, { each: true }) rubric?: string[];
}
export class CourseDto {
  @IsString() @Length(2, 20) @Matches(/^[A-Za-z0-9][A-Za-z0-9-]*$/, { message: 'The code may use letters, numbers and dashes, e.g. ETT-101' }) code!: string;
  @IsString() @Length(2, 160) title!: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
  @IsOptional() @IsInt() @Min(1) @Max(3) level?: number;
  @IsOptional() @IsIn(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']) difficulty?: string;
  @IsOptional() @IsString() @MaxLength(400) audience?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(13) @IsIn(ROLE_KEYS, { each: true }) roles?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(4) @IsIn(STAGE_KEYS, { each: true }) stages?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsIn(GOAL_KEYS, { each: true }) goals?: string[];
  @IsOptional() @IsNumber() @Min(0.5) @Max(500) hours?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(15) @IsString({ each: true }) @MaxLength(400, { each: true }) outcomes?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(400, { each: true }) prerequisites?: string[];
  @IsOptional() @IsBoolean() mandatory?: boolean;
  @IsOptional() @IsIn(['SEQUENTIAL', 'FLEXIBLE']) mode?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100) passMark?: number | null;
  @IsOptional() @IsIn(['en', 'ar', 'fr', 'ur', 'hi']) lang?: string;
  @IsOptional() @Matches(/^#[0-9a-fA-F]{6}$/) color?: string;
  @IsOptional() @IsString() @MaxLength(40) icon?: string;
  @IsOptional() @IsUUID() thumbFileId?: string | null;
  @IsOptional() @ValidateNested() @Type(() => AssignmentDto) assignment?: AssignmentDto;
}
export class UpdateCourseDto extends PartialType(CourseDto) {
  @IsOptional() @IsIn(['DRAFT', 'PUBLISHED', 'ARCHIVED']) status?: string;
}
export class ModuleDto {
  @IsString() @Length(1, 200) title!: string;
  @IsOptional() @IsString() @MaxLength(4000) intro?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) @MaxLength(400, { each: true }) objectives?: string[];
  @IsOptional() @IsString() @MaxLength(8000) caseStudy?: string;
  @IsOptional() @IsString() @MaxLength(4000) activity?: string;
  @IsOptional() @IsObject() worksheet?: { t?: string; items?: string[] };
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(500, { each: true }) journal?: string[];
  @IsOptional() @IsString() @MaxLength(4000) summary?: string;
}
export class UpdateModuleDto extends PartialType(ModuleDto) {}
export class LessonDto {
  @IsString() @Length(1, 200) title!: string;
  @IsOptional() @IsIn(L_KINDS) kind?: string;
  @IsOptional() @IsString() @MaxLength(30000) body?: string;
  @IsOptional() @IsString() @MaxLength(6000) example?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) @MaxLength(500, { each: true }) strategies?: string[];
  @IsOptional() @IsString() @MaxLength(500) url?: string | null;
  @IsOptional() @IsUUID() fileId?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(600) minutes?: number;
}
export class UpdateLessonDto extends PartialType(LessonDto) {}
export class QuestionDto {
  @IsOptional() @IsUUID() moduleId?: string | null;
  @IsIn(Q_KINDS) kind!: string;
  @IsString() @Length(3, 3000) prompt!: string;
  @IsOptional() options?: unknown;
  @IsOptional() answer?: unknown;
  @IsOptional() @IsString() @MaxLength(2000) explanation?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) points?: number;
}
export class UpdateQuestionDto extends PartialType(QuestionDto) {}
export class OrderDto { @IsArray() @ArrayMaxSize(300) @IsUUID('all', { each: true }) ids!: string[]; }
export class AnswersDto { @IsObject() answers!: Record<string, unknown>; }
export class ProfileDto {
  @IsOptional() @IsIn(['', ...ROLE_KEYS]) role?: string;
  @IsOptional() @IsIn(['', ...STAGE_KEYS]) stage?: string;
  @IsOptional() @IsString() @MaxLength(80) department?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsIn(GOAL_KEYS, { each: true }) goals?: string[];
}
export class AssignDto {
  @IsUUID() courseId!: string;
  @IsIn(['ALL', 'DEPARTMENT', 'USER']) target!: string;
  @IsOptional() @IsString() @MaxLength(80) value?: string;
  @IsOptional() @IsBoolean() mandatory?: boolean;
  @IsOptional() @IsDateString() dueOn?: string | null;
}
export class SubmissionDto { @IsOptional() @IsString() @MaxLength(20000) text?: string; @IsOptional() @IsUUID() fileId?: string | null; }
export class NoteDto {
  @IsUUID() courseId!: string;
  @IsOptional() @IsUUID() moduleId?: string | null;
  @IsOptional() @IsUUID() lessonId?: string | null;
  @IsIn(['NOTE', 'BOOKMARK', 'JOURNAL']) kind!: string;
  @IsOptional() @IsInt() @Min(0) @Max(20) prompt?: number | null;
  @IsOptional() @IsString() @MaxLength(10000) text?: string;
}
export class UpdateNoteDto { @IsString() @MaxLength(10000) text!: string; }
export class ReviewDto { @IsInt() @Min(1) @Max(5) stars!: number; @IsOptional() @IsString() @MaxLength(2000) text?: string; }
export class GradeAttemptDto { @IsObject() marks!: Record<string, number>; @IsOptional() @IsString() @MaxLength(4000) feedback?: string; }
export class GradeSubmissionDto { @IsIn(['APPROVED', 'REDO']) status!: string; @IsOptional() @IsString() @MaxLength(4000) feedback?: string; }
export class HideDto { @IsBoolean() hidden!: boolean; }
export class StaffDto { @IsOptional() @IsString() @MaxLength(80) department?: string; @IsOptional() @IsIn(['', ...ROLE_KEYS]) role?: string; @IsOptional() @IsIn(['', ...STAGE_KEYS]) stage?: string; }
export class SettingsDto {
  @IsOptional() @IsString() @Length(2, 120) academyName?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100) passMark?: number;
  @IsOptional() @IsString() @Length(2, 120) certTitle?: string;
  @IsOptional() @IsString() @MaxLength(300) certLine?: string;
  @IsOptional() @IsString() @MaxLength(600) certNote?: string;
  @IsOptional() @IsString() @MaxLength(120) signer1Name?: string;
  @IsOptional() @IsString() @MaxLength(120) signer1Title?: string;
  @IsOptional() @IsString() @MaxLength(120) signer2Name?: string;
  @IsOptional() @IsString() @MaxLength(120) signer2Title?: string;
}
export class PolicyDto {
  @IsString() @Length(2, 200) title!: string;
  @IsOptional() @IsString() @MaxLength(80) region?: string;
  @IsOptional() @IsString() @MaxLength(80) topic?: string;
  @IsOptional() @IsString() @MaxLength(20000) body?: string;
  @IsOptional() @IsString() @MaxLength(500) source?: string;
  @IsOptional() @IsIn(['DRAFT', 'PUBLISHED']) status?: string;
  /** must be true to publish: the writer confirms they checked it against the official source */
  @IsOptional() @IsBoolean() verified?: boolean;
}
export class RestoreDto { @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) codes?: string[]; }
