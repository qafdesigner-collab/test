'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { PageHeader } from '@/components/common';
import { Tabs } from '@/components/ui';
import { CourseManager, QuestionBank } from '@/components/academy/manage';
import { Assignments, Grading, LocalPolicies, SchoolCertificates, SchoolOverview } from '@/components/academy/reports';

type T = 'overview' | 'courses' | 'assign' | 'marking' | 'certs' | 'bank' | 'policies';
export default function Page() {
  const [tab, setTab] = useState<T>('overview');
  const g = useQuery({ queryKey: ['academy', 'grading'], queryFn: () => api.get<any>('/academy/grading') });
  const toMark = g.data ? g.data.attempts.length + g.data.work.length : undefined;
  return (
    <div className="space-y-6">
      <PageHeader title="Teacher Academy" sub="Professional development for your teachers: assign courses, follow training compliance, mark written work and keep certificate records." />
      <div className="overflow-x-auto"><Tabs value={tab} onChange={setTab} tabs={[{ id: 'overview', label: 'Compliance' }, { id: 'courses', label: 'Courses' }, { id: 'assign', label: 'Assign & staff' }, { id: 'marking', label: 'Marking', count: toMark || undefined },
        { id: 'certs', label: 'Certificates' }, { id: 'bank', label: 'Our questions' }, { id: 'policies', label: 'Local policies' }]} /></div>
      {tab === 'overview' && <SchoolOverview />}
      {tab === 'courses' && <CourseManager base="/school/academy" school />}
      {tab === 'assign' && <Assignments />}
      {tab === 'marking' && <Grading />}
      {tab === 'certs' && <SchoolCertificates />}
      {tab === 'bank' && <QuestionBank base="/school/academy" />}
      {tab === 'policies' && <LocalPolicies school />}
    </div>
  );
}
