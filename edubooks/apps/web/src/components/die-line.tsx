'use client';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { loadPdf } from '@/components/reader';
import type { FileLink } from '@/lib/protected-pdf';
import { Button, Dialog, Spinner, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';

/** The cutting outline of a dangler or card: a mask (white inside, see-through outside) and where it sits on the page (0–1). */
export type DieLine = { mask: string; x: number; y: number; w: number; h: number; mirrorBack?: boolean; name?: string };

type Drawn = { canvas: HTMLCanvasElement; ptsW?: number; ptsH?: number };

/** Draws the die-line file (PDF, SVG, PNG or JPG) on a white canvas. */
async function drawFile(file: File): Promise<Drawn> {
  if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) {
    const doc: any = await loadPdf(await file.arrayBuffer());
    const page = await doc.getPage(1); const base = page.getViewport({ scale: 1 });
    const scale = Math.min(4, 1600 / Math.max(base.width, base.height)); const vp = page.getViewport({ scale });
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return { canvas: c, ptsW: base.width, ptsH: base.height };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('This picture could not be opened')); i.src = url; });
    const w0 = img.naturalWidth || 1000, h0 = img.naturalHeight || 1000; const s = Math.min(4, 1600 / Math.max(w0, h0));
    const c = document.createElement('canvas'); c.width = Math.round(w0 * s); c.height = Math.round(h0 * s);
    const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
    return { canvas: c };
  } finally { URL.revokeObjectURL(url); }
}

/**
 * The shape inside the cut line: everything that can be reached from the edge of the file without crossing a line is
 * outside; the rest (the line and what it closes in) is the shape. Gives the mask and where the shape is in the file.
 */
function maskFromLines(c: HTMLCanvasElement) {
  const W = c.width, H = c.height; const d = c.getContext('2d')!.getImageData(0, 0, W, H).data;
  const line = (k: number) => { const i = k * 4; return Math.min(d[i], d[i + 1], d[i + 2]) < 215; };
  const out = new Uint8Array(W * H); const stack = new Int32Array(W * H); let top = 0;
  const push = (k: number) => { if (!out[k] && !line(k)) { out[k] = 1; stack[top++] = k; } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (top) { const k = stack[--top]; const x = k % W; if (x > 0) push(k - 1); if (x < W - 1) push(k + 1); if (k >= W) push(k - W); if (k < W * (H - 1)) push(k + W); }
  let x0 = W, y0 = H, x1 = -1, y1 = -1, inside = 0;
  for (let k = 0; k < W * H; k++) if (!out[k]) { inside++; const x = k % W, y = (k - x) / W; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0 || inside < W * H * 0.005) throw new Error('No cut line was found in this file. Use a file with the outline drawn as a line on white or see-through paper.');
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  // a lone line that is not closed gives almost nothing inside its box
  const full = document.createElement('canvas'); full.width = bw; full.height = bh;
  const fctx = full.getContext('2d')!; const img = fctx.createImageData(bw, bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const k = (y + y0) * W + x + x0; if (!out[k]) { const i = (y * bw + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = img.data[i + 3] = 255; } }
  fctx.putImageData(img, 0, 0);
  if (inside < bw * bh * 0.15) throw new Error('The cut line is not closed — the outline needs to go all the way round the shape.');
  const s = Math.min(1, 900 / Math.max(bw, bh)); const m = document.createElement('canvas'); m.width = Math.max(2, Math.round(bw * s)); m.height = Math.max(2, Math.round(bh * s));
  m.getContext('2d')!.drawImage(full, 0, 0, m.width, m.height);
  return { mask: m.toDataURL('image/png'), box: { x: x0 / W, y: y0 / H, w: bw / W, h: bh / H } };
}

/** Publisher tool: upload the die line, drag and size it onto the page, see the cut, save. */
export function DieLineDialog({ componentId, value, onClose, afterUpload }: { componentId: string; value?: DieLine | null; onClose: () => void; afterUpload?: boolean }) {
  const qc = useQueryClient(); const toast = useToast();
  const [doc, setDoc] = useState<any>(null); const [err, setErr] = useState<string | null>(null);
  const [pageNo, setPageNo] = useState(1); const [pageImg, setPageImg] = useState<string | null>(null); const [pageSize, setPageSize] = useState({ w: 595, h: 842 });
  const [dl, setDl] = useState<DieLine | null>(value ?? null); const [reading, setReading] = useState(false);
  const [preview, setPreview] = useState(false); const [lock, setLock] = useState(true); const [busy, setBusy] = useState(false);
  const stage = useRef<HTMLDivElement>(null); const file = useRef<HTMLInputElement>(null);
  const drag = useRef<{ mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'; sx: number; sy: number; start: DieLine } | null>(null);

  useEffect(() => {
    let off = false; const get = () => api.get<FileLink>(`/reader/components/${componentId}/pdf`);
    get().then((l) => loadPdf(l, get)).then((d) => { if (!off) setDoc(d); }).catch((e) => !off && setErr(e?.message ?? 'The pages could not be opened'));
    return () => { off = true; };
  }, [componentId]);
  useEffect(() => {
    if (!doc) return; let off = false;
    (async () => {
      const p = await doc.getPage(pageNo); const base = p.getViewport({ scale: 1 }); const vp = p.getViewport({ scale: 1100 / Math.max(base.width, base.height) });
      const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); await p.render({ canvasContext: ctx, viewport: vp }).promise;
      if (!off) { setPageImg(c.toDataURL('image/jpeg', 0.85)); setPageSize({ w: base.width, h: base.height }); }
    })().catch(() => undefined);
    return () => { off = true; };
  }, [doc, pageNo]);

  const pick = async (f: File) => {
    setReading(true); setErr(null);
    try {
      const drawn = await drawFile(f); const { mask, box } = maskFromLines(drawn.canvas);
      let place: DieLine;
      if (drawn.ptsW && drawn.ptsH) {
        // a die-line PDF is usually made on the same page as the artwork: put it where it is in that file
        const sx = drawn.ptsW / pageSize.w, sy = drawn.ptsH / pageSize.h;
        place = { mask, x: box.x * sx - (drawn.ptsW - pageSize.w) / 2 / pageSize.w, y: box.y * sy - (drawn.ptsH - pageSize.h) / 2 / pageSize.h, w: box.w * sx, h: box.h * sy };
      } else {
        // a picture: as big as fits in the middle of the page, keeping its shape
        const r = (box.w * drawn.canvas.width) / (box.h * drawn.canvas.height) / (pageSize.w / pageSize.h);
        const w = r > 1 ? 0.8 : 0.8 * r, h = r > 1 ? 0.8 / r : 0.8; place = { mask, x: (1 - w) / 2, y: (1 - h) / 2, w, h };
      }
      setDl({ ...place, mirrorBack: dl?.mirrorBack ?? true, name: f.name }); setPreview(false);
    } catch (e: any) { setErr(e.message ?? 'This file could not be read'); } finally { setReading(false); }
  };

  const down = (mode: 'move' | 'nw' | 'ne' | 'sw' | 'se') => (e: React.PointerEvent) => {
    if (!dl) return; e.preventDefault(); e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { mode, sx: e.clientX, sy: e.clientY, start: dl };
  };
  const move = (e: React.PointerEvent) => {
    const g = drag.current; const box = stage.current?.getBoundingClientRect(); if (!g || !box) return;
    const dx = (e.clientX - g.sx) / box.width, dy = (e.clientY - g.sy) / box.height; const s = g.start;
    if (g.mode === 'move') { setDl({ ...s, x: s.x + dx, y: s.y + dy }); return; }
    const left = g.mode === 'nw' || g.mode === 'sw', upper = g.mode === 'nw' || g.mode === 'ne';
    let w = Math.max(0.05, s.w + (left ? -dx : dx)); let h = Math.max(0.05, s.h + (upper ? -dy : dy));
    if (lock) { const k = Math.max(w / s.w, h / s.h); w = s.w * k; h = s.h * k; }
    setDl({ ...s, w, h, x: left ? s.x + s.w - w : s.x, y: upper ? s.y + s.h - h : s.y });
  };
  const up = () => { drag.current = null; };
  const nudge = (k: string, n: number) => dl && setDl({ ...dl, [k]: (dl as any)[k] + n });

  const save = async (next: DieLine | null) => {
    setBusy(true);
    try {
      await api.patch(`/publishing/components/${componentId}`, { dieLine: next ? { ...next, x: +next.x.toFixed(4), y: +next.y.toFixed(4), w: +next.w.toFixed(4), h: +next.h.toFixed(4) } : null });
      ['edition', 'package', 'reader'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast(next ? 'Die line saved — the cards are cut on this line' : 'Die line removed'); onClose();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  const ratio = pageSize.w / pageSize.h; const H = 430;
  const maskCss = (m: string): React.CSSProperties => ({ WebkitMaskImage: `url(${m})`, maskImage: `url(${m})`, WebkitMaskSize: '100% 100%', maskSize: '100% 100%', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat' } as React.CSSProperties);
  const pct = (v: number) => `${v * 100}%`;
  const handle = 'absolute size-4 rounded-full border-2 border-white bg-fuchsia-600 shadow';

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title="✂️ Die line — the shape of the dangler"
      description={afterUpload ? 'The PDF is uploaded. Now add the die line (the cutting outline) so each dangler is cut exactly to its shape.'
        : 'Upload the die line (the cutting outline) — PDF, SVG, PNG or JPG. Drag it onto the shape and pull the corners until it sits on the cut line.'}>
      <div className="grid gap-4 md:grid-cols-[1fr_15rem]">
        <div className="grid place-items-center rounded-xl bg-[repeating-conic-gradient(#e2e8f0_0_25%,#f8fafc_0_50%)] bg-[length:18px_18px] p-3">
          {err && !doc ? <p className="text-red-600">{err}</p> : !pageImg ? <div className="grid place-items-center" style={{ height: H }}><Spinner className="size-8" /></div> : (
            <div ref={stage} className="relative touch-none select-none" style={{ height: H, width: H * ratio, maxWidth: '100%' }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
              {preview && dl ? <>
                {/* the cut: the page shows only inside the die line */}
                <div className="absolute" style={{ left: pct(dl.x), top: pct(dl.y), width: pct(dl.w), height: pct(dl.h), filter: 'drop-shadow(0 8px 10px rgba(15,23,42,.35))' }}>
                  <div className="size-full" style={{ ...maskCss(dl.mask), backgroundImage: `url(${pageImg})`, backgroundSize: `${100 / dl.w}% ${100 / dl.h}%`, backgroundPosition: `${dl.w === 1 ? 0 : (dl.x / (1 - dl.w)) * 100}% ${dl.h === 1 ? 0 : (dl.y / (1 - dl.h)) * 100}%` }} />
                </div>
              </> : <>
                <img src={pageImg} alt={`Page ${pageNo}`} draggable={false} className="pointer-events-none absolute inset-0 size-full shadow ring-1 ring-slate-300" />
                {dl && (
                  <div role="button" tabIndex={0} aria-label="Die line: drag to move, arrow keys to nudge" onPointerDown={down('move')}
                    onKeyDown={(e) => { const s = e.shiftKey ? 0.01 : 0.002; if (e.key === 'ArrowLeft') nudge('x', -s); else if (e.key === 'ArrowRight') nudge('x', s); else if (e.key === 'ArrowUp') nudge('y', -s); else if (e.key === 'ArrowDown') nudge('y', s); else return; e.preventDefault(); }}
                    className="absolute cursor-move outline-dashed outline-1 outline-fuchsia-500 focus:outline-2" style={{ left: pct(dl.x), top: pct(dl.y), width: pct(dl.w), height: pct(dl.h) }}>
                    <div className="size-full bg-fuchsia-500/35" style={maskCss(dl.mask)} />
                    {(['nw', 'ne', 'sw', 'se'] as const).map((k) => <span key={k} onPointerDown={down(k)} aria-hidden
                      className={cn(handle, k[0] === 'n' ? '-top-2' : '-bottom-2', k[1] === 'w' ? '-left-2' : '-right-2', k === 'nw' || k === 'se' ? 'cursor-nwse-resize' : 'cursor-nesw-resize')} />)}
                  </div>)}
              </>}
            </div>)}
        </div>
        <div className="space-y-3 text-sm">
          <input ref={file} type="file" hidden accept="application/pdf,.pdf,image/svg+xml,.svg,image/png,image/jpeg" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f); }} />
          <Button className="w-full" variant={dl ? 'secondary' : 'primary'} loading={reading} onClick={() => file.current?.click()}>✂️ {dl ? 'Choose another die line' : 'Upload the die line'}</Button>
          {dl?.name && <p className="truncate text-xs text-slate-500" title={dl.name}>{dl.name}</p>}
          {err && doc && <p className="rounded-lg bg-red-50 p-2 text-red-700">{err}</p>}
          {doc && <label className="flex items-center gap-2">Show page
            <select value={pageNo} onChange={(e) => setPageNo(Number(e.target.value))} className="h-8 rounded-lg border border-slate-300 bg-white px-2">
              {Array.from({ length: Math.min(doc.numPages, 60) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>}
          {dl && <>
            <div role="radiogroup" aria-label="View" className="flex rounded-lg bg-slate-100 p-0.5">
              {([[false, '📐 Place it'], [true, '👁 See the cut']] as const).map(([v, l]) => <button key={l} type="button" role="radio" aria-checked={preview === v} onClick={() => setPreview(v)}
                className={cn('flex-1 rounded-md px-2 py-1.5 font-medium', preview === v ? 'bg-white text-slate-900 shadow' : 'text-slate-600')}>{l}</button>)}
            </div>
            <label className="flex items-center gap-2"><input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} /> Keep its proportions</label>
            <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={dl.mirrorBack ?? true} onChange={(e) => setDl({ ...dl, mirrorBack: e.target.checked })} />
              <span>Back pages (2, 4, 6…) use the die line turned over</span></label>
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="ghost" onClick={() => setDl({ ...dl, x: (1 - dl.w) / 2 })}>↔ Centre</Button>
              <Button size="sm" variant="ghost" onClick={() => setDl({ ...dl, y: (1 - dl.h) / 2 })}>↕ Middle</Button>
            </div>
            <p className="text-xs text-slate-500">Tip: click the die line and use the arrow keys to move it a little (Shift for bigger steps).</p>
          </>}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        {value && <Button variant="ghost" className="mr-auto text-red-600" disabled={busy} onClick={() => save(null)}>Remove the die line</Button>}
        <Button variant="ghost" onClick={onClose}>{afterUpload && !dl ? 'Skip — no die line' : 'Cancel'}</Button>
        <Button disabled={!dl} loading={busy} onClick={() => dl && save(dl)}>Save the die line</Button>
      </div>
    </Dialog>
  );
}
