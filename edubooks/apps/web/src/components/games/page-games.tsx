'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/components/ui';

/**
 * Games a teacher (or the publisher) puts on a book page: a picture puzzle made from part of the page,
 * a matching question (join each card on the left to its pair on the right) and a memory game (find the pairs).
 */
export type Box = { x: number; y: number; w: number; h: number };
export type GameCard = { t?: string; p?: Box };
export type GamePair = { a: GameCard; b?: GameCard };
export type GameResult = { done: boolean; placed?: number; pieces?: number; right?: number; total?: number; tries?: number; moves?: number; pairs?: number; wrong?: number; seconds?: number };
export type PuzzleShape = 'SQUARE' | 'JIGSAW' | 'TRIANGLE' | 'STRIP' | 'ROUND';
type Send = (r: GameResult, stars: number | null) => Promise<void>;
/** A picture cut from the book page for a card (null while the page is not ready). */
type Pic = (b: Box) => string | null;

export const GAME_KINDS = ['PUZZLE', 'MATCH', 'MEMORY'];
export const PUZZLE_SHAPES: { key: PuzzleShape; label: string; hint: string }[] = [
  { key: 'SQUARE', label: 'Squares', hint: 'Simple square pieces' },
  { key: 'JIGSAW', label: 'Jigsaw', hint: 'Real puzzle pieces with knobs' },
  { key: 'TRIANGLE', label: 'Triangles', hint: 'Each square cut corner to corner' },
  { key: 'STRIP', label: 'Strips', hint: 'Long strips: good for the youngest' },
  { key: 'ROUND', label: 'Round', hint: 'A round picture cut like a cake' },
];
export const PUZZLE_LEVELS = ['Very easy', 'Easy', 'Harder', 'Hard'];
const GRID = [2, 3, 4, 5]; const TRI: [number, number][] = [[2, 1], [2, 2], [3, 2], [3, 3]]; const STRIPS = [3, 5, 7, 9]; const SLICES = [4, 6, 8, 12];
export function puzzleCount(shape: PuzzleShape, level: number) {
  const l = Math.min(4, Math.max(1, level)) - 1;
  return shape === 'TRIANGLE' ? TRI[l][0] * TRI[l][1] * 2 : shape === 'STRIP' ? STRIPS[l] : shape === 'ROUND' ? SLICES[l] : GRID[l] ** 2;
}

const mins = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`);
/** One line about how a game went, for the teacher's Book work and the child's own page. */
export function resultText(kind: string, r?: GameResult | null) {
  if (!r) return '';
  const t = r.seconds ? ` · ${mins(r.seconds)}` : '';
  if (kind === 'PUZZLE') return (r.done ? `Finished · ${r.pieces ?? r.placed} pieces` : `Not finished · ${r.placed ?? 0} of ${r.pieces ?? '?'} pieces`) + t;
  if (kind === 'MATCH') return `${r.right ?? 0} of ${r.total ?? '?'} right${(r.tries ?? 1) > 1 ? ` · ${r.tries} checks` : ''}${t}`;
  return (r.done ? `All ${r.pairs ?? ''} pairs found in ${r.moves ?? 0} moves` : `${r.moves ?? 0} moves, not finished`) + t;
}
export const GAME_ICON: Record<string, string> = { PUZZLE: '🧩', MATCH: '↔️', MEMORY: '🃏' };

const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const secondsSince = (t0: number) => Math.max(1, Math.round((Date.now() - t0) / 1000));
/** Keeps an element's size up to date. */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null); const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const set = () => setSize({ w: el.clientWidth, h: el.clientHeight }); set();
    const ro = new ResizeObserver(set); ro.observe(el); return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

// ---------------------------------------------------------------- puzzle
type Geo = { bx: number; by: number; bw: number; bh: number; d: string };
const f1 = (n: number) => n.toFixed(1);
/** One side of a jigsaw piece: straight, or with a knob that sticks out (v > 0) or goes in (v < 0). */
function edge(x1: number, y1: number, x2: number, y2: number, v: number) {
  if (!v) return ` L${f1(x2)} ${f1(y2)}`;
  const L = Math.hypot(x2 - x1, y2 - y1); const dx = (x2 - x1) / L, dy = (y2 - y1) / L; const nx = dy, ny = -dx;
  const P = (u: number, w: number) => `${f1(x1 + dx * u * L + nx * w)} ${f1(y1 + dy * u * L + ny * w)}`;
  return ` L${P(0.38, 0)} C${P(0.42, 0.45 * v)} ${P(0.27, v)} ${P(0.5, v)} C${P(0.73, v)} ${P(0.58, 0.45 * v)} ${P(0.62, 0)} L${P(1, 0)}`;
}
const poly = (pts: number[][]) => `M${pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join(' L')} Z`;
const boxOf = (pts: number[][]) => { const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); const x = Math.min(...xs), y = Math.min(...ys); return { bx: x, by: y, bw: Math.max(...xs) - x, bh: Math.max(...ys) - y }; };
/** The pieces of a picture W = 1000 wide and H = 1000 × ratio high. */
export function puzzlePieces(shape: PuzzleShape, level: number, ratio: number): Geo[] {
  const W = 1000, H = 1000 * ratio; const l = Math.min(4, Math.max(1, level)) - 1; const out: Geo[] = [];
  if (shape === 'SQUARE' || shape === 'JIGSAW') {
    const n = GRID[l]; const cw = W / n, ch = H / n; const A = shape === 'JIGSAW' ? 0.2 * Math.min(cw, ch) : 0;
    const sign = () => (Math.random() < 0.5 ? -1 : 1);
    const hE = Array.from({ length: n - 1 }, () => Array.from({ length: n }, sign)); // between row r and r+1, +1 = knob goes down
    const vE = Array.from({ length: n }, () => Array.from({ length: n - 1 }, sign)); // between column c and c+1, +1 = knob goes right
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const x0 = c * cw, y0 = r * ch, x1 = x0 + cw, y1 = y0 + ch;
      const vt = r > 0 ? -hE[r - 1][c] * A : 0, vr = c < n - 1 ? vE[r][c] * A : 0, vb = r < n - 1 ? hE[r][c] * A : 0, vl = c > 0 ? -vE[r][c - 1] * A : 0;
      const d = `M${f1(x0)} ${f1(y0)}${edge(x0, y0, x1, y0, vt)}${edge(x1, y0, x1, y1, vr)}${edge(x1, y1, x0, y1, vb)}${edge(x0, y1, x0, y0, vl)} Z`;
      const m = A * 1.05;
      out.push({ bx: x0 - (c > 0 ? m : 0), by: y0 - (r > 0 ? m : 0), bw: cw + (c > 0 ? m : 0) + (c < n - 1 ? m : 0), bh: ch + (r > 0 ? m : 0) + (r < n - 1 ? m : 0), d });
    }
  } else if (shape === 'TRIANGLE') {
    const [cols, rows] = TRI[l]; const cw = W / cols, ch = H / rows;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const tl = [c * cw, r * ch], tr = [(c + 1) * cw, r * ch], br = [(c + 1) * cw, (r + 1) * ch], bl = [c * cw, (r + 1) * ch];
      const tris = (r + c) % 2 === 0 ? [[tl, tr, br], [tl, br, bl]] : [[tl, tr, bl], [tr, br, bl]];
      for (const t of tris) out.push({ ...boxOf(t), d: poly(t) });
    }
  } else if (shape === 'STRIP') {
    const n = STRIPS[l]; const across = ratio <= 1; // a wide picture is cut into upright strips
    for (let i = 0; i < n; i++) {
      const pts = across ? [[i * W / n, 0], [(i + 1) * W / n, 0], [(i + 1) * W / n, H], [i * W / n, H]] : [[0, i * H / n], [W, i * H / n], [W, (i + 1) * H / n], [0, (i + 1) * H / n]];
      out.push({ ...boxOf(pts), d: poly(pts) });
    }
  } else {
    const n = SLICES[l]; const cx = W / 2, cy = H / 2, rx = W / 2, ry = H / 2;
    for (let i = 0; i < n; i++) {
      const a0 = -Math.PI / 2 + (i * 2 * Math.PI) / n, a1 = a0 + (2 * Math.PI) / n;
      const at = (a: number) => [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
      const samples = [[cx, cy], ...Array.from({ length: 13 }, (_, k) => at(a0 + ((a1 - a0) * k) / 12))];
      const [p0, p1] = [at(a0), at(a1)];
      out.push({ ...boxOf(samples), d: `M${f1(cx)} ${f1(cy)} L${f1(p0[0])} ${f1(p0[1])} A${f1(rx)} ${f1(ry)} 0 0 1 ${f1(p1[0])} ${f1(p1[1])} Z` });
    }
  }
  return out;
}

/** A small drawing of the cut lines over the picture (the teacher's preview). */
export function PuzzlePreview({ image, ratio, shape, level }: { image: string | null; ratio: number; shape: PuzzleShape; level: number }) {
  const pieces = useMemo(() => puzzlePieces(shape, level, ratio), [shape, level, ratio]);
  const H = 1000 * ratio;
  const id = useMemo(() => `kg-round-${Math.random().toString(36).slice(2, 8)}`, []);
  return (
    <svg viewBox={`-6 -6 1012 ${H + 12}`} className="w-full rounded-lg bg-slate-100" role="img" aria-label={`${pieces.length} pieces`}>
      {shape === 'ROUND' && <defs><clipPath id={id}><ellipse cx={500} cy={H / 2} rx={500} ry={H / 2} /></clipPath></defs>}
      {image && <image href={image} x={0} y={0} width={1000} height={H} preserveAspectRatio="none" clipPath={shape === 'ROUND' ? `url(#${id})` : undefined} />}
      {pieces.map((p, i) => <path key={i} d={p.d} fill="none" stroke="#fff" strokeWidth={6} strokeLinejoin="round" />)}
      {pieces.map((p, i) => <path key={`b${i}`} d={p.d} fill="none" stroke="#4f46e5" strokeWidth={2} strokeLinejoin="round" />)}
    </svg>
  );
}

type PState = { placed: boolean; u: number; v: number };
/** The child's puzzle: pieces lie mixed up in a tray; drag each one onto the board. A piece near its place snaps in. */
export function PuzzleGame({ image, ratio, shape, level, hint, say, onSend }: { image: string; ratio: number; shape: PuzzleShape; level: number; hint: boolean; say?: (t: string) => void; onSend: Send }) {
  const [stageRef, size] = useSize<HTMLDivElement>();
  const make = () => {
    const geo = puzzlePieces(shape, level, ratio);
    // spread the pieces over the tray in a loose grid, in a random order
    const n = geo.length; const cols = Math.ceil(Math.sqrt(n * 1.4)); const rows = Math.ceil(n / cols);
    const spots = shuffle(Array.from({ length: n }, (_, i) => i));
    const st: PState[] = geo.map((_, i) => { const k = spots[i]; const c = k % cols, r = Math.floor(k / cols);
      return { placed: false, u: Math.min(1, Math.max(0, (cols > 1 ? c / (cols - 1) : 0.5) + (Math.random() - 0.5) * 0.08)), v: Math.min(1, Math.max(0, (rows > 1 ? r / (rows - 1) : 0.5) + (Math.random() - 0.5) * 0.08)) }; });
    return { geo, st, t0: Date.now(), wrong: 0, order: shuffle(Array.from({ length: n }, (_, i) => i)) };
  };
  const [g, setG] = useState(make);
  const [drag, setDrag] = useState<{ i: number; x: number; y: number; ox: number; oy: number } | null>(null);
  const [shake, setShake] = useState<number | null>(null); const [sent, setSent] = useState(false); const [sending, setSending] = useState(false);
  const [done, setDone] = useState<{ seconds: number; stars: number } | null>(null);
  const uid = useMemo(() => Math.random().toString(36).slice(2, 8), []);
  const H = 1000 * ratio; const n = g.geo.length; const placed = g.st.filter((s) => s.placed).length;

  // where the board and the tray go: side by side on a wide screen, one above the other on a phone
  const L = useMemo(() => {
    const { w, h } = size; if (!w || !h) return null;
    if (w / h > 1.15) {
      const bw = Math.min(w * 0.6, (h - 8) / ratio); const s = bw / 1000;
      return { s, x0: 0, y0: Math.max(0, (h - bw * ratio) / 2), tray: { x: bw + 16, y: 0, w: w - bw - 16, h } };
    }
    const bw = Math.min(w, (h * 0.56) / ratio); const s = bw / 1000; const bh = bw * ratio;
    return { s, x0: (w - bw) / 2, y0: 0, tray: { x: 0, y: bh + 12, w, h: h - bh - 12 } };
  }, [size, ratio]);

  const posOf = (i: number) => {
    const p = g.geo[i], st = g.st[i]; if (!L) return { x: 0, y: 0 };
    if (st.placed) return { x: L.x0 + p.bx * L.s, y: L.y0 + p.by * L.s };
    const t = L.tray; const pw = p.bw * L.s, ph = p.bh * L.s;
    return { x: t.x + 6 + st.u * Math.max(0, t.w - 12 - pw), y: t.y + 26 + st.v * Math.max(0, t.h - 32 - ph) };
  };
  const down = (i: number) => (e: React.PointerEvent) => {
    if (g.st[i].placed || done) return;
    e.preventDefault(); (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = posOf(i); const r = stageRef.current!.getBoundingClientRect();
    setDrag({ i, x: p.x, y: p.y, ox: e.clientX - r.left - p.x, oy: e.clientY - r.top - p.y });
    setG((o) => ({ ...o, order: [...o.order.filter((k) => k !== i), i] }));
  };
  const move = (e: React.PointerEvent) => {
    if (!drag) return; const r = stageRef.current!.getBoundingClientRect();
    setDrag({ ...drag, x: e.clientX - r.left - drag.ox, y: e.clientY - r.top - drag.oy });
  };
  const up = () => {
    if (!drag || !L) return; const { i, x, y } = drag; setDrag(null);
    const p = g.geo[i]; const pw = p.bw * L.s, ph = p.bh * L.s;
    const tx = L.x0 + p.bx * L.s, ty = L.y0 + p.by * L.s;
    const near = Math.hypot(x - tx, y - ty) < Math.max(16, 0.24 * Math.min(pw, ph));
    const cx = x + pw / 2, cy = y + ph / 2; const t = L.tray;
    if (near) {
      const st = g.st.map((s, k) => (k === i ? { ...s, placed: true } : s));
      setG({ ...g, st, order: [i, ...g.order.filter((k) => k !== i)] });
      if (st.every((s) => s.placed)) {
        const seconds = secondsSince(g.t0); const stars = g.wrong <= Math.ceil(n / 3) ? 3 : g.wrong <= n ? 2 : 1;
        setDone({ seconds, stars }); say?.('Well done!');
      }
    } else if (cx >= t.x && cx <= t.x + t.w && cy >= t.y && cy <= t.y + t.h) {
      // moved inside the tray: it stays where the child put it
      const u = Math.min(1, Math.max(0, (x - t.x - 6) / Math.max(1, t.w - 12 - pw))), v = Math.min(1, Math.max(0, (y - t.y - 26) / Math.max(1, t.h - 32 - ph)));
      setG({ ...g, st: g.st.map((s, k) => (k === i ? { ...s, u, v } : s)) });
    } else {
      // the wrong place: a little shake and back to the tray
      setG({ ...g, wrong: g.wrong + 1 }); setShake(i); setTimeout(() => setShake(null), 400);
    }
  };
  const again = () => { setG(make()); setDone(null); setSent(false); };
  const send = async (result: GameResult, stars: number | null) => { setSending(true); try { await onSend(result, stars); setSent(true); } catch { /* the message is shown by the caller */ } finally { setSending(false); } };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <div className="h-3 min-w-[120px] flex-1 overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200"><div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-emerald-600 transition-all" style={{ width: `${(placed / n) * 100}%` }} /></div>
        <span className="text-sm font-bold text-slate-700">{placed} of {n} pieces</span>
        <button type="button" onClick={again} className="rounded-xl bg-slate-100 px-3 py-1.5 text-sm font-bold text-slate-700 hover:bg-slate-200">🔀 Mix again</button>
        {!done && placed > 0 && <button type="button" disabled={sending || sent} onClick={() => void send({ done: false, placed, pieces: n, wrong: g.wrong, seconds: secondsSince(g.t0) }, null)}
          className="rounded-xl bg-violet-100 px-3 py-1.5 text-sm font-bold text-violet-800 disabled:opacity-60">{sent ? '✅ Sent' : '📤 Send as it is'}</button>}
      </div>
      <div ref={stageRef} className="relative min-h-0 flex-1 touch-none select-none" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {L && <>
          <svg className="absolute" style={{ left: L.x0, top: L.y0, width: 1000 * L.s, height: H * L.s }} viewBox={`0 0 1000 ${H}`} aria-label="Puzzle board">
            <defs><clipPath id={`kg-board-${uid}`}>{shape === 'ROUND' ? <ellipse cx={500} cy={H / 2} rx={500} ry={H / 2} /> : <rect width={1000} height={H} />}</clipPath></defs>
            {shape === 'ROUND' ? <ellipse cx={500} cy={H / 2} rx={500} ry={H / 2} fill="#f8fafc" stroke="#cbd5e1" strokeWidth={4} /> : <rect width={1000} height={H} rx={8} fill="#f8fafc" stroke="#cbd5e1" strokeWidth={4} />}
            {hint && <image href={image} width={1000} height={H} preserveAspectRatio="none" opacity={0.22} clipPath={`url(#kg-board-${uid})`} />}
            {g.geo.map((p, i) => <path key={i} d={p.d} fill="none" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />)}
          </svg>
          <div className="absolute rounded-2xl border-2 border-dashed border-orange-300 bg-orange-50/70" style={{ left: L.tray.x, top: L.tray.y, width: L.tray.w, height: L.tray.h }}>
            <span className="absolute left-3 top-1 text-xs font-bold text-orange-800">Pieces: drag them onto the board</span>
          </div>
          {g.order.map((i, z) => {
            const p = g.geo[i]; const st = g.st[i]; const at = drag?.i === i ? drag : posOf(i);
            return (
              <svg key={i} className={cn('absolute overflow-visible', shake === i && 'kg-shake')} aria-label={`Puzzle piece ${i + 1}`}
                style={{ left: at.x, top: at.y, width: p.bw * L.s, height: p.bh * L.s, zIndex: drag?.i === i ? 50 : st.placed ? 1 : 2 + z, pointerEvents: 'none', filter: st.placed ? undefined : drag?.i === i ? 'drop-shadow(0 10px 14px rgba(15,23,42,.45))' : 'drop-shadow(0 2px 3px rgba(15,23,42,.4))' }}
                viewBox={`${p.bx} ${p.by} ${p.bw} ${p.bh}`}>
                <defs><clipPath id={`kg-pc-${uid}-${i}`}><path d={p.d} /></clipPath></defs>
                <image href={image} width={1000} height={H} preserveAspectRatio="none" clipPath={`url(#kg-pc-${uid}-${i})`} />
                <path d={p.d} fill="transparent" stroke={st.placed ? 'rgba(255,255,255,.5)' : '#fff'} strokeWidth={st.placed ? 1 : 2.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round"
                  style={{ pointerEvents: st.placed || done ? 'none' : 'fill', cursor: drag?.i === i ? 'grabbing' : 'grab' }} onPointerDown={down(i)} />
              </svg>);
          })}
        </>}
        {done && <Finish stars={done.stars} line={`You finished all ${n} pieces in ${mins(done.seconds)}.`} sent={sent} sending={sending}
          onSend={() => void send({ done: true, placed: n, pieces: n, wrong: g.wrong, seconds: done.seconds }, done.stars)} onAgain={again} />}
      </div>
    </div>
  );
}

function Finish({ stars, line, sent, sending, onSend, onAgain }: { stars: number; line: string; sent: boolean; sending: boolean; onSend: () => void; onAgain: () => void }) {
  return (
    <div className="absolute inset-0 z-[60] grid place-items-center bg-white/40 p-4 backdrop-blur-[2px]">
      <div className="kg-pop-in w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl ring-4 ring-emerald-200">
        <div className="text-5xl tracking-widest">{'⭐'.repeat(stars)}<span className="opacity-25">{'⭐'.repeat(3 - stars)}</span></div>
        <h3 className="mt-2 text-3xl font-black text-slate-800">Well done!</h3>
        <p className="mt-1 text-slate-600">{line}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button type="button" disabled={sent || sending} onClick={onSend} className="rounded-2xl bg-violet-600 px-5 py-3 text-lg font-black text-white shadow disabled:opacity-60">{sent ? '✅ Sent to your teacher' : sending ? '⏳ Sending…' : '📤 Send to teacher'}</button>
          <button type="button" onClick={onAgain} className="rounded-2xl bg-slate-100 px-5 py-3 text-lg font-black text-slate-700">🔁 Play again</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- cards
const EMOJI_START = /^((?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:️|‍(?:\p{Extended_Pictographic}))*)\s*([\s\S]*)$/u;
/** A card: a picture from the page, a big emoji and/or a few words. */
export function CardFace({ c, pic, big }: { c: GameCard; pic: Pic; big?: boolean }) {
  const src = c.p ? pic(c.p) : null; const m = c.t ? EMOJI_START.exec(c.t) : null;
  const emoji = m?.[1]; const words = m ? m[2] : c.t ?? '';
  return (
    <span className="flex min-w-0 flex-1 items-center justify-center gap-2">
      {src ? <img src={src} alt={words || 'Picture'} draggable={false} className={cn('shrink-0 rounded-lg bg-white object-contain', big ? 'max-h-[70%] max-w-[90%]' : 'h-14 w-16 sm:h-16 sm:w-20')} />
        : c.p ? <span className="text-3xl">🖼️</span> : null}
      {emoji && <span className={cn('shrink-0 leading-none', big ? 'text-[min(9vw,3.2rem)]' : 'text-3xl sm:text-4xl')}>{emoji}</span>}
      {words && <span className={cn('min-w-0 break-words font-extrabold text-slate-800', big ? 'text-center text-[min(4vw,1.4rem)]' : 'text-lg sm:text-xl')}>{words}</span>}
    </span>
  );
}
const cardWords = (c: GameCard) => (c.t ? (EMOJI_START.exec(c.t)?.[2] ?? c.t) : '').trim();

// ---------------------------------------------------------------- matching
/** Join each card on the left to its pair on the right (both sides mixed up). Draw a line, or tap one and then the other. */
export function MatchGame({ pairs, extras, pic, say, onSend }: { pairs: GamePair[]; extras?: string[]; pic: Pic; say?: (t: string) => void; onSend: Send }) {
  const good = useMemo(() => pairs.filter((p) => p.b), [pairs]);
  const make = () => ({
    left: shuffle(good.map((_, i) => i)),
    right: shuffle([...good.map((p, i) => ({ k: i, c: p.b! })), ...(extras ?? []).map((t) => ({ k: -1, c: { t } as GameCard }))]),
    t0: Date.now(),
  });
  const [g, setG] = useState(make);
  const [links, setLinks] = useState<Record<number, number>>({}); // left pair index -> index in the right list
  const [picked, setPicked] = useState<number | null>(null); const [checked, setChecked] = useState<Record<number, boolean> | null>(null);
  const [tries, setTries] = useState(0); const [temp, setTemp] = useState<{ i: number; x: number; y: number } | null>(null);
  const [sent, setSent] = useState(false); const [sending, setSending] = useState(false);
  const box = useRef<HTMLDivElement>(null); const lRefs = useRef<Record<number, HTMLElement | null>>({}); const rRefs = useRef<Record<number, HTMLElement | null>>({});
  const [lines, setLines] = useState<{ i: number; x1: number; y1: number; x2: number; y2: number }[]>([]);
  const [, bump] = useState(0);
  useEffect(() => { const ro = new ResizeObserver(() => bump((n) => n + 1)); if (box.current) ro.observe(box.current); return () => ro.disconnect(); }, []);
  const anchor = (el: HTMLElement | null | undefined, side: 'l' | 'r') => {
    const b = box.current?.getBoundingClientRect(); const r = el?.getBoundingClientRect(); if (!b || !r) return null;
    return { x: (side === 'l' ? r.right : r.left) - b.left, y: r.top + r.height / 2 - b.top };
  };
  useLayoutEffect(() => {
    const next = Object.entries(links).flatMap(([l, r]) => { const a = anchor(lRefs.current[+l], 'l'), b = anchor(rRefs.current[r], 'r'); return a && b ? [{ i: +l, x1: a.x, y1: a.y, x2: b.x, y2: b.y }] : []; });
    // only when a line really moved, otherwise every render would start another one
    setLines((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const total = good.length; const right = checked ? Object.values(checked).filter(Boolean).length : 0; const allRight = !!checked && right === total;
  const connect = (l: number, r: number) => {
    setLinks((o) => { const n: Record<number, number> = {}; for (const [k, v] of Object.entries(o)) if (v !== r) n[+k] = v; n[l] = r; return n; });
    setChecked(null); setPicked(null);
  };
  const tapLeft = (i: number) => {
    const w = cardWords(good[i].a); if (w) say?.(w);
    if (links[i] !== undefined && picked !== i) { setLinks((o) => { const n = { ...o }; delete n[i]; return n; }); setChecked(null); }
    setPicked(picked === i ? null : i);
  };
  const tapRight = (r: number) => {
    const w = cardWords(g.right[r].c); if (w) say?.(w);
    if (picked !== null) return connect(picked, r);
    const l = Object.entries(links).find(([, v]) => v === r)?.[0];
    if (l !== undefined) { setLinks((o) => { const n = { ...o }; delete n[+l]; return n; }); setChecked(null); }
  };
  // drawing a line: press on a left card and let go over a right card
  const press = useRef<{ i: number; x: number; y: number; moved: boolean } | null>(null);
  const check = () => {
    const res: Record<number, boolean> = {}; for (const i of g.left) res[i] = links[i] !== undefined && g.right[links[i]].k === i;
    setChecked(res); const t = tries + 1; setTries(t);
    const n = Object.values(res).filter(Boolean).length; say?.(n === total ? 'Well done!' : `${n} of ${total} right`);
  };
  const stars = allRight ? (tries <= 1 ? 3 : tries === 2 ? 2 : 1) : null;
  const send = async () => { setSending(true); try { await onSend({ done: allRight, right, total, tries, seconds: secondsSince(g.t0) }, stars); setSent(true); } catch { /* shown by the caller */ } finally { setSending(false); } };
  const again = () => { setG(make()); setLinks({}); setChecked(null); setTries(0); setPicked(null); setSent(false); };
  const COLORS = ['#6366f1', '#0ea5e9', '#f59e0b', '#ec4899', '#14b8a6', '#8b5cf6', '#84cc16', '#f97316', '#06b6d4', '#a855f7', '#22c55e', '#e11d48'];
  const state = (ok: boolean | undefined) => (ok === undefined ? '' : ok ? 'border-emerald-500 bg-emerald-50' : 'kg-shake border-rose-500 bg-rose-50');
  const rightOk = (r: number) => { if (!checked) return undefined; const l = Object.entries(links).find(([, v]) => v === r)?.[0]; return l === undefined ? undefined : checked[+l]; };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      <div ref={box} className="relative mx-auto grid w-full max-w-3xl touch-none select-none grid-cols-[1fr_minmax(40px,14vw)_1fr] gap-y-3"
        onPointerMove={(e) => { const p = press.current; if (!p) return; if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) p.moved = true; if (p.moved) { const b = box.current!.getBoundingClientRect(); setTemp({ i: p.i, x: e.clientX - b.left, y: e.clientY - b.top }); } }}
        onPointerUp={(e) => { const p = press.current; press.current = null; setTemp(null); if (!p) return;
          if (!p.moved) return tapLeft(p.i);
          const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-right]'); if (el) connect(p.i, Number(el.getAttribute('data-right'))); }}>
        <svg className="pointer-events-none absolute inset-0 z-10 size-full overflow-visible">
          {lines.map((l) => <line key={l.i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} strokeWidth={5} strokeLinecap="round" stroke={checked ? (checked[l.i] ? '#059669' : '#e11d48') : COLORS[l.i % COLORS.length]} />)}
          {temp && (() => { const a = anchor(lRefs.current[temp.i], 'l'); return a ? <line x1={a.x} y1={a.y} x2={temp.x} y2={temp.y} stroke="#94a3b8" strokeWidth={4} strokeDasharray="8 6" strokeLinecap="round" /> : null; })()}
        </svg>
        <div className="col-start-1 flex flex-col gap-3">{g.left.map((i) => (
          <div key={i} ref={(el) => { lRefs.current[i] = el; }} role="button" tabIndex={0} aria-pressed={picked === i} aria-label={good[i].a.t || 'Picture card'}
            onPointerDown={(e) => { e.preventDefault(); (e.currentTarget as Element).releasePointerCapture?.(e.pointerId); press.current = { i, x: e.clientX, y: e.clientY, moved: false }; }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapLeft(i); } }}
            className={cn('relative flex min-h-[64px] cursor-pointer items-center rounded-2xl border-2 border-slate-300 bg-white px-3 py-2 shadow-sm transition', picked === i && 'border-brand-600 bg-brand-50 ring-2 ring-brand-300', checked && state(checked[i]))}>
            <CardFace c={good[i].a} pic={pic} />
            <span className="absolute -right-2.5 top-1/2 size-4 -translate-y-1/2 rounded-full border-[3px] bg-white" style={{ borderColor: links[i] !== undefined ? COLORS[i % COLORS.length] : '#94a3b8' }} />
          </div>))}</div>
        <div className="col-start-3 flex flex-col gap-3">{g.right.map((r, k) => (
          <div key={k} ref={(el) => { rRefs.current[k] = el; }} data-right={k} role="button" tabIndex={0} aria-label={r.c.t || 'Picture card'} onClick={() => tapRight(k)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapRight(k); } }}
            className={cn('relative flex min-h-[64px] cursor-pointer items-center rounded-2xl border-2 border-slate-300 bg-white px-3 py-2 shadow-sm transition', picked !== null && 'hover:border-brand-400', state(rightOk(k)))}>
            <span className="absolute -left-2.5 top-1/2 size-4 -translate-y-1/2 rounded-full border-[3px] border-slate-400 bg-white" />
            <CardFace c={r.c} pic={pic} />
          </div>))}</div>
      </div>
      {checked && <p className={cn('mx-auto w-full max-w-3xl rounded-xl px-4 py-2 text-center text-lg font-black', allRight ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900')}>
        {allRight ? `🎉 All ${total} right! ${'⭐'.repeat(stars ?? 0)}` : `${right} of ${total} right. Fix the red ones and check again.`}</p>}
      <div className="flex shrink-0 flex-wrap justify-center gap-2 pb-1">
        {!allRight && <button type="button" disabled={!Object.keys(links).length} onClick={check} className="rounded-2xl bg-emerald-600 px-6 py-3 text-lg font-black text-white shadow disabled:opacity-50">✅ Check</button>}
        {checked && <button type="button" disabled={sent || sending} onClick={() => void send()} className="rounded-2xl bg-violet-600 px-5 py-3 text-lg font-black text-white shadow disabled:opacity-60">{sent ? '✅ Sent to your teacher' : sending ? '⏳ Sending…' : '📤 Send to teacher'}</button>}
        <button type="button" onClick={again} className="rounded-2xl bg-slate-100 px-5 py-3 text-lg font-black text-slate-700">🔀 Start again</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- memory
/** Cards lie face down; turn two at a time and find the pairs. A pair can be the same card twice or two cards that belong together. */
export function MemoryGame({ pairs, pic, say, onSend }: { pairs: GamePair[]; pic: Pic; say?: (t: string) => void; onSend: Send }) {
  const make = () => ({ deck: shuffle(pairs.flatMap((p, i) => [{ pair: i, c: p.a }, { pair: i, c: p.b ?? p.a }])), t0: Date.now() });
  const [g, setG] = useState(make);
  const [up, setUp] = useState<number[]>([]); const [found, setFound] = useState<Set<number>>(new Set()); const [moves, setMoves] = useState(0);
  const [done, setDone] = useState<{ seconds: number; stars: number } | null>(null); const [sent, setSent] = useState(false); const [sending, setSending] = useState(false);
  const lock = useRef(false);
  const [ref, size] = useSize<HTMLDivElement>();
  const n = g.deck.length; const gap = 10;
  // the biggest cards that fit the screen
  const grid = useMemo(() => {
    let best: { cols: number; w: number } | null = null;
    for (let cols = 2; cols <= 8; cols++) {
      const rows = Math.ceil(n / cols); const w = Math.min((size.w - gap * (cols - 1)) / cols, ((size.h - gap * (rows - 1)) / rows) / 1.2);
      if (!best || w > best.w) best = { cols, w };
    }
    best = best ?? { cols: 4, w: 80 };
    return { cols: best.cols, w: Math.max(56, Math.floor(best.w)) };
  }, [n, size]);
  const turn = (k: number) => {
    if (lock.current || done || up.includes(k) || found.has(g.deck[k].pair)) return;
    const w = cardWords(g.deck[k].c); if (w) say?.(w);
    const now = [...up, k]; setUp(now);
    if (now.length < 2) return;
    const m = moves + 1; setMoves(m);
    const [a, b] = now.map((i) => g.deck[i]);
    if (a.pair === b.pair) {
      const f = new Set(found); f.add(a.pair); setFound(f); setUp([]);
      if (f.size === pairs.length) { const seconds = secondsSince(g.t0); const P = pairs.length; setDone({ seconds, stars: m <= P + Math.ceil(P / 2) ? 3 : m <= 2 * P ? 2 : 1 }); say?.('Well done!'); }
    } else { lock.current = true; setTimeout(() => { setUp([]); lock.current = false; }, 950); }
  };
  const again = () => { setG(make()); setUp([]); setFound(new Set()); setMoves(0); setDone(null); setSent(false); };
  const send = async (r: GameResult, stars: number | null) => { setSending(true); try { await onSend(r, stars); setSent(true); } catch { /* shown by the caller */ } finally { setSending(false); } };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex shrink-0 flex-wrap items-center gap-3 text-sm font-bold text-slate-700">
        <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-800">✅ {found.size} of {pairs.length} pairs</span>
        <span className="rounded-full bg-slate-100 px-3 py-1">👆 {moves} {moves === 1 ? 'move' : 'moves'}</span>
        <span className="flex-1" />
        <button type="button" onClick={again} className="rounded-xl bg-slate-100 px-3 py-1.5 hover:bg-slate-200">🔀 Mix again</button>
      </div>
      <div ref={ref} className="relative min-h-0 flex-1">
        <div className="mx-auto grid justify-center" style={{ gridTemplateColumns: `repeat(${grid.cols}, ${grid.w}px)`, gap }}>
          {g.deck.map((d, k) => { const open = up.includes(k) || found.has(d.pair); const ok = found.has(d.pair); return (
            <button key={k} type="button" onClick={() => turn(k)} aria-label={open ? d.c.t || 'Picture card' : 'Card, face down'}
              className="focus-ring rounded-2xl" style={{ width: grid.w, height: grid.w * 1.2, perspective: 800 }}>
              <span className="relative block size-full transition-transform duration-500" style={{ transformStyle: 'preserve-3d', transform: open ? 'rotateY(180deg)' : undefined }}>
                <span className="absolute inset-0 grid place-items-center rounded-2xl bg-gradient-to-br from-violet-500 to-sky-500 text-white shadow-md ring-2 ring-white" style={{ backfaceVisibility: 'hidden' }}>
                  <span className="text-[min(10vw,2.6rem)] font-black opacity-90">?</span></span>
                <span className={cn('absolute inset-0 flex flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl border-2 bg-white p-1.5 shadow-md', ok ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200')}
                  style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}><CardFace c={d.c} pic={pic} big /></span>
              </span>
            </button>); })}
        </div>
        {done && <Finish stars={done.stars} line={`You found all ${pairs.length} pairs in ${moves} moves (${mins(done.seconds)}).`} sent={sent} sending={sending}
          onSend={() => void send({ done: true, pairs: pairs.length, moves, seconds: done.seconds }, done.stars)} onAgain={again} />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- teacher: cut a picture from the page
/** The teacher drags a box over the page; that part becomes a card's picture. */
export function PagePicker({ page, value, onPick, onCancel }: { page: HTMLCanvasElement; value?: Box; onPick: (b: Box) => void; onCancel: () => void }) {
  const [url] = useState(() => page.toDataURL('image/jpeg', 0.85));
  const ref = useRef<HTMLDivElement>(null); const [d, setD] = useState<{ x0: number; y0: number; x: number; y: number } | null>(null);
  const [sel, setSel] = useState<Box | null>(value ?? null);
  const pt = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  const box = d ? { x: Math.min(d.x0, d.x), y: Math.min(d.y0, d.y), w: Math.abs(d.x - d.x0), h: Math.abs(d.y - d.y0) } : sel;
  return (
    <div className="space-y-2 rounded-xl border-2 border-brand-300 bg-brand-50 p-3">
      <p className="text-sm font-semibold text-brand-900">✂️ Drag a box around the picture you want on the card.</p>
      <div ref={ref} className="relative mx-auto w-full max-w-md cursor-crosshair touch-none select-none overflow-hidden rounded-lg bg-white shadow ring-1 ring-slate-200" style={{ aspectRatio: `${page.width} / ${page.height}` }}
        onPointerDown={(e) => { e.preventDefault(); (e.currentTarget as Element).setPointerCapture(e.pointerId); const p = pt(e); setD({ x0: p.x, y0: p.y, ...p }); }}
        onPointerMove={(e) => { if (d) setD({ ...d, ...pt(e) }); }}
        onPointerUp={() => { if (box && box.w > 0.02 && box.h > 0.02) setSel(box); setD(null); }}>
        <img src={url} alt="Book page" draggable={false} className="absolute inset-0 size-full" />
        {box && <div className="pointer-events-none absolute rounded border-2 border-dashed border-brand-600 bg-brand-400/20" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />}
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-white">Cancel</button>
        <button type="button" disabled={!sel} onClick={() => sel && onPick({ x: +sel.x.toFixed(4), y: +sel.y.toFixed(4), w: +sel.w.toFixed(4), h: +sel.h.toFixed(4) })} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Use this picture</button>
      </div>
    </div>
  );
}
