import { ApiProperty, ApiPropertyOptional, PartialType, PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsNumber, Matches, ValidateNested, IsEnum, IsHexColor, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min,
} from 'class-validator';
import { PageQuery } from '../common/pagination';

export const COMPONENT_TYPES = ['STUDENT_BOOK', 'HOMEWORK_BOOK', 'WORKBOOK', 'TEACHER_GUIDE', 'FLASHCARDS', 'TEACHER_CARDS', 'DANGLERS', 'POSTERS', 'OTHER', 'CD', 'MOBILE_APP'] as const;
export const RESOURCE_TYPES = ['PDF', 'PRESENTATION', 'DOCUMENT', 'SPREADSHEET', 'HTML5', 'IMAGE', 'AUDIO', 'VIDEO',
  'FLASHCARD', 'TEACHER_CARD', 'DANGLER', 'POSTER', 'WORKSHEET', 'GAME', 'OTHER'] as const;
export const AUDIENCES = ['TEACHER', 'STUDENT', 'ALL'] as const;
export const STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;

export class PackageQuery extends PageQuery {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsUUID() gradeId?: string;
  @IsOptional() @IsUUID() curriculumId?: string;
  @IsOptional() @IsUUID() subjectId?: string;
  @IsOptional() @IsIn([...STATUSES, 'CURRENT']) status?: (typeof STATUSES)[number] | 'CURRENT'; // CURRENT = everything except archived books
}

/** Several books at once: publish their draft edition, archive or restore them. */
export class BulkPackagesDto {
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsUUID('all', { each: true }) ids: string[];
  @ApiProperty({ enum: ['publish', 'archive', 'restore'] }) @IsIn(['publish', 'archive', 'restore']) action: 'publish' | 'archive' | 'restore';
}

export class CreatePackageDto {
  @ApiProperty({ example: 'KG English' }) @IsString() @Length(2, 120) title: string;
  @ApiProperty() @IsUUID() gradeId: string;
  @ApiProperty() @IsUUID() subjectId: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @ApiPropertyOptional() @IsOptional() @IsHexColor() coverColor?: string;
  @ApiProperty({ example: '2026 Edition' }) @IsString() @Length(1, 60) editionLabel: string;
  @ApiProperty({ example: 2026 }) @Type(() => Number) @IsInt() @Min(1990) @Max(2100) editionYear: number;
  @ApiPropertyOptional({ description: 'Create Student Book Parts 1–3, Homework Book, Teacher Guide, Flashcards, Teacher Cards, Danglers' })
  @IsOptional() @IsBoolean() standardStructure?: boolean;
  @ApiPropertyOptional({ description: 'Number of student book parts for the standard structure', default: 3 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(6) parts?: number;
  @ApiPropertyOptional({ description: 'Which standard extra parts to include (default: all)', example: ['HOMEWORK_BOOK', 'TEACHER_GUIDE'] })
  @IsOptional() @IsArray() @IsIn(COMPONENT_TYPES, { each: true }) extras?: string[];
}
export class UpdatePackageDto extends PartialType(PickType(CreatePackageDto, ['title', 'gradeId', 'subjectId', 'description', 'coverColor'] as const)) {}

export class CreateEditionDto {
  @ApiProperty() @IsString() @Length(1, 60) label: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1990) @Max(2100) editionYear: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @ApiPropertyOptional({ description: 'Copy structure & resources (files are shared, not duplicated)' }) @IsOptional() @IsUUID() cloneFromEditionId?: string;
}
export class UpdateEditionDto extends PartialType(PickType(CreateEditionDto, ['label', 'editionYear', 'notes'] as const)) {}

/** Where the die line sits on a page, in 0–1 units of the page. */
export class DieBoxDto {
  @ApiProperty() @IsNumber() @Min(-1) @Max(2) x: number;
  @ApiProperty() @IsNumber() @Min(-1) @Max(2) y: number;
  @ApiProperty() @IsNumber() @Min(0.02) @Max(3) w: number;
  @ApiProperty() @IsNumber() @Min(0.02) @Max(3) h: number;
}
/** The cutting outline of cards and danglers: white inside the shape, see-through outside; placed on the page in 0–1 units. */
export class DieLineDto {
  @ApiProperty() @IsString() @Matches(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/) @MaxLength(1_500_000) mask: string;
  @ApiProperty() @IsNumber() @Min(-1) @Max(2) x: number;
  @ApiProperty() @IsNumber() @Min(-1) @Max(2) y: number;
  @ApiProperty() @IsNumber() @Min(0.02) @Max(3) w: number;
  @ApiProperty() @IsNumber() @Min(0.02) @Max(3) h: number;
  /** back pages (2, 4, 6…) use the die line turned over, as printed */
  @ApiPropertyOptional() @IsOptional() @IsBoolean() mirrorBack?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) name?: string;
  /** back pages (2, 4, 6…) when their shape sits somewhere else on the page than on the front pages */
  @ApiPropertyOptional({ type: DieBoxDto }) @IsOptional() @ValidateNested() @Type(() => DieBoxDto) back?: DieBoxDto;
}

export class CreateComponentDto {
  @ApiProperty({ enum: COMPONENT_TYPES }) @IsEnum(COMPONENT_TYPES) type: (typeof COMPONENT_TYPES)[number];
  @ApiProperty() @IsString() @Length(1, 120) title: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) partNumber?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5000) pageCount?: number | null;
  /** ALL, TEACHER (hidden from students) or STUDENT (hidden from teachers). */
  @ApiPropertyOptional({ enum: AUDIENCES }) @IsOptional() @IsEnum(AUDIENCES) visibleTo?: (typeof AUDIENCES)[number];
  /** how readers see the PDF: PDF (plain pages) or FLIP (page-turn flipbook with elements) */
  @ApiPropertyOptional({ enum: ['PDF', 'FLIP', 'CARDS', 'DANGLER'] }) @IsOptional() @IsIn(['PDF', 'FLIP', 'CARDS', 'DANGLER']) displayMode?: 'PDF' | 'FLIP' | 'CARDS' | 'DANGLER';
  /** flipbook pages: COVER (page 1 alone on the right), PAIRS (1–2, 3–4…) or SINGLE (one page at a time) */
  @ApiPropertyOptional({ enum: ['COVER', 'PAIRS', 'SINGLE'] }) @IsOptional() @IsIn(['COVER', 'PAIRS', 'SINGLE']) flipLayout?: 'COVER' | 'PAIRS' | 'SINGLE';
  /** AUTO (right-to-left when the pages are Arabic / Urdu), LTR or RTL */
  @ApiPropertyOptional({ enum: ['AUTO', 'LTR', 'RTL', 'TOP'] }) @IsOptional() @IsIn(['AUTO', 'LTR', 'RTL', 'TOP']) readingDirection?: 'AUTO' | 'LTR' | 'RTL' | 'TOP';
  /** the PDF page that is page 1 of the printed book (earlier pages are shown as intro pages) */
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5000) firstPage?: number;
  /** null removes the die line */
  @ApiPropertyOptional({ type: DieLineDto, nullable: true }) @IsOptional() @ValidateNested() @Type(() => DieLineDto) dieLine?: DieLineDto | null;
}
export class UpdateComponentDto extends PartialType(CreateComponentDto) {}

export class CreateUnitDto {
  @ApiProperty() @IsString() @Length(1, 160) title: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(999) number?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) description?: string;
}
export class UpdateUnitDto extends PartialType(CreateUnitDto) {
  @ApiPropertyOptional({ enum: AUDIENCES }) @IsOptional() @IsEnum(AUDIENCES) visibleTo?: (typeof AUDIENCES)[number];
}

export class CreateLessonDto {
  @ApiProperty() @IsString() @Length(1, 160) title: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(999) number?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) objectives?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5000) pageStart?: number | null;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5000) pageEnd?: number | null;
}
export class UpdateLessonDto extends PartialType(CreateLessonDto) {
  @ApiPropertyOptional({ enum: AUDIENCES }) @IsOptional() @IsEnum(AUDIENCES) visibleTo?: (typeof AUDIENCES)[number];
}

export class ReorderDto {
  @ApiProperty({ enum: ['component', 'unit', 'lesson', 'resource'] }) @IsIn(['component', 'unit', 'lesson', 'resource']) kind: 'component' | 'unit' | 'lesson' | 'resource';
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('all', { each: true }) ids: string[];
}

/** Multipart fields that accompany uploaded files. Only the narrowest scope id is needed. */
export class UploadResourcesDto {
  @IsOptional() @IsUUID() componentId?: string;
  @IsOptional() @IsUUID() unitId?: string;
  @IsOptional() @IsUUID() lessonId?: string;
  @IsOptional() @IsEnum(RESOURCE_TYPES) resourceType?: (typeof RESOURCE_TYPES)[number];
  @IsOptional() @IsEnum(AUDIENCES) audience?: (typeof AUDIENCES)[number];
  @IsOptional() @IsString() @MaxLength(200) title?: string;
}
export class UpdateResourceDto {
  @IsOptional() @IsString() @Length(1, 200) title?: string;
  @IsOptional() @IsEnum(RESOURCE_TYPES) resourceType?: (typeof RESOURCE_TYPES)[number];
  @IsOptional() @IsEnum(AUDIENCES) audience?: (typeof AUDIENCES)[number];
  @IsOptional() @IsUUID() componentId?: string | null;
  @IsOptional() @IsUUID() unitId?: string | null;
  @IsOptional() @IsUUID() lessonId?: string | null;
}
