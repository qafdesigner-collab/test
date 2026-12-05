'use client';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowLeftRight, ArrowUp, ExternalLink, GripVertical, ImagePlus, Monitor, RotateCcw, Smartphone, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useBranding } from '@/lib/branding';
import { Button, Card, Confirm, ErrorBox, Field, Input, Select, Textarea, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { LoginLayout } from '@/components/login-layout';
import { BLOCKS, Bg, Block, BlockType, DEFAULT_DESIGN, LoginDesign, Zone, blockLabel, deriveMobile, uid, videoUrl } from '@/lib/login-design';
import { uploadBig } from '@/lib/big-upload';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const LAYOUTS: { id: LoginDesign['layout']; label: string; pic: React.ReactNode }[] = [
  { id: 'split-left', label: 'Picture left', pic: <><span className="w-1/2 bg-brand-600" /><span className="grid flex-1 place-items-center"><span className="h-6 w-8 rounded bg-slate-300" /></span></> },
  { id: 'split-right', label: 'Picture right', pic: <><span className="grid flex-1 place-items-center"><span className="h-6 w-8 rounded bg-slate-300" /></span><span className="w-1/2 bg-brand-600" /></> },
  { id: 'center', label: 'Card in the middle', pic: <span className="grid flex-1 place-items-center bg-brand-100"><span className="h-8 w-10 rounded bg-white shadow" /></span> },
  { id: 'full', label: 'Full picture', pic: <span className="flex flex-1 items-center justify-end bg-gradient-to-br from-brand-700 to-brand-500 pe-2"><span className="h-8 w-8 rounded bg-white/80" /></span> },
];

/** A drag in progress: a new block from the parts list, or a block that is being moved. */
type Drag = { kind: 'new'; type: BlockType } | { kind: 'move'; id: string };
type Drop = { zone: Zone; index: number } | null;

/** Super admin → Branding → Login page: design the sign-in page by drag and drop, with a live preview. */
export default function LoginDesigner() {
  const brand = useBranding(); const qc = useQueryClient(); const toast = useToast();
  const [d, setD] = useState<LoginDesign>(() => clone(brand.loginDesign ?? DEFAULT_DESIGN));
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(brand.loginDesign ?? DEFAULT_DESIGN));
  const loaded = useRef(!!brand.loginDesign);
  useEffect(() => { if (!loaded.current && brand.loginDesign) { loaded.current = true; setD(clone(brand.loginDesign)); setSavedJson(JSON.stringify(brand.loginDesign)); } }, [brand.loginDesign]);
  const [sel, setSel] = useState<string | null>(null); const [device, setDevice] = useState<'desktop' | 'phone'>('desktop');
  const [tab, setTab] = useState<'parts' | 'page'>('parts');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null); const [reset, setReset] = useState(false);
  const drag = useRef<Drag | null>(null); const [drop, setDrop] = useState<Drop>(null);
  const dirty = JSON.stringify(d) !== savedJson;
  useEffect(() => { const f = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); }; window.addEventListener('beforeunload', f); return () => window.removeEventListener('beforeunload', f); }, [dirty]);

  const update = (fn: (x: LoginDesign) => void) => setD((x) => { const y = clone(x); fn(y); return y; });
  // The phone has its own design (one panel, one column); the switch above the preview chooses which one is edited.
  const phone = device === 'phone';
  const holder = (x: LoginDesign): { blocks: Block[] } => (phone ? x.mobile! : x);
  const cur = phone ? d.mobile?.blocks ?? [] : d.blocks;
  useEffect(() => { if (phone && !d.mobile) update((x) => { x.mobile = deriveMobile(x); }); setSel(null); }, [phone]); // eslint-disable-line react-hooks/exhaustive-deps
  const selBlock = cur.find((b) => b.id === sel) ?? null;
  const setProps = (patch: Record<string, any>) => sel && update((x) => { const b = holder(x).blocks.find((q) => q.id === sel); if (b) b.props = { ...b.props, ...patch }; });

  /** Puts a block at a place in a zone (the order inside the zone is the order in the list). */
  const place = (x: { blocks: Block[] }, b: Block, zone: Zone, index: number) => {
    b.zone = b.type === 'form' || phone ? 'main' : zone;
    const inZone = x.blocks.filter((q) => q.zone === b.zone && q.id !== b.id);
    const before = inZone[index];
    x.blocks = x.blocks.filter((q) => q.id !== b.id);
    const at = before ? x.blocks.indexOf(before) : (() => { const last = inZone[inZone.length - 1]; return last ? x.blocks.indexOf(last) + 1 : x.blocks.length; })();
    x.blocks.splice(at, 0, b);
  };
  const doDrop = (zone: Zone, index: number) => {
    const g = drag.current; drag.current = null; setDrop(null); if (!g) return;
    if (g.kind === 'new') { if (g.type === 'form') return; const b: Block = { id: uid(), type: g.type, zone, props: BLOCKS[g.type].make() }; update((x) => place(holder(x), b, zone, index)); setSel(b.id); }
    else update((x) => { const h = holder(x); const b = h.blocks.find((q) => q.id === g.id); if (b) place(h, b, zone, index); });
  };
  const addBlock = (type: Exclude<BlockType, 'form'>) => { const b: Block = { id: uid(), type, zone: 'main', props: BLOCKS[type].make() }; update((x) => place(holder(x), b, phone || d.layout === 'center' ? 'main' : 'side', phone ? 0 : 999)); setSel(b.id); };
  const move = (dir: -1 | 1) => sel && update((x) => { const h = holder(x); const b = h.blocks.find((q) => q.id === sel)!; const z = h.blocks.filter((q) => q.zone === b.zone); const i = z.indexOf(b); if (i + dir < 0 || i + dir >= z.length) return; place(h, b, b.zone, dir > 0 ? i + 1 : i - 1); });
  const swapZone = () => sel && !phone && update((x) => { const b = x.blocks.find((q) => q.id === sel)!; if (b.type !== 'form') place(x, b, b.zone === 'side' ? 'main' : 'side', 999); });
  const remove = () => { if (!selBlock || selBlock.type === 'form') return; update((x) => { const h = holder(x); h.blocks = h.blocks.filter((q) => q.id !== sel); }); setSel(null); };

  const save = async () => {
    setBusy(true); setErr(null);
    try { const nb = await api.put<any>('/branding/login-design', { design: d }); qc.setQueryData(['branding'], nb); setD(clone(nb.loginDesign)); setSavedJson(JSON.stringify(nb.loginDesign)); toast('Sign-in page saved — it is live now'); }
    catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const resetAll = async () => {
    setBusy(true); setErr(null);
    try { const nb = await api.put<any>('/branding/login-design', { design: null }); qc.setQueryData(['branding'], nb); setD(clone(DEFAULT_DESIGN)); setSavedJson(JSON.stringify(DEFAULT_DESIGN)); setSel(null); toast('Back to the standard sign-in page'); }
    catch (e) { setErr(e); } finally { setBusy(false); setReset(false); }
  };

  // ---- the editor hooks: blocks are draggable and selectable, zones accept drops (with a line where it lands)
  const zoneRefs = useRef<Record<Zone, HTMLDivElement | null>>({ side: null, main: null });
  const indexAt = (zone: Zone, y: number) => {
    const el = zoneRefs.current[zone]; if (!el) return 0;
    const kids = [...el.querySelectorAll<HTMLElement>(':scope > * > [data-block]')];
    const i = kids.findIndex((k) => { const r = k.getBoundingClientRect(); return y < r.top + r.height / 2; });
    return i < 0 ? kids.length : i;
  };
  const line = <div className="pointer-events-none my-1 h-1 w-full rounded-full bg-fuchsia-500 shadow-[0_0_0_3px_rgba(217,70,239,.25)]" />;
  const editor = {
    zone: (zone: Zone) => ({
      props: {
        ref: (el: HTMLDivElement | null) => { zoneRefs.current[zone] = el; },
        onDragOver: (e: React.DragEvent) => { if (!drag.current) return; e.preventDefault(); /* must match what the drag allows, or the browser refuses the drop */ e.dataTransfer.dropEffect = drag.current.kind === 'new' ? 'copy' : 'move'; const index = indexAt(zone, e.clientY); setDrop((p) => (p?.zone === zone && p.index === index ? p : { zone, index })); },
        onDrop: (e: React.DragEvent) => { e.preventDefault(); doDrop(zone, indexAt(zone, e.clientY)); },
        className: cn('min-h-24 rounded-xl outline-2 outline-offset-4 transition-[outline-color]', drop?.zone === zone ? 'outline-dashed outline-fuchsia-400' : 'outline-transparent'),
      } as any,
      extra: drop?.zone === zone && drop.index >= cur.filter((b) => b.zone === zone).length ? line : null,
      empty: <div className="grid min-h-24 w-full place-items-center rounded-xl border-2 border-dashed border-current/30 p-4 text-center text-sm opacity-70">Drag parts here</div>,
    }),
    block: (b: Block, node: React.ReactNode) => {
      const i = cur.filter((q) => q.zone === b.zone).indexOf(b);
      return (
        <div data-block={b.id} className="relative w-full">
          {drop?.zone === b.zone && drop.index === i && line}
          <div draggable onDragStart={(e) => { drag.current = { kind: 'move', id: b.id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', b.id); }} onDragEnd={() => { drag.current = null; setDrop(null); }}
            onClickCapture={(e) => { e.preventDefault(); e.stopPropagation(); setSel(b.id); }}
            className={cn('group relative cursor-grab rounded-lg outline outline-2 outline-offset-4 active:cursor-grabbing', sel === b.id ? 'outline-fuchsia-500' : 'outline-transparent hover:outline-fuchsia-300')}>
            <div className={cn(b.type === 'form' && 'pointer-events-none select-none')}>{node}</div>
            <span className={cn('absolute -top-3 start-0 flex items-center gap-1 rounded-full bg-fuchsia-600 px-2 py-0.5 text-[11px] font-semibold text-white shadow', sel === b.id ? 'flex' : 'hidden group-hover:flex')}><GripVertical className="size-3" />{blockLabel(b.type)}</span>
          </div>
        </div>);
    },
  };

  // ---- the preview, drawn at the real size and scaled to fit
  const frame = useRef<HTMLDivElement>(null); const [scale, setScale] = useState(1);
  const W = device === 'desktop' ? 1280 : 390; const Hh = device === 'desktop' ? 800 : 780;
  useLayoutEffect(() => { const el = frame.current; if (!el) return; const f = () => setScale(Math.min(1, (el.clientWidth - 8) / W)); const ro = new ResizeObserver(f); ro.observe(el); f(); return () => ro.disconnect(); }, [W]);
  const fakeForm = useMemo(() => (
    <div className="space-y-4">
      <div className="mb-2 flex items-center gap-3"><span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-600 text-2xl text-white shadow">🏫</span>
        <div><h2 className="text-3xl font-bold text-slate-900">School login</h2><p className="mt-0.5 text-sm text-slate-500">Students, parents, teachers and school admins</p></div></div>
      {['School code', 'Login ID or email', 'Password'].map((l) => <div key={l}><div className="mb-1.5 text-sm font-medium text-slate-700">{l}</div><div className="h-10 rounded-lg border border-slate-300 bg-white" /></div>)}
      <div className="grid h-10 place-items-center rounded-lg bg-brand-600 font-medium text-white">Sign in</div>
    </div>), []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/branding" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"><ArrowLeft className="size-4" />Branding</Link>
        <h1 className="text-2xl font-bold text-slate-900">Login page designer</h1>
        <div className="flex-1" />
        <div className="flex rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label="Preview size">
          {([['desktop', Monitor, 'Computer & tablet'], ['phone', Smartphone, 'Phone']] as const).map(([k, I, l]) => <button key={k} role="radio" aria-checked={device === k} onClick={() => setDevice(k)} className={cn('flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium', device === k ? 'bg-white text-slate-900 shadow' : 'text-slate-600')}><I className="size-4" />{l}</button>)}
        </div>
        <a href="/login" target="_blank" rel="noopener" className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"><ExternalLink className="size-4" />Open the sign-in page</a>
        <Button variant="ghost" onClick={() => setReset(true)}><RotateCcw className="size-4" />Standard design</Button>
        <Button onClick={save} loading={busy} disabled={!dirty}>{dirty ? 'Save and publish' : 'Saved'}</Button>
      </div>
      {err ? <ErrorBox error={err} /> : null}
      <div className="grid gap-4 xl:grid-cols-[17rem_minmax(0,1fr)_19rem]">
        {/* left: parts to drag in, and the page settings */}
        <Card className="space-y-4 self-start p-4">
          <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-0.5 text-sm font-medium">
            {(['parts', 'page'] as const).map((k) => <button key={k} onClick={() => setTab(k)} className={cn('rounded-md py-1.5', tab === k ? 'bg-white shadow' : 'text-slate-600')}>{k === 'parts' ? 'Parts' : 'Page'}</button>)}
          </div>
          {tab === 'parts' ? (<>
            <p className="text-xs text-slate-500">Drag a part onto the page (or click to add it). Drag parts on the page to move them; click one to change it.</p>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(BLOCKS) as Exclude<BlockType, 'form'>[]).map((k) => (
                <button key={k} draggable onDragStart={(e) => { drag.current = { kind: 'new', type: k }; e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', k); }} onDragEnd={() => { drag.current = null; setDrop(null); }} onClick={() => addBlock(k)}
                  className="flex cursor-grab flex-col items-center gap-1 rounded-xl border border-slate-200 bg-white p-2.5 text-center text-xs font-medium text-slate-700 hover:border-fuchsia-300 hover:bg-fuchsia-50 active:cursor-grabbing">
                  <span className="text-xl">{BLOCKS[k].icon}</span>{BLOCKS[k].label}</button>))}
            </div>
          </>) : phone ? (d.mobile ? <PhoneSettings d={d} update={update} /> : null) : <PageSettings d={d} update={update} />}
        </Card>

        {/* middle: the live preview */}
        <Card className="overflow-hidden p-0">
          <div ref={frame} className="flex justify-center bg-slate-200/70 p-1" style={{ height: Hh * scale + 8 }}>
            <div style={{ width: W, height: Hh, transform: `scale(${scale})`, transformOrigin: 'top center' }} className={cn('shrink-0 overflow-y-auto bg-white shadow-lg', device === 'phone' && 'rounded-[2rem] ring-8 ring-slate-800')}>
              <LoginLayout design={d} narrow={device === 'phone'} preview editor={editor} form={fakeForm}
                corner={<span className="absolute end-4 top-4 z-10 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-700">العربية</span>} />
            </div>
          </div>
        </Card>

        {/* right: the selected part's settings */}
        <Card className="space-y-4 self-start p-4">
          {!selBlock ? <p className="text-sm text-slate-500">Click a part on the page to change it. The sign-in form always stays; everything else can be moved, changed or removed.</p> : (<>
            <div className="flex items-center gap-2"><span className="text-lg">{selBlock.type === 'form' ? '🔐' : BLOCKS[selBlock.type].icon}</span><b className="flex-1">{blockLabel(selBlock.type)}</b>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{phone ? 'Phone' : selBlock.zone === 'side' ? (d.layout === 'center' ? 'Above the card' : 'Side panel') : 'Form column'}</span></div>
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="secondary" onClick={() => move(-1)} aria-label="Move up"><ArrowUp className="size-4" /></Button>
              <Button size="sm" variant="secondary" onClick={() => move(1)} aria-label="Move down"><ArrowDown className="size-4" /></Button>
              {selBlock.type !== 'form' && !phone && <Button size="sm" variant="secondary" onClick={swapZone}><ArrowLeftRight className="size-4" />{selBlock.zone === 'side' ? 'To the form column' : d.layout === 'center' ? 'Above the card' : 'To the side panel'}</Button>}
              {selBlock.type !== 'form' && <Button size="sm" variant="ghost" onClick={remove}><Trash2 className="size-4 text-rose-600" />Remove</Button>}
            </div>
            <BlockSettings b={selBlock} set={setProps} />
          </>)}
        </Card>
      </div>
      <Confirm open={reset} onOpenChange={setReset} title="Back to the standard sign-in page?" body="Your design is removed and the sign-in page looks as it did before." confirmLabel="Use the standard design" onConfirm={resetAll} loading={busy} />
    </div>
  );
}

/** Upload a picture for the sign-in page; returns its id. */
function PictureButton({ value, onChange, label = 'Upload a picture' }: { value?: string; onChange: (id: string | undefined) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null); const [busy, setBusy] = useState(false); const toast = useToast();
  const up = async (f?: File) => { if (!f) return; setBusy(true); try { const fd = new FormData(); fd.append('file', f); const r = await api.upload<{ id: string }>('/branding/login-image', fd); onChange(r.id); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); } };
  return (
    <div className="flex items-center gap-2">
      {value && <img src={`/api/branding/login-image/${value}`} alt="" className="h-12 w-16 rounded-md object-cover ring-1 ring-slate-200" />}
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void up(e.target.files?.[0]); e.target.value = ''; }} />
      <Button size="sm" variant="secondary" loading={busy} onClick={() => ref.current?.click()}><ImagePlus className="size-4" />{value ? 'Change' : label}</Button>
      {value && <Button size="sm" variant="ghost" onClick={() => onChange(undefined)}>Remove</Button>}
    </div>);
}

/** Upload a video for the sign-in page (sent in 8 MB pieces, so big files and slow connections work); returns its id. */
function VideoButton({ value, onChange }: { value?: string; onChange: (id: string | undefined) => void }) {
  const ref = useRef<HTMLInputElement>(null); const [pct, setPct] = useState<number | null>(null); const toast = useToast();
  const up = async (f?: File) => {
    if (!f) return;
    if (f.size > 150 * 1048576) { toast('The video is too big (at most 150 MB). A short clip of 10–30 seconds works best.', 'err'); return; }
    setPct(0);
    try {
      const uploadId = await uploadBig(f, (p) => setPct(p.pct));
      const r = await api.post<{ id: string; compressing: boolean }>('/branding/login-video-from-upload', { uploadId });
      onChange(r.id); if (r.compressing) toast('Video uploaded — it is also being made smaller for the web in the background');
    } catch (e: any) { toast(e.message, 'err'); } finally { setPct(null); }
  };
  return (
    <div className="space-y-2">
      {value && <video src={videoUrl(value)} muted loop autoPlay playsInline className="h-24 w-full rounded-md bg-black object-cover ring-1 ring-slate-200" />}
      <div className="flex items-center gap-2">
        <input ref={ref} type="file" accept="video/mp4,video/webm" hidden onChange={(e) => { void up(e.target.files?.[0]); e.target.value = ''; }} />
        <Button size="sm" variant="secondary" loading={pct !== null} onClick={() => ref.current?.click()}>🎬 {pct !== null ? `Uploading ${pct}%` : value ? 'Change video' : 'Upload a video'}</Button>
        {value && <Button size="sm" variant="ghost" onClick={() => onChange(undefined)}>Remove</Button>}
      </div>
      <p className="text-xs text-slate-500">MP4 or WebM, up to 150 MB. A short, silent clip (10–30 seconds) loads fastest.</p>
    </div>);
}

function Align({ v, set }: { v?: string; set: (a: string) => void }) {
  return (
    <Field label="Alignment"><div className="flex rounded-lg bg-slate-100 p-0.5 text-sm">{(['left', 'center', 'right'] as const).map((a) => <button key={a} onClick={() => set(a)} className={cn('flex-1 rounded-md py-1 capitalize', (v ?? 'left') === a ? 'bg-white shadow' : 'text-slate-600')}>{a}</button>)}</div></Field>);
}
function ColorPick({ label, v, set, clear = 'Automatic' }: { label: string; v?: string; set: (c: string | undefined) => void; clear?: string }) {
  return (
    <Field label={label}><div className="flex items-center gap-2"><Input type="color" className="h-9 w-14 p-1" value={v ?? '#000000'} onChange={(e) => set(e.target.value)} />
      {v ? <button className="text-xs text-slate-600 underline" onClick={() => set(undefined)}>{clear}</button> : <span className="text-xs text-slate-500">{clear}</span>}</div></Field>);
}

function BlockSettings({ b, set }: { b: Block; set: (p: Record<string, any>) => void }) {
  const p = b.props;
  switch (b.type) {
    case 'form': return <p className="text-sm text-slate-600">The school login (school code, login ID, password) with the small staff key. Move it up or down, or choose the card style in <b>Page</b>.</p>;
    case 'heading': case 'text': return (<>
      <Field label={b.type === 'heading' ? 'Heading' : 'Text'} hint="{name} and {tagline} are replaced by your name and tagline">{b.type === 'heading' ? <Input maxLength={200} value={p.text ?? ''} onChange={(e) => set({ text: e.target.value })} /> : <Textarea rows={4} maxLength={600} value={p.text ?? ''} onChange={(e) => set({ text: e.target.value })} />}</Field>
      <Field label="Size"><Select value={p.size} onChange={(e) => set({ size: e.target.value })}>{(b.type === 'heading' ? [['md', 'Medium'], ['lg', 'Large'], ['xl', 'Very large'], ['2xl', 'Huge']] : [['sm', 'Small'], ['md', 'Normal'], ['lg', 'Large']]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
      <Align v={p.align} set={(align) => set({ align })} /><ColorPick label="Colour" v={p.color} set={(color) => set({ color })} /></>);
    case 'logo': return (<>
      <p className="text-xs text-slate-500">Shows the logo and name from Branding.</p>
      <Field label="Size"><Select value={p.size} onChange={(e) => set({ size: e.target.value })}><option value="sm">Small</option><option value="md">Medium</option><option value="lg">Large</option></Select></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.showName !== false} onChange={(e) => set({ showName: e.target.checked })} />Show the name next to the logo</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.plate !== false} onChange={(e) => set({ plate: e.target.checked })} />White plate behind the logo</label>
      <Align v={p.align} set={(align) => set({ align })} /><ColorPick label="Name colour" v={p.color} set={(color) => set({ color })} /></>);
    case 'image': return (<>
      <PictureButton value={p.image} onChange={(image) => set({ image })} />
      <Field label={`Height: ${p.height}px`}><input type="range" min={60} max={600} value={p.height ?? 220} onChange={(e) => set({ height: Number(e.target.value) })} className="w-full accent-fuchsia-600" /></Field>
      <Field label="Fit"><Select value={p.fit} onChange={(e) => set({ fit: e.target.value })}><option value="cover">Fill the space (may cut the edges)</option><option value="contain">Show the whole picture</option></Select></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.rounded !== false} onChange={(e) => set({ rounded: e.target.checked })} />Rounded corners and shadow</label>
      <Field label="Description (for screen readers)"><Input maxLength={120} value={p.alt ?? ''} onChange={(e) => set({ alt: e.target.value })} /></Field></>);
    case 'video': return (<>
      <VideoButton value={p.video} onChange={(video) => set({ video, ...(video ? { url: undefined } : {}) })} />
      {!p.video && <Field label="Or a YouTube / Vimeo link"><Input placeholder="https://www.youtube.com/watch?v=…" value={p.url ?? ''} onChange={(e) => set({ url: e.target.value })} /></Field>}
      <Field label={`Height: ${p.height}px`}><input type="range" min={80} max={600} value={p.height ?? 240} onChange={(e) => set({ height: Number(e.target.value) })} className="w-full accent-fuchsia-600" /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.autoplay !== false} onChange={(e) => set({ autoplay: e.target.checked })} />Play by itself (without sound)</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!p.controls} onChange={(e) => set({ controls: e.target.checked })} />Show play / sound buttons</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.loop !== false} onChange={(e) => set({ loop: e.target.checked })} />Play again and again (off: stops on its last picture)</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.rounded !== false} onChange={(e) => set({ rounded: e.target.checked })} />Rounded corners and shadow</label>
      <Align v={p.align} set={(align) => set({ align })} /></>);
    case 'highlights': return (<>
      <Field label="Points (one per line)"><Textarea rows={5} value={(p.items ?? []).join('\n')} onChange={(e) => set({ items: e.target.value.split('\n').slice(0, 6) })} /></Field>
      <Field label="Bullet"><Select value={p.icon} onChange={(e) => set({ icon: e.target.value })}>{['✓', '✅', '⭐', '📚', '🏫', '•', '➜'].map((x) => <option key={x} value={x}>{x}</option>)}</Select></Field>
      <Align v={p.align} set={(align) => set({ align })} /><ColorPick label="Colour" v={p.color} set={(color) => set({ color })} /></>);
    case 'button': return (<>
      <Field label="Button text"><Input maxLength={60} value={p.label ?? ''} onChange={(e) => set({ label: e.target.value })} /></Field>
      <Field label="Link" hint="https://… or a page of this site such as /register"><Input value={p.url ?? ''} onChange={(e) => set({ url: e.target.value })} /></Field>
      <Field label="Style"><Select value={p.style} onChange={(e) => set({ style: e.target.value })}><option value="solid">Filled</option><option value="outline">Outline</option><option value="light">White</option></Select></Field>
      <Align v={p.align} set={(align) => set({ align })} /></>);
    case 'spacer': return <Field label={`Height: ${p.height}px`}><input type="range" min={4} max={200} value={p.height ?? 24} onChange={(e) => set({ height: Number(e.target.value) })} className="w-full accent-fuchsia-600" /></Field>;
    case 'contact': return (<><p className="text-sm text-slate-600">Phone, email, website and documents from <b>Company &amp; Currency</b>.</p><Align v={p.align} set={(align) => set({ align })} /></>);
    case 'install': return (<><p className="text-sm text-slate-600">The “Install app” button.</p><Align v={p.align} set={(align) => set({ align })} /></>);
    case 'register': return <p className="text-sm text-slate-600">“New school? Register your school” — it shows only while school registration is open.</p>;
    default: return null;
  }
}

function BgSettings({ label, bg, set, allowWhite }: { label: string; bg: Bg; set: (b: Bg) => void; allowWhite?: boolean }) {
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 p-3">
      <div className="text-sm font-semibold text-slate-800">{label}</div>
      <Select value={bg.type} onChange={(e) => set({ ...bg, type: e.target.value as Bg['type'] })}>
        <option value="brand">Brand colour</option>{allowWhite && <option value="white">White</option>}<option value="color">One colour</option><option value="gradient">Two colours</option><option value="image">Picture</option><option value="video">Video (moving background)</option>
      </Select>
      {(bg.type === 'color' || bg.type === 'gradient') && <div className="flex items-center gap-2"><Input type="color" className="h-9 w-14 p-1" value={bg.color ?? '#4f46e5'} onChange={(e) => set({ ...bg, color: e.target.value })} />
        {bg.type === 'gradient' && <><Input type="color" className="h-9 w-14 p-1" value={bg.color2 ?? '#0ea5e9'} onChange={(e) => set({ ...bg, color2: e.target.value })} />
          <Input type="number" min={0} max={360} step={15} className="h-9 w-20" aria-label="Direction (degrees)" value={bg.angle ?? 135} onChange={(e) => set({ ...bg, angle: Number(e.target.value) })} />°</>}</div>}
      {bg.type === 'video' && <><VideoButton value={bg.video} onChange={(video) => set({ ...bg, video })} />
        <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" className="mt-1" checked={bg.loop !== false} onChange={(e) => set({ ...bg, loop: e.target.checked })} /><span>Play again and again (loop)<span className="block text-xs text-slate-500">Off: the video plays once and stops on its last picture.</span></span></label>
        <Field label={`Darken the video: ${bg.dim ?? 30}%`} hint="So white text on it stays easy to read"><input type="range" min={0} max={80} value={bg.dim ?? 30} onChange={(e) => set({ ...bg, dim: Number(e.target.value) })} className="w-full accent-fuchsia-600" /></Field>
        <p className="text-xs text-slate-500">The video plays silently. People whose device asks for less motion see a still picture.</p></>}
      {bg.type === 'image' && <><PictureButton value={bg.image} onChange={(image) => set({ ...bg, image })} label="Upload a picture" />
        <Field label={`Darken the picture: ${bg.dim ?? 30}%`} hint="So white text on it stays easy to read"><input type="range" min={0} max={80} value={bg.dim ?? 30} onChange={(e) => set({ ...bg, dim: Number(e.target.value) })} className="w-full accent-fuchsia-600" /></Field></>}
    </div>);
}

/** The phone's own page: one panel only — its background (a video works well) and the sign-in form's card. */
function PhoneSettings({ d, update }: { d: LoginDesign; update: (fn: (x: LoginDesign) => void) => void }) {
  const m = d.mobile!;
  return (
    <div className="space-y-4">
      <p className="rounded-lg bg-sky-50 p-2.5 text-xs text-sky-900">📱 Phones have their <b>own design</b>: one panel only (no left and right side). Parts stand in one column on the background. Computers and tablets keep the two-sided design.</p>
      <BgSettings label="Background" bg={m.page} set={(page) => update((x) => { x.mobile!.page = page; })} allowWhite />
      <div className="space-y-2 rounded-xl border border-slate-200 p-3">
        <div className="text-sm font-semibold text-slate-800">Sign-in form</div>
        <Field label="Card"><Select value={m.card.style} onChange={(e) => update((x) => { x.mobile!.card.style = e.target.value as LoginDesign['card']['style']; })}><option value="plain">No card</option><option value="white">White card</option><option value="glass">Frosted glass card</option></Select></Field>
        {m.card.style !== 'plain' && <Field label={`Corner roundness: ${m.card.radius}px`}><input type="range" min={0} max={32} value={m.card.radius} onChange={(e) => update((x) => { x.mobile!.card.radius = Number(e.target.value); })} className="w-full accent-fuchsia-600" /></Field>}
        <ColorPick label="Button colour" v={m.card.button} set={(c) => update((x) => { x.mobile!.card.button = c; })} clear="Brand colour" />
      </div>
      <div className="space-y-2 rounded-xl border border-slate-200 p-3">
        <div className="text-sm font-semibold text-slate-800">Start again</div>
        <Button size="sm" variant="secondary" className="w-full" onClick={() => update((x) => { x.mobile = deriveMobile(x, true); })}>From the computer design (with its side panel)</Button>
        <Button size="sm" variant="ghost" className="w-full" onClick={() => update((x) => { x.mobile = deriveMobile(x, false); })}>Only the form and contact details</Button>
      </div>
    </div>);
}

function PageSettings({ d, update }: { d: LoginDesign; update: (fn: (x: LoginDesign) => void) => void }) {
  return (
    <div className="space-y-4">
      <div><div className="mb-2 text-sm font-semibold text-slate-800">Layout</div>
        <div className="grid grid-cols-2 gap-2">{LAYOUTS.map((l) => (
          <button key={l.id} onClick={() => update((x) => { x.layout = l.id; if (l.id === 'full' && x.card.style === 'plain') x.card.style = 'glass'; if (l.id === 'center' && x.card.style === 'plain') x.card.style = 'white'; })}
            className={cn('rounded-xl border p-1.5 text-xs font-medium', d.layout === l.id ? 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-900' : 'border-slate-200 text-slate-600 hover:bg-slate-50')}>
            <span className="mb-1 flex h-12 overflow-hidden rounded-md bg-slate-100">{l.pic}</span>{l.label}</button>))}</div></div>
      {d.layout !== 'full' && <BgSettings label={d.layout === 'center' ? 'Page background' : 'Form side background'} bg={d.page} set={(page) => update((x) => { x.page = page; })} allowWhite />}
      {(d.layout === 'split-left' || d.layout === 'split-right') && <BgSettings label="Side panel background" bg={d.side} set={(side) => update((x) => { x.side = side; })} />}
      {d.layout === 'full' && <BgSettings label="Page background" bg={d.page.type === 'white' ? { type: 'brand' } : d.page} set={(page) => update((x) => { x.page = page; })} />}
      {d.layout !== 'center' && <Field label="Side panel content"><Select value={d.sideAlign} onChange={(e) => update((x) => { x.sideAlign = e.target.value as LoginDesign['sideAlign']; })}><option value="spread">Spread from top to bottom</option><option value="center">In the middle</option><option value="top">At the top</option></Select></Field>}
      <div className="space-y-2 rounded-xl border border-slate-200 p-3">
        <div className="text-sm font-semibold text-slate-800">Sign-in form</div>
        <Field label="Card"><Select value={d.card.style} onChange={(e) => update((x) => { x.card.style = e.target.value as LoginDesign['card']['style']; })}><option value="plain">No card</option><option value="white">White card</option><option value="glass">Frosted glass card</option></Select></Field>
        <Field label="Width"><Select value={d.card.width} onChange={(e) => update((x) => { x.card.width = e.target.value as LoginDesign['card']['width']; })}><option value="sm">Narrow</option><option value="md">Medium</option><option value="lg">Wide</option></Select></Field>
        {d.card.style !== 'plain' && <Field label={`Corner roundness: ${d.card.radius}px`}><input type="range" min={0} max={32} value={d.card.radius} onChange={(e) => update((x) => { x.card.radius = Number(e.target.value); })} className="w-full accent-fuchsia-600" /></Field>}
        <ColorPick label="Button colour" v={d.card.button} set={(c) => update((x) => { x.card.button = c; })} clear="Brand colour" />
      </div>
      <p className="text-xs text-slate-500">📱 Phones have their own design — switch the preview to <b>Phone</b> to design it.</p>
    </div>);
}
