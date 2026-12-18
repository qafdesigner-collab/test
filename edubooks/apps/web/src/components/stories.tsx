'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Clapperboard, FileText, Gamepad2, Headphones, Image as ImageIcon, Lock, Presentation, Sparkles } from 'lucide-react';
import { api } from '@/lib/api';
import { cn, ErrorBox, PageLoader } from '@/components/ui';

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
  GAME: { label: 'Game', icon: Gamepad2 }, FILE: { label: 'File', icon: FileText },
};
export function kindOf(r: { ext?: string | null; gameId?: string | null }) {
  if (r.gameId) return 'GAME';
  const e = (r.ext ?? '').toLowerCase();
  if (['mp4', 'webm'].includes(e)) return 'VIDEO';
  if (e === 'swf') return 'SWF';
  if (e === 'pdf') return 'PDF';
  if (['mp3', 'm4a', 'wav'].includes(e)) return 'AUDIO';
  if (['ppt', 'pptx', 'ppsx'].includes(e)) return 'SLIDES';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(e)) return 'IMAGE';
  return 'FILE';
}
export const viewHref = (r: { assetId: string; title: string; ext: string }, embed = false) => `/view/${r.assetId}?${new URLSearchParams({ t: r.title, e: r.ext, ...(embed ? { embed: '1' } : {}) })}`;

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
  const main = q.data?.main; const isVideo = main && kindOf(main) === 'VIDEO';
  useEffect(() => { if (!kid || !main || isVideo) return; const t = setTimeout(() => save(100), 120_000); return () => clearTimeout(t); }, [main?.id, isVideo]); // eslint-disable-line react-hooks/exhaustive-deps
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
      {!main ? <p className="rounded-xl bg-white p-8 text-center text-slate-500">This story has no story file yet.</p>
        : isVideo ? <StoryVideo assetId={main.assetId} onProgress={save} />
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

/** The story video. File links last a few minutes: when one runs out the video asks for a new one and goes on where it was. */
function StoryVideo({ assetId, onProgress }: { assetId: string; onProgress: (pct: number) => void }) {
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
