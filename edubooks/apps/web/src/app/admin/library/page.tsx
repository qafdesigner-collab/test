'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Eye, Pencil, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { hasRole, useMe } from '@/lib/session';
import { BookCover } from '@/components/book-cover';
import { Badge, EmptyState, Input, PageLoader, Select } from '@/components/ui';
import { PageHeader } from '@/components/common';

interface TeamBook {
  editionId: string; editionLabel: string; editionStatus: string; packageId: string; title: string; description: string | null; coverUrl: string | null; coverColor: string;
  grade: string; subject: string; curriculum: string | null; parts: number; resources: number; partList: { id: string; title: string; type: string }[];
}
const PART_ICON: Record<string, string> = { STUDENT_BOOK: '📘', HOMEWORK_BOOK: '📒', WORKBOOK: '📗', TEACHER_CARDS: '🗂️', DANGLERS: '🎏', TEACHER_GUIDE: '📙', CD: '💿', MOBILE_APP: '📱', FLASHCARDS: '🃏', POSTERS: '🖼️' };

/** Every book of the publisher for the whole team (admin, editors, sales) — opened just like a teacher sees it, with all resources. */
export default function TeamLibrary() {
  const { data: me } = useMe(); const canEdit = hasRole(me, 'PUBLISHER_ADMIN', 'PUBLISHER_EDITOR');
  const q = useQuery({ queryKey: ['team-library'], queryFn: () => api.get<TeamBook[]>('/reader/team-library') });
  const [find, setFind] = useState(''); const [grade, setGrade] = useState(''); const [subject, setSubject] = useState('');
  const grades = useMemo(() => [...new Set((q.data ?? []).map((b) => b.grade))], [q.data]);
  const subjects = useMemo(() => [...new Set((q.data ?? []).map((b) => b.subject))], [q.data]);
  if (!q.data) return <PageLoader />;
  const f = find.trim().toLowerCase();
  const list = q.data.filter((b) => (!grade || b.grade === grade) && (!subject || b.subject === subject) && (!f || `${b.title} ${b.grade} ${b.subject} ${b.curriculum ?? ''}`.toLowerCase().includes(f)));
  return (
    <div className="space-y-6">
      <PageHeader title="All books" sub="Every book, opened just as a teacher sees it — parts, units, lessons, teacher guides and all resources. Use 👁 Student view to show what students see." />
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" placeholder="Find a book…" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a book" /></div>
        <Select className="w-auto" value={grade} onChange={(e) => setGrade(e.target.value)} aria-label="Grade"><option value="">All grades</option>{grades.map((g) => <option key={g}>{g}</option>)}</Select>
        <Select className="w-auto" value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject"><option value="">All subjects</option>{subjects.map((s) => <option key={s}>{s}</option>)}</Select>
      </div>
      <p className="text-sm text-slate-500">{list.length} of {q.data.length} books</p>
      {!list.length ? <EmptyState icon={<BookOpen className="size-10" />} title="No books found">Try another search or grade.</EmptyState> : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{list.map((b) => (
          <div key={b.editionId} className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex gap-4 p-4">
              <BookCover url={b.coverUrl} color={b.coverColor} title={b.title} className="aspect-[3/4] w-20 shrink-0 rounded-md text-[10px] shadow" label={!b.coverUrl} />
              <div className="min-w-0 flex-1"><p className="text-lg font-semibold leading-snug text-slate-900">{b.title}</p>
                <p className="mt-1 text-xs text-slate-500">{[b.curriculum, b.grade, b.subject, b.editionLabel].filter(Boolean).join(' · ')}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">{b.editionStatus !== 'PUBLISHED' && <Badge tone="DRAFT">Draft</Badge>}
                  <Badge>{b.parts} part{b.parts === 1 ? '' : 's'}</Badge><Badge tone="info">{b.resources} resource{b.resources === 1 ? '' : 's'}</Badge></div></div>
            </div>
            {b.partList.length > 0 && <div className="flex flex-wrap gap-1.5 px-4 pb-3">{b.partList.map((p) => (
              <Link key={p.id} href={`/read/${b.editionId}?component=${p.id}`} className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:border-brand-300 hover:bg-brand-50">{PART_ICON[p.type] ?? '📄'} {p.title}</Link>))}</div>}
            <div className="mt-auto flex flex-wrap gap-2 border-t border-slate-100 p-4 text-sm">
              <Link href={`/read/${b.editionId}`} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 font-medium text-white hover:bg-brand-700"><BookOpen className="size-4" />Open book</Link>
              <a href={`/read/${b.editionId}?preview=student`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-50"><Eye className="size-4" />Student view</a>
              {canEdit && <Link href={`/admin/books/${b.packageId}`} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-50"><Pencil className="size-4" />Edit</Link>}
            </div>
          </div>))}</div>
      )}
    </div>
  );
}
