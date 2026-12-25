'use client';
import { FeedbackView } from '@/components/classroom';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Dialog, ErrorBox, Field, Input, Select, Textarea, cn, popupRoot } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { embedUrl } from '@/components/training';
import { uploadBig } from '@/lib/big-upload';
import { speakText } from '@/lib/voice';
import { TracingPad, cropPage } from '@/components/games/tracing';
import { ColoringBoard } from '@/components/games/coloring';
import { hasRole, useMe } from '@/lib/session';
import { Clip, ReadAloud } from '@/components/voice';
import { CardFace, GAME_KINDS, MatchGame, MemoryGame, PUZZLE_LEVELS, PUZZLE_SHAPES, PagePicker, PuzzleGame, PuzzlePreview, puzzleCount, resultText, type Box, type GameCard, type GamePair, type GameResult, type PuzzleShape } from '@/components/games/page-games';

export interface Hotspot { id: string; page: number; x: number; y: number; w: number; h: number; kind: Kind; title: string; body: string; url: string | null; gameId: string | null; gameTitle?: string | null; assetId?: string | null; inline?: boolean; mime?: string | null; fileName?: string | null; data?: { paths?: number[][][]; button?: boolean; label?: string; toPage?: number; everyPage?: boolean; shape?: PuzzleShape; level?: number; hint?: boolean; pairs?: GamePair[]; extras?: string[] } | null; byTeacher?: boolean; mine?: boolean; classIds?: string[] | null; teacher?: string | null }
type Kind = 'NOTE' | 'AUDIO' | 'VIDEO' | 'IMAGE' | 'LINK' | 'GAME' | 'TRACE' | 'DRAW' | 'READ' | 'GOTO' | 'PUZZLE' | 'MATCH' | 'MEMORY';
/** What a teacher can add for their own classes (no uploads: those stay with the publisher). */
/** Elements where a student does work on that page: they belong to one page only. */
const PAGE_WORK: string[] = ['TRACE', 'DRAW', 'READ', 'PUZZLE', 'MATCH', 'MEMORY'];
const TEACHER_KINDS: Kind[] = ['READ', 'AUDIO', 'DRAW', 'TRACE', 'NOTE', 'PUZZLE', 'MATCH', 'MEMORY'];
const KINDS: Record<Kind, { icon: string; label: string }> = {
  NOTE: { icon: '💬', label: 'Note or meaning' }, AUDIO: { icon: '🔊', label: 'Audio / read aloud' }, VIDEO: { icon: '🎬', label: 'Video' }, IMAGE: { icon: '🖼️', label: 'Picture' }, LINK: { icon: '🔗', label: 'Link' }, GAME: { icon: '🎮', label: 'Game' }, TRACE: { icon: '✍️', label: 'Tracing' }, DRAW: { icon: '🖍️', label: 'Drawing area' }, READ: { icon: '🎤', label: 'Read aloud' }, GOTO: { icon: '↪️', label: 'Go to page' },
  PUZZLE: { icon: '🧩', label: 'Puzzle' }, MATCH: { icon: '↔️', label: 'Matching' }, MEMORY: { icon: '🃏', label: 'Memory game' },
};
/** “Go to page” elements ask the reader to open a page of the book (the printed page number). */
export const GOTO_EVENT = 'kg-goto-page';
/** A short-lived link to the publisher's own video / audio / picture (checked against the reader's licence). */
export function useMedia(assetId?: string | null) {
  return useQuery({ queryKey: ['media', assetId], queryFn: () => api.get<{ url: string }>(`/assets/${assetId}/link`), enabled: !!assetId, staleTime: 120_000 }).data?.url ?? null;
}
let playing: HTMLAudioElement | null = null;
const playFile = async (assetId: string) => { const { url } = await api.get<{ url: string }>(`/assets/${assetId}/link`); playing?.pause(); playing = new Audio(url); await playing.play().catch(() => undefined); };

/** A video or picture shown on the page itself. */
function InlineMedia({ h, editing, onEdit, noFlip }: { h: Hotspot; editing: boolean; onEdit: () => void; noFlip?: boolean }) {
  const url = useMedia(h.assetId);
  const embed = h.kind === 'VIDEO' && !h.assetId ? embedUrl(h.url) : null;
  return (
    <div data-noflip={noFlip && h.kind === 'VIDEO' ? '' : undefined} className={cn('absolute overflow-hidden rounded-lg bg-black/5', editing && 'ring-2 ring-sky-600')} style={{ left: `${h.x * 100}%`, top: `${h.y * 100}%`, width: `${h.w * 100}%`, height: `${h.h * 100}%` }}>
      {h.kind === 'IMAGE' ? (url ? <img src={url} alt={h.title || 'Picture'} className="size-full object-contain" draggable={false} /> : null)
        : embed ? <iframe src={embed} title={h.title || 'Video'} className="size-full" allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
          : url ? <video src={url} controls playsInline preload="metadata" className="size-full bg-black object-contain" controlsList="nodownload" onContextMenu={(e) => e.preventDefault()} /> : null}
      {editing && <button onClick={onEdit} className="absolute right-1 top-1 rounded bg-white px-2 py-0.5 text-xs font-medium shadow">✏️ Edit</button>}
    </div>
  );
}

const speak = (t: string) => { void speakText(t); };

/** Tappable areas drawn over a book page. Publisher staff can draw new ones in edit mode. */
export function HotspotLayer({ componentId, page, editing, kid, games, noFlip }: { componentId: string; page: number; editing: boolean; kid: boolean; games: { id: string; title: string }[]; noFlip?: boolean }) {
  const q = useQuery({ queryKey: ['hotspots', componentId], queryFn: () => api.get<Hotspot[]>(`/reader/components/${componentId}/hotspots`) });
  const [open, setOpen] = useState<Hotspot | null>(null); const [stage, setStage] = useState<DOMRect | null>(null);
  // a student's own drawing and tracing stay on the book page (the newest try), with the teacher's answer
  const me = useMe(); const isStudent = hasRole(me.data, 'STUDENT');
  // a teacher edits only their own elements; the publisher's stay as they are
  const teacher = hasRole(me.data, 'TEACHER') && !hasRole(me.data, 'PUBLISHER_ADMIN') && !hasRole(me.data, 'PUBLISHER_EDITOR');
  const canEdit = (h: Hotspot) => !teacher || !!h.mine;
  const saved = useQuery({ queryKey: ['my-page-work', componentId], queryFn: () => api.get<SavedWork[]>(`/reader/components/${componentId}/my-work`), enabled: isStudent && !editing, staleTime: 60_000 });
  const savedFor = (id: string) => (saved.data ?? []).find((w) => w.hotspotId === id && w.hasImage);
  const gameSaved = (id: string) => (saved.data ?? []).find((w) => w.hotspotId === id && w.result); const [form, setForm] = useState<Partial<Hotspot> | null>(null);
  const [draw, setDraw] = useState<{ x0: number; y0: number; x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // master elements (everyPage) show on every page of the part, in the same place
  const here = (q.data ?? []).filter((h) => h.page === page || h.data?.everyPage);
  const pos = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  const activate = (h: Hotspot) => { if (editing) return canEdit(h) ? setForm(h) : undefined;
    if (h.kind === 'GOTO') { if (h.data?.toPage) window.dispatchEvent(new CustomEvent(GOTO_EVENT, { detail: h.data.toPage })); return; }
    if (h.kind === 'AUDIO') return h.assetId ? void playFile(h.assetId) : speak(h.body);
    // a video opens over the book, as big as the book, with everything behind it dimmed
    if (h.kind === 'VIDEO') { const b = box.current; setStage((b?.closest('[data-kg-book]') ?? b)?.getBoundingClientRect() ?? null); }
    setOpen(h); };
  const pageCanvas = () => box.current?.parentElement?.querySelector('canvas') ?? null;
  const rect = draw && { x: Math.min(draw.x0, draw.x), y: Math.min(draw.y0, draw.y), w: Math.abs(draw.x - draw.x0), h: Math.abs(draw.y - draw.y0) };
  return (
    <div ref={box} className={cn('absolute inset-0', editing && 'cursor-crosshair bg-sky-500/5 ring-2 ring-inset ring-sky-400')}
      onPointerDown={editing ? (e) => { if (e.target !== box.current) return; const p = pos(e); box.current!.setPointerCapture(e.pointerId); setDraw({ x0: p.x, y0: p.y, ...p }); } : undefined}
      onPointerMove={editing && draw ? (e) => setDraw({ ...draw, ...pos(e) }) : undefined}
      onPointerUp={editing && draw ? () => { if (rect && rect.w > 0.02 && rect.h > 0.02) setForm({ page, ...rect, kind: 'NOTE', title: '', body: '', url: '', gameId: null }); setDraw(null); } : undefined}>
      {here.filter((h) => h.inline).map((h) => <InlineMedia key={h.id} h={h} editing={false} onEdit={() => setForm(h)} noFlip={noFlip} />)}
      {editing && here.filter(canEdit).map((h) => <EditFrame key={`f-${h.id}`} h={h} layer={box} componentId={componentId} onOpen={() => setForm(h)} />)}
      {editing && here.filter((h) => !canEdit(h)).map((h) => <div key={`p-${h.id}`} title="Added by the publisher — only the publisher can change it" className="pointer-events-none absolute rounded-lg border-2 border-dashed border-slate-400/70 bg-slate-300/10"
        style={{ left: `${h.x * 100}%`, top: `${h.y * 100}%`, width: `${h.w * 100}%`, height: `${h.h * 100}%` }}><span className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-white text-sm opacity-70 shadow">{KINDS[h.kind].icon}</span></div>)}
      {!editing && here.filter((h) => !h.inline && h.data?.button).map((h) => (
        <button key={h.id} data-noflip={noFlip ? '' : undefined} onClick={() => (h.kind === 'LINK' && h.url ? void window.open(h.url, '_blank', 'noopener') : activate(h))}
          className={cn('kg-hot-btn focus-ring absolute flex items-center justify-center gap-1.5 overflow-hidden rounded-2xl px-2 font-extrabold text-white shadow-lg ring-2 ring-white/90 transition hover:brightness-110 active:scale-95',
            h.kind === 'VIDEO' ? 'bg-gradient-to-br from-rose-500 to-orange-500' : h.kind === 'AUDIO' ? 'bg-gradient-to-br from-violet-500 to-sky-500' : h.kind === 'GOTO' ? 'bg-gradient-to-br from-sky-500 to-indigo-600' : 'bg-gradient-to-br from-emerald-500 to-teal-500')}
          style={{ left: `${h.x * 100}%`, top: `${h.y * 100}%`, width: `${h.w * 100}%`, height: `${h.h * 100}%`, containerType: 'size' } as React.CSSProperties}>
          <span className="kg-hot-shine pointer-events-none absolute inset-0" />
          <span className="relative flex min-w-0 items-center gap-1.5" style={{ fontSize: 'clamp(11px, 22cqh, 26px)' }}>
            <span className="kg-hot-icon shrink-0">{h.kind === 'VIDEO' ? '▶' : h.kind === 'AUDIO' ? '🔊' : h.kind === 'GOTO' ? '➜' : '🔗'}</span>
            <span className="truncate">{buttonLabel(h).replace(/^(▶|🔊|🔗|➜)\s*/, '')}</span>
          </span>
        </button>))}
      {!editing && here.filter((h) => (h.kind === 'DRAW' || h.kind === 'TRACE') && savedFor(h.id)).map((h) => { const w = savedFor(h.id)!; return (
        <div key={`saved-${h.id}`} className="pointer-events-none absolute overflow-hidden rounded-lg" style={{ left: `${h.x * 100}%`, top: `${h.y * 100}%`, width: `${h.w * 100}%`, height: `${h.h * 100}%` }}>
          <img src={`/api/reader/my-work/${w.id}/image?v=${encodeURIComponent(w.createdAt)}`} alt="" className="size-full object-fill" draggable={false} />
          <span className={cn('absolute bottom-1 left-1 rounded-full px-2 py-0.5 text-[11px] font-bold shadow', w.verdict === 'OK' ? 'bg-emerald-500 text-white' : w.verdict === 'REDO' ? 'bg-amber-400 text-amber-950' : 'bg-white/90 text-violet-800')}>
            {w.verdict === 'OK' ? '✅ Well done' : w.verdict === 'REDO' ? '🔁 Do it again' : '📤 Sent'}{w.tries > 1 ? ` · ${w.tries}×` : ''}</span>
        </div>); })}
      {!editing && here.filter((h) => GAME_KINDS.includes(h.kind) && gameSaved(h.id)).map((h) => { const w = gameSaved(h.id)!; return (
        <span key={`gs-${h.id}`} className={cn('pointer-events-none absolute z-[1] -translate-y-1/2 rounded-full px-2 py-0.5 text-[11px] font-bold shadow', w.verdict === 'OK' ? 'bg-emerald-500 text-white' : w.verdict === 'REDO' ? 'bg-amber-400 text-amber-950' : 'bg-white/95 text-violet-800')}
          style={{ left: `${h.x * 100}%`, top: `${(h.y + h.h) * 100}%` }}>{w.verdict === 'OK' ? '✅ Well done' : w.verdict === 'REDO' ? '🔁 Do it again' : w.result?.done ? `✅ Done${w.stars ? ` ${'⭐'.repeat(w.stars)}` : ''}` : '📤 Sent'}</span>); })}
      {!editing && here.filter((h) => !h.inline && !h.data?.button).map((h) => (
        <button key={h.id} data-noflip={noFlip ? '' : undefined} onClick={() => activate(h)} aria-label={`${KINDS[h.kind].label}${h.title ? `: ${h.title}` : ''}`} title={h.title || KINDS[h.kind].label}
          className="focus-ring group absolute rounded-lg border-2 border-amber-400/70 bg-amber-300/10 transition hover:bg-amber-300/30 motion-safe:animate-[pulse_2.5s_ease-in-out_3]"
          style={{ left: `${h.x * 100}%`, top: `${h.y * 100}%`, width: `${h.w * 100}%`, height: `${h.h * 100}%` }}>
          <span className={cn('absolute -right-2 -top-2 grid place-items-center rounded-full bg-white shadow', kid ? 'size-8 text-lg' : 'size-6 text-sm')}>{KINDS[h.kind].icon}</span>
          {h.byTeacher && <span className={cn('absolute -left-2 -top-2 rounded-full bg-violet-600 px-1.5 py-0.5 font-bold text-white shadow', kid ? 'text-xs' : 'text-[10px]')} title={h.teacher ? `From ${h.teacher}` : 'From your teacher'}>👩‍🏫 {h.mine ? 'Mine' : 'Teacher'}</span>}
        </button>))}
      {rect && <div className="pointer-events-none absolute rounded-lg border-2 border-dashed border-sky-600 bg-sky-400/20" style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` }} />}
      {open && (GAME_KINDS.includes(open.kind) ? <GameView h={open} onClose={() => setOpen(null)} page={pageCanvas()} />
        : open.kind === 'TRACE' || open.kind === 'DRAW' || open.kind === 'READ' ? <WorkView h={open} onClose={() => setOpen(null)} page={pageCanvas()} />
        : open.kind === 'VIDEO' ? <VideoStage h={open} rect={stage} onClose={() => setOpen(null)} />
          : <HotspotView h={open} kid={kid} onClose={() => setOpen(null)} />)}
      {form && <HotspotForm componentId={componentId} value={form} games={games} page={pageCanvas()} teacher={teacher} onClose={() => setForm(null)} />}
    </div>
  );
}

/** A blank white picture of the box's shape (for a drawing area when the page is not ready). */
function blank(w: number, h: number) { const c = document.createElement('canvas'); c.width = 800; c.height = Math.max(100, Math.round(800 * h / w)); const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); return c; }

/**
 * Tracing or drawing on a book page. Tracing: the letters printed in this part of the page, the letters the publisher typed,
 * or the writing path the publisher drew. Drawing: colour and draw on this part of the page. Students can send it to their teacher.
 */
/** A full-screen work space for drawing and tracing: everything fits the screen (phone, tablet or computer) without scrolling. */
function WorkScreen({ onOpenChange, title, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; wide?: boolean; children: React.ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onOpenChange(false); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onOpenChange]);
  return createPortal(
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={title} {...KEEP_EVENTS} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onOpenChange(false); }}>
      <div className="kg-fade-in absolute inset-0 bg-slate-900/60" onClick={() => onOpenChange(false)} />
      <div className="kg-pop-in absolute inset-0 flex flex-col bg-white sm:inset-3 sm:rounded-2xl sm:shadow-2xl" style={{ maxHeight: '100dvh' }}>
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 sm:px-5">
          <h2 className="truncate text-base font-semibold text-slate-900 sm:text-lg">{title}</h2>
          <button onClick={() => onOpenChange(false)} aria-label="Close" className="focus-ring rounded-md p-1.5 text-slate-500 hover:bg-slate-100"><X className="size-5" /></button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 sm:p-4">{children}</div>
      </div>
    </div>, popupRoot() ?? document.body);
}

function WorkView({ h, onClose, page }: { h: Hotspot; onClose: () => void; page?: HTMLCanvasElement | null }) {
  const me = useMe(); const student = hasRole(me.data, 'STUDENT'); const toast = useToast(); const qc = useQueryClient();
  const paths = h.data?.paths?.length ? h.data.paths : null;
  const [crop] = useState(() => (page && (h.kind === 'DRAW' || h.kind === 'READ' || paths || !h.body?.trim()) ? cropPage(page, h) : null));
  const [drawing] = useState(() => (h.kind === 'DRAW' ? (crop ?? blank(h.w, h.h)).toDataURL('image/png') : ''));
  const [readPic] = useState(() => (h.kind === 'READ' && crop ? crop.toDataURL('image/png') : ''));
  const [clip, setClip] = useState<Clip | null>(null); const [sending, setSending] = useState(false);
  const mine = useQuery({ queryKey: ['my-work', h.id], queryFn: () => api.get<{ id: string; stars: number | null; comment: string; verdict: 'OK' | 'REDO' | null; createdAt: string; hasImage?: boolean; tries?: number } | null>(`/reader/hotspots/${h.id}/my-work`), enabled: student });
  const send = async (image: string, stars: number | null) => {
    if (!student) { toast('Students see “Send to teacher” here — their work goes to the teacher’s Book work page.'); return; }
    try { await api.post(`/reader/hotspots/${h.id}/work`, { image, ...(stars !== null ? { stars } : {}) }); toast('Saved on your book and sent to your teacher 📤'); qc.invalidateQueries({ queryKey: ['my-work', h.id] }); qc.invalidateQueries({ queryKey: ['my-page-work'] }); qc.invalidateQueries({ queryKey: ['my-book-work'] }); }
    catch (e: any) { toast(e.message, 'err'); throw e; }
  };
  const sendReading = async () => {
    if (!student) { toast('Students see “Send to teacher” here — their reading goes to the teacher’s Book work page.'); return; }
    if (!clip) return; setSending(true);
    try { await api.post(`/reader/hotspots/${h.id}/work`, { audioId: clip.id }); toast('Your reading was sent to your teacher 📤'); setClip(null); qc.invalidateQueries({ queryKey: ['my-work', h.id] }); }
    catch (e: any) { toast(e.message, 'err'); } finally { setSending(false); }
  };
  const last = mine.data;
  const title = h.title || (h.kind === 'DRAW' ? 'Draw and colour' : h.kind === 'READ' ? 'Read aloud' : 'Trace the letters');
  const Shell = h.kind === 'READ' ? Dialog : WorkScreen;
  return (
    <Shell open onOpenChange={onClose} wide title={`${KINDS[h.kind].icon} ${title}`}>
      {(h.kind === 'DRAW') && h.body?.trim() && <p className="shrink-0 whitespace-pre-wrap text-base font-semibold text-slate-800 sm:text-lg">{h.body}</p>}
      {last && <div className={cn('mb-3 shrink-0 rounded-xl p-3 text-sm', h.kind !== 'READ' && 'mb-0 p-2', last.verdict === 'OK' ? 'bg-emerald-50 text-emerald-900' : last.verdict === 'REDO' ? 'bg-amber-50 text-amber-900' : 'bg-violet-50 text-violet-900')}>
        📤 You sent this on {new Date(last.createdAt).toLocaleDateString()}{(last.tries ?? 1) > 1 ? ` (try ${last.tries})` : ''}. It is saved on your book.
        {last.verdict === 'OK' && <b> ✅ Your teacher says: well done!</b>}{last.verdict === 'REDO' && <b> 🔁 Your teacher asks you to do it again.</b>}
        {last.stars !== null && last.verdict && <span> {'⭐'.repeat(last.stars)}</span>}
        {last.comment ? <> <b>{last.verdict ? '' : 'Your teacher says:'}</b> “{last.comment}”</> : !last.verdict && ' Your teacher has not answered yet.'}</div>}
      {last?.id && student && <div className="mb-3 shrink-0"><FeedbackView kind="page-work" targetId={last.id} playful /></div>}
      {!student && <p className={cn('rounded-lg bg-sky-50 p-2 text-xs text-sky-900', h.kind === 'READ' ? 'mb-3' : 'shrink-0 max-sm:line-clamp-2')}>👁 You see this as staff. Students also get <b>📤 Send to teacher</b>; what they send appears in <b>Teacher → Book work</b>, where the teacher listens or looks, gives stars and answers “well done” or “do it again”.</p>}
      {h.kind === 'READ' ? (
        <div className="space-y-4">
          {readPic ? <img src={readPic} alt="What to read" className="mx-auto max-h-[45vh] rounded-xl bg-white object-contain shadow ring-1 ring-slate-200" />
            : h.body?.trim() ? null : <p className="text-slate-600">This page is still loading — close and try again.</p>}
          {h.body?.trim() && <div className="flex items-start gap-3 rounded-2xl bg-amber-50 p-4"><p className="flex-1 whitespace-pre-wrap text-2xl font-bold leading-relaxed text-slate-800">{h.body}</p>
            <button type="button" onClick={() => void speakText(h.body)} aria-label="Listen first" className="rounded-xl bg-amber-100 p-2 text-2xl">🔊</button></div>}
          <ReadAloud playful value={clip} onChange={setClip} />
          <div className="flex justify-center"><button type="button" disabled={(student && !clip) || sending} onClick={sendReading}
            className="rounded-2xl bg-violet-600 px-6 py-3 text-lg font-black text-white shadow disabled:opacity-50">{sending ? '⏳ Sending…' : '📤 Send to teacher'}</button></div>
        </div>
      ) : h.kind === 'DRAW' ? (student && mine.isLoading ? <p className="text-slate-500">Loading…</p> : <div className="min-h-0 flex-1"><ColoringBoard key={last?.id ?? 'new'} fit start={last?.hasImage && last.verdict !== 'REDO' ? `/api/reader/my-work/${last.id}/image?v=${encodeURIComponent(last.createdAt)}` : undefined} image={drawing} say={(t) => void speakText(t)} doneLabel="📤 Send to teacher" onDone={(img) => void send(img, null).catch(() => undefined)} /></div>)
        : crop || h.body?.trim() || paths ? <div className="min-h-0 flex-1"><TracingPad fit backdrop={crop} paths={paths} text={crop ? undefined : h.body.trim()} lines={!crop} say={(t) => void speakText(t)} onSend={send} /></div>
        : <p className="text-slate-600">This page is still loading — close and try again.</p>}
    </Shell>
  );
}

const GAME_TITLE: Record<string, string> = { PUZZLE: 'Put the picture together', MATCH: 'Match the pairs', MEMORY: 'Find the pairs' };
/** A puzzle, matching or memory game on a book page, full screen. Children can send how it went to their teacher. */
function GameView({ h, onClose, page }: { h: Hotspot; onClose: () => void; page?: HTMLCanvasElement | null }) {
  const me = useMe(); const student = hasRole(me.data, 'STUDENT'); const toast = useToast(); const qc = useQueryClient();
  const mine = useQuery({ queryKey: ['my-work', h.id], queryFn: () => api.get<{ id: string; stars: number | null; comment: string; verdict: 'OK' | 'REDO' | null; createdAt: string; tries?: number; result?: GameResult | null } | null>(`/reader/hotspots/${h.id}/my-work`), enabled: student });
  // card pictures and the puzzle picture are cut from the page the child is looking at
  const pics = useRef(new Map<string, string>());
  const pic = (b: Box) => { if (!page) return null; const k = `${b.x},${b.y},${b.w},${b.h}`; let u = pics.current.get(k); if (!u) { u = cropPage(page, b).toDataURL('image/jpeg', 0.9); pics.current.set(k, u); } return u; };
  const [puzzle] = useState(() => { if (h.kind !== 'PUZZLE' || !page) return null; const c = cropPage(page, h); return { url: c.toDataURL('image/jpeg', 0.92), ratio: c.height / c.width }; });
  const send = async (result: GameResult, stars: number | null) => {
    if (!student) { toast('Students see “Send to teacher” here — how it went appears on the teacher’s Book work page.'); throw new Error('preview'); }
    try {
      await api.post(`/reader/hotspots/${h.id}/work`, { result, ...(stars !== null ? { stars } : {}) }); toast('Sent to your teacher 📤');
      qc.invalidateQueries({ queryKey: ['my-work', h.id] }); qc.invalidateQueries({ queryKey: ['my-page-work'] }); qc.invalidateQueries({ queryKey: ['my-book-work'] });
    } catch (e: any) { toast(e.message, 'err'); throw e; }
  };
  const last = mine.data; const say = (t: string) => void speakText(t);
  return (
    <WorkScreen open onOpenChange={onClose} wide title={`${KINDS[h.kind].icon} ${h.title || GAME_TITLE[h.kind]}`}>
      {last && <div className={cn('shrink-0 rounded-xl p-2 text-sm max-sm:line-clamp-2', last.verdict === 'OK' ? 'bg-emerald-50 text-emerald-900' : last.verdict === 'REDO' ? 'bg-amber-50 text-amber-900' : 'bg-violet-50 text-violet-900')}>
        📤 You sent this on {new Date(last.createdAt).toLocaleDateString()}{last.result ? ` (${resultText(h.kind, last.result)})` : ''}.
        {last.verdict === 'OK' && <b> ✅ Your teacher says: well done!</b>}{last.verdict === 'REDO' && <b> 🔁 Your teacher asks you to do it again.</b>}
        {last.comment ? <> “{last.comment}”</> : null}</div>}
      {!student && <p className="shrink-0 rounded-lg bg-sky-50 p-2 text-xs text-sky-900 max-sm:line-clamp-2">👁 You see this as staff. Students also get <b>📤 Send to teacher</b>; how it went (pieces, right answers, moves, time) appears in <b>Teacher → Book work</b>.</p>}
      {h.kind === 'PUZZLE' ? (puzzle ? <PuzzleGame image={puzzle.url} ratio={puzzle.ratio} shape={h.data?.shape ?? 'SQUARE'} level={h.data?.level ?? 2} hint={h.data?.hint !== false} say={say} onSend={send} />
        : <p className="text-slate-600">This page is still loading — close and try again.</p>)
        : h.kind === 'MATCH' ? <MatchGame pairs={h.data?.pairs ?? []} extras={h.data?.extras} pic={pic} say={say} onSend={send} />
          : <MemoryGame pairs={h.data?.pairs ?? []} pic={pic} say={say} onSend={send} />}
    </WorkScreen>
  );
}

/** The teacher writes the cards: words (an emoji at the start shows as a big picture) and/or a picture cut from the page. */
function PairsEditor({ kind, pairs, onChange, page }: { kind: 'MATCH' | 'MEMORY'; pairs: GamePair[]; onChange: (p: GamePair[]) => void; page?: HTMLCanvasElement | null }) {
  const [picking, setPicking] = useState<{ i: number; side: 'a' | 'b' } | null>(null);
  const thumbs = useRef(new Map<string, string>());
  const thumb = (b: Box) => { if (!page) return null; const k = `${b.x},${b.y},${b.w},${b.h}`; let u = thumbs.current.get(k); if (!u) { u = cropPage(page, b).toDataURL('image/jpeg', 0.8); thumbs.current.set(k, u); } return u; };
  const set = (i: number, side: 'a' | 'b', c: GameCard | undefined) => onChange(pairs.map((p, k) => (k === i ? { ...p, [side]: c } : p)));
  const cell = (i: number, side: 'a' | 'b') => {
    const c = pairs[i][side] ?? {}; const src = c.p ? thumb(c.p) : null;
    return (
      <div className="flex min-w-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-1.5 focus-within:border-brand-500">
        {c.p && <span className="relative shrink-0">{src ? <img src={src} alt="" className="h-8 w-10 rounded object-contain" /> : '🖼️'}
          <button type="button" aria-label="Remove the picture" onClick={() => set(i, side, { ...c, p: undefined })} className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-slate-700 text-[10px] text-white">✕</button></span>}
        <input value={c.t ?? ''} maxLength={60} onChange={(e) => set(i, side, { ...c, t: e.target.value })} aria-label={`${side === 'a' ? 'Left' : 'Right'} card ${i + 1}`}
          placeholder={side === 'a' ? (kind === 'MATCH' ? 'e.g. 🐄 Cow' : 'e.g. 🐔 Hen') : kind === 'MATCH' ? 'e.g. Calf' : 'Its pair (empty = same card twice)'} className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none" />
        <button type="button" disabled={!page} title={page ? 'Use a picture from the page' : 'The page is still loading'} onClick={() => setPicking({ i, side })} className="shrink-0 rounded p-1 text-base hover:bg-slate-100 disabled:opacity-40">✂️</button>
      </div>
    );
  };
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[1fr_auto_1fr_auto] items-center gap-1.5 text-xs font-semibold text-slate-600">
        <span>{kind === 'MATCH' ? 'Left side' : 'Card'}</span><span /><span>{kind === 'MATCH' ? 'Right side (its right answer)' : 'Its pair'}</span><span />
        {pairs.map((_, i) => [
          <div key={`a${i}`}>{cell(i, 'a')}</div>, <span key={`m${i}`} className="px-0.5 text-base text-slate-400">↔</span>, <div key={`b${i}`}>{cell(i, 'b')}</div>,
          <button key={`x${i}`} type="button" aria-label={`Remove pair ${i + 1}`} disabled={pairs.length <= 2} onClick={() => onChange(pairs.filter((__, k) => k !== i))} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"><X className="size-4" /></button>])}
      </div>
      {picking && page && <PagePicker page={page} value={pairs[picking.i][picking.side]?.p} onCancel={() => setPicking(null)} onPick={(b) => { set(picking.i, picking.side, { ...(pairs[picking.i][picking.side] ?? {}), p: b }); setPicking(null); }} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="secondary" disabled={pairs.length >= 12} onClick={() => onChange([...pairs, { a: {}, b: {} }])}>＋ Add a pair</Button>
        <span className="text-xs text-slate-500">{pairs.length} of 12. Tip: start a card with an emoji (🐄 Cow) for a big picture, or tap ✂️ to cut a picture from the page.</span>
      </div>
      {pairs.some((p) => p.a.t || p.a.p) && <div className="rounded-lg bg-slate-50 p-2"><p className="mb-1 text-xs font-semibold text-slate-600">How the cards look</p>
        <div className="flex flex-wrap gap-2">{pairs.slice(0, 6).flatMap((p, i) => [p.a, p.b].filter((c): c is GameCard => !!(c && (c.t || c.p))).map((c, k) => (
          <span key={`${i}-${k}`} className="flex min-h-[44px] min-w-[90px] max-w-[180px] items-center rounded-xl border-2 border-slate-200 bg-white px-2 py-1"><CardFace c={c} pic={thumb} /></span>)))}</div></div>}
    </div>
  );
}

/** The publisher draws the writing path (the way the pen should go) over this part of the page. */
function PathDrawer({ page, box, value, onChange }: { page?: HTMLCanvasElement | null; box: { x: number; y: number; w: number; h: number }; value: number[][][]; onChange: (p: number[][][]) => void }) {
  const [bgUrl] = useState(() => (page ? cropPage(page, box).toDataURL('image/png') : null));
  const ref = useRef<SVGSVGElement>(null); const [cur, setCur] = useState<number[][] | null>(null);
  const ratio = page ? (box.h * page.height) / (box.w * page.width) : box.h / box.w;
  const pt = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  const d = (p: number[][]) => p.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * 1000).toFixed(1)} ${(y * 1000 * ratio).toFixed(1)}`).join(' ');
  return (
    <div className="space-y-2">
      <div className="relative w-full touch-none overflow-hidden rounded-lg bg-white ring-1 ring-slate-300" style={{ aspectRatio: `${1 / ratio}` }}>
        {bgUrl && <img src={bgUrl} alt="" className="absolute inset-0 size-full" />}
        <svg ref={ref} viewBox={`0 0 1000 ${1000 * ratio}`} className="absolute inset-0 size-full cursor-crosshair" aria-label="Draw the writing path"
          onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); setCur([pt(e)]); }}
          onPointerMove={(e) => { if (!cur) return; const p = pt(e); const l = cur[cur.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.006) setCur([...cur, p]); }}
          onPointerUp={() => { if (cur && cur.length > 1 && value.length < 40) onChange([...value, cur.slice(0, 500)]); setCur(null); }}>
          {[...value, ...(cur ? [cur] : [])].map((p, i) => <g key={i}>
            <path d={d(p)} fill="none" stroke="#2563eb" strokeWidth={10} strokeLinecap="round" strokeLinejoin="round" opacity={0.75} />
            <circle cx={p[0][0] * 1000} cy={p[0][1] * 1000 * ratio} r={9} fill="#16a34a" /></g>)}
        </svg>
      </div>
      <div className="flex items-center gap-2 text-xs text-slate-600"><span className="flex-1">Draw each line the way the pen should go — the green dot shows where to start. {value.length} line{value.length === 1 ? '' : 's'}.</span>
        <Button type="button" size="sm" variant="ghost" disabled={!value.length} onClick={() => onChange(value.slice(0, -1))}>↶ Undo</Button>
        <Button type="button" size="sm" variant="ghost" disabled={!value.length} onClick={() => onChange([])}>Clear</Button></div>
    </div>
  );
}

type SavedWork = { id: string; hotspotId: string; page: number; kind: string; verdict: 'OK' | 'REDO' | null; stars: number | null; comment: string; hasImage: boolean; createdAt: string; tries: number; result?: GameResult | null };
const buttonLabel = (h: Hotspot) => h.data?.label || (h.kind === 'VIDEO' ? '▶ Play video' : h.kind === 'AUDIO' ? '🔊 Play sound' : h.kind === 'GOTO' ? `➜ Go to page ${h.data?.toPage ?? ''}` : '🔗 Open link');

/**
 * Edit mode: an element can be moved (drag it) and made bigger or smaller (drag a corner or side handle).
 * A click without moving opens the element's settings.
 */
function EditFrame({ h, layer, componentId, onOpen }: { h: Hotspot; layer: React.RefObject<HTMLDivElement | null>; componentId: string; onOpen: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  const [r, setR] = useState({ x: h.x, y: h.y, w: h.w, h: h.h });
  const drag = useRef<{ mode: string; px: number; py: number; start: typeof r; moved: boolean } | null>(null);
  const shown = drag.current ? r : { x: h.x, y: h.y, w: h.w, h: h.h };
  const down = (mode: string) => (e: React.PointerEvent) => {
    e.stopPropagation(); e.preventDefault(); (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const b = layer.current!.getBoundingClientRect();
    drag.current = { mode, px: (e.clientX - b.left) / b.width, py: (e.clientY - b.top) / b.height, start: { x: h.x, y: h.y, w: h.w, h: h.h }, moved: false }; setR(drag.current.start);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    const b = layer.current!.getBoundingClientRect(); const dx = (e.clientX - b.left) / b.width - d.px; const dy = (e.clientY - b.top) / b.height - d.py;
    if (Math.abs(dx) + Math.abs(dy) > 0.004) d.moved = true;
    const s0 = d.start; let { x, y, w, h: hh } = s0; const min = 0.02;
    if (d.mode === 'move') { x = Math.min(1 - w, Math.max(0, s0.x + dx)); y = Math.min(1 - hh, Math.max(0, s0.y + dy)); }
    else {
      if (d.mode.includes('e')) w = Math.min(1 - s0.x, Math.max(min, s0.w + dx));
      if (d.mode.includes('s')) hh = Math.min(1 - s0.y, Math.max(min, s0.h + dy));
      if (d.mode.includes('w')) { const nx = Math.min(s0.x + s0.w - min, Math.max(0, s0.x + dx)); w = s0.w + (s0.x - nx); x = nx; }
      if (d.mode.includes('n')) { const ny = Math.min(s0.y + s0.h - min, Math.max(0, s0.y + dy)); hh = s0.h + (s0.y - ny); y = ny; }
    }
    setR({ x, y, w, h: hh });
  };
  const up = async () => {
    const d = drag.current; drag.current = null; if (!d) return;
    if (!d.moved) { if (d.mode === 'move') onOpen(); return; }
    const round = (v: number) => Math.round(v * 10000) / 10000;
    const next = { x: round(r.x), y: round(r.y), w: round(r.w), h: round(r.h) };
    qc.setQueryData(['hotspots', componentId], (old: Hotspot[] | undefined) => old?.map((o) => (o.id === h.id ? { ...o, ...next } : o)));
    try { await api.patch(`/reader/hotspots/${h.id}`, next); } catch (e: any) { toast(e.message, 'err'); }
    qc.invalidateQueries({ queryKey: ['hotspots', componentId] });
  };
  const handle = (mode: string, cls: string) => <span onPointerDown={down(mode)} onPointerMove={move} onPointerUp={up} className={cn('absolute size-3 rounded-sm border border-white bg-sky-600 shadow', cls)} style={{ cursor: `${mode}-resize` }} />;
  return (
    <div className="absolute rounded-lg border-2 border-sky-600 bg-sky-400/20" style={{ left: `${shown.x * 100}%`, top: `${shown.y * 100}%`, width: `${shown.w * 100}%`, height: `${shown.h * 100}%`, touchAction: 'none' }}>
      <div onPointerDown={down('move')} onPointerMove={move} onPointerUp={up} className="absolute inset-0 cursor-move" title="Drag to move · click to edit" aria-label={`Move or edit: ${h.title || KINDS[h.kind].label}`} role="button" />
      <span className="pointer-events-none absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-white text-sm shadow">{KINDS[h.kind].icon}</span>
      {h.data?.everyPage && <span className="pointer-events-none absolute -left-2 -top-2 rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-amber-950 shadow" title="Master element: on every page">📌 every page</span>}
      {h.data?.button && <span className="pointer-events-none absolute left-1 top-1 rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-bold text-white">{buttonLabel(h)}</span>}
      {handle('nw', '-left-1.5 -top-1.5')}{handle('ne', '-right-1.5 -top-1.5')}{handle('sw', '-bottom-1.5 -left-1.5')}{handle('se', '-bottom-1.5 -right-1.5')}
      {handle('n', '-top-1.5 left-1/2 -translate-x-1/2')}{handle('s', '-bottom-1.5 left-1/2 -translate-x-1/2')}{handle('w', '-left-1.5 top-1/2 -translate-y-1/2')}{handle('e', '-right-1.5 top-1/2 -translate-y-1/2')}
    </div>
  );
}

/**
 * A pop-up is drawn on top of everything, but in React it still sits inside the book page, so its pointer and touch
 * events would also reach the page (swiping, page turning, zooming), which then takes over the pointer and drawing stops.
 */
const stop = (e: React.SyntheticEvent) => e.stopPropagation();
const KEEP_EVENTS = { onPointerDown: stop, onPointerMove: stop, onPointerUp: stop, onMouseDown: stop, onMouseMove: stop, onMouseUp: stop, onTouchStart: stop, onTouchMove: stop, onTouchEnd: stop, onClick: stop, onWheel: stop, onKeyDown: stop };

/** A video played over the book: centred on the book and as big as it, the page behind it dimmed. */
function VideoStage({ h, rect, onClose }: { h: Hotspot; rect: DOMRect | null; onClose: () => void }) {
  const file = useMedia(h.assetId);
  const embed = !h.assetId ? embedUrl(h.url) : null; const player = useRef<HTMLDivElement>(null);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.fullscreenElement?.contains(player.current)) onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  // the book's place on screen, kept inside the window and never too small to watch
  const vw = window.innerWidth; const vh = window.innerHeight; const m = 12;
  let w = Math.min(vw - 2 * m, Math.max(rect?.width ?? vw * 0.85, Math.min(560, vw - 2 * m)));
  let hh = Math.min(vh - 2 * m, Math.max(rect?.height ?? vh * 0.8, Math.min(340, vh - 2 * m)));
  if (!rect) { w = Math.min(w, vw * 0.9); hh = Math.min(hh, vh * 0.85); }
  const cx = rect ? rect.left + rect.width / 2 : vw / 2; const cy = rect ? rect.top + rect.height / 2 : vh / 2;
  const left = Math.min(vw - m - w, Math.max(m, cx - w / 2)); const top = Math.min(vh - m - hh, Math.max(m, cy - hh / 2));
  return createPortal(
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={h.title || 'Video'} {...KEEP_EVENTS}>
      <div className="kg-fade-in absolute inset-0 bg-slate-950/85 backdrop-blur-md" onClick={onClose} />
      <div className="kg-pop-in absolute flex flex-col overflow-hidden rounded-xl bg-black shadow-[0_20px_80px_rgba(0,0,0,.7)] ring-1 ring-white/15" style={{ left, top, width: w, height: hh }}>
        <div className="flex items-center justify-between gap-2 bg-black/70 px-3 py-1.5 text-sm text-white">
          <span className="truncate font-semibold">🎬 {h.title || 'Video'}</span>
          <span className="flex-1" />
          <button onClick={() => { const v = player.current; if (!v) return; if (document.fullscreenElement === v) void document.exitFullscreen().catch(() => undefined); else void v.requestFullscreen?.().catch(() => undefined); }}
            aria-label="Full screen" title="Full screen" className="focus-ring rounded-full bg-white/15 px-2.5 py-0.5 text-sm hover:bg-white/30">⛶ Full screen</button>
          <button onClick={onClose} aria-label="Close" className="focus-ring rounded-full bg-white/15 px-2.5 py-0.5 text-base hover:bg-white/30">✕</button>
        </div>
        <div ref={player} className="relative min-h-0 flex-1 bg-black">
          {h.assetId ? (file ? <video src={file} controls autoPlay playsInline controlsList="nodownload" onContextMenu={(e) => e.preventDefault()} className="absolute inset-0 size-full bg-black object-contain" /> : <p className="p-6 text-white/70">Loading…</p>)
            : embed ? <iframe src={`${embed}${embed.includes('?') ? '&' : '?'}autoplay=1`} title={h.title || 'Video'} className="absolute inset-0 size-full" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
              : <a href={h.url!} target="_blank" rel="noopener noreferrer" className="m-6 inline-block text-sky-300 underline">Open the video</a>}
        </div>
        {h.body && <p className="max-h-24 overflow-y-auto bg-black/70 px-3 py-2 text-sm text-white/90">{h.body}</p>}
      </div>
    </div>, popupRoot() ?? document.body);
}

function HotspotView({ h, kid, onClose }: { h: Hotspot; kid: boolean; onClose: () => void; page?: HTMLCanvasElement | null }) {
  const embed = h.kind === 'VIDEO' && !h.assetId ? embedUrl(h.url) : null;
  const file = useMedia(h.assetId);
  return (
    <Dialog open onOpenChange={onClose} wide={h.kind === 'VIDEO' || h.kind === 'IMAGE'} title={`${KINDS[h.kind].icon} ${h.title || KINDS[h.kind].label}`}>
      {h.kind === 'IMAGE' && (file ? <img src={file} alt={h.title || 'Picture'} className="mx-auto max-h-[70vh] rounded-xl object-contain" /> : <p className="text-slate-500">Loading…</p>)}
      {(h.kind === 'IMAGE' || (h.kind === 'VIDEO' && h.assetId)) && h.body && <p className={cn('mt-3 whitespace-pre-wrap text-slate-700', kid && 'text-lg')}>{h.body}</p>}
      {h.kind === 'NOTE' && <div className="flex items-start gap-3"><p className={cn('flex-1 whitespace-pre-wrap leading-relaxed text-slate-800', kid && 'text-xl')}>{h.body}</p>
        <button onClick={() => speak(h.body)} aria-label="Read aloud" className="rounded-xl bg-amber-100 p-2 text-2xl">🔊</button></div>}
      {h.kind === 'VIDEO' && h.assetId && (file ? <video src={file} controls autoPlay playsInline controlsList="nodownload" onContextMenu={(e) => e.preventDefault()} className="aspect-video w-full rounded-xl bg-black" /> : <p className="text-slate-500">Loading…</p>)}
      {h.kind === 'VIDEO' && !h.assetId && (embed ? <div className="aspect-video overflow-hidden rounded-xl bg-black"><iframe src={embed} title={h.title || 'Video'} className="size-full" allow="encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen /></div>
        : <a href={h.url!} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">Open the video</a>)}
      {h.kind === 'LINK' && <>{h.body && <p className="mb-3 text-slate-700">{h.body}</p>}<a href={h.url!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 font-medium text-white"><ExternalLink className="size-4" />Open</a></>}
      {h.kind === 'GAME' && <>{h.body && <p className="mb-3 text-slate-700">{h.body}</p>}{h.gameId ? <Link href={kid ? `/learn/games/${h.gameId}` : `/teacher/games/${h.gameId}`} className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-6 py-3 text-xl font-bold text-white">🎮 Play {h.gameTitle ?? ''}</Link> : <p className="text-slate-600">This game is no longer available.</p>}</>}
    </Dialog>
  );
}

function HotspotForm({ componentId, value, games, page, teacher, onClose }: { componentId: string; value: Partial<Hotspot>; games: { id: string; title: string }[]; page?: HTMLCanvasElement | null; teacher?: boolean; onClose: () => void }) {
  const [f, setF] = useState<any>({ ...value, kind: teacher && !value.id && value.kind === 'NOTE' ? 'READ' : value.kind, url: value.url ?? '', gameId: value.gameId ?? '', assetId: value.assetId ?? null, inline: !!value.inline, fileName: value.fileName ?? '', button: !!value.data?.button, label: value.data?.label ?? '', toPage: value.data?.toPage ?? '', everyPage: !!value.data?.everyPage });
  // teachers: the classes / sections this is for (only theirs)
  const myClasses = useQuery({ queryKey: ['classes', 'mine'], queryFn: () => api.get<any[]>('/classes?mine=true'), enabled: !!teacher });
  const [classIds, setClassIds] = useState<string[]>(value.classIds ?? []);
  useEffect(() => { if (teacher && !value.id && !classIds.length && myClasses.data?.length === 1) setClassIds([myClasses.data[0].id]); }, [myClasses.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [paths, setPaths] = useState<number[][][]>(value.data?.paths ?? []);
  const [trace, setTrace] = useState<'PRINTED' | 'TEXT' | 'PATH'>(value.data?.paths?.length ? 'PATH' : value.body?.trim() ? 'TEXT' : 'PRINTED');
  const [up, setUp] = useState<string | null>(null); const fileIn = useRef<HTMLInputElement>(null);
  // page games: the puzzle's shape and size; the cards of a matching or memory game
  const [shape, setShape] = useState<PuzzleShape>(value.data?.shape ?? 'JIGSAW'); const [level, setLevel] = useState(value.data?.level ?? 2); const [hint, setHint] = useState(value.data?.hint !== false);
  const [pairs, setPairs] = useState<GamePair[]>(value.data?.pairs?.length ? value.data.pairs.map((p) => ({ a: p.a, b: p.b ?? {} })) : [{ a: {}, b: {} }, { a: {}, b: {} }, { a: {}, b: {} }]);
  const [extras, setExtras] = useState((value.data?.extras ?? []).join(', '));
  const [crop] = useState(() => { if (!page || value.x === undefined) return null; const c = cropPage(page, value as Box); return { url: c.toDataURL('image/jpeg', 0.85), ratio: c.height / c.width }; });
  const media = ['VIDEO', 'AUDIO', 'IMAGE'].includes(f.kind);
  const accept = f.kind === 'VIDEO' ? 'video/mp4,video/webm' : f.kind === 'AUDIO' ? 'audio/mpeg,audio/mp4,.mp3,.m4a' : 'image/png,image/jpeg,image/gif,image/webp';
  const sendFile = async (file: File) => {
    setErr(null); setUp('0%');
    try {
      const id = await uploadBig(file, (p) => setUp(`${p.pct}%`));
      const r = await api.post<any>(`/publishing/components/${componentId}/page-media-from-upload`, { uploadId: id });
      const kind = r.kind === 'VIDEO' ? 'VIDEO' : r.kind === 'AUDIO' ? 'AUDIO' : 'IMAGE';
      setF((x: any) => ({ ...x, kind, assetId: r.assetId, fileName: r.name, url: '' }));
    } catch (e) { setErr(e); } finally { setUp(null); }
  };
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null); const qc = useQueryClient(); const toast = useToast();
  const done = (m: string) => { qc.invalidateQueries({ queryKey: ['hotspots', componentId] }); toast(m); onClose(); };
  const save = async () => {
    setBusy(true); setErr(null);
    const own = media && f.assetId && !teacher;
    if (teacher && !classIds.length) { setBusy(false); setErr(new Error('Choose at least one class.')); return; }
    const body: any = { page: f.page, x: f.x, y: f.y, w: f.w, h: f.h, kind: f.kind, title: f.title, body: f.body, url: (f.kind === 'VIDEO' && !own) || f.kind === 'LINK' ? f.url : null,
      gameId: f.kind === 'GAME' ? f.gameId || null : null, assetId: own ? f.assetId : null, inline: (f.kind === 'VIDEO' || f.kind === 'IMAGE') && !!f.inline && !(f.kind === 'VIDEO' && f.button),
      data: f.kind === 'GOTO' ? { toPage: Number(f.toPage), ...(f.button ? { button: true, label: f.label.trim() } : {}) } : f.kind === 'TRACE' && trace === 'PATH' ? { paths } : ['VIDEO', 'AUDIO', 'LINK'].includes(f.kind) && f.button ? { button: true, label: f.label.trim() } : {} };
    if (f.everyPage && !PAGE_WORK.includes(f.kind)) body.data = { ...body.data, everyPage: true };
    if (f.kind === 'TRACE' && trace === 'PRINTED') body.body = '';
    if (teacher) body.classIds = classIds;
    if (f.kind === 'TRACE' && trace === 'PATH' && !paths.length) { setBusy(false); setErr(new Error('Draw the writing path first.')); return; }
    if (f.kind === 'PUZZLE') body.data = { shape, level, hint };
    if (f.kind === 'MATCH' || f.kind === 'MEMORY') {
      const card = (c?: GameCard) => { const t = c?.t?.trim(); return t || c?.p ? { ...(t ? { t } : {}), ...(c?.p ? { p: c.p } : {}) } : undefined; };
      const list = pairs.map((p) => ({ a: card(p.a), b: card(p.b) })).filter((p) => p.a && (p.b || f.kind === 'MEMORY')).map((p) => (p.b ? p : { a: p.a }));
      if (list.length < 2) { setBusy(false); setErr(new Error(f.kind === 'MATCH' ? 'Write at least 2 pairs: a left card and its right answer.' : 'Add at least 2 cards.')); return; }
      body.data = { pairs: list, ...(f.kind === 'MATCH' ? { extras: extras.split(',').map((x: string) => x.trim()).filter(Boolean).slice(0, 6) } : {}) };
      body.body = '';
    }
    try { f.id ? await api.patch(`/reader/hotspots/${f.id}`, body) : await api.post(`/reader/components/${componentId}/hotspots`, body); done(teacher ? 'Saved — only the chosen classes see it' : 'Hotspot saved'); }
    catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={onClose} wide={GAME_KINDS.includes(f.kind)} title={f.id ? 'Edit element' : 'New element on the page'} description={teacher ? `Page ${f.page}. Only the students of the classes you choose see this — not other classes or schools.` : `Page ${f.page}. Readers tap this area of the page, or see it on the page.`}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {teacher && <fieldset className="rounded-xl border-2 border-violet-200 bg-violet-50 p-3">
          <legend className="px-1 text-sm font-semibold text-violet-900">👩‍🏫 For which classes?</legend>
          {myClasses.isLoading ? <p className="text-sm text-slate-500">Loading your classes…</p> : !myClasses.data?.length ? <p className="text-sm text-slate-600">You have no classes yet — ask your school admin to add you to a class.</p> : <>
            <div className="flex flex-wrap gap-2">{myClasses.data.map((c) => { const on = classIds.includes(c.id); return (
              <button key={c.id} type="button" aria-pressed={on} onClick={() => setClassIds(on ? classIds.filter((x) => x !== c.id) : [...classIds, c.id])}
                className={cn('rounded-full border-2 px-3 py-1 text-sm font-medium', on ? 'border-violet-600 bg-violet-600 text-white' : 'border-violet-200 bg-white text-violet-900 hover:bg-violet-100')}>{on ? '✓ ' : ''}{c.name}{c.section ? ` ${c.section}` : ''}</button>); })}</div>
            {myClasses.data.length > 1 && <button type="button" className="mt-2 text-xs font-medium text-violet-700 underline" onClick={() => setClassIds(classIds.length === myClasses.data!.length ? [] : myClasses.data!.map((c) => c.id))}>{classIds.length === myClasses.data.length ? 'Clear all' : 'Choose all my classes'}</button>}</>}
        </fieldset>}
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="What happens">{(teacher ? TEACHER_KINDS : Object.keys(KINDS) as Kind[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={f.kind === k} onClick={() => setF({ ...f, kind: k, button: k === 'GOTO' && !f.id ? true : f.button })}
            className={cn('rounded-lg border px-3 py-1.5 text-sm', f.kind === k ? 'border-brand-600 bg-brand-50 font-medium text-brand-800' : 'border-slate-200 hover:bg-slate-50')}>{KINDS[k].icon} {KINDS[k].label}</button>))}</div>
        <Field label={f.kind === 'MATCH' ? 'Question children see' : GAME_KINDS.includes(f.kind) ? 'Title children see (optional)' : 'Title (optional)'}><Input maxLength={120} value={f.title}
          placeholder={f.kind === 'MATCH' ? 'e.g. Match each animal to its baby' : f.kind === 'PUZZLE' ? 'e.g. Put the farm picture back together' : f.kind === 'MEMORY' ? 'e.g. Find the animal pairs' : undefined} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        {f.kind === 'PUZZLE' && <div className="space-y-3">
          <p className="rounded-lg bg-sky-50 p-2 text-xs text-sky-900">The part of the page inside the box you drew becomes the puzzle. Move or resize the box on the page to change the picture.</p>
          <div><p className="mb-1.5 text-sm font-medium text-slate-700">Shape of the pieces</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Shape of the pieces">{PUZZLE_SHAPES.map((s) => (
              <button key={s.key} type="button" role="radio" aria-checked={shape === s.key} onClick={() => setShape(s.key)} title={s.hint}
                className={cn('rounded-xl border-2 p-1.5 text-center text-xs', shape === s.key ? 'border-brand-600 bg-brand-50 font-semibold text-brand-900' : 'border-slate-200 hover:bg-slate-50')}>
                <PuzzlePreview image={null} ratio={0.75} shape={s.key} level={2} /><span className="mt-1 block">{s.label}</span></button>))}</div></div>
          <div><p className="mb-1.5 text-sm font-medium text-slate-700">How many pieces</p>
            <div className="flex flex-wrap gap-2">{PUZZLE_LEVELS.map((l, i) => (
              <button key={l} type="button" aria-pressed={level === i + 1} onClick={() => setLevel(i + 1)} className={cn('rounded-full border px-3 py-1 text-sm', level === i + 1 ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 hover:bg-slate-50')}>
                {puzzleCount(shape, i + 1)} · {l.toLowerCase()}</button>))}</div></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hint} onChange={(e) => setHint(e.target.checked)} />Show the picture faintly on the board as a help</label>
          <div className="mx-auto max-w-xs"><PuzzlePreview image={crop?.url ?? null} ratio={crop?.ratio ?? 0.75} shape={shape} level={level} /></div>
        </div>}
        {(f.kind === 'MATCH' || f.kind === 'MEMORY') && <div className="space-y-3">
          <p className="rounded-lg bg-sky-50 p-2 text-xs text-sky-900">{f.kind === 'MATCH' ? 'Write the right pairs, one per row. Children see both sides mixed up and join each card on the left to its answer on the right.' : 'Each pair becomes two cards, turned face down and mixed up. Children turn two at a time to find the pairs. Leave “Its pair” empty to use the same card twice.'}
            {' '}The box you drew on the page is where the {KINDS[f.kind as Kind].icon} button sits.</p>
          <PairsEditor kind={f.kind} pairs={pairs} onChange={setPairs} page={page} />
          {f.kind === 'MATCH' && <Field label="Extra wrong answers on the right (optional)" hint="Separate with commas, e.g. Puppy, Kitten. They make it a little harder."><Input maxLength={300} value={extras} onChange={(e) => setExtras(e.target.value)} /></Field>}
        </div>}
        {!PAGE_WORK.includes(f.kind) && <label className={cn('flex items-start gap-2 rounded-lg border p-3 text-sm', f.everyPage ? 'border-amber-400 bg-amber-50' : 'border-slate-200')}>
          <input type="checkbox" className="mt-0.5" checked={!!f.everyPage} onChange={(e) => setF({ ...f, everyPage: e.target.checked })} />
          <span><b>📌 Master element: show on every page</b><span className="block text-xs text-slate-500">It appears in the same place on every page of this part, for example a “Back to contents” button or a menu link. Change or remove it once and it changes everywhere.</span></span>
        </label>}
        {media && !teacher && (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-sm">
            <input ref={fileIn} type="file" accept={accept} className="hidden" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) void sendFile(x); }} />
            {f.assetId ? <div className="flex items-center gap-2">✅ <span className="flex-1 truncate">{f.fileName || 'Your file'}</span>
              <Button type="button" size="sm" variant="ghost" onClick={() => fileIn.current?.click()}>Change</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setF({ ...f, assetId: null, fileName: '' })}>Remove</Button></div>
              : <Button type="button" size="sm" variant="secondary" loading={!!up} onClick={() => fileIn.current?.click()}>{up ? `Uploading ${up}` : f.kind === 'VIDEO' ? '⬆ Upload your video (MP4)' : f.kind === 'AUDIO' ? '⬆ Upload audio (MP3)' : '⬆ Upload a picture'}</Button>}
            <p className="mt-1 text-xs text-slate-500">{f.kind === 'VIDEO' ? 'Or paste a YouTube / Vimeo link below. ' : f.kind === 'AUDIO' ? 'Or type words below and the device reads them aloud. ' : ''}Only readers with this book can open it; it cannot be downloaded.</p>
          </div>)}
        {(f.kind === 'VIDEO' || f.kind === 'IMAGE') && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.inline} onChange={(e) => setF({ ...f, inline: e.target.checked })} />
          Show {f.kind === 'VIDEO' ? 'the video' : 'the picture'} on the page itself (instead of a tappable icon)</label>}
        {f.kind === 'GOTO' && <div className="space-y-2 rounded-lg border border-slate-200 p-3">
          <Field label="Go to page number" hint="The page number printed in the book (as shown in the reader)"><Input type="number" required min={1} max={5000} className="w-32" value={f.toPage} onChange={(e) => setF({ ...f, toPage: e.target.value })} autoFocus /></Field>
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={!!f.button} onChange={(e) => setF({ ...f, button: e.target.checked })} />Show as a button on the page (➜ Go to page {f.toPage || '…'})</label>
          {f.button && <Field label="Button name" hint="What the button says, e.g. Contents, Next lesson, Back to start"><Input maxLength={40} placeholder={`➜ Go to page ${f.toPage || ''}`} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>}
          <p className="text-xs text-slate-500">{f.button ? 'The button fills the area you drew.' : 'Readers tap the area you drew (for example along the bottom of the page) and the book opens at that page.'}</p>
        </div>}
        {['VIDEO', 'AUDIO', 'LINK'].includes(f.kind) && <div className="rounded-lg border border-slate-200 p-3">
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={!!f.button} onChange={(e) => setF({ ...f, button: e.target.checked, inline: e.target.checked ? false : f.inline })} />
            Show as a button on the page ({f.kind === 'VIDEO' ? '▶ Play video' : f.kind === 'AUDIO' ? '🔊 Play sound' : '🔗 Open link'})</label>
          {f.button && <Field label="Button text (optional)" className="mt-2"><Input maxLength={40} placeholder={f.kind === 'VIDEO' ? '▶ Play video' : f.kind === 'AUDIO' ? '🔊 Play sound' : '🔗 Open link'} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>}
          <p className="mt-1 text-xs text-slate-500">One tap {f.kind === 'VIDEO' ? 'plays the video' : f.kind === 'AUDIO' ? 'plays the sound' : 'opens the link'}. The button fills the area you drew.</p>
        </div>}
        {((f.kind === 'VIDEO' && (!f.assetId || teacher)) || f.kind === 'LINK') && <Field label={f.kind === 'VIDEO' ? 'YouTube or Vimeo link' : 'Link (https://…)'}><Input required value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></Field>}
        {f.kind === 'GAME' && <Field label="Game"><Select required value={f.gameId} onChange={(e) => setF({ ...f, gameId: e.target.value })}><option value="">Choose a game…</option>{games.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}</Select></Field>}
        {f.kind === 'TRACE' && <>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="What children trace">{([['PRINTED', '📄 What is printed here', 'The dotted letters or shapes printed in this box'], ['TEXT', '🔤 Letters I type', 'The app shows them dotted on writing lines'], ['PATH', '〰️ A path I draw', 'Draw the way the pen should go, over the page']] as const).map(([k, l, hint]) => (
            <button key={k} type="button" role="radio" aria-checked={trace === k} onClick={() => setTrace(k)} className={cn('rounded-lg border-2 p-2 text-left text-sm', trace === k ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:bg-slate-50')}>
              <b className="block">{l}</b><span className="text-xs text-slate-600">{hint}</span></button>))}</div>
          {trace === 'PATH' && <PathDrawer page={page} box={{ x: f.x, y: f.y, w: f.w, h: f.h }} value={paths} onChange={setPaths} />}
          <p className="rounded-lg bg-sky-50 p-2 text-xs text-sky-900">Children trace with their finger or mouse and get stars; they can send their work to their teacher (Teacher → Book work).</p></>}
        {f.kind === 'READ' && <p className="rounded-lg bg-sky-50 p-2 text-xs text-sky-900">Draw the box around the words to read on the page (or type them below). Children tap 🎤, read aloud, and send the recording to their teacher (Teacher → Book work), who listens, gives stars and answers “well done” or “do it again”.</p>}
        {f.kind === 'DRAW' && <p className="rounded-lg bg-sky-50 p-2 text-xs text-sky-900">Children draw and colour in this part of the page (what is printed here stays as lines), then send it to their teacher (Teacher → Book work).</p>}
        {!(f.kind === 'TRACE' && trace !== 'TEXT') && !GAME_KINDS.includes(f.kind) && <Field label={f.kind === 'TRACE' ? 'Letters to trace' : f.kind === 'DRAW' ? 'What to draw (optional), e.g. Draw your family' : f.kind === 'READ' ? 'Words to read (optional — leave empty to read what is printed in the box)' : f.kind === 'AUDIO' ? (f.assetId ? 'Words (optional)' : 'Words read aloud') : f.kind === 'NOTE' ? 'Note' : f.kind === 'IMAGE' ? 'Caption (optional)' : 'Text (optional)'}><Textarea rows={3} maxLength={4000} required={(f.kind === 'AUDIO' && !f.assetId) || f.kind === 'NOTE' || f.kind === 'TRACE'} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>}
        {err ? <ErrorBox error={err} /> : null}
        <div className="flex gap-2">
          {f.id && <Button type="button" variant="ghost" onClick={async () => { try { await api.del(`/reader/hotspots/${f.id}`); done('Hotspot deleted'); } catch (e) { setErr(e); } }}><Trash2 className="size-4" />Delete</Button>}
          <span className="flex-1" /><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!!up || (f.kind === 'IMAGE' && !f.assetId)}>Save</Button>
        </div>
      </form>
    </Dialog>
  );
}
