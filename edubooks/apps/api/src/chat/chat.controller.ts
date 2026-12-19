import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpException, HttpStatus, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength, ValidateNested } from 'class-validator';
import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { Roles } from '../common/decorators';
import { AccessService } from '../lms/access.service';
import { LmsModule } from '../lms/lms.module';
import { AiModule } from '../ai/ai.module';
import { AiProviderService } from '../ai/provider.service';
import { parseJson } from '../ai/tasks';
import { pictureUrl } from '../people/avatars';

const Id = () => new ParseUUIDPipe();
const arr = (ids: string[]) => `{${ids.join(',')}}`;
const NONE = '00000000-0000-0000-0000-000000000000';
const ids = (xs: string[]) => arr(xs.length ? xs : [NONE]);

class SendDto { @IsOptional() @IsString() @MaxLength(2000) body?: string; @IsOptional() @IsUUID() audioId?: string; }
class StartDto { @IsUUID() userId!: string; }
class GroupDto {
  @IsString() @Length(2, 80) name!: string;
  @IsOptional() @IsString() @MaxLength(16) emoji?: string;
  @IsArray() @ArrayMaxSize(300) @IsUUID('all', { each: true }) memberIds!: string[];
  @IsOptional() @IsBoolean() ownerOnly?: boolean;
}
class GroupEditDto {
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsOptional() @IsString() @MaxLength(16) emoji?: string;
  @IsOptional() @IsBoolean() ownerOnly?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(300) @IsUUID('all', { each: true }) add?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(300) @IsUUID('all', { each: true }) remove?: string[];
}
class MuteDto { @IsBoolean() muted!: boolean; }
class ReportDto { @IsOptional() @IsString() @MaxLength(500) note?: string; }
class PageDto { @IsString() @MaxLength(120) href!: string; @IsString() @MaxLength(120) title!: string; @IsOptional() @IsString() @MaxLength(400) text?: string; }
class AskDto {
  @IsString() @Length(1, 500) question!: string;
  @IsArray() @ArrayMaxSize(80) @ValidateNested({ each: true }) @Type(() => PageDto) pages!: PageDto[];
  @IsOptional() @IsIn(['en', 'ur', 'hi', 'fr', 'ar']) lang?: string;
}

type Group = 'ADMIN' | 'TEACHER' | 'STUDENT' | 'PARENT';
export interface Contact { id: string; name: string; photoUrl: string | null; kind: string; group: Group }

/**
 * The chat beside every page. Who may start a chat: the principal (school admin) with everyone; a teacher with the
 * school's staff and the students and parents of their own classes; a student with their own teachers; a parent with
 * the school office and their children's teachers. Anyone in a chat may answer in it. Teachers and the principal make
 * groups; members see only each other's names. Anyone can block anyone except the school admin: the blocker no longer
 * sees what that person writes, and the person is not told. The school admin can read every chat a student is in, and
 * every reported chat, to keep children safe.
 */
@Injectable()
export class ChatService {
  constructor(private readonly db: DbService, private readonly access: AccessService, private readonly notifications: NotificationsService,
    private readonly audit: AuditService, private readonly providers: AiProviderService) {}
  private get ctx() { return this.db.ctx; }
  private async rows(s: ReturnType<typeof sql>) { return (await this.db.q.execute(s)).rows as any[]; }
  private async one(s: ReturnType<typeof sql>) { return (await this.rows(s))[0]; }
  private get admin() { return this.access.is('SCHOOL_ADMIN'); }
  private get teacher() { return this.access.is('TEACHER'); }
  private get parent() { return this.access.is('PARENT') && !this.admin && !this.teacher; }
  private get canGroup() { return this.admin || this.teacher; }

  // ------------------------------------------------------------ who can I write to
  /** The people I may start a chat with (optionally one person, or a name search). */
  async contacts(q = '', only?: string): Promise<Contact[]> {
    const me = this.ctx.userId; const S = this.ctx.schoolId;
    if (!S) return [];
    const classesOf = (cond: ReturnType<typeof sql>) => sql`SELECT c.id FROM classes c WHERE c.school_id = ${S} AND NOT c.archived AND ${cond}`;
    const teachersOf = (cls: ReturnType<typeof sql>) => sql`SELECT ct.user_id FROM class_teachers ct WHERE ct.class_id IN (${cls}) UNION SELECT c.class_teacher_id FROM classes c WHERE c.id IN (${cls}) AND c.class_teacher_id IS NOT NULL`;
    const staff = (roles: string[]) => sql`SELECT r.user_id FROM user_roles r JOIN users u ON u.id = r.user_id WHERE u.school_id = ${S} AND r.role::text = ANY(${arr(roles)}::text[])`;
    let cand: ReturnType<typeof sql>;
    if (this.admin) cand = staff(['SCHOOL_ADMIN', 'TEACHER', 'STUDENT', 'PARENT']);
    else if (this.teacher) {
      const mine = classesOf(sql`(c.class_teacher_id = ${me} OR EXISTS (SELECT 1 FROM class_teachers ct WHERE ct.class_id = c.id AND ct.user_id = ${me}))`);
      const kids = sql`SELECT e.student_id FROM enrolments e WHERE e.class_id IN (${mine})`;
      cand = sql`${staff(['SCHOOL_ADMIN', 'TEACHER'])} UNION ${kids} UNION SELECT ps.parent_id FROM parent_students ps WHERE ps.student_id IN (${kids})`;
    } else if (this.parent) {
      const kidClasses = classesOf(sql`EXISTS (SELECT 1 FROM enrolments e JOIN parent_students ps ON ps.student_id = e.student_id WHERE e.class_id = c.id AND ps.parent_id = ${me})`);
      cand = sql`${staff(['SCHOOL_ADMIN'])} UNION ${teachersOf(kidClasses)}`;
    } else if (this.access.is('STUDENT')) {
      cand = teachersOf(classesOf(sql`EXISTS (SELECT 1 FROM enrolments e WHERE e.class_id = c.id AND e.student_id = ${me})`));
    } else return [];
    const like = `%${q.trim().replace(/[%_\\]/g, '')}%`;
    const r = await this.rows(sql`SELECT u.id, u.display_name AS name, u.photo_key IS NOT NULL AS has, u.photo_at, u.avatar,
        CASE WHEN EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'SCHOOL_ADMIN') THEN 'ADMIN'
             WHEN EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'TEACHER') THEN 'TEACHER'
             WHEN EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'STUDENT') THEN 'STUDENT' ELSE 'PARENT' END AS grp,
        (SELECT string_agg(DISTINCT s.name::text, ', ') FROM class_teachers ct JOIN subjects s ON s.id = ct.subject_id WHERE ct.user_id = u.id) AS subjects,
        (SELECT c.name || coalesce(' ' || nullif(c.section, ''), '') FROM enrolments e JOIN classes c ON c.id = e.class_id AND NOT c.archived WHERE e.student_id = u.id ORDER BY c.created_at DESC LIMIT 1) AS cls,
        (SELECT string_agg(k.display_name, ', ') FROM parent_students ps JOIN users k ON k.id = ps.student_id WHERE ps.parent_id = u.id) AS kids,
        nullif(u.designation, '') AS designation
      FROM users u WHERE u.id IN (${cand}) AND u.id <> ${me} AND u.status = 'ACTIVE' AND u.school_id = ${S}
        ${only ? sql`AND u.id = ${only}` : sql``} ${q.trim() ? sql`AND u.display_name ILIKE ${like}` : sql``}
      ORDER BY u.display_name LIMIT 400`);
    const order: Group[] = ['ADMIN', 'TEACHER', 'STUDENT', 'PARENT'];
    return r.map((u) => ({
      id: u.id, name: u.name, photoUrl: pictureUrl(u.id, u.has, u.photo_at, u.avatar), group: u.grp as Group,
      kind: u.grp === 'ADMIN' ? (u.designation && u.designation !== 'Sample child (demo)' ? u.designation : 'Principal / school office')
        : u.grp === 'TEACHER' ? `Teacher${u.subjects ? ` · ${u.subjects}` : ''}`
        : u.grp === 'STUDENT' ? `Student${u.cls ? ` · ${u.cls}` : ''}` : `Parent${u.kids ? ` of ${u.kids}` : ''}`,
    })).sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || a.name.localeCompare(b.name));
  }

  // ------------------------------------------------------------ my chats
  private blockedByMe = () => sql`(SELECT blocked_id FROM chat_blocks WHERE blocker_id = ${this.ctx.userId})`;

  async threads() {
    const me = this.ctx.userId;
    const r = await this.rows(sql`SELECT t.id, t.kind, t.name, t.emoji, t.owner_id = ${me} AS mine, t.owner_only AS "ownerOnly", t.last_message_at AS "lastAt", m.muted,
        (SELECT count(*)::int FROM chat_members x WHERE x.thread_id = t.id AND x.left_at IS NULL) AS members,
        o.id AS "otherId", o.display_name AS "otherName", o.photo_key IS NOT NULL AS has, o.photo_at, o.avatar,
        (o.id IS NOT NULL AND o.id IN ${this.blockedByMe()}) AS blocked,
        (SELECT json_build_object('body', CASE WHEN x.body = '' AND x.audio_id IS NOT NULL THEN '🎤 Voice message' ELSE x.body END, 'by', u.display_name, 'mine', x.sender_id = ${me})
           FROM chat_messages x LEFT JOIN users u ON u.id = x.sender_id
          WHERE x.thread_id = t.id AND (x.sender_id IS NULL OR x.sender_id NOT IN ${this.blockedByMe()}) ORDER BY x.created_at DESC LIMIT 1) AS last,
        (SELECT count(*)::int FROM chat_messages x WHERE x.thread_id = t.id AND x.created_at > m.last_read_at AND x.sender_id <> ${me}
           AND x.sender_id NOT IN ${this.blockedByMe()}) AS unread
      FROM chat_members m JOIN chat_threads t ON t.id = m.thread_id
      LEFT JOIN chat_members om ON t.kind = 'DIRECT' AND om.thread_id = t.id AND om.user_id <> ${me}
      LEFT JOIN users o ON o.id = om.user_id
      WHERE m.user_id = ${me} AND m.left_at IS NULL
      ORDER BY t.last_message_at DESC LIMIT 300`);
    return r.filter((t) => t.kind === 'GROUP' || t.last || t.mine).map(({ has, photo_at, avatar, ...t }) => ({ ...t, photoUrl: t.otherId ? pictureUrl(t.otherId, has, photo_at, avatar) : null }));
  }

  async unread() {
    const me = this.ctx.userId;
    const r = await this.one(sql`SELECT count(*)::int AS n FROM chat_members m JOIN chat_messages x ON x.thread_id = m.thread_id
      WHERE m.user_id = ${me} AND m.left_at IS NULL AND NOT m.muted AND x.created_at > m.last_read_at AND x.sender_id <> ${me} AND x.sender_id NOT IN ${this.blockedByMe()}`);
    return { unread: r.n as number };
  }

  /** Opens (or makes) my one-to-one chat with someone I may write to. */
  async start(d: StartDto) {
    const me = this.ctx.userId;
    if (d.userId === me) throw new BadRequestException('Choose someone else');
    if (!(await this.contacts('', d.userId)).length) throw new ForbiddenException('You cannot start a chat with this person');
    const key = [me, d.userId].sort().join(':');
    const t = await this.one(sql`INSERT INTO chat_threads (publisher_id, school_id, kind, pair_key, owner_id) VALUES (${this.ctx.publisherId}, ${this.ctx.schoolId}, 'DIRECT', ${key}, ${me})
      ON CONFLICT (school_id, pair_key) WHERE pair_key IS NOT NULL DO UPDATE SET pair_key = excluded.pair_key RETURNING id`);
    for (const u of [me, d.userId])
      await this.db.q.execute(sql`INSERT INTO chat_members (thread_id, user_id, publisher_id, school_id) VALUES (${t.id}, ${u}, ${this.ctx.publisherId}, ${this.ctx.schoolId})
        ON CONFLICT (thread_id, user_id) DO UPDATE SET left_at = NULL`);
    return { id: t.id as string };
  }

  /** The chat, its members (names only) and the messages. The school admin may read a student's or a reported chat. */
  private async thread(id: string) {
    const t = await this.one(sql`SELECT t.*, m.user_id IS NOT NULL AND m.left_at IS NULL AS member, m.muted, m.last_read_at,
        EXISTS (SELECT 1 FROM chat_members x JOIN user_roles r ON r.user_id = x.user_id AND r.role = 'STUDENT' WHERE x.thread_id = t.id) AS has_student
      FROM chat_threads t LEFT JOIN chat_members m ON m.thread_id = t.id AND m.user_id = ${this.ctx.userId} WHERE t.id = ${id} AND t.school_id = ${this.ctx.schoolId}`);
    if (!t) throw new NotFoundException('Chat not found');
    const oversee = !t.member && this.admin && (t.has_student || t.reported_at);
    if (!t.member && !oversee) throw new ForbiddenException('This is not your chat');
    return { ...t, oversee: !!oversee };
  }

  async read(id: string) {
    const me = this.ctx.userId;
    const t = await this.thread(id);
    const members = await this.rows(sql`SELECT u.id, u.display_name AS name, u.photo_key IS NOT NULL AS has, u.photo_at, u.avatar, m.user_id = ${t.owner_id} AS owner
      FROM chat_members m JOIN users u ON u.id = m.user_id WHERE m.thread_id = ${id} AND m.left_at IS NULL ORDER BY (m.user_id = ${t.owner_id}) DESC, u.display_name`);
    const hide = t.oversee ? sql`` : sql`AND (x.sender_id IS NULL OR x.sender_id NOT IN ${this.blockedByMe()})`;
    const messages = await this.rows(sql`SELECT x.id, x.body, x.created_at AS "createdAt", x.sender_id AS "senderId", u.display_name AS "senderName", x.audio_id AS "audioId", a.duration_ms AS "audioMs"
      FROM chat_messages x LEFT JOIN users u ON u.id = x.sender_id LEFT JOIN audio_clips a ON a.id = x.audio_id
      WHERE x.thread_id = ${id} ${hide} ORDER BY x.created_at DESC LIMIT 300`);
    if (t.member) await this.db.q.execute(sql`UPDATE chat_members SET last_read_at = now() WHERE thread_id = ${id} AND user_id = ${me}`);
    const other = t.kind === 'DIRECT' ? members.find((m) => m.id !== me) : null;
    const blocked = other ? !!(await this.one(sql`SELECT 1 FROM chat_blocks WHERE blocker_id = ${me} AND blocked_id = ${other.id}`)) : false;
    const otherIsAdmin = other ? !!(await this.one(sql`SELECT 1 FROM user_roles WHERE user_id = ${other.id} AND role = 'SCHOOL_ADMIN'`)) : false;
    const contact = other && t.member ? (await this.contacts('', other.id))[0] : null;
    return {
      id, kind: t.kind, name: t.kind === 'GROUP' ? t.name : other?.name ?? 'Chat', emoji: t.emoji, me,
      subtitle: t.kind === 'GROUP' ? `${members.length} members` : contact?.kind ?? '',
      photoUrl: other ? pictureUrl(other.id, other.has, other.photo_at, other.avatar) : null,
      otherId: other?.id ?? null, members: members.map((m) => ({ id: m.id, name: m.name, owner: m.owner, photoUrl: pictureUrl(m.id, m.has, m.photo_at, m.avatar) })),
      mine: t.owner_id === me, ownerOnly: t.owner_only, muted: !!t.muted, blocked, canBlock: !!other && !otherIsAdmin,
      readOnly: t.oversee, reported: !!t.reported_at,
      canWrite: t.member && !blocked && (t.kind === 'DIRECT' || !t.owner_only || t.owner_id === me || this.admin),
      messages: messages.reverse(),
    };
  }

  async send(id: string, d: SendDto) {
    const me = this.ctx.userId;
    const t = await this.thread(id);
    if (!t.member) throw new ForbiddenException('You can only read this chat');
    if (t.kind === 'GROUP' && t.owner_only && t.owner_id !== me && !this.admin) throw new ForbiddenException('Only the group owner writes in this group');
    const body = (d.body ?? '').trim();
    if (!body && !d.audioId) throw new BadRequestException('Write a message or record a voice note');
    if (t.kind === 'DIRECT') {
      const blocked = await this.one(sql`SELECT 1 FROM chat_blocks b JOIN chat_members m ON m.user_id = b.blocked_id AND m.thread_id = ${id} WHERE b.blocker_id = ${me}`);
      if (blocked) throw new BadRequestException('You blocked this person. Unblock them to write.');
    }
    if (d.audioId) {
      const clip = await this.one(sql`SELECT owner_id, kind, (SELECT count(*)::int FROM messages WHERE audio_id = ${d.audioId}) + (SELECT count(*)::int FROM chat_messages WHERE audio_id = ${d.audioId}) AS used FROM audio_clips WHERE id = ${d.audioId}`);
      if (!clip || clip.owner_id !== me || clip.kind !== 'MESSAGE' || clip.used) throw new BadRequestException('That voice note cannot be sent');
    }
    // who gets a notification: members who have read everything so far (one alert per chat, not one per message),
    // have not muted it and have not blocked me
    const to = await this.rows(sql`SELECT u.id, (SELECT array_agg(r.role::text) FROM user_roles r WHERE r.user_id = u.id) AS roles FROM chat_members m JOIN users u ON u.id = m.user_id AND u.status = 'ACTIVE'
      WHERE m.thread_id = ${id} AND m.user_id <> ${me} AND m.left_at IS NULL AND NOT m.muted
        AND NOT EXISTS (SELECT 1 FROM chat_blocks b WHERE b.blocker_id = m.user_id AND b.blocked_id = ${me})
        AND NOT EXISTS (SELECT 1 FROM chat_messages x WHERE x.thread_id = ${id} AND x.sender_id <> m.user_id AND x.created_at > m.last_read_at)`);
    await this.db.q.execute(sql`INSERT INTO chat_messages (publisher_id, school_id, thread_id, sender_id, body, audio_id) VALUES (${this.ctx.publisherId}, ${this.ctx.schoolId}, ${id}, ${me}, ${body}, ${d.audioId ?? null})`);
    await this.db.q.execute(sql`UPDATE chat_threads SET last_message_at = now() WHERE id = ${id}`);
    await this.db.q.execute(sql`UPDATE chat_members SET last_read_at = now() WHERE thread_id = ${id} AND user_id = ${me}`);
    if (to.length) {
      const sender = (await this.one(sql`SELECT display_name FROM users WHERE id = ${me}`)).display_name as string;
      const text = body ? body.slice(0, 140) : '🎤 Voice message';
      const byHome = new Map<string, { id: string }[]>();
      for (const u of to) { const h = home(u.roles ?? []); byHome.set(h, [...(byHome.get(h) ?? []), { id: u.id }]); }
      for (const [h, us] of byHome)
        await this.notifications.notify(us, { kind: 'CHAT', title: t.kind === 'GROUP' ? `💬 ${t.name}: ${sender}` : `💬 ${sender}`, body: text, link: `${h}?chat=${id}` });
    }
    return this.read(id);
  }

  async mute(id: string, d: MuteDto) {
    const t = await this.thread(id); if (!t.member) throw new ForbiddenException('Not your chat');
    await this.db.q.execute(sql`UPDATE chat_members SET muted = ${d.muted} WHERE thread_id = ${id} AND user_id = ${this.ctx.userId}`);
    return { muted: d.muted };
  }

  /** Tells the school admins; they can then read this chat. */
  async report(id: string, d: ReportDto) {
    const t = await this.thread(id); if (!t.member) throw new ForbiddenException('Not your chat');
    await this.db.q.execute(sql`UPDATE chat_threads SET reported_at = now() WHERE id = ${id}`);
    const who = (await this.one(sql`SELECT display_name FROM users WHERE id = ${this.ctx.userId}`)).display_name;
    const admins = await this.rows(sql`SELECT DISTINCT u.id FROM user_roles r JOIN users u ON u.id = r.user_id AND u.status = 'ACTIVE' WHERE r.role = 'SCHOOL_ADMIN' AND u.school_id = ${this.ctx.schoolId} AND u.id <> ${this.ctx.userId}`);
    await this.notifications.notify(admins, { kind: 'CHAT', title: `🚩 ${who} reported a chat`, body: (d.note ?? '').slice(0, 300) || 'Open it to read the messages.', link: `/school?chat=${id}` });
    await this.audit.log('chat.report', 'chat', id, `${who} reported a chat to the school`);
    return { ok: true };
  }

  // ------------------------------------------------------------ groups
  async createGroup(d: GroupDto) {
    if (!this.canGroup) throw new ForbiddenException('Only teachers and the principal make groups');
    const allowed = new Set((await this.contacts()).map((c) => c.id));
    const members = [...new Set(d.memberIds)].filter((x) => allowed.has(x));
    if (!members.length) throw new BadRequestException('Choose at least one member');
    const t = await this.one(sql`INSERT INTO chat_threads (publisher_id, school_id, kind, name, emoji, owner_id, owner_only)
      VALUES (${this.ctx.publisherId}, ${this.ctx.schoolId}, 'GROUP', ${d.name.trim()}, ${d.emoji ?? '👥'}, ${this.ctx.userId}, ${!!d.ownerOnly}) RETURNING id`);
    await this.addMembers(t.id, [this.ctx.userId, ...members]);
    return { id: t.id as string };
  }
  private async addMembers(id: string, users: string[]) {
    if (!users.length) return;
    await this.db.q.execute(sql`INSERT INTO chat_members (thread_id, user_id, publisher_id, school_id)
      SELECT ${id}, u, ${this.ctx.publisherId}, ${this.ctx.schoolId} FROM unnest(${arr(users)}::uuid[]) u
      ON CONFLICT (thread_id, user_id) DO UPDATE SET left_at = NULL, joined_at = now()`);
  }
  private async ownGroup(id: string) {
    const t = await this.one(sql`SELECT * FROM chat_threads WHERE id = ${id} AND kind = 'GROUP' AND school_id = ${this.ctx.schoolId}`);
    if (!t) throw new NotFoundException('Group not found');
    if (t.owner_id !== this.ctx.userId && !this.admin) throw new ForbiddenException('Only the group owner can change the group');
    return t;
  }
  async editGroup(id: string, d: GroupEditDto) {
    const t = await this.ownGroup(id);
    await this.db.q.execute(sql`UPDATE chat_threads SET name = ${d.name?.trim() ?? t.name}, emoji = ${d.emoji ?? t.emoji}, owner_only = ${d.ownerOnly ?? t.owner_only} WHERE id = ${id}`);
    if (d.add?.length) { const allowed = new Set((await this.contacts()).map((c) => c.id)); await this.addMembers(id, d.add.filter((x) => allowed.has(x))); }
    const remove = (d.remove ?? []).filter((x) => x !== t.owner_id);
    if (remove.length) await this.db.q.execute(sql`UPDATE chat_members SET left_at = now() WHERE thread_id = ${id} AND user_id = ANY(${ids(remove)}::uuid[])`);
    return this.read(id);
  }
  async leave(id: string) {
    const t = await this.thread(id);
    if (t.kind !== 'GROUP') throw new BadRequestException('Only a group can be left');
    if (t.owner_id === this.ctx.userId) throw new BadRequestException('You own this group: delete it instead');
    await this.db.q.execute(sql`UPDATE chat_members SET left_at = now() WHERE thread_id = ${id} AND user_id = ${this.ctx.userId}`);
    return { ok: true };
  }
  async deleteGroup(id: string) {
    await this.ownGroup(id);
    await this.db.q.execute(sql`DELETE FROM chat_threads WHERE id = ${id}`);
    return { ok: true };
  }

  // ------------------------------------------------------------ blocking
  async block(userId: string) {
    if (userId === this.ctx.userId) throw new BadRequestException('You cannot block yourself');
    const u = await this.one(sql`SELECT u.id, u.display_name, EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'SCHOOL_ADMIN') AS admin FROM users u WHERE u.id = ${userId} AND u.school_id = ${this.ctx.schoolId}`);
    if (!u) throw new NotFoundException('Person not found');
    if (u.admin) throw new BadRequestException('The school office cannot be blocked');
    await this.db.q.execute(sql`INSERT INTO chat_blocks (blocker_id, blocked_id, publisher_id, school_id) VALUES (${this.ctx.userId}, ${userId}, ${this.ctx.publisherId}, ${this.ctx.schoolId}) ON CONFLICT DO NOTHING`);
    return { blocked: true };
  }
  async unblock(userId: string) {
    await this.db.q.execute(sql`DELETE FROM chat_blocks WHERE blocker_id = ${this.ctx.userId} AND blocked_id = ${userId}`);
    return { blocked: false };
  }

  // ------------------------------------------------------------ the school's safety view
  async school() {
    if (!this.admin) throw new ForbiddenException('Only the school admin');
    const chats = await this.rows(sql`SELECT t.id, t.kind, t.name, t.emoji, t.last_message_at AS "lastAt", t.reported_at AS "reportedAt",
        (SELECT string_agg(u.display_name, ', ' ORDER BY u.display_name) FROM chat_members m JOIN users u ON u.id = m.user_id WHERE m.thread_id = t.id AND m.left_at IS NULL) AS people,
        (SELECT count(*)::int FROM chat_messages x WHERE x.thread_id = t.id) AS messages
      FROM chat_threads t WHERE t.school_id = ${this.ctx.schoolId}
        AND (t.reported_at IS NOT NULL OR EXISTS (SELECT 1 FROM chat_members m JOIN user_roles r ON r.user_id = m.user_id AND r.role = 'STUDENT' WHERE m.thread_id = t.id))
        AND EXISTS (SELECT 1 FROM chat_messages x WHERE x.thread_id = t.id)
        AND NOT EXISTS (SELECT 1 FROM chat_members m WHERE m.thread_id = t.id AND m.user_id = ${this.ctx.userId} AND m.left_at IS NULL)
      ORDER BY (t.reported_at IS NOT NULL) DESC, t.last_message_at DESC LIMIT 200`);
    const blocks = await this.rows(sql`SELECT a.display_name AS blocker, b.display_name AS blocked, k.created_at AS "createdAt"
      FROM chat_blocks k JOIN users a ON a.id = k.blocker_id JOIN users b ON b.id = k.blocked_id WHERE k.school_id = ${this.ctx.schoolId} ORDER BY k.created_at DESC LIMIT 100`);
    return { chats, blocks };
  }

  // ------------------------------------------------------------ the assistant
  /**
   * "Where do I find …?" The page list (titles, links and a line about each) is the person's own menu guide, sent by
   * the app. With AI switched on for the school, the AI picks the pages and writes a short answer; otherwise (or when
   * it is busy) the app answers from the guide by itself. The AI only explains where things are in Knowledge Gate.
   */
  async ask(d: AskDto) {
    const pages = d.pages.filter((p) => p.href.startsWith('/') && !p.href.startsWith('//'));
    const provider = await this.providers.current();
    if (!provider.live || !pages.length) return { ai: false };
    const used = (await this.one(sql`SELECT count(*)::int AS n FROM ai_generations WHERE school_id = ${this.ctx.schoolId} AND created_at >= date_trunc('month', now())`)).n as number;
    if (used >= await this.providers.monthlyLimit()) return { ai: false };
    const question = d.question.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]').replace(/\+?\d[\d\s-]{7,}\d/g, '[number]').slice(0, 500);
    if (this.access.is('STUDENT') && !this.teacher && !this.admin) { const g = await this.providers.guard(question); if (g?.blocked) return { ai: false }; }
    const role = this.admin ? 'a principal / school admin' : this.teacher ? 'a teacher' : this.parent ? 'a parent' : 'a young student';
    const system = [`You are the help assistant inside Knowledge Gate, a school learning app. The person asking is ${role}.`,
      'Your only job is to tell them where in the app to go for what they want. Use only the pages listed. Do not invent pages, features or steps.',
      'Do not do homework, answer school questions or chat about other topics: for those, point to the right page (for students: their teacher, Homework or Ask Owl).',
      `Answer in the language of the question${d.lang && d.lang !== 'en' ? ` (the app is set to "${d.lang}")` : ''}, in 1 to 3 short, friendly sentences${role === 'a young student' ? ' with very simple words' : ''}.`,
      'Reply with JSON only: {"answer": "…", "pages": [numbers of the 1 to 3 best pages, best first]}. If nothing fits, say so kindly and give "pages": [].'].join('\n');
    const list = pages.map((p, i) => `${i + 1}. ${p.title} — ${p.text ?? ''}`.slice(0, 300)).join('\n');
    const started = Date.now(); const tenant = { ...this.ctx };
    const log = (status: string, out?: any, e?: { in?: number; out?: number; model?: string; error?: string }) => this.db.detached(tenant, () => this.db.q.execute(sql`INSERT INTO ai_generations
      (publisher_id, school_id, user_id, task, provider, model, params, sources, grounded, output, status, error, input_tokens, output_tokens, latency_ms)
      VALUES (${tenant.publisherId}, ${tenant.schoolId}, ${tenant.userId}, 'HELP', ${provider.name}, ${e?.model ?? provider.model}, ${JSON.stringify({ question: question.slice(0, 300) })}::jsonb, '[]'::jsonb, false,
        ${out ? JSON.stringify(out) : null}::jsonb, ${status}, ${e?.error ?? null}, ${e?.in ?? 0}, ${e?.out ?? 0}, ${Date.now() - started})`));
    try {
      const res = await provider.generate({ system, user: `Pages:\n${list}\n\nQuestion: ${question}`, maxTokens: 400, json: true });
      if (res.refused) { await log('REFUSED'); return { ai: false }; }
      const j = parseJson(res.text) as any;
      const picks = (Array.isArray(j?.pages) ? j.pages : []).map(Number).filter((n: number) => n >= 1 && n <= pages.length).slice(0, 3);
      const answer = String(j?.answer ?? '').trim().slice(0, 600);
      if (!answer) { await log('ERROR', null, { error: 'empty answer' }); return { ai: false }; }
      await log('OK', { answer, pages: picks }, { in: res.inputTokens, out: res.outputTokens, model: res.model });
      return { ai: true, answer, links: [...new Set<number>(picks)].map((n) => pages[n - 1].href) };
    } catch (e: any) {
      await log('ERROR', null, { error: String(e?.message ?? e).slice(0, 300) });
      return { ai: false };
    }
  }
}

/** Where a person's notifications open the chat: their own part of the app. */
export function home(roles: string[]) {
  return roles.includes('SCHOOL_ADMIN') ? '/school' : roles.includes('TEACHER') ? '/teacher' : roles.includes('PARENT') ? '/parent' : '/learn';
}

const ALL = ['SCHOOL_ADMIN', 'TEACHER', 'PARENT', 'STUDENT'];
@ApiTags('chat')
@Controller()
export class ChatController {
  constructor(private readonly svc: ChatService) {}
  @Roles(...ALL) @Get('chat/contacts') contacts(@Query('q') q?: string) { return this.svc.contacts(String(q ?? '').slice(0, 60)); }
  @Roles(...ALL) @Get('chat/threads') threads() { return this.svc.threads(); }
  @Roles(...ALL) @Get('chat/unread') unread() { return this.svc.unread(); }
  @Roles(...ALL) @Post('chat/threads') start(@Body() d: StartDto) { return this.svc.start(d); }
  @Roles(...ALL) @Get('chat/threads/:id') read(@Param('id', Id()) id: string) { return this.svc.read(id); }
  @Roles(...ALL) @Post('chat/threads/:id/messages') send(@Param('id', Id()) id: string, @Body() d: SendDto) { return this.svc.send(id, d); }
  @Roles(...ALL) @Post('chat/threads/:id/mute') mute(@Param('id', Id()) id: string, @Body() d: MuteDto) { return this.svc.mute(id, d); }
  @Roles(...ALL) @Post('chat/threads/:id/report') report(@Param('id', Id()) id: string, @Body() d: ReportDto) { return this.svc.report(id, d); }
  @Roles(...ALL) @Post('chat/threads/:id/leave') leave(@Param('id', Id()) id: string) { return this.svc.leave(id); }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Post('chat/groups') group(@Body() d: GroupDto) { return this.svc.createGroup(d); }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Patch('chat/groups/:id') editGroup(@Param('id', Id()) id: string, @Body() d: GroupEditDto) { return this.svc.editGroup(id, d); }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Delete('chat/groups/:id') deleteGroup(@Param('id', Id()) id: string) { return this.svc.deleteGroup(id); }
  @Roles(...ALL) @Post('chat/blocks/:userId') block(@Param('userId', Id()) userId: string) { return this.svc.block(userId); }
  @Roles(...ALL) @Delete('chat/blocks/:userId') unblock(@Param('userId', Id()) userId: string) { return this.svc.unblock(userId); }
  @Roles('SCHOOL_ADMIN') @Get('chat/school') school() { return this.svc.school(); }
  @Roles(...ALL) @Post('assistant/ask') ask(@Body() d: AskDto) { return this.svc.ask(d); }
}

@Module({ imports: [LmsModule, AiModule], controllers: [ChatController], providers: [ChatService] })
export class ChatModule {}
