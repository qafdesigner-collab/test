'use client';
import { Suspense, use, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ChevronLeft, ChevronRight, LayoutGrid, Maximize, Minimize, X } from 'lucide-react';
import { api } from '@/lib/api';
import { ErrorBox, PageLoader, Spinner } from '@/components/ui';
import { ContentGuard } from '@/components/content-guard';
import { openPdf, type FileLink } from '@/lib/protected-pdf';
import { renderDocx, renderPptx } from '@/lib/office-view';
import type { SlideShow } from '@/lib/pptx-view';
import { playStep, prepare, transitionIn } from '@/lib/pptx-play';
import { useMe } from '@/lib/session';
import { Download } from 'lucide-react';

/** View-only viewer: resources are shown inside the platform, never handed over as a file. */
function Viewer({ assetId }: { assetId: string }) {
  const p = useSearchParams(); const title = p.get('t') ?? 'Resource'; const ext = (p.get('e') ?? '').toLowerCase();
  // inside another page (e.g. the story player): no top bar
  const embed = p.get('embed') === '1';
  // story files: never a Download button
  const noDownload = p.get('nd') === '1';
  const me = useMe().data as any; const staff = !!me?.roles?.some((x: string) => x.startsWith('PUBLISHER_'));
  const [link, setLink] = useState<FileLink | null>(null); const [err, setErr] = useState<unknown>(null); const url = link?.url ?? null;
  useEffect(() => { api.get<FileLink>(`/assets/${assetId}/link`).then(setLink).catch(setErr); }, [assetId]);
  return (
    <div className="flex h-screen flex-col bg-slate-100">
      {!embed && <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-2">
        <button onClick={() => history.back()} className="focus-ring rounded-lg p-2 hover:bg-slate-100" aria-label="Back"><ArrowLeft className="size-5" /></button>
        <h1 className="min-w-0 flex-1 truncate font-semibold text-slate-900">{title}</h1>
        {staff && !noDownload && <button onClick={async () => { try { const r = await api.get<FileLink>(`/assets/${assetId}/link?download=1`); location.href = r.url; } catch (e) { setErr(e); } }}
          className="focus-ring inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white"><Download className="size-4" />Download</button>}
      </header>}
      <main className="relative min-h-0 flex-1 overflow-auto">
        {err ? <div className="p-6"><ErrorBox error={err} /></div> : !url ? <PageLoader /> : (
          <ContentGuard className="min-h-full" fixed>
            {ext === 'pdf' ? <PdfPages link={link!} assetId={assetId} />
              : ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext) ? <div className="grid min-h-full place-items-center p-4"><img src={url!} alt={title} draggable={false} className="max-h-[85vh] max-w-full rounded shadow-lg" /></div>
              : ['mp3', 'wav', 'm4a', 'ogg'].includes(ext) ? <div className="grid min-h-full place-items-center p-6"><audio src={url} controls controlsList="nodownload noplaybackrate" className="w-full max-w-xl" /></div>
              : ['mp4', 'webm', 'mov'].includes(ext) ? <div className="grid min-h-full place-items-center p-4"><video src={url} controls controlsList="nodownload" disablePictureInPicture className="max-h-[85vh] max-w-full rounded bg-black" /></div>
              : ext === 'swf' ? <SwfPlayer url={url!} />
              : ['pptx', 'ppsx', 'docx'].includes(ext) ? <OfficeDoc url={url!} kind={ext === 'docx' ? 'docx' : 'pptx'} />
              : ['ppt', 'pps', 'doc', 'xls', 'xlsx'].includes(ext) ? <p className="m-auto max-w-md p-8 text-center text-slate-700">This is an older Office file (.{ext}) that cannot be shown in a web browser. Please ask the publisher to upload it as {ext.startsWith('x') ? 'PDF' : ext.startsWith('d') ? 'DOCX or PDF' : 'PPTX or PDF'}{ext.startsWith('p') ? ' (in PowerPoint: File → Save As → PowerPoint Presentation .pptx)' : ''}.</p>
              : ['html', 'htm'].includes(ext) ? <iframe src={url} title={title} sandbox="allow-scripts allow-forms" className="absolute inset-0 size-full border-0 bg-white" />
              : <p className="m-auto max-w-md p-8 text-center text-slate-700">This kind of file (.{ext || '?'}) cannot be shown inside the platform. Please ask the publisher for a PDF version.</p>}
          </ContentGuard>)}
      </main>
    </div>
  );
}

/**
 * PDF resources: every page has its place, but only the pages near the screen are drawn and pages far away are
 * cleared again. Phones and tablets (iPad/iPhone in particular) allow a web page only limited drawing memory —
 * drawing all pages at once left every page after the first blank there.
 */
function PdfPages({ link, assetId }: { link: FileLink; assetId: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<string | null>(null); const [sizes, setSizes] = useState<{ w: number; h: number }[] | null>(null);
  const [width, setWidth] = useState(800); const [current, setCurrent] = useState(1);
  const doc = useRef<any>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const d = await openPdf(link, () => api.get<FileLink>(`/assets/${assetId}/link`));
      if (cancelled) { d.destroy(); return; }
      doc.current = d;
      // every page takes the size of page 1 until it is drawn (asking each page first would download the whole file)
      const vp = (await d.getPage(1)).getViewport({ scale: 1 });
      if (!cancelled) setSizes(Array.from({ length: d.numPages }, () => ({ w: vp.width, h: vp.height })));
    })().catch((e) => { if (!cancelled) setErr(e?.message ?? 'Could not open the file'); });
    return () => { cancelled = true; doc.current?.destroy(); doc.current = null; };
  }, [link]);
  useEffect(() => {
    const fit = () => setWidth(Math.min((host.current?.clientWidth ?? 900) - 32, 1000));
    fit(); window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit);
  }, []);
  // draw pages as they come near the screen; clear pages that are far away
  useEffect(() => {
    if (!sizes || !host.current) return;
    const root = host.current.closest('main');
    const tasks = new Map<number, any>();
    const draw = async (el: HTMLDivElement, n: number) => {
      if (el.querySelector('canvas') || tasks.has(n) || !doc.current) return;
      const page = await doc.current.getPage(n); const base = page.getViewport({ scale: 1 });
      const scale = width / base.width; const css = page.getViewport({ scale });
      el.style.height = `${Math.round(css.height)}px`; // its own shape
      const r = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(4_000_000 / (css.width * css.height))); // keep each page under ~4 million pixels
      const vp = page.getViewport({ scale: scale * r });
      const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      c.style.width = '100%'; c.style.height = '100%'; c.style.display = 'block';
      el.appendChild(c);
      const task = page.render({ canvasContext: c.getContext('2d')!, viewport: vp }); tasks.set(n, task);
      try { await task.promise; } catch { /* cleared while drawing */ } finally { tasks.delete(n); }
    };
    const clear = (el: HTMLDivElement, n: number) => { tasks.get(n)?.cancel?.(); const c = el.querySelector('canvas'); if (c) { c.width = 0; c.height = 0; c.remove(); } };
    const near = new IntersectionObserver((entries) => {
      for (const e of entries) { const el = e.target as HTMLDivElement; const n = Number(el.dataset.page); if (e.isIntersecting) draw(el, n); else clear(el, n); }
    }, { root, rootMargin: '1200px 0px' });
    const seen = new IntersectionObserver((entries) => {
      const vis = entries.filter((e) => e.isIntersecting).map((e) => Number((e.target as HTMLElement).dataset.page));
      if (vis.length) setCurrent(Math.min(...vis));
    }, { root, threshold: 0.5 });
    const els = Array.from(host.current.querySelectorAll<HTMLDivElement>('[data-page]'));
    els.forEach((el) => { near.observe(el); seen.observe(el); });
    return () => { near.disconnect(); seen.disconnect(); els.forEach((el, i) => clear(el, i + 1)); };
  }, [sizes, width]);
  if (err) return <div className="p-4"><ErrorBox error={new Error(err)} /></div>;
  return (
    <div ref={host} className="p-4">
      {!sizes ? <Spinner className="mx-auto my-10 size-8" /> : sizes.map((sz, i) => (
        <div key={i} data-page={i + 1} aria-label={`Page ${i + 1}`} className="mx-auto mb-4 bg-white shadow" style={{ width, height: Math.round((width * sz.h) / sz.w) }} />
      ))}
      {sizes && sizes.length > 1 && <div className="pointer-events-none sticky bottom-3 z-30 flex justify-center"><span className="rounded-full bg-slate-900/80 px-3 py-1 text-sm font-semibold text-white shadow">Page {current} / {sizes.length}</span></div>}
    </div>
  );
}

/** Flash (SWF) resources play with the built-in Flash player (Ruffle) — nothing to install, nothing to download. */
function SwfPlayer({ url }: { url: string }) {
  const host = useRef<HTMLDivElement>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let player: any; let cancelled = false;
    const start = () => {
      if (cancelled || !host.current) return;
      const R = (window as any).RufflePlayer; if (!R?.newest) { setErr('The Flash player could not start'); return; }
      player = R.newest().createPlayer(); player.style.width = '100%'; player.style.height = '100%';
      host.current.appendChild(player); player.load({ url, autoplay: 'on', unmuteOverlay: 'hidden', splashScreen: false, contextMenu: 'off', letterbox: 'on', allowScriptAccess: false, openUrlMode: 'deny' }).catch(() => setErr('This Flash file could not be played'));
    };
    const w = window as any; w.RufflePlayer = w.RufflePlayer || {}; w.RufflePlayer.config = { publicPath: '/api/ruffle/', polyfills: false, autoplay: 'on', warnOnUnsupportedContent: false };
    if (w.RufflePlayer.newest) start();
    else { const sc = document.createElement('script'); sc.src = '/api/ruffle/ruffle.js'; sc.onload = start; sc.onerror = () => setErr('The Flash player could not be loaded'); document.head.appendChild(sc); }
    return () => { cancelled = true; try { player?.remove(); } catch { /* ignore */ } };
  }, [url]);
  return <div className="absolute inset-0 bg-black">{err ? <p className="m-6 rounded-lg bg-white p-4 text-sm text-slate-700">{err}</p> : <div ref={host} className="size-full" />}</div>;
}

/** PowerPoint (.pptx) slides and Word (.docx) documents, drawn inside the platform. */
function OfficeDoc({ url, kind }: { url: string; kind: 'pptx' | 'docx' }) {
  const [res, setRes] = useState<{ html: string; slides?: string[]; show?: SlideShow[]; ratio?: number; total?: number; loading?: boolean } | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let urls: string[] = []; let cancelled = false;
    (async () => {
      const r = await fetch(url, { credentials: 'include' }); if (!r.ok) throw new Error('The file could not be opened');
      // slides appear as soon as the first one is drawn; the rest follow while the teacher starts
      const out = kind === 'pptx'
        ? await renderPptx(await r.arrayBuffer(), (p) => { urls = p.urls; if (!cancelled) setRes({ html: '', ...p, loading: true }); })
        : await renderDocx(await r.arrayBuffer());
      urls = out.urls; if (!cancelled) setRes({ ...out, loading: false });
    })().catch((e) => !cancelled && setErr(e?.message ?? 'The file could not be shown'));
    return () => { cancelled = true; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [url, kind]);
  if (err) return <p className="m-6 rounded-lg bg-white p-4 text-sm text-slate-700">{err}</p>;
  if (!res) return <Spinner className="mx-auto my-10 size-8" />;
  if (res.slides) return <Slideshow slides={res.slides} show={res.show ?? []} ratio={res.ratio ?? 16 / 9} total={res.loading ? Math.max(res.total ?? 0, res.slides.length) : res.slides.length} />;
  return <div className="mx-auto max-w-5xl p-4"><div dangerouslySetInnerHTML={{ __html: res.html }} /></div>;
}

/**
 * A presentation, played like PowerPoint: one slide at a time, as big as the screen allows, with the slide
 * transitions and the click-by-click animations. Next = arrow keys / space / Page Down / a tap / a swipe / ▶;
 * a click while an animation runs finishes it. Full screen, and "All slides" to jump to any slide.
 */
function Slideshow({ slides, show, ratio, total }: { slides: string[]; show: SlideShow[]; ratio: number; total: number }) {
  const n = total;
  const [view, setView] = useState<{ i: number; at: number | 'end'; trans: boolean; nonce: number }>({ i: 0, at: 0, trans: false, nonce: 0 });
  const i = view.i; const ready = !!slides[view.i];
  const [grid, setGrid] = useState(false); const [full, setFull] = useState(false); const [stepNow, setStepNow] = useState(0);
  const box = useRef<HTMLDivElement>(null); const stage = useRef<HTMLDivElement>(null); const slideBox = useRef<HTMLDivElement>(null); const [w, setW] = useState(0);
  const step = useRef(0); const anims = useRef<Animation[]>([]); const token = useRef(0); const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const steps = show[i]?.steps ?? [];
  const goSlide = (k: number, at: number | 'end' = 0, trans = false) => setView((v) => ({ i: Math.max(0, Math.min(n - 1, k)), at, trans, nonce: v.nonce + 1 }));

  function play(k: number) {
    const sec = slideBox.current?.querySelector<HTMLElement>('.kg-slide'); const st = show[view.i]?.steps ?? [];
    if (!sec || !st[k]) return;
    const t = token.current; clearTimeout(timer.current);
    anims.current = playStep(sec, st[k]); step.current = k + 1; setStepNow(k + 1);
    Promise.all(anims.current.map((a) => a.finished.catch(() => {}))).then(() => {
      if (t !== token.current) return;
      if (st[k + 1]?.auto) play(k + 1); else autoAdvance();
    });
  }
  function autoAdvance() { // "advance after" in PowerPoint's Transitions
    const adv = show[view.i]?.advance; const t = token.current;
    if (adv == null || step.current < (show[view.i]?.steps.length ?? 0)) return;
    clearTimeout(timer.current); timer.current = setTimeout(() => { if (t === token.current) nextRef.current(); }, adv);
  }
  function next() {
    const running = anims.current.filter((a) => a.playState !== 'finished');
    if (running.length) { running.forEach((a) => { try { a.finish(); } catch { /* not started yet */ } }); return; }
    if (step.current < steps.length) play(step.current);
    else if (i < n - 1) goSlide(i + 1, 0, true);
  }
  function prev() {
    if (step.current > 0) goSlide(i, step.current - 1);
    else if (i > 0) goSlide(i - 1, 'end');
  }
  const nextRef = useRef(next); nextRef.current = next;

  // a slide comes in: hide what will come in later, catch up to the step asked for, transition, then the automatic effects
  useLayoutEffect(() => {
    if (grid) return;
    const holder = slideBox.current; if (!holder) return;
    holder.innerHTML = slides[view.i] ?? ''; // set here, not by React, so React never redraws it over the effects
    const sec = holder.querySelector<HTMLElement>('.kg-slide'); if (!sec) return;
    const t = ++token.current; clearTimeout(timer.current); anims.current = [];
    const st = show[view.i]?.steps ?? [];
    prepare(sec, st);
    const upto = view.at === 'end' ? st.length : Math.min(view.at, st.length);
    for (let k = 0; k < upto; k++) playStep(sec, st[k]).forEach((a) => { try { a.finish(); } catch { /* ignore */ } });
    step.current = upto; setStepNow(upto);
    const tr = view.trans ? transitionIn(sec, show[view.i]?.transition ?? null) : null;
    const begin = () => { if (t !== token.current) return; if (st[upto]?.auto) play(upto); else autoAdvance(); };
    if (tr) { anims.current = [tr]; tr.finished.then(begin, begin); } else begin();
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, grid, ready]);

  // the slide fits the free space, keeping its shape
  useEffect(() => {
    const el = stage.current; if (!el) return;
    const fit = () => setW(Math.max(0, Math.min(el.clientWidth - 16, (el.clientHeight - 16) * ratio)));
    fit(); const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect();
  }, [ratio, grid]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input,textarea,select,video,audio')) return;
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'].includes(e.key)) { e.preventDefault(); if (grid) setGrid(false); else next(); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(e.key)) { e.preventDefault(); prev(); }
      else if (e.key === 'Home') goSlide(0); else if (e.key === 'End') goSlide(n - 1, 'end');
      else if (e.key === 'Escape') { setGrid(false); if (full && !document.fullscreenElement) setFull(false); }
      else if (e.key === 'f' || e.key === 'F') toggleFull();
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  });
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  async function toggleFull() {
    const el = box.current; if (!el) return;
    if (document.fullscreenElement) { await document.exitFullscreen().catch(() => {}); return; }
    if (full) { setFull(false); return; }
    // iPhone has no full screen for page parts: the slideshow then covers the whole page instead
    if (el.requestFullscreen) await el.requestFullscreen().catch(() => setFull(true)); else setFull(true);
  }
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const btn = 'focus-ring grid size-10 place-items-center rounded-full text-white hover:bg-white/15 disabled:opacity-30';
  const atEnd = i === n - 1 && stepNow >= steps.length;
  return (
    <div ref={box} className={`${full ? 'fixed inset-0 z-50' : 'absolute inset-0'} flex select-none flex-col bg-slate-900`}>
      {grid ? (
        <div className="min-h-0 flex-1 overflow-auto p-4">
          <div className="mx-auto mb-3 flex max-w-6xl items-center justify-between text-white">
            <p className="font-semibold">All slides <span className="font-normal text-white/60">· {n}</span></p>
            <button onClick={() => setGrid(false)} className={btn} aria-label="Close"><X className="size-5" /></button>
          </div>
          <div className="mx-auto grid max-w-6xl grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: n }, (_, k) => slides[k]).map((s, k) => !s ? (
              <div key={k} className="grid aspect-[4/3] place-items-center rounded-lg bg-slate-800 text-xs text-white/60 ring-1 ring-white/20">{k + 1} · loading…</div>
            ) : (
              <button key={k} onClick={() => { goSlide(k); setGrid(false); }} className={`focus-ring overflow-hidden rounded-lg text-left ring-offset-2 ring-offset-slate-900 ${k === i ? 'ring-4 ring-sky-400' : 'ring-1 ring-white/20 hover:ring-white/60'}`}>
                <div className="pointer-events-none" dangerouslySetInnerHTML={{ __html: s.replace(/<(video|audio)\b/g, '<$1 preload="none"') }} />
                <p className="bg-slate-800 px-2 py-1 text-xs text-white/80">{k + 1}</p>
              </button>))}
          </div>
        </div>
      ) : (
        <div ref={stage} className="relative grid min-h-0 flex-1 place-items-center overflow-hidden"
          onPointerDown={(e) => { swipe.current = { x: e.clientX, y: e.clientY }; }}
          onPointerUp={(e) => {
            const s = swipe.current; swipe.current = null; if (!s) return;
            if ((e.target as HTMLElement).closest('video,audio,a')) return; // the video's own buttons
            const dx = e.clientX - s.x, dy = e.clientY - s.y;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { if (dx < 0) next(); else prev(); return; }
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && (e.target as HTMLElement).closest('.kg-slide')) {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); if (e.clientX - r.left < r.width / 4) prev(); else next();
            }
          }}>
          <div ref={slideBox} key={`${view.i}-${view.nonce}`} style={{ width: w }} className="overflow-hidden rounded shadow-2xl" role="img" aria-label={`Slide ${i + 1} of ${n}`} />
          {!ready && <div className="absolute inset-0 grid place-content-center justify-items-center text-white/80"><Spinner className="size-8" /><p className="mt-2 text-sm">Preparing slide {i + 1}…</p></div>}
        </div>
      )}
      <div className="flex shrink-0 items-center justify-center gap-1 border-t border-white/10 bg-slate-950/70 px-2 py-1.5 text-white">
        <button onClick={() => setGrid((g) => !g)} className={btn} aria-label="All slides" title="All slides"><LayoutGrid className="size-5" /></button>
        <div className="mx-auto flex items-center gap-1">
          <button onClick={prev} disabled={i === 0 && stepNow === 0} className={btn} aria-label="Previous"><ChevronLeft className="size-6" /></button>
          <span className="min-w-16 text-center text-sm tabular-nums" aria-live="polite">{i + 1} / {n}</span>
          <button onClick={next} disabled={atEnd} className={btn} aria-label="Next"><ChevronRight className="size-6" /></button>
        </div>
        <button onClick={toggleFull} className={btn} aria-label={full ? 'Leave full screen' : 'Full screen'} title={full ? 'Leave full screen' : 'Full screen'}>{full ? <Minimize className="size-5" /> : <Maximize className="size-5" />}</button>
      </div>
    </div>
  );
}

export default function Page({ params }: { params: Promise<{ assetId: string }> }) {
  const { assetId } = use(params);
  return <Suspense fallback={<PageLoader />}><Viewer assetId={assetId} /></Suspense>;
}
