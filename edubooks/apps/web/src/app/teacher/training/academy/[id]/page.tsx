'use client';
import { use } from 'react';
import { AcademyPlayer } from '@/components/academy/learn';

export default function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <AcademyPlayer id={id} back="/teacher/training" />; }
