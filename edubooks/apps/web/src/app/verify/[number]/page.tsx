'use client';
import { use } from 'react';
import { VerifyCertificate } from '@/components/academy/verify';

export default function Page({ params }: { params: Promise<{ number: string }> }) { const { number } = use(params); return <VerifyCertificate number={decodeURIComponent(number)} />; }
