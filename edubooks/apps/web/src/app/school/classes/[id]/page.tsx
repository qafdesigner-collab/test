'use client';
import Link from 'next/link';
import { use } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BarChart3 } from 'lucide-react';
import { api } from '@/lib/api';
import { ClassGroups } from '@/components/groups';
import { className } from '@/lib/lms';
import { ErrorBox, PageLoader } from '@/components/ui';
import { PageHeader } from '@/components/common';
import { ClassManage } from '@/components/class-manage';

export default function SchoolClass({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ['class', id], queryFn: () => api.get(`/classes/${id}`) });
  if (q.isLoading) return <PageLoader />;
  if (q.error) return <ErrorBox error={q.error} />;
  const c = q.data;
  return (
    <div className="space-y-6">
      <Link href="/school/classes" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="size-4" />Classes</Link>
      <PageHeader title={className(c)} sub={`${c.gradeName ?? ''} · ${c.academicYear}`}>
        <Link href={`/school/classes/${id}/gradebook`} className="focus-ring inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium hover:bg-slate-50"><BarChart3 className="size-4" />Gradebook</Link>
      </PageHeader>
      <ClassManage c={c} admin seatingHref={`/school/seating?class=${id}`} />
      <ClassGroups classId={id} />
    </div>
  );
}

