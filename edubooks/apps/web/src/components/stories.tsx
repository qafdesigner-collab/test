'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, Boxes, ChevronLeft, ChevronRight, Clapperboard, FileText, Gamepad2, Headphones, Image as ImageIcon, Lock, Presentation, Sparkles } from 'lucide-react';
import { api } from '@/lib/api';
import { useBranding } from '@/lib/branding';
import { cn, ErrorBox, PageLoader } from '@/components/ui';
import { StoryPack } from '@/components/story-pack';

export const LANGUAGES = ['English', 'Arabic', 'French', 'Urdu', 'Hindi', 'Spanish', 'German', 'Chinese'];
export const EMOJIS = ['📖', '🦁', '🐫', '🐄', '🦆', '🐢', '🐘', '🦒', '🐑', '🐐', '🐴', '🐔', '🐰', '🐻', '🦊', '🐼', '🐳', '🦋', '🌳', '🌙', '⭐', '🚀', '🏰', '🌈'];
export const COLORS = ['#fef3c7', '#dbeafe', '#dcfce7', '#fce7f3', '#e0e7ff', '#ffedd5', '#ccfbf1', '#f3e8ff'];

export interface StoryCard {
  id: string; title: string; summary?: string; language?: string; level?: string; tags?: string[]; emoji: string; color: string; coverUrl?: string | null;
  minutes?: number | null; published?: boolean; resources?: number; mainExt?: string | null;
}

/** The story's cover: its picture, or its emoji on its colour. */
export function StoryCover({ s, className, big }: { s: Pick<StoryCard, 'emoji' | 'color' | 'coverUrl' | 'title'>; className?: string; big?: boolean }) {
  // a size given in className (e.g. text-2xl for small covers) wins over the default emoji size
  const size = /(^|\s)text-(xs|sm|base|lg|[2-9]?xl)/.test(className ?? '') ? '' : big ? 'text-7xl' : 'text-5xl';
  return s.coverUrl
    ? <div className={cn('overflow-hidden', className)} style={{ background: s.color }}><img src={s.coverUrl} alt="" className="size-full object-contain" draggable={false} /></div>
    : <div className={cn('grid place-items-center', size, className)} style={{ background: s.color }} aria-hidden>{s.emoji}</div>;
}

export const KIND: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  VIDEO: { label: 'Video', icon: Clapperboard }, SWF: { label: 'Animated story (SWF)', icon: Sparkles }, PDF: { label: 'Book (PDF)', icon: FileText },
  AUDIO: { label: 'Audio', icon: Headphones }, SLIDES: { label: 'Slides', icon: Presentation }, IMAGE: { label: 'Picture', icon: ImageIcon },
  GAME: { label: 'Game', icon: Gamepad2 }, FILE: { label: 'File', icon: FileText }, APP: { label: 'Story app (page by page)', icon: BookOpen },
  PACK: { label: 'Story pack (levels, games, activities)', icon: Boxes },
};
export function kindOf(r: { ext?: string | null; gameId?: string | null }) {
  if (r.gameId) return 'GAME';
  const e = (r.ext ?? '').toLowerCase();
  if (['mp4', 'webm'].includes(e)) return 'VIDEO';
  if (e === 'swf') return 'SWF';
  if (e === 'app') return 'APP';
  if (e === 'pack') return 'PACK';
  if (e === 'pdf') return 'PDF';
  if (['mp3', 'm4a', 'wav'].includes(e)) return 'AUDIO';
  if (['ppt', 'pptx', 'ppsx'].includes(e)) return 'SLIDES';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(e)) return 'IMAGE';
  return 'FILE';
}
/** A story's files open view-only: no Download button, even for the publisher's staff (nd = no download). */
export const viewHref = (r: { assetId: string; title: string; ext: string }, embed = false) => `/view/${r.assetId}?${new URLSearchParams({ t: r.title, e: r.ext, nd: '1', ...(embed ? { embed: '1' } : {}) })}`;

/**
 * Opens one story: the story itself (a video plays here; an SWF, PDF or slides open in the built-in viewer)
 * and its resources under it. For students the progress is saved as they watch.
 */
export function StoryPlayer({ id, backHref, who }: { id: string; backHref: string; who: 'student' | 'teacher' | 'staff' }) {
  const q = useQuery({ queryKey: ['story', id], queryFn: () => api.get<any>(`/stories/${id}`) });
  const qc = useQueryClient(); const kid = who === 'student';
  const saved = useRef(0);
  const save = (pct: number) => {
    if (!kid || pct < saved.current + 10 && pct < 90) return;
    if (pct <= saved.current) return;
    saved.current = pct;
    api.post(`/student/stories/${id}/progress`, { percent: pct }).then(() => qc.invalidateQueries({ queryKey: ['studentStories'] })).catch(() => undefined);
  };
  useEffect(() => { saved.current = q.data?.progress?.percent ?? 0; }, [q.data?.progress?.percent]);
  // a story that is not a video counts as read after two minutes open
  const main = q.data?.main; const isVideo = main && kindOf(main) === 'VIDEO'; const isApp = main && kindOf(main) === 'APP'; const isPack = !!q.data?.pack;
  useEffect(() => { if (!kid || !main || isVideo || isApp || isPack) return; const t = setTimeout(() => save(100), 120_000); return () => clearTimeout(t); }, [main?.id, isVideo]); // eslint-disable-line react-hooks/exhaustive-deps
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  const s = q.data; const res: any[] = s.resourcesList ?? [];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={backHref} className="focus-ring rounded-lg p-2 hover:bg-slate-100" aria-label="Back"><ArrowLeft className="size-5" /></Link>
        <StoryCover s={s} className="size-12 shrink-0 rounded-xl text-2xl" />
        <div className="min-w-0 flex-1">
          <h1 className={cn('truncate font-bold text-slate-900', kid ? 'text-3xl font-black' : 'text-2xl')}>{s.title}</h1>
          <p className="text-sm text-slate-500">{[s.language, s.level, s.minutes ? `${s.minutes} min` : ''].filter(Boolean).join(' · ')}</p>
        </div>
        {kid && s.progress?.finishedAt && <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-bold text-emerald-700">⭐ Finished</span>}
      </div>
      {isPack ? <StoryPack story={s} kid={kid} />
        : !main ? <p className="rounded-xl bg-white p-8 text-center text-slate-500">This story has no story file yet.</p>
        : isVideo ? <StoryVideo assetId={main.assetId} onProgress={save} />
        : isApp ? <StoryApp rid={main.id} story={s} kid={kid} onProgress={save} />
        : <div className="overflow-hidden rounded-2xl bg-slate-900 shadow-lg"><iframe src={viewHref({ ...main, title: s.title }, true)} title={s.title} allow="fullscreen; autoplay" allowFullScreen className="block h-[70vh] min-h-[420px] w-full border-0 bg-white" /></div>}
      {s.summary && <p className="max-w-3xl text-slate-700">{s.summary}</p>}
      {res.length > 0 && (
        <section>
          <h2 className={cn('mb-3 font-semibold text-slate-800', kid && 'text-2xl font-black')}>{kid ? 'After the story' : 'Resources'}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {res.map((r) => { const k = KIND[kindOf(r)]; const Icon = k.icon;
              const href = r.gameId ? (kid ? `/learn/games/${r.gameId}` : `/teacher/games/${r.gameId}`) : viewHref(r);
              return <Link key={r.id} href={href} className="focus-ring flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 hover:border-brand-300 hover:bg-brand-50">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><Icon className="size-5" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-900">{r.title}</span><span className="text-xs text-slate-500">{k.label}</span></span>
                {r.audience === 'TEACHER' && <span title="Teachers only" className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700"><Lock className="size-3" />Teachers</span>}
              </Link>; })}
          </div>
        </section>)}
    </div>
  );
}

/**
 * A story that is a whole app / CD: its pages one after the other in the Flash player, with Back / Next and a list of
 * the pages. Reading progress follows the pages reached.
 */
function StoryApp({ rid, story, kid, onProgress }: { rid: string; story: StoryCard; kid: boolean; onProgress: (pct: number) => void }) {
  const title = story.title;
  const q = useQuery({ queryKey: ['storyApp', rid], queryFn: () => api.get<{ start: number; pages: { label: string; url: string }[] }>(`/story-resources/${rid}/play`), staleTime: 3 * 3600_000 });
  const [i, setI] = useState<number | null>(null);
  const pages = q.data?.pages ?? []; const at = i ?? q.data?.start ?? 0; const n = pages.length;
  useEffect(() => { if (n) onProgress(Math.round(((at + 1) / n) * 100)); }, [at, n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.target as HTMLElement)?.closest('input,select,textarea')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') setI(Math.min(n - 1, at + 1)); if (e.key === 'ArrowLeft' || e.key === 'PageUp') setI(Math.max(0, at - 1)); };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [at, n]);
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <div className="grid h-72 place-items-center rounded-2xl bg-slate-900 text-white/70">Loading…</div>;
  if (!n) return <p className="rounded-xl bg-white p-8 text-center text-slate-500">This story app has no pages.</p>;
  const btn = cn('focus-ring inline-flex items-center gap-1 rounded-xl font-bold disabled:opacity-40', kid ? 'px-5 py-3 text-lg' : 'px-4 py-2');
  return (
    <div className="overflow-hidden rounded-2xl bg-slate-900 shadow-lg">
      {/* the app's own logo intro is replaced by an opening screen with our logo */}
      {pages[at].label === 'Start' ? <AppIntro story={story} kid={kid} onStart={() => setI(Math.min(n - 1, at + 1))} />
        : <iframe key={at} src={pages[at].url} title={`${title} — ${pages[at].label}`} allow="fullscreen; autoplay" allowFullScreen className="block h-[68vh] min-h-[420px] w-full border-0 bg-black" />}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-800 px-3 py-2 text-white">
        <button className={cn(btn, 'bg-white/10 hover:bg-white/20')} disabled={at === 0} onClick={() => setI(at - 1)}><ChevronLeft className="size-5" />Back</button>
        <label className="flex items-center gap-2 text-sm">
          <span className="sr-only">Page</span>
          <select value={at} onChange={(e) => setI(Number(e.target.value))} className="max-w-[60vw] rounded-lg border-0 bg-white/10 px-3 py-2 font-semibold text-white [&>option]:text-slate-900">
            {pages.map((p, k) => <option key={k} value={k}>{p.label}</option>)}
          </select>
          <span className="whitespace-nowrap text-white/70">{at + 1} of {n}</span>
        </label>
        <button className={cn(btn, 'bg-amber-400 text-slate-900 hover:bg-amber-300')} disabled={at >= n - 1} onClick={() => setI(at + 1)}>Next<ChevronRight className="size-5" /></button>
      </div>
    </div>
  );
}

/** The opening screen of a story app: the platform's logo, then the story's cover and name. */
export function AppIntro({ story, kid, onStart }: { story: StoryCard; kid: boolean; onStart: () => void }) {
  const b = useBranding();
  return (
    <div className="relative flex h-[68vh] min-h-[420px] w-full flex-col items-center justify-center gap-6 overflow-hidden p-6 text-center"
      style={{ background: `radial-gradient(circle at 50% 35%, ${b.primaryColor}, #0f172a 75%)` }}>
      <div className="rounded-3xl bg-white px-8 py-5 shadow-2xl">
        {b.logoUrl ? <img src={b.logoUrl} alt={b.name} className="mx-auto max-h-28 max-w-[min(420px,70vw)] object-contain" />
          : <span className="text-3xl font-black text-slate-900">{b.name}</span>}
      </div>
      <div className="flex items-center gap-4 text-left">
        <StoryCover s={story} className="size-20 shrink-0 rounded-2xl text-4xl shadow-lg ring-4 ring-white/30" />
        <div><p className="text-sm font-medium uppercase tracking-wide text-white/70">{b.name} presents</p>
          <p className={cn('font-black text-white', kid ? 'text-4xl' : 'text-3xl')}>{story.title}</p></div>
      </div>
      <button onClick={onStart} className="focus-ring inline-flex items-center gap-2 rounded-2xl bg-amber-400 px-8 py-4 text-xl font-black text-slate-900 shadow-lg hover:bg-amber-300">Start reading<ChevronRight className="size-6" /></button>
    </div>
  );
}

/** The story video. File links last a few minutes: when one runs out the video asks for a new one and goes on where it was. */
export function StoryVideo({ assetId, onProgress }: { assetId: string; onProgress: (pct: number) => void }) {
  const [url, setUrl] = useState<string | null>(null); const [err, setErr] = useState<unknown>(null);
  const v = useRef<HTMLVideoElement>(null); const resumeAt = useRef(0); const retries = useRef(0);
  const fetchLink = () => api.get<{ url: string }>(`/assets/${assetId}/link`).then((r) => setUrl(r.url)).catch(setErr);
  useEffect(() => { fetchLink(); }, [assetId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <ErrorBox error={err} />;
  return (
    <div className="overflow-hidden rounded-2xl bg-black shadow-lg">
      {url && <video ref={v} src={url} controls controlsList="nodownload" disablePictureInPicture playsInline className="mx-auto block max-h-[62vh] w-full bg-black"
        onLoadedMetadata={(e) => { if (resumeAt.current) { e.currentTarget.currentTime = resumeAt.current; e.currentTarget.play().catch(() => undefined); } }}
        onTimeUpdate={(e) => { const d = e.currentTarget.duration; if (d > 0) onProgress(Math.floor((e.currentTarget.currentTime / d) * 100)); }}
        onEnded={() => onProgress(100)}
        onError={() => { if (retries.current++ < 5) { resumeAt.current = v.current?.currentTime ?? 0; fetchLink(); } }} />}
      {!url && <div className="grid h-72 place-items-center text-white/70">Loading…</div>}
    </div>
  );
}
