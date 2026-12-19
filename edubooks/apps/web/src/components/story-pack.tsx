'use client';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Lock, Play, RotateCcw } from 'lucide-react';
import { api } from '@/lib/api';
import { useBranding } from '@/lib/branding';
import { cn, ErrorBox } from '@/components/ui';
import { AppIntro, StoryCover, StoryVideo, viewHref, type StoryCard } from '@/components/stories';

export const SECTION: Record<string, { label: string; one: string; emoji: string; tone: string }> = {
  STORY: { label: 'Story', one: 'Story part', emoji: '📖', tone: 'bg-amber-50 text-amber-900 ring-amber-200' },
  ACTIVITY: { label: 'Activities', one: 'Activity', emoji: '✏️', tone: 'bg-sky-50 text-sky-900 ring-sky-200' },
  PUZZLE: { label: 'Puzzles', one: 'Puzzle', emoji: '🧩', tone: 'bg-violet-50 text-violet-900 ring-violet-200' },
  GAME: { label: 'Games', one: 'Game', emoji: '🎮', tone: 'bg-emerald-50 text-emerald-900 ring-emerald-200' },
  FLASHCARD: { label: 'Flashcards', one: 'Flashcards', emoji: '🃏', tone: 'bg-rose-50 text-rose-900 ring-rose-200' },
  WORKSHEET: { label: 'Worksheets', one: 'Worksheet', emoji: '📄', tone: 'bg-slate-50 text-slate-800 ring-slate-200' },
  RESOURCE: { label: 'More', one: 'File', emoji: '📎', tone: 'bg-slate-50 text-slate-800 ring-slate-200' },
  HIDDEN: { label: 'Left out', one: 'Left out', emoji: '🚫', tone: 'bg-slate-100 text-slate-500 ring-slate-200' },
};
export const SECTION_ORDER = ['STORY', 'ACTIVITY', 'PUZZLE', 'GAME', 'FLASHCARD', 'WORKSHEET', 'RESOURCE'];

export interface PackItem { id: string; title: string; section: string; page: boolean; assetId: string | null; ext: string | null; done: boolean; audience: string }
export interface PackLevel { n: number; title: string; open: boolean; opensAt: string | null; waitsForPrevious: boolean; total: number; done: number; items: PackItem[] }

const day = (d: string) => new Date(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * A story pack: its levels one under the other. Each open level has "Read the story" (its parts in order, between the
 * platform's own opening and ending screens) and its activities, puzzles, games, flashcards and worksheets as tiles.
 * A level the teacher has not opened yet shows when it opens.
 */
export function StoryPack({ story, kid }: { story: StoryCard; kid: boolean }) {
  const q = useQuery({ queryKey: ['storyPack', story.id], queryFn: () => api.get<{ levels: PackLevel[] }>(`/stories/${story.id}/pack`) });
  const [mode, setMode] = useState<{ read: number } | { item: PackItem } | null>(null);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { top.current?.scrollIntoView({ block: 'nearest' }); }, [mode]);
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <div className="grid h-72 place-items-center rounded-2xl bg-slate-900 text-white/70">Loading…</div>;
  const levels = q.data.levels;
  if (mode && 'read' in mode) {
    const lv = levels.find((l) => l.n === mode.read);
    if (lv) return <div ref={top}><LevelReader story={story} level={lv} kid={kid} onBack={() => setMode(null)} onOpen={(item) => setMode({ item })} /></div>;
  }
  if (mode && 'item' in mode) return <div ref={top}><ItemScreen story={story} item={mode.item} kid={kid} onBack={() => setMode(null)} /></div>;
  const total = levels.reduce((n, l) => n + l.total, 0); const done = levels.reduce((n, l) => n + l.done, 0);
  return (
    <div ref={top} className="space-y-4">
      {kid && total > 0 && <div className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
        <span className="text-2xl">⭐</span>
        <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-amber-400" style={{ width: `${Math.round((done / total) * 100)}%` }} /></div>
        <span className="text-sm font-bold text-slate-700">{done} of {total} done</span>
      </div>}
      {levels.map((l) => <LevelCard key={l.n} level={l} kid={kid} onRead={() => setMode({ read: l.n })} onOpen={(item) => setMode({ item })} />)}
    </div>
  );
}

function LevelCard({ level: l, kid, onRead, onOpen }: { level: PackLevel; kid: boolean; onRead: () => void; onOpen: (i: PackItem) => void }) {
  const parts = l.items.filter((i) => i.section === 'STORY');
  const read = parts.length > 0 && parts.every((p) => p.done);
  const sections = SECTION_ORDER.filter((s) => s !== 'STORY' && l.items.some((i) => i.section === s));
  const complete = l.total > 0 && l.done >= l.total;
  return (
    <section className={cn('overflow-hidden rounded-2xl bg-white shadow-sm ring-1', l.open ? 'ring-slate-200' : 'ring-slate-200/70')}>
      <header className={cn('flex flex-wrap items-center gap-3 px-4 py-3', l.open ? 'bg-gradient-to-r from-brand-600 to-brand-500 text-white' : 'bg-slate-100 text-slate-500')}>
        <span className={cn('grid size-10 shrink-0 place-items-center rounded-full text-lg font-black', l.open ? 'bg-white text-brand-700' : 'bg-white text-slate-400')}>{l.open ? l.n : <Lock className="size-5" />}</span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide opacity-80">Level {l.n}</p>
          <h2 className={cn('truncate font-black', kid ? 'text-2xl' : 'text-xl')}>{l.title}</h2>
        </div>
        {l.open ? (complete ? <span className="rounded-full bg-white/20 px-3 py-1 text-sm font-bold">⭐ All done</span>
          : l.total > 0 && <span className="rounded-full bg-white/20 px-3 py-1 text-sm font-semibold">{l.done} of {l.total} done</span>)
          : <span className="rounded-full bg-white px-3 py-1 text-sm font-semibold text-slate-600">
            {l.opensAt ? `🔒 Opens ${day(l.opensAt)}` : l.waitsForPrevious ? `🔒 Finish level ${l.n - 1} first` : '🔒 Not open yet'}</span>}
      </header>
      <div className={cn('space-y-4 p-4', !l.open && 'pointer-events-none select-none opacity-60')}>
        {parts.length > 0 && (
          <button onClick={onRead} disabled={!l.open} className={cn('focus-ring flex w-full items-center gap-4 rounded-2xl p-4 text-left ring-1', read ? 'bg-emerald-50 ring-emerald-200' : 'bg-amber-50 ring-amber-200 hover:bg-amber-100')}>
            <span className={cn('grid size-14 shrink-0 place-items-center rounded-full text-white shadow', read ? 'bg-emerald-500' : 'bg-amber-500')}>{read ? <Check className="size-7" /> : <Play className="ml-1 size-7" />}</span>
            <span className="min-w-0 flex-1"><span className={cn('block font-black text-slate-900', kid ? 'text-2xl' : 'text-lg')}>{read ? 'Read the story again' : 'Read the story'}</span>
              <span className="text-sm text-slate-600">📖 {parts.length} {parts.length === 1 ? 'part' : 'parts'}{parts.some((p) => p.done) && !read ? ` · ${parts.filter((p) => p.done).length} read` : ''}</span></span>
            <ChevronRight className="size-6 text-slate-400" />
          </button>)}
        {sections.map((sec) => { const m = SECTION[sec]; const list = l.items.filter((i) => i.section === sec); return (
          <div key={sec}>
            <h3 className={cn('mb-2 font-bold text-slate-700', kid && 'text-lg')}>{m.emoji} {m.label}</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {list.map((i) => (
                <button key={i.id} disabled={!l.open} onClick={() => onOpen(i)} className={cn('focus-ring relative flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl p-3 text-center ring-1 hover:brightness-95', m.tone)}>
                  {i.done && <span className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-emerald-500 text-white"><Check className="size-3.5" /></span>}
                  <span className="text-2xl" aria-hidden>{m.emoji}</span>
                  <span className={cn('line-clamp-2 font-semibold', kid ? 'text-base' : 'text-sm')}>{i.title}</span>
                  {i.audience === 'TEACHER' && <span className="text-[11px] font-medium text-amber-700">Teachers only</span>}
                </button>))}
            </div>
          </div>); })}
        {!l.items.length && <p className="text-sm text-slate-500">Nothing in this level yet.</p>}
      </div>
    </section>
  );
}

/** Marks an item done once it has been shown (students; for others it does nothing). */
function useDone(story: StoryCard, item: PackItem | null) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!item || item.done) return;
    const t = setTimeout(() => api.post(`/story-resources/${item.id}/done`, {}).then(() => {
      qc.invalidateQueries({ queryKey: ['storyPack', story.id] }); qc.invalidateQueries({ queryKey: ['story', story.id] }); qc.invalidateQueries({ queryKey: ['studentStories'] });
    }).catch(() => undefined), 3000);
    return () => clearTimeout(t);
  }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** One item of the pack (a page in the Flash player, an HTML game, a video or a document), in the pack's own frame. */
function ItemFrame({ item, title, tall = true }: { item: PackItem; title: string; tall?: boolean }) {
  const q = useQuery({ queryKey: ['packOpen', item.id], queryFn: () => api.get<{ url?: string; assetId?: string }>(`/story-resources/${item.id}/open`), enabled: item.page, staleTime: 3 * 3600_000 });
  const h = tall ? 'h-[68vh] min-h-[420px]' : 'h-[60vh] min-h-[380px]';
  if (!item.page && item.assetId && ['mp4', 'webm', 'm4v'].includes((item.ext ?? '').toLowerCase())) return <StoryVideo assetId={item.assetId} onProgress={() => undefined} />;
  if (!item.page && item.assetId) return <iframe src={viewHref({ assetId: item.assetId, title, ext: item.ext ?? '' }, true)} title={title} allow="fullscreen; autoplay" allowFullScreen className={cn('block w-full border-0 bg-white', h)} />;
  if (q.error) return <div className="p-4"><ErrorBox error={q.error} /></div>;
  if (!q.data?.url) return <div className={cn('grid place-items-center text-white/70', h)}>Loading…</div>;
  return <iframe key={item.id} src={q.data.url} title={title} allow="fullscreen; autoplay" allowFullScreen className={cn('block w-full border-0 bg-black', h)} />;
}

function ItemScreen({ story, item, kid, onBack }: { story: StoryCard; item: PackItem; kid: boolean; onBack: () => void }) {
  useDone(story, item);
  const m = SECTION[item.section] ?? SECTION.RESOURCE;
  return (
    <div className="overflow-hidden rounded-2xl bg-slate-900 shadow-lg">
      <div className="flex items-center gap-3 bg-slate-800 px-3 py-2 text-white">
        <button onClick={onBack} className={cn('focus-ring inline-flex items-center gap-1 rounded-xl bg-white/10 font-bold hover:bg-white/20', kid ? 'px-5 py-3 text-lg' : 'px-4 py-2')}><ArrowLeft className="size-5" />Back to the pack</button>
        <p className="min-w-0 flex-1 truncate font-semibold">{m.emoji} {item.title}</p>
      </div>
      <ItemFrame item={item} title={`${story.title} — ${item.title}`} />
    </div>
  );
}

/**
 * Reading one level's story: the platform's opening screen (the publisher's logo), the story's parts in order, and the
 * platform's ending screen — never the logo / start / end files that came in the zip.
 */
function LevelReader({ story, level, kid, onBack, onOpen }: { story: StoryCard; level: PackLevel; kid: boolean; onBack: () => void; onOpen: (i: PackItem) => void }) {
  const parts = level.items.filter((i) => i.section === 'STORY');
  const n = parts.length + 2; const [at, setAt] = useState(0);
  const part = at > 0 && at <= parts.length ? parts[at - 1] : null;
  useDone(story, part);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.target as HTMLElement)?.closest('input,select,textarea')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') setAt((a) => Math.min(n - 1, a + 1)); if (e.key === 'ArrowLeft' || e.key === 'PageUp') setAt((a) => Math.max(0, a - 1)); };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [n]);
  const btn = cn('focus-ring inline-flex items-center gap-1 rounded-xl font-bold disabled:opacity-40', kid ? 'px-5 py-3 text-lg' : 'px-4 py-2');
  const label = (k: number) => (k === 0 ? 'Start' : k === n - 1 ? 'The end' : parts[k - 1].title);
  const next = level.items.filter((i) => i.section !== 'STORY');
  return (
    <div className="overflow-hidden rounded-2xl bg-slate-900 shadow-lg">
      <div className="flex items-center gap-3 bg-slate-800 px-3 py-2 text-white">
        <button onClick={onBack} className="focus-ring inline-flex items-center gap-1 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold hover:bg-white/20"><ArrowLeft className="size-4" />The pack</button>
        <p className="min-w-0 flex-1 truncate text-sm text-white/80">Level {level.n} · {level.title}</p>
      </div>
      {at === 0 ? <AppIntro story={story} kid={kid} onStart={() => setAt(1)} />
        : at === n - 1 ? <PackEnd story={story} level={level} kid={kid} more={next} onAgain={() => setAt(0)} onBack={onBack} onOpen={onOpen} />
        : <ItemFrame item={part!} title={`${story.title} — ${part!.title}`} />}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-800 px-3 py-2 text-white">
        <button className={cn(btn, 'bg-white/10 hover:bg-white/20')} disabled={at === 0} onClick={() => setAt(at - 1)}><ChevronLeft className="size-5" />Back</button>
        <label className="flex items-center gap-2 text-sm">
          <span className="sr-only">Page</span>
          <select value={at} onChange={(e) => setAt(Number(e.target.value))} className="max-w-[60vw] rounded-lg border-0 bg-white/10 px-3 py-2 font-semibold text-white [&>option]:text-slate-900">
            {Array.from({ length: n }, (_, k) => <option key={k} value={k}>{label(k)}</option>)}
          </select>
          <span className="whitespace-nowrap text-white/70">{at + 1} of {n}</span>
        </label>
        <button className={cn(btn, 'bg-amber-400 text-slate-900 hover:bg-amber-300')} disabled={at >= n - 1} onClick={() => setAt(at + 1)}>Next<ChevronRight className="size-5" /></button>
      </div>
    </div>
  );
}

/** The ending screen of a level's story: the publisher's logo, stars, and what to do next in the level. */
function PackEnd({ story, level, kid, more, onAgain, onBack, onOpen }: { story: StoryCard; level: PackLevel; kid: boolean; more: PackItem[]; onAgain: () => void; onBack: () => void; onOpen: (i: PackItem) => void }) {
  const b = useBranding();
  return (
    <div className="relative flex h-[68vh] min-h-[420px] w-full flex-col items-center justify-center gap-5 overflow-auto p-6 text-center"
      style={{ background: `radial-gradient(circle at 50% 35%, ${b.primaryColor}, #0f172a 75%)` }}>
      <p className="text-5xl" aria-hidden>⭐ ⭐ ⭐</p>
      <p className={cn('font-black text-white', kid ? 'text-5xl' : 'text-4xl')}>Well done!</p>
      <div className="flex items-center gap-3 text-left text-white/90">
        <StoryCover s={story} className="size-14 shrink-0 rounded-xl text-2xl ring-2 ring-white/30" />
        <p>You read <b>{story.title}</b><br /><span className="text-white/70">Level {level.n} · {level.title}</span></p>
      </div>
      {more.length > 0 && <div className="flex max-w-xl flex-wrap justify-center gap-2">
        {more.slice(0, 6).map((i) => <button key={i.id} onClick={() => onOpen(i)} className="focus-ring rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold text-white hover:bg-white/25">{SECTION[i.section]?.emoji} {i.title}</button>)}
      </div>}
      <div className="flex flex-wrap justify-center gap-2">
        <button onClick={onAgain} className="focus-ring inline-flex items-center gap-2 rounded-2xl bg-white/15 px-5 py-3 font-bold text-white hover:bg-white/25"><RotateCcw className="size-5" />Read again</button>
        <button onClick={onBack} className="focus-ring inline-flex items-center gap-2 rounded-2xl bg-amber-400 px-6 py-3 font-black text-slate-900 hover:bg-amber-300">Back to the pack<ChevronRight className="size-5" /></button>
      </div>
      <div className="mt-2 rounded-2xl bg-white px-5 py-3 shadow-xl">
        {b.logoUrl ? <img src={b.logoUrl} alt={b.name} className="mx-auto max-h-14 max-w-[260px] object-contain" /> : <span className="text-lg font-black text-slate-900">{b.name}</span>}
      </div>
    </div>
  );
}
