'use client';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '@/components/ui';
import { HotspotLayer } from '@/components/hotspots';
import { PageCanvas, type Shape } from '@/components/pdf-flip';
import { flipSound, preloadFlipSound } from '@/components/pdf-curl';

type PDFDoc = { numPages: number; getPage: (n: number) => Promise<any> };
type Turn = { dir: 1 | -1; from: number; to: number; go: boolean };

/**
 * A flipbook whose pages turn upwards, like a wall calendar or a notepad: each page is held at its top edge and
 * flips up and over to show the next one; going back, the page comes down again. One page at a time; swipe up / down
 * (or left / right) or use the arrows. Elements on the pages (video, audio, links, go to page…) work on it.
 */
export function PdfTopFlip({ doc, page, pages, onPage, shape, componentId, kid, games, soundUrl }: {
  doc: PDFDoc; page: number; pages: number; onPage: (n: number) => void; shape: Shape; componentId: string; kid: boolean;
  games: { id: string; title: string }[]; soundUrl?: string | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = root.current; if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight }); return () => ro.disconnect();
  }, []);
  const target = Math.min(Math.max(1, page), pages);
  const [shown, setShown] = useState(target);
  const [turn, setTurn] = useState<Turn | null>(null);
  useEffect(() => { preloadFlipSound(soundUrl); }, [soundUrl]);
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    if (target === shown) return;
    if (reduce || turn || Math.abs(target - shown) > 1) { setTurn(null); setShown(target); return; }
    setTurn({ dir: target > shown ? 1 : -1, from: shown, to: target, go: false }); flipSound(soundUrl);
    const t = setTimeout(() => setTurn((x) => x && { ...x, go: true }), 30);
    return () => clearTimeout(t);
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  const finish = () => { if (turn) { setShown(turn.to); setTurn(null); } };
  useEffect(() => { if (!turn?.go) return; const t = setTimeout(finish, 900); return () => clearTimeout(t); }, [turn?.go]); // eslint-disable-line react-hooks/exhaustive-deps

  // the page size: as large as fits, leaving room above for the binding rings
  const r = shape(shown) || 0.7;
  const ph = Math.max(120, Math.min(box.h - 80, (box.w - (box.w >= 760 ? 140 : 24)) / r)); const pw = Math.round(ph * r);
  const go = (dir: 1 | -1) => { const n = shown + dir; if (n >= 1 && n <= pages) onPage(n); };
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const layer = (n: number) => <HotspotLayer componentId={componentId} page={n} editing={false} kid={kid} games={games} />;
  // underneath: the page that will be seen when the turn ends; the turning sheet is the one leaving (forward) or arriving (back)
  const under = turn ? (turn.dir > 0 ? turn.to : turn.from) : shown;
  const sheet = turn ? (turn.dir > 0 ? turn.from : turn.to) : null;
  const angle = turn ? (turn.dir > 0 ? (turn.go ? 178 : 0) : (turn.go ? 0 : 178)) : 0;
  const btn = cn('focus-ring absolute right-3 z-30 grid place-items-center rounded-full bg-white/90 text-slate-700 shadow-lg hover:bg-white disabled:opacity-0', kid ? 'size-14' : 'size-11');

  return (
    <div ref={root} className="relative flex size-full select-none items-center justify-center overflow-hidden" style={{ perspective: 2600 }}
      onPointerDown={(e) => { swipe.current = { x: e.clientX, y: e.clientY }; }}
      onPointerUp={(e) => {
        const s = swipe.current; swipe.current = null; if (!s) return;
        const dx = e.clientX - s.x; const dy = e.clientY - s.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) > 60) go((Math.abs(dy) >= Math.abs(dx) ? dy : dx) < 0 ? 1 : -1);
      }}>
      {box.w > 0 && (
        <div data-kg-book="" className="relative mt-4" style={{ width: pw, height: ph }}>
          <Rings width={pw} />
          <div className="absolute inset-0 shadow-2xl"><PageCanvas doc={doc} n={under} w={pw} h={ph} overlay={!turn && layer(under)} /></div>
          {sheet && (
            <div className="absolute inset-0 z-10" onTransitionEnd={finish}
              style={{ transformStyle: 'preserve-3d', transformOrigin: 'center top', transition: turn!.go ? 'transform 0.8s cubic-bezier(.4,.1,.2,1)' : 'none', transform: `rotateX(${angle}deg)` }}>
              <div className="absolute inset-0 shadow-xl" style={{ backfaceVisibility: 'hidden' }}><PageCanvas doc={doc} n={sheet} w={pw} h={ph} /></div>
              {/* the back of the sheet: plain paper */}
              <div className="absolute inset-0 bg-gradient-to-b from-slate-100 to-slate-200 shadow-xl" style={{ backfaceVisibility: 'hidden', transform: 'rotateX(180deg)' }} />
            </div>)}
        </div>)}
      <button className={cn(btn, 'top-[calc(50%+0.5rem)]')} disabled={shown <= 1} onClick={() => go(-1)} aria-label="Previous page"><ChevronDown className="size-7" /></button>
      <button className={cn(btn, 'bottom-[calc(50%+0.5rem)]')} disabled={shown >= pages} onClick={() => go(1)} aria-label="Next page"><ChevronUp className="size-7" /></button>
    </div>
  );
}

/** Spiral (wire-o) binding along the top: pairs of metal loops through punched holes, like a wall calendar. */
function Rings({ width }: { width: number }) {
  const id = useId().replace(/:/g, '');
  const pairs = Math.max(4, Math.floor((width - 24) / 46));
  const loop = (k: number) => (
    <svg key={k} width="22" height="40" viewBox="0 0 22 40" className="overflow-visible">
      <path d="M14 20 C 15 12, 15 6, 11 4" fill="none" stroke={`url(#${id}b)`} strokeWidth="2.6" strokeLinecap="round" />
      <ellipse cx="9" cy="29" rx="3.4" ry="2.6" fill={`url(#${id}h)`} />
      <ellipse cx="9" cy="30.2" rx="3.4" ry="1.4" fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth=".8" />
      <path d="M9.6 31 C 6.5 26, 4 12, 8 5 C 9.5 2.6, 12 3, 12.6 5" fill="none" stroke="rgba(0,0,0,.25)" strokeWidth="3.4" strokeLinecap="round" transform="translate(1.2 1.4)" />
      <path d="M9.6 31 C 6.5 26, 4 12, 8 5 C 9.5 2.6, 12 3, 12.6 5" fill="none" stroke={`url(#${id}m)`} strokeWidth="3.2" strokeLinecap="round" />
      <path d="M7.6 24 C 6.3 18, 6.2 11, 8.3 6.5" fill="none" stroke="#fff" strokeOpacity=".8" strokeWidth=".9" strokeLinecap="round" />
    </svg>);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-3 -top-5 z-20 flex h-10 justify-between">
      <svg width="0" height="0" className="absolute"><defs>
        <linearGradient id={`${id}m`} x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#5b6472" /><stop offset=".35" stopColor="#f4f6f8" /><stop offset=".55" stopColor="#c3cad3" /><stop offset="1" stopColor="#4b5360" /></linearGradient>
        <linearGradient id={`${id}b`} x1="0" x2="1"><stop offset="0" stopColor="#2d333b" /><stop offset="1" stopColor="#6b7480" /></linearGradient>
        <radialGradient id={`${id}h`} cx=".5" cy=".35" r=".6"><stop offset="0" stopColor="#0f172a" /><stop offset="1" stopColor="#475569" /></radialGradient>
      </defs></svg>
      {Array.from({ length: pairs }, (_, i) => <span key={i} className="flex gap-[3px]">{loop(0)}{loop(1)}</span>)}
    </div>);
}
