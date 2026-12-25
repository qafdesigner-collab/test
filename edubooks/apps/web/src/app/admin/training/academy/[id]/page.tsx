'use client';
import { use } from 'react';
import { useMe } from '@/lib/session';
import { PageLoader } from '@/components/ui';
import { AcademyPlayer } from '@/components/academy/learn';
import { CourseEditor } from '@/components/academy/manage';

/** Publisher admins and editors edit the course; the sales team goes through it as a teacher would. */
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params); const me = useMe().data as any;
  if (!me) return <PageLoader />;
  return me.roles?.some((r: string) => ['PUBLISHER_ADMIN', 'PUBLISHER_EDITOR'].includes(r)) ? <CourseEditor id={id} back="/admin/training" /> : <AcademyPlayer id={id} back="/admin/training" />;
}
