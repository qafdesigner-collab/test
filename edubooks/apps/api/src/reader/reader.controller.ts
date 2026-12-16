import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { PartialType } from '@nestjs/swagger';
import { Roles } from '../common/decorators';
import { ReaderService } from './reader.service';

class ProgressDto { @IsUUID() componentId: string; @Type(() => Number) @IsInt() @Min(1) @Max(5000) page: number; }
class BookmarkDto extends ProgressDto { @IsOptional() @IsString() @MaxLength(300) note?: string; }
export class HotspotDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(5000) page: number;
  @IsNumber() @Min(0) @Max(1) x: number; @IsNumber() @Min(0) @Max(1) y: number;
  @IsNumber() @Min(0.01) @Max(1) w: number; @IsNumber() @Min(0.01) @Max(1) h: number;
  @IsIn(['NOTE', 'AUDIO', 'VIDEO', 'LINK', 'GAME', 'IMAGE', 'TRACE', 'DRAW', 'READ', 'GOTO', 'PUZZLE', 'MATCH', 'MEMORY']) kind: 'NOTE' | 'AUDIO' | 'VIDEO' | 'LINK' | 'GAME' | 'IMAGE' | 'TRACE' | 'DRAW' | 'READ' | 'GOTO' | 'PUZZLE' | 'MATCH' | 'MEMORY';
  @IsOptional() @IsString() @MaxLength(120) title?: string;
  @IsOptional() @IsString() @MaxLength(4000) body?: string;
  @IsOptional() @IsString() @MaxLength(500) url?: string | null;
  @IsOptional() @IsUUID() gameId?: string | null;
  /** the publisher's own video / audio / picture file (uploaded with page-media-from-upload) */
  @IsOptional() @IsUUID() assetId?: string | null;
  /** show the video or picture on the page itself instead of as a tappable icon */
  @IsOptional() @IsBoolean() inline?: boolean;
  /** extra settings, e.g. the writing path of a tracing area */
  @IsOptional() @IsObject() data?: Record<string, unknown>;
  /** teachers: which of their classes / sections the element is for */
  @IsOptional() @IsArray() @ArrayMaxSize(60) @IsUUID('all', { each: true }) classIds?: string[];
}
class WorkDto {
  @IsOptional() @IsString() @MaxLength(1_500_000) image?: string; @IsOptional() @IsUUID() audioId?: string; @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(3) stars?: number;
  /** puzzle, matching and memory games: how it went (pieces placed, right answers, moves, seconds…) */
  @IsOptional() @IsObject() result?: Record<string, unknown>;
}
class CommentDto { @IsOptional() @IsIn(['OK', 'REDO']) verdict?: 'OK' | 'REDO'; @IsOptional() @IsString() @MaxLength(500) comment?: string; @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(3) stars?: number; }
class UpdateHotspotDto extends PartialType(HotspotDto) {}
const Id = () => new ParseUUIDPipe();
const READERS = ['SCHOOL_ADMIN', 'TEACHER', 'STUDENT', 'PUBLISHER_ADMIN', 'PUBLISHER_EDITOR', 'PUBLISHER_SALES'];

@ApiTags('reader')
@Roles(...READERS)
@Controller('reader')
export class ReaderController {
  constructor(private readonly svc: ReaderService) {}
  /** the publisher's team sees every book like a teacher (with resources) */
  @Roles('PUBLISHER_ADMIN', 'PUBLISHER_EDITOR', 'PUBLISHER_SALES') @Get('team-library') teamLibrary() { return this.svc.teamLibrary(); }
  @Get('editions/:id') edition(@Param('id', Id()) id: string) { return this.svc.edition(id); }
  @Get('flip-sound') async flipSound(@Res() res: Response) {
    const f = await this.svc.flipSoundFile();
    if (!f) { res.status(204).end(); return; }
    res.setHeader('Content-Type', f.mime); res.setHeader('Content-Length', String(f.size)); res.setHeader('Cache-Control', 'private, max-age=86400');
    f.stream.on('error', () => res.destroy()).pipe(res);
  }
  @Get('components/:id/pdf') pdf(@Param('id', Id()) id: string) { return this.svc.pdfLink(id); }
  @Roles('SCHOOL_ADMIN', 'TEACHER', 'STUDENT') @Put('progress') progress(@Body() d: ProgressDto) { return this.svc.saveProgress(d.componentId, d.page); }
  @Roles('SCHOOL_ADMIN', 'TEACHER', 'STUDENT') @Post('bookmarks') bookmark(@Body() d: BookmarkDto) { return this.svc.addBookmark(d.componentId, d.page, d.note ?? ''); }
  @Get('components/:id/hotspots') hotspots(@Param('id', Id()) id: string) { return this.svc.hotspots(id); }
  @Roles('PUBLISHER_ADMIN', 'PUBLISHER_EDITOR', 'TEACHER') @Post('components/:id/hotspots') addHotspot(@Param('id', Id()) id: string, @Body() d: HotspotDto) { return this.svc.addHotspot(id, d); }
  @Roles('PUBLISHER_ADMIN', 'PUBLISHER_EDITOR', 'TEACHER') @Patch('hotspots/:id') updHotspot(@Param('id', Id()) id: string, @Body() d: UpdateHotspotDto) { return this.svc.updateHotspot(id, d); }
  @Roles('PUBLISHER_ADMIN', 'PUBLISHER_EDITOR', 'TEACHER') @Delete('hotspots/:id') delHotspot(@Param('id', Id()) id: string) { return this.svc.removeHotspot(id); }
  @Roles('STUDENT') @Post('hotspots/:id/work') sendWork(@Param('id', Id()) id: string, @Body() d: WorkDto) { return this.svc.sendWork(id, d); }
  @Roles('STUDENT') @Get('hotspots/:id/my-work') myWork(@Param('id', Id()) id: string) { return this.svc.myWork(id); }
  @Roles('STUDENT') @Get('components/:id/my-work') myPageWork(@Param('id', Id()) id: string) { return this.svc.myPageWork(id); }
  @Roles('STUDENT') @Get('my-work') myWorkAll() { return this.svc.myWorkAll(); }
  @Roles('STUDENT') @Get('my-work/:id/image') async myWorkImage(@Param('id', Id()) id: string, @Res() res: Response) {
    const w = await this.svc.myWorkImage(id); res.setHeader('Content-Type', w.mime); res.setHeader('Cache-Control', 'private, max-age=86400'); res.end(w.bytes);
  }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Get('work/classes') workClasses() { return this.svc.workClasses(); }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Get('work/classes/:id') workClass(@Param('id', Id()) id: string, @Query('date') date?: string) {
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('The date must look like 2026-12-16');
    return this.svc.workClass(id, date || undefined);
  }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Get('work') work(@Query('classId') classId?: string) { return this.svc.workList(classId || undefined); }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Get('work/:id/image') async workImage(@Param('id', Id()) id: string, @Res() res: Response) {
    const w = await this.svc.workImage(id); res.setHeader('Content-Type', w.mime); res.setHeader('Cache-Control', 'private, max-age=3600'); res.end(w.bytes);
  }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Patch('work/:id') comment(@Param('id', Id()) id: string, @Body() d: CommentDto) { return this.svc.commentWork(id, d); }
  @Roles('SCHOOL_ADMIN', 'TEACHER', 'STUDENT') @Delete('bookmarks/:id') unbookmark(@Param('id', Id()) id: string) { return this.svc.removeBookmark(id); }
}
