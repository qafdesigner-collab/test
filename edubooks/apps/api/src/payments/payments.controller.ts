import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Response } from 'express';
import { memoryStorage } from 'multer';
import { ManualTx, Roles } from '../common/decorators';
import { DbService } from '../db/db.service';
import { NotificationsModule } from '../notifications/notifications.controller';
import { StoriesModule } from '../stories/stories.controller';
import { METHODS, Method, PaymentsService, PROOF_MAX } from './payments.service';
import { Provider } from './gateways';

class BankDto {
  @IsOptional() @IsString() @MaxLength(120) accountName?: string;
  @IsOptional() @IsString() @MaxLength(120) bankName?: string;
  @IsOptional() @IsString() @MaxLength(60) iban?: string;
  @IsOptional() @IsString() @MaxLength(20) swift?: string;
  @IsOptional() @IsString() @MaxLength(40) accountNumber?: string;
  @IsOptional() @IsString() @MaxLength(120) branch?: string;
  @IsOptional() @IsString() @MaxLength(1000) instructions?: string;
}
class LinkDto {
  @IsOptional() @IsString() @MaxLength(500) url?: string;
  @IsOptional() @IsString() @MaxLength(80) label?: string;
  @IsOptional() @IsString() @MaxLength(1000) instructions?: string;
}
class SettingsDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsString() @Length(3, 3) currency?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsOptional() @IsBoolean() schoolOn?: boolean;
  @IsOptional() @IsBoolean() bankOn?: boolean;
  @IsOptional() @ValidateNested() @Type(() => BankDto) bank?: BankDto;
  @IsOptional() @IsBoolean() linkOn?: boolean;
  @IsOptional() @ValidateNested() @Type(() => LinkDto) link?: LinkDto;
  @IsOptional() @IsBoolean() cardOn?: boolean;
  @IsOptional() @IsIn(['NGENIUS', 'TELR', 'STRIPE', null]) cardProvider?: Provider | null;
  @IsOptional() @IsObject() cardConfig?: Record<string, string | boolean>;
  @IsOptional() @IsString() @MaxLength(400) cardSecret?: string;
}
class RequestDto { @IsOptional() @IsUUID() studentId?: string; @IsUUID() storyId!: string; @IsOptional() @IsString() @MaxLength(500) note?: string; }
class BuyDto { @IsUUID() studentId!: string; @IsUUID() storyId!: string; @IsIn(METHODS) method!: Method; @IsOptional() @IsString() @MaxLength(500) note?: string; }
class BuyBookDto { @IsUUID() studentId!: string; @IsUUID() productId!: string; @IsIn(METHODS) method!: Method; @IsOptional() @IsString() @MaxLength(500) note?: string; }
class ParentBookDto { @IsOptional() @IsBoolean() on?: boolean; @IsOptional() @IsInt() @Min(0) @Max(100000000) priceCents?: number | null; }
class NoteDto { @IsOptional() @IsString() @MaxLength(500) note?: string; }
class DecideDto { @IsBoolean() approve!: boolean; @IsOptional() @IsString() @MaxLength(500) reply?: string; }
const Id = () => new ParseUUIDPipe();
/** Who looks after payments at the publisher: admins and sales (they already handle the orders). */
const MONEY = ['PUBLISHER_ADMIN', 'PUBLISHER_SALES'];

/** The site address the payer comes back to after paying on the card gateway's page. */
function originOf(req: any) {
  const o = String(req.headers?.origin ?? '');
  if (/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(o)) return o;
  const proto = String(req.headers?.['x-forwarded-proto'] ?? req.protocol ?? 'https').split(',')[0].trim();
  const host = String(req.headers?.['x-forwarded-host'] ?? req.headers?.host ?? '').split(',')[0].trim();
  return /^[A-Za-z0-9.-]+(:\d+)?$/.test(host) ? `${proto === 'http' ? 'http' : 'https'}://${host}` : '';
}

@ApiTags('payments')
@Controller()
export class PaymentsController {
  constructor(private readonly svc: PaymentsService, private readonly db: DbService) {}

  // ---------- publisher ----------
  @Roles(...MONEY) @Get('publishing/payment-settings') settings() { return this.svc.settings(); }
  @Roles('PUBLISHER_ADMIN') @Put('publishing/payment-settings') save(@Body() d: SettingsDto) { return this.svc.saveSettings(d); }
  @Roles('PUBLISHER_ADMIN') @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post('publishing/payment-settings/test') @HttpCode(200) test() { return this.svc.testCard(); }
  @Roles(...MONEY) @Get('publishing/parent-books') parentBooks() { return this.svc.parentBooks(); }
  @Roles('PUBLISHER_ADMIN') @Put('publishing/parent-books/:id') setParentBook(@Param('id', Id()) id: string, @Body() d: ParentBookDto) { return this.svc.setParentBook(id, d); }
  @Roles(...MONEY) @Get('publishing/payments') list(@Query('status') status?: string) { return this.svc.list(status?.slice(0, 20)); }
  @Roles(...MONEY) @Post('publishing/payments/:id/approve') @HttpCode(200) approve(@Param('id', Id()) id: string, @Body() d: NoteDto) { return this.svc.approve(id, d.note); }
  @Roles(...MONEY) @Post('publishing/payments/:id/reject') @HttpCode(200) reject(@Param('id', Id()) id: string, @Body() d: NoteDto) { return this.svc.reject(id, d.note ?? ''); }

  // ---------- school admin: story requests ----------
  @Roles('SCHOOL_ADMIN') @Get('school/story-requests') requests(@Query('status') status?: string) { return this.svc.schoolRequests(['PENDING', 'APPROVED', 'DECLINED', 'ALL'].includes(status ?? '') ? status : 'PENDING'); }
  @Roles('SCHOOL_ADMIN') @Post('school/story-requests/:id/decide') @HttpCode(200) decide(@Param('id', Id()) id: string, @Body() d: DecideDto) { return this.svc.decide(id, d.approve, d.reply); }

  // ---------- the story shop: students and parents ----------
  @Roles('STUDENT', 'PARENT') @Get('shop/stories') shop(@Query('studentId') studentId?: string) { return this.svc.shop(studentId && /^[0-9a-f-]{36}$/i.test(studentId) ? studentId : undefined); }
  @Roles('STUDENT', 'PARENT') @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Post('shop/requests') @HttpCode(200) request(@Body() d: RequestDto) { return this.svc.request(d); }
  @Roles('PARENT') @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Post('shop/purchases') @HttpCode(200) buy(@Body() d: BuyDto, @Req() req: any) { return this.svc.buy(d, originOf(req)); }
  @Roles('PARENT') @Get('shop/books') books(@Query('studentId') studentId?: string) { return this.svc.bookShop(studentId && /^[0-9a-f-]{36}$/i.test(studentId) ? studentId : undefined); }
  @Roles('PARENT') @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Post('shop/book-purchases') @HttpCode(200) buyBook(@Body() d: BuyBookDto, @Req() req: any) { return this.svc.buyBook(d, originOf(req)); }
  @Roles('PARENT') @Get('shop/purchases') mine() { return this.svc.myPurchases(); }
  @Roles('PARENT', ...MONEY) @Get('shop/purchases/:id') one(@Param('id', Id()) id: string) { return this.svc.purchase(id); }
  @Roles('PARENT') @Post('shop/purchases/:id/cancel') @HttpCode(200) cancel(@Param('id', Id()) id: string) { return this.svc.cancel(id); }
  @Roles('PARENT', ...MONEY) @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Post('shop/purchases/:id/check') @HttpCode(200) check(@Param('id', Id()) id: string) { return this.svc.check(id); }
  /** The proof of a bank transfer: a photo or PDF of the receipt (up to 5 MB). */
  @Roles('PARENT') @ManualTx() @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post('shop/purchases/:id/proof') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: PROOF_MAX, files: 1 } }))
  proof(@Param('id', Id()) id: string, @UploadedFile() file: Express.Multer.File, @Body() d: NoteDto, @Req() req: any) {
    return this.db.withContext(req.ctx, () => this.svc.proof(id, file, typeof d?.note === 'string' ? d.note : undefined));
  }
  @Roles('PARENT', ...MONEY) @Get('shop/purchases/:id/proof')
  async proofFile(@Param('id', Id()) id: string, @Res() res: Response) {
    const f = await this.svc.proofFile(id);
    res.setHeader('Content-Type', f.mime); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(f.name)}"`);
    res.end(f.data);
  }
}

@Module({ imports: [StoriesModule, NotificationsModule], controllers: [PaymentsController], providers: [PaymentsService] })
export class PaymentsModule {}
