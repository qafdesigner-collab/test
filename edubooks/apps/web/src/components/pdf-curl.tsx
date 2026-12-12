'use client';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, LayoutGrid, Maximize, Pause, Play, Search, Volume2, VolumeX, X, ZoomIn } from 'lucide-react';
import { cn } from '@/components/ui';
import { HotspotLayer } from '@/components/hotspots';
import type { FlipLayout, Shape } from '@/components/pdf-flip';

type PDFDoc = { numPages: number; getPage: (n: number) => Promise<any> };

/** A short paper "swish" made with the browser's own sound engine (no sound file needed). */
let audioCtx: AudioContext | null = null;
let ownSound: HTMLAudioElement | null = null;
/** The publisher's own sound, decoded once in advance so it starts at the same moment as the page turn. */
let ownBuffer: { url: string; buf: AudioBuffer | null; loading?: Promise<void> } | null = null;
const ctxNow = () => { audioCtx ??= new (window.AudioContext || (window as any).webkitAudioContext)(); if (audioCtx.state === 'suspended') void audioCtx.resume().catch(() => undefined); return audioCtx; };
/** Loads the page-turn sound before the first turn (call when the book opens). */
export function preloadFlipSound(url?: string | null) {
  if (!url || typeof window === 'undefined' || ownBuffer?.url === url) return;
  const entry: NonNullable<typeof ownBuffer> = { url, buf: null }; ownBuffer = entry;
  entry.loading = fetch(url, { credentials: 'include' }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('no sound'))))
    .then((data) => new Promise<AudioBuffer>((ok, bad) => { const c = audioCtx ?? new (window.AudioContext || (window as any).webkitAudioContext)(); audioCtx = c; c.decodeAudioData(data, ok, bad); }))
    .then((buf) => { entry.buf = buf; }).catch(() => { /* falls back to the audio element */ });
  try { ownSound = new Audio(url); ownSound.preload = 'auto'; ownSound.dataset.src = url; } catch { /* no audio */ }
}
/** The page-turn sound: the publisher's own file when there is one, else the built-in swish. Plays immediately. */
export function flipSound(url?: string | null) {
  if (url) {
    try {
      if (ownBuffer?.url === url && ownBuffer.buf) {
        const ctx = ctxNow(); const src = ctx.createBufferSource(); src.buffer = ownBuffer.buf;
        const g = ctx.createGain(); g.gain.value = 0.8; src.connect(g).connect(ctx.destination); src.start(); return;
      }
      preloadFlipSound(url);
      if (!ownSound || ownSound.dataset.src !== url) { ownSound = new Audio(url); ownSound.dataset.src = url; }
      const a = ownSound.cloneNode() as HTMLAudioElement; a.volume = 0.8; void a.play().catch(() => undefined); return;
    } catch { /* built-in below */ }
  }
  builtInSound();
}
function builtInSound() {
  try {
    const ctx = ctxNow(); const len = Math.floor(ctx.sampleRate * 0.45);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) { const t = i / len; d[i] = (Math.random() * 2 - 1) * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.6)), 2) * (1 - t) * 0.5; }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.6;
    src.connect(f).connect(ctx.destination); src.start();
  } catch { /* no sound on this device */ }
}

/** Draws one PDF page into a canvas filling its box. */
function PageImage({ doc, n, w, h }: { doc: PDFDoc; n: number; w: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let task: any; let cancelled = false;
    (async () => {
      const p = await doc.getPage(n); if (cancelled || !ref.current) return;
      const base = p.getViewport({ scale: 1 }); const vp = p.getViewport({ scale: Math.min(w / base.width, h / base.height) });
      const ratio = Math.min(2, window.devicePixelRatio || 1); const c = ref.current;
      c.width = Math.floor(vp.width * ratio); c.height = Math.floor(vp.height * ratio);
      task = p.render({ canvasContext: c.getContext('2d')!, viewport: vp, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined });
      await task.promise.catch(() => undefined);
    })();
    return () => { cancelled = true; task?.cancel?.(); };
  }, [doc, n, w, h]);
  return <canvas ref={ref} className="absolute inset-0 size-full bg-white" aria-label={`Page ${n}`} />;
}

/** Small picture of a page for the thumbnails panel. */
function Thumb({ doc, n, active, onPick }: { doc: PDFDoc; n: number; active: boolean; onPick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null); const box = useRef<HTMLButtonElement>(null); const [seen, setSeen] = useState(false);
  useEffect(() => { const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true)); if (box.current) io.observe(box.current); return () => io.disconnect(); }, []);
  useEffect(() => {
    if (!seen) return; let cancelled = false;
    doc.getPage(n).then(async (p: any) => { if (cancelled || !ref.current) return; const vp = p.getViewport({ scale: 110 / p.getViewport({ scale: 1 }).width }); const c = ref.current; c.width = vp.width; c.height = vp.height; await p.render({ canvasContext: c.getContext('2d')!, viewport: vp }).promise.catch(() => undefined); });
    return () => { cancelled = true; };
  }, [seen, doc, n]);
  return (
    <button ref={box} onClick={onPick} className={cn('flex flex-col items-center gap-1 rounded-lg p-1.5 text-xs text-white/80 hover:bg-white/10', active && 'bg-white/15 text-white ring-2 ring-amber-400')}>
      <canvas ref={ref} className="w-[110px] bg-white shadow" style={{ minHeight: 60 }} /><span>{n}</span>
    </button>
  );
}

/**
 * A FlipHTML5-style flipbook from the book's PDF: pages curl from the corner as you drag or click, with a dark stage
 * and a toolbar (thumbnails, zoom, page sound, previous / next, search, auto flip, full screen).
 */
/**
 * The body of the book under the pages: a hard cover board a little larger than the pages (with the spine showing
 * when the book is closed), the stack of page edges on each side (thicker on the side with more pages) and the
 * soft shadow the book throws on the table.
 */
function BookBody({ wide, pw, ph, left, right, before, after }: { wide: boolean; pw: number; ph: number; left: boolean; right: boolean; before: number; after: number }) {
  const pad = Math.max(6, Math.round(ph * 0.014)); const W = wide ? pw * 2 : pw;
  const closed = wide && right && !left; const backOnly = wide && left && !right;
  const x0 = !wide ? -3 : closed ? pw - 4 : -pad; const x1 = !wide ? W + pad : backOnly ? pw + 4 : W + pad;
  const t = (k: number) => Math.min(10, Math.max(k > 0 ? 2 : 0, Math.ceil(k / 3)));
  const edge = (k: number, dir: -1 | 1) => {
    const n = t(k); if (!n) return undefined;
    const layers = Array.from({ length: n }, (_, i) => `${dir * (i + 1)}px ${(i + 1) * 0.75}px 0 ${i % 2 ? '#ddd9d0' : '#f7f5ef'}`);
    layers.push(`${dir * (n + 1)}px ${(n + 1) * 0.75}px 0 #b9b3a7`, `${dir * (n + 2)}px ${(n + 2) * 0.75 + 2}px 6px rgba(0,0,0,.35)`);
    return layers.join(', ');
  };
  // on phones (one page at a time) the binding is on the left, the remaining pages on the right
  const leftK = wide ? before : 0; const rightK = wide ? after : Math.max(after, before ? 1 : 0);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {/* the cover board and the shadow on the table */}
      <div className="absolute" style={{ left: x0, width: x1 - x0, top: -pad, height: ph + pad * 2 + 3, borderRadius: closed ? '3px 7px 7px 3px' : backOnly ? '7px 3px 3px 7px' : 7,
        background: 'linear-gradient(160deg, #4a3f38 0%, #2f2723 55%, #241d1a 100%)',
        boxShadow: '0 34px 60px -14px rgba(0,0,0,.75), 0 10px 22px -6px rgba(0,0,0,.45), inset 0 0 0 1px rgba(255,255,255,.06), inset 0 1px 0 rgba(255,255,255,.12)' }}>
        {/* the spine of the closed book, and the hinge in the middle of the open one */}
        {closed && <div className="absolute inset-y-0 left-0 w-3 rounded-l-[3px] bg-gradient-to-r from-black/45 via-white/10 to-black/30" />}
        {backOnly && <div className="absolute inset-y-0 right-0 w-3 rounded-r-[3px] bg-gradient-to-l from-black/45 via-white/10 to-black/30" />}
        {wide && left && right && <div className="absolute inset-y-0 left-1/2 w-6 -translate-x-1/2 bg-gradient-to-r from-transparent via-black/50 to-transparent" />}
      </div>
      {/* the page edges */}
      {wide && left && <div className="absolute top-0 left-0" style={{ width: pw, height: ph, boxShadow: edge(leftK, -1) }} />}
      {right && <div className="absolute top-0" style={{ left: wide ? pw : 0, width: pw, height: ph, boxShadow: edge(rightK, 1) }} />}
    </div>
  );
}

export function PdfCurlbook({ doc, page, pages, onPage, onWide, layout, shape, componentId, kid, games, onZoom, rtl = false, soundUrl }: {
  doc: PDFDoc; page: number; pages: number; onPage: (n: number) => void; onWide?: (wide: boolean) => void; layout: FlipLayout; shape: Shape; rtl?: boolean; soundUrl?: string | null;
  componentId: string; kid: boolean; games: { id: string; title: string }[]; onZoom: () => void;
}) {
  const stage = useRef<HTMLDivElement>(null); const host = useRef<HTMLDivElement>(null); const flip = useRef<any>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = stage.current; if (!el) return; let t: any;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(measure, 150); }); ro.observe(el); measure();
    return () => { ro.disconnect(); clearTimeout(t); };
  }, []);
  const r = Math.min(Math.max(shape(1), 0.4), 1.8); const landscape = r > 1;
  const wide = box.w >= 760 && layout !== 'SINGLE' && !landscape;
  useEffect(() => { onWide?.(wide); }, [wide, onWide]);
  const ph = Math.max(150, Math.floor(Math.min(box.h - 90, (box.w - 120) / (wide ? 2 : 1) / r)));
  const pw = Math.floor(ph * r);

  // the page elements live outside React's tree (the flip library moves them); React fills them through portals
  const [els, setEls] = useState<{ el: HTMLDivElement; n: number }[]>([]);
  const [current, setCurrent] = useState(page);
  const [sound, setSound] = useState(() => { try { return localStorage.getItem('flipSound') !== 'off'; } catch { return true; } });
  const soundRef = useRef(sound); soundRef.current = sound;
  const pageRef = useRef(page);
  const soundUrlRef = useRef(soundUrl); soundUrlRef.current = soundUrl;
  useEffect(() => { preloadFlipSound(soundUrl); }, [soundUrl]);
  // the order of pages inside the book: a right-to-left book (Arabic, Urdu) is laid out from its last page, so it opens
  // and turns the other way; a blank leaf keeps right-hand and left-hand pages on their sides (0 = blank)
  const order = useMemo(() => {
    const all = Array.from({ length: pages }, (_, i) => i + 1);
    if (!rtl) return all;
    const rev = all.reverse();
    return pages % 2 === 1 ? [0, ...rev] : rev;
  }, [pages, rtl]);
  const orderRef = useRef(order); orderRef.current = order;
  const realOf = (idx: number) => order[idx] || order[idx + 1] || order[idx - 1] || 1;
  // the leaves the book shows together for a page index (as the flip library pairs them)
  const pairOf = useCallback((idx: number) => {
    if (!wide) return [idx];
    const cover = layout === 'COVER';
    if (cover && idx === 0) return [0];
    const left = cover ? (idx % 2 === 1 ? idx : idx - 1) : (idx % 2 === 0 ? idx : idx - 1);
    return [left, left + 1].filter((i) => i >= 0 && i < order.length);
  }, [wide, layout, order.length]);
  // which side of the open book a page index lies on: the cover sits alone on the right; on phones every page is a right-hand page
  const sideOf = useCallback((i: number): 'L' | 'R' => (!wide ? 'R' : layout === 'COVER' ? (i % 2 === 1 ? 'L' : 'R') : (i % 2 === 0 ? 'L' : 'R')), [wide, layout]);
  /** the front cover, and the back cover when it lies alone on the left at the end */
  const isCover = useCallback((i: number) => wide && layout === 'COVER' && (i === 0 || (i === order.length - 1 && order.length % 2 === 0)), [wide, layout, order.length]);
  const [shownIdx, setShownIdx] = useState<number[]>([]);
  const swipeX = useRef<number | null>(null);
  useEffect(() => {
    if (!host.current || box.w < 50 || pw < 50) return;
    let cancelled = false; const made: { el: HTMLDivElement; n: number }[] = [];
    for (const [i, n] of order.entries()) {
      // which side of the open book this page lies on (the binding is on the other side), and whether it is a cover:
      // covers are stiff board and turn without curling, the paper pages in between curl
      const side = sideOf(i); const cover = isCover(i);
      const d = document.createElement('div'); d.className = 'kg-page'; d.dataset.density = cover ? 'hard' : 'soft';
      d.dataset.side = side; if (cover) d.dataset.cover = '1';
      d.style.background = '#fff';
      // clicks on page elements (videos, buttons) must not turn the page
      const keep = (e: Event) => { if ((e.target as HTMLElement)?.closest?.('[data-noflip]')) e.stopPropagation(); };
      ['mousedown', 'touchstart', 'pointerdown'].forEach((ev) => d.addEventListener(ev, keep));
      made.push({ el: d, n });
    }
    // the book's own box: two pages wide (one on phones, in landscape books and in "one page at a time")
    const root = document.createElement('div'); root.style.width = `${wide ? pw * 2 : pw}px`; root.style.height = `${ph}px`;
    host.current.innerHTML = ''; host.current.appendChild(root);
    let pfRef: any = null;
    // Only a small spot at the outer corners of the page turns it, with one click (no dragging), so buttons and
    // pictures near the corners stay usable. On phones a clear swipe anywhere also turns the page.
    const corner = (x: number, y: number): 'L' | 'R' | null => {
      if (!pfRef) return null;
      const r = pfRef.getBoundsRect?.(); if (!r) return null;
      const portrait = pfRef.getOrientation?.() === 'portrait';
      const L = r.left + (portrait ? r.pageWidth : 0); const R = r.left + r.width; const T = r.top; const B = r.top + r.height;
      const z = Math.max(26, Math.min(44, r.pageWidth * 0.09));
      if (x < L || x > R || y < T || y > B || !(y - T < z || B - y < z)) return null;
      return R - x < z ? 'R' : x - L < z ? 'L' : null;
    };
    const local = (cx: number, cy: number) => { const b = root.getBoundingClientRect(); return [cx - b.left, cy - b.top] as const; };
    const turn = (side: 'L' | 'R', y: number) => {
      const pf = pfRef; if (!pf) return; const r = pf.getBoundsRect?.(); const at = r && y - r.top < r.height / 2 ? 'top' : 'bottom';
      side === 'R' ? pf.flipNext(at) : pf.flipPrev(at);
    };
    // Pointing at a corner folds that corner a little (a peek of the next page); moving away lays it flat again.
    let folded = false;
    const unfold = () => {
      if (!folded) return; folded = false;
      const fc = pfRef?.getFlipController?.(); if (!fc || fc.getState?.() !== 'fold_corner' || !fc.calc) return;
      try {
        const r = fc.getBoundsRect(); const from = fc.calc.getPosition(); const bottom = fc.calc.getCorner() === 'bottom';
        const to = { x: r.pageWidth - 1, y: bottom ? r.height - 1 : 1 }; const t0 = performance.now();
        const step = (now: number) => {
          if (folded || fc.getState?.() !== 'fold_corner') return; // turned or folded again meanwhile
          const k = Math.min(1, (now - t0) / 180); const e = 1 - (1 - k) ** 2;
          try { fc.do({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e }); } catch { /* ignore */ }
          if (k < 1) { requestAnimationFrame(step); return; }
          // flat again: the same clean-up the library does after a turn
          fc.render.setBottomPage(null); fc.render.setFlippingPage(null); fc.render.clearShadow(); fc.setState('read'); fc.reset();
        };
        requestAnimationFrame(step);
      } catch { /* flat */ }
    };
    // Grab a corner and pull: the page follows the mouse; let go past about 1/8 of the page and it turns, otherwise
    // it falls back. A click on the corner without pulling turns it at once.
    let drag: { x: number; y: number; side: 'L' | 'R'; moved: boolean } | null = null; let skipClick = false;
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement)?.closest?.('[data-noflip],button,a,video,iframe')) return;
      const [x, y] = local(e.clientX, e.clientY); const c = corner(x, y); if (!c) return;
      e.preventDefault(); drag = { x, y, side: c, moved: false };
      window.addEventListener('mousemove', onDrag); window.addEventListener('mouseup', onUp);
    };
    const onDrag = (e: MouseEvent) => {
      if (!drag) return; const [x, y] = local(e.clientX, e.clientY);
      if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 5) return;
      const fc = pfRef?.getFlipController?.(); if (!fc) return;
      const st = fc.getState?.(); if (!drag.moved && st !== 'read' && st !== 'fold_corner') return;
      drag.moved = true; folded = false; root.style.cursor = 'grabbing';
      try { fc.fold({ x, y }); } catch { /* not now */ }
    };
    const onUp = (e: MouseEvent) => {
      window.removeEventListener('mousemove', onDrag); window.removeEventListener('mouseup', onUp);
      const d = drag; drag = null; if (!d) return;
      skipClick = true; setTimeout(() => { skipClick = false; }, 0);
      const [, y] = local(e.clientX, e.clientY);
      if (d.moved) { root.style.cursor = ''; try { pfRef?.getFlipController?.()?.stopMove(); } catch { /* done */ } }
      else { folded = false; turn(d.side, y); }
    };
    const onClick = (e: MouseEvent) => { if (skipClick) return; if ((e.target as HTMLElement)?.closest?.('[data-noflip],button,a,video,iframe')) return; const [x, y] = local(e.clientX, e.clientY); const c = corner(x, y); if (c) { folded = false; turn(c, y); } };
    const onMove = (e: MouseEvent) => {
      if (drag) return;
      const [x, y] = local(e.clientX, e.clientY); const c = corner(x, y); root.style.cursor = c ? 'pointer' : '';
      const fc = pfRef?.getFlipController?.(); if (!fc) return;
      if (c && !(e.target as HTMLElement)?.closest?.('[data-noflip]')) {
        // fold the corner up once (a clear, fixed fold), then keep it while the mouse stays on the spot
        if (folded || fc.getState?.() !== 'read') return;
        // a cover shown on its own bends oddly when folded; the peek is for open pages only
        const idx = pfRef.getCurrentPageIndex?.() ?? 0; const total = pfRef.getPageCount?.() ?? 0;
        if (pfRef.getSettings?.().showCover && pfRef.getOrientation?.() === 'landscape' && (idx === 0 || idx >= total - 1)) return;
        try {
          if (!fc.start({ x, y })) return;
          fc.setState('fold_corner'); folded = true;
          const r = fc.getBoundsRect(); const S = Math.max(70, Math.min(150, r.pageWidth * 0.3));
          fc.calc.calc({ x: r.pageWidth - 1, y: 1 }); const bottom = fc.calc.getCorner() === 'bottom';
          // our own short animation (the library's stops part-way for small folds)
          const from = { x: r.pageWidth - 1, y: bottom ? r.height - 1 : 1 }; const to = { x: r.pageWidth - S, y: bottom ? r.height - S * 0.85 : S * 0.85 };
          const t0 = performance.now();
          const step = (now: number) => {
            if (!folded || fc.getState?.() !== 'fold_corner') return;
            const k = Math.min(1, (now - t0) / 220); const e = 1 - (1 - k) ** 3;
            try { fc.do({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e }); } catch { return; }
            if (k < 1) requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        } catch { folded = false; }
      } else unfold();
    };
    const onLeave = () => { root.style.cursor = ''; unfold(); };
    const onTouchStart = (e: TouchEvent) => { swipeX.current = e.touches[0]?.clientX ?? null; };
    const endSwipe = (e: TouchEvent) => {
      if (swipeX.current === null) return; const dx = (e.changedTouches[0]?.clientX ?? swipeX.current) - swipeX.current; swipeX.current = null;
      if (Math.abs(dx) > 60) { const pf = pfRef; if (!pf) return; dx < 0 ? pf.flipNext('bottom') : pf.flipPrev('bottom'); }
    };
    root.addEventListener('click', onClick); root.addEventListener('mousedown', onDown); root.addEventListener('mousemove', onMove); root.addEventListener('mouseleave', onLeave); root.addEventListener('touchstart', onTouchStart, { passive: true }); root.addEventListener('touchend', endSwipe);
    const startReal = Math.min(pages, Math.max(1, pageRef.current));
    import('page-flip/dist/js/page-flip.module.js').then(({ PageFlip }: any) => {
      if (cancelled) return;
      const pf = new PageFlip(root, {
        width: pw, height: ph, size: 'fixed', showCover: layout === 'COVER', usePortrait: true, drawShadow: true, maxShadowOpacity: 0.62,
        flippingTime: 520, mobileScrollSupport: false, clickEventForward: true, showPageCorners: false, disableFlipByClick: true, useMouseEvents: false,
        startPage: Math.max(0, order.indexOf(startReal)), autoSize: false, minWidth: pw, maxWidth: pw, minHeight: ph, maxHeight: ph,
      });
      pf.loadFromHTML(made.map((m) => m.el)); pfRef = pf;
      // Thick paper: the turning page is shaded like card (a clear edge at the fold, soft shading, no shiny
      // see-through stripes), and it throws a deeper shadow on the page below.
      const rd = pf.getRender?.();
      if (rd?.drawInnerShadow) {
        const inner = rd.drawInnerShadow.bind(rd);
        rd.drawInnerShadow = () => {
          inner();
          const el = rd.innerShadow as HTMLElement | undefined; if (!el || el.style.display === 'none') return;
          const dir = rd.getDirection?.() === 0 ? 'to left' : 'to right';
          const o = Math.max(0, Math.min(1, Number(rd.shadow?.opacity ?? 0.5)));
          // a narrow crease in the fold, then the bright curve of the paper, then clean paper (no wide grey band)
          el.style.background = `linear-gradient(${dir}, rgba(50,40,30,${(0.42 + o * 0.25).toFixed(2)}) 0%, rgba(40,30,20,${(0.18 * o + 0.06).toFixed(2)}) 1.1%, rgba(255,255,255,0.34) 2.6%, rgba(255,255,255,0.1) 6%, rgba(0,0,0,${(0.08 * o).toFixed(2)}) 13%, rgba(0,0,0,${(0.03 * o).toFixed(2)}) 22%, rgba(0,0,0,0) 32%)`;
        };
      }
      const fc = pf.getFlipController?.(); const settings = pf.getSettings?.();
      if (fc && settings) {
        // Back: the library's “previous page” presses a point it then rejects as “not a corner” (only corners turn
        // pages here), so Back, the arrows and going back to a page did nothing. Allow it for that one call.
        const prev = fc.flipPrev.bind(fc);
        fc.flipPrev = (corner: string) => { const was = settings.disableFlipByClick; settings.disableFlipByClick = false; try { prev(corner); } finally { settings.disableFlipByClick = was; } };
        // A short pull is enough: let go after dragging a page a little (about 1/8 of the page) and it turns all the way.
        fc.stopMove = function (this: any) {
          if (this.calc === null) return;
          const t0 = this.calc.getPosition(); const r0 = this.getBoundsRect();
          // a corner that was only folded by pointing at it goes back flat
          if (this.state === 'read' || this.state === 'fold_corner') { this.animateFlippingTo(t0, { x: r0.pageWidth, y: this.calc.getCorner() === 'bottom' ? r0.height : 0 }, false); return; }
          const t = this.calc.getPosition(); const r = this.getBoundsRect(); const y = this.calc.getCorner() === 'bottom' ? r.height : 0;
          const pulled = r.pageWidth - t.x;
          // a page pulled far enough turns: its sound starts now, with the turn
          if (t.x <= 0 || pulled > r.pageWidth * 0.12) { if (soundRef.current) flipSound(soundUrlRef.current); this.animateFlippingTo(t, { x: -r.pageWidth, y }, true); }
          else this.animateFlippingTo(t, { x: r.pageWidth, y }, false);
        };
      }
      pf.on('flip', (e: any) => { const idx = Number(e.data); const n = realOf(idx); setShownIdx(pairOf(idx)); setCurrent(n); pageRef.current = n; onPage(n); });
      // the sound starts with the turn (the 'flip' event only comes when the page has landed)
      let was = 'read';
      pf.on('changeState', (e: any) => { const st = String(e.data); if (st === 'flipping' && was !== 'flipping' && soundRef.current) flipSound(soundUrlRef.current); was = st; });
      flip.current = pf; setEls(made.filter((m) => m.n > 0)); setCurrent(startReal); setShownIdx(pairOf(Math.max(0, order.indexOf(startReal))));
    });
    return () => {
      cancelled = true; root.removeEventListener('click', onClick); root.removeEventListener('mousedown', onDown); window.removeEventListener('mousemove', onDrag); window.removeEventListener('mouseup', onUp); root.removeEventListener('mousemove', onMove); root.removeEventListener('mouseleave', onLeave); root.removeEventListener('touchstart', onTouchStart); root.removeEventListener('touchend', endSwipe);
      try { flip.current?.destroy(); } catch { /* gone */ } flip.current = null; setEls([]);
    };
  }, [doc, pages, pw, ph, wide, layout, order]); // eslint-disable-line react-hooks/exhaustive-deps

  // the reader moved to another page (contents, page number box, arrows in the top bar)
  useEffect(() => {
    pageRef.current = page; const pf = flip.current; if (!pf) return;
    const nowIdx = pf.getCurrentPageIndex(); const target = orderRef.current.indexOf(page); if (target < 0) return;
    if (pairOf(nowIdx).map((i) => orderRef.current[i]).includes(page)) return;
    if (Math.abs(target - nowIdx) <= 2) pf.flip(target); else pf.turnToPage(target);
  }, [page, wide, pairOf]);

  // forward = towards the end of the book (to the left in a right-to-left book)
  const go = useCallback((dir: 1 | -1) => { const pf = flip.current; if (!pf) return; (dir > 0) !== rtl ? pf.flipNext('bottom') : pf.flipPrev('bottom'); }, [rtl]);
  const goSide = (side: 'left' | 'right') => go(side === 'right' ? (rtl ? -1 : 1) : (rtl ? 1 : -1));
  // auto flip: turns the page every few seconds until the end
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    if (!auto) return; const t = setInterval(() => { if (current >= pages - (wide ? 1 : 0)) { setAuto(false); return; } go(1); }, 4500);
    return () => clearInterval(t);
  }, [auto, current, pages, wide, go]);
  const sides = useMemo(() => {
    if (!wide || !shownIdx.length) return { left: wide, right: true };
    const v = shownIdx.map(sideOf); return { left: v.includes('L'), right: v.includes('R') };
  }, [wide, shownIdx, sideOf]);
  const [panel, setPanel] = useState<'thumbs' | 'search' | null>(null);
  const near = (n: number) => Math.abs(n - current) <= (wide ? 4 : 3);

  // search the book's words (read from the PDF, page by page)
  const [q, setQ] = useState(''); const [hits, setHits] = useState<{ n: number; text: string }[] | null>(null); const texts = useRef<Record<number, string>>({});
  const search = async () => {
    const term = q.trim().toLowerCase(); if (term.length < 2) return; setHits([]);
    const found: { n: number; text: string }[] = [];
    for (let n = 1; n <= pages && found.length < 50; n++) {
      texts.current[n] ??= (await (await doc.getPage(n)).getTextContent()).items.map((i: any) => i.str).join(' ');
      const t = texts.current[n]; const at = t.toLowerCase().indexOf(term);
      if (at >= 0) found.push({ n, text: `…${t.slice(Math.max(0, at - 30), at + term.length + 40)}…` });
      if (n % 10 === 0) setHits([...found]);
    }
    setHits(found);
  };
  const tool = 'grid size-8 shrink-0 place-items-center rounded-lg text-white/90 hover:bg-white/15 disabled:opacity-30 sm:size-10';
  const fullscreen = () => { const el = stage.current?.parentElement; if (!el) return; document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.(); };

  return (
    <div className="relative flex size-full flex-col bg-[radial-gradient(ellipse_at_center,#5b5b5b_0%,#3d3d3d_70%,#2f2f2f_100%)]">
      <div ref={stage} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        <div className="relative" style={{ width: wide ? pw * 2 : pw, height: ph }}>
          <BookBody wide={wide} pw={pw} ph={ph} left={sides.left} right={sides.right} before={rtl ? pages - current : current - 1} after={rtl ? current - 1 : pages - current} />
          <div ref={host} data-kg-book="" className="relative" />
        </div>
        {els.map(({ el, n }) => createPortal(
          <div className="absolute inset-0">
            {near(n) && <PageImage doc={doc} n={n} w={pw} h={ph} />}
            {near(n) && <HotspotLayer componentId={componentId} page={n} editing={false} kid={kid} games={games} noFlip />}
          </div>, el, `p${n}`))}
        <button className="absolute left-0 top-1/2 grid h-36 w-14 -translate-y-1/2 place-items-center rounded-r-full bg-white/25 text-white shadow-lg backdrop-blur transition hover:w-16 hover:bg-white/40 disabled:opacity-0 sm:h-44 sm:w-16" disabled={rtl ? current >= pages : current <= 1} onClick={() => goSide('left')} aria-label={rtl ? 'Next page' : 'Previous page'}><ChevronLeft className="size-8" /></button>
        <button className="absolute right-0 top-1/2 grid h-36 w-14 -translate-y-1/2 place-items-center rounded-l-full bg-white/25 text-white shadow-lg backdrop-blur transition hover:w-16 hover:bg-white/40 disabled:opacity-0 sm:h-44 sm:w-16" disabled={rtl ? current <= 1 : current >= pages} onClick={() => goSide('right')} aria-label={rtl ? 'Previous page' : 'Next page'}><ChevronRight className="size-8" /></button>
      </div>
      {/* the toolbar, as in FlipHTML5 books */}
      <div className="mx-auto mb-3 flex max-w-[calc(100%-1rem)] items-center gap-0 rounded-xl bg-black/55 px-1 py-1 shadow-lg backdrop-blur sm:gap-0.5 sm:px-2" role="toolbar" aria-label="Book tools">
        <button className={cn(tool, panel === 'thumbs' && 'bg-white/20')} onClick={() => setPanel(panel === 'thumbs' ? null : 'thumbs')} title="Thumbnails" aria-label="Thumbnails"><LayoutGrid className="size-5" /></button>
        <button className={tool} onClick={onZoom} title="Zoom (page view)" aria-label="Zoom"><ZoomIn className="size-5" /></button>
        <button className={tool} onClick={() => { const v = !sound; setSound(v); try { localStorage.setItem('flipSound', v ? 'on' : 'off'); } catch { /* private */ } }} title={sound ? 'Page sound on' : 'Page sound off'} aria-label={sound ? 'Sound off' : 'Sound on'}>{sound ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}</button>
        <button className={tool} disabled={rtl ? current >= pages : current <= 1} onClick={() => goSide('left')} title={rtl ? 'Next' : 'Previous'} aria-label={rtl ? 'Next' : 'Previous'}><ChevronLeft className="size-6" /></button>
        <span className="min-w-[3.5rem] shrink-0 text-center text-xs tabular-nums text-white/90 sm:min-w-[4.5rem] sm:text-sm">{(() => { const r = shownIdx.map((i) => order[i]).filter((n) => n > 0).sort((a, b) => a - b); return r.length > 1 ? `${r[0]}–${r[r.length - 1]}` : r[0] ?? current; })()} / {pages}</span>
        <button className={tool} disabled={rtl ? current <= 1 : current >= pages} onClick={() => goSide('right')} title={rtl ? 'Previous' : 'Next'} aria-label={rtl ? 'Previous' : 'Next'}><ChevronRight className="size-6" /></button>
        <button className={cn(tool, panel === 'search' && 'bg-white/20')} onClick={() => setPanel(panel === 'search' ? null : 'search')} title="Search" aria-label="Search"><Search className="size-5" /></button>
        <button className={cn(tool, auto && 'bg-amber-500/80')} onClick={() => setAuto(!auto)} title={auto ? 'Stop auto flip' : 'Auto flip'} aria-label={auto ? 'Stop auto flip' : 'Auto flip'}>{auto ? <Pause className="size-5" /> : <Play className="size-5" />}</button>
        <button className={tool} onClick={fullscreen} title="Full screen" aria-label="Full screen"><Maximize className="size-5" /></button>
      </div>
      {panel && (
        <div className="absolute inset-x-0 bottom-16 z-20 mx-auto max-h-[60%] w-[min(56rem,calc(100%-2rem))] overflow-hidden rounded-2xl bg-black/80 text-white shadow-2xl backdrop-blur">
          <div className="flex items-center gap-2 border-b border-white/10 px-4 py-2">
            <b className="flex-1">{panel === 'thumbs' ? 'Pages' : 'Search the book'}</b>
            <button onClick={() => setPanel(null)} aria-label="Close" className="rounded p-1 hover:bg-white/10"><X className="size-5" /></button>
          </div>
          {panel === 'thumbs' ? (
            <div className="grid max-h-[50vh] grid-cols-[repeat(auto-fill,minmax(124px,1fr))] gap-1 overflow-y-auto p-3">
              {Array.from({ length: pages }, (_, i) => <Thumb key={i} doc={doc} n={i + 1} active={i + 1 === current || (wide && i + 1 === current + 1)} onPick={() => { setPanel(null); onPage(i + 1); }} />)}
            </div>
          ) : (
            <div className="space-y-2 p-3">
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
                <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a word…" className="h-10 flex-1 rounded-lg border border-white/20 bg-white/10 px-3 text-white placeholder:text-white/50" />
                <button className="rounded-lg bg-amber-500 px-4 font-medium text-black">Search</button>
              </form>
              <div className="max-h-[40vh] space-y-1 overflow-y-auto">
                {hits === null ? null : hits.length === 0 ? <p className="text-sm text-white/70">Searching… (or no results)</p>
                  : hits.map((h) => <button key={h.n} onClick={() => { setPanel(null); onPage(h.n); }} className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10"><b className="text-amber-300">Page {h.n}</b> <span className="text-white/80">{h.text}</span></button>)}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
