'use client';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { loadPdf } from '@/components/reader';
import { draw } from '@/components/page-picker';
import type { FileLink } from '@/lib/protected-pdf';
import { Button, Dialog, Input, Spinner, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';

/** How a page is called in the reader: intro pages (before book page 1) have no number. */
export function pageName(n: number, first = 1) {
  return n < first ? 'Intro' : String(n - first + 1);
}

function Thumb({ d, n, first, onPick }: { d: any; n: number; first: number; onPick: () => void }) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (cv.current) draw(d, n, cv.current, 110).catch(() => undefined); }, [d, n]);
  const on = n === first; const intro = n < first;
  return (
    <button type="button" onClick={onPick} aria-pressed={on} aria-label={`PDF page ${n}${on ? ' — book page 1' : ''}`}
      className={cn('relative rounded-xl border-2 bg-white p-1.5 text-center transition', on ? 'border-emerald-500 ring-4 ring-emerald-200' : intro ? 'border-slate-200 opacity-70 hover:opacity-100' : 'border-slate-200 hover:border-brand-400')}>
      <canvas ref={cv} className="mx-auto block min-h-[120px] w-[110px] rounded bg-slate-100" />
      <span className={cn('mt-1 block text-xs font-bold', on ? 'text-emerald-700' : intro ? 'text-slate-400' : 'text-slate-700')}>
        {on ? '✓ Page 1' : intro ? 'Intro' : `Page ${n - first + 1}`}</span>
      <span className="block text-[10px] text-slate-400">PDF page {n}</span>
    </button>
  );
}

/**
 * “Which PDF page is page 1 of the book?” The pages before it (cover, title page, contents…) are shown as intro pages
 * without a page number, so the page numbers in the reader match the printed book.
 */
export function FirstPagePicker({ componentId, value, pages, onClose, afterUpload }: { componentId: string; value: number; pages?: number | null; onClose: () => void; afterUpload?: boolean }) {
  const [doc, setDoc] = useState<any>(null); const [err, setErr] = useState<string | null>(null);
  const [first, setFirst] = useState(value || 1); const [show, setShow] = useState(16); const [busy, setBusy] = useState(false);
  const qc = useQueryClient(); const toast = useToast();
  useEffect(() => {
    let off = false; const get = () => api.get<FileLink>(`/reader/components/${componentId}/pdf`);
    get().then((l) => loadPdf(l, get)).then((d) => { if (!off) setDoc(d); }).catch((e) => !off && setErr(e?.message ?? 'The pages could not be opened'));
    return () => { off = true; };
  }, [componentId]);
  const total = doc?.numPages ?? pages ?? 0;
  const save = async () => {
    setBusy(true);
    try {
      await api.patch(`/publishing/components/${componentId}`, { firstPage: first });
      ['edition', 'package', 'reader'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast(first > 1 ? `Book page 1 is PDF page ${first} — the ${first - 1} page${first === 2 ? '' : 's'} before it show as intro` : 'Page numbers start at the first page'); onClose();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title="🔢 Which page is page 1 of the book?"
      description={afterUpload ? 'The PDF is uploaded. Tap the page where the book’s page numbering starts (page 1). The pages before it — cover, title page, contents — are shown as Intro, without a page number.'
        : 'Tap the page where the book’s page numbering starts (page 1). The pages before it are shown as Intro, without a page number.'}>
      <div className="space-y-3">
        {err ? <p className="text-red-600">{err}</p> : !doc ? <div className="grid h-40 place-items-center"><Spinner className="size-8" /></div> : <>
          <div className="grid max-h-[55vh] grid-cols-[repeat(auto-fill,minmax(126px,1fr))] gap-2 overflow-y-auto rounded-xl bg-slate-50 p-2">
            {Array.from({ length: Math.min(show, total) }, (_, i) => i + 1).map((n) => <Thumb key={n} d={doc} n={n} first={first} onPick={() => setFirst(n)} />)}
          </div>
          {show < total && <Button type="button" size="sm" variant="ghost" onClick={() => setShow((x) => x + 16)}>Show more pages…</Button>}
        </>}
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
          <span>Book page 1 is PDF page</span>
          <Input type="number" min={1} max={total || 5000} value={first} onChange={(e) => setFirst(Math.max(1, Math.min(total || 5000, Number(e.target.value) || 1)))} className="w-20 bg-white" aria-label="PDF page that is book page 1" />
          <span className="text-emerald-800">{first > 1 ? `· ${first - 1} intro page${first === 2 ? '' : 's'} before it` : '· no intro pages'}</span>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{afterUpload ? 'Skip' : 'Cancel'}</Button>
          <Button type="button" loading={busy} onClick={save}>Save</Button>
        </div>
      </div>
    </Dialog>
  );
}
