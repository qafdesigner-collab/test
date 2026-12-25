'use client';
import Link from 'next/link';
import { BookCover } from '@/components/book-cover';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, Boxes, FileSpreadsheet, Library, Plus, RotateCcw, Search, Send, UploadCloud, X } from 'lucide-react';
import { useMoney } from '@/lib/company';
import { api, fmtDate, qs } from '@/lib/api';
import { COVER_COLORS, useGrades, useSubjects } from '@/lib/catalog';
import { CurriculumGradePicker, CurriculumSelect, GradeOptions } from '@/components/curriculum';
import { Badge, Button, Card, Dialog, EmptyState, ErrorBox, Field, Input, Pagination, Select, Spinner, StatusBadge, Textarea, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';

const EXTRAS = [
  { type: 'HOMEWORK_BOOK', title: 'Homework Book' }, { type: 'TEACHER_GUIDE', title: 'Teacher Guide' }, { type: 'FLASHCARDS', title: 'Flashcards' },
  { type: 'TEACHER_CARDS', title: 'Teacher Cards' }, { type: 'DANGLERS', title: 'Danglers' }, { type: 'CD', title: 'CD' }, { type: 'MOBILE_APP', title: 'Mobile App' },
];

function NewPackageDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const subjects = useSubjects(); const router = useRouter(); const toast = useToast(); const qc = useQueryClient();
  const year = new Date().getFullYear();
  const [f, setF] = useState({ title: '', gradeId: '', subjectId: '', description: '', coverColor: COVER_COLORS[0], editionLabel: `${year} Edition`, editionYear: year, standardStructure: true, parts: 3, extras: EXTRAS.map((x) => x.type) as string[] });
  const m = useMutation({
    mutationFn: () => api.post('/publishing/packages', f),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['packages'] }); qc.invalidateQueries({ queryKey: ['stats'] }); toast(`“${r.title}” created`); router.push(`/admin/books/${r.id}`); },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New book package" description="A package groups everything sold for one book: student book parts, homework book and resources.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <Field label="Title"><Input required minLength={2} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="KG English" autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
        </div>
        <CurriculumGradePicker required gradeId={f.gradeId} onChange={(gradeId) => setF({ ...f, gradeId })} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Subject"><Select required value={f.subjectId} onChange={(e) => setF({ ...f, subjectId: e.target.value })}><option value="">Select…</option>{subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        </div>
        <Field label="Description"><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Cover colour">
          <div className="flex flex-wrap gap-2">{COVER_COLORS.map((c) => (
            <button type="button" key={c} onClick={() => setF({ ...f, coverColor: c })} aria-label={`Colour ${c}`} aria-pressed={f.coverColor === c}
              className={cn('focus-ring size-8 rounded-full ring-offset-2', f.coverColor === c && 'ring-2 ring-slate-900')} style={{ background: c }} />))}</div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="First edition"><Input required value={f.editionLabel} onChange={(e) => setF({ ...f, editionLabel: e.target.value })} /></Field>
          <Field label="Edition year"><Input required type="number" min={1990} max={2100} value={f.editionYear} onChange={(e) => setF({ ...f, editionYear: Number(e.target.value) })} /></Field>
        </div>
        <div className="rounded-lg border border-slate-200 p-3 text-sm">
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 size-4" checked={f.standardStructure} onChange={(e) => setF({ ...f, standardStructure: e.target.checked })} />
            <span><span className="font-medium text-slate-800">Start with ready-made parts</span><br />
              <span className="text-slate-500">Tick only what this book has. You can add, rename or remove parts later too.</span></span>
          </label>
          {f.standardStructure && (
            <div className="mt-3 space-y-3 pl-7">
              <label className="flex items-center gap-2">Student Book parts:
                <Input type="number" min={0} max={6} value={f.parts} onChange={(e) => setF({ ...f, parts: Math.max(0, Math.min(6, Number(e.target.value))) })} className="h-8 w-20" aria-label="Number of student book parts" />
                <span className="text-xs text-slate-500">{f.parts > 0 ? Array.from({ length: f.parts }, (_, i) => `Part ${i + 1}`).join(', ') : 'none'}</span></label>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                {EXTRAS.map((x) => (
                  <label key={x.type} className="flex items-center gap-2">
                    <input type="checkbox" className="size-4" checked={f.extras.includes(x.type)}
                      onChange={(e) => setF({ ...f, extras: e.target.checked ? [...f.extras, x.type] : f.extras.filter((t) => t !== x.type) })} />{x.title}</label>
                ))}
              </div>
            </div>
          )}
        </div>
        {m.error && <ErrorBox error={m.error} />}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" loading={m.isPending}>Create package</Button></div>
      </form>
    </Dialog>
  );
}

const FILTER_KEY = 'kg-books-filters';
const START = { search: '', curriculumId: '', gradeId: '', subjectId: '', status: 'CURRENT', page: 1, pageSize: 12 };
type Picked = { id: string; title: string; status: string; publishedEditionId: string | null; draftEditionId: string | null; gradeId: string };

function BooksPage() {
  const params = useSearchParams(); const router = useRouter(); const qc = useQueryClient(); const toast = useToast();
  const grades = useGrades(); const subjects = useSubjects();
  // the filters are remembered on this device: going into a book and back keeps them; Reset clears them
  const [filters, setFilters] = useState(START); const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState('');
  useEffect(() => {
    try { const saved = JSON.parse(localStorage.getItem(FILTER_KEY) ?? 'null'); if (saved) { setFilters({ ...START, ...saved }); setSearch(saved.search ?? ''); } } catch { /* private window */ }
    setLoaded(true);
  }, []);
  useEffect(() => { if (loaded) try { localStorage.setItem(FILTER_KEY, JSON.stringify(filters)); } catch { /* ignore */ } }, [filters, loaded]);
  const [newOpen, setNewOpen] = useState(params.get('new') === '1');
  useEffect(() => { if (!loaded) return; const t = setTimeout(() => setFilters((f) => (f.search === search ? f : { ...f, search, page: 1 })), 300); return () => clearTimeout(t); }, [search, loaded]);
  const q = useQuery({ queryKey: ['packages', filters], queryFn: () => api.get(`/publishing/packages${qs(filters)}`), placeholderData: keepPreviousData, enabled: loaded });
  const setF = (k: string) => (e: React.ChangeEvent<HTMLSelectElement>) => setFilters({ ...filters, [k]: e.target.value, page: 1 });
  const changed = JSON.stringify({ ...filters, page: 1, pageSize: 12 }) !== JSON.stringify({ ...START });
  const reset = () => { setFilters({ ...START, pageSize: filters.pageSize }); setSearch(''); };

  // ticked books (kept while moving between pages) and what to do with all of them
  const [picked, setPicked] = useState<Map<string, Picked>>(new Map());
  const toggle = (p: any) => setPicked((m) => { const n = new Map(m); if (n.has(p.id)) n.delete(p.id); else n.set(p.id, p); return n; });
  const pageItems: any[] = q.data?.items ?? [];
  const allOnPage = pageItems.length > 0 && pageItems.every((p) => picked.has(p.id));
  const tickPage = () => setPicked((m) => { const n = new Map(m); for (const p of pageItems) { if (allOnPage) n.delete(p.id); else n.set(p.id, p); } return n; });
  const [busy, setBusy] = useState(''); const [report, setReport] = useState<any>(null); const [bundle, setBundle] = useState(false);
  const bulk = async (action: 'publish' | 'archive' | 'restore') => {
    setBusy(action);
    try {
      const r = await api.post<any>('/publishing/packages/bulk', { ids: [...picked.keys()], action });
      ['packages', 'products', 'stats'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      if (r.failed) setReport({ action, ...r }); else toast(`${r.done} book${r.done === 1 ? '' : 's'}: ${action === 'publish' ? 'published' : action === 'archive' ? 'archived' : 'restored'}`);
      setPicked(new Map());
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  };
  const list = [...picked.values()];
  return (
    <div className={cn('space-y-6', picked.size > 0 && 'pb-24')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-semibold text-slate-900">Book packages</h1><p className="text-sm text-slate-500">Create books, arrange parts, units and lessons, and attach teaching resources. Tick books to publish them together or make a bundle.</p></div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/books/waiting" className="inline-flex h-10 items-center gap-2 rounded-xl bg-amber-50 px-3 text-sm font-semibold text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100"><UploadCloud className="size-4" />Waiting for files</Link>
          <Link href="/admin/books/import" className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"><FileSpreadsheet className="size-4" />Bulk books from Excel</Link>
          <Button onClick={() => setNewOpen(true)}><Plus className="size-4" />New book package</Button>
        </div>
      </div>
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <div className="relative min-w-56 flex-1"><Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-500" />
          <Input aria-label="Search" placeholder="Search title or description…" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <CurriculumSelect className="w-52" value={filters.curriculumId} onChange={(v) => setFilters({ ...filters, curriculumId: v, gradeId: '', page: 1 })} />
        <Select aria-label="Grade" className="w-40" value={filters.gradeId} onChange={setF('gradeId')} disabled={!filters.curriculumId}><option value="">{filters.curriculumId ? 'All grades' : 'Grade: pick a curriculum'}</option>
          <GradeOptions grades={(grades.data ?? []).filter((g) => g.curriculumId === filters.curriculumId)} /></Select>
        <Select aria-label="Subject" className="w-48" value={filters.subjectId} onChange={setF('subjectId')}><option value="">All subjects</option>{subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        <Select aria-label="Status" className="w-48" value={filters.status} onChange={setF('status')}><option value="CURRENT">Draft & published</option><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option><option value="ARCHIVED">Archived</option><option value="">All, with archived</option></Select>
        <Select aria-label="Books per page" className="w-36" value={String(filters.pageSize)} onChange={(e) => setFilters({ ...filters, pageSize: Number(e.target.value), page: 1 })}>
          {[12, 24, 48, 96].map((n) => <option key={n} value={n}>{n} per page</option>)}</Select>
        {changed && <Button type="button" size="sm" variant="ghost" onClick={reset}><RotateCcw className="size-4" />Reset filters</Button>}
        {filters.status === 'CURRENT' && (q.data?.archived ?? 0) > 0 && <button type="button" onClick={() => setFilters({ ...filters, status: 'ARCHIVED', page: 1 })} className="text-sm text-slate-600 underline-offset-2 hover:text-brand-700 hover:underline">🗄 {q.data.archived} archived book{q.data.archived === 1 ? '' : 's'} hidden — show</button>}
        {q.isFetching && <Spinner className="self-center" />}
      </Card>
      {q.error ? <ErrorBox error={q.error} /> : !q.data ? <div className="h-40" /> : q.data.items.length === 0 ? (
        <EmptyState icon={<Library className="size-10" />} title="No book packages found">Try different filters{changed ? <> or <button type="button" className="font-medium text-brand-700 underline" onClick={reset}>reset them</button></> : ''}, or create a new package.</EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
            <label className="inline-flex cursor-pointer items-center gap-2"><input type="checkbox" className="size-4 accent-brand-600" checked={allOnPage} onChange={tickPage} />Tick all {pageItems.length} on this page</label>
            <span>{q.data.total} book{q.data.total === 1 ? '' : 's'}</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {q.data.items.map((p: any) => (
              <div key={p.id} className={cn('relative overflow-hidden rounded-xl border bg-white shadow-sm transition hover:shadow-md', picked.has(p.id) ? 'border-brand-500 ring-2 ring-brand-200' : 'border-slate-200')}>
                <label className="absolute right-2 top-2 z-10 grid size-9 cursor-pointer place-items-center rounded-lg bg-white/90 ring-1 ring-slate-200 hover:bg-white" title="Tick to publish together or make a bundle">
                  <input type="checkbox" className="size-4 accent-brand-600" checked={picked.has(p.id)} onChange={() => toggle(p)} aria-label={`Tick ${p.title}`} /></label>
                <Link href={`/admin/books/${p.id}`} className="focus-ring block">
                  <div className="flex gap-4 border-b border-slate-100 p-4 pr-12">
                    <BookCover url={p.coverUrl} color={p.coverColor} title={p.title} className="aspect-[3/4] w-16 shrink-0 rounded-md text-[9px] shadow" label={!p.coverUrl} />
                    <div className="min-w-0 flex-1"><span className="block text-lg font-semibold text-slate-900">{p.title}</span><StatusBadge status={p.status} /></div>
                  </div>
                  <div className="space-y-2 p-4">
                    <div className="flex flex-wrap gap-1.5"><Badge>{p.curriculum} · {p.grade.name}</Badge><Badge tone="info">{p.subject.name}</Badge></div>
                    <p className="line-clamp-2 min-h-10 text-sm text-slate-500">{p.description || 'No description'}</p>
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>{p.latestEdition} · {p.editionCount} edition{p.editionCount === 1 ? '' : 's'} · {p.resourceCount} resources</span><span>{fmtDate(p.updatedAt).split(',')[0]}</span>
                    </div>
                  </div>
                </Link>
              </div>
            ))}
          </div>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={(page) => setFilters({ ...filters, page })} />
        </>
      )}
      {picked.size > 0 && (
        <div role="region" aria-label="Ticked books" className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-4px_20px_rgba(15,23,42,.08)] backdrop-blur md:left-64">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2">
            <span className="mr-2 font-semibold text-slate-900">{picked.size} book{picked.size === 1 ? '' : 's'} ticked</span>
            <Button size="sm" loading={busy === 'publish'} disabled={!!busy || !list.some((p) => p.draftEditionId)} onClick={() => bulk('publish')} title="Publishes each book's newest draft edition"><Send className="size-4" />Publish</Button>
            <Button size="sm" variant="secondary" disabled={!!busy || list.filter((p) => p.publishedEditionId).length < 2} onClick={() => setBundle(true)} title="Needs at least two published books"><Boxes className="size-4" />Make a bundle</Button>
            <Button size="sm" variant="secondary" loading={busy === 'archive'} disabled={!!busy || !list.some((p) => p.status !== 'ARCHIVED')} onClick={() => bulk('archive')}><Archive className="size-4" />Archive</Button>
            {list.some((p) => p.status === 'ARCHIVED') && <Button size="sm" variant="secondary" loading={busy === 'restore'} disabled={!!busy} onClick={() => bulk('restore')}><ArchiveRestore className="size-4" />Restore</Button>}
            <Button size="sm" variant="ghost" onClick={() => setPicked(new Map())}><X className="size-4" />Clear</Button>
          </div>
        </div>)}
      {report && <Dialog open onOpenChange={() => setReport(null)} title={`${report.done} done, ${report.failed} not done`} description="Books that could not be done are listed with the reason.">
        <ul className="max-h-[50vh] space-y-1 overflow-y-auto text-sm">{report.results.map((r: any) => (
          <li key={r.id} className="flex gap-2"><span>{r.ok ? '✅' : '⚠️'}</span><span className="font-medium">{r.title}</span><span className="text-slate-500">— {r.message}</span></li>))}</ul>
        <div className="mt-4 flex justify-end"><Button onClick={() => setReport(null)}>OK</Button></div></Dialog>}
      {bundle && <BundleDialog books={list} onClose={() => setBundle(false)} onDone={() => setPicked(new Map())} />}
      {newOpen && <NewPackageDialog open={newOpen} onOpenChange={(o) => { setNewOpen(o); if (!o && params.get('new')) router.replace('/admin/books'); }} />}
    </div>
  );
}

/** One product (bundle) from the ticked books: schools buying it get every book in it. */
function BundleDialog({ books, onClose, onDone }: { books: Picked[]; onClose: () => void; onDone: () => void }) {
  const router = useRouter(); const toast = useToast(); const qc = useQueryClient(); const money = useMoney();
  const ok = books.filter((b) => b.publishedEditionId); const skipped = books.filter((b) => !b.publishedEditionId);
  const oneGrade = ok.length && ok.every((b) => b.gradeId === ok[0].gradeId) ? ok[0].gradeId : '';
  const [f, setF] = useState({ name: '', sku: '', price: '', gradeId: oneGrade });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<any>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await api.post<any>('/commerce/products', { kind: 'BUNDLE', name: f.name.trim(), sku: f.sku.trim(), gradeId: f.gradeId || undefined, priceMinor: f.price === '' ? undefined : Math.round(Number(f.price) * 100), editionIds: ok.map((b) => b.publishedEditionId) });
      qc.invalidateQueries({ queryKey: ['products'] }); toast(`Bundle “${f.name}” made with ${ok.length} books — check it and put it on sale`); onDone(); router.push(`/admin/products/${r.id}`);
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={onClose} wide title={`Make a bundle of ${ok.length} books`} description="One product with all these books: a school that buys one seat gets every book in it. It is saved as a draft for you to check and put on sale.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <ul className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">{ok.map((b) => <li key={b.id}><Badge>📘 {b.title}</Badge></li>)}</ul>
        {skipped.length > 0 && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Not included — not published yet: {skipped.map((b) => b.title).join(', ')}</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Bundle name" className="sm:col-span-2"><Input required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Grade 1 Complete Bundle" autoFocus /></Field>
          <Field label="Code (SKU)"><Input required pattern="[A-Za-z0-9._\-]{2,40}" value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value.toUpperCase().replace(/\s+/g, '-') })} placeholder="G1-BUNDLE" /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2"><CurriculumGradePicker allowEmpty gradeId={f.gradeId} onChange={(gradeId) => setF({ ...f, gradeId })} /></div>
          <Field label={`Price per student seat (${money.finance.currency})`} hint="Optional"><Input type="number" min={0} step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        </div>
        {err && <ErrorBox error={err} />}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy} disabled={ok.length < 2}>Make the bundle</Button></div>
      </form>
    </Dialog>
  );
}
export default function Page() { return <Suspense><BooksPage /></Suspense>; }
