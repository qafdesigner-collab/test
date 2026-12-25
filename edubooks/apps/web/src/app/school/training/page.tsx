'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { PageHeader } from '@/components/common';
import { Card, ErrorBox, PageLoader, Tabs, cn } from '@/components/ui';
import { CourseManager, QuestionBank } from '@/components/academy/manage';
import { Assignments, Grading, LocalPolicies, SchoolCertificates, SchoolOverview } from '@/components/academy/reports';
import { TrainingCourses } from '@/components/training';
import { GUIDES } from '@/lib/guides';

type T = 'overview' | 'courses' | 'assign' | 'marking' | 'certs' | 'bank' | 'policies' | 'platform';
/** One place for teacher training: professional development courses and the short platform courses. */
export default function SchoolTraining() {
  const [tab, setTab] = useState<T>('overview');
  useEffect(() => { const t = new URLSearchParams(window.location.search).get('tab'); if (t === 'platform') setTab('platform'); }, []);
  const g = useQuery({ queryKey: ['academy', 'grading'], queryFn: () => api.get<any>('/academy/grading') });
  const toMark = g.data ? g.data.attempts.length + g.data.work.length : undefined;
  return (
    <div className="space-y-6">
      <PageHeader title="Teacher Training" sub="Professional development for your teachers: assign courses, follow training compliance, mark written work and keep certificate records. The platform courses show how to use your books." />
      <div className="overflow-x-auto"><Tabs value={tab} onChange={setTab} tabs={[{ id: 'overview', label: 'Compliance' }, { id: 'courses', label: 'Courses' }, { id: 'assign', label: 'Assign & staff' }, { id: 'marking', label: 'Marking', count: toMark || undefined },
        { id: 'certs', label: 'Certificates' }, { id: 'bank', label: 'Our questions' }, { id: 'policies', label: 'Local policies' }, { id: 'platform', label: 'Platform courses' }]} /></div>
      {tab === 'overview' && <SchoolOverview />}
      {tab === 'courses' && <CourseManager base="/school/training/academy" school />}
      {tab === 'assign' && <Assignments />}
      {tab === 'marking' && <Grading />}
      {tab === 'certs' && <SchoolCertificates />}
      {tab === 'bank' && <QuestionBank base="/school/training/academy" />}
      {tab === 'policies' && <LocalPolicies school />}
      {tab === 'platform' && <PlatformCourses />}
    </div>
  );
}

/** The short courses on using the books and the platform: who has done them, and the courses themselves. */
function PlatformCourses() {
  const q = useQuery({ queryKey: ['training', 'school'], queryFn: () => api.get<any>('/training/school') });
  return (
    <div className="space-y-6">
      {q.error ? <ErrorBox error={q.error} /> : !q.data ? <PageLoader /> : (
        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-3 font-semibold text-slate-900">Your teachers</div>
          {!q.data.courses.length ? <p className="p-5 text-sm text-slate-600">No courses published yet.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">Teacher</th>{q.data.courses.map((c: any) => <th key={c.id} className="px-4 py-2 font-medium">{c.title}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">{q.data.teachers.map((t: any) => (
                <tr key={t.id}><td className="px-4 py-2 font-medium">{t.displayName}</td>{q.data.courses.map((c: any) => { const d = t.progress[c.id] ?? 0; const full = d >= c.lessons;
                  return <td key={c.id} className={cn('px-4 py-2', full ? 'font-medium text-emerald-700' : d ? 'text-amber-700' : 'text-slate-500')}>{full ? '✓ Completed' : d ? `${d} of ${c.lessons}` : 'Not started'}</td>; })}</tr>))}
                {!q.data.teachers.length && <tr><td className="px-4 py-4 text-slate-600" colSpan={9}>No teachers yet.</td></tr>}</tbody>
            </table></div>)}
        </Card>)}
      <GuideProgress />
      <h2 className="text-lg font-semibold text-slate-900">Platform courses</h2>
      <TrainingCourses base="/school/training" />
    </div>
  );
}

/** How far each teacher (and school admin) has got with “Getting started”: the tour and the training parts. */
function GuideProgress() {
  const q = useQuery({ queryKey: ['schoolGuides'], queryFn: () => api.get<any[]>('/school/guides') });
  if (!q.data) return null;
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-slate-100 px-5 py-3"><p className="font-semibold text-slate-900">Getting started</p>
        <p className="text-xs text-slate-500">The tour and the training parts everyone is asked to complete after their first sign-in.</p></div>
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">Name</th><th className="px-4 py-2">Role</th><th className="px-4 py-2">Tour</th><th className="px-4 py-2">Training parts</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{q.data.map((u: any) => { const total = GUIDES[u.role === 'TEACHER' ? 'TEACHER' : 'SCHOOL_ADMIN'].parts.length; const n = Math.min(u.parts, total);
          return <tr key={u.id + u.role}><td className="px-4 py-2 font-medium">{u.name}</td><td className="px-4 py-2 text-slate-600">{u.role === 'TEACHER' ? 'Teacher' : 'School admin'}</td>
            <td className={cn('px-4 py-2', u.tourDoneAt ? 'text-emerald-700' : 'text-slate-500')}>{u.tourDoneAt ? '✓ Done' : u.lastLoginAt ? 'Not yet' : 'Not signed in yet'}</td>
            <td className="px-4 py-2"><div className="flex items-center gap-2"><div className="h-2 w-28 overflow-hidden rounded-full bg-slate-100"><div className={cn('h-full rounded-full', n === total ? 'bg-emerald-500' : 'bg-violet-500')} style={{ width: `${(n / total) * 100}%` }} /></div>
              <span className={n === total ? 'font-medium text-emerald-700' : 'text-slate-600'}>{n === total ? '✓ Complete' : `${n} of ${total}`}</span></div></td></tr>; })}
          {!q.data.length && <tr><td className="px-4 py-4 text-slate-600" colSpan={4}>No teachers yet.</td></tr>}</tbody>
      </table></div>
    </Card>
  );
}
