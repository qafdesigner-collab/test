'use client';
import { GradingPage } from '@/components/grading';
import { PageLoader } from '@/components/ui';
import { className, useMyClasses } from '@/lib/lms';

export default function Page() {
  const q = useMyClasses();
  return !q.data ? <PageLoader /> : <GradingPage admin={false} classes={q.data.map((c) => ({ id: c.id, label: `${className(c)} · ${c.academicYear}` }))} />;
}
