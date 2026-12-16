'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, Bookmark, BookmarkCheck, Presentation, ChevronLeft, ChevronRight, ExternalLink, FileText, Maximize, Minimize, PanelLeft, Volume2, VolumeX, ZoomIn, ZoomOut,
} from 'lucide-react';
import { api } from '@/lib/api';
import { cn, ErrorBox, PageLoader, Spinner } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { pageName } from '@/components/first-page';
import { GOTO_EVENT, HotspotLayer } from '@/components/hotspots';
import { PdfFlipbook, spreadOf, stepPage, usePageShapes, type FlipLayout } from '@/components/pdf-flip';
import { PdfCurlbook } from '@/components/pdf-curl';
import { PdfTopFlip } from '@/components/pdf-topflip';
import { CardDeck } from '@/components/card-deck';
import { TutorPanel, useTutorStatus } from '@/components/tutor';
import { ContentGuard, useProtection } from '@/components/content-guard';
import { AppPanel } from '@/components/app-panel';
import { useRouter } from 'next/navigation';
import { useMe } from '@/lib/session';
import { speakPage, stopVoice } from '@/lib/voice';
import { openPdf, type FileLink } from '@/lib/protected-pdf';
import { isSaved, offlinePdf, offlineSupported, removeBook, saveBook } from '@/lib/offline';

type PDFDoc = { numPages: number; getPage: (n: number) => Promise<any>; destroy: () => void };

/** Loads pdf.js lazily (client only); the worker is served from /public. */
export async function loadPdf(src: FileLink | ArrayBuffer, refresh?: () => Promise<FileLink>): Promise<PDFDoc> {
  // Saved (offline) books are in memory already; online books are fetched part by part (protected parts decrypted in memory).
  if (src instanceof ArrayBuffer) {
    const pdfjs = await import('pdfjs-dist'); pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
    return pdfjs.getDocument({ data: new Uint8Array(src), isEvalSupported: false }).promise as unknown as Promise<PDFDoc>;
  }
  return openPdf(src, refresh);
}

export function Reader({ editionId, backHref, initial }: { editionId: string; backHref: string; initial?: { componentId?: string; page?: number } }) {
  const toast = useToast(); const qc = useQueryClient();
  const book = useQuery({ queryKey: ['reader', editionId], queryFn: () => api.get(`/reader/editions/${editionId}`) });
  const [compId, setCompId] = useState<string>('');
  // the start screen: every part of the book as a big button (shown when there is no book to read first, or from "All parts")
  const [home, setHome] = useState(false);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [doc, setDoc] = useState<PDFDoc | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [toc, setToc] = useState(true);
  useEffect(() => { if (window.innerWidth < 1024) setToc(false); }, []); // phones: show the page first, contents on demand
  const [full, setFull] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [editHot, setEditHot] = useState(false); const [docRev, setDocRev] = useState(0); const [pageBusy, setPageBusy] = useState(false);
  const [owl, setOwl] = useState(false); const protection = useProtection(); const router = useRouter();
  const [saved, setSaved] = useState(false); const [saving, setSaving] = useState<string | null>(null);
  useEffect(() => { isSaved(editionId).then(setSaved).catch(() => undefined); }, [editionId]);
  const toggleOffline = async () => {
    if (saving) return;
    try {
      if (saved) { await removeBook(editionId); setSaved(false); toast('Removed from this device'); return; }
      setSaving('0%'); const n = await saveBook(editionId, (d, t) => setSaving(t ? `${Math.round((d / t) * 100)}%` : '…'));
      setSaved(true); toast(n ? 'Saved — this book now opens without internet' : 'This book has no pages to save yet');
    } catch (e: any) { toast(e.message || 'Could not save the book', 'err'); } finally { setSaving(null); }
  };
  const me = useMe().data as any;
  // "Preview as student": publisher staff see the book exactly as students do (no editing tools)
  const [preview, setPreview] = useState(false);
  useEffect(() => { setPreview(new URLSearchParams(window.location.search).get('preview') === 'student'); }, []);
  const canEditHot = !preview && !!me?.roles?.some((r: string) => ['PUBLISHER_ADMIN', 'PUBLISHER_EDITOR', 'TEACHER'].includes(r));
  // teachers add elements for their own classes only; page tools (delete page, trim) stay with the publisher
  const publisherEdit = !!me?.roles?.some((r: string) => ['PUBLISHER_ADMIN', 'PUBLISHER_EDITOR'].includes(r));
  const canvas = useRef<HTMLCanvasElement>(null); const wrap = useRef<HTMLDivElement>(null); const shell = useRef<HTMLDivElement>(null);
  const b = book.data;
  const kid = !!b?.student || preview;
  const comps: any[] = b?.components ?? [];
  const comp = comps.find((c) => c.id === compId);
  const tutor = useTutorStatus(kid);
  // Flipbook (HTML / Flash) or PDF view of the selected part.
  const [view, setView] = useState<'flip' | 'pdf'>('pdf');
  // a link to a page number (e.g. from homework) opens the page view; otherwise a flipbook is shown first
  useEffect(() => { setView(comp?.flipbook && !(initial?.page && comp?.hasPdf && comp?.id === (initial?.componentId ?? comp?.id)) ? 'flip' : 'pdf'); }, [comp?.id, comp?.flipbook]); // eslint-disable-line react-hooks/exhaustive-deps
  const [flipUnit, setFlipUnit] = useState<string>('');
  useEffect(() => setFlipUnit(''), [comp?.id]);
  const flip = useQuery({ queryKey: ['flipbook', comp?.id, flipUnit], queryFn: () => api.get(`/reader/components/${comp!.id}/flipbook${flipUnit ? `?unit=${flipUnit}` : ''}`), enabled: !!comp?.flipbook && view === 'flip', staleTime: 5 * 3600_000 , placeholderData: (prev: any) => (prev && flipUnit ? prev : undefined) });
  const flipUnits: { id: string; title: string | null; group?: string | null; file?: string | null }[] = (flip.data as any)?.units ?? [];
  // CD lessons put in units: the CD opens on its units (Unit 1, Unit 2…); a unit opens its lessons; ☰ Units comes back
  const hasGroups = flipUnits.some((u) => u.group);
  const [cdMenu, setCdMenu] = useState<string | null>('');   // '' = the units; a unit's name = its lessons; null = playing
  useEffect(() => setCdMenu(''), [comp?.id]);
  const openLesson = (id: string) => { setFlipUnit(id); setCdMenu(null); };
  // a unit's button shows its file's name (“ABCD.swf” → “ABCD”), or the name the publisher gave it
  const unitLabel = (u: { title: string | null; file?: string | null }) => {
    const t = u.title?.trim(); if (t && !/^unit\s*\d+$/i.test(t)) return t;
    return u.file || t || (comp?.type === 'CD' ? 'Main CD' : 'Main flipbook');
  };
  const unitNow = (flip.data as any)?.id as string | undefined;
  // a whole CD package: each SWF file is a button under the player; the chosen one plays in the player
  const cdFiles: { path: string; label: string; url: string; home?: boolean; end?: boolean }[] = (flip.data as any)?.files ?? [];
  const [cdFile, setCdFile] = useState<string>('');
  useEffect(() => { setCdFile(''); }, [flip.data]);
  const playUrl = (cdFile && cdFiles.find((f) => f.path === cdFile)?.url) || (flip.data as any)?.url;
  const unitIdx = flipUnits.findIndex((u) => u.id === unitNow);
  // a CD opens with the player as big as possible: the contents list is folded away (the ☰ button brings it back)
  // The start screen is shown with the Contents folded; opening a part brings it back on big screens.
  useEffect(() => { if (home) setToc(false); else if (window.innerWidth >= 1024) setToc(true); }, [home]);
  useEffect(() => { if (comp?.type === 'CD' && comp?.flipbook) setToc(false); }, [comp?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const flipMode = view === 'flip' && !!comp?.flipbook;
  // a PDF the publisher chose to show as a flipbook: page-turn view (a reader can switch to plain pages, e.g. to zoom)
  const [asBook, setAsBook] = useState(true);
  useEffect(() => { setAsBook(true); }, [comp?.id]);
  const pdfFlip = !flipMode && !!comp?.hasPdf && comp?.displayMode === 'FLIP' && asBook;
  // flashcards, danglers…: every page is a card (stack, slideshow, collage, carousel…); a reader can switch to plain pages
  const [asCards, setAsCards] = useState(true);
  useEffect(() => { setAsCards(true); }, [comp?.id]);
  const cardsMode = !flipMode && !!comp?.hasPdf && (comp?.displayMode === 'CARDS' || comp?.displayMode === 'DANGLER');
  const showCards = cardsMode && asCards && !editHot;
  const [wide, setWide] = useState(false);
  // the flipbook frame reports which page(s) are open (see FLIP_PAGE_REPORTER on the server), so Ask Owl uses exactly that page
  const flipRef = useRef<HTMLIFrameElement>(null); const [flipPages, setFlipPages] = useState<number[]>([]);
  useEffect(() => { setFlipPages([]); }, [comp?.id, flipMode]);
  useEffect(() => {
    const on = (e: MessageEvent) => { if (e.source && e.source === flipRef.current?.contentWindow && Array.isArray(e.data?.kgFlipPages)) setFlipPages(e.data.kgFlipPages.map(Number).filter((n: number) => n > 0).slice(0, 2)); };
    window.addEventListener('message', on); return () => window.removeEventListener('message', on);
  }, []);

  // A book opens on its start screen: every part (Student Book, Teacher Guide, Workbook, Danglers, CD…) as a big button.
  // A link to one part (e.g. from homework) opens that part straight away; resume at the last page read.
  useEffect(() => {
    if (!b || compId || home) return;
    const wanted = initial?.componentId && comps.find((x) => x.id === initial.componentId);
    if (wanted) { setCompId(wanted.id); setPage(initial?.page ?? wanted.progress?.lastPage ?? 1); }
    else if (comps.length) setHome(true);
  }, [b, compId, comps, home]); // eslint-disable-line react-hooks/exhaustive-deps
  // opening a part from the start screen adds a step to the browser history, so Back (the arrow or the browser's) returns to it
  const partUrl = (id?: string) => { const u = new URL(window.location.href); u.searchParams.delete('page'); if (id) u.searchParams.set('component', id); else u.searchParams.delete('component'); return u.pathname + u.search; };
  const pushedPart = useRef(false);
  const choosePart = (c: any) => {
    try {
      if (home) { window.history.pushState({ kgPart: c.id }, '', partUrl(c.id)); pushedPart.current = true; }
      else window.history.replaceState(window.history.state, '', partUrl(c.id));
    } catch { /* the address only */ }
    setHome(false); setCompId(c.id); setPage(c.progress?.lastPage ?? 1);
  };
  const showParts = () => {
    if (home) return;
    if (pushedPart.current) { pushedPart.current = false; window.history.back(); return; } // the popstate below shows the parts
    try { window.history.replaceState(window.history.state, '', partUrl()); } catch { /* the address only */ }
    setHome(true);
  };
  useEffect(() => {
    const on = () => {
      const id = new URLSearchParams(window.location.search).get('component');
      const c = id && comps.find((x) => x.id === id);
      if (c) { setHome(false); setCompId(c.id); } else { pushedPart.current = false; setHome(true); }
    };
    window.addEventListener('popstate', on); return () => window.removeEventListener('popstate', on);
  }, [comps]);

  // Load the PDF of the selected part (short-lived signed URL).
  useEffect(() => {
    let cancelled = false; let loaded: PDFDoc | null = null;
    setDoc(null); setDocError(null);
    if (!comp?.hasPdf) return;
    setLoadingDoc(true);
    offlinePdf(comp.id).then((saved) => saved ? loadPdf(saved) : api.get<FileLink>(`/reader/components/${comp.id}/pdf`).then((link) => loadPdf(link, () => api.get<FileLink>(`/reader/components/${comp.id}/pdf`)))).then((d) => { loaded = d; if (!cancelled) setDoc(d); })
      .catch((e) => !cancelled && setDocError(e.message || 'Could not open the book')).finally(() => !cancelled && setLoadingDoc(false));
    return () => { cancelled = true; loaded?.destroy(); };
  }, [comp?.id, comp?.hasPdf, docRev]);

  // Render the current page, fitted to the available width × zoom.
  useEffect(() => {
    if (!doc || !canvas.current || !wrap.current) return;
    let task: any; let cancelled = false;
    (async () => {
      const p = await doc.getPage(Math.min(Math.max(1, page), doc.numPages));
      const base = p.getViewport({ scale: 1 });
      const fit = Math.min((wrap.current!.clientWidth - 32) / base.width, ((wrap.current!.clientHeight || 800) - 32) / base.height);
      const vp = p.getViewport({ scale: Math.max(0.3, fit * zoom) });
      const ratio = window.devicePixelRatio || 1;
      const c = canvas.current!; const ctx = c.getContext('2d')!;
      c.width = Math.floor(vp.width * ratio); c.height = Math.floor(vp.height * ratio);
      c.style.width = `${Math.floor(vp.width)}px`; c.style.height = `${Math.floor(vp.height)}px`;
      if (cancelled) return;
      task = p.render({ canvasContext: ctx, viewport: vp, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined });
      await task.promise.catch(() => undefined);
    })();
    return () => { cancelled = true; task?.cancel?.(); };
  }, [doc, page, zoom, full, toc]);

  const pages = doc?.numPages ?? comp?.pageCount ?? 1;
  // pages before the book's page 1 (cover, title, contents…) show as "Intro" without a number
  const first = Math.min(Math.max(1, comp?.firstPage ?? 1), pages);
  // the next pages are made ready (their pictures and letters fetched) while this one is read, so turning is instant
  useEffect(() => {
    if (!doc) return; let off = false;
    const t = setTimeout(async () => {
      for (const n of [page + 1, page + 2, page + 3, page + 4, page - 1, page + 5, page + 6]) {
        if (off) return; if (n < 1 || n > doc.numPages) continue;
        try { const p: any = await doc.getPage(n); if (!off) await p.getOperatorList(); } catch { /* a broken page is skipped */ }
      }
    }, 250);
    return () => { off = true; clearTimeout(t); };
  }, [doc, page]);
  const go = useCallback((n: number) => { readRun.current++; stopVoice(); setSpeaking(false); setPage(Math.min(Math.max(1, n), pages)); }, [pages]);
  // next / previous: a whole spread in the flipbook view
  // TOP: pages turn upwards like a wall calendar, one page at a time
  const topFlip = comp?.readingDirection === 'TOP';
  const layout: FlipLayout = topFlip ? 'SINGLE' : comp?.flipLayout ?? 'COVER';
  // right-to-left books (Arabic, Urdu): set on the part, or found from the words on the first pages
  const [autoRtl, setAutoRtl] = useState(false);
  useEffect(() => {
    setAutoRtl(false); if (!doc || comp?.readingDirection !== 'AUTO') return; let cancelled = false;
    (async () => {
      let ar = 0, la = 0;
      for (let n = 1; n <= Math.min(doc.numPages, 6); n++) {
        const t = (await (await doc.getPage(n)).getTextContent()).items.map((i: any) => i.str).join(' ');
        ar += (t.match(/[\u0600-\u06FF]/g) ?? []).length; la += (t.match(/[A-Za-z]/g) ?? []).length;
      }
      if (!cancelled) setAutoRtl(ar > 40 && ar > la);
    })().catch(() => undefined);
    return () => { cancelled = true; };
  }, [doc, comp?.readingDirection]);
  const rtl = comp?.readingDirection === 'RTL' || (comp?.readingDirection === 'AUTO' && autoRtl);
  const shape = usePageShapes(pdfFlip ? doc : null, page);
  const step = useCallback((dir: 1 | -1) => go(pdfFlip ? stepPage(page, pages, wide, dir, layout, shape) : page + dir), [go, pdfFlip, page, pages, wide, layout, shape]);
  const spread = pdfFlip ? spreadOf(page, pages, wide, layout, shape) : [page];

  // Save progress (debounced).
  useEffect(() => {
    if (!comp || !doc) return;
    const t = setTimeout(() => api.put('/reader/progress', { componentId: comp.id, page }).catch(() => undefined), 800);
    return () => clearTimeout(t);
  }, [comp, doc, page]);

  // Keyboard navigation.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || showCards) return;
      // in a right-to-left flipbook the left arrow goes forward
      const fwd = pdfFlip && rtl ? 'ArrowLeft' : 'ArrowRight'; const back = pdfFlip && rtl ? 'ArrowRight' : 'ArrowLeft';
      // a top-flip book also turns with ↑ (next) and ↓ (back)
      if (e.key === fwd || e.key === 'PageDown' || (pdfFlip && topFlip && e.key === 'ArrowUp')) { e.preventDefault(); step(1); }
      if (e.key === back || e.key === 'PageUp' || (pdfFlip && topFlip && e.key === 'ArrowDown')) { e.preventDefault(); step(-1); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [step, pdfFlip, rtl, topFlip, showCards]);

  // a “Go to page” element on a page: open that printed page number
  useEffect(() => {
    const to = (e: Event) => { const n = Number((e as CustomEvent).detail); if (n >= 1) go(Math.min(pages || 1, Math.max(1, n + first - 1))); };
    window.addEventListener(GOTO_EVENT, to); return () => window.removeEventListener(GOTO_EVENT, to);
  }, [go, pages, first]);

  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : shell.current?.requestFullscreen());

  // Narration: the page read aloud with the natural voice (the platform's own, or the device's best one).
  const readRun = useRef(0);
  const speak = async () => {
    if (speaking) { readRun.current++; stopVoice(); setSpeaking(false); return; }
    if (!doc || !comp) return;
    const my = ++readRun.current; setSpeaking(true);
    try {
      for (const n of spread) {
        if (readRun.current !== my) break;
        await speakPage(comp.id, n, async () => (await (await doc.getPage(n)).getTextContent()).items.map((i: any) => i.str).join(' ').trim());
      }
    } catch (e: any) { toast(e.message || 'Read-aloud is not available on this device', 'err'); }
    finally { if (readRun.current === my) setSpeaking(false); }
  };

  const mark = comp?.bookmarks?.find((x: any) => x.page === page);
  const toggleBookmark = async () => {
    if (!comp) return;
    if (mark) await api.del(`/reader/bookmarks/${mark.id}`); else await api.post('/reader/bookmarks', { componentId: comp.id, page });
    qc.invalidateQueries({ queryKey: ['reader', editionId] });
    toast(mark ? 'Bookmark removed' : page < first ? 'Intro page bookmarked' : `Page ${pageName(page, first)} bookmarked`);
  };

  const lessonHere = useMemo(() => comp?.units.flatMap((u: any) => u.lessons.map((l: any) => ({ ...l, unit: u })))
    .find((l: any) => l.pageStart && page >= l.pageStart && page <= (l.pageEnd ?? l.pageStart)), [comp, page]);
  const lessonResources = (b?.resources ?? []).filter((r: any) => (lessonHere && r.lessonId === lessonHere.id) || (!r.componentId) || (r.componentId === comp?.id && !r.unitId));
  const lessonGames = (b?.games ?? []).filter((g: any) => lessonHere && g.lessonId === lessonHere.id);
  const lessonWork = (b?.assessments ?? []).filter((a: any) => lessonHere && (a.lessonId === lessonHere.id || (!a.lessonId && a.unitId === lessonHere.unit.id)));

  if (book.isLoading) return <PageLoader />;
  if (book.error) return <div className="p-6"><ErrorBox error={book.error} /></div>;
  const btn = cn('focus-ring grid place-items-center rounded-xl text-slate-700 hover:bg-white disabled:opacity-30', kid ? 'size-12' : 'size-9');

  return (
    <div ref={shell} className={cn('flex h-screen flex-col', kid ? 'bg-amber-50' : 'bg-slate-100')}>
      {preview && <div className="flex items-center gap-2 bg-violet-600 px-3 py-1.5 text-sm font-medium text-white">👁 Student preview — this is how students see this book.<span className="flex-1" /><button onClick={() => window.close()} className="rounded bg-white/20 px-2 py-0.5 hover:bg-white/30">Close preview</button></div>}
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white/90 px-3 py-2 backdrop-blur">
        <Link href={backHref} className={btn} aria-label={!home && comps.length > 0 ? 'Back to all parts' : 'Back'} onClick={(e) => {
          // inside a part: back to the book's start screen (all its parts)
          if (!home && comps.length > 0) { e.preventDefault(); showParts(); return; }
          // back to the page the reader was opened from (e.g. the book builder), when it was a page of this site
          try { if (window.history.length > 1 && document.referrer.startsWith(window.location.origin) && !document.referrer.includes('/login')) { e.preventDefault(); router.back(); } } catch { /* use the link */ }
        }}><ArrowLeft className="size-5" /></Link>
        <button className={btn} onClick={() => setToc(!toc)} aria-label="Contents" aria-pressed={toc}><PanelLeft className="size-5" /></button>
        <div className="min-w-0 flex-1"><div className={cn('truncate font-semibold', kid && 'text-lg')}>{b.title}</div><div className="truncate text-xs text-slate-600">{home ? 'All parts' : comp?.title}{!home && lessonHere && ` · Unit ${lessonHere.unit.number} · Lesson ${lessonHere.number}: ${lessonHere.title}`}</div></div>
        {!home && comp?.flipbook && (
          <div role="tablist" aria-label="View" className="flex rounded-xl bg-slate-100 p-1 text-sm font-medium">
            <button role="tab" aria-selected={view === 'flip'} onClick={() => setView('flip')} className={cn('rounded-lg px-3 py-1', view === 'flip' ? 'bg-white shadow-sm' : 'text-slate-700')}>📖 Flipbook</button>
            <button role="tab" aria-selected={view === 'pdf'} disabled={!comp.hasPdf} onClick={() => setView('pdf')} className={cn('rounded-lg px-3 py-1 disabled:opacity-40', view === 'pdf' ? 'bg-white shadow-sm' : 'text-slate-700')}>📄 Pages</button>
          </div>)}
        {!home && !comp?.flipbook && comp?.hasPdf && comp?.displayMode === 'FLIP' && (
          <div role="tablist" aria-label="View" className="flex rounded-xl bg-slate-100 p-1 text-sm font-medium">
            <button role="tab" aria-selected={asBook} onClick={() => setAsBook(true)} className={cn('rounded-lg px-3 py-1', asBook ? 'bg-white shadow-sm' : 'text-slate-700')}>📖 Book</button>
            <button role="tab" aria-selected={!asBook} onClick={() => setAsBook(false)} className={cn('rounded-lg px-3 py-1', !asBook ? 'bg-white shadow-sm' : 'text-slate-700')}>📄 Pages</button>
          </div>)}
        {!home && cardsMode && (
          <div role="tablist" aria-label="View" className="flex rounded-xl bg-slate-100 p-1 text-sm font-medium">
            <button role="tab" aria-selected={asCards} onClick={() => setAsCards(true)} className={cn('rounded-lg px-3 py-1', asCards ? 'bg-white shadow-sm' : 'text-slate-700')}>🃏 Cards</button>
            <button role="tab" aria-selected={!asCards} onClick={() => setAsCards(false)} className={cn('rounded-lg px-3 py-1', !asCards ? 'bg-white shadow-sm' : 'text-slate-700')}>📄 Pages</button>
          </div>)}
        {!home && !flipMode && comp?.type !== 'MOBILE_APP' && <>
        {!showCards && <>
        <button className={btn} onClick={() => step(-1)} disabled={spread[0] <= 1} aria-label="Previous page"><ChevronLeft className="size-6" /></button>
        <label className="flex items-center gap-1 text-sm"><span className="sr-only">Page</span>
          <PageBox page={page} first={first} pages={pages} go={go} />
          <span className="text-slate-500">/ {pages - first + 1}</span></label>
        <button className={btn} onClick={() => step(1)} disabled={spread[spread.length - 1] >= pages} aria-label="Next page"><ChevronRight className="size-6" /></button>
        <span className="mx-1 h-6 w-px bg-slate-200" /></>}
        {!pdfFlip && !showCards && <>
        <button className={btn} onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label="Zoom out"><ZoomOut className="size-5" /></button>
        <span className="w-10 text-center text-xs tabular-nums text-slate-500">{Math.round(zoom * 100)}%</span>
        <button className={btn} onClick={() => setZoom((z) => Math.min(3, z + 0.25))} aria-label="Zoom in"><ZoomIn className="size-5" /></button></>}
        <button className={btn} onClick={toggleBookmark} aria-label={mark ? 'Remove bookmark' : 'Bookmark this page'} aria-pressed={!!mark} disabled={!doc}>{mark ? <BookmarkCheck className="size-5 text-amber-500" /> : <Bookmark className="size-5" />}</button>
        {me?.roles?.includes('TEACHER') && comp?.hasPdf && <a href={`/teacher/whiteboard?new=1&editionId=${editionId}&componentId=${comp.id}&page=${page}`} className={btn} title="Teach this page live on the whiteboard" aria-label="Teach this page on the whiteboard"><Presentation className="size-5" /></a>}
        {canEditHot && <button className={cn(btn, 'w-auto px-2 text-sm font-medium', editHot && 'bg-sky-100 text-sky-800')} onClick={() => { setEditHot(!editHot); if (!editHot) toast(publisherEdit ? 'Drag on the page to draw a hotspot. Click one to edit it.' : 'Drag on the page around what children should read, listen to, colour, trace or play (puzzle, matching, memory game) — then choose your classes.'); }} aria-pressed={editHot}>{publisherEdit ? '✏️ Hotspots' : '✏️ Add task'}</button>}
        {publisherEdit && editHot && comp?.hasPdf && <>
          <button className={cn(btn, 'w-auto px-2 text-sm font-medium text-red-700 hover:bg-red-50')} disabled={pageBusy || pages <= 1} title="Remove this page from the PDF (e.g. an empty white page)"
            onClick={async () => {
              if (!confirm(`Delete page ${page} from this book part? Elements on it are removed, later pages move up by one. This cannot be undone.`)) return;
              setPageBusy(true);
              try { const r = await api.post<any>(`/publishing/components/${comp.id}/pages/${page}/delete`); toast(`Page ${page} deleted — the part now has ${r.pages} pages`); qc.invalidateQueries({ queryKey: ['reader', editionId] }); qc.invalidateQueries({ queryKey: ['hotspots'] }); setDocRev((x) => x + 1); if (page > r.pages) go(r.pages); }
              catch (e: any) { toast(e.message, 'err'); } finally { setPageBusy(false); }
            }}>🗑 Delete page</button>
          <button className={cn(btn, 'w-auto px-2 text-sm font-medium')} disabled={pageBusy} title="Cut every page to its finished size: bleed and trim marks are removed"
            onClick={async () => {
              setPageBusy(true);
              try { const r = await api.post<any>(`/publishing/components/${comp.id}/trim`); if (r.trimmed) { toast(`Bleed and trim marks removed on ${r.trimmed} pages`); setDocRev((x) => x + 1); } else toast('This PDF has no bleed or trim marks to remove'); }
              catch (e: any) { toast(e.message, 'err'); } finally { setPageBusy(false); }
            }}>✂️ Remove bleed</button>
        </>}
        <button className={btn} onClick={speak} aria-label={speaking ? 'Stop reading' : 'Read aloud'} disabled={!doc}>{speaking ? <VolumeX className="size-5 text-pink-600" /> : <Volume2 className="size-5" />}</button>
        </>}
        {offlineSupported() && !publisherEdit && <button className={cn(btn, 'w-auto px-2 text-sm font-medium', saved && 'text-emerald-700')} onClick={toggleOffline} aria-pressed={saved}
          title={saved ? 'Saved on this device. Click to remove.' : 'Save this book to read without internet'}>{saving ? `⬇ ${saving}` : saved ? '✅ Offline' : '⬇ Save offline'}</button>}
        {kid && tutor.data?.enabled && (flipMode || comp?.hasPdf) && <button className={cn(btn, 'w-auto bg-amber-100 px-3 text-base font-black text-amber-900')} onClick={() => setOwl(!owl)} aria-pressed={owl}>🦉 Ask Owl</button>}
        <button className={btn} onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'}>{full ? <Minimize className="size-5" /> : <Maximize className="size-5" />}</button>
      </header>
      <div className="flex min-h-0 flex-1">
        {toc && (
          <aside className="w-72 shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-3 text-sm max-md:absolute max-md:inset-y-14 max-md:left-0 max-md:z-20 max-md:shadow-xl">
            <p className="px-2 pb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Contents</p>
            {comps.length > 0 && <button onClick={showParts} aria-pressed={home}
              className={cn('mb-2 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left font-medium', home ? 'bg-brand-50 text-brand-800' : 'hover:bg-slate-50')}>▦ All parts</button>}
            {comps.map((c) => (
              <div key={c.id} className="mb-2">
                <button onClick={() => choosePart(c)}
                  className={cn('flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left font-medium', c.id === compId && !home ? 'bg-brand-50 text-brand-800' : 'hover:bg-slate-50')}>
                  <span className="truncate">{c.title}</span>{c.progress && c.pageCount ? <span className="text-xs text-slate-600">{Math.round((c.progress.maxPage / c.pageCount) * 100)}%</span> : c.type === 'MOBILE_APP' ? <span className="text-xs" title="Mobile app">📱</span> : c.flipbook ? <span className="text-xs" title={c.type === 'CD' ? 'CD' : 'Flipbook'}>{c.type === 'CD' ? '💿' : '📖'}</span> : !c.hasPdf ? <span className="text-xs" title="Resources only">📎</span> : null}
                </button>
                {c.id === compId && c.units.length > 0 && <UnitPicker units={c.units} current={lessonHere?.id} go={go} />}
                {c.id === compId && c.bookmarks?.length > 0 && (
                  <div className="ml-2 mt-2"><p className="px-2 text-xs font-semibold text-slate-500">Bookmarks</p>
                    {c.bookmarks.map((m: any) => <button key={m.id} onClick={() => go(m.page)} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-slate-50"><Bookmark className="size-3 text-amber-500" />{m.page < (c.firstPage ?? 1) ? 'Intro' : `Page ${pageName(m.page, c.firstPage ?? 1)}`}{m.note && <span className="truncate text-xs text-slate-600">{m.note}</span>}</button>)}</div>
                )}
              </div>
            ))}
          </aside>
        )}
        <main ref={wrap} className="relative flex min-w-0 flex-1 items-start justify-center overflow-auto p-4">
          {home || (!comp && comps.length > 0) ? <PartMenu parts={comps} title={b?.title ?? ''} onOpen={choosePart} kid={kid} current={compId || undefined} about={b?.about} />
          : comp?.type === 'MOBILE_APP' ? <AppPanel componentId={comp.id} title={comp.title} />
          : flipMode ? (flip.error ? <div className="m-auto"><ErrorBox error={flip.error} /></div>
            : !flip.data ? <Spinner className="m-auto size-8" />
              : hasGroups && cdMenu !== null ? <CdMenu units={flipUnits.map((u) => ({ id: u.id, group: u.group ?? null, label: unitLabel(u) }))} open={cdMenu} onOpen={setCdMenu} onPlay={openLesson} title={comp?.title ?? ''} kid={kid} current={flipUnit || undefined} />
              : <div className="absolute inset-0 flex flex-col">
                  <ContentGuard className="relative min-h-0 flex-1"><iframe ref={flipRef} key={playUrl} src={playUrl} title={`${comp?.title} — ${flipUnits.length > 1 ? unitLabel(flipUnits[Math.max(0, unitIdx)]) : 'flipbook'}`} className={cn('absolute inset-0 size-full border-0 bg-white', kid && 'rounded-2xl')}
                    sandbox="allow-scripts allow-popups allow-forms allow-modals allow-pointer-lock allow-downloads allow-presentation" allow="fullscreen; autoplay" allowFullScreen referrerPolicy="no-referrer" /></ContentGuard>
                  {flipUnits.length > 1 && (() => {
                    // with units: only the lessons of the playing unit, and a ☰ Units button back to the units
                    const g = hasGroups ? flipUnits.find((u) => u.id === unitNow)?.group ?? null : undefined;
                    const list = g === undefined ? flipUnits : flipUnits.filter((u) => (u.group ?? null) === g);
                    return <UnitBar units={list.map((u) => ({ id: u.id, label: unitLabel(u) }))} current={unitNow} onPick={setFlipUnit} loading={flip.isFetching} kid={kid} cd={comp?.type === 'CD'}
                      home={hasGroups ? { label: g ?? 'Units', onClick: () => setCdMenu('') } : undefined} />;
                  })()}
                  {cdFiles.length > 1 && <UnitBar units={cdFiles.map((f) => ({ id: f.path, label: f.label, badge: f.home ? '🏠' : f.end ? '🏁' : undefined }))} current={cdFile || cdFiles.find((f) => f.url === (flip.data as any).url)?.path || cdFiles[0].path} onPick={setCdFile} kid={kid} cd />}
                </div>)
          : !comp?.hasPdf ? <div className="m-auto max-w-sm text-center text-slate-500"><FileText className="mx-auto mb-2 size-10" />This part has resources only — see the files listed for it.</div>
            : docError ? <div className="m-auto"><ErrorBox error={new Error(docError)} /></div>
              : showCards ? (!doc ? <Spinner className="m-auto size-8" /> : <ContentGuard className="absolute inset-0"><CardDeck key={`${comp.id}-${docRev}`} doc={doc} page={page} onPage={setPage} componentId={comp.id} type={comp.type} kid={kid} rtl={rtl} only={comp.displayMode === 'DANGLER' ? 'hang' : undefined} dieLine={comp.dieLine} /></ContentGuard>)
              : pdfFlip && doc && !editHot && topFlip ? <ContentGuard className="absolute inset-0"><PdfTopFlip doc={doc} page={page} pages={pages} onPage={go} shape={shape} componentId={comp.id} kid={kid}
                  games={(b?.games ?? []).map((g: any) => ({ id: g.id, title: g.title }))} soundUrl={b?.flipSound ? '/api/reader/flip-sound' : null} /></ContentGuard>
              : pdfFlip && doc && !editHot && (shape(page) > 1) === (shape(1) > 1) ? <ContentGuard className="absolute inset-0"><PdfCurlbook doc={doc} page={page} pages={pages} onPage={go} onWide={setWide} layout={layout} shape={shape}
                  componentId={comp.id} kid={kid} games={(b?.games ?? []).map((g: any) => ({ id: g.id, title: g.title }))} onZoom={() => setAsBook(false)}
                  rtl={rtl} soundUrl={b?.flipSound ? '/api/reader/flip-sound' : null} /></ContentGuard>
              : pdfFlip ? (!doc ? <Spinner className="m-auto size-8" /> : <ContentGuard className="absolute inset-0"><PdfFlipbook doc={doc} page={page} pages={pages} onPage={go} onWide={setWide} layout={layout} shape={shape} componentId={comp.id}
                  editing={editHot} kid={kid} games={(b?.games ?? []).map((g: any) => ({ id: g.id, title: g.title }))} /></ContentGuard>)
              : <>{loadingDoc && <Spinner className="absolute left-1/2 top-1/2 size-8" />}<ContentGuard className="relative"><canvas ref={canvas} className={cn('block bg-white shadow-xl', kid ? 'rounded-2xl' : 'rounded')} aria-label={page < first ? 'Intro page' : `Page ${pageName(page, first)} of ${pages - first + 1}`} />{doc && comp && <HotspotLayer componentId={comp.id} page={page} editing={editHot} kid={kid} games={(b?.games ?? []).map((g: any) => ({ id: g.id, title: g.title }))} />}</ContentGuard></>}
        </main>
        {owl && comp && <TutorPanel key={`${comp.id}-${flipMode}`} editionId={editionId} componentId={comp.id} page={flipMode ? flipPages[0] ?? 0 : spread[0]} toPage={flipMode ? flipPages[1] : spread[1]} flip={flipMode} onGo={go} onClose={() => setOwl(false)} />}
        {!owl && !home && (lessonResources.length > 0 || lessonWork.length > 0 || lessonGames.length > 0 || (!kid && lessonHere)) && (
          <aside className="hidden w-64 shrink-0 overflow-y-auto border-l border-slate-200 bg-white p-3 text-sm xl:block">
            {!kid && lessonHere && <Link href={`/teacher/ai?editionId=${editionId}&lessonId=${lessonHere.id}`} className="mb-3 block rounded-lg bg-violet-50 px-3 py-2 font-medium text-violet-800 hover:bg-violet-100">✨ AI assistant for this lesson</Link>}
            {lessonWork.length > 0 && <><p className="pb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{kid ? '📝 Homework' : 'Assigned work'}</p>
              {lessonWork.map((a: any) => <Link key={a.id} href={kid ? `/homework/${a.id}` : `/teacher/assessments/${a.id}`} className="mb-1 block rounded-lg bg-amber-50 px-3 py-2 font-medium text-amber-900 hover:bg-amber-100">{a.title}</Link>)}</>}
            {lessonGames.length > 0 && <><p className="pb-2 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">{kid ? '🎮 Play' : 'Games'}</p>
              {lessonGames.map((g: any) => <Link key={g.id} href={kid ? `/learn/games/${g.id}` : `/teacher/games/${g.id}`} className="mb-1 block rounded-lg bg-emerald-50 px-3 py-2 font-medium text-emerald-900 hover:bg-emerald-100">{g.title}</Link>)}</>}
            {lessonResources.length > 0 && <><p className="pb-2 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Resources</p>
              {lessonResources.map((r: any) => (
                <button key={r.id} onClick={() => router.push(`/view/${r.assetId}?t=${encodeURIComponent(r.title)}&e=${r.ext}`)}
                  className="mb-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50">
                  <span className="grid size-7 shrink-0 place-items-center rounded bg-slate-100 text-[9px] font-bold uppercase">{r.ext}</span><span className="flex-1 truncate">{r.title}</span><ExternalLink className="size-3 text-slate-500" /></button>
              ))}</>}
          </aside>
        )}
      </div>
    </div>
  );
}

const UNIT_COLOURS = ['from-orange-400 to-pink-500', 'from-sky-400 to-indigo-500', 'from-emerald-400 to-teal-600', 'from-violet-400 to-fuchsia-500', 'from-amber-400 to-orange-500', 'from-rose-400 to-red-500', 'from-cyan-400 to-blue-600', 'from-lime-400 to-green-600'];

/** The units of a CD / flipbook as big coloured buttons under the player, named after their files; ◀ ▶ go to the unit before / after. */
function UnitBar({ units, current, onPick, loading, kid, cd, home }: { units: { id: string; label: string; badge?: string }[]; current?: string; onPick: (id: string) => void; loading?: boolean; kid?: boolean; cd?: boolean; home?: { label: string; onClick: () => void } }) {
  const i = Math.max(0, units.findIndex((u) => u.id === current));
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { row.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }, [current]);
  const arrow = 'grid size-11 shrink-0 place-items-center rounded-full bg-white/15 text-white ring-1 ring-white/25 hover:bg-white/25 disabled:opacity-30';
  return (
    <nav aria-label={cd ? 'CD units' : 'Units'} className="flex shrink-0 items-center gap-2 bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-950 px-2 py-2 shadow-[0_-6px_20px_rgba(0,0,0,.25)]">
      {home && <button type="button" onClick={home.onClick} title="Back to all the units" className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-amber-400 px-3.5 text-sm font-black text-slate-900 shadow hover:bg-amber-300">
        ☰ <span className="max-w-[8rem] truncate">{home.label === 'Units' ? 'Units' : `${home.label} · Units`}</span></button>}
      <button type="button" className={arrow} onClick={() => onPick(units[i - 1].id)} disabled={i === 0} aria-label="Unit before"><ChevronLeft className="size-6" /></button>
      <div ref={row} className="flex min-w-0 flex-1 snap-x gap-2 overflow-x-auto px-1.5 py-1.5 [scrollbar-width:thin]">
        {units.map((u, k) => {
          const on = u.id === current;
          return (
            <button key={u.id} type="button" onClick={() => onPick(u.id)} aria-current={on} title={u.label}
              className={cn('group flex shrink-0 snap-center items-center gap-2 rounded-2xl py-1.5 pl-1.5 font-bold transition-all', u.label.length <= 2 && !u.badge ? 'pr-1.5' : 'pr-4',
                on ? `bg-gradient-to-r ${UNIT_COLOURS[k % UNIT_COLOURS.length]} scale-105 text-white shadow-lg ring-2 ring-white` : 'bg-white/95 text-slate-800 hover:-translate-y-0.5 hover:bg-white hover:shadow-md',
                kid ? 'text-base' : 'text-sm')}>
              <span className={cn('grid size-8 shrink-0 place-items-center rounded-xl text-sm font-black', on ? 'bg-white/25 text-white' : `bg-gradient-to-br ${UNIT_COLOURS[k % UNIT_COLOURS.length]} text-white`)}>
                {on && loading ? <Spinner className="size-4" /> : u.badge ?? (u.label.length <= 2 ? u.label : k + 1)}</span>
              {!(u.label.length <= 2 && !u.badge) && <span className="max-w-[14rem] truncate">{u.label}</span>}
            </button>);
        })}
      </div>
      <button type="button" className={arrow} onClick={() => onPick(units[i + 1].id)} disabled={i >= units.length - 1} aria-label="Unit after"><ChevronRight className="size-6" /></button>
    </nav>
  );
}

// The book's start screen: every part as a big button — Student Book, Workbook, CD, App…
const PART_ICON: Record<string, string> = { STUDENT_BOOK: '📘', HOMEWORK_BOOK: '📒', WORKBOOK: '📗', TEACHER_GUIDE: '📕', FLASHCARDS: '🃏', TEACHER_CARDS: '🃏', DANGLERS: '🎏', POSTERS: '🖼️', CD: '💿', MOBILE_APP: '📱', OTHER: '📎' };
// Gradient clay colours for the part buttons: light top, bright middle, deep bottom.
const PART_GRAD = [['#a5b4fc', '#6366f1', '#4338ca'], ['#6ee7b7', '#10b981', '#047857'], ['#fda4af', '#f43f5e', '#be123c'], ['#fde68a', '#f59e0b', '#c2410c'],
  ['#e9d5ff', '#a855f7', '#7e22ce'], ['#a5f3fc', '#06b6d4', '#0e7490'], ['#fed7aa', '#f97316', '#c2410c'], ['#fbcfe8', '#ec4899', '#be185d']];
const clay = (g: string[]) => ({ backgroundImage: `linear-gradient(160deg, ${g[0]}, ${g[1]} 55%, ${g[2]})`, boxShadow: `inset 0 -14px 18px #0000002e, inset 0 10px 16px #ffffff70, 0 22px 34px -8px ${g[1]}aa` });
function PartMenu({ parts, title, onOpen, kid, current, about }: { parts: any[]; title: string; onOpen: (c: any) => void; kid?: boolean; current?: string; about?: any }) {
  const pct = (c: any) => c.progress && c.pageCount ? Math.min(100, Math.round((c.progress.maxPage / c.pageCount) * 100)) : 0;
  const what = (c: any) => c.progress && c.pageCount ? `Continue · ${pct(c)}%` : c.type === 'MOBILE_APP' ? 'Mobile app' : c.type === 'CD' ? (c.flipbook ? 'CD · Play' : 'CD') : c.flipbook ? 'Flipbook' : c.hasPdf ? (c.pageCount ? `${c.pageCount} pages` : 'Book') : 'Resources';
  // The main part is shown as a big banner: the one used last, else the Student Book, else the first part.
  const used = parts.filter((c) => c.progress).sort((x, y) => String(y.progress.updatedAt ?? '').localeCompare(String(x.progress.updatedAt ?? '')));
  const main = used[0] ?? parts.find((c) => c.type === 'STUDENT_BOOK') ?? parts[0];
  const others = parts.filter((c) => c !== main);
  const g = (c: any) => PART_GRAD[parts.indexOf(c) % PART_GRAD.length];
  const gloss = <span aria-hidden className="pointer-events-none absolute inset-x-[12%] top-2 h-[30%] rounded-[2rem] bg-gradient-to-b from-white/50 to-white/0" />;
  const ring = 'focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-brand-500';
  if (!main) return null;
  const p = pct(main);
  const action = main.progress ? '▶ Continue reading' : main.hasPdf || main.flipbook ? '▶ Open the book' : '▶ Open';
  return (
    <div className="m-auto w-full max-w-5xl px-4 py-6 text-center">
      <p className={cn('font-black text-slate-900', kid ? 'text-3xl' : 'text-2xl')}>{title}</p>
      <h2 className={cn('mt-1 font-semibold text-slate-600', kid ? 'text-xl' : 'text-lg')}>What would you like to open?</h2>
      <button onClick={() => onOpen(main)} aria-label={`Open ${main.title}`} style={clay(g(main))}
        className={cn('group relative mt-6 flex w-full animate-[kg-rise_.7s_cubic-bezier(.34,1.56,.64,1)_backwards] flex-col items-center gap-4 rounded-[2.75rem] px-6 py-7 text-white transition duration-300 hover:-translate-y-1 sm:flex-row sm:justify-center sm:gap-10 sm:px-10 sm:text-left', ring, main.id === current && 'ring-4 ring-white')}>
        {gloss}
        <span aria-hidden className="relative animate-[float-y_3.5s_ease-in-out_infinite] text-[84px] leading-none drop-shadow-[0_12px_8px_rgba(0,0,0,0.3)] sm:text-[130px]">{PART_ICON[main.type] ?? '📘'}</span>
        <span className="relative flex flex-col items-center gap-2 sm:items-start">
          <span className="text-sm font-bold text-white/90">{main.progress ? 'Keep going!' : 'Start here!'}</span>
          <span className={cn('font-black leading-tight [text-shadow:0_2px_0_#0002]', kid ? 'text-3xl sm:text-4xl' : 'text-2xl sm:text-4xl')}>{main.title}</span>
          {p > 0 && <span className="block h-3.5 w-64 max-w-full overflow-hidden rounded-full bg-white/30 shadow-[inset_0_2px_4px_#0002] sm:w-80" aria-label={`${p}% read`}>
            <span className="block h-full animate-[kg-grow_1.6s_ease-out_backwards] rounded-full bg-gradient-to-r from-white to-amber-200" style={{ width: `${p}%` }} /></span>}
          {main.progress && <span className="text-sm font-bold text-white/90">You&apos;re on page {main.progress.lastPage}{p > 0 && ` · ${p}% done`}</span>}
          <span className="mt-1 rounded-full bg-white px-6 py-2.5 text-lg font-black text-slate-900 shadow-[0_6px_0_rgba(0,0,0,0.15)]">{action}</span>
        </span>
      </button>
      {others.length > 0 && <div className="mt-7 flex flex-wrap justify-center gap-4 sm:gap-5">
        {others.map((c, i) => (
          <div key={c.id} className="w-[calc(50%-0.5rem)] animate-[kg-rise_.7s_cubic-bezier(.34,1.56,.64,1)_backwards] [perspective:600px] sm:w-[calc(33.333%-0.84rem)] lg:w-[calc(20%-1rem)]" style={{ animationDelay: `${(i + 1) * 0.1}s` }}>
            <button onClick={() => onOpen(c)} aria-label={`Open ${c.title}`} style={clay(g(c))}
              className={cn('group relative flex size-full min-h-40 flex-col items-center justify-center gap-1 rounded-[2rem] px-3 py-5 text-white transition duration-300 hover:[transform:rotateX(10deg)_translateY(-8px)]', ring, c.id === current && 'ring-4 ring-white')}>
              {gloss}
              <span aria-hidden className="relative animate-[float-y_3.2s_ease-in-out_infinite] text-6xl leading-none drop-shadow-[0_8px_6px_rgba(0,0,0,0.3)]" style={{ animationDelay: `${-i * 0.6}s` }}>{PART_ICON[c.type] ?? '📘'}</span>
              <span className="relative mt-2 text-lg font-black leading-tight [text-shadow:0_2px_0_#0002]">{c.title}</span>
              <span className="relative text-sm font-bold text-white/90">{what(c)}</span>
            </button>
          </div>))}
      </div>}
      {about && <AboutBook about={about} parts={parts} kid={kid} />}
    </div>);
}

/** "About this book" from the publisher: author, introduction, what children learn, standards, skills, scope and sequence. */
/** Headings of "About this book" in the book's own language (English otherwise). */
const ABOUT_WORDS: Record<string, string[]> = {
  en: ['About this book', 'Author', 'What children will learn', 'Standards used', 'Skills', 'Level'],
  ar: ['عن هذا الكتاب', 'المؤلف', 'ماذا سيتعلم الأطفال', 'المعايير المستخدمة', 'المهارات', 'المستوى'],
  fr: ['À propos de ce livre', 'Auteur', 'Ce que les enfants vont apprendre', 'Référentiels utilisés', 'Compétences', 'Niveau'],
  de: ['Über dieses Buch', 'Autor', 'Was die Kinder lernen', 'Verwendete Standards', 'Fähigkeiten', 'Niveau'],
  es: ['Sobre este libro', 'Autor', 'Lo que aprenderán los niños', 'Estándares utilizados', 'Habilidades', 'Nivel'],
  ur: ['اس کتاب کے بارے میں', 'مصنف', 'بچے کیا سیکھیں گے', 'استعمال شدہ معیارات', 'مہارتیں', 'سطح'],
  hi: ['इस पुस्तक के बारे में', 'लेखक', 'बच्चे क्या सीखेंगे', 'उपयोग किए गए मानक', 'कौशल', 'स्तर'],
};

function AboutBook({ about: base, parts, kid }: { about: any; parts: any[]; kid?: boolean }) {
  const n = base.native; const [inNative, setInNative] = useState(false);
  const about = inNative && n ? { ...base, ...n, author: n.author || base.author } : base;
  const W = (inNative && n && ABOUT_WORDS[n.lang]) || ABOUT_WORDS.en;
  const scope = base.showScope !== false ? parts.filter((c) => c.units?.length) : [];
  const box = 'rounded-3xl border border-slate-200 bg-white/90 p-5 text-left shadow-sm';
  const h = cn('flex items-center gap-2 font-black text-slate-900', kid ? 'text-xl' : 'text-lg');
  if (!about.author && !about.introduction && !about.learning?.length && !about.standards?.length && !about.skills?.length && !scope.length) return null;
  const rtl = inNative && n?.rtl;
  return (
    <section aria-labelledby="about-book" className="mt-10 space-y-4 text-left">
      <h2 id="about-book" className={cn('text-center font-black text-slate-900', kid ? 'text-3xl' : 'text-2xl')} dir={rtl ? 'rtl' : undefined}>{W[0]}</h2>
      {n && <div role="group" aria-label="Language" className="flex justify-center gap-2">
        {[[false, 'English'], [true, n.native || n.name]].map(([v, label]) => (
          <button key={String(v)} type="button" aria-pressed={inNative === v} onClick={() => setInNative(v as boolean)}
            className={cn('rounded-full px-4 py-1.5 text-sm font-bold ring-1 transition', inNative === v ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50')}>🌐 {label as string}</button>))}
      </div>}
      <div className="space-y-4" dir={rtl ? 'rtl' : undefined} lang={inNative && n ? n.lang : undefined}>
      {(about.author || about.introduction || about.level) && <div className={cn(box, rtl && 'text-right')}>
        {about.author && <p className="text-sm font-semibold text-slate-600">✍️ {W[1]}: <span className="text-slate-900">{about.author}</span></p>}
        {about.level && <p className={cn('text-sm font-semibold text-slate-600', about.author && 'mt-1')}>📶 {W[5]}: <span className="text-slate-900">{about.level}</span></p>}
        {about.introduction && <div className={cn('space-y-2 leading-relaxed text-slate-700', (about.author || about.level) && 'mt-3', kid ? 'text-lg' : 'text-base')}>{String(about.introduction).split(/\n+/).map((t: string, i: number) => <p key={i}>{t}</p>)}</div>}
      </div>}
      <div className="grid gap-4 md:grid-cols-2">
        {about.learning?.length > 0 && <div className={cn(box, rtl && 'text-right')}>
          <h3 className={h}>🌱 {W[2]}</h3>
          <ul className="mt-3 space-y-2">{about.learning.map((t: string) => <li key={t} className="flex gap-2 text-slate-700"><span aria-hidden className="text-emerald-600">✔</span><span>{t}</span></li>)}</ul>
        </div>}
        {(about.standards?.length > 0 || about.skills?.length > 0) && <div className={cn(box, rtl && 'text-right')}>
          {about.standards?.length > 0 && <><h3 className={h}>🎯 {W[3]}</h3>
            <ul className="mt-3 space-y-2">{about.standards.map((x: any) => <li key={x.name} className="text-slate-700"><b className="text-slate-900">{x.name}</b>{x.detail && <span className="text-slate-600"> — {x.detail}</span>}</li>)}</ul></>}
          {about.skills?.length > 0 && <><h3 className={cn(h, about.standards?.length > 0 && 'mt-5')}>🧩 {W[4]}</h3>
            <div className="mt-3 flex flex-wrap gap-2">{about.skills.map((x: string) => <span key={x} className="rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-800">{x}</span>)}</div></>}
        </div>}
      </div>
      </div>
      {scope.length > 0 && <div className={box}>
        <h3 className={h}>🗺️ Scope and sequence</h3>
        <div className="mt-3 space-y-2">{scope.map((c) => (
          <details key={c.id} className="rounded-2xl border border-slate-200" open={scope.length === 1}>
            <summary className="cursor-pointer px-4 py-3 font-bold text-slate-900">{PART_ICON[c.type] ?? '📘'} {c.title} <span className="text-sm font-normal text-slate-500">· {c.units.length} unit{c.units.length === 1 ? '' : 's'}</span></summary>
            <ol className="divide-y divide-slate-100 border-t border-slate-100">{c.units.map((u: any) => (
              <li key={u.id} className="px-4 py-2.5 text-sm"><b className="text-slate-900">Unit {u.number}: {u.title}</b>
                {u.lessons.length > 0 && <span className="text-slate-600"> — {u.lessons.map((l: any) => l.title).join(' · ')}</span>}</li>))}</ol>
          </details>))}</div>
      </div>}
    </section>);
}

/**
 * A CD whose lessons are put in units: big tiles for the units (and any lesson on its own);
 * a unit's tile opens its lessons, a lesson's tile plays it.
 */
function CdMenu({ units, open, onOpen, onPlay, title, kid, current }: { units: { id: string; group: string | null; label: string }[]; open: string; onOpen: (g: string) => void; onPlay: (id: string) => void; title: string; kid?: boolean; current?: string }) {
  type Tile = { key: string; label: string; sub?: string; act: () => void; on?: boolean };
  let tiles: Tile[];
  if (!open) {
    const seen = new Set<string>(); tiles = [];
    for (const u of units) {
      if (!u.group) { tiles.push({ key: u.id, label: u.label, sub: 'Play', act: () => onPlay(u.id), on: u.id === current }); continue; }
      if (seen.has(u.group)) continue; seen.add(u.group);
      const n = units.filter((x) => x.group === u.group).length; const g = u.group;
      tiles.push({ key: `g:${g}`, label: g, sub: `${n} lesson${n === 1 ? '' : 's'}`, act: () => onOpen(g), on: units.some((x) => x.group === g && x.id === current) });
    }
  } else tiles = units.filter((u) => u.group === open).map((u) => ({ key: u.id, label: u.label, sub: 'Play', act: () => onPlay(u.id), on: u.id === current }));
  return (
    <div className="absolute inset-0 overflow-auto bg-gradient-to-br from-indigo-950 via-slate-900 to-violet-950 p-5 sm:p-8">
      <div className="mx-auto max-w-5xl">
        <div className="mb-5 flex flex-wrap items-center gap-3 text-white">
          {open && <button type="button" onClick={() => onOpen('')} className="flex items-center gap-1 rounded-full bg-white/15 px-4 py-2 text-sm font-bold ring-1 ring-white/25 hover:bg-white/25"><ChevronLeft className="size-4" />All units</button>}
          <div><p className="text-xs font-semibold uppercase tracking-widest text-white/60">💿 {title}</p>
            <h2 className={cn('font-black', kid ? 'text-3xl' : 'text-2xl')}>{open || 'Choose a unit'}</h2>
            {open && <p className="text-sm text-white/70">Choose a lesson</p>}</div>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {tiles.map((t, k) => (
            <button key={t.key} type="button" onClick={t.act} aria-label={open ? `Play ${t.label}` : t.sub === 'Play' ? `Play ${t.label}` : `Open ${t.label}`}
              className={cn('group relative flex aspect-[4/3] flex-col items-center justify-center gap-2 overflow-hidden rounded-3xl bg-gradient-to-br p-4 text-center text-white shadow-lg transition hover:-translate-y-1 hover:shadow-2xl focus-visible:outline focus-visible:outline-4 focus-visible:outline-white',
                UNIT_COLOURS[k % UNIT_COLOURS.length], t.on && 'ring-4 ring-white')}>
              <span className="grid size-14 place-items-center rounded-2xl bg-white/25 text-2xl font-black shadow-inner">{open ? k + 1 : t.sub === 'Play' ? '▶' : (t.label.match(/\d+/)?.[0] ?? '📁')}</span>
              <span className={cn('line-clamp-2 font-black leading-tight drop-shadow', kid ? 'text-xl' : 'text-lg')}>{t.label}</span>
              <span className="rounded-full bg-black/20 px-3 py-0.5 text-xs font-semibold">{open ? '▶ Play' : t.sub}</span>
            </button>))}
        </div>
      </div>
    </div>
  );
}

/** Units and lessons of a book part as a dropdown: one click opens it, a unit opens its lessons, a lesson goes to its page. */
function UnitPicker({ units, current, go }: { units: any[]; current?: string; go: (page: number) => void }) {
  const [open, setOpen] = useState(false);
  const here = units.find((u) => u.lessons.some((l: any) => l.id === current));
  const lesson = here?.lessons.find((l: any) => l.id === current);
  const [unit, setUnit] = useState<string | null>(here?.id ?? null);
  useEffect(() => { if (here) setUnit(here.id); }, [here?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="ml-2 mt-1">
      <button onClick={() => setOpen(!open)} aria-expanded={open}
        className={cn('flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left', open ? 'border-brand-300 bg-brand-50' : 'border-slate-200 hover:bg-slate-50')}>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Units & lessons</span>
          <span className="block truncate text-slate-800">{lesson ? `Unit ${here.number} · ${lesson.number}. ${lesson.title}` : 'Choose a unit or lesson'}</span>
        </span>
        <span className={cn('text-slate-500 transition-transform', open && 'rotate-180')}>▾</span>
      </button>
      {open && (
        <div className="mt-1 rounded-lg border border-slate-200 bg-white p-1 shadow-sm">
          {units.map((u) => (
            <div key={u.id}>
              <button onClick={() => setUnit(unit === u.id ? null : u.id)} aria-expanded={unit === u.id}
                className={cn('flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs font-semibold', unit === u.id ? 'text-brand-800' : 'text-slate-600 hover:bg-slate-50')}>
                <span className={cn('inline-block transition-transform', unit === u.id && 'rotate-90')}>▸</span>
                <span className="truncate">Unit {u.number}: {u.title}</span>
                <span className="ml-auto shrink-0 font-normal text-slate-400">{u.lessons.length}</span>
              </button>
              {unit === u.id && u.lessons.map((l: any) => (
                <button key={l.id} disabled={!l.pageStart} onClick={() => { if (l.pageStart) { go(l.pageStart); setOpen(false); } }}
                  className={cn('ml-4 flex w-[calc(100%-1rem)] justify-between rounded-md px-2 py-1 text-left disabled:opacity-50', current === l.id ? 'bg-amber-50 font-medium text-amber-900' : 'hover:bg-slate-50')}>
                  <span className="truncate">{l.number}. {l.title}</span>{l.pageStart && <span className="text-xs text-slate-600">p.{l.pageStart}</span>}</button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The page box: shows the printed book's page number, or "Intro" for the pages before page 1. */
function PageBox({ page, first, pages, go }: { page: number; first: number; pages: number; go: (n: number) => void }) {
  const shown = pageName(page, first);
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  const commit = () => {
    const n = parseInt(draft, 10);
    if (Number.isFinite(n) && n >= 1) go(n + first - 1); else if (/^intro/i.test(draft.trim()) && first > 1) go(1); else setDraft(shown);
  };
  return <input inputMode="numeric" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
    onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} onFocus={(e) => e.target.select()}
    aria-label={page < first ? 'Intro page — type a page number to go there' : `Page ${shown} of ${pages - first + 1}`}
    className={cn('rounded-lg border border-slate-300 px-2 py-1 text-center', page < first ? 'w-16 italic text-slate-500' : 'w-14')} />;
}
