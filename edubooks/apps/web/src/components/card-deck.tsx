'use client';
/**
 * Cards view for flashcards, danglers and posters: every PDF page is one card, shown as
 * a card stack, a slideshow with effects, a collage wall, a 3D carousel, hanging danglers,
 * hide & guess tiles, a spotlight, or a memory game. The teacher switches the look at any time.
 */
import type { DieLine } from '@/components/die-line';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Shuffle, Volume2, VolumeX, X } from 'lucide-react';
import { cn, Spinner } from '@/components/ui';
import { speakPage, stopVoice } from '@/lib/voice';

type Doc = { numPages: number; getPage: (n: number) => Promise<any> };
export type CardStyle = 'stack' | 'show' | 'collage' | 'carousel' | 'hang' | 'guess' | 'spot' | 'memory';
type Effect = 'fade' | 'slide' | 'zoom' | 'cube' | 'fall';
type Back = 'same' | 'pairs';
type Prefs = { style: CardStyle; effect: Effect; secs: number; back: Back; hang?: number };

export const CARD_STYLES: [CardStyle, string, string][] = [
  ['stack', '🃏', 'Card stack'], ['show', '▶️', 'Slideshow'], ['collage', '🖼️', 'Collage'], ['carousel', '🎠', 'Carousel'],
  ['hang', '🎐', 'Danglers'], ['guess', '🧩', 'Hide & guess'], ['spot', '🔦', 'Spotlight'], ['memory', '🧠', 'Memory game'],
];
const EFFECTS: [Effect, string][] = [['fade', 'Fade'], ['slide', 'Slide'], ['zoom', 'Slow zoom'], ['cube', '3D turn'], ['fall', 'Drop in']];
const TILE_COLOURS = ['#f97316', '#0ea5e9', '#22c55e', '#a855f7', '#eab308', '#ec4899', '#14b8a6', '#6366f1'];

const CSS = `
@keyframes kgc-fade{from{opacity:0}to{opacity:1}}
@keyframes kgc-slide{from{transform:translateX(105%)}to{transform:none}}
@keyframes kgc-slide-out{from{transform:none}to{transform:translateX(-105%)}}
@keyframes kgc-zoom{0%{opacity:0;transform:scale(1)}6%{opacity:1}100%{opacity:1;transform:scale(1.14)}}
@keyframes kgc-cube{from{transform:perspective(1600px) rotateY(-90deg);transform-origin:left center}to{transform:perspective(1600px) rotateY(0);transform-origin:left center}}
@keyframes kgc-cube-out{from{transform:perspective(1600px) rotateY(0);transform-origin:right center}to{transform:perspective(1600px) rotateY(90deg);transform-origin:right center}}
@keyframes kgc-fall{0%{transform:translateY(-120%) rotate(-10deg)}70%{transform:translateY(3%) rotate(2deg)}85%{transform:translateY(-1%) rotate(-1deg)}100%{transform:none}}
@keyframes kgc-pop{from{transform:scale(.35) rotate(-8deg);opacity:0}to{transform:none;opacity:1}}
@keyframes kgc-swing{0%,100%{transform:rotate(-3deg)}50%{transform:rotate(3deg)}}\n@keyframes kgd-sway{0%,100%{transform:rotate(-4deg)}50%{transform:rotate(4deg)}}\n@keyframes kgd-twist{0%{transform:rotateY(-30deg)}22%{transform:rotateY(35deg)}38%{transform:rotateY(10deg)}62%{transform:rotateY(205deg)}78%{transform:rotateY(160deg)}100%{transform:rotateY(330deg)}}\n@keyframes kgd-spin{from{transform:rotateY(0)}to{transform:rotateY(720deg)}}\n@keyframes kgd-push0{0%{transform:rotate(0)}15%{transform:rotate(16deg)}35%{transform:rotate(-12deg)}55%{transform:rotate(8deg)}75%{transform:rotate(-5deg)}100%{transform:rotate(-4deg)}}\n@keyframes kgd-push1{0%{transform:rotate(0)}15%{transform:rotate(-16deg)}35%{transform:rotate(12deg)}55%{transform:rotate(-8deg)}75%{transform:rotate(5deg)}100%{transform:rotate(-4deg)}}\n@keyframes kgd-shadow{0%,100%{transform:translateX(-14px) scaleX(.9)}50%{transform:translateX(14px) scaleX(.9)}}
@keyframes kgc-swing-big{0%,100%{transform:rotate(-14deg) scale(1.18)}50%{transform:rotate(14deg) scale(1.18)}}
@keyframes kgc-shine{0%,100%{box-shadow:0 0 0 4px #facc15}50%{box-shadow:0 0 0 10px #fde047}}
[data-shaped] .kgc-card{background:transparent!important;box-shadow:none!important;--tw-ring-shadow:0 0 #0000!important;padding:0!important;border-radius:0!important;overflow:visible!important}
[data-shaped] .kgc-card img{filter:drop-shadow(0 12px 14px rgba(15,23,42,.35))}
[data-shaped] .kgc-gloss{display:none}
@media (prefers-reduced-motion: reduce){.kgc-a{animation:none!important;transition:none!important}}
`;

/**
 * The shape of the card as printed in the PDF: when a page is a shape (a round dangler, a die-cut card) on plain white
 * paper, the white paper around it is cut away and the picture is trimmed to the shape. Pages that fill the paper
 * (photos, coloured cards) or are mostly text stay as they are.
 */
function cutShape(c: HTMLCanvasElement): HTMLCanvasElement | null {
  const W = c.width, H = c.height; const ctx = c.getContext('2d')!; const img = ctx.getImageData(0, 0, W, H); const d = img.data;
  const white = (i: number) => d[i] > 236 && d[i + 1] > 236 && d[i + 2] > 236;
  let edge = 0, edgeWhite = 0;
  for (let x = 0; x < W; x += 3) { edge += 2; if (white(x * 4)) edgeWhite++; if (white(((H - 1) * W + x) * 4)) edgeWhite++; }
  for (let y = 0; y < H; y += 3) { edge += 2; if (white(y * W * 4)) edgeWhite++; if (white((y * W + W - 1) * 4)) edgeWhite++; }
  if (edgeWhite < edge * 0.9) return null;
  // flood the white paper from the edges
  const out = new Uint8Array(W * H); const stack = new Int32Array(W * H); let top = 0; let gone = 0;
  const push = (k: number) => { if (!out[k] && white(k * 4)) { out[k] = 1; stack[top++] = k; } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (top) { const k = stack[--top]; gone++; const x = k % W; if (x > 0) push(k - 1); if (x < W - 1) push(k + 1); if (k >= W) push(k - W); if (k < W * (H - 1)) push(k + W); }
  const frac = gone / (W * H);
  if (frac < 0.04 || frac > 0.97) return null;
  // a shape is one big piece; a text page is many small letters
  let biggest = 0; const seen = new Uint8Array(W * H);
  for (let k0 = 0; k0 < W * H; k0++) {
    if (out[k0] || seen[k0]) continue;
    let size = 0; seen[k0] = 1; stack[top++] = k0;
    while (top) { const k = stack[--top]; size++; const x = k % W;
      for (const j of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k >= W ? k - W : -1, k < W * (H - 1) ? k + W : -1]) if (j >= 0 && !out[j] && !seen[j]) { seen[j] = 1; stack[top++] = j; } }
    if (size > biggest) biggest = size;
  }
  if (biggest < (W * H - gone) * 0.6) return null;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let k = 0; k < W * H; k++) {
    const i = k * 4;
    if (out[k]) { d[i + 3] = 0; continue; }
    const x = k % W, y = (k - x) / W;
    // soft edge: light pixels touching the paper fade out
    const near = (x > 0 && out[k - 1]) || (x < W - 1 && out[k + 1]) || (y > 0 && out[k - W]) || (y < H - 1 && out[k + W]);
    const m = Math.min(d[i], d[i + 1], d[i + 2]);
    if (near && m > 200) d[i + 3] = Math.round(((255 - m) / 55) * 255);
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < x0 || y1 < y0) return null;
  ctx.putImageData(img, 0, 0);
  const pad = 2; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const t = document.createElement('canvas'); t.width = x1 - x0 + 1; t.height = y1 - y0 + 1;
  t.getContext('2d')!.drawImage(c, x0, y0, t.width, t.height, 0, 0, t.width, t.height);
  return t;
}

/**
 * Cuts a page on the publisher's die line. Back pages (2, 4, 6…) use their own place when one was set (else the same
 * place as the front), with the outline turned over when `mirrorBack` is on.
 */
function cutDie(c: HTMLCanvasElement, mask: HTMLImageElement, d: DieLine, page: number): HTMLCanvasElement {
  const backPage = page % 2 === 0; const flip = d.mirrorBack !== false && backPage;
  const b = backPage && d.back ? d.back : d;
  const t = document.createElement('canvas'); t.width = Math.max(2, Math.round(b.w * c.width)); t.height = Math.max(2, Math.round(b.h * c.height));
  const ctx = t.getContext('2d')!;
  ctx.drawImage(c, -b.x * c.width, -b.y * c.height);
  ctx.globalCompositeOperation = 'destination-in';
  if (flip) { ctx.translate(t.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(mask, 0, 0, t.width, t.height);
  return t;
}

/** Each PDF page drawn once as a picture (nearest pages first), kept in memory while the deck is open. */
function useCardImages(doc: Doc, focus: number, die?: DieLine | null) {
  const n = doc.numPages;
  const [urls, setUrls] = useState<(string | undefined)[]>(() => Array(n).fill(undefined));
  const [ratio, setRatio] = useState(0.75);
  const [shaped, setShaped] = useState(false);
  const start = useRef(focus);
  useEffect(() => {
    let off = false; const made: string[] = [];
    setUrls(Array(n).fill(undefined));
    (async () => {
      const first = await doc.getPage(1); const v = first.getViewport({ scale: 1 }); if (!off) setRatio(v.width / v.height);
      let deckShaped: boolean | null = null; // decided by the first page drawn, so every card in the deck looks alike
      // the publisher's die line: every card is cut on it (back pages turned over when asked)
      const mask = die ? await new Promise<HTMLImageElement | null>((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = die.mask; }) : null;
      if (mask && die && !off) { deckShaped = true; setShaped(true); setRatio((die.w * v.width) / (die.h * v.height)); }
      const order = Array.from({ length: n }, (_, i) => i + 1).sort((a, b) => Math.abs(a - start.current) - Math.abs(b - start.current));
      for (const p of order) {
        if (off) return;
        try {
          const page = await doc.getPage(p); const base = page.getViewport({ scale: 1 });
          const scale = Math.min(3, 1300 / Math.max(base.width, base.height));
          const vp = page.getViewport({ scale }); const c = document.createElement('canvas');
          c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
          const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
          const cut: HTMLCanvasElement | null = mask && die ? cutDie(c, mask, die, p) : deckShaped === false ? null : cutShape(c);
          if (deckShaped === null) { deckShaped = !!cut; if (!off) { setShaped(!!cut); if (cut) setRatio(cut.width / cut.height); } }
          const blob = await new Promise<Blob | null>((r) => (cut ? cut.toBlob(r, 'image/png') : c.toBlob(r, 'image/jpeg', 0.86)));
          if (!blob || off) continue;
          const u = URL.createObjectURL(blob); made.push(u);
          setUrls((old) => { const x = old.slice(); x[p - 1] = u; return x; });
        } catch { /* a broken page stays empty */ }
      }
    })().catch(() => undefined);
    return () => { off = true; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [doc, n, die]);
  return { urls, ratio, shaped };
}

function useSize(ref: React.RefObject<HTMLElement | null>) {
  const [s, setS] = useState({ w: 800, h: 600 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setS({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(ref.current); return () => ro.disconnect();
  }, [ref]);
  return s;
}
const fit = (w: number, h: number, r: number) => (w / h > r ? { width: Math.max(40, h * r), height: Math.max(40, h) } : { width: Math.max(40, w), height: Math.max(40, w / r) });
const shuffled = <T,>(a: T[]) => { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };

function loadPrefs(id: string, type?: string): Prefs {
  const d: Prefs = { style: type === 'DANGLERS' ? 'hang' : type === 'POSTERS' ? 'show' : 'stack', effect: 'fade', secs: 5, back: 'pairs' };
  try { const x = { ...d, ...JSON.parse(localStorage.getItem(`kg-cards-${id}`) || '{}') }; if (x.back !== 'same') x.back = 'pairs'; return x; } catch { return d; }
}

export function CardDeck({ doc, page, onPage, componentId, type, kid, rtl, only, dieLine }: {
  doc: Doc; page: number; onPage: (n: number) => void; componentId: string; type?: string; kid?: boolean; rtl?: boolean;
  /** the publisher chose one look for this part (e.g. Dangler): no other looks are offered */
  only?: CardStyle;
  /** the publisher's die line: the cards are cut to this shape */
  dieLine?: DieLine | null;
}) {
  const { urls, ratio, shaped } = useCardImages(doc, page, dieLine);
  const n = doc.numPages;
  const [saved, setPrefs] = useState<Prefs>(() => loadPrefs(componentId, type));
  // the dangler look belongs to Dangler parts only; card parts offer the other looks
  const prefs: Prefs = only ? { ...saved, style: only } : saved.style === 'hang' ? { ...saved, style: 'stack' } : saved;
  const set = (p: Partial<Prefs>) => setPrefs((o) => { const x = { ...o, ...p }; try { localStorage.setItem(`kg-cards-${componentId}`, JSON.stringify(x)); } catch { /* private window */ } return x; });
  // the cards in play: every page, or only the fronts when pages are front + back pairs
  const base = useMemo(() => Array.from({ length: n }, (_, i) => i + 1).filter((p) => prefs.back !== 'pairs' || p % 2 === 1), [n, prefs.back]);
  const [order, setOrder] = useState(base); const [mixed, setMixed] = useState(false);
  useEffect(() => { setOrder(base); setMixed(false); }, [base]);
  const [idx, setIdx] = useState(() => Math.max(0, base.indexOf(page % 2 === 0 && prefs.back === 'pairs' ? page - 1 : page)));
  const count = order.length;
  const go = useCallback((d: number, wrap = false) => setIdx((i) => { const j = i + d; return wrap ? (j + count) % count : Math.min(count - 1, Math.max(0, j)); }), [count]);
  const cur = order[Math.min(idx, count - 1)] ?? 1;
  useEffect(() => { onPage(cur); }, [cur]); // eslint-disable-line react-hooks/exhaustive-deps
  const [big, setBig] = useState<number | null>(null); // a card opened large (collage, carousel, hanging)
  const [playing, setPlaying] = useState(false);
  useEffect(() => { if (prefs.style !== 'show') setPlaying(false); setBig(null); }, [prefs.style]);

  // say each card aloud with the natural voice
  const [say, setSay] = useState(false);
  const textOf = useCallback(async (p: number) => (await (await doc.getPage(p)).getTextContent()).items.map((i: any) => i.str).join(' ').replace(/\s+/g, ' ').trim(), [doc]);
  const sayNow = useMemo(() => (big ?? cur), [big, cur]);
  useEffect(() => {
    if (!say || prefs.style === 'memory' || prefs.style === 'collage' && big === null) return;
    const t = setTimeout(() => speakPage(componentId, sayNow, () => textOf(sayNow)).catch(() => undefined), 350);
    return () => { clearTimeout(t); stopVoice(); };
  }, [say, sayNow, prefs.style, big, componentId, textOf]);
  useEffect(() => () => stopVoice(), []);

  // keyboard: arrows move, space plays the slideshow, Escape closes a large card
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,select,textarea')) return;
      const fwd = rtl ? 'ArrowLeft' : 'ArrowRight'; const back = rtl ? 'ArrowRight' : 'ArrowLeft';
      if (e.key === 'Escape') setBig(null);
      else if (e.key === fwd || e.key === 'PageDown') { e.preventDefault(); go(1, prefs.style === 'show' || prefs.style === 'carousel'); }
      else if (e.key === back || e.key === 'PageUp') { e.preventDefault(); go(-1, prefs.style === 'show' || prefs.style === 'carousel'); }
      else if (e.key === ' ' && prefs.style === 'show') { e.preventDefault(); setPlaying((p) => !p); }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [go, prefs.style, rtl]);

  const stage = useRef<HTMLDivElement>(null); const size = useSize(stage);
  const Pic = CardPic;

  const s = prefs.style;
  const showNav = s !== 'memory' && s !== 'collage';
  const bar = cn('flex items-center gap-1 rounded-xl bg-white/90 p-1 shadow-sm ring-1 ring-slate-200', kid && 'p-1.5');
  const chip = (on: boolean) => cn('whitespace-nowrap rounded-lg px-2.5 py-1 text-sm font-medium', on ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100', kid && 'px-3 py-1.5 text-base');

  return (
    <Urls.Provider value={urls}>
    <div className="absolute inset-0 flex flex-col bg-gradient-to-b from-sky-50 to-amber-50" data-shaped={shaped || undefined}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      {/* the looks, and the settings of the chosen look */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/70 bg-white/60 px-3 py-2 backdrop-blur">
        {only === 'hang' ? <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">🎐 Danglers <span className="font-normal text-slate-500 max-sm:hidden">— tap one to give it a push</span>
          <select aria-label="Back of the dangler" value={prefs.back} onChange={(e) => set({ back: e.target.value as Back })} className="ml-2 h-8 rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal">
            <option value="pairs">Next page on the back (front & back)</option><option value="same">Same card on the back</option></select>
          <label className="ml-2 flex items-center gap-1.5 font-normal">On screen
            <select aria-label="Danglers on the screen" value={prefs.hang ?? 4} onChange={(e) => { set({ hang: Number(e.target.value) }); setIdx(0); }} className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-sm font-semibold">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((x) => <option key={x} value={x}>{x}</option>)}</select></label></span>
        : <div role="radiogroup" aria-label="Show the cards as" className={cn(bar, 'max-w-full overflow-x-auto')}>
          {CARD_STYLES.filter(([v]) => v !== 'hang').map(([v, e, l]) => (
            <button key={v} type="button" role="radio" aria-checked={s === v} onClick={() => set({ style: v })} title={l} className={chip(s === v)}>
              <span aria-hidden>{e}</span><span className="ml-1 max-sm:sr-only">{l}</span></button>))}
        </div>}
        {s === 'show' && <>
          <label className="flex items-center gap-1 text-sm text-slate-700">Effect
            <select value={prefs.effect} onChange={(e) => set({ effect: e.target.value as Effect })} className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-sm">
              {EFFECTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="flex items-center gap-1 text-sm text-slate-700">Every
            <select value={prefs.secs} onChange={(e) => set({ secs: Number(e.target.value) })} className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-sm">
              {[2, 3, 5, 8, 12].map((x) => <option key={x} value={x}>{x} s</option>)}</select></label>
        </>}
        {s === 'stack' && <label className="flex items-center gap-1 text-sm text-slate-700" title="Tap a card to turn it over">Back of card
          <select value={prefs.back} onChange={(e) => set({ back: e.target.value as Back })} className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-sm">
            <option value="pairs">The next page (front & back pairs)</option><option value="same">The same page</option></select></label>}
        <span className="flex-1" />
        {s !== 'memory' && <button type="button" onClick={() => { if (mixed) { setOrder(base); setMixed(false); } else { setOrder(shuffled(base)); setMixed(true); } setIdx(0); }}
          className={cn(bar, chip(mixed), 'ring-0')} aria-pressed={mixed} title={mixed ? 'Back to the book order' : 'Mix the cards'}><Shuffle className="size-4" /><span className="ml-1 max-sm:sr-only">{mixed ? 'Mixed' : 'Mix'}</span></button>}
        {s !== 'memory' && <button type="button" onClick={() => { if (say) stopVoice(); setSay(!say); }} aria-pressed={say} title="Say each card aloud"
          className={cn(bar, chip(say), 'ring-0')}>{say ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}<span className="ml-1 max-sm:sr-only">Say it</span></button>}
      </div>

      <div ref={stage} className="relative min-h-0 flex-1 overflow-hidden">
        {s === 'stack' && <StackView order={order} idx={idx} go={go} Pic={Pic} size={size} ratio={ratio} back={prefs.back} n={n} />}
        {s === 'show' && <SlideView order={order} idx={idx} go={go} Pic={Pic} effect={prefs.effect} secs={prefs.secs} playing={playing} />}
        {s === 'collage' && <CollageView order={order} Pic={Pic} ratio={ratio} kid={kid} open={(p) => { setBig(p); setIdx(order.indexOf(p)); }} />}
        {s === 'carousel' && <CarouselView order={order} idx={idx} setIdx={setIdx} go={go} Pic={Pic} size={size} ratio={ratio} open={setBig} />}
        {s === 'hang' && <HangView order={order} idx={idx} setIdx={setIdx} Pic={Pic} size={size} ratio={ratio} back={prefs.back} pages={n} want={prefs.hang} />}
        {s === 'guess' && <GuessView key={`g${cur}`} p={cur} Pic={Pic} size={size} ratio={ratio} kid={kid} />}
        {s === 'spot' && <SpotView key={`s${cur}`} p={cur} Pic={Pic} size={size} ratio={ratio} />}
        {s === 'memory' && <MemoryView cards={base} Pic={Pic} size={size} ratio={ratio} kid={kid} />}
        {big !== null && (
          <button type="button" className="absolute inset-0 z-20 grid place-items-center bg-slate-900/60 p-4" onClick={() => setBig(null)} aria-label="Close the large card">
            <div className="kgc-card kgc-a overflow-hidden rounded-2xl bg-white p-2 shadow-2xl" style={{ ...fit(size.w * 0.9, size.h * 0.9, ratio), animation: 'kgc-pop .35s ease both' }}><Pic p={big} /></div>
            <span className="absolute right-4 top-4 grid size-10 place-items-center rounded-full bg-white text-slate-700 shadow"><X className="size-5" /></span>
          </button>)}
      </div>

      {showNav && (
        <div className="flex items-center justify-center gap-2 border-t border-slate-200/70 bg-white/60 px-3 py-2">
          <button type="button" onClick={() => go(rtl ? 1 : -1, s === 'show' || s === 'carousel')} className={cn(bar, 'size-11 justify-center', kid && 'size-12')} aria-label={rtl ? 'Next card' : 'Previous card'}><ChevronLeft className="size-6" /></button>
          {s === 'show' && <button type="button" onClick={() => setPlaying(!playing)} className={cn('flex h-11 items-center gap-1 rounded-xl px-4 font-semibold text-white shadow', playing ? 'bg-pink-600' : 'bg-brand-600', kid && 'h-12 text-lg')} aria-pressed={playing}>
            {playing ? <><Pause className="size-5" />Pause</> : <><Play className="size-5" />Play</>}</button>}
          <span className="min-w-[5rem] text-center text-sm font-semibold tabular-nums text-slate-700">{s === 'hang' ? `${idx + 1}–${Math.min(count, idx + hangCount(size.w, prefs.hang))}` : idx + 1} / {count}</span>
          <button type="button" onClick={() => (s === 'hang' ? setIdx((i) => Math.min(Math.max(0, count - 1), i + hangCount(size.w, prefs.hang))) : go(rtl ? -1 : 1, s === 'show' || s === 'carousel'))} className={cn(bar, 'size-11 justify-center', kid && 'size-12')} aria-label={rtl ? 'Previous card' : 'Next card'}><ChevronRight className="size-6" /></button>
        </div>)}
    </div>
    </Urls.Provider>
  );
}

type PicT = (p: { p: number; className?: string; style?: React.CSSProperties }) => React.ReactElement;
const Urls = createContext<(string | undefined)[]>([]);
/** One card's picture (a spinner while it is being drawn). */
function CardPic({ p, className, style }: { p: number; className?: string; style?: React.CSSProperties }) {
  const u = useContext(Urls)[p - 1];
  return u ? <img src={u} alt={`Card ${p}`} draggable={false} className={cn('pointer-events-none size-full select-none object-contain', className)} style={style} />
    : <div className={cn('grid size-full place-items-center bg-white', className)} style={style}><Spinner className="size-6 text-slate-400" /></div>;
}

/** 1. A pile of cards: swipe (or tap the arrows) to send the top card away; tap it to turn it over. */
function StackView({ order, idx, go, Pic, size, ratio, back, n }: { order: number[]; idx: number; go: (d: number) => void; Pic: PicT; size: { w: number; h: number }; ratio: number; back: Back; n: number }) {
  const p = order[idx]; const box = fit(size.w * 0.82, size.h * 0.86, ratio);
  const [turned, setTurned] = useState(false);
  const [dx, setDx] = useState(0); const [drag, setDrag] = useState(false); const [leave, setLeave] = useState(0);
  const from = useRef<number | null>(null);
  useEffect(() => { setTurned(false); }, [p]);
  const up = () => {
    if (from.current === null) return; from.current = null; setDrag(false);
    if (Math.abs(dx) > 90) { const d = dx < 0 ? 1 : -1; if ((d > 0 && idx < order.length - 1) || (d < 0 && idx > 0)) { setLeave(dx < 0 ? -1 : 1); setTimeout(() => { go(d); setLeave(0); setDx(0); }, 260); return; } }
    else if (Math.abs(dx) < 6) setTurned((t) => !t);
    setDx(0);
  };
  // the back of the card is the next page of the PDF (front + back pairs), never made-up text
  const backPage = back === 'pairs' && p + 1 <= n ? p + 1 : p;
  return (
    <div className="absolute inset-0 grid place-items-center">
      <div className="relative" style={box}>
        {[2, 1].map((k) => order[idx + k] ? (
          <div key={order[idx + k]} className="kgc-card kgc-a absolute inset-0 overflow-hidden rounded-2xl bg-white p-1.5 shadow-lg ring-1 ring-slate-200 transition-transform duration-300"
            style={{ transform: `translate(${k * 10}px, ${k * 8}px) rotate(${k * 3}deg) scale(${1 - k * 0.03})` }}><Pic p={order[idx + k]} /></div>) : null)}
        <div role="button" tabIndex={0} aria-label={turned ? 'Turn the card back' : 'Turn the card over'}
          onKeyDown={(e) => { if (e.key === 'Enter') setTurned((t) => !t); }}
          onPointerDown={(e) => { from.current = e.clientX; setDrag(true); (e.target as HTMLElement).setPointerCapture?.(e.pointerId); }}
          onPointerMove={(e) => { if (from.current !== null) setDx(e.clientX - from.current); }} onPointerUp={up} onPointerCancel={up}
          className={cn('kgc-a absolute inset-0 cursor-grab touch-none select-none', !drag && 'transition-transform duration-300')}
          style={{ transform: `translateX(${leave ? leave * (size.w + box.width) : dx}px) rotate(${(leave ? leave * 30 : dx / 18)}deg)`, perspective: 1600 }}>
          <div className="kgc-a relative size-full transition-transform duration-500" style={{ transformStyle: 'preserve-3d', transform: turned ? 'rotateY(180deg)' : 'none' }}>
            <div className="kgc-card absolute inset-0 overflow-hidden rounded-2xl bg-white p-1.5 shadow-2xl ring-1 ring-slate-200" style={{ backfaceVisibility: 'hidden' }}><Pic p={p} /></div>
            <div className="kgc-card absolute inset-0 overflow-hidden rounded-2xl bg-white p-1.5 shadow-2xl ring-1 ring-slate-200" style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}><Pic p={backPage} /></div>
          </div>
        </div>
      </div>
      <p className="pointer-events-none absolute bottom-2 text-xs text-slate-500">Swipe to the next card · tap to turn it over</p>
    </div>
  );
}

/** 2. Full slideshow: one card after another with the chosen effect, playing by itself. */
function SlideView({ order, idx, go, Pic, effect, secs, playing }: { order: number[]; idx: number; go: (d: number, wrap?: boolean) => void; Pic: PicT; effect: Effect; secs: number; playing: boolean }) {
  const last = useRef(idx); const [prev, setPrev] = useState<number | null>(null);
  useEffect(() => {
    if (last.current === idx) return; setPrev(order[last.current] ?? null); last.current = idx;
    const t = setTimeout(() => setPrev(null), 900); return () => clearTimeout(t);
  }, [idx, order]);
  useEffect(() => { if (!playing) return; const t = setTimeout(() => go(1, true), secs * 1000); return () => clearTimeout(t); }, [playing, idx, secs, go]);
  const anim = effect === 'zoom' ? `kgc-zoom ${secs + 1}s linear both` : effect === 'fall' ? 'kgc-fall .9s cubic-bezier(.3,.7,.4,1) both' : `kgc-${effect} .8s ease both`;
  const out = effect === 'slide' ? 'kgc-slide-out .8s ease both' : effect === 'cube' ? 'kgc-cube-out .8s ease both' : undefined;
  return (
    <div className="absolute inset-0 overflow-hidden bg-slate-900 p-3">
      {prev !== null && <div className="kgc-a absolute inset-3" style={{ animation: out }}><Pic p={prev} /></div>}
      <div key={idx} className="kgc-a absolute inset-3" style={{ animation: anim }}><Pic p={order[idx]} /></div>
      {playing && <div key={`bar${idx}`} className="kgc-a absolute bottom-0 left-0 h-1 bg-brand-500" style={{ animation: `kgc-grow ${secs}s linear both` }} />}
      <style dangerouslySetInnerHTML={{ __html: '@keyframes kgc-grow{from{width:0}to{width:100%}}' }} />
    </div>
  );
}

/** 3. Cards pinned on a wall like photos; tap one to bring it to the middle, or let “Pick one” choose. */
function CollageView({ order, Pic, ratio, kid, open }: { order: number[]; Pic: PicT; ratio: number; kid?: boolean; open: (p: number) => void }) {
  const [glow, setGlow] = useState<number | null>(null); const [busy, setBusy] = useState(false);
  const w = kid ? 170 : 150; const h = w / ratio;
  const pick = () => {
    if (busy || !order.length) return; setBusy(true); let k = 0; const steps = 14 + Math.floor(Math.random() * 6);
    const tick = () => { const p = order[Math.floor(Math.random() * order.length)]; setGlow(p); if (++k < steps) setTimeout(tick, 70 + k * 12); else setTimeout(() => { setBusy(false); setGlow(null); open(p); }, 450); };
    tick();
  };
  return (
    <div className="absolute inset-0 overflow-auto bg-[radial-gradient(circle_at_20%_20%,#fef3c7,transparent_40%),radial-gradient(circle_at_80%_70%,#e0f2fe,transparent_40%)] p-6">
      <div className="mb-4 flex justify-center"><button type="button" onClick={pick} disabled={busy} className="rounded-full bg-amber-400 px-5 py-2 text-base font-black text-amber-950 shadow-md hover:bg-amber-300 disabled:opacity-70">🎲 Pick one</button></div>
      <div className="flex flex-wrap justify-center gap-5">
        {order.map((p, i) => (
          <button key={p} type="button" onClick={() => open(p)} aria-label={`Open card ${p}`}
            className="kgc-a rounded-md bg-white p-2 pb-6 shadow-lg ring-1 ring-black/5 transition-transform hover:z-10 hover:scale-110"
            style={{ width: w + 16, transform: `rotate(${((i * 37) % 13) - 6}deg)`, animation: glow === p ? 'kgc-shine .3s ease infinite' : undefined }}>
            <div style={{ width: w, height: h }}><Pic p={p} /></div>
          </button>))}
      </div>
    </div>
  );
}

/** 4. The cards stand in a 3D ring and turn round; drag to spin, tap the front card to see it big. */
function CarouselView({ order, idx, setIdx, go, Pic, size, ratio, open }: { order: number[]; idx: number; setIdx: (n: number) => void; go: (d: number, wrap?: boolean) => void; Pic: PicT; size: { w: number; h: number }; ratio: number; open: (p: number) => void }) {
  const card = fit(Math.min(size.w * 0.36, 420), size.h * 0.62, ratio);
  const step = 30; const R = Math.max(card.width * 1.35, (card.width / 2) / Math.tan((step / 2) * (Math.PI / 180)) * 1.05);
  const [spin, setSpin] = useState(false);
  useEffect(() => { if (!spin) return; const t = setInterval(() => go(1, true), 2200); return () => clearInterval(t); }, [spin, go]);
  const from = useRef<number | null>(null); const moved = useRef(false);
  const count = order.length;
  const near = (i: number) => { let d = i - idx; if (count > 12) { if (d > count / 2) d -= count; if (d < -count / 2) d += count; } return d; };
  return (
    <div className="absolute inset-0 touch-none select-none overflow-hidden bg-gradient-to-b from-indigo-100 to-sky-50"
      onPointerDown={(e) => { from.current = e.clientX; moved.current = false; }}
      onPointerMove={(e) => { if (from.current === null) return; const d = e.clientX - from.current; if (Math.abs(d) > 70) { go(d < 0 ? 1 : -1, true); from.current = e.clientX; moved.current = true; } }}
      onPointerUp={() => { from.current = null; }} onPointerLeave={() => { from.current = null; }}>
      <div className="absolute inset-x-0 bottom-[12%] mx-auto h-10 w-[60%] rounded-[50%] bg-slate-900/10 blur-md" />
      <div className="absolute left-1/2 top-1/2" style={{ perspective: 1800, transformStyle: 'preserve-3d' }}>
        <div style={{ transformStyle: 'preserve-3d', transform: `translateZ(${-R}px)` }}>
          {order.map((p, i) => {
            const d = near(i); if (Math.abs(d) > 5) return null;
            return (
              <button key={p} type="button" onClick={() => { if (moved.current) return; if (d === 0) open(p); else setIdx(i); }} aria-label={d === 0 ? `Open card ${p}` : `Turn to card ${p}`}
                className="kgc-card kgc-a absolute overflow-hidden rounded-xl bg-white p-1.5 shadow-xl ring-1 ring-slate-200 transition-[transform,opacity] duration-700 ease-out"
                style={{ ...card, left: -card.width / 2, top: -card.height / 2, transform: `rotateY(${d * step}deg) translateZ(${R}px)`, opacity: Math.abs(d) > 3 ? 0 : 1, backfaceVisibility: 'hidden', filter: d ? `brightness(${1 - Math.abs(d) * 0.08})` : undefined, zIndex: 10 - Math.abs(d) }}>
                <Pic p={p} />
              </button>);
          })}
        </div>
      </div>
      <button type="button" onClick={() => setSpin(!spin)} aria-pressed={spin} className={cn('absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full px-4 py-1.5 text-sm font-bold shadow', spin ? 'bg-pink-600 text-white' : 'bg-white text-slate-800')}>{spin ? '⏸ Stop turning' : '🔄 Turn by itself'}</button>
    </div>
  );
}

/** how many danglers hang side by side: the teacher's choice (4 at first), fewer on small screens */
const hangCount = (w: number, want = 4) => Math.max(1, Math.min(want, w < 640 ? 2 : w < 1100 ? 4 : 8));
/**
 * 5. Danglers: each card hangs from a hook on a thin string through a metal eyelet, and moves like a real dangler
 * in the air — it sways like a pendulum and slowly twists round (its back shows the same card, or the next page for
 * front + back pairs), with its shadow moving below. Tap a dangler to give it a push: it spins and swings harder.
 */
function HangView({ order, idx, setIdx, Pic, size, ratio, back, pages, want }: { order: number[]; idx: number; setIdx: (n: number) => void; Pic: PicT; size: { w: number; h: number }; ratio: number; back?: Back; pages: number; want?: number }) {
  const per = hangCount(size.w, want); const start = Math.floor(idx / per) * per;
  useEffect(() => { if (idx !== start) setIdx(start); }, [idx, start, setIdx]);
  const show = order.slice(start, start + per);
  const string = [34, 62, 46, 54];
  const card = fit((size.w - 40) / per - (per > 4 ? 24 : 48), size.h - 150 - Math.max(...string.slice(0, Math.min(per, 4))), ratio);
  return (
    <div className="absolute inset-0 overflow-hidden" style={{ perspective: 1400 }}>
      {/* the ceiling with its hooks */}
      <div className="absolute inset-x-0 top-0 h-4 bg-gradient-to-b from-slate-300/70 to-transparent" />
      <div className="absolute inset-x-4 top-0 flex justify-around">
        {show.map((p, k) => <Dangler key={p} p={p} k={k} Pic={Pic} card={card} string={string[k % 4]} back={back === 'pairs' && p < pages ? p + 1 : p} />)}
      </div>
    </div>
  );
}

/**
 * One dangler. Moving the mouse across it blows it about (it swings and turns a little, then settles); holding it
 * down (mouse button or finger) holds it still, like catching it in your hand. A quick tap gives it a push.
 */
function Dangler({ p, k, Pic, card, string, back }: { p: number; k: number; Pic: PicT; card: { width: number; height: number }; string: number; back: number }) {
  const [push, setPush] = useState(0); const [held, setHeld] = useState(false);
  const air = useRef<HTMLDivElement>(null); const turn = useRef<HTMLSpanElement>(null);
  const st = useRef({ a: 0, v: 0, y: 0, vy: 0, held: false, raf: 0, last: 0, down: 0, moved: 0 });
  const tick = useCallback(() => {
    const s = st.current; const now = performance.now(); const dt = Math.min(0.05, (now - (s.last || now)) / 1000) || 0.016; s.last = now;
    if (s.held) { s.a *= 0.8; s.y *= 0.8; s.v = 0; s.vy = 0; }
    else { s.v += (-28 * s.a - 2.2 * s.v) * dt; s.a += s.v * dt; s.vy += (-18 * s.y - 1.6 * s.vy) * dt; s.y += s.vy * dt; }
    if (air.current) air.current.style.transform = `rotate(${s.a.toFixed(2)}deg)`;
    if (turn.current) turn.current.style.transform = `rotateY(${s.y.toFixed(2)}deg)`;
    if (!s.held && Math.abs(s.a) < 0.02 && Math.abs(s.v) < 0.02 && Math.abs(s.y) < 0.02 && Math.abs(s.vy) < 0.02) { s.raf = 0; s.last = 0; return; }
    s.raf = requestAnimationFrame(tick);
  }, []);
  const wake = () => { if (!st.current.raf) st.current.raf = requestAnimationFrame(tick); };
  useEffect(() => () => cancelAnimationFrame(st.current.raf), []);
  const still = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // the mouse passing over it: a breath of air in the direction it moves
  const blow = (e: React.PointerEvent) => {
    const s = st.current; if (s.held || still) return;
    if (s.down) s.moved += Math.abs(e.movementX) + Math.abs(e.movementY);
    const dx = Math.max(-40, Math.min(40, e.movementX || 0));
    s.v += dx * 1.6; s.vy += dx * 3.2; s.v = Math.max(-140, Math.min(140, s.v)); s.vy = Math.max(-320, Math.min(320, s.vy)); wake();
  };
  const grab = (e: React.PointerEvent) => { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); const s = st.current; s.held = true; s.down = performance.now(); s.moved = 0; setHeld(true); wake(); };
  const letGo = () => {
    const s = st.current; if (!s.held) return; s.held = false; setHeld(false);
    if (s.down && performance.now() - s.down < 260 && s.moved < 8) setPush((n) => n + 1); // a quick tap: a push
    s.down = 0; wake();
  };
  const pause = held ? 'paused' : 'running';
  return (
    <div className="flex flex-col items-center">
      <span aria-hidden className="block h-3 w-4 rounded-b-full border-2 border-t-0 border-slate-500" />
      <div ref={air} style={{ transformOrigin: '50% 0', marginTop: -2 }}>
        <button type="button" onPointerMove={blow} onPointerDown={grab} onPointerUp={letGo} onPointerCancel={letGo} onLostPointerCapture={letGo}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPush((n) => n + 1); } }}
          aria-label={`Dangler ${p}: tap to push it, hold it to keep it still`}
          className={cn('kgc-a flex touch-none flex-col items-center focus:outline-none', held ? 'cursor-grabbing' : 'cursor-grab')} style={{ transformOrigin: '50% 0',
            animation: `${push ? `kgd-push${push % 2} 3.2s cubic-bezier(.3,.6,.4,1) both, ` : ''}kgd-sway ${3.6 + k * 0.45}s ease-in-out ${push ? '3.2s' : `${k * -1.3}s`} infinite`, animationPlayState: pause }}>
          {/* the string */}
          <span aria-hidden className="block w-px bg-gradient-to-b from-slate-600 to-slate-400" style={{ height: string }} />
          <span ref={turn} className="block" style={{ transformStyle: 'preserve-3d', transformOrigin: '50% 0' }}>
            {/* the card turning in the air: front and back */}
            <span className="relative block" style={{ ...card, transformStyle: 'preserve-3d', transformOrigin: '50% 0',
              animation: `${push ? `kgd-spin 2.4s cubic-bezier(.2,.7,.3,1) both, ` : ''}kgd-twist ${16 + k * 3.5}s ease-in-out ${push ? '2.4s' : `${k * -2.1}s`} infinite`, animationPlayState: pause }}>
              {[0, 1].map((side) => (
                <span key={side} className="kgc-card absolute inset-0 overflow-hidden rounded-xl bg-white p-1.5 ring-1 ring-black/10"
                  style={{ backfaceVisibility: 'hidden', transform: side ? 'rotateY(180deg)' : undefined, boxShadow: '0 18px 30px -12px rgba(15,23,42,.45), inset 0 0 0 1px rgba(255,255,255,.6)' }}>
                  <Pic p={side ? back : p} />
                  {/* light catching the card as it turns */}
                  <span aria-hidden className="kgc-gloss pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(115deg, rgba(255,255,255,.35), transparent 40%, rgba(0,0,0,.06))' }} />
                  {/* the punched eyelet the string goes through */}
                  <span aria-hidden className="absolute left-1/2 top-1.5 size-3.5 -translate-x-1/2 rounded-full bg-gradient-to-br from-slate-200 via-slate-400 to-slate-600 shadow ring-2 ring-white/80"><span className="m-[3px] block size-2 rounded-full bg-slate-800/80" /></span>
                </span>))}
            </span>
          </span>
        </button>
      </div>
      {/* its shadow on the floor, moving with it */}
      <span aria-hidden className="mt-6 block h-3 rounded-[50%] bg-slate-900/15 blur-[3px]" style={{ width: card.width * 0.7, animation: `kgd-shadow ${3.6 + k * 0.45}s ease-in-out ${k * -1.3}s infinite`, animationPlayState: pause }} />
    </div>);
}

function GuessView({ p, Pic, size, ratio, kid }: { p: number; Pic: PicT; size: { w: number; h: number }; ratio: number; kid?: boolean }) {
  const [grid, setGrid] = useState(kid ? 3 : 4); const [open, setOpen] = useState<Set<number>>(new Set());
  const box = fit(size.w * 0.86, size.h * 0.8, ratio);
  return (
    <div className="absolute inset-0 grid place-items-center">
      <div className="relative overflow-hidden rounded-2xl bg-white p-1.5 shadow-2xl ring-1 ring-slate-200" style={box}>
        <Pic p={p} />
        <div className="absolute inset-1.5 grid" style={{ gridTemplateColumns: `repeat(${grid}, 1fr)` }}>
          {Array.from({ length: grid * grid }, (_, i) => (
            <button key={i} type="button" onClick={() => setOpen((o) => new Set(o).add(i))} aria-label={`Tile ${i + 1}`} disabled={open.has(i)}
              className="kgc-a grid place-items-center border-2 border-white/70 text-2xl font-black text-white/90 transition-all duration-300"
              style={{ background: TILE_COLOURS[(i * 3 + p) % TILE_COLOURS.length], opacity: open.has(i) ? 0 : 1, transform: open.has(i) ? 'scale(.2) rotate(40deg)' : 'none' }}>?</button>))}
        </div>
      </div>
      <div className="absolute bottom-2 flex gap-2">
        <button type="button" onClick={() => setOpen(new Set(Array.from({ length: grid * grid }, (_, i) => i)))} className="rounded-full bg-emerald-600 px-4 py-1.5 text-sm font-bold text-white shadow">👀 Show all</button>
        <button type="button" onClick={() => setOpen(new Set())} className="rounded-full bg-white px-4 py-1.5 text-sm font-bold text-slate-800 shadow">🙈 Cover again</button>
        <select aria-label="Number of tiles" value={grid} onChange={(e) => { setGrid(Number(e.target.value)); setOpen(new Set()); }} className="rounded-full border border-slate-300 bg-white px-3 text-sm font-semibold">
          {[2, 3, 4, 5, 6].map((g) => <option key={g} value={g}>{g * g} tiles</option>)}</select>
      </div>
    </div>
  );
}

/** 6b. A dark card with a torch: move the light (finger or mouse) to show one part at a time. */
function SpotView({ p, Pic, size, ratio }: { p: number; Pic: PicT; size: { w: number; h: number }; ratio: number }) {
  const [pos, setPos] = useState({ x: 50, y: 50 }); const [r, setR] = useState(70); const [all, setAll] = useState(false);
  const box = fit(size.w * 0.86, size.h * 0.8, ratio);
  const move = (e: React.PointerEvent<HTMLDivElement>) => { const b = e.currentTarget.getBoundingClientRect(); setPos({ x: ((e.clientX - b.left) / b.width) * 100, y: ((e.clientY - b.top) / b.height) * 100 }); };
  return (
    <div className="absolute inset-0 grid place-items-center bg-slate-950">
      <div className="relative touch-none overflow-hidden rounded-2xl bg-white p-1.5" style={box} onPointerMove={move} onPointerDown={move}>
        <Pic p={p} />
        <div className="kgc-a pointer-events-none absolute inset-0 transition-opacity duration-500" style={{ opacity: all ? 0 : 1, background: `radial-gradient(circle ${r}px at ${pos.x}% ${pos.y}%, transparent 0, transparent ${r - 6}px, rgba(2,6,23,.96) ${r}px)` }} />
      </div>
      <div className="absolute bottom-2 flex gap-2">
        {([[45, 'Small'], [70, 'Medium'], [110, 'Big']] as const).map(([v, l]) => <button key={v} type="button" onClick={() => setR(v)} aria-pressed={r === v} className={cn('rounded-full px-3 py-1.5 text-sm font-bold shadow', r === v ? 'bg-amber-400 text-amber-950' : 'bg-white/90 text-slate-800')}>🔦 {l}</button>)}
        <button type="button" onClick={() => setAll(!all)} className="rounded-full bg-emerald-600 px-4 py-1.5 text-sm font-bold text-white shadow">{all ? '🔦 Torch again' : '💡 Lights on'}</button>
      </div>
    </div>
  );
}

/** 6c. Memory: the cards face down in pairs; turn two at a time and find the matching pictures. */
function MemoryView({ cards, Pic, size, ratio, kid }: { cards: number[]; Pic: PicT; size: { w: number; h: number }; ratio: number; kid?: boolean }) {
  const maxPairs = Math.min(8, cards.length);
  const [pairs, setPairs] = useState(Math.min(kid ? 4 : 6, maxPairs));
  const deal = useCallback(() => shuffled(shuffled(cards).slice(0, pairs).flatMap((p) => [p, p])), [cards, pairs]);
  const [deck, setDeck] = useState<number[]>(() => deal());
  const [up, setUp] = useState<number[]>([]); const [done, setDone] = useState<Set<number>>(new Set()); const [moves, setMoves] = useState(0);
  const restart = useCallback(() => { setDeck(deal()); setUp([]); setDone(new Set()); setMoves(0); }, [deal]);
  useEffect(() => { restart(); }, [pairs]); // eslint-disable-line react-hooks/exhaustive-deps
  const tap = (i: number) => {
    if (up.length === 2 || up.includes(i) || done.has(deck[i])) return;
    const next = [...up, i]; setUp(next);
    if (next.length === 2) {
      setMoves((m) => m + 1);
      if (deck[next[0]] === deck[next[1]]) setTimeout(() => { setDone((d) => new Set(d).add(deck[i])); setUp([]); }, 500);
      else setTimeout(() => setUp([]), 1000);
    }
  };
  const cols = 4; const rows = Math.ceil(deck.length / cols);
  const tile = fit((size.w - 40 - (cols - 1) * 12) / cols, (size.h - 80 - (rows - 1) * 12) / rows, ratio);
  const won = done.size === pairs && pairs > 0;
  if (maxPairs < 2) return <div className="absolute inset-0 grid place-items-center text-slate-600">The memory game needs at least 2 cards.</div>;
  return (
    <div className="absolute inset-0 flex flex-col items-center gap-3 overflow-auto p-4">
      <div className="flex flex-wrap items-center justify-center gap-2 text-sm font-semibold text-slate-700">
        <span className="rounded-full bg-white px-3 py-1 shadow-sm">Turns: {moves}</span>
        <span className="rounded-full bg-white px-3 py-1 shadow-sm">Found: {done.size} / {pairs}</span>
        <select aria-label="Pairs" value={pairs} onChange={(e) => setPairs(Number(e.target.value))} className="rounded-full border border-slate-300 bg-white px-3 py-1">
          {Array.from({ length: maxPairs - 1 }, (_, i) => i + 2).map((x) => <option key={x} value={x}>{x} pairs</option>)}</select>
        <button type="button" onClick={restart} className="rounded-full bg-brand-600 px-4 py-1 text-white shadow">🔁 New game</button>
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, ${tile.width}px)` }}>
        {deck.map((p, i) => {
          const open = up.includes(i) || done.has(p);
          return (
            <button key={i} type="button" onClick={() => tap(i)} aria-label={open ? `Card ${p}` : 'Hidden card'} style={{ ...tile, perspective: 1000 }} className="relative">
              <span className="kgc-a absolute inset-0 transition-transform duration-500" style={{ transformStyle: 'preserve-3d', transform: open ? 'rotateY(180deg)' : 'none' }}>
                <span className="absolute inset-0 grid place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-violet-600 text-3xl text-white shadow-md" style={{ backfaceVisibility: 'hidden' }}>⭐</span>
                <span className={cn('absolute inset-0 overflow-hidden rounded-xl bg-white p-1 shadow-md', done.has(p) && 'ring-4 ring-emerald-400')} style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}><Pic p={p} /></span>
              </span>
            </button>);
        })}
      </div>
      {won && <div className="kgc-a fixed inset-x-0 top-1/3 z-30 mx-auto w-fit rounded-3xl bg-white px-8 py-6 text-center shadow-2xl ring-4 ring-amber-300" style={{ animation: 'kgc-pop .4s ease both' }}>
        <div className="text-5xl">🎉</div><p className="mt-2 text-2xl font-black text-slate-900">Well done!</p><p className="text-slate-600">All pairs found in {moves} turns.</p>
        <button type="button" onClick={restart} className="mt-3 rounded-full bg-brand-600 px-5 py-2 font-bold text-white">Play again</button></div>}
    </div>
  );
}
