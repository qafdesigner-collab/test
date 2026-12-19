'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink, FileSpreadsheet, FileText, Loader2, Search, UploadCloud, X, XCircle } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { uploadBig } from '@/lib/big-upload';
import { matchFile, type WaitingPart } from '@/lib/bulk-books';
import { Button, Card, EmptyState, ErrorBox, Input, PageLoader, Select, Spinner, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';

const NO_PDF = new Set(['CD', 'MOBILE_APP']); // these take a CD file or an app, added on the book's page
type Mode = 'FLIP' | 'PDF';
/** these parts are shown as cards (stack, slideshow, collage…) when “cards” is ticked */
const CARD_TYPES = new Set(['FLASHCARDS', 'DANGLERS', 'TEACHER_CARDS', 'POSTERS']);
type Job = { key: string; file: File; partId: string; state: 'ready' | 'sending' | 'done' | 'error'; pct: number; message?: string };

/** Every book part that has no file yet. Upload one by one, or drop many PDFs at once — they go to the right part by their names. */
export default function WaitingForFilesPage() {
  const qc = useQueryClient(); const toast = useToast();
  const [search, setSearch] = useState(''); const [term, setTerm] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(search), 300); return () => clearTimeout(t); }, [search]);
  const q = useQuery({ queryKey: ['waitingParts', term], queryFn: () => api.get<WaitingPart[]>(`/publishing/bulk/waiting${qs({ search: term })}`), placeholderData: keepPreviousData });
  const all = useQuery({ queryKey: ['waitingParts', ''], queryFn: () => api.get<WaitingPart[]>('/publishing/bulk/waiting') });
  const [mode, setModeState] = useState<Mode>('FLIP');
  useEffect(() => { try { const m = localStorage.getItem('kg-bulk-mode'); if (m === 'PDF' || m === 'FLIP') setModeState(m); } catch { /* private window */ } }, []);
  const setMode = (m: Mode) => { setModeState(m); try { localStorage.setItem('kg-bulk-mode', m); } catch { /* ignore */ } };
  const [cards, setCardsState] = useState(true);
  useEffect(() => { try { if (localStorage.getItem('kg-bulk-cards') === '0') setCardsState(false); } catch { /* private window */ } }, []);
  const setCards = (v: boolean) => { setCardsState(v); try { localStorage.setItem('kg-bulk-cards', v ? '1' : '0'); } catch { /* ignore */ } };
  const [jobs, setJobs] = useState<Job[]>([]); const [over, setOver] = useState(false); const [running, setRunning] = useState(false);
  const pdfParts = useMemo(() => (all.data ?? []).filter((p) => !NO_PDF.has(p.type)), [all.data]);

  const refresh = () => ['waitingParts', 'packages', 'package', 'edition'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  // one upload at a time: a file picked while another is uploading waits for it to finish
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const sendOne = (file: File, part: WaitingPart | string, onPct: (n: number) => void) => {
    const run = line.current.catch(() => undefined).then(() => sendNow(file, part, onPct));
    line.current = run; return run;
  };
  const sendNow = async (file: File, part: WaitingPart | string, onPct: (n: number) => void) => {
    onPct(0);
    const id = typeof part === 'string' ? part : part.id;
    const type = (typeof part === 'string' ? all.data?.find((p) => p.id === id) : part)?.type ?? '';
    await api.patch(`/publishing/components/${id}`, { displayMode: cards && CARD_TYPES.has(type) ? 'CARDS' : mode }).catch(() => undefined);
    const uploadId = await uploadBig(file, (p) => onPct(Math.min(99, p.pct)));
    return api.post<any>(`/publishing/components/${id}/book-pdf-from-upload`, { uploadId });
  };

  const addFiles = (files: FileList | File[]) => {
    const list = [...files];
    const pdfs = list.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    if (pdfs.length < list.length) toast(`${list.length - pdfs.length} file(s) skipped — only PDF files can be dropped here.`, 'err');
    setJobs((old) => {
      const taken = new Set(old.map((j) => j.partId).filter(Boolean));
      const next = pdfs.filter((f) => !old.some((j) => j.file.name === f.name && j.file.size === f.size)).map((f) => {
        const m = matchFile(f.name, pdfParts.filter((p) => !taken.has(p.id)));
        if (m) taken.add(m.id);
        return { key: `${f.name}-${f.size}-${Math.random()}`, file: f, partId: m?.id ?? '', state: 'ready' as const, pct: 0 };
      });
      return [...old, ...next];
    });
  };
  const upd = (key: string, p: Partial<Job>) => setJobs((js) => js.map((j) => (j.key === key ? { ...j, ...p } : j)));
  const uploadAll = async () => {
    setRunning(true); let ok = 0;
    for (const j of jobs.filter((x) => x.partId && (x.state === 'ready' || x.state === 'error'))) {
      upd(j.key, { state: 'sending', pct: 0, message: undefined });
      try { const r = await sendOne(j.file, j.partId, (n) => upd(j.key, { pct: n })); upd(j.key, { state: 'done', pct: 100, message: r?.pages ? `${r.pages} pages` : undefined }); ok++; }
      catch (e: any) { upd(j.key, { state: 'error', message: e.message }); }
    }
    setRunning(false); refresh();
    if (ok) toast(`${ok} file(s) uploaded`);
  };
  const ready = jobs.filter((j) => j.partId && j.state !== 'done').length;

  const groups = useMemo(() => {
    const m = new Map<string, WaitingPart[]>();
    for (const p of q.data ?? []) m.set(p.editionId, [...(m.get(p.editionId) ?? []), p]);
    return [...m.values()];
  }, [q.data]);
  const partLabel = (p: WaitingPart) => `${p.book} (${p.grade}) — ${p.part}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><Link href="/admin/books" className="text-sm text-slate-600 hover:text-slate-900">← Book packages</Link>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900">Waiting for files</h1>
          <p className="text-sm text-slate-500">Book parts with nothing uploaded yet. Schools don't see a part until it has its file.</p>
          <BackgroundWork /></div>
        <Link href="/admin/books/import" className="inline-flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><FileSpreadsheet className="size-4" />Bulk books from Excel</Link>
      </div>

      {/* drop many PDFs at once */}
      <Card className={cn('border-2 border-dashed p-5 transition', over ? 'border-brand-500 bg-brand-50' : 'border-slate-300')}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}>
        <div className="flex flex-wrap items-center gap-4">
          <span className="grid size-12 place-items-center rounded-2xl bg-brand-100 text-brand-700"><UploadCloud className="size-6" /></span>
          <div className="min-w-60 flex-1"><b className="text-slate-900">Drop many PDFs here</b>
            <p className="text-sm text-slate-600">Name each file after its book and part — for example <code className="rounded bg-slate-100 px-1">English Explorers - Student Book Part 1.pdf</code>, <code className="rounded bg-slate-100 px-1">english_explorers_SB2.pdf</code> or <code className="rounded bg-slate-100 px-1">Maths Adventures Workbook.pdf</code>. You can check and change every match before uploading.</p></div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 focus-within:ring-2 focus-within:ring-brand-400">
            <FileText className="size-4" />Choose PDFs<input type="file" multiple accept="application/pdf,.pdf" className="sr-only" onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }} /></label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 text-sm">
          <span className="font-medium text-slate-700">New PDFs show as:</span>
          <div role="radiogroup" aria-label="New PDFs show as" className="flex rounded-lg bg-white p-0.5 ring-1 ring-slate-200">
            {([['FLIP', '📖 Flipbook'], ['PDF', '📄 PDF pages']] as const).map(([m, l]) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={cn('rounded-md px-3 py-1 font-medium', mode === m ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-50')}>{l}</button>))}
          </div>
          <label className="flex items-center gap-1.5 font-medium text-slate-700"><input type="checkbox" checked={cards} onChange={(e) => setCards(e.target.checked)} className="size-4 rounded" />🃏 Flashcards, danglers, teacher cards and posters as cards</label>
          <span className="text-xs text-slate-500">You can change it for each part later on the book's page.</span>
        </div>
      </Card>

      {jobs.length > 0 && <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
          <b className="me-auto">{jobs.length} file(s) — {jobs.filter((j) => j.partId).length} matched</b>
          <Button variant="ghost" size="sm" disabled={running} onClick={() => setJobs((js) => js.filter((j) => j.state !== 'done'))}>Clear finished</Button>
          <Button onClick={uploadAll} loading={running} disabled={!ready}><UploadCloud className="size-4" />Upload {ready} file(s)</Button>
        </div>
        <ul className="divide-y divide-slate-100">{jobs.map((j) => {
          const taken = new Set(jobs.filter((x) => x.key !== j.key).map((x) => x.partId));
          return (
            <li key={j.key} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
              <span className="flex min-w-48 flex-1 items-center gap-2"><FileText className="size-4 shrink-0 text-red-500" /><span className="truncate" title={j.file.name}>{j.file.name}</span><span className="shrink-0 text-xs text-slate-500">{(j.file.size / 1048576).toFixed(1)} MB</span></span>
              <span aria-hidden className="text-slate-400">→</span>
              <Select aria-label={`Part for ${j.file.name}`} className={cn('w-full sm:w-96', !j.partId && 'border-amber-400 bg-amber-50')} value={j.partId} disabled={j.state === 'sending' || j.state === 'done'} onChange={(e) => upd(j.key, { partId: e.target.value })}>
                <option value="">— Choose the part (not found by name) —</option>
                {pdfParts.filter((p) => !taken.has(p.id) || p.id === j.partId).map((p) => <option key={p.id} value={p.id}>{partLabel(p)}</option>)}
                {j.state === 'done' && j.partId && !pdfParts.some((p) => p.id === j.partId) && <option value={j.partId}>Uploaded</option>}
              </Select>
              <span className="flex w-36 items-center justify-end gap-2">
                {j.state === 'sending' && <><Loader2 className="size-4 animate-spin text-brand-600" />{j.pct}%</>}
                {j.state === 'done' && <span className="flex items-center gap-1 text-emerald-700"><CheckCircle2 className="size-4" />Done{j.message ? ` · ${j.message}` : ''}</span>}
                {j.state === 'error' && <span className="flex items-center gap-1 text-red-700" title={j.message}><XCircle className="size-4" />Failed</span>}
                {(j.state === 'ready' || j.state === 'error') && <button type="button" aria-label={`Remove ${j.file.name}`} onClick={() => setJobs((js) => js.filter((x) => x.key !== j.key))} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="size-4" /></button>}
              </span>
              {j.state === 'error' && <p className="w-full text-xs text-red-700">{j.message}</p>}
            </li>);
        })}</ul>
      </Card>}

      <div className="relative max-w-md"><Search className="pointer-events-none absolute start-3 top-3 size-4 text-slate-500" />
        <Input aria-label="Search" placeholder="Search book, part, grade or subject…" className="ps-9" value={search} onChange={(e) => setSearch(e.target.value)} />
        {q.isFetching && <Spinner className="absolute end-3 top-3" />}</div>

      {q.error ? <ErrorBox error={q.error} /> : !q.data ? <PageLoader /> : !q.data.length ? (
        <EmptyState icon={<span className="text-4xl">🎉</span>} title={term ? 'Nothing found' : 'Every part has its file'}>{term ? 'Try another word.' : 'All book parts have something uploaded.'}</EmptyState>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-slate-600"><b>{q.data.length}</b> part(s) in <b>{groups.length}</b> book(s) are waiting{q.data.length >= 2000 ? ' (first 2000 shown)' : ''}.</p>
          {groups.map((parts) => { const b = parts[0]; return (
            <Card key={b.editionId} className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
                <span className="h-10 w-7 shrink-0 rounded-sm shadow-inner" style={{ background: b.coverColor }} aria-hidden />
                <div className="min-w-0 flex-1"><div className="truncate font-semibold text-slate-900">{b.book}</div>
                  <div className="text-xs text-slate-500">{[b.curriculum, b.grade, b.subject, b.edition].filter(Boolean).join(' · ')}</div></div>
                <Link href={`/admin/books/${b.bookId}`} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50"><ExternalLink className="size-4" />Open book</Link>
              </div>
              <ul className="divide-y divide-slate-100">{parts.map((p) => <PartRow key={p.id} p={p} onSend={sendOne} onDone={refresh} />)}</ul>
            </Card>); })}
        </div>
      )}
    </div>
  );
}

function PartRow({ p, onSend, onDone }: { p: WaitingPart; onSend: (f: File, p: WaitingPart, onPct: (n: number) => void) => Promise<any>; onDone: () => void }) {
  const toast = useToast(); const input = useRef<HTMLInputElement>(null); const [pct, setPct] = useState<number | null>(null);
  const pick = async (f?: File) => {
    if (!f) return; setPct(-1); // waiting in line until the uploads before it are done
    try { const r = await onSend(f, p, setPct); toast(`${p.part} of ${p.book}: uploaded${r?.pages ? ` — ${r.pages} pages` : ''}`); onDone(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setPct(null); }
  };
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
      <span className="min-w-40 flex-1 font-medium text-slate-800">{p.part}</span>
      {NO_PDF.has(p.type) ? <Link href={`/admin/books/${p.bookId}`} className="text-sm font-medium text-brand-700 hover:underline">{p.type === 'CD' ? 'Add the CD file on the book page' : 'Add the app on the book page'} →</Link> : <>
        {pct !== null && <span className="text-xs text-slate-600">{pct < 0 ? '⏳ waiting — one file at a time' : `${pct}%`}</span>}
        <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; pick(f); }} />
        <Button size="sm" variant="secondary" loading={pct !== null} onClick={() => input.current?.click()}><UploadCloud className="size-4" />Upload PDF</Button></>}
    </li>
  );
}

/** After uploads the server makes each PDF smaller and reads its text — one book at a time, so it never overloads. */
function BackgroundWork() {
  const q = useQuery({ queryKey: ['bulkBackground'], queryFn: () => api.get<{ running: number; waiting: number }>('/publishing/bulk/background'), refetchInterval: (x) => ((x.state.data?.running ?? 0) + (x.state.data?.waiting ?? 0) > 0 ? 4000 : 20000) });
  const d = q.data; if (!d || d.running + d.waiting === 0) return null;
  return <p role="status" className="mt-2 inline-flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm text-amber-900 ring-1 ring-amber-200">
    <Loader2 className="size-4 animate-spin" />Preparing uploaded books one at a time: {d.running} now{d.waiting ? `, ${d.waiting} waiting` : ''}. You can keep working.</p>;
}
