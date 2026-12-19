'use client';
import { use } from 'react';
import { StoryPlayer } from '@/components/stories';

export default function TeacherStoryView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StoryPlayer id={id} backHref="/teacher/stories" who="teacher" />;
}
