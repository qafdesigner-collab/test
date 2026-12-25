'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Search, ShieldAlert, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Card, Input, Spinner } from '@/components/ui';

/** Public page: anyone can check a Teacher Training certificate by its number (the QR code on the certificate opens it). */
export function VerifyCertificate({ number }: { number?: string }) {
  const q = useQuery({ queryKey: ['verify', number], queryFn: () => api.get<any>(`/academy/verify/${encodeURIComponent(number!)}`), enabled: !!number, retry: false });
  const [n, setN] = useState(number ?? ''); const router = useRouter();
  const d = q.data;
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-xl space-y-5">
        <h1 className="text-center text-2xl font-semibold text-slate-900">Check a certificate</h1>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (n.trim()) router.push(`/verify/${encodeURIComponent(n.trim())}`); }}>
          <Input value={n} onChange={(e) => setN(e.target.value)} placeholder="Certificate number, e.g. KGA-2026-1A2B3C4D" aria-label="Certificate number" className="font-mono" />
          <Button><Search className="size-4" />Check</Button>
        </form>
        {number && (
          <Card className="p-6">
            {q.isLoading ? <div className="flex justify-center"><Spinner /></div> : q.error ? <p className="text-center text-sm text-red-700">The check could not be done. Please try again later.</p> : !d?.found ? (
              <div className="flex items-start gap-3"><XCircle className="size-8 shrink-0 text-red-600" /><div><p className="font-semibold text-slate-900">No certificate with this number</p><p className="text-sm text-slate-600">Check the number and try again. Numbers look like KGA-2026-1A2B3C4D.</p></div></div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start gap-3">{d.valid ? <BadgeCheck className="size-9 shrink-0 text-emerald-600" /> : <ShieldAlert className="size-9 shrink-0 text-amber-600" />}
                  <div><p className="font-semibold text-slate-900">{d.valid ? 'This certificate is genuine' : 'This certificate has been withdrawn'}</p><p className="text-sm text-slate-600">Issued by {d.academy}</p></div></div>
                <dl className="grid grid-cols-[9rem_1fr] gap-y-2 text-sm">
                  <dt className="text-slate-500">Teacher</dt><dd className="font-medium text-slate-900">{d.name}</dd>
                  <dt className="text-slate-500">Course</dt><dd className="text-slate-900">{d.course} ({d.code})</dd>
                  <dt className="text-slate-500">Completed on</dt><dd className="text-slate-900">{new Date(d.issuedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</dd>
                  <dt className="text-slate-500">Learning hours</dt><dd className="text-slate-900">{d.hours}</dd>
                  {d.school && <><dt className="text-slate-500">School</dt><dd className="text-slate-900">{d.school}</dd></>}
                  <dt className="text-slate-500">Number</dt><dd className="font-mono text-slate-900">{d.number}</dd>
                </dl>
                <p className="border-t border-slate-100 pt-3 text-xs text-slate-500">This records completion of an internal professional development course. It is not a government approval or an accredited qualification.</p>
              </div>)}
          </Card>)}
      </div>
    </main>
  );
}
