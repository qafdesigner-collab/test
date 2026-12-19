'use client';
import { useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';

const CoverMaker = dynamic(() => import('@/components/cover-maker').then((m) => m.CoverMaker), { ssr: false });
const MAX_MB = 10;

/** The small copy of an uploaded cover (the server makes it once and keeps it). */
export const smallCover = (url: string, w = 320) => (url.startsWith('/api/covers/') ? `${url}${url.includes('?') ? '&' : '?'}w=${w}` : url);

/** The book's cover mockup when one was uploaded, otherwise a coloured cover with the title. */
export function BookCover({ url, color, title, className, label = true }: { url?: string | null; color?: string | null; title: string; className?: string; label?: boolean }) {
  const c = color || '#6366f1';
  // lists and shelves show covers at most ~150 px wide: a small copy (320 px, sharp on phone screens) is enough
  if (url) return <div className={cn('relative overflow-hidden bg-slate-100', className)}><img src={smallCover(url)} alt={`Cover of ${title}`} className="size-full object-cover" loading="lazy" decoding="async" draggable={false} /></div>;
  return (
    <div className={cn('relative flex items-end overflow-hidden p-3 text-white', className)} style={{ background: `linear-gradient(150deg, ${c}, ${c}bb 60%, ${c}88)` }} aria-label={`Cover of ${title}`} role="img">
      <span aria-hidden className="absolute -right-6 -top-6 size-24 rounded-full bg-white/15" /><span aria-hidden className="absolute -bottom-10 left-6 size-20 rounded-full bg-white/10" />
      {label && <span className="relative text-base font-bold leading-tight drop-shadow-sm">{title}</span>}
    </div>
  );
}

/** Publisher: upload or remove the cover mockup of a book package. */
export function CoverUpload({ packageId, url, color, title }: { packageId: string; url?: string | null; color?: string | null; title: string }) {
  const input = useRef<HTMLInputElement>(null); const [busy, setBusy] = useState(false); const qc = useQueryClient(); const toast = useToast();
  const done = (m: string) => { qc.invalidateQueries(); toast(m); };
  const [picked, setPicked] = useState<File | null>(null);
  const choose = (f?: File) => {
    if (!f) return;
    if (f.size > MAX_MB * 1048576) { toast(`The file is ${(f.size / 1048576).toFixed(1)} MB — a cover can be up to ${MAX_MB} MB`, 'err'); return; }
    if (!/^image\/(png|jpeg|webp)$/.test(f.type) && f.type !== 'application/pdf' && !/\.(pdf|png|jpe?g|webp)$/i.test(f.name)) { toast('Choose a photo (PNG, JPG, WebP) or a PDF', 'err'); return; }
    setPicked(f);
  };
  const upload = async (f: File) => {
    setBusy(true);
    const fd = new FormData(); fd.append('file', f);
    try { const r = await api.upload<{ size?: number }>(`/publishing/packages/${packageId}/cover`, fd); setPicked(null); done(`Cover uploaded${r?.size ? ` — ${Math.max(1, Math.round(r.size / 1024))} KB` : ''}`); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <div className="flex shrink-0 flex-col items-center gap-1.5">
      <button type="button" onClick={() => input.current?.click()} className="focus-ring group relative w-24 overflow-hidden rounded-lg shadow-md" title="Upload a cover: a photo (PNG, JPG, WebP) or a PDF, up to 10 MB — you can crop it">
        <BookCover url={url} color={color} title={title} className="aspect-[3/4] w-24 text-[10px]" label={!url} />
        <span className="absolute inset-0 grid place-items-center bg-black/45 text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100">{busy ? 'Uploading…' : <><ImagePlus className="mx-auto size-5" />{url ? 'Change' : 'Add cover'}</>}</span>
      </button>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,application/pdf,.pdf" hidden onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
      {picked && <CoverMaker file={picked} onCancel={() => setPicked(null)} onDone={upload} />}
      {url && <button type="button" className="flex items-center gap-1 text-xs text-slate-500 hover:text-red-600" onClick={async () => { await api.del(`/publishing/packages/${packageId}/cover`); done('Cover removed'); }}><Trash2 className="size-3" />Remove</button>}
    </div>
  );
}
