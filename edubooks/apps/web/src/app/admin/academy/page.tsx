'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session';
import { PageHeader } from '@/components/common';
import { PageLoader, Tabs } from '@/components/ui';
import { AcademyHome } from '@/components/academy/learn';
import { CourseManager, QuestionBank } from '@/components/academy/manage';
import { AdminAnalytics, AdminCertificates, Enrolments, Grading, LocalPolicies } from '@/components/academy/reports';

type T = 'courses' | 'bank' | 'analytics' | 'enrol' | 'marking' | 'certs' | 'policies';
/** Publisher admins and editors manage the academy; the sales team sees it as teachers do. */
export default function Page() {
  const me = useMe().data as any;
  if (!me) return <PageLoader />;
  if (!me.roles?.some((r: string) => ['PUBLISHER_ADMIN', 'PUBLISHER_EDITOR'].includes(r))) return <AcademyHome base="/admin/academy" portfolio="/admin/academy/portfolio" />;
  return <Manage />;
}
function Manage() {
  const [tab, setTab] = useState<T>('courses');
  const g = useQuery({ queryKey: ['academy', 'grading'], queryFn: () => api.get<any>('/academy/grading') });
  const toMark = g.data ? g.data.attempts.length + g.data.work.length : 0;
  return (
    <div className="space-y-6">
      <PageHeader title="Teacher Academy" sub="Professional development courses for teachers in your schools: write and review courses, keep the question bank, follow training across schools and manage certificates." />
      <div className="overflow-x-auto"><Tabs value={tab} onChange={setTab} tabs={[{ id: 'courses', label: 'Courses' }, { id: 'bank', label: 'Question bank' }, { id: 'analytics', label: 'Schools & analytics' }, { id: 'enrol', label: 'Enrolments' },
        ...(toMark ? [{ id: 'marking' as T, label: 'Marking', count: toMark }] : []), { id: 'certs', label: 'Certificates & settings' }, { id: 'policies', label: 'Local policies' }]} /></div>
      {tab === 'courses' && <CourseManager base="/admin/academy" />}
      {tab === 'bank' && <QuestionBank base="/admin/academy" />}
      {tab === 'analytics' && <AdminAnalytics />}
      {tab === 'enrol' && <Enrolments />}
      {tab === 'marking' && <Grading />}
      {tab === 'certs' && <AdminCertificates />}
      {tab === 'policies' && <LocalPolicies />}
    </div>
  );
}
