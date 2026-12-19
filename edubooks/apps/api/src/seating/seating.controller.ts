import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsObject, IsOptional, IsString, IsUUID, Length, ArrayMaxSize } from 'class-validator';
import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { Roles } from '../common/decorators';
import { AccessService } from '../lms/access.service';
import { LmsModule } from '../lms/lms.module';

const Id = () => new ParseUUIDPipe();

/** Tables and desks have seats; the rest (teacher's desk, board, door …) are just drawn. */
export const SEAT_TYPES = ['desk', 'rect', 'round', 'square'] as const;
export const ITEM_TYPES = [...SEAT_TYPES, 'teacher', 'board', 'door', 'window', 'cupboard', 'shelf', 'plant', 'text'] as const;
export type Item = { id: string; type: (typeof ITEM_TYPES)[number]; x: number; y: number; w: number; h: number; rot: number; seats: number; label?: string };

class PlanDto {
  @IsUUID() classId!: string;
  @IsString() @Length(1, 80) name!: string;
  @IsOptional() @IsObject() room?: { w: number; h: number };
  @IsOptional() @IsArray() @ArrayMaxSize(300) items?: Item[];
  @IsOptional() @IsObject() seats?: Record<string, string>;
  @IsOptional() @IsBoolean() main?: boolean;
}

const num = (v: unknown, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n * 10) / 10)) : d; };

/** Keeps only what the editor can draw, inside the room. */
export function cleanPlan(room: any, items: any[], seats: any, students: Set<string>) {
  const r = { w: num(room?.w, 20, 300, 80), h: num(room?.h, 20, 300, 60) };
  const ids = new Set<string>();
  const list: Item[] = [];
  for (const it of Array.isArray(items) ? items.slice(0, 300) : []) {
    if (!it || !ITEM_TYPES.includes(it.type)) continue;
    const id = String(it.id ?? '').slice(0, 40); if (!/^[\w-]{1,40}$/.test(id) || ids.has(id)) continue;
    ids.add(id);
    const w = num(it.w, 1, r.w, 10); const h = num(it.h, 1, r.h, 10);
    list.push({ id, type: it.type, w, h, x: num(it.x, -w / 2, r.w - w / 2, 0), y: num(it.y, -h / 2, r.h - h / 2, 0), rot: ((Math.round(Number(it.rot) / 15) * 15 % 360) + 360) % 360 || 0,
      seats: (SEAT_TYPES as readonly string[]).includes(it.type) ? Math.round(num(it.seats, 1, 12, 1)) : 0, ...(it.label ? { label: String(it.label).slice(0, 40) } : {}) });
  }
  const valid = new Map(list.map((i) => [i.id, i.seats]));
  const s: Record<string, string> = {}; const used = new Set<string>();
  for (const [k, v] of Object.entries(seats && typeof seats === 'object' ? seats : {})) {
    const [iid, n] = k.split(':'); const max = valid.get(iid);
    if (max === undefined || !(Number(n) >= 0 && Number(n) < max) || typeof v !== 'string' || !students.has(v) || used.has(v)) continue;
    s[`${iid}:${Number(n)}`] = v; used.add(v);
  }
  return { room: r, items: list, seats: s };
}

@Injectable()
export class SeatingService {
  constructor(private readonly db: DbService, private readonly access: AccessService, private readonly audit: AuditService) {}
  private get ctx() { return this.db.ctx; }
  private async rows(s: ReturnType<typeof sql>) { return (await this.db.q.execute(s)).rows as any[]; }

  /** Admins and the class teacher manage every plan of a class; when a class has no class teacher, its teachers choose the main plan. */
  private async rights(classId: string) {
    const c = await this.access.assertTeaches(classId);
    const manager = this.access.is('SCHOOL_ADMIN') || c.classTeacherId === this.ctx.userId;
    return { c, manager, canSetMain: manager || !c.classTeacherId };
  }
  private async roster(classId: string) {
    return this.rows(sql`SELECT u.id, u.display_name AS "displayName", u.username FROM enrolments e JOIN users u ON u.id = e.student_id
      WHERE e.class_id = ${classId} ORDER BY u.display_name`);
  }
  private view(p: any, me: { manager: boolean; canSetMain: boolean }) {
    const mine = p.owner_id === this.ctx.userId;
    return { id: p.id, classId: p.class_id, name: p.name, room: p.room, items: p.items, seats: p.seats, isMain: p.is_main, ownerId: p.owner_id, owner: p.owner ?? null, mine,
      updatedAt: p.updated_at, canEdit: mine || me.manager, canSetMain: me.canSetMain };
  }

  async list(classId: string) {
    const me = await this.rights(classId);
    const rows = await this.rows(sql`SELECT p.*, u.display_name AS owner, jsonb_array_length(p.items) AS n_items,
        (SELECT count(*)::int FROM jsonb_object_keys(p.seats)) AS n_seated
      FROM seating_plans p LEFT JOIN users u ON u.id = p.owner_id
      WHERE p.class_id = ${classId} AND (${me.manager} OR p.owner_id = ${this.ctx.userId} OR p.is_main)
      ORDER BY p.is_main DESC, p.updated_at DESC`);
    return { classTeacherId: me.c.classTeacherId, manager: me.manager, canSetMain: me.canSetMain,
      plans: rows.map((p) => ({ id: p.id, name: p.name, isMain: p.is_main, owner: p.owner, mine: p.owner_id === this.ctx.userId, updatedAt: p.updated_at, items: p.n_items, seated: p.n_seated, room: p.room })) };
  }

  async get(id: string) {
    const [p] = await this.rows(sql`SELECT p.*, u.display_name AS owner FROM seating_plans p LEFT JOIN users u ON u.id = p.owner_id WHERE p.id = ${id}`);
    if (!p) throw new NotFoundException('Seating plan not found');
    const me = await this.rights(p.class_id);
    if (!me.manager && !p.is_main && p.owner_id !== this.ctx.userId) throw new ForbiddenException('This is another teacher’s seating plan');
    const [cls] = await this.rows(sql`SELECT name, section FROM classes WHERE id = ${p.class_id}`);
    return { ...this.view(p, me), className: [cls?.name, cls?.section].filter(Boolean).join(' '), roster: await this.roster(p.class_id) };
  }

  private async write(d: PlanDto) {
    const students = new Set((await this.roster(d.classId)).map((s) => s.id as string));
    return cleanPlan(d.room, d.items ?? [], d.seats ?? {}, students);
  }

  async create(d: PlanDto) {
    const me = await this.rights(d.classId);
    const p = await this.write(d);
    const [{ n }] = await this.rows(sql`SELECT count(*)::int AS n FROM seating_plans WHERE class_id = ${d.classId} AND is_main`);
    const main = me.canSetMain && (d.main || n === 0);
    if (main) await this.db.q.execute(sql`UPDATE seating_plans SET is_main = false WHERE class_id = ${d.classId} AND is_main`);
    const [r] = await this.rows(sql`INSERT INTO seating_plans (publisher_id, school_id, class_id, owner_id, name, room, items, seats, is_main)
      VALUES (${me.c.publisherId}, ${me.c.schoolId}, ${d.classId}, ${this.ctx.userId}, ${d.name.trim()}, ${JSON.stringify(p.room)}::jsonb, ${JSON.stringify(p.items)}::jsonb, ${JSON.stringify(p.seats)}::jsonb, ${main}) RETURNING id`);
    await this.audit.log('seating.create', 'class', d.classId, `Made the seating plan “${d.name.trim()}”`);
    return this.get(r.id);
  }

  private async editable(id: string) {
    const [p] = await this.rows(sql`SELECT * FROM seating_plans WHERE id = ${id}`);
    if (!p) throw new NotFoundException('Seating plan not found');
    const me = await this.rights(p.class_id);
    if (p.owner_id !== this.ctx.userId && !me.manager) throw new ForbiddenException('Only its teacher, the class teacher or the school admin can change this plan');
    return { p, me };
  }

  async update(id: string, d: PlanDto) {
    const { p } = await this.editable(id);
    if (d.classId !== p.class_id) throw new BadRequestException('A plan stays with its class');
    const c = await this.write(d);
    await this.db.q.execute(sql`UPDATE seating_plans SET name = ${d.name.trim()}, room = ${JSON.stringify(c.room)}::jsonb, items = ${JSON.stringify(c.items)}::jsonb,
      seats = ${JSON.stringify(c.seats)}::jsonb, updated_at = now() WHERE id = ${id}`);
    return this.get(id);
  }

  async remove(id: string) {
    const { p } = await this.editable(id);
    await this.db.q.execute(sql`DELETE FROM seating_plans WHERE id = ${id}`);
    await this.audit.log('seating.delete', 'class', p.class_id, `Deleted the seating plan “${p.name}”`);
    return { ok: true };
  }

  /** The main plan is the class's seating; students see their seat on it. */
  async setMain(id: string, on: boolean) {
    const [p] = await this.rows(sql`SELECT * FROM seating_plans WHERE id = ${id}`);
    if (!p) throw new NotFoundException('Seating plan not found');
    const me = await this.rights(p.class_id);
    if (!me.canSetMain) throw new ForbiddenException('The class teacher chooses the class’s seating plan');
    if (on) await this.db.q.execute(sql`UPDATE seating_plans SET is_main = false WHERE class_id = ${p.class_id} AND is_main AND id <> ${id}`);
    await this.db.q.execute(sql`UPDATE seating_plans SET is_main = ${on} WHERE id = ${id}`);
    await this.audit.log('seating.main', 'class', p.class_id, on ? `“${p.name}” is now the class’s seating plan` : `“${p.name}” is no longer the class’s seating plan`);
    return { ok: true };
  }

  /** For the school admin: every class with its class teacher and seating plans. */
  async overview() {
    return this.rows(sql`SELECT c.id, c.name, c.section, g.name AS "gradeName", c.class_teacher_id AS "classTeacherId", t.display_name AS "classTeacher",
        (SELECT count(*)::int FROM enrolments e WHERE e.class_id = c.id) AS students,
        (SELECT count(*)::int FROM seating_plans p WHERE p.class_id = c.id) AS plans,
        (SELECT json_build_object('id', p.id, 'name', p.name, 'updatedAt', p.updated_at, 'owner', u.display_name, 'seated', (SELECT count(*)::int FROM jsonb_object_keys(p.seats)))
           FROM seating_plans p LEFT JOIN users u ON u.id = p.owner_id WHERE p.class_id = c.id AND p.is_main) AS main
      FROM classes c LEFT JOIN grades g ON g.id = c.grade_id LEFT JOIN users t ON t.id = c.class_teacher_id
      WHERE c.school_id = ${this.ctx.schoolId} AND NOT c.archived AND c.academic_year_id = coalesce(
        (SELECT id FROM academic_years WHERE school_id = ${this.ctx.schoolId} AND now()::date BETWEEN starts_on AND ends_on ORDER BY starts_on DESC LIMIT 1),
        (SELECT id FROM academic_years WHERE school_id = ${this.ctx.schoolId} ORDER BY starts_on DESC LIMIT 1))
      ORDER BY g.sort NULLS LAST, c.name, c.section`);
  }

  /** A student's own class seating plan (the main one), to find their seat. */
  async mine() {
    const ids = await this.access.studentClassIds();
    if (!ids.length) return null;
    const [p] = await this.rows(sql`SELECT p.*, c.name AS cname, c.section FROM seating_plans p JOIN classes c ON c.id = p.class_id
      WHERE p.class_id IN ${ids} AND p.is_main ORDER BY p.updated_at DESC LIMIT 1`);
    if (!p) return null;
    const roster = await this.roster(p.class_id);
    return { id: p.id, name: p.name, className: [p.cname, p.section].filter(Boolean).join(' '), room: p.room, items: p.items, seats: p.seats, me: this.ctx.userId,
      roster: roster.map((s) => ({ id: s.id, displayName: s.displayName })) };
  }
}

@ApiTags('seating')
@Controller('seating')
export class SeatingController {
  constructor(private readonly svc: SeatingService) {}
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Get() list(@Query('classId', Id()) classId: string) { return this.svc.list(classId); }
  @Roles('SCHOOL_ADMIN') @Get('overview') overview() { return this.svc.overview(); }
  @Roles('STUDENT') @Get('mine') mine() { return this.svc.mine(); }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Get(':id') get(@Param('id', Id()) id: string) { return this.svc.get(id); }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Post() create(@Body() d: PlanDto) { return this.svc.create(d); }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Put(':id') update(@Param('id', Id()) id: string, @Body() d: PlanDto) { return this.svc.update(id, d); }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Delete(':id') remove(@Param('id', Id()) id: string) { return this.svc.remove(id); }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Post(':id/main') main(@Param('id', Id()) id: string, @Body() d: { on?: boolean }) { return this.svc.setMain(id, d?.on !== false); }
}

@Module({ imports: [LmsModule], controllers: [SeatingController], providers: [SeatingService] })
export class SeatingModule {}
