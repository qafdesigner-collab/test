'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '@/components/ui';
import { HotspotLayer } from '@/components/hotspots';
import { PageCanvas, type Shape } from '@/components/pdf-flip';
import { flipSound } from '@/components/pdf-curl';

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
          {/* binding rings along the top edge */}
          <div aria-hidden className="pointer-events-none absolute -top-5 inset-x-6 z-20 flex justify-between">
            {Array.from({ length: Math.max(4, Math.round(pw / 70)) }, (_, i) => <span key={i} className="h-7 w-2.5 rounded-full border-2 border-slate-500 bg-gradient-to-b from-slate-200 to-slate-400 shadow" />)}
          </div>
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
