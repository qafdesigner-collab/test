'use client';
import { use } from 'react';
import { useQuery } from '@tanstack/react-query';
import { UserCog } from 'lucide-react';
import { api } from '@/lib/api';
import { Gradebook } from '@/components/gradebook';
import { ClassGroups } from '@/components/groups';
import { ClassManage } from '@/components/class-manage';

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const c = useQuery({ queryKey: ['class', id], queryFn: () => api.get<any>(`/classes/${id}`) });
  return (
    <div className="space-y-6">
      <Gradebook classId={id} back="/teacher/classes" />
      {c.data?.isClassTeacher && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900"><UserCog className="size-5 text-brand-600" />You are the class teacher</h2>
          <ClassManage c={c.data} seatingHref={`/teacher/seating?class=${id}`} />
        </section>
      )}
      <ClassGroups classId={id} />
    </div>
  );
}
