import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpException, HttpStatus, Injectable, Put, Post, Query, ParseUUIDPipe } from '@nestjs/common';
import { visibleFor } from '../common/visibility';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { Roles } from '../common/decorators';
import { config } from '../config';
import { AccessService } from '../lms/access.service';
import { AiProviderService } from './provider.service';
import { RetrievalService } from './retrieval.service';
import { IndexerService } from './indexer.service';
import { parseJson } from './tasks';

class AskDto {
  @IsUUID() editionId!: string; @IsUUID() componentId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(5000) page!: number;
  /** the right-hand page when the book shows two pages side by side */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5000) toPage?: number;
  @IsIn(['EXPLAIN', 'ASK', 'QUIZ']) mode!: 'EXPLAIN' | 'ASK' | 'QUIZ';
  @IsOptional() @IsString() @MaxLength(300) question?: string;
}
class ReadDto {
  @IsUUID() editionId!: string; @IsUUID() componentId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(5000) page!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5000) toPage?: number;
  /** what the browser heard the student read */
  @IsString() @MaxLength(4000) transcript!: string;
}

/** Words of a text, for comparing reading: lower case, letters and numbers only. */
export function readWords(t: string) {
  return t.normalize('NFKC').toLowerCase().replace(/[\u064B-\u0652\u0670]/g, '').split(/[^\p{L}\p{N}']+/u).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);
}
const near = (a: string, b: string) => {
  if (a === b) return true; if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++; // one letter different, missing or extra (speech recognition slips)
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
};
/**
 * Compares what the student read with the page: the part of the page they read (first to last word heard),
 * which of its words were read, missed, and which spoken words were not on the page.
 */
export function compareReading(pageText: string, transcript: string) {
  const P = readWords(pageText).slice(0, 1500), S = readWords(transcript).slice(0, 600);
  const m = P.length, n = S.length;
  const L: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) L[i][j] = near(P[i], S[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const okP = new Set<number>(), okS = new Set<number>();
  for (let i = 0, j = 0; i < m && j < n;) { if (near(P[i], S[j]) && L[i][j] === L[i + 1][j + 1] + 1) { okP.add(i); okS.add(j); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  if (okP.size < 2) return { matched: okP.size, score: 0, words: [] as { w: string; ok: boolean }[], missed: [] as string[], extra: S.slice(0, 15) };
  const first = Math.min(...okP), last = Math.max(...okP);
  const words = P.slice(first, last + 1).map((w, k) => ({ w, ok: okP.has(first + k) }));
  const missed = words.filter((x) => !x.ok).map((x) => x.w);
  const extra = S.filter((_, j) => !okS.has(j));
  const score = Math.round((100 * okP.size) / Math.max(words.length, okP.size + Math.floor(extra.length / 2)));
  return { matched: okP.size, score: Math.min(100, score), words, missed: [...new Set(missed)].slice(0, 15), extra: [...new Set(extra)].slice(0, 15) };
}

class SettingsDto { @IsBoolean() enabled!: boolean; @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) dailyLimit?: number; }

/** Topics a children's book helper never discusses: the pupil is kindly sent to a trusted adult and the teacher can see it. */
const UNSAFE = /\b(kill (myself|me|you|him|her)|suicide|self[- ]?harm|cut myself|want to die|gun|bomb|weapon|drugs?|alcohol|beer|cigarettes?|vape|sex|sexy|naked|porn|kiss me|abuse|abused|hits? me|hurts? me|touch(es|ed)? me)\b/i;
const PERSONAL = /([\w.+-]+@[\w-]+\.[\w.]+)|(\+?\d[\d\s-]{7,}\d)|\b(my address|i live (at|in)|my phone|my password)\b/i;
const SAFE_REPLY = "That sounds like something to talk about with a grown-up you trust, like your teacher or your family. 💛 Shall we get back to your book? 📚";
const PRIVATE_REPLY = "Please don't share your phone number, address, email or passwords here. Keep them safe! 🔒 What would you like to know about your book?";

/** Asking Owl to do schoolwork instead of explaining the book. */
const HOMEWORK = /\b(do|solve|answer|complete|finish|write|make)\b[^.?!]{0,30}\b(my|our|the|this|these)\b[^.?!]{0,20}\b(home ?work|assignment|worksheet|test|exam|quiz|essay|paragraph|story|project|questions?\s*\d*|exercise)\b|\banswers?\s+(of|for|to)\s+(q(uestion)?\.?\s*\d+|my|the|this|all|these)\b|\b(give|tell|send)\s+me\s+(the|all)?\s*answers?\b|\bhome ?work\b/i;
const HOMEWORK_REPLY = "I can't do your homework for you — but I can help you understand it! 🦉 Tap “Explain this page”, or ask me what a word or idea in your book means.";
const words = (t: string) => new Set(t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));
const OUT_BLOCK = /(https?:\/\/|www\.)/i;
const tidy = (s: string) => s.replace(/https?:\/\/\S+/g, '').replace(/\s+\n/g, '\n').trim().slice(0, 900);

@Injectable()
export class TutorService {
  constructor(private readonly db: DbService, private readonly access: AccessService, private readonly providers: AiProviderService, private readonly retrieval: RetrievalService, private readonly indexer: IndexerService) {}
  provider() { return this.providers.current(); }
  private get ctx() { return this.db.ctx; }
  private async rows(s: ReturnType<typeof sql>) { return (await this.db.q.execute(s)).rows as any[]; }
  private async one(s: ReturnType<typeof sql>) { return (await this.rows(s))[0]; }
  private globalOff() { return (process.env.AI_TUTOR ?? '').toLowerCase() === 'off'; }

  async settings() {
    const s = await this.one(sql`SELECT enabled, daily_limit AS "dailyLimit" FROM tutor_settings WHERE school_id = ${this.ctx.schoolId}`);
    return { enabled: !this.globalOff() && !!s?.enabled, dailyLimit: s?.dailyLimit ?? 20, available: !this.globalOff(), live: (await this.providers.current()).live };
  }

  async saveSettings(d: SettingsDto) {
    await this.db.q.execute(sql`INSERT INTO tutor_settings (school_id, publisher_id, enabled, daily_limit, updated_by) VALUES (${this.ctx.schoolId}, ${this.ctx.publisherId}, ${d.enabled}, ${d.dailyLimit ?? 20}, ${this.ctx.userId})
      ON CONFLICT (school_id) DO UPDATE SET enabled = excluded.enabled, daily_limit = excluded.daily_limit, updated_by = excluded.updated_by, updated_at = now()`);
    return this.settings();
  }

  private async usedToday() {
    return (await this.one(sql`SELECT count(*)::int AS n FROM tutor_messages WHERE student_id = ${this.ctx.userId} AND created_at >= date_trunc('day', now())`)).n as number;
  }

  async status() {
    const s = await this.settings();
    return { enabled: s.enabled, remaining: s.enabled ? Math.max(0, s.dailyLimit - (await this.usedToday())) : 0 };
  }

  /** True when the question is (mostly) the text of a question in homework / tests set for this student recently. */
  private async isOwnHomework(question: string) {
    const q = words(question); if (q.size < 4) return false;
    const items = await this.rows(sql`SELECT i.prompt FROM assessment_items i JOIN assessments a ON a.id = i.assessment_id
      JOIN enrolments e ON e.class_id = a.class_id AND e.student_id = ${this.ctx.userId}
      WHERE a.status = 'PUBLISHED' AND a.created_at > now() - interval '120 days' LIMIT 500`);
    return items.some((it: any) => { const p = words(String(it.prompt)); if (p.size < 4) return false; let n = 0; for (const w of p) if (q.has(w)) n++; return n / p.size >= 0.7; });
  }

  /** Text of the page(s) the student has open — only those, never other pages of the book. */
  private async pageText(componentId: string, pages: number[]) {
    return this.rows(sql`SELECT page_number AS page, text_content AS text FROM book_pages WHERE component_id = ${componentId} AND page_number IN ${pages} AND length(text_content) > 10 ORDER BY page_number`);
  }

  async ask(d: AskDto) {
    const s = await this.settings();
    if (!s.enabled) throw new ForbiddenException('Ask Owl is not switched on for your school yet');
    await this.access.assertEdition(d.editionId);
    const comp = await this.one(sql`SELECT c.id, c.title, b.title AS book, g.name AS grade FROM book_components c JOIN book_editions e ON e.id = c.edition_id JOIN book_packages b ON b.id = e.package_id
      LEFT JOIN grades g ON g.id = b.grade_id WHERE c.id = ${d.componentId} AND c.edition_id = ${d.editionId} AND c.visible_to::text IN ${visibleFor(this.ctx) ?? ['ALL', 'TEACHER', 'STUDENT']}`);
    if (!comp) throw new BadRequestException('That page is not in this book');
    const used = await this.usedToday();
    if (used >= s.dailyLimit) throw new HttpException("You've asked lots of great questions today! Owl is resting now — try again tomorrow. 🦉", HttpStatus.TOO_MANY_REQUESTS);
    const question = (d.question ?? '').trim();
    if (d.mode === 'ASK' && question.length < 2) throw new BadRequestException('Type your question');

    const save = async (v: { answer: string; sources?: any[]; flagged?: boolean; live?: boolean; inTok?: number; outTok?: number; quiz?: any[] }) => {
      await this.db.q.execute(sql`INSERT INTO tutor_messages (publisher_id, school_id, student_id, edition_id, component_id, page, mode, question, answer, sources, flagged, live, input_tokens, output_tokens)
        VALUES (${this.ctx.publisherId}, ${this.ctx.schoolId}, ${this.ctx.userId}, ${d.editionId}, ${d.componentId}, ${d.page}, ${d.mode}, ${question.slice(0, 300)}, ${v.answer},
          ${JSON.stringify(v.sources ?? [])}::jsonb, ${!!v.flagged}, ${!!v.live}, ${v.inTok ?? 0}, ${v.outTok ?? 0})`);
      return { answer: v.answer, quiz: v.quiz ?? null, sources: v.sources ?? [], flagged: !!v.flagged, remaining: Math.max(0, s.dailyLimit - used - 1) };
    };
    if (question && UNSAFE.test(question)) return save({ answer: SAFE_REPLY, flagged: true });
    if (question && PERSONAL.test(question)) return save({ answer: PRIVATE_REPLY, flagged: true });
    // optional safety check (Llama Prompt Guard): attempts to trick Owl never reach the AI model, and teachers see them
    if (question) { const g = await this.providers.guard(question); if (g?.blocked) return save({ answer: "I'm Owl, and I only help with your book. 🦉 What would you like to know about this page?", flagged: true }); }
    // Owl explains the book; it does not do homework (also when the child pastes a question from their own homework)
    if (question && (HOMEWORK.test(question) || await this.isOwnHomework(question))) return save({ answer: HOMEWORK_REPLY });

    const open = [...new Set([d.page, d.toPage ?? d.page])].filter((n) => n >= d.page && n <= d.page + 1);
    let near = await this.pageText(d.componentId, open);
    // a page with no text yet (a flipbook picture or a scanned page) is read with OCR now, the first time anyone asks
    if (open.some((n) => !near.some((p) => p.page === n))) {
      const r = await this.indexer.ensurePageText(d.componentId, open).catch(() => null);
      if (r?.read) near = await this.pageText(d.componentId, open);
    }
    // shorter page text and answers: on a server without a graphics card every word costs time while a child waits
    const sources = near.map((p) => ({ page: p.page, text: String(p.text).slice(0, Number(process.env.OWL_PAGE_CHARS || 2200)) }));
    if (!sources.length) return save({ answer: "I can't read the words on this page yet, so I can't help with it. Please ask your teacher! 🦉" });

    const provider = await this.providers.current();
    const monthly = await this.one(sql`SELECT (SELECT count(*) FROM ai_generations WHERE school_id = ${this.ctx.schoolId} AND created_at >= date_trunc('month', now()))
      + (SELECT count(*) FROM tutor_messages WHERE school_id = ${this.ctx.schoolId} AND live AND created_at >= date_trunc('month', now())) AS n`);
    if (!provider.live || Number(monthly.n) >= await this.providers.monthlyLimit()) return save(this.offline(d.mode, question, sources, d.page));

    const system = [
      `You are Owl, a kind, patient reading helper for a young child (${comp.grade ?? 'primary school'}). You help ONLY with the book "${comp.book}".`,
      'Use ONLY the BOOK PAGES given — they are the page(s) the child has open right now. Never use other pages or outside knowledge. If the answer is not on these pages, or the question is not about this book, say kindly that you can only help with this book, and suggest asking the teacher. Do not answer general questions from outside the book.',
      'Use very simple words and short sentences (at most 5 sentences). Be warm and encouraging. You may use one or two emojis.',
      'Never ask for or mention personal information. Never give links. Never talk about violence, adult topics or anything unsafe; instead suggest talking to a trusted grown-up.',
      'Never do homework, tests, worksheets, essays or projects for the child and never give their answers. Explain the ideas in the book and give small hints instead.',
      'Reply with JSON only.',
    ].join('\n');
    const shape = d.mode === 'QUIZ'
      ? '{"answer": "one short encouraging sentence", "quiz": [{"q": string, "options": [3 short strings], "answer": index of the right option}] (exactly 3 questions about these pages), "pages": [page numbers used]}'
      : '{"answer": string, "pages": [page numbers used]}';
    const here = sources.length > 1 ? `pages ${sources.map((x) => x.page).join(' and ')}` : `page ${sources[0].page}`;
    const task = d.mode === 'EXPLAIN' ? `Explain ${here} simply, as if to a young child.` : d.mode === 'QUIZ' ? `Make a tiny quiz about ${here} only.` : `The child asks: "${question.replace(/"/g, "'")}"`;
    const user = `BOOK PAGES:\n${sources.map((x: any) => `[page ${x.page}${x.part ? `, ${x.part}` : ''}]\n${x.text}`).join('\n\n')}\n\nTASK: ${task}\n\nReply as JSON: ${shape}`;
    try {
      // a child is waiting: if the AI is too slow, Owl answers from the book's own words instead of thinking for minutes
      const res = await provider.generate({ system, user, maxTokens: d.mode === 'QUIZ' ? 500 : 350, json: true, timeoutMs: Number(process.env.OWL_TIMEOUT_MS || 70_000) });
      if (res.refused) return save({ answer: SAFE_REPLY, flagged: true, live: true, inTok: res.inputTokens, outTok: res.outputTokens });
      const j = parseJson(res.text) as any;
      let answer = tidy(String(j.answer ?? ''));
      if (!answer || OUT_BLOCK.test(answer) || UNSAFE.test(answer)) answer = "Hmm, I'm not sure. Let's ask your teacher! 🦉";
      const quiz = d.mode === 'QUIZ' && Array.isArray(j.quiz) ? j.quiz.slice(0, 3).map((x: any) => ({ q: tidy(String(x.q ?? '')).slice(0, 200), options: (Array.isArray(x.options) ? x.options : []).slice(0, 4).map((o: any) => tidy(String(o)).slice(0, 80)), answer: Number(x.answer) }))
        .filter((x: any) => x.q && x.options.length >= 2 && x.answer >= 0 && x.answer < x.options.length) : undefined;
      const pages = (Array.isArray(j.pages) ? j.pages : []).map(Number).filter((p: number) => sources.some((x: any) => x.page === p));
      return save({ answer, quiz, sources: pages.map((page: number) => ({ page })), live: true, inTok: res.inputTokens, outTok: res.outputTokens });
    } catch {
      return save(this.offline(d.mode, question, sources, d.page));
    }
  }

  /** Read-aloud self check: compares what the student read with the open page and gives kind feedback. */
  async read(d: ReadDto) {
    const s = await this.settings();
    if (!s.enabled) throw new ForbiddenException('Ask Owl is not switched on for your school yet');
    await this.access.assertEdition(d.editionId);
    const comp = await this.one(sql`SELECT c.id FROM book_components c WHERE c.id = ${d.componentId} AND c.edition_id = ${d.editionId} AND c.visible_to::text IN ${visibleFor(this.ctx) ?? ['ALL', 'TEACHER', 'STUDENT']}`);
    if (!comp) throw new BadRequestException('That page is not in this book');
    const used = await this.usedToday();
    if (used >= s.dailyLimit) throw new HttpException("You've done lots of great work today! Owl is resting now — try again tomorrow. 🦉", HttpStatus.TOO_MANY_REQUESTS);
    const transcript = d.transcript.trim();
    if (readWords(transcript).length < 2) throw new BadRequestException("Owl didn't hear you. Tap 🎤 and read the page aloud, nice and clear.");
    const open = [...new Set([d.page, d.toPage ?? d.page])].filter((n) => n >= d.page && n <= d.page + 1);
    let near = await this.pageText(d.componentId, open);
    if (open.some((n) => !near.some((p) => p.page === n))) {
      const r = await this.indexer.ensurePageText(d.componentId, open).catch(() => null);
      if (r?.read) near = await this.pageText(d.componentId, open);
    }
    const text = near.map((p) => String(p.text)).join('\n');
    let feedback: string; let r: ReturnType<typeof compareReading> | null = null;
    if (!text.trim()) feedback = "I can't read the words on this page yet, so I can't check your reading. Please read it to your teacher! 🦉";
    else {
      r = compareReading(text, transcript);
      const practise = r.missed.slice(0, 5).map((w) => `“${w}”`).join(', ');
      feedback = r.matched < 2 ? "Hmm, I didn't hear words from this page. 🦉 Look at the page and try again, reading slowly and clearly."
        : r.score >= 90 ? `Excellent reading! ⭐⭐⭐ You read ${r.matched} words right.${practise ? ` Just check ${practise}.` : ''}`
          : r.score >= 70 ? `Good reading! ⭐⭐ You read ${r.matched} words right. Let's practise ${practise || 'a few words'} and read it once more.`
            : `Nice try! ⭐ You read ${r.matched} words right. Read slowly with your finger under each word.${practise ? ` Practise ${practise}.` : ''}`;
    }
    await this.db.q.execute(sql`INSERT INTO tutor_messages (publisher_id, school_id, student_id, edition_id, component_id, page, mode, question, answer, sources, score)
      VALUES (${this.ctx.publisherId}, ${this.ctx.schoolId}, ${this.ctx.userId}, ${d.editionId}, ${d.componentId}, ${d.page}, 'READ', ${transcript.slice(0, 2000)}, ${feedback},
        ${JSON.stringify(open.map((page) => ({ page })))}::jsonb, ${r ? r.score : null})`);
    return { feedback, score: r?.score ?? null, matched: r?.matched ?? 0, words: r?.words.slice(0, 400) ?? [], missed: r?.missed ?? [], extra: r?.extra ?? [], pages: open, remaining: Math.max(0, s.dailyLimit - used - 1) };
  }

  /** Without an AI model: show the book's own words that match best. */
  private offline(mode: string, question: string, sources: { page: number; text: string }[], page: number) {
    const here = sources.find((x) => x.page === page) ?? sources[0];
    const sentences = (t: string) => t.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length > 8);
    if (mode === 'ASK') {
      const words = question.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
      const scored = sources.flatMap((x) => sentences(x.text).map((s) => ({ s, page: x.page, n: words.filter((w) => s.toLowerCase().includes(w)).length }))).sort((a, b) => b.n - a.n);
      if (!scored.length || !scored[0].n) return { answer: "I couldn't find that in your book. Try asking your teacher! 🦉", sources: [] };
      const best = scored.slice(0, 2);
      return { answer: `Here is what your book says: “${best.map((b) => b.s).join(' ')}”`, sources: [...new Set(best.map((b) => b.page))].map((p) => ({ page: p })) };
    }
    const first = sentences(here.text).slice(0, 3).join(' ');
    if (mode === 'QUIZ') return { answer: 'Read the page again, then tell a grown-up three things you learned! ⭐', sources: [{ page: here.page }] };
    return { answer: first ? `This page says: “${first}”` : 'Look at the pictures on this page and tell a grown-up what you see! 👀', sources: [{ page: here.page }] };
  }

  /** What pupils asked Owl: teachers see their classes, school admins the whole school. */
  async log(classId?: string, flaggedOnly = false) {
    const cls = this.access.is('SCHOOL_ADMIN') ? null : await this.access.teacherClassIds();
    if (classId) await this.access.assertTeaches(classId);
    const scope = classId ? sql`t.student_id IN (SELECT student_id FROM enrolments WHERE class_id = ${classId})`
      : cls ? sql`t.student_id IN (SELECT student_id FROM enrolments WHERE class_id = ANY(${`{${(cls.length ? cls : ['00000000-0000-0000-0000-000000000000']).join(',')}}`}::uuid[]))` : sql`true`;
    return this.rows(sql`SELECT t.id, t.mode, t.question, t.answer, t.page, t.score, t.flagged, t.created_at AS "createdAt", u.display_name AS student, b.title AS book
      FROM tutor_messages t JOIN users u ON u.id = t.student_id LEFT JOIN book_editions e ON e.id = t.edition_id LEFT JOIN book_packages b ON b.id = e.package_id
      WHERE ${scope} AND ${flaggedOnly ? sql`t.flagged` : sql`true`} ORDER BY t.created_at DESC LIMIT 200`);
  }
}

@ApiTags('tutor')
@Controller('tutor')
export class TutorController {
  constructor(private readonly svc: TutorService) {}
  @Roles('STUDENT') @Get('status') status() { return this.svc.status(); }
  @Roles('STUDENT') @Post('ask') ask(@Body() d: AskDto) { return this.svc.ask(d); }
  /** Opening Owl loads the AI model in the background (own servers), so the first answer comes quicker. */
  @Roles('STUDENT') @Post('warm') async warm() { const p = await this.svc.provider(); if (p.live && p.warm) void p.warm().catch(() => undefined); return { ok: true }; }
  @Roles('STUDENT') @Post('read') read(@Body() d: ReadDto) { return this.svc.read(d); }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Get('settings') settings() { return this.svc.settings(); }
  @Roles('SCHOOL_ADMIN') @Put('settings') save(@Body() d: SettingsDto) { return this.svc.saveSettings(d); }
  @Roles('SCHOOL_ADMIN', 'TEACHER') @Get('log') log(@Query('classId', new ParseUUIDPipe({ optional: true })) classId?: string, @Query('flagged') flagged?: string) { return this.svc.log(classId, flagged === '1'); }
}
