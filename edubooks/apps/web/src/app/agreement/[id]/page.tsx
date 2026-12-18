'use client';
import { use } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, ErrorBox, PageLoader } from '@/components/ui';

/** A signed agreement exactly as accepted, with the evidence of the electronic acceptance — ready to print or save as PDF. */
export default function SignedAgreement({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ['agreementRecord', id], queryFn: () => api.get<any>(`/agreement/records/${id}`), retry: false });
  if (q.error) return <div className="p-6"><ErrorBox error={q.error} /></div>;
  if (!q.data) return <PageLoader />;
  const r = q.data; const [title, , ...lines] = String(r.body).split('\n');
  const heading = (l: string) => /^\d+\. /.test(l);
  return (
    <main className="min-h-dvh bg-slate-100 px-4 py-6 print:bg-white print:p-0">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex justify-end gap-2 print:hidden">
          <Button variant="secondary" onClick={() => history.back()}>Back</Button>
          <Button onClick={() => window.print()}><Printer className="size-4" />Print / save as PDF</Button>
        </div>
        <article className="space-y-2 rounded-2xl bg-white p-6 text-[15px] leading-relaxed text-slate-800 shadow-sm print:rounded-none print:p-0 print:shadow-none sm:p-10">
          <header className="mb-4 border-b border-slate-200 pb-3 text-center">
            <h1 className="text-xl font-bold text-slate-900">{title}</h1>
            <p className="text-xs text-slate-500">Version {r.version} · signed copy for {r.school} ({r.schoolCode})</p>
          </header>
          {lines.map((l: string, i: number) => !l.trim() ? null : heading(l) ? <h2 key={i} className="pt-2 font-semibold text-slate-900">{l}</h2> : <p key={i}>{l}</p>)}
          <section className="mt-6 break-inside-avoid rounded-xl border-2 border-emerald-300 bg-emerald-50/50 p-4 text-sm print:bg-white">
            <h2 className="mb-2 font-bold text-emerald-900">✔ Accepted electronically</h2>
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[10rem_1fr]">
              <dt className="text-slate-500">For the School</dt><dd className="font-medium">{r.school}</dd>
              <dt className="text-slate-500">Signed by</dt><dd className="font-medium">{r.signerName}, {r.signerTitle}</dd>
              {r.signerEmail && <><dt className="text-slate-500">E-mail</dt><dd>{r.signerEmail}</dd></>}
              <dt className="text-slate-500">Date and time</dt><dd>{new Date(r.acceptedAt).toLocaleString()} ({new Date(r.acceptedAt).toISOString()})</dd>
              <dt className="text-slate-500">Internet address</dt><dd className="font-mono text-xs">{r.ip ?? '—'}</dd>
              <dt className="text-slate-500">Text fingerprint</dt><dd className="break-all font-mono text-xs">SHA-256 {r.textHash}</dd>
            </dl>
            <p className="mt-3 font-medium text-slate-700">Confirmed by the signer:</p>
            <ul className="list-inside list-disc text-slate-700">{(r.confirmations ?? []).map((c: string, i: number) => <li key={i}>{c}</li>)}</ul>
            <p className="mt-3 text-xs text-slate-500">Electronic acceptance under UAE Federal Decree-Law No. 46 of 2021 on Electronic Transactions and Trust Services. The record is kept unchanged by the platform.</p>
          </section>
        </article>
      </div>
    </main>
  );
}
