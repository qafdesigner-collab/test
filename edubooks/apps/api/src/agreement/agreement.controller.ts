import { BadRequestException, Body, Controller, Get, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { createHash } from 'crypto';
import { sql } from 'drizzle-orm';
import { Roles } from '../common/decorators';
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { AGREEMENT_BASE_VERSION, AgreementParties, CONFIRMATIONS, EMIRATES, PLACEHOLDERS, Section, agreementSections, agreementText, editableTemplate, fillTemplate } from './uae-agreement';

const TITLE = 'School Service Agreement';

class AcceptDto {
  @IsString() @MinLength(3) @MaxLength(120) signerName!: string;
  @IsString() @MinLength(2) @MaxLength(120) signerTitle!: string;
  @IsString() @MaxLength(40) version!: string;
  @IsArray() @ArrayMinSize(CONFIRMATIONS.length) @ArrayMaxSize(CONFIRMATIONS.length) @IsBoolean({ each: true }) confirm!: boolean[];
}
class SectionDto {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @MaxLength(6000, { each: true }) paragraphs!: string[];
}
class SettingsDto {
  /** The whole edited text; null goes back to the standard UAE text. */
  @IsOptional() @IsArray() @ArrayMaxSize(80) @ValidateNested({ each: true }) @Type(() => SectionDto) custom?: SectionDto[] | null;
  @IsOptional() @IsBoolean() reset?: boolean;
  @IsOptional() @IsBoolean() required?: boolean;
  @IsOptional() @IsIn(EMIRATES) emirate?: string;
  @IsOptional() @IsIn(['ONSHORE', 'DIFC', 'ADGM']) courts?: 'ONSHORE' | 'DIFC' | 'ADGM';
  @IsOptional() @IsString() @MaxLength(20000) extra?: string;
}

/**
 * The school service agreement under UAE law: the school's administrator reads and accepts it (name, job title,
 * four confirmations) before using the school area; each acceptance is kept unchanged as evidence, with the exact
 * text, its fingerprint, time and internet address. The super admin sets the emirate and courts, adds terms and
 * sees which schools have signed.
 */
@ApiTags('agreement')
@Controller('agreement')
export class AgreementController {
  constructor(private readonly db: DbService, private readonly audit: AuditService) {}
  private async rows(q: ReturnType<typeof sql>) { return (await this.db.q.execute(q)).rows as any[]; }

  private async settings() {
    const [s] = await this.rows(sql`SELECT * FROM agreement_settings WHERE publisher_id = ${this.db.ctx.publisherId}`);
    return { required: s?.required ?? true, emirate: s?.emirate ?? 'Dubai', courts: (s?.courts ?? 'ONSHORE') as AgreementParties['courts'], extra: s?.extra ?? '',
      revision: s?.revision ?? 1, updatedAt: s?.updated_at ?? null, custom: (Array.isArray(s?.custom) && s.custom.length ? s.custom : null) as Section[] | null };
  }
  private version(rev: number) { return `${AGREEMENT_BASE_VERSION}.${rev}`; }

  private async build(schoolId: string | null) {
    const st = await this.settings();
    const [p] = await this.rows(sql`SELECT name, coalesce(settings -> 'company', '{}') AS c FROM publishers WHERE id = ${this.db.ctx.publisherId}`);
    const c = p?.c ?? {};
    const [s] = schoolId ? await this.rows(sql`SELECT name, address, city, email, is_demo FROM schools WHERE id = ${schoolId}`) : [null];
    const join = (...x: (string | null | undefined)[]) => x.map((v) => (v ?? '').trim()).filter(Boolean).join(', ');
    const parties: AgreementParties = {
      provider: (c.legalName || c.tradeName || p?.name || 'the Provider').trim(), providerAddress: join(c.address, c.city, c.country),
      providerLicence: (c.registrationNo ?? '').trim(), providerEmail: (c.email ?? '').trim(), product: (c.tradeName || p?.name || 'Knowledge Gate').trim(),
      school: s?.name ?? '[School name]', schoolAddress: join(s?.address, s?.city), schoolEmail: (s?.email ?? '').trim(),
      emirate: st.emirate, courts: st.courts,
    };
    const sections = st.custom ? [...fillTemplate(st.custom, parties), ...agreementSections(parties, st.extra).filter((x) => x.title.startsWith('21. '))] : agreementSections(parties, st.extra);
    const body = agreementText(TITLE, sections);
    return { st, parties, school: s, sections, body, hash: createHash('sha256').update(body).digest('hex'), version: this.version(st.revision) };
  }

  /** The school admin: the agreement for this school, and whether the current version is signed. */
  @Roles('SCHOOL_ADMIN') @Get()
  async mine() {
    const schoolId = this.db.ctx.schoolId!;
    const a = await this.build(schoolId);
    const history = await this.rows(sql`SELECT id, version, signer_name, signer_title, accepted_at FROM school_agreements WHERE school_id = ${schoolId} ORDER BY accepted_at DESC LIMIT 20`);
    const signed = history.find((h) => h.version === a.version) ?? null;
    return { title: TITLE, version: a.version, sections: a.sections, confirmations: CONFIRMATIONS, demo: !!a.school?.is_demo,
      required: a.st.required && !a.school?.is_demo, signed: !!signed,
      history: history.map((h) => ({ id: h.id, version: h.version, signerName: h.signer_name, signerTitle: h.signer_title, acceptedAt: h.accepted_at, current: h.version === a.version })) };
  }

  @Roles('SCHOOL_ADMIN') @Post('accept')
  async accept(@Body() d: AcceptDto, @Req() req: any) {
    const ctx = this.db.ctx; const a = await this.build(ctx.schoolId!);
    if (d.version !== a.version) throw new BadRequestException('The agreement was updated while you were reading it — please read the new version and accept again.');
    if (!d.confirm.every(Boolean)) throw new BadRequestException('Tick all four boxes to accept the agreement.');
    if (req.ctx?.impersonatorId) throw new BadRequestException('The agreement must be accepted by the school’s own administrator, not while “logged in as” them.');
    const [already] = await this.rows(sql`SELECT id FROM school_agreements WHERE school_id = ${ctx.schoolId} AND version = ${a.version} LIMIT 1`);
    if (already) return { ok: true, id: already.id };
    const [u] = await this.rows(sql`SELECT email FROM users WHERE id = ${ctx.userId}`);
    const [r] = await this.rows(sql`INSERT INTO school_agreements (publisher_id, school_id, version, text_hash, body, signer_id, signer_name, signer_title, signer_email, confirmations, ip, user_agent)
      VALUES (${ctx.publisherId}, ${ctx.schoolId}, ${a.version}, ${a.hash}, ${a.body}, ${ctx.userId}, ${d.signerName.trim()}, ${d.signerTitle.trim()}, ${u?.email ?? null},
        ${JSON.stringify(CONFIRMATIONS)}::jsonb, ${req.ip ?? null}, ${String(req.headers?.['user-agent'] ?? '').slice(0, 300)}) RETURNING id`);
    await this.audit.log('agreement.accept', 'school', ctx.schoolId!, `${d.signerName.trim()} (${d.signerTitle.trim()}) accepted the School Service Agreement ${a.version}`);
    return { ok: true, id: r.id };
  }

  /** One signed record with the exact text (the school sees its own; the publisher's staff see all). */
  @Roles('SCHOOL_ADMIN', 'PUBLISHER_ADMIN', 'PUBLISHER_SALES') @Get('records/:id')
  async record(@Param('id', new ParseUUIDPipe()) id: string) {
    const [r] = await this.rows(sql`SELECT a.*, s.name AS school_name, s.code AS school_code FROM school_agreements a JOIN schools s ON s.id = a.school_id WHERE a.id = ${id}`);
    if (!r) throw new NotFoundException('Agreement record not found');
    return { id: r.id, school: r.school_name, schoolCode: r.school_code, version: r.version, textHash: r.text_hash, body: r.body, signerName: r.signer_name, signerTitle: r.signer_title,
      signerEmail: r.signer_email, confirmations: r.confirmations, ip: r.ip, userAgent: r.user_agent, acceptedAt: r.accepted_at };
  }

  /** The super admin: settings, a preview and every school's status. */
  @Roles('PUBLISHER_ADMIN') @Get('settings')
  async getSettings() {
    const a = await this.build(null);
    // what the editor starts from: the saved edited text, or the standard text with the school's details as placeholders
    const editable = a.st.custom ?? editableTemplate(a.parties);
    return { ...a.st, edited: !!a.st.custom, editable, placeholders: PLACEHOLDERS, version: a.version, emirates: EMIRATES, title: TITLE, sections: a.sections, confirmations: CONFIRMATIONS };
  }

  @Roles('PUBLISHER_ADMIN') @Put('settings')
  async saveSettings(@Body() d: SettingsDto) {
    const cur = await this.settings();
    const clean = (x: SectionDto[]) => x.map((v) => ({ title: v.title.trim(), paragraphs: v.paragraphs.map((t) => t.trim()).filter(Boolean) })).filter((v) => v.title);
    const custom = d.reset ? null : d.custom !== undefined ? (d.custom && d.custom.length ? clean(d.custom) : null) : cur.custom;
    if (custom && !custom.some((v) => v.paragraphs.length)) throw new BadRequestException('The agreement needs some text.');
    const next = { required: d.required ?? cur.required, emirate: d.emirate ?? cur.emirate, courts: d.courts ?? cur.courts, extra: (d.extra ?? cur.extra).trim(), custom };
    const textChanged = next.emirate !== cur.emirate || next.courts !== cur.courts || next.extra !== cur.extra.trim() || JSON.stringify(custom) !== JSON.stringify(cur.custom);
    const revision = cur.revision + (textChanged ? 1 : 0);
    await this.db.q.execute(sql`INSERT INTO agreement_settings (publisher_id, required, emirate, courts, extra, custom, revision, updated_by)
      VALUES (${this.db.ctx.publisherId}, ${next.required}, ${next.emirate}, ${next.courts}, ${next.extra}, ${custom ? JSON.stringify(custom) : null}::jsonb, ${revision}, ${this.db.ctx.userId})
      ON CONFLICT (publisher_id) DO UPDATE SET required = EXCLUDED.required, emirate = EXCLUDED.emirate, courts = EXCLUDED.courts, extra = EXCLUDED.extra, custom = EXCLUDED.custom,
        revision = EXCLUDED.revision, updated_by = EXCLUDED.updated_by, updated_at = now()`);
    await this.audit.log('agreement.settings', 'publisher', this.db.ctx.publisherId,
      `${textChanged ? `New agreement version ${this.version(revision)} — schools must accept it again` : 'Agreement settings saved'} (${next.required ? 'required' : 'not required'}, ${next.emirate}, ${next.courts}${custom ? ', edited text' : ''})`);
    return this.getSettings();
  }

  @Roles('PUBLISHER_ADMIN', 'PUBLISHER_SALES') @Get('schools')
  async schools() {
    const st = await this.settings(); const version = this.version(st.revision);
    const list = await this.rows(sql`SELECT s.id, s.name, s.code, s.is_demo, s.status,
        (SELECT row_to_json(x) FROM (SELECT a.id, a.version, a.signer_name, a.signer_title, a.accepted_at FROM school_agreements a WHERE a.school_id = s.id ORDER BY a.accepted_at DESC LIMIT 1) x) AS last
      FROM schools s ORDER BY s.is_demo, s.name`);
    return { version, required: st.required, schools: list.map((s) => ({ id: s.id, name: s.name, code: s.code, demo: s.is_demo, status: s.status,
      last: s.last ? { id: s.last.id, version: s.last.version, signerName: s.last.signer_name, signerTitle: s.last.signer_title, acceptedAt: s.last.accepted_at } : null,
      state: s.is_demo ? 'DEMO' : s.last?.version === version ? 'SIGNED' : s.last ? 'OLD' : 'PENDING' })) };
  }
}

@Module({ controllers: [AgreementController] })
export class AgreementModule {}
