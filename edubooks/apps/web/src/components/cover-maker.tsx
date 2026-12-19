'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, Dialog, Input, Spinner, cn } from '@/components/ui';

/** Largest side of the saved cover, in pixels. Big enough for a sharp cover on any screen, small on disk. */
const COVER_MAX = 1200;
export const COVER_MAX_MB = 10;

type Box = { x: number; y: number; w: number; h: number }; // fractions of the picture (0–1)
type Shape = 'free' | 'book' | 'square';
const RATIO: Record<Exclude<Shape, 'free'>, number> = { book: 3 / 4, square: 1 };
type Drag = { kind: 'move' | 'nw' | 'ne' | 'sw' | 'se'; px: number; py: number; start: Box };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** The biggest box of the given shape, centred on the picture. */
function fit(shape: Shape, W: number, H: number): Box {
  if (shape === 'free') return { x: 0, y: 0, w: 1, h: 1 };
  const r = RATIO[shape]; // width / height in pixels
  let w = W, h = W / r; if (h > H) { h = H; w = H * r; }
  return { x: (1 - w / W) / 2, y: (1 - h / H) / 2, w: w / W, h: h / H };
}
const kb = (n: number) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/**
 * Make a book cover from a photo or a PDF: for a PDF choose the page first; then mark how much to keep (crop).
 * The result is resized to at most 1200 px and saved as a small JPEG before it is uploaded.
 */
export function CoverMaker({ file, onCancel, onDone }: { file: File; onCancel: () => void; onDone: (cover: File) => Promise<void> | void }) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const [doc, setDoc] = useState<any>(null); const [page, setPage] = useState(1);
  const [src, setSrc] = useState<{ url: string; W: number; H: number } | null>(null);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [shape, setShape] = useState<Shape>('free'); const [box, setBox] = useState<Box>({ x: 0, y: 0, w: 1, h: 1 });
  const frame = useRef<HTMLDivElement>(null); const drag = useRef<Drag | null>(null);

  // a photo: show it as it is; a PDF: open it and draw the chosen page
  useEffect(() => {
    let off = false;
    if (!isPdf) {
      const url = URL.createObjectURL(file); const im = new Image();
      im.onload = () => !off && setSrc({ url, W: im.naturalWidth, H: im.naturalHeight });
      im.onerror = () => !off && setErr('This picture could not be opened. Use a PNG, JPG or WebP photo, or a PDF.');
      im.src = url; return () => { off = true; URL.revokeObjectURL(url); };
    }
    (async () => {
      try { const { loadPdf } = await import('@/components/reader'); const d = await loadPdf(await file.arrayBuffer()); if (!off) setDoc(d); }
      catch (e: any) { if (!off) setErr(e?.message?.includes('assword') ? 'This PDF has a password. Use a PDF without a password.' : 'This PDF could not be opened.'); }
    })();
    return () => { off = true; };
  }, [file, isPdf]);
  useEffect(() => {
    if (!doc) return; let off = false; let url = '';
    (async () => {
      setSrc(null);
      const p = await doc.getPage(page); const base = p.getViewport({ scale: 1 });
      const vp = p.getViewport({ scale: Math.min(4, 1800 / Math.max(base.width, base.height)) });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await p.render({ canvasContext: g, viewport: vp }).promise;
      const b: Blob = await new Promise((ok) => c.toBlob((x) => ok(x!), 'image/png'));
      url = URL.createObjectURL(b); if (!off) setSrc({ url, W: c.width, H: c.height });
    })().catch(() => !off && setErr('This page could not be drawn.'));
    return () => { off = true; if (url) URL.revokeObjectURL(url); };
  }, [doc, page]);
  useEffect(() => { if (src) setBox(fit(shape, src.W, src.H)); }, [src, shape]);

  const onMove = useCallback((e: PointerEvent) => {
    const d = drag.current; const el = frame.current; if (!d || !el || !src) return;
    const r = el.getBoundingClientRect(); const dx = (e.clientX - d.px) / r.width; const dy = (e.clientY - d.py) / r.height; const s = d.start;
    const MIN = 0.05;
    if (d.kind === 'move') { setBox({ ...s, x: clamp(s.x + dx, 0, 1 - s.w), y: clamp(s.y + dy, 0, 1 - s.h) }); return; }
    const left = d.kind === 'nw' || d.kind === 'sw'; const top = d.kind === 'nw' || d.kind === 'ne';
    let x1 = s.x, y1 = s.y, x2 = s.x + s.w, y2 = s.y + s.h;
    if (left) x1 = clamp(x1 + dx, 0, x2 - MIN); else x2 = clamp(x2 + dx, x1 + MIN, 1);
    if (top) y1 = clamp(y1 + dy, 0, y2 - MIN); else y2 = clamp(y2 + dy, y1 + MIN, 1);
    if (shape !== 'free') {
      // keep the shape: the height follows the width, and both shrink when the box would leave the picture
      let w = x2 - x1; let h = (w * src.W) / RATIO[shape] / src.H;
      const room = top ? y2 : 1 - y1; if (h > room) { h = room; w = (h * src.H * RATIO[shape]) / src.W; }
      if (left) x1 = x2 - w; else x2 = x1 + w;
      if (top) y1 = y2 - h; else y2 = y1 + h;
    }
    setBox({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
  }, [shape, src]);
  useEffect(() => {
    const up = () => { drag.current = null; };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', up); };
  }, [onMove]);
  const start = (kind: Drag['kind']) => (e: React.PointerEvent) => { e.preventDefault(); e.stopPropagation(); drag.current = { kind, px: e.clientX, py: e.clientY, start: box }; };

  const save = async () => {
    if (!src) return; setBusy(true);
    try {
      const im = new Image(); im.src = src.url; await im.decode();
      const sx = box.x * src.W, sy = box.y * src.H, sw = box.w * src.W, sh = box.h * src.H;
      const k = Math.min(1, COVER_MAX / Math.max(sw, sh));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
      const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
      g.drawImage(im, sx, sy, sw, sh, 0, 0, c.width, c.height);
      const blob: Blob = await new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error('The cover could not be made'))), 'image/jpeg', 0.84));
      await onDone(new File([blob], 'cover.jpg', { type: 'image/jpeg' }));
    } catch (e: any) { setErr(e?.message ?? 'The cover could not be made'); } finally { setBusy(false); }
  };

  const pages = doc?.numPages ?? 0;
  const cropPx = src ? `${Math.round(box.w * src.W)} × ${Math.round(box.h * src.H)} px` : '';
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onCancel()} wide title={isPdf ? '📕 Cover from a PDF' : '🖼️ Crop the cover'}
      description={`${isPdf ? 'Choose the page that is the cover, then drag' : 'Drag'} the corners of the box to keep only the cover. It is saved as a small, sharp picture (${file.name}, ${kb(file.size)}).`}>
      <div className="space-y-3">
        {isPdf && doc && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-slate-700">Cover page:</span>
            <Button type="button" size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft className="size-4" /></Button>
            <Input type="number" min={1} max={pages} value={page} onChange={(e) => setPage(clamp(Number(e.target.value) || 1, 1, pages))} className="w-20" aria-label="PDF page for the cover" />
            <span className="text-slate-500">of {pages}</span>
            <Button type="button" size="sm" variant="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight className="size-4" /></Button>
          </div>)}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium text-slate-700">Shape:</span>
          <div role="radiogroup" aria-label="Cover shape" className="flex rounded-lg bg-slate-100 p-0.5">
            {([['free', 'Free'], ['book', '📘 Book 3:4'], ['square', '⬜ Square']] as const).map(([s, l]) => (
              <button key={s} type="button" role="radio" aria-checked={shape === s} onClick={() => setShape(s)}
                className={cn('rounded-md px-3 py-1 font-medium', shape === s ? 'bg-white shadow-sm' : 'text-slate-700')}>{l}</button>))}
          </div>
          <Button type="button" size="sm" variant="ghost" onClick={() => src && setBox(fit(shape, src.W, src.H))}>Whole picture</Button>
          <span className="ml-auto text-xs text-slate-500">{cropPx}</span>
        </div>
        <div className="grid min-h-[200px] place-items-center rounded-xl bg-slate-800 p-3">
          {err ? <p className="text-red-300">{err}</p> : !src ? <Spinner className="size-8 text-white" /> : (
            <div ref={frame} className="relative touch-none select-none" style={{ aspectRatio: `${src.W} / ${src.H}`, height: `min(44vh, ${(src.H / src.W) * 640}px)` }}>
              <img src={src.url} alt="" draggable={false} className="absolute inset-0 size-full" />
              {/* dark outside the box */}
              {[{ left: 0, top: 0, width: '100%', height: `${box.y * 100}%` }, { left: 0, top: `${(box.y + box.h) * 100}%`, width: '100%', bottom: 0 },
                { left: 0, top: `${box.y * 100}%`, width: `${box.x * 100}%`, height: `${box.h * 100}%` }, { left: `${(box.x + box.w) * 100}%`, right: 0, top: `${box.y * 100}%`, height: `${box.h * 100}%` }]
                .map((st, i) => <div key={i} aria-hidden className="pointer-events-none absolute bg-slate-900/60" style={st} />)}
              <div role="slider" aria-label="Cover area — drag to move" aria-valuetext={cropPx} tabIndex={0} onPointerDown={start('move')}
                className="absolute cursor-move border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,.4)]"
                style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}>
                <span aria-hidden className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">{Array.from({ length: 9 }, (_, i) => <span key={i} className="border border-white/25" />)}</span>
                {(['nw', 'ne', 'sw', 'se'] as const).map((c) => (
                  <span key={c} onPointerDown={start(c)} aria-hidden
                    className={cn('absolute size-5 rounded-full border-2 border-brand-600 bg-white shadow', c[0] === 'n' ? '-top-2.5' : '-bottom-2.5', c[1] === 'w' ? '-left-2.5' : '-right-2.5',
                      c === 'nw' || c === 'se' ? 'cursor-nwse-resize' : 'cursor-nesw-resize')} />))}
              </div>
            </div>)}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button type="button" loading={busy} disabled={!src} onClick={save}>Use as cover</Button>
        </div>
      </div>
    </Dialog>
  );
}
