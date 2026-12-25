'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { PageLoader, cn } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { GAME_ICON, resultText, type GameResult } from '@/components/games/page-games';

type W = { result?: GameResult | null; id: string; hotspotId: string | null; kind: 'DRAW' | 'TRACE' | 'READ' | 'PUZZLE' | 'MATCH' | 'MEMORY'; page: number; stars: number | null; comment: string; verdict: 'OK' | 'REDO' | null; hasImage: boolean; createdAt: string; try: number; part: string | null; componentId: string | null; editionId: string | null; book: string | null; element: string | null };

/** Everything the student did on their book pages: saved per page, with every try and the teacher's answer. */
export default function MyBookWork() {
  const { t } = useT();
  const q = useQuery({ queryKey: ['my-book-work'], queryFn: () => api.get<W[]>('/reader/my-work') });
  const [open, setOpen] = useState<string | null>(null);
  // one card per page element (its newest try), the earlier tries inside it
  const groups = useMemo(() => {
    const m = new Map<string, W[]>();
    for (const w of q.data ?? []) { const k = w.hotspotId ?? w.id; m.set(k, [...(m.get(k) ?? []), w]); }
    return [...m.values()];
  }, [q.data]);
  if (!q.data) return <PageLoader />;
  const redo = groups.filter((g) => g[0].verdict === 'REDO').length;
  return (
    <div className="space-y-6">
      <h1 className="text-4xl font-black text-slate-800">{t('🖍️ My Book Work')}</h1>
      <p className="text-lg font-bold text-slate-600">{t('Your drawing, tracing, reading and games from your books. It stays saved on the page; open it to change it or do it again.')}</p>
      {redo > 0 && <div className="rounded-[2rem] bg-amber-100 p-4 text-lg font-black text-amber-900">🔁 {t('Your teacher asks you to do {n} again.', { n: redo })}</div>}
      {!groups.length ? <div className="rounded-[2rem] bg-white p-10 text-center text-xl font-bold text-slate-500 shadow-sm">{t('Nothing yet. Draw or trace on a book page and press “Send to teacher”.')}</div> : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-4">{groups.map((g) => { const w = g[0]; return (
          <div key={w.id} className={cn('overflow-hidden rounded-[2rem] bg-white shadow-sm ring-2', w.verdict === 'REDO' ? 'ring-amber-400' : w.verdict === 'OK' ? 'ring-emerald-300' : 'ring-transparent')}>
            {GAME_ICON[w.kind] ? <div className="flex h-40 flex-col items-center justify-center gap-1 bg-gradient-to-br from-emerald-50 to-sky-50 px-3 text-center"><span className="text-6xl">{GAME_ICON[w.kind]}</span><span className="text-sm font-black text-slate-700">{resultText(w.kind, w.result)}</span></div>
              : w.kind === 'READ' || !w.hasImage ? <div className="grid h-40 place-items-center bg-gradient-to-br from-amber-50 to-rose-50 text-6xl">🎤</div>
              : <img src={`/api/reader/my-work/${w.id}/image`} alt="" loading="lazy" className="h-40 w-full bg-slate-50 object-contain" />}
            <div className="space-y-2 p-4">
              <p className="truncate text-lg font-black text-slate-800">{GAME_ICON[w.kind] ?? (w.kind === 'DRAW' ? '🖍️' : w.kind === 'READ' ? '🎤' : '✍️')} {w.element || (w.kind === 'DRAW' ? t('Drawing') : w.kind === 'READ' ? t('Read aloud') : w.kind === 'PUZZLE' ? t('Puzzle') : w.kind === 'MATCH' ? t('Matching') : w.kind === 'MEMORY' ? t('Memory game') : t('Tracing'))}</p>
              <p className="truncate text-sm font-bold text-slate-500">{w.book} · {t('page {n}', { n: w.page })}</p>
              <p className={cn('rounded-full px-3 py-1 text-sm font-black', w.verdict === 'OK' ? 'bg-emerald-100 text-emerald-800' : w.verdict === 'REDO' ? 'bg-amber-100 text-amber-900' : 'bg-violet-100 text-violet-800')}>
                {w.verdict === 'OK' ? `✅ ${t('Well done!')}` : w.verdict === 'REDO' ? `🔁 ${t('Do it again')}` : `📤 ${t('Sent to your teacher')}`}{w.stars !== null && w.verdict ? ` ${'⭐'.repeat(w.stars)}` : ''}</p>
              {w.comment && <p className="text-sm text-slate-700">💬 “{w.comment}”</p>}
              <div className="flex flex-wrap gap-2">
                {w.editionId && <Link href={`/read/${w.editionId}?component=${w.componentId}&page=${w.page}`} className="rounded-full bg-sky-500 px-4 py-1.5 text-sm font-black text-white">📖 {w.verdict === 'REDO' ? t('Do it again') : t('Open the page')}</Link>}
                {g.length > 1 && <button onClick={() => setOpen(open === w.id ? null : w.id)} className="rounded-full bg-slate-100 px-3 py-1.5 text-sm font-black text-slate-700">🕘 {t('{n} tries', { n: g.length })}</button>}
              </div>
              {open === w.id && <div className="grid grid-cols-3 gap-2 pt-1">{g.map((x) => (
                <div key={x.id} className="text-center text-[11px] font-bold text-slate-500">
                  {x.hasImage ? <img src={`/api/reader/my-work/${x.id}/image`} alt="" loading="lazy" className="h-16 w-full rounded-lg bg-slate-50 object-contain ring-1 ring-slate-200" /> : <div className="grid h-16 place-items-center rounded-lg bg-slate-50" title={resultText(x.kind, x.result)}>{GAME_ICON[x.kind] ?? '🎤'}</div>}
                  {t('Try {n}', { n: x.try })}{x.verdict === 'OK' ? ' ✅' : x.verdict === 'REDO' ? ' 🔁' : ''}</div>))}</div>}
            </div>
          </div>); })}</div>)}
    </div>
  );
}
