'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api, fmtDay } from '@/lib/api';
import { PageLoader } from '@/components/ui';
import { StoryCover } from '@/components/stories';
import { StoryShop } from '@/components/story-shop';
import { useT } from '@/lib/i18n';

export default function LearnStories() {
  const { t } = useT();
  const q = useQuery({ queryKey: ['studentStories'], queryFn: () => api.get<any[]>('/student/stories') });
  if (!q.data) return <PageLoader />;
  const todo = q.data.filter((s) => !s.finishedAt && (s.assigned || s.percent > 0));
  const more = q.data.filter((s) => !s.finishedAt && !s.assigned && !s.percent);
  const done = q.data.filter((s) => s.finishedAt);
  const Shelf = ({ title, list, color }: { title: string; list: any[]; color: string }) => !list.length ? null : (
    <section><h2 className={`mb-4 text-2xl font-black ${color}`}>{title}</h2>
      <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">{list.map((s) => (
        <Link key={s.id} href={`/learn/stories/${s.id}`} className="focus-ring group overflow-hidden rounded-[1.5rem] bg-white shadow-md transition hover:-translate-y-0.5 hover:shadow-lg">
          <div className="relative"><StoryCover s={s} big className="h-36 w-full" />
            {s.percent > 0 && !s.finishedAt && <span className="absolute inset-x-0 bottom-0 h-2 bg-black/10"><span className="block h-full bg-violet-500" style={{ width: `${s.percent}%` }} /></span>}
            {s.finishedAt && <span className="absolute right-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-sm font-bold">⭐</span>}</div>
          <div className="p-3"><p className="line-clamp-2 text-lg font-black text-slate-800">{s.title}</p>
            <p className="text-sm font-semibold text-slate-500">{s.finishedAt ? t('Finished') : s.percent ? `${t('Continue')} · ${s.percent}%` : s.dueAt ? `${t('Due')} ${fmtDay(s.dueAt)}` : s.assigned ? t('New!') : [s.language, s.minutes ? `${s.minutes} min` : ''].filter(Boolean).join(' · ')}</p></div>
        </Link>))}</div>
    </section>);
  return (
    <div className="space-y-10"><h1 className="text-4xl font-black text-slate-800">{t('📚 Stories')}</h1>
      {!q.data.length && <p className="rounded-[2rem] bg-white p-8 text-center text-xl font-bold text-slate-500">{t('No stories yet!')}</p>}
      <Shelf title={t('💌 To read')} list={todo} color="text-pink-600" />
      <Shelf title={t('✨ More stories')} list={more} color="text-violet-600" />
      <Shelf title={t('⭐ Finished')} list={done} color="text-emerald-600" />
      <StoryShop kid />
    </div>
  );
}
