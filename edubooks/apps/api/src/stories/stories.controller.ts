import { Body, Controller, Delete, Get, Module, OnModuleInit, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsHexColor, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Response } from 'express';
import { ManualTx, PUBLISHER_STAFF, Roles } from '../common/decorators';
import { DbService } from '../db/db.service';
import { LmsModule } from '../lms/lms.module';
import { StorageModule } from '../storage/storage.module';
import { AssetsService } from '../storage/assets.service';
import { ChunkedUploads } from '../storage/chunked.controller';
import { StoriesService } from './stories.service';
import { SECTIONS, Section } from './story-import';
import { FlipbookModule } from '../flipbook/flipbook.controller';

class StoryDto {
  @IsOptional() @IsString() @Length(2, 160) title?: string;
  @IsOptional() @IsString() @MaxLength(2000) summary?: string;
  @IsOptional() @IsString() @MaxLength(40) language?: string;
  @IsOptional() @IsString() @MaxLength(60) level?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) @MaxLength(40, { each: true }) tags?: string[];
  @IsOptional() @IsString() @MaxLength(16) emoji?: string;
  @IsOptional() @IsHexColor() color?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(600) minutes?: number | null;
  @IsOptional() @IsBoolean() published?: boolean;
  /** In the story shop: children and parents see it (by level) and can ask for it or buy it. */
  @IsOptional() @IsBoolean() inShop?: boolean;
  /** The price in the shop's currency (e.g. 15.50 AED); empty = not sold online (ask the school). */
  @IsOptional() @Type(() => Number) @Min(0) @Max(1000000) price?: number | null;
}
class FileDto {
  @Matches(/^[a-f0-9]{32}$/) uploadId!: string;
  @IsOptional() @IsString() @MaxLength(160) title?: string;
  @IsOptional() @IsBoolean() main?: boolean;
  @IsOptional() @IsIn(['ALL', 'TEACHER']) audience?: 'ALL' | 'TEACHER';
}
class ImportDto {
  @Matches(/^[a-f0-9]{32}$/) uploadId!: string;
  @IsOptional() @IsString() @MaxLength(40) language?: string;
  @IsOptional() @IsString() @MaxLength(60) level?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(6) @IsString({ each: true }) @MaxLength(40, { each: true }) tags?: string[];
}
class IdsDto { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('all', { each: true }) ids!: string[]; }
class CoverDto { @IsOptional() @Matches(/^[a-f0-9]{32}$/) uploadId?: string | null; }
class GameDto { @IsUUID() gameId!: string; }
class ResourceDto {
  @IsOptional() @IsString() @Length(1, 160) title?: string;
  @IsOptional() @IsIn(['ALL', 'TEACHER']) audience?: 'ALL' | 'TEACHER';
  @IsOptional() @IsBoolean() main?: boolean;
  @IsOptional() @IsIn([...SECTIONS]) section?: Section;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(99) level?: number;
}
class LevelNameDto { @Type(() => Number) @IsInt() @Min(1) @Max(99) n!: number; @IsString() @Length(1, 80) title!: string; }
class LevelsDto { @IsArray() @ArrayMaxSize(99) @ValidateNested({ each: true }) @Type(() => LevelNameDto) levels!: LevelNameDto[]; }
class PlanLevelDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(99) n!: number;
  @IsOptional() @IsDateString() opensAt?: string | null;
  @IsOptional() @IsBoolean() afterPrevious?: boolean;
}
class PlanDto { @IsUUID() classId!: string; @IsArray() @ArrayMaxSize(99) @ValidateNested({ each: true }) @Type(() => PlanLevelDto) levels!: PlanLevelDto[]; }
class ReorderDto { @IsArray() @ArrayMaxSize(200) @IsUUID('4', { each: true }) ids!: string[]; }
class SchoolAccessDto { @IsUUID() schoolId!: string; @IsArray() @ArrayMaxSize(100) @IsUUID('4', { each: true }) gradeIds!: string[]; }
class AccessDto {
  @IsBoolean() allSchools!: boolean;
  @IsArray() @ArrayMaxSize(100) @IsUUID('4', { each: true }) gradeIds!: string[];
  @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => SchoolAccessDto) schools!: SchoolAccessDto[];
}
class GradeOnDto { @IsUUID() gradeId!: string; @IsArray() @ArrayMaxSize(200) @IsUUID('4', { each: true }) classIds!: string[]; }
class SchoolSetDto { @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => GradeOnDto) grades!: GradeOnDto[]; }
class AssignDto { @IsUUID() classId!: string; @IsOptional() @IsDateString() dueAt?: string | null; @IsOptional() @IsString() @MaxLength(500) note?: string; }
class ProgressDto { @Type(() => Number) @IsInt() @Min(0) @Max(100) percent!: number; }
const Id = () => new ParseUUIDPipe();

@ApiTags('stories')
@Controller()
export class StoriesController {
  constructor(private readonly svc: StoriesService, private readonly db: DbService, private readonly chunks: ChunkedUploads) {}

  // ---------- publisher: the story library ----------
  @Roles(...PUBLISHER_STAFF) @Get('publishing/stories') list() { return this.svc.list(); }
  @Roles(...PUBLISHER_STAFF) @Get('publishing/stories-options') options() { return this.svc.options(); }
  @Roles(...PUBLISHER_STAFF) @Get('publishing/stories/:id') get(@Param('id', Id()) id: string) { return this.svc.get(id); }
  @Roles(...PUBLISHER_STAFF) @Post('publishing/stories') create(@Body() d: StoryDto) { return this.svc.create(d); }
  @Roles(...PUBLISHER_STAFF) @Patch('publishing/stories/:id') update(@Param('id', Id()) id: string, @Body() d: StoryDto) { return this.svc.update(id, d); }
  @Roles(...PUBLISHER_STAFF) @Post('publishing/stories-delete') removeMany(@Body() d: IdsDto) { return this.svc.removeMany(d.ids); }
  @Roles(...PUBLISHER_STAFF) @Delete('publishing/stories/:id') remove(@Param('id', Id()) id: string) { return this.svc.remove(id); }
  @Roles(...PUBLISHER_STAFF) @Put('publishing/stories/:id/access') access(@Param('id', Id()) id: string, @Body() d: AccessDto) { return this.svc.setAccess(id, d); }
  /** A file for the story (sent in pieces first, see /uploads): the story itself or an extra resource. */
  @Roles(...PUBLISHER_STAFF) @ManualTx() @Post('publishing/stories/:id/files')
  addFile(@Param('id', Id()) id: string, @Body() d: FileDto, @Req() req: any) {
    const f = this.chunks.take(req.ctx.userId, d.uploadId);
    // a zip: the story in parts / an app, or many resources at once
    const zip = /\.zip$/i.test(f.originalname);
    return this.db.withContext<unknown>(req.ctx, () => (zip ? this.svc.addZip(id, f, d) : this.svc.addFile(id, f, d))).finally(() => f.done());
  }
  /** A whole story CD (zipped folder, sent in pieces first): every story SWF becomes a draft story. */
  @Roles(...PUBLISHER_STAFF) @ManualTx() @Post('publishing/stories-import')
  importZip(@Body() d: ImportDto, @Req() req: any) {
    const f = this.chunks.take(req.ctx.userId, d.uploadId);
    return this.db.withContext(req.ctx, () => this.svc.importZip(f, d)).finally(() => f.done());
  }
  @Roles(...PUBLISHER_STAFF) @ManualTx() @Put('publishing/stories/:id/cover')
  cover(@Param('id', Id()) id: string, @Body() d: CoverDto, @Req() req: any) {
    if (!d.uploadId) return this.db.withContext(req.ctx, () => this.svc.setCover(id, null));
    const f = this.chunks.take(req.ctx.userId, d.uploadId);
    return this.db.withContext(req.ctx, () => this.svc.setCover(id, f)).finally(() => f.done());
  }
  @Roles(...PUBLISHER_STAFF) @Post('publishing/stories/:id/games') addGame(@Param('id', Id()) id: string, @Body() d: GameDto) { return this.svc.addGame(id, d.gameId); }
  @Roles(...PUBLISHER_STAFF) @Put('publishing/stories/:id/order') reorder(@Param('id', Id()) id: string, @Body() d: ReorderDto) { return this.svc.reorder(id, d.ids); }
  @Roles(...PUBLISHER_STAFF) @Patch('publishing/story-resources/:id') updRes(@Param('id', Id()) id: string, @Body() d: ResourceDto) { return this.svc.updateResource(id, d); }
  @Roles(...PUBLISHER_STAFF) @Put('publishing/stories/:id/levels') levels(@Param('id', Id()) id: string, @Body() d: LevelsDto) { return this.svc.setLevels(id, d.levels); }
  @Roles(...PUBLISHER_STAFF) @Delete('publishing/story-resources/:id') delRes(@Param('id', Id()) id: string) { return this.svc.removeResource(id); }

  // ---------- school admin ----------
  @Roles('SCHOOL_ADMIN') @Get('school/stories') schoolList() { return this.svc.schoolList(); }
  @Roles('SCHOOL_ADMIN') @Get('school/stories-options') schoolOptions() { return this.svc.schoolOptions(); }
  @Roles('SCHOOL_ADMIN') @Put('school/stories/:id') schoolSet(@Param('id', Id()) id: string, @Body() d: SchoolSetDto) { return this.svc.schoolSet(id, d.grades); }

  // ---------- teacher ----------
  @Roles('TEACHER') @Get('teacher/stories') teacherList() { return this.svc.teacherList(); }
  @Roles('TEACHER') @Post('teacher/stories/:id/assign') assign(@Param('id', Id()) id: string, @Body() d: AssignDto) { return this.svc.assign(id, d.classId, d.dueAt, d.note); }
  @Roles('TEACHER') @Delete('teacher/story-assignments/:id') unassign(@Param('id', Id()) id: string) { return this.svc.unassign(id); }
  /** A story pack's levels for a class: when each opens. */
  @Roles('TEACHER') @Get('teacher/stories/:id/plan') plan(@Param('id', Id()) id: string, @Query('classId', Id()) classId: string) { return this.svc.planGet(id, classId); }
  @Roles('TEACHER') @Put('teacher/stories/:id/plan') setPlan(@Param('id', Id()) id: string, @Body() d: PlanDto) { return this.svc.planSet(id, d.classId, d.levels); }
  @Roles('TEACHER', 'SCHOOL_ADMIN') @Get('teacher/stories/:id/results') results(@Param('id', Id()) id: string, @Query('classId', Id()) classId: string) { return this.svc.results(id, classId); }

  // ---------- student ----------
  @Roles('STUDENT') @Get('student/stories') studentList() { return this.svc.studentList(); }
  @Roles('STUDENT') @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Post('student/stories/:id/progress')
  progress(@Param('id', Id()) id: string, @Body() d: ProgressDto) { return this.svc.progress(id, d.percent); }

  // ---------- everyone who may open it ----------
  @Get('stories/:id') view(@Param('id', Id()) id: string) { return this.svc.view(id); }
  /** A story that is a whole app / CD: signed addresses of its pages, in order. */
  /** A story pack: its levels and items (locked levels say when they open). */
  @Get('stories/:id/pack') pack(@Param('id', Id()) id: string) { return this.svc.pack(id); }
  @Get('story-resources/:id/open') openItem(@Param('id', Id()) id: string) { return this.svc.openItem(id); }
  @Throttle({ default: { limit: 120, ttl: 60_000 } }) @Post('story-resources/:id/done') itemDone(@Param('id', Id()) id: string) { return this.svc.itemDone(id); }
  @Get('story-resources/:id/play') play(@Param('id', Id()) id: string) { return this.svc.packageLink(id); }
  @SkipThrottle() @Get('stories/:id/cover')
  async coverImg(@Param('id', Id()) id: string, @Query('v') v: string | undefined, @Res() res: Response) {
    const c = await this.svc.cover(id);
    res.setHeader('Content-Type', c.mime); res.setHeader('Cache-Control', v ? 'private, max-age=31536000, immutable' : 'private, max-age=3600'); res.setHeader('X-Content-Type-Options', 'nosniff');
    c.stream.on('error', () => res.destroy()).pipe(res);
  }
}

@Module({ imports: [LmsModule, StorageModule, FlipbookModule], controllers: [StoriesController], providers: [StoriesService], exports: [StoriesService] })
export class StoriesModule implements OnModuleInit {
  constructor(private readonly assets: AssetsService, private readonly stories: StoriesService) {}
  onModuleInit() { this.assets.setAccessChecker((assetId) => this.stories.canAccessAsset(assetId)); }
}
