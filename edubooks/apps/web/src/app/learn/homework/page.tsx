'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { PageLoader, cn } from '@/components/ui';
import { useT } from '@/lib/i18n';

type Hw = { id: string; title: string; kind: string; status: string; dueAt: string | null; bookTitle: string | null; coverColor: string | null; items: number;
  submission: { status: string; score: number | null; maxScore: number | null; submittedAt: string } | null };

/** All of a student's homework: what is still to do, and everything done before with the result. */
export default function MyHomework() {
  const { t } = useT();
  const q = useQuery({ queryKey: ['my-homework'], queryFn: () => api.get<Hw[]>('/student/homework') });
  const [tab, setTab] = useState<'todo' | 'done'>('todo');
  if (!q.data) return <PageLoader />;
  const todo = q.data.filter((h) => !h.submission && h.status !== 'CLOSED');
  const done = q.data.filter((h) => h.submission || h.status === 'CLOSED')
    .sort((a, b) => (b.submission?.submittedAt ?? b.dueAt ?? '').localeCompare(a.submission?.submittedAt ?? a.dueAt ?? ''));
  const list = tab === 'todo' ? todo : done;
  const icon = (k: string) => (k === 'TEST' ? '🧪' : k === 'QUIZ' ? '❓' : '✏️');
  return (
    <div className="space-y-6">
      <h1 className="text-4xl font-black text-slate-800">{t('📝 My homework')}</h1>
      <div className="grid grid-cols-2 gap-3" role="tablist">
        {([['todo', `✏️ ${t('To do')}`, todo.length, 'from-[#ea8db0] to-[#cf5f8c]'], ['done', `✅ ${t('Done before')}`, done.length, 'from-[#3fae86] to-[#24895f]']] as const).map(([k, label, n, c]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={cn('rounded-3xl bg-gradient-to-br px-3 py-3 text-center text-lg font-black text-white shadow-[0_5px_0_rgba(0,0,0,0.12)] transition sm:text-xl', c, tab === k ? 'ring-4 ring-white' : 'opacity-70')}>
            {label} <span className="ml-1 rounded-full bg-white/25 px-2.5">{n}</span></button>))}
      </div>
      {!list.length ? <p className="rounded-[2rem] bg-white/90 p-8 text-center text-xl font-bold text-slate-500 shadow-sm">{tab === 'todo' ? t('All done! 🎉') : t('Nothing done yet.')}</p> : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{list.map((h) => {
          const s = h.submission; const marked = s && ['GRADED', 'RETURNED'].includes(s.status);
          return (
            <Link key={h.id} href={`/homework/${h.id}`} className="flex min-w-0 items-center gap-3 rounded-[2rem] sm:gap-4 bg-white p-4 shadow-sm ring-4 ring-white transition hover:-translate-y-0.5 hover:shadow-lg motion-reduce:transform-none">
              <span className="grid size-14 shrink-0 place-items-center rounded-3xl text-3xl shadow-inner" style={{ background: h.coverColor ?? '#f472b6' }}>{icon(h.kind)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-lg font-black text-slate-800">{h.title}</span>
                <span className="block truncate text-sm font-bold text-slate-500">{h.bookTitle ?? ''}{h.bookTitle ? ' · ' : ''}{t('{n} questions', { n: h.items })}</span>
                <span className="mt-1 block text-sm font-bold">
                  {!s ? (h.status === 'CLOSED' ? <span className="text-slate-500">⌛ {t('Closed — not done')}</span> : h.dueAt ? <span className="text-rose-700">📅 {new Date(h.dueAt).toLocaleDateString()}</span> : null)
                    : marked ? <span className="text-emerald-700">⭐ {s.score ?? 0} / {s.maxScore ?? '–'} · {new Date(s.submittedAt).toLocaleDateString()}</span>
                      : <span className="text-violet-700">📤 {t('Sent — waiting for your teacher')} · {new Date(s.submittedAt).toLocaleDateString()}</span>}
                </span>
              </span>
              <span className={cn('shrink-0 rounded-full px-4 py-2 text-center text-base font-black text-white', !s && h.status !== 'CLOSED' ? 'bg-[#d4618e] shadow-[0_4px_0_#a8466f]' : 'bg-slate-400')}>{!s && h.status !== 'CLOSED' ? t('Start') : t('Open')}</span>
            </Link>);
        })}</div>)}
    </div>
  );
}
