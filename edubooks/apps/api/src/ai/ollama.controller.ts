import { BadRequestException, Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { Roles } from '../common/decorators';
import { AuditService } from '../audit/audit.service';
import { open } from '../common/secret-box';
import { AiProviderService } from './provider.service';

/**
 * Super admin: look after the publisher's own Ollama server from the LMS — see its version and models, download a
 * new model, update the installed models to their newest version, delete a model and choose the one the LMS uses.
 * Everything goes through Ollama's own API (/api/tags, /api/pull, /api/delete …); the Ollama program itself is
 * updated on that computer (the LMS only says when a newer one is out).
 */

const MODEL = /^[a-zA-Z0-9][\w.\-:/]{0,119}$/;
class ServerDto { @IsOptional() @IsString() @MaxLength(300) url?: string; }
class ModelDto extends ServerDto { @IsString() @Matches(MODEL, { message: 'Type a model name such as qwen2.5:7b-instruct' }) model!: string; }

/** Models that run on a normal computer and handle English, Urdu, Arabic and French reasonably. */
export const OLLAMA_SUGGESTIONS = [
  { model: 'gemma3:4b', size: '3.3 GB', note: 'Recommended for a normal VPS (no graphics card, 8–16 GB memory) — many languages, commercial use allowed' },
  { model: 'qwen2.5:7b-instruct', size: '4.7 GB', note: 'Better answers in many languages, but about 2× slower; needs about 8 GB of free memory' },
  { model: 'llama3.2:3b', size: '2.0 GB', note: 'Meta’s small model, fast, mostly English' },
  { model: 'gemma3:12b', size: '8.1 GB', note: 'Better answers, needs a strong computer (16 GB+ free memory, best with a graphics card)' },
  { model: 'llama3.1:8b', size: '4.9 GB', note: 'Meta’s model, good English' },
  { model: 'aya-expanse:8b', size: '5.1 GB', note: 'Made for 23 languages (Arabic, Hindi, French …); its licence is for non-commercial use' },
  { model: 'mistral:7b', size: '4.1 GB', note: 'Good English and French' },
  { model: 'qwen2.5:3b', size: '1.9 GB', note: 'Small and fast, but its licence does not allow commercial use' },
];

type Pull = { url: string; model: string; state: 'waiting' | 'running' | 'done' | 'failed' | 'cancelled'; status: string; total: number; completed: number;
  startedAt: string; finishedAt?: string; error?: string; updated?: boolean; ctl?: AbortController };
const pulls = new Map<string, Pull>();
const queues = new Map<string, Promise<void>>();
const key = (url: string, model: string) => `${url}|${model}`;

/** The native Ollama address: "http://host:11434/v1" → "http://host:11434". */
export function nativeUrl(u: string) { return u.trim().replace(/\/+$/, '').replace(/\/v1$/i, '').replace(/\/+$/, ''); }

async function ollama(url: string, path: string, headers: Record<string, string>, init: RequestInit = {}, ms = 10_000): Promise<any> {
  let res: Response;
  try { res = await fetch(`${url}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...headers }, signal: init.signal ?? AbortSignal.timeout(ms) }); }
  catch (e: any) { throw new BadRequestException(`The Ollama server at ${url} did not answer (${String(e?.cause?.code ?? e?.message ?? e).slice(0, 80)}). Is the computer on and Ollama running?`); }
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    let msg = t; try { msg = JSON.parse(t).error ?? t; } catch { /* plain text */ }
    throw new BadRequestException(res.status === 404 && /\/api\//.test(path) && !msg ? `${url} does not look like an Ollama server` : `Ollama: ${String(msg || res.status).slice(0, 200)}`);
  }
  const ct = res.headers.get('content-type') ?? '';
  return ct.includes('json') ? res.json() : res.text();
}

let latest: { at: number; version: string } | null = null;
/** The newest Ollama release (from GitHub, checked at most every 6 hours). */
async function latestVersion(): Promise<string> {
  if (latest && Date.now() - latest.at < 6 * 3600_000) return latest.version;
  try {
    const r = await fetch('https://api.github.com/repos/ollama/ollama/releases/latest', { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'knowledge-gate-lms' }, signal: AbortSignal.timeout(6000) });
    const j: any = r.ok ? await r.json() : null;
    latest = { at: Date.now(), version: String(j?.tag_name ?? '').replace(/^v/, '') };
  } catch { latest = { at: Date.now() - 5 * 3600_000, version: '' }; } // try again in an hour
  return latest.version;
}
export function newer(a: string, b: string) {
  const p = (v: string) => v.split(/[.\-]/).map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

async function digestOf(url: string, headers: Record<string, string>, model: string) {
  try { const t = await ollama(url, '/api/tags', headers); return (t.models ?? []).find((m: any) => m.name === model || m.model === model)?.digest ?? ''; } catch { return ''; }
}

/** Downloads (or updates) one model; Ollama sends its progress as one JSON object per line. */
async function runPull(p: Pull, headers: Record<string, string>) {
  if (p.state === 'cancelled') return;
  p.state = 'running'; p.status = 'starting'; p.ctl = new AbortController();
  const before = await digestOf(p.url, headers, p.model);
  try {
    const res = await fetch(`${p.url}/api/pull`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ model: p.model, name: p.model, stream: true }), signal: p.ctl.signal });
    if (!res.ok || !res.body) { const t = await res.text().catch(() => ''); let m = t; try { m = JSON.parse(t).error ?? t; } catch { /* text */ } throw new Error(m || `HTTP ${res.status}`); }
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; let ok = false;
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
        let j: any; try { j = JSON.parse(line); } catch { continue; }
        if (j.error) throw new Error(j.error);
        if (j.status) p.status = String(j.status).slice(0, 120);
        if (j.total) { p.total = Number(j.total); p.completed = Number(j.completed ?? 0); }
        if (j.status === 'success') ok = true;
      }
    }
    if (!ok) throw new Error('the download stopped before it finished');
    const after = await digestOf(p.url, headers, p.model);
    p.updated = !before || before !== after; p.state = 'done'; p.status = p.updated ? (before ? 'updated' : 'downloaded') : 'already the newest';
  } catch (e: any) {
    if ((p.state as string) === 'cancelled' || e?.name === 'AbortError') { p.state = 'cancelled'; p.status = 'cancelled'; }
    else {
      p.state = 'failed';
      const m = String(e?.cause?.code ?? e?.message ?? e);
      p.error = /file does not exist|not found/i.test(m) ? `There is no model called “${p.model}” in the Ollama library — check the name on ollama.com/library` : m.slice(0, 200);
    }
  } finally { p.finishedAt = new Date().toISOString(); delete p.ctl; }
}

/** One download at a time per server, in the order they were asked for. */
function enqueue(p: Pull, headers: Record<string, string>) {
  pulls.set(key(p.url, p.model), p);
  const prev = queues.get(p.url) ?? Promise.resolve();
  const next = prev.then(() => runPull(p, headers)).catch(() => undefined);
  queues.set(p.url, next);
}

function show(p: Pull) { const { ctl, ...rest } = p; return { ...rest, percent: p.total ? Math.round((p.completed / p.total) * 100) : null }; }

@ApiTags('ai')
@Controller('ai/ollama')
export class OllamaController {
  constructor(private readonly db: DbService, private readonly ai: AiProviderService, private readonly audit: AuditService) {}

  /** Saved Ollama servers: the main AI and the backups whose service is "Own server". */
  private async servers() {
    const { rows: [s] } = await this.db.q.execute(sql`SELECT * FROM publisher_ai_settings WHERE publisher_id = ${this.db.ctx.publisherId}`) as any;
    const out: { url: string; label: string; model: string; key: string; main: boolean }[] = [];
    if (s?.preset === 'ollama' && s.base_url) out.push({ url: nativeUrl(s.base_url), label: 'Main AI', model: s.model, key: s.api_key ? open(s.api_key) : '', main: true });
    for (const b of Array.isArray(s?.backups) ? s.backups : []) {
      if (b.preset !== 'ollama' || !b.baseUrl) continue;
      const url = nativeUrl(b.baseUrl);
      if (!out.some((o) => o.url === url)) out.push({ url, label: 'Backup AI', model: b.model, key: b.apiKey ? open(b.apiKey) : '', main: false });
    }
    return { saved: s, list: out };
  }
  private async target(u?: string) {
    const { saved, list } = await this.servers();
    const url = nativeUrl(u || list[0]?.url || 'http://localhost:11434');
    if (!/^https?:\/\/[^\s/]+/i.test(url)) throw new BadRequestException('Enter the address of the Ollama server, for example http://192.168.1.20:11434');
    const known = list.find((o) => o.url === url);
    return { saved, list, url, known, headers: known?.key ? { Authorization: `Bearer ${known.key}` } as Record<string, string> : {} };
  }

  @Roles('PUBLISHER_ADMIN') @Get()
  async get(@Query('url') u?: string) {
    const { list, url, known, headers } = await this.target(u);
    const base = { servers: list.map(({ key: _k, ...o }) => o), url, inUse: known?.model ?? '', main: !!known?.main, suggestions: OLLAMA_SUGGESTIONS,
      pulls: [...pulls.values()].filter((p) => p.url === url).map(show).reverse() };
    let version = '';
    try { version = String((await ollama(url, '/api/version', headers, {}, 5000)).version ?? ''); }
    catch (e: any) { return { ...base, reachable: false, error: e.message, latest: await latestVersion() }; }
    const [tags, ps, newest] = await Promise.all([
      ollama(url, '/api/tags', headers).catch(() => ({ models: [] })),
      ollama(url, '/api/ps', headers).catch(() => ({ models: [] })),
      latestVersion(),
    ]);
    const running = new Set((ps.models ?? []).map((m: any) => m.name ?? m.model));
    const models = (tags.models ?? []).map((m: any) => ({ name: m.name ?? m.model, size: Number(m.size ?? 0), modifiedAt: m.modified_at ?? null, digest: String(m.digest ?? '').slice(0, 12),
      family: m.details?.family ?? '', params: m.details?.parameter_size ?? '', quant: m.details?.quantization_level ?? '', loaded: running.has(m.name ?? m.model) }))
      .sort((a: any, b: any) => a.name.localeCompare(b.name));
    return { ...base, reachable: true, version, latest: newest, updateAvailable: !!newest && !!version && newer(newest, version), models };
  }

  /** Download a new model, or update one that is installed (Ollama only fetches the parts that changed). */
  @Roles('PUBLISHER_ADMIN') @Post('pull')
  async pull(@Body() d: ModelDto) {
    const { url, headers } = await this.target(d.url);
    const cur = pulls.get(key(url, d.model));
    if (cur && (cur.state === 'running' || cur.state === 'waiting')) return { pull: show(cur) };
    await ollama(url, '/api/version', headers, {}, 5000); // fails fast with a clear message when the server is off
    const p: Pull = { url, model: d.model, state: 'waiting', status: 'waiting', total: 0, completed: 0, startedAt: new Date().toISOString() };
    enqueue(p, headers);
    await this.audit.log('ai.ollama.pull', 'publisher', this.db.ctx.publisherId, `Ollama ${url}: download / update ${d.model}`);
    return { pull: show(p) };
  }

  /** Update every installed model to its newest version, one after another. */
  @Roles('PUBLISHER_ADMIN') @Post('update-all')
  async updateAll(@Body() d: ServerDto) {
    const { url, headers } = await this.target(d.url);
    const tags = await ollama(url, '/api/tags', headers);
    const names: string[] = (tags.models ?? []).map((m: any) => m.name ?? m.model).filter(Boolean);
    if (!names.length) throw new BadRequestException('There are no models on this Ollama server yet — download one first.');
    let started = 0;
    for (const model of names) {
      const cur = pulls.get(key(url, model));
      if (cur && (cur.state === 'running' || cur.state === 'waiting')) continue;
      enqueue({ url, model, state: 'waiting', status: 'waiting', total: 0, completed: 0, startedAt: new Date().toISOString() }, headers); started++;
    }
    await this.audit.log('ai.ollama.update', 'publisher', this.db.ctx.publisherId, `Ollama ${url}: update all models (${names.join(', ')})`);
    return { started };
  }

  @Roles('PUBLISHER_ADMIN') @Post('cancel')
  async cancel(@Body() d: ModelDto) {
    const { url } = await this.target(d.url);
    const p = pulls.get(key(url, d.model));
    if (p && (p.state === 'running' || p.state === 'waiting')) { p.state = 'cancelled'; p.status = 'cancelled'; p.ctl?.abort(); p.finishedAt = new Date().toISOString(); }
    return { ok: true };
  }

  @Roles('PUBLISHER_ADMIN') @Post('delete')
  async remove(@Body() d: ModelDto) {
    const { list, url, headers } = await this.target(d.url);
    if (list.some((o) => o.url === url && o.model === d.model)) throw new BadRequestException(`The LMS uses ${d.model} right now — choose another model first, then delete this one.`);
    await ollama(url, '/api/delete', headers, { method: 'DELETE', body: JSON.stringify({ model: d.model, name: d.model }) });
    pulls.delete(key(url, d.model));
    await this.audit.log('ai.ollama.delete', 'publisher', this.db.ctx.publisherId, `Ollama ${url}: deleted ${d.model}`);
    return { ok: true };
  }

  /** Make this model the one the LMS uses (main AI on this server); tested first like "Save and use". */
  @Roles('PUBLISHER_ADMIN') @Post('use')
  async use(@Body() d: ModelDto) {
    const { saved, url, known } = await this.target(d.url);
    if (!known?.main || !saved) throw new BadRequestException('Connect this Ollama server as the main AI first (Connect an AI service → Own server).');
    const p = this.ai.build({ preset: 'ollama', baseUrl: saved.base_url, model: d.model, apiKey: known.key });
    try { await p.generate({ system: 'You are a helpful assistant for a school.', user: 'Reply with: OK', maxTokens: 10, json: false }); }
    catch (e: any) { throw new BadRequestException(`Not changed — ${d.model} did not answer: ${String(e?.message ?? e).slice(0, 200)}`); }
    await this.db.q.execute(sql`UPDATE publisher_ai_settings SET model = ${d.model}, updated_by = ${this.db.ctx.userId}, updated_at = now() WHERE publisher_id = ${this.db.ctx.publisherId}`);
    this.ai.invalidate();
    await this.audit.log('ai.settings', 'publisher', this.db.ctx.publisherId, `Ollama ${url}: the LMS now uses ${d.model}`);
    return { ok: true };
  }
}
