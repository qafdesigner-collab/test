'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileSignature, Printer, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Field, Input, PageLoader, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { useMe } from '@/lib/session';

type Section = { title: string; paragraphs: string[] };

/** The agreement text, laid out like a printed contract. */
export function AgreementDoc({ title, version, sections, className }: { title: string; version: string; sections: Section[]; className?: string }) {
  return (
    <article className={cn('space-y-4 text-[15px] leading-relaxed text-slate-800', className)}>
      <header className="border-b border-slate-200 pb-3 text-center">
        <h1 className="text-xl font-bold text-slate-900">{title}</h1>
        <p className="text-xs text-slate-500">Version {version} · governed by the laws of the United Arab Emirates</p>
      </header>
      {sections.map((s) => (
        <section key={s.title} className="space-y-1.5 break-inside-avoid-page">
          <h2 className="font-semibold text-slate-900">{s.title}</h2>
          {s.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
        </section>))}
    </article>
  );
}

/** The signing form: name, job title, four confirmations. */
function SignForm({ a, onDone }: { a: any; onDone?: () => void }) {
  const me = useMe(); const qc = useQueryClient(); const toast = useToast();
  const [name, setName] = useState<string>(me.data?.displayName ?? ''); const [title, setTitle] = useState('Principal');
  const [ticks, setTicks] = useState<boolean[]>(a.confirmations.map(() => false)); const [busy, setBusy] = useState(false);
  const ready = name.trim().length >= 3 && title.trim().length >= 2 && ticks.every(Boolean);
  const accept = async () => {
    setBusy(true);
    try { await api.post('/agreement/accept', { signerName: name.trim(), signerTitle: title.trim(), version: a.version, confirm: ticks }); toast('Thank you — the agreement is signed'); qc.invalidateQueries({ queryKey: ['agreement'] }); onDone?.(); }
    catch (e: any) { toast(e.message, 'err'); qc.invalidateQueries({ queryKey: ['agreement'] }); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 sm:p-5 print:hidden">
      <h2 className="flex items-center gap-2 font-semibold text-slate-900"><FileSignature className="size-5 text-indigo-600" />Accept on behalf of the school</h2>
      <div className="space-y-2">{a.confirmations.map((c: string, i: number) => (
        <label key={i} className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-indigo-600" checked={ticks[i]} onChange={(e) => setTicks(ticks.map((t, j) => (j === i ? e.target.checked : t)))} />{c}</label>))}</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Your full name (as signature)"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" /></Field>
        <Field label="Your job title"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Principal, Director, Owner" /></Field>
      </div>
      <p className="text-xs text-slate-500">Accepting electronically has the same effect as a handwritten signature (UAE Federal Decree-Law No. 46 of 2021). Your name, job title, account, the date and time, your internet address and the exact text are recorded.</p>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={() => window.print()}><Printer className="size-4" />Print / save as PDF</Button>
        <Button disabled={!ready} loading={busy} onClick={accept}><ShieldCheck className="size-4" />I accept the agreement</Button>
      </div>
    </div>
  );
}

/** School area: until the administrator has accepted the current agreement, it is shown instead of the page. */
export function AgreementGate({ children }: { children: React.ReactNode }) {
  const q = useQuery({ queryKey: ['agreement'], queryFn: () => api.get<any>('/agreement'), staleTime: 5 * 60_000, retry: false });
  if (q.isLoading) return <PageLoader />;
  const a = q.data;
  if (!a || !a.required || a.signed) return <>{children}</>;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 p-5 text-white print:hidden">
        <h1 className="text-xl font-bold">📜 Please read and accept the school agreement</h1>
        <p className="mt-1 text-sm text-indigo-100">{a.history.length ? 'The agreement has been updated. ' : ''}Before using the school area, the school’s administrator accepts the service agreement once. It explains how student data is protected, how children are kept safe and the rules for everyone, under UAE law.</p>
      </div>
      <div className="max-h-[60vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:max-h-none print:overflow-visible print:border-0 print:shadow-none sm:p-8">
        <AgreementDoc title={a.title} version={a.version} sections={a.sections} />
      </div>
      <SignForm a={a} />
    </div>
  );
}

/** School area → Agreement: the text, the status and every signed version. */
export function SchoolAgreementPage() {
  const q = useQuery({ queryKey: ['agreement'], queryFn: () => api.get<any>('/agreement') });
  const [sign, setSign] = useState(false);
  if (!q.data) return <PageLoader />;
  const a = q.data;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className={cn('flex flex-wrap items-center gap-3 rounded-2xl p-4 print:hidden', a.signed ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900')}>
        <span className="text-2xl" aria-hidden>{a.signed ? '✅' : '📝'}</span>
        <div className="min-w-0 flex-1 text-sm">{a.signed
          ? <><b>Signed.</b> {a.history[0].signerName} ({a.history[0].signerTitle}) accepted version {a.version} on {new Date(a.history[0].acceptedAt).toLocaleString()}.</>
          : a.demo ? <>This is a demo school, so accepting is not required. Customers accept it before using the school area.</> : <>The current version ({a.version}) is not signed yet.</>}</div>
        <Button variant="secondary" onClick={() => window.print()}><Printer className="size-4" />Print</Button>
        {!a.signed && !sign && <Button onClick={() => setSign(true)}>Sign now</Button>}
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:border-0 print:p-0 print:shadow-none sm:p-8">
        <AgreementDoc title={a.title} version={a.version} sections={a.sections} />
      </div>
      {!a.signed && sign && <SignForm a={a} onDone={() => setSign(false)} />}
      {a.history.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 print:hidden">
          <h2 className="mb-2 font-semibold text-slate-900">Signed versions</h2>
          <ul className="divide-y divide-slate-100 text-sm">{a.history.map((h: any) => (
            <li key={h.id} className="flex flex-wrap items-center gap-2 py-2"><b>{h.version}</b>{h.current && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">current</span>}
              <span className="text-slate-500">{h.signerName} · {h.signerTitle} · {new Date(h.acceptedAt).toLocaleString()}</span>
              <Link href={`/agreement/${h.id}`} className="ml-auto font-medium text-indigo-700 hover:underline">Signed copy ›</Link></li>))}</ul>
        </div>)}
    </div>
  );
}
