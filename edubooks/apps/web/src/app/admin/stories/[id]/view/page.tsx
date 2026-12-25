'use client';
import { use } from 'react';
import { StoryPlayer } from '@/components/stories';

export default function AdminStoryView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StoryPlayer id={id} backHref={`/admin/stories/${id}`} who="staff" />;
}
