'use client';
import { use } from 'react';
import { CourseEditor } from '@/components/academy/manage';

export default function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <CourseEditor id={id} back="/school/training" />; }
