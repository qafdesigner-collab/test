'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { Download, FileImage, MonitorPlay, Presentation, Search, Send, Sparkles, X } from 'lucide-react';
import { api, fmtDate, fmtMoney } from '@/lib/api';
import { useBranding } from '@/lib/branding';
import { PART_ICON, presentDeck, printDeck } from '@/lib/book-deck';
import { renderPages, suggestPages, type PageShot } from '@/lib/book-pages';
import { downloadDeckPptx } from '@/lib/pptx-write';
import { PageHeader } from '@/components/common';
import { hasRole, useMe } from '@/lib/session';
import { Badge, Button, Card, ErrorBox, Input, PageLoader, Select, Spinner, Textarea, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';

type Turn = { role: 'user' | 'assistant'; text: string };
const QUESTIONS = ['Who is the author and what is the series?', 'Give me the scope and sequence', 'Which standards and curriculum does it follow?', 'What is in the complete package?',
  'Explain the homework book, danglers, posters and CD', 'Why should a school choose this book?', 'Write a short message to a principal about this book'];
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
const toHtml = (t: string) => esc(t).split('\n').map((l) => {
  const h = /^#{1,4}\s+(.*)/.exec(l); if (h) return `<h3 class="mt-2 font-semibold">${h[1]}</h3>`;
  const b = l.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  if (/^\s*[-*•]\s+/.test(l)) return `<li class="ml-5 list-disc">${b.replace(/^\s*[-*•]\s+/, '')}</li>`;
  return b.trim() ? `<p class="mb-1.5">${b}</p>` : '';
}).join('');

/** Sales → Book guide: everything about a book, questions answered by the AI, and a complete introduction to present or download. */
export default function BookGuidePage() {
  const books = useQuery({ queryKey: ['guide-books'], queryFn: () => api.get<any[]>('/guide/books') });
  const [id, setId] = useState(''); const [find, setFind] = useState('');
  useEffect(() => { const q = new URLSearchParams(location.search).get('book'); if (q) setId(q); }, []);
  const shown = useMemo(() => (books.data ?? []).filter((b) => `${b.title} ${b.grade} ${b.subject} ${b.curriculum ?? ''}`.toLowerCase().includes(find.toLowerCase())), [books.data, find]);
  if (books.error) return <ErrorBox error={books.error} />;
  if (!books.data) return <PageLoader />;
  return (
    <div className="space-y-6">
      <PageHeader title="Book guide" sub="Choose a book: see everything in it, ask the AI any question about it, and make a complete introduction to present or send as a PDF." />
      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        {id && (
          <label className="flex items-center gap-2 text-sm lg:hidden"><span className="font-medium text-slate-700">Book</span>
            <Select className="flex-1" value={id} onChange={(e) => { setId(e.target.value); history.replaceState(null, '', `?book=${e.target.value}`); }}>
              {books.data.map((b) => <option key={b.id} value={b.id}>{b.title} — {b.grade}</option>)}
            </Select></label>)}
        <Card className={cn('h-fit p-3 lg:sticky lg:top-20', id && 'hidden lg:block')}>
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-400" /><Input aria-label="Find a book" placeholder="Find a book…" className="pl-9" value={find} onChange={(e) => setFind(e.target.value)} /></div>
          <ul className="mt-2 max-h-[22rem] space-y-1 overflow-y-auto lg:max-h-[calc(100vh-12rem)]">
            {shown.map((b) => (
              <li key={b.id}><button type="button" onClick={() => { setId(b.id); history.replaceState(null, '', `?book=${b.id}`); }}
                className={cn('w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50', id === b.id && 'bg-brand-50 ring-1 ring-brand-200')}>
                <div className="font-medium text-slate-900">{b.title}</div>
                <div className="text-xs text-slate-500">{[b.grade, b.subject, b.curriculum].filter(Boolean).join(' · ')}{b.introAt && ' · ✨'}</div>
              </button></li>))}
            {!shown.length && <li className="px-3 py-4 text-sm text-slate-500">No book found.</li>}
          </ul>
        </Card>
        {id ? <Guide key={id} id={id} /> : (
          <Card className="flex min-h-64 flex-col items-center justify-center gap-2 p-8 text-center">
            <div className="text-5xl">📚</div><div className="text-lg font-semibold text-slate-900">Choose a book</div>
            <p className="max-w-md text-sm text-slate-500">You will see its parts, units and lessons, and you can ask the AI about the author, scope and sequence, standards or anything else.</p>
          </Card>)}
      </div>
    </div>
  );
}

function Guide({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['guide', id], queryFn: () => api.get<any>(`/guide/books/${id}`) });
  const qc = useQueryClient(); const toast = useToast(); const brand = useBranding();
  const [making, setMaking] = useState(false);
  // pictures of the book's pages for the presentation: made the first time they are needed, then kept
  const [shots, setShots] = useState<PageShot[] | null>(null); const [off, setOff] = useState<Set<string>>(new Set());
  const [shooting, setShooting] = useState(''); const [busy, setBusy] = useState<'' | 'present' | 'pdf' | 'pptx'>('');
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  const { facts: f, intro, aiLive } = q.data; const b = f.book;
  const make = async () => {
    setMaking(true);
    try { const r = await api.post<any>(`/guide/books/${id}/introduction`, {}); qc.setQueryData(['guide', id], { ...q.data, ...r, madeBy: 'you' }); qc.invalidateQueries({ queryKey: ['guide-books'] }); toast('Introduction ready'); }
    catch (e: any) { toast(e.message, 'err'); } finally { setMaking(false); }
  };
  const key = (s: PageShot) => `${s.componentId}:${s.page}`;
  const takeShots = async (): Promise<PageShot[]> => {
    if (shots) return shots;
    const picks = suggestPages(f); if (!picks.length) { setShots([]); return []; }
    setShooting(`Taking pictures of the pages… 0 / ${picks.length}`);
    try { const r = await renderPages(picks, (n, all) => setShooting(`Taking pictures of the pages… ${n} / ${all}`)); setShots(r); return r; }
    finally { setShooting(''); }
  };
  const deckData = async () => ({ facts: f, intro, pages: (await takeShots()).filter((s) => !off.has(key(s))) });
  const run = async (what: 'present' | 'pdf' | 'pptx') => {
    setBusy(what);
    try {
      const d = await deckData();
      if (what === 'present') presentDeck(d, brand); else if (what === 'pdf') printDeck(d, brand);
      else { await downloadDeckPptx(d, brand); toast('PowerPoint saved — open it in PowerPoint, Keynote or Google Slides and change anything you like'); }
    } catch (e: any) { toast(e.message || 'Could not make the presentation', 'err'); } finally { setBusy(''); }
  };
  return (
    <div className="min-w-0 space-y-6">
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-5 bg-gradient-to-br from-brand-700 via-brand-600 to-brand-500 p-5 text-white sm:flex-row sm:items-center">
          {b.coverUrl ? <img src={`${b.coverUrl}${b.coverUrl.includes('?') ? '&' : '?'}w=320`} alt="" className="h-40 w-auto self-start rounded-lg bg-white shadow-xl sm:self-center" /> : <div className="text-6xl">📚</div>}
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-white/80">{[b.grade, b.subject, b.curriculum].filter(Boolean).join(' · ')}
              {f.language && <span className="ml-2 rounded-full bg-white/15 px-2 py-0.5 text-xs" title={f.language.from === 'pages' ? 'Found from the book’s pages' : f.language.from === 'subject' ? 'From the subject or title' : 'No other language found'}>🌐 {f.language.name}{f.language.code !== 'en' ? ` · ${f.language.native}` : ''}</span>}</div>
            <h2 className="text-2xl font-bold sm:text-3xl">{b.title}</h2>
            {intro?.tagline ? <p className="mt-1 text-white/90">{intro.tagline}</p> : b.description ? <p className="mt-1 line-clamp-2 text-white/90">{b.description}</p> : null}
            {f.edition && <div className="mt-1 text-xs text-white/75">{f.edition.label} · {f.edition.year}{f.edition.status !== 'PUBLISHED' && ' · not published yet'}</div>}
            <div className="mt-3 flex flex-wrap gap-2">
              {[[f.totals.parts, 'parts'], [f.totals.units, 'units'], [f.totals.lessons, 'lessons'], [f.totals.pages, 'pages'], [f.totals.resources, 'resources'], [f.totals.games, 'games']].filter(([n]) => n > 0).map(([n, w]) => (
                <span key={w} className="rounded-full bg-white/15 px-3 py-1 text-sm"><b>{n}</b> {w}</span>))}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 p-4">
          <Button onClick={make} loading={making} disabled={!aiLive} title={aiLive ? undefined : 'No AI service is connected'}><Sparkles className="size-4" />{intro ? 'Make the introduction again' : 'Make a complete introduction (AI)'}</Button>
          <Button variant="secondary" onClick={() => run('present')} loading={busy === 'present'} disabled={!!busy}><MonitorPlay className="size-4" />Present</Button>
          <Button variant="secondary" onClick={() => run('pdf')} loading={busy === 'pdf'} disabled={!!busy}><Download className="size-4" />PDF / Print</Button>
          <Button variant="secondary" onClick={() => run('pptx')} loading={busy === 'pptx'} disabled={!!busy}><Presentation className="size-4" />PowerPoint (.pptx)</Button>
          <span className="text-xs text-slate-500" role="status">{shooting ? shooting : making ? 'The AI is reading the book… this can take a minute.' : intro ? `Introduction made ${q.data.madeAt ? fmtDate(q.data.madeAt) : ''}${q.data.madeBy ? ` by ${q.data.madeBy}` : ''}` : aiLive ? 'Without it, the presentation shows the book facts only.' : 'No AI is connected: the presentation shows the book facts only.'}</span>
        </div>
      </Card>

      <PagesCard facts={f} shots={shots} off={off} setOff={setOff} take={takeShots} busy={!!shooting} setShots={setShots} pageKey={key} />

      <AboutEditor id={id} about={q.data.about} aiLive={aiLive} lang={f.language} />

      {intro && <Intro intro={intro} lang={f.language} />}

      <section aria-labelledby="pkg-h" className="space-y-3">
        <h3 id="pkg-h" className="text-lg font-semibold text-slate-900">What is in the package</h3>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {f.parts.map((p: any) => (
            <Card key={p.id} className="flex gap-3 p-4">
              <div className="text-3xl leading-none" aria-hidden>{PART_ICON[p.type] ?? '📦'}</div>
              <div className="min-w-0">
                <div className="text-xs font-semibold uppercase tracking-wide text-brand-700">{p.label}</div>
                <div className="font-medium text-slate-900">{p.title}</div>
                <div className="text-xs text-slate-500">{[p.pages && `${p.pages} pages`, p.units && `${p.units} units`, p.lessons && `${p.lessons} lessons`, p.cdUnits && `${p.cdUnits} interactive units`].filter(Boolean).join(' · ') || (p.uploaded ? 'Uploaded' : 'Nothing uploaded yet')}</div>
                {p.visibleTo === 'TEACHER' && <Badge tone="info" className="mt-1">For teachers</Badge>}
              </div>
            </Card>))}
          {!f.parts.length && <p className="text-sm text-slate-500">No parts added yet.</p>}
        </div>
        {(f.resources.length > 0 || f.products.length > 0) && (
          <div className="grid gap-3 md:grid-cols-2">
            {f.resources.length > 0 && <Card className="p-4"><div className="mb-2 text-sm font-semibold text-slate-900">Teaching resources</div>
              <ul className="space-y-1 text-sm text-slate-700">{f.resources.map((r: any) => <li key={r.type}><b>{r.n}</b> {String(r.type).toLowerCase().replace(/_/g, ' ')}{r.n > 1 ? 's' : ''} <span className="text-xs text-slate-500">— {r.examples.filter(Boolean).slice(0, 3).join(', ')}</span></li>)}</ul></Card>}
            {f.products.length > 0 && <Card className="p-4"><div className="mb-2 text-sm font-semibold text-slate-900">Sold as</div>
              <ul className="space-y-1 text-sm text-slate-700">{f.products.map((p: any) => <li key={p.sku} className="flex justify-between gap-3"><span>{p.name} {p.kind === 'BUNDLE' && <Badge tone="info">Bundle</Badge>}</span><b className="whitespace-nowrap">{fmtMoney(p.priceMinor, p.currency ?? undefined)}</b></li>)}</ul></Card>}
          </div>)}
      </section>

      <Ask id={id} live={aiLive} />

      {f.scope.length > 0 && (
        <section aria-labelledby="ss-h" className="space-y-3">
          <h3 id="ss-h" className="text-lg font-semibold text-slate-900">Scope and sequence</h3>
          <p className="text-sm text-slate-500">Units or lessons not right? Super admins and editors: open <Link href={`/admin/books/${id}`} className="font-medium text-brand-700 underline">the book</Link>, and under each part press “Read again carefully”, then “Replace contents with these”.</p>
          {f.scope.map((s: any) => (
            <details key={s.part} className="group rounded-xl border border-slate-200 bg-white" open={f.scope.length === 1}>
              <summary className="cursor-pointer list-none px-4 py-3 font-medium text-slate-900">{PART_ICON[s.type] ?? '📦'} {s.part} <span className="text-sm font-normal text-slate-500">· {s.units.length} units</span></summary>
              <ol className="divide-y divide-slate-100 border-t border-slate-100">
                {s.units.map((u: any) => (
                  <li key={u.number} className="px-4 py-2.5 text-sm">
                    <div className="font-medium text-slate-900">Unit {u.number}: {u.title}</div>
                    {u.lessons.length > 0 && <div className="mt-0.5 text-slate-600">{u.lessons.map((l: any) => l.title).join(' · ')}</div>}
                  </li>))}
              </ol>
            </details>))}
        </section>)}
    </div>
  );
}

/** The book's pages shown in the presentation (PDF and PowerPoint too): suggested ones, which can be removed, and any page added. */
function PagesCard({ facts, shots, off, setOff, take, busy, setShots, pageKey }: { facts: any; shots: PageShot[] | null; off: Set<string>; setOff: (s: Set<string>) => void;
  take: () => Promise<PageShot[]>; busy: boolean; setShots: (s: PageShot[]) => void; pageKey: (s: PageShot) => string }) {
  const toast = useToast();
  const parts = (facts.parts as any[]).filter((p) => p.hasPdf && p.pages > 0);
  const [part, setPart] = useState(parts[0]?.id ?? ''); const [num, setNum] = useState(''); const [adding, setAdding] = useState(false);
  if (!parts.length) return null;
  const add = async () => {
    const p = parts.find((x) => x.id === part); const n = Number(num);
    if (!p || !(n >= 1 && n <= p.pages)) { toast(`Type a page number from 1 to ${p?.pages ?? 1}`, 'err'); return; }
    setAdding(true);
    try {
      const cur = await take();
      if (cur.some((s) => s.componentId === p.id && s.page === n)) { toast('That page is already in'); return; }
      const [s] = await renderPages([{ componentId: p.id, part: p.title, type: p.type, page: n, label: `${p.title}` }]);
      if (!s) { toast('That page could not be drawn', 'err'); return; }
      setShots([...cur, s]); setNum('');
    } finally { setAdding(false); }
  };
  const on = shots?.filter((s) => !off.has(pageKey(s))).length ?? 0;
  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 text-lg font-semibold text-slate-900"><FileImage className="size-5 text-brand-600" />Pages of the book in the presentation</h3>
          <p className="text-sm text-slate-500">Pictures of the inside pages go on “Inside the book” slides — in Present, the PDF and the PowerPoint. The start of the units is chosen for you; remove any or add a page.</p>
        </div>
        {!shots && <Button variant="secondary" onClick={() => take().catch((e) => toast(e.message, 'err'))} loading={busy}>Show the pages</Button>}
      </div>
      {shots && <>
        {shots.length ? <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">{shots.map((s) => { const k = pageKey(s); const out = off.has(k); return (
          <li key={k} className={cn('relative rounded-lg border p-1.5 text-center', out ? 'border-dashed border-slate-300 opacity-45' : 'border-brand-200 bg-brand-50/40')}>
            <img src={s.img} alt={`${s.part}, page ${s.page}`} className="mx-auto h-32 w-auto rounded bg-white object-contain shadow-sm" />
            <div className="mt-1 truncate text-xs font-medium text-slate-800" title={s.label}>{s.label}</div>
            <div className="text-[11px] text-slate-500">page {s.page}</div>
            <button type="button" onClick={() => { const n = new Set(off); if (out) n.delete(k); else n.add(k); setOff(n); }}
              aria-label={out ? `Put back page ${s.page}` : `Remove page ${s.page}`} className={cn('absolute right-1 top-1 grid size-6 place-items-center rounded-full text-xs font-bold shadow', out ? 'bg-emerald-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-red-50 hover:text-red-700')}>
              {out ? '+' : <X className="size-3.5" />}</button>
          </li>); })}</ul> : <p className="text-sm text-slate-500">No page could be drawn yet.</p>}
        <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3 text-sm">
          <label className="block font-medium text-slate-700">Add a page from
            <Select className="mt-1 w-56" value={part} onChange={(e) => setPart(e.target.value)}>{parts.map((p) => <option key={p.id} value={p.id}>{p.title} ({p.pages} pages)</option>)}</Select></label>
          <label className="block font-medium text-slate-700">Page
            <Input className="mt-1 w-24" type="number" min={1} value={num} onChange={(e) => setNum(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} /></label>
          <Button variant="secondary" onClick={add} loading={adding}>Add</Button>
          <span className="ml-auto text-slate-500">{on} page{on === 1 ? '' : 's'} in the presentation</span>
        </div>
      </>}
    </Card>
  );
}

function Intro({ intro: i, lang }: { intro: any; lang?: Lang }) {
  return (
    <Card className="space-y-4 p-5">
      <div className="flex items-center gap-2 text-sm font-semibold text-brand-700"><Sparkles className="size-4" />Introduction by the AI</div>
      <p className="text-slate-700">{i.overview}</p>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <span><span className="text-slate-500">Author:</span> <b>{i.author ?? 'Not printed in the book'}</b></span>
        {i.series && <span><span className="text-slate-500">Series:</span> <b>{i.series}</b></span>}
        {i.audience && <span><span className="text-slate-500">For:</span> <b>{i.audience}</b></span>}
        {i.level && <span><span className="text-slate-500">Level:</span> <b>{i.level}</b></span>}
      </div>
      {i.standards.length > 0 && <div><div className="mb-1 text-sm font-semibold text-slate-900">Standards</div>
        <ul className="space-y-1.5">{i.standards.map((s: any) => <li key={s.name} className="text-sm"><b>{s.name}</b> <Badge tone={s.fromBook ? 'PUBLISHED' : 'DRAFT'}>{s.fromBook ? 'From the book' : 'Suggested — please confirm'}</Badge>{s.detail && <span className="text-slate-600"> — {s.detail}</span>}</li>)}</ul></div>}
      {i.features.length > 0 && <div><div className="mb-1 text-sm font-semibold text-slate-900">Key features</div><ul className="grid gap-1 text-sm text-slate-700 sm:grid-cols-2">{i.features.map((x: string) => <li key={x}>✓ {x}</li>)}</ul></div>}
      {i.native && lang && <div dir={lang.rtl ? 'rtl' : 'ltr'} lang={lang.code} className="rounded-xl border border-brand-100 bg-brand-50/50 p-4">
        <div className="mb-1 text-sm font-semibold text-brand-800" dir="ltr">🌐 In {lang.name} ({lang.native})</div>
        {i.native.tagline && <p className="font-semibold text-slate-900">{i.native.tagline}</p>}
        {i.native.overview && <p className="mt-1 text-slate-700">{i.native.overview}</p>}
        {i.native.whyChoose?.length > 0 && <ul className="mt-2 space-y-1 text-sm text-slate-700">{i.native.whyChoose.map((x: string) => <li key={x}>✓ {x}</li>)}</ul>}
      </div>}
    </Card>
  );
}

function Ask({ id, live }: { id: string; live: boolean }) {
  const toast = useToast(); const [turns, setTurns] = useState<Turn[]>([]); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (turns.length) end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [turns]);
  const send = async (text = msg) => {
    if (!text.trim() || busy) return;
    const next: Turn[] = [...turns, { role: 'user', text: text.trim() }]; setTurns(next); setMsg(''); setBusy(true);
    try { const r = await api.post<any>(`/guide/books/${id}/ask`, { question: text.trim(), history: turns.slice(-8) }); setTurns([...next, { role: 'assistant', text: r.text }]); }
    catch (e: any) { toast(e.message, 'err'); setTurns(turns); setMsg(text); } finally { setBusy(false); }
  };
  return (
    <section aria-labelledby="ask-h"><Card className="p-5">
      <h3 id="ask-h" className="flex items-center gap-2 text-lg font-semibold text-slate-900"><Sparkles className="size-5 text-brand-600" />Ask anything about this book</h3>
      <p className="text-sm text-slate-500">The AI answers from the book itself and its package. If something is not in the book, it says so.</p>
      {!live && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">No AI service is connected yet. The super admin can connect one in AI Assistant.</p>}
      {turns.length > 0 && <div className="mt-4 space-y-3">{turns.map((t, k) => (
        <div key={k} className={cn('rounded-xl px-4 py-3 text-sm', t.role === 'user' ? 'ml-auto max-w-[85%] bg-brand-600 text-white' : 'bg-slate-50 text-slate-800')}>
          {t.role === 'user' ? t.text : <div dangerouslySetInnerHTML={{ __html: toHtml(t.text) }} />}
          {t.role === 'assistant' && <button type="button" className="mt-2 text-xs font-medium text-brand-700 hover:underline" onClick={() => { navigator.clipboard?.writeText(t.text).catch(() => undefined); toast('Copied'); }}>Copy</button>}
        </div>))}
        {busy && <div className="flex items-center gap-2 text-sm text-slate-500"><Spinner className="size-4" />Reading the book…</div>}
        <div ref={end} /></div>}
      {!turns.length && live && <div className="mt-4 flex flex-wrap gap-2">{QUESTIONS.map((x) => <button key={x} type="button" onClick={() => send(x)} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 hover:border-brand-300 hover:bg-brand-50">{x}</button>)}</div>}
      <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <Textarea aria-label="Your question" rows={2} className="flex-1" placeholder="e.g. How many homework pages are there? Which skills does unit 3 teach?" value={msg} disabled={!live}
          onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
        <Button disabled={!live || !msg.trim()} loading={busy} aria-label="Send"><Send className="size-4" /></Button>
      </form>
    </Card></section>
  );
}

type Std = { name: string; detail: string };
type Lang = { code: string; name: string; native: string; rtl: boolean; from?: string };
type Native = { lang: string; name: string; native: string; rtl: boolean; author: string; introduction: string; learning: string[]; skills: string[]; standards: Std[]; level: string };
type About = { show: boolean; author: string; introduction: string; learning: string[]; skills: string[]; standards: Std[]; showScope: boolean; level?: string; language?: string | null; native?: Native | null; suggested?: string[]; updatedAt?: string };
const EMPTY: About = { show: true, author: '', introduction: '', learning: [], skills: [], standards: [], showScope: true };
const LANGS: Lang[] = [
  { code: 'en', name: 'English', native: 'English', rtl: false }, { code: 'ar', name: 'Arabic', native: 'العربية', rtl: true },
  { code: 'fr', name: 'French', native: 'Français', rtl: false }, { code: 'de', name: 'German', native: 'Deutsch', rtl: false },
  { code: 'es', name: 'Spanish', native: 'Español', rtl: false }, { code: 'ur', name: 'Urdu', native: 'اردو', rtl: true }, { code: 'hi', name: 'Hindi', native: 'हिन्दी', rtl: false },
];
const stdText = (s: Std[]) => s.map((x) => (x.detail ? `${x.name} — ${x.detail}` : x.name)).join('\n');
const stdParse = (t: string) => lines(t).map((l) => { const [name, ...rest] = l.split(/\s+[—–-]\s+/); return { name: name.trim(), detail: rest.join(' — ').trim() }; });
const csv = (t: string) => t.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean);
const lines = (t: string) => t.split('\n').map((x) => x.replace(/^[\s•\-*]+/, '').trim()).filter(Boolean);

/** "About this book": what teachers, parents and children see on the book's start screen. Admins and editors write it (or let the AI draft it). */
function AboutEditor({ id, about, aiLive, lang: found }: { id: string; about: About | null; aiLive: boolean; lang?: Lang }) {
  const me = useMe(); const can = hasRole(me.data, 'PUBLISHER_ADMIN', 'PUBLISHER_EDITOR');
  const qc = useQueryClient(); const toast = useToast();
  const toForm = (a: About | null) => { const x = a ?? EMPTY; const n = x.native;
    return { show: x.show, showScope: x.showScope !== false, author: x.author, introduction: x.introduction, learning: x.learning.join('\n'), skills: x.skills.join(', '), standards: stdText(x.standards),
      level: x.level ?? '', language: x.language ?? n?.lang ?? found?.code ?? 'en',
      nIntro: n?.introduction ?? '', nLearning: n?.learning.join('\n') ?? '', nSkills: n ? n.skills.join(n.rtl ? '، ' : ', ') : '', nStandards: n ? stdText(n.standards) : '', nLevel: n?.level ?? '' }; };
  const [f, setF] = useState(() => toForm(about)); const [suggested, setSuggested] = useState<string[]>([]);
  const [busy, setBusy] = useState<'ai' | 'save' | null>(null);
  useEffect(() => { setF(toForm(about)); setSuggested([]); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const draft = async () => {
    setBusy('ai');
    try { const r = await api.post<About>(`/guide/books/${id}/about/draft`, { language: f.language }); setF({ ...toForm(r), show: f.show, showScope: f.showScope, language: f.language }); setSuggested(r.suggested ?? []); toast('The AI has written a draft — check it, then press Save'); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(null); }
  };
  const save = async () => {
    setBusy('save');
    try {
      const body = { show: f.show, showScope: f.showScope, author: f.author.trim(), introduction: f.introduction.trim(), learning: lines(f.learning), skills: csv(f.skills),
        standards: stdParse(f.standards), level: f.level.trim(), language: f.language,
        native: f.language !== 'en' ? { lang: f.language, author: f.author.trim(), introduction: f.nIntro.trim(), learning: lines(f.nLearning), skills: csv(f.nSkills), standards: stdParse(f.nStandards), level: f.nLevel.trim() } : null };
      const r = await api.put<About>(`/guide/books/${id}/about`, body);
      qc.setQueryData(['guide', id], (old: any) => (old ? { ...old, about: r } : old)); setSuggested([]);
      toast(r.show ? 'Saved — it now shows on the book\'s start screen' : 'Saved (not shown on the start screen)');
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(null); }
  };
  if (!can && !about) return null;
  const L = LANGS.find((l) => l.code === f.language) ?? LANGS[0];
  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-semibold text-slate-900">📖 About this book <span className="text-sm font-normal text-slate-500">— shown on the book’s start screen</span></h3>
          <p className="text-sm text-slate-500">Teachers, parents and children see it when they open the book: the author, an introduction, what children will learn, the standards and the scope and sequence.</p>
        </div>
        {can && <Button variant="secondary" onClick={draft} loading={busy === 'ai'} disabled={!aiLive} title={aiLive ? undefined : 'No AI service is connected'}><Sparkles className="size-4" />Write it with AI</Button>}
      </div>
      {busy === 'ai' && <p className="text-sm text-brand-700">The AI is reading the book{L.code !== 'en' ? ` in ${L.name} and writing it in English and ${L.name}` : ''}… this can take a minute or two.</p>}
      <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
        <label className="flex items-center gap-2 font-medium text-slate-700">🌐 Language of the book
          <select className="rounded-md border border-slate-300 bg-white px-2 py-1" value={f.language} disabled={!can} onChange={(e) => setF({ ...f, language: e.target.value })}>
            {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}{l.code !== 'en' ? ` (${l.native})` : ''}</option>)}</select></label>
        <span className="text-slate-500">{found && f.language === found.code ? (found.from === 'pages' ? 'Found from the book’s pages.' : found.from === 'subject' ? 'From the subject or title.' : '') : 'Chosen by you.'}
          {L.code !== 'en' && ` The AI writes it in English and in ${L.name}; readers can switch between them.`}</span>
      </div>
      <fieldset disabled={!can} className="grid gap-4 lg:grid-cols-2">
        <label className="block text-sm font-medium text-slate-700">Author(s)
          <Input className="mt-1" value={f.author} onChange={(e) => setF({ ...f, author: e.target.value })} placeholder="e.g. Ayesha Khan and the Knowledge Gate team" /></label>
        <label className="block text-sm font-medium text-slate-700">Skills <span className="font-normal text-slate-500">(separated by commas)</span>
          <Input className="mt-1" value={f.skills} onChange={(e) => setF({ ...f, skills: e.target.value })} placeholder="Listening, Speaking, Phonics" /></label>
        <label className="block text-sm font-medium text-slate-700 lg:col-span-2">Level <span className="font-normal text-slate-500">(optional, e.g. CEFR A1 · Cambridge Pre A1 Starters, or Grade 2 · Common Core)</span>
          <Input className="mt-1" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })} /></label>
        <label className="block text-sm font-medium text-slate-700 lg:col-span-2">Introduction
          <Textarea className="mt-1" rows={5} value={f.introduction} onChange={(e) => setF({ ...f, introduction: e.target.value })} /></label>
        <label className="block text-sm font-medium text-slate-700">What children will learn <span className="font-normal text-slate-500">(one per line)</span>
          <Textarea className="mt-1" rows={6} value={f.learning} onChange={(e) => setF({ ...f, learning: e.target.value })} /></label>
        <label className="block text-sm font-medium text-slate-700">Standards used <span className="font-normal text-slate-500">(one per line: name — detail)</span>
          <Textarea className="mt-1" rows={6} value={f.standards} onChange={(e) => setF({ ...f, standards: e.target.value })} />
          {suggested.length > 0 && <span className="mt-1 block text-xs font-normal text-amber-700">⚠ The AI’s analysis, not printed in the book — please confirm or remove: {suggested.join(', ')}</span>}</label>
      </fieldset>
      {L.code !== 'en' && <fieldset disabled={!can} className="space-y-4 rounded-xl border border-brand-100 bg-brand-50/40 p-4">
        <legend className="px-1 text-sm font-semibold text-brand-800">In {L.name} ({L.native}) <span className="font-normal text-slate-500">— readers can switch between English and {L.name}</span></legend>
        <div dir={L.rtl ? 'rtl' : 'ltr'} lang={L.code} className="grid gap-4 lg:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700 lg:col-span-2">Introduction ({L.native})
            <Textarea className="mt-1" rows={5} value={f.nIntro} onChange={(e) => setF({ ...f, nIntro: e.target.value })} /></label>
          <label className="block text-sm font-medium text-slate-700">What children will learn ({L.native})
            <Textarea className="mt-1" rows={6} value={f.nLearning} onChange={(e) => setF({ ...f, nLearning: e.target.value })} /></label>
          <label className="block text-sm font-medium text-slate-700">Standards ({L.native})
            <Textarea className="mt-1" rows={6} value={f.nStandards} onChange={(e) => setF({ ...f, nStandards: e.target.value })} /></label>
          <label className="block text-sm font-medium text-slate-700">Skills ({L.native})
            <Input className="mt-1" value={f.nSkills} onChange={(e) => setF({ ...f, nSkills: e.target.value })} /></label>
          <label className="block text-sm font-medium text-slate-700">Level ({L.native})
            <Input className="mt-1" value={f.nLevel} onChange={(e) => setF({ ...f, nLevel: e.target.value })} /></label>
        </div>
      </fieldset>}
      {can && <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={f.show} onChange={(e) => setF({ ...f, show: e.target.checked })} />Show on the book’s start screen</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={f.showScope} onChange={(e) => setF({ ...f, showScope: e.target.checked })} />Show the scope and sequence (units and lessons)</label>
        <span className="flex-1" />
        <Button onClick={save} loading={busy === 'save'}>Save</Button>
      </div>}
    </Card>
  );
}
