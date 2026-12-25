'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BookOpen, Building2 } from 'lucide-react';
import { api } from '@/lib/api';
import { palette, useBranding } from '@/lib/branding';
import { cn } from '@/components/ui';
import { InstallAppButton } from '@/components/install-app';
import { LoginContact } from '@/components/company-card';
import { useT } from '@/lib/i18n';
import { Bg, Block, LoginDesign, MobileDesign, Zone, deriveMobile, imageUrl, videoUrl } from '@/lib/login-design';
import { embedUrl } from '@/components/training';

/** Hooks the designer uses to make blocks draggable and zones droppable (the real sign-in page passes none). */
export interface EditorHooks {
  block: (b: Block, node: React.ReactNode, dark: boolean) => React.ReactNode;
  zone: (zone: Zone) => { props: React.HTMLAttributes<HTMLDivElement>; extra?: React.ReactNode; empty?: React.ReactNode };
}

const hexLum = (h: string) => { const n = parseInt(h.slice(1), 16); const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
/** CSS background for a page or side-panel setting, and whether text on it should be light. */
export function bgStyle(bg: Bg, brand: string): { style: React.CSSProperties; dark: boolean } {
  const p = palette(brand);
  switch (bg.type) {
    case 'white': return { style: { background: '#ffffff' }, dark: false };
    case 'color': { const c = bg.color ?? '#f1f5f9'; return { style: { background: c }, dark: hexLum(c) < 0.4 }; }
    case 'gradient': { const a = bg.color ?? p[700]; const b = bg.color2 ?? p[500]; return { style: { background: `linear-gradient(${bg.angle ?? 135}deg, ${a}, ${b})` }, dark: (hexLum(a) + hexLum(b)) / 2 < 0.45 }; }
    case 'image': return bg.image ? { style: { backgroundImage: `linear-gradient(rgba(0,0,0,${(bg.dim ?? 30) / 100}), rgba(0,0,0,${(bg.dim ?? 30) / 100})), url(${imageUrl(bg.image)})`, backgroundSize: 'cover', backgroundPosition: 'center' }, dark: (bg.dim ?? 30) >= 20 } : { style: { background: '#e2e8f0' }, dark: false };
    case 'video': return { style: { background: '#0f172a' }, dark: true };
    default: return { style: { background: `linear-gradient(135deg, ${p[800]}, ${p[700]} 50%, ${p[600]})` }, dark: true };
  }
}

/** People who asked their device for less motion see the video's first picture instead of a playing video. */
function useReducedMotion() {
  const [r, setR] = useState(false);
  useEffect(() => { const m = window.matchMedia('(prefers-reduced-motion: reduce)'); setR(m.matches); }, []);
  return r;
}

/** A moving background: the publisher's video, silent and looping, with darkening so the text on it stays readable. */
export function BgVideo({ bg }: { bg: Bg }) {
  const still = useReducedMotion();
  if (bg.type !== 'video' || !bg.video) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* without looping it plays once and stays on its last picture */}
      <video key={`${bg.video}-${bg.loop !== false}`} src={videoUrl(bg.video)} autoPlay={!still} muted loop={bg.loop !== false} playsInline preload="auto" className="absolute inset-0 size-full object-cover" />
      <div className="absolute inset-0" style={{ background: `rgba(0,0,0,${(bg.dim ?? 30) / 100})` }} />
    </div>);
}

/** “Register your school” — shown when the publisher has school registration open. */
export function RegisterLink({ preview }: { preview?: boolean }) {
  const { t } = useT(); const [on, setOn] = useState(!!preview);
  useEffect(() => { if (!preview) api.get<any>('/public/school-registration').then((r) => setOn(!!r.enabled)).catch(() => undefined); }, [preview]);
  if (!on) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white/70 p-4 text-center">
      <p className="text-sm text-slate-600">{t('New school?')}</p>
      <Link href="/register" onClick={(e) => preview && e.preventDefault()} className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-brand-600 px-4 py-2 font-medium text-brand-700 hover:bg-brand-50"><Building2 className="size-4" />{t('Register your school')}</Link>
    </div>
  );
}

const ALIGN = { left: 'text-start items-start', center: 'text-center items-center', right: 'text-end items-end' } as const;
const H = { md: 'text-2xl', lg: 'text-3xl', xl: 'text-4xl', '2xl': 'text-5xl' } as const;
const T = { sm: 'text-sm', md: 'text-base', lg: 'text-lg' } as const;

/** One block of the design. */
function BlockView({ b, dark, form, preview }: { b: Block; dark: boolean; form: React.ReactNode; preview?: boolean }) {
  const brand = useBranding(); const { t } = useT(); const p = b.props;
  const fill = (s: string) => t(s).replaceAll('{name}', brand.name).replaceAll('{tagline}', brand.tagline);
  const ink = p.color ? { color: p.color } : undefined;
  const al = ALIGN[(p.align as keyof typeof ALIGN) ?? 'left'] ?? ALIGN.left;
  switch (b.type) {
    case 'form': return <>{form}</>;
    case 'logo': {
      const h = p.size === 'lg' ? 'h-16' : p.size === 'sm' ? 'h-8' : 'h-12';
      return (
        <div className={cn('flex w-full flex-col', al)}>
          <span className="flex items-center gap-3 font-semibold" style={ink}>
            {brand.logoUrl ? <img src={brand.logoUrl} alt="" className={cn(h, 'w-auto max-w-[16rem] object-contain', p.plate && 'rounded-xl bg-white/95 p-1.5 shadow-sm')} /> : <BookOpen className={cn(p.size === 'lg' ? 'size-10' : 'size-7', !dark && 'text-brand-600')} />}
            {p.showName && <span className={cn(p.size === 'lg' ? 'text-2xl' : p.size === 'sm' ? 'text-base' : 'text-lg', dark ? 'text-white' : 'text-slate-900')} style={ink}>{brand.name}</span>}
          </span>
        </div>);
    }
    case 'heading': return <h1 className={cn('w-full font-bold leading-tight', H[(p.size as keyof typeof H) ?? 'xl'], al.split(' ')[0], dark ? 'text-white' : 'text-slate-900')} style={ink}>{fill(p.text || '')}</h1>;
    case 'text': return <p className={cn('w-full whitespace-pre-line leading-relaxed', T[(p.size as keyof typeof T) ?? 'md'], al.split(' ')[0], dark ? 'text-white/85' : 'text-slate-600')} style={ink}>{fill(p.text || '')}</p>;
    case 'image': return (
      <div className={cn('flex w-full flex-col', al)}>
        {p.image ? <img src={imageUrl(p.image)} alt={p.alt || ''} className={cn('w-full', p.rounded && 'rounded-2xl shadow-lg')} style={{ height: p.height, objectFit: p.fit }} />
          : <div className={cn('grid w-full place-items-center border-2 border-dashed text-sm', dark ? 'border-white/40 text-white/70' : 'border-slate-300 text-slate-500', p.rounded && 'rounded-2xl')} style={{ height: p.height }}>🖼️ {preview ? 'Upload a picture in the settings' : ''}</div>}
      </div>);
    case 'video': {
      const box = cn('w-full overflow-hidden bg-black', p.rounded && 'rounded-2xl shadow-lg');
      const yt = !p.video && p.url ? embedUrl(p.url) : null;
      return (
        <div className={cn('flex w-full flex-col', al)}>
          {p.video ? <video key={p.video} src={videoUrl(p.video)} autoPlay={!!p.autoplay} muted={!!p.autoplay} loop={p.loop !== false} controls={!!p.controls} playsInline preload="metadata" className={cn(box, 'object-cover')} style={{ height: p.height }} />
            : yt ? <div className={box} style={{ height: p.height }}><iframe src={`${yt}${p.autoplay ? '&autoplay=1&mute=1' : ''}`} title="Video" className="size-full" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen /></div>
              : <div className={cn('grid w-full place-items-center border-2 border-dashed text-sm', dark ? 'border-white/40 text-white/70' : 'border-slate-300 text-slate-500', p.rounded && 'rounded-2xl')} style={{ height: p.height }}>🎬 {preview ? 'Upload a video or paste a YouTube link in the settings' : ''}</div>}
        </div>);
    }
    case 'highlights': return (
      <ul className={cn('flex w-full flex-col gap-2', al, dark ? 'text-white/90' : 'text-slate-700')} style={ink}>
        {(p.items as string[] ?? []).map((x, i) => <li key={i} className="flex items-start gap-2 text-sm sm:text-base"><span>{p.icon || '✓'}</span><span>{fill(x)}</span></li>)}
      </ul>);
    case 'button': {
      const cls = p.style === 'solid' ? 'bg-brand-600 text-white hover:bg-brand-700' : p.style === 'light' ? 'bg-white/90 text-slate-900 hover:bg-white' : dark ? 'border border-white/70 text-white hover:bg-white/10' : 'border border-brand-600 text-brand-700 hover:bg-brand-50';
      return <div className={cn('flex w-full flex-col', al)}>{p.label ? <a href={p.url || '#'} target={p.url?.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" onClick={(e) => (preview || !p.url) && e.preventDefault()} className={cn('inline-flex items-center justify-center rounded-lg px-5 py-2.5 text-center font-medium', cls)} style={ink}>{fill(p.label)}</a> : null}</div>;
    }
    case 'contact': return <div className={cn('flex w-full flex-col', al)}><LoginContact dark={dark} /></div>;
    case 'install': return <div className={cn('flex w-full flex-col', al)}><InstallAppButton className="ring-1 ring-slate-200" /></div>;
    case 'register': return <div className="w-full"><RegisterLink preview={preview} /></div>;
    case 'spacer': return <div style={{ height: p.height ?? 24 }} />;
    default: return null;
  }
}

/** True on phone-sized screens (the real page; the designer passes its own choice). */
export function useNarrow() {
  const [n, setN] = useState(false);
  // phones only: tablets get the computer design with both sides
  useEffect(() => { const m = window.matchMedia('(max-width: 767px)'); const f = () => setN(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return n;
}

/**
 * Draws a sign-in page design: the layout, the backgrounds, the side panel and the form column with their blocks.
 * Used by the real sign-in page and, with editor hooks, by the designer's live preview.
 */
export function LoginLayout({ design: d, form, narrow, preview, editor, corner }: { design: LoginDesign; form: React.ReactNode; narrow: boolean; preview?: boolean; editor?: EditorHooks; corner?: React.ReactNode }) {
  if (narrow) return <PhoneLayout m={d.mobile ?? deriveMobile(d)} form={form} preview={preview} editor={editor} corner={corner} />;
  return <WideLayout design={d} form={form} narrow={false} preview={preview} editor={editor} corner={corner} />;
}

const cardClass = (style: string) => (style === 'white' ? 'bg-white p-7 shadow-xl ring-1 ring-black/5 sm:p-8' : style === 'glass' ? 'bg-white/85 p-7 shadow-2xl ring-1 ring-white/60 backdrop-blur-md sm:p-8' : '');

/**
 * The phone design: one panel only — the background (colour, picture or moving video) fills the screen and all the
 * parts stand in one column on it; the sign-in form sits on its card.
 */
function PhoneLayout({ m, form, preview, editor, corner }: { m: MobileDesign; form: React.ReactNode; preview?: boolean; editor?: EditorHooks; corner?: React.ReactNode }) {
  const brand = useBranding(); const bg = bgStyle(m.page, brand.primaryColor);
  const hooks = editor?.zone('main');
  const btnVars = m.card.button ? ({ '--color-brand-600': m.card.button, '--color-brand-700': m.card.button } as React.CSSProperties) : undefined;
  return (
    <main className={cn('relative flex w-full flex-col items-center overflow-hidden', preview ? 'min-h-full' : 'min-h-screen')} style={bg.style}>
      <BgVideo bg={m.page} />
      {corner}
      <div {...hooks?.props} className={cn('relative flex w-full max-w-md flex-1 flex-col justify-center gap-5 px-5 pb-8 pt-16', hooks?.props.className)}>
        {m.blocks.map((b) => {
          const inCard = b.type === 'form' && m.card.style !== 'plain';
          let node: React.ReactNode = <BlockView b={b} dark={inCard ? false : bg.dark} form={form} preview={preview} />;
          if (inCard) node = <div className={cardClass(m.card.style)} style={{ borderRadius: m.card.radius, ...btnVars }}>{node}</div>;
          else if (b.type === 'form') node = <div style={btnVars}>{node}</div>;
          return <div key={b.id} className="w-full">{editor ? editor.block(b, node, bg.dark) : node}</div>;
        })}
        {!m.blocks.length && hooks?.empty}
        {hooks?.extra}
      </div>
    </main>);
}

/** Computers and tablets: the side panel and the form column (or a card in the middle). */
function WideLayout({ design: d, form, narrow, preview, editor, corner }: { design: LoginDesign; form: React.ReactNode; narrow: boolean; preview?: boolean; editor?: EditorHooks; corner?: React.ReactNode }) {
  const brand = useBranding();
  const page = bgStyle(d.layout === 'full' ? (d.page.type === 'white' ? { type: 'brand' } : d.page) : d.page, brand.primaryColor);
  const side = d.layout === 'full' ? page : bgStyle(d.side, brand.primaryColor);
  const p = palette(brand.primaryColor);
  const showSide = !narrow || d.sideOnPhone || !!editor;
  const zone = (z: Zone, dark: boolean, className: string) => {
    // on phones without the side panel, its contact details move under the form
    const items = [...d.blocks.filter((b) => b.zone === z), ...(z === 'main' && !showSide ? d.blocks.filter((b) => b.zone === 'side' && b.type === 'contact') : [])];
    const hooks = editor?.zone(z);
    return (
      <div {...hooks?.props} className={cn(className, hooks?.props.className)}>
        {items.map((b) => { const node = <BlockView key={b.id} b={b} dark={dark} form={form} preview={preview} />; return editor ? <div key={b.id} className="w-full">{editor.block(b, node, dark)}</div> : <div key={b.id} className="w-full">{node}</div>; })}
        {!items.length && hooks?.empty}
        {hooks?.extra}
      </div>);
  };
  const cardW = d.card.width === 'lg' ? 'max-w-lg' : d.card.width === 'md' ? 'max-w-md' : 'max-w-sm';
  const cardCls = d.card.style === 'white' ? 'bg-white p-7 shadow-xl ring-1 ring-black/5 sm:p-8' : d.card.style === 'glass' ? 'bg-white/85 p-7 shadow-2xl ring-1 ring-white/60 backdrop-blur-md sm:p-8' : '';
  const btnVars = d.card.button ? ({ '--color-brand-600': d.card.button, '--color-brand-700': d.card.button } as React.CSSProperties) : undefined;
  const mainCol = (
    <div className={cn('relative flex flex-1 items-center justify-center overflow-hidden', narrow ? 'px-5 pb-6 pt-16' : 'p-8')} style={d.layout === 'split-left' || d.layout === 'split-right' ? page.style : undefined}>
      {(d.layout === 'split-left' || d.layout === 'split-right') && <BgVideo bg={d.page} />}
      <div className={cn('relative w-full', cardW, cardCls)} style={{ borderRadius: d.card.style === 'plain' ? undefined : d.card.radius, ...btnVars }}>
        {zone('main', d.card.style === 'plain' && (d.layout === 'center' || d.layout === 'full') ? page.dark : false, 'flex flex-col gap-5')}
      </div>
    </div>);
  const justify = d.sideAlign === 'spread' ? 'justify-between' : d.sideAlign === 'center' ? 'justify-center' : 'justify-start';
  const sideCol = (cls: string) => (
    <div className={cn('relative flex flex-col overflow-hidden', cls)} style={d.layout === 'full' ? undefined : side.style}>
      {d.layout !== 'full' && <BgVideo bg={d.side} />}
      {zone('side', side.dark, cn('relative flex flex-1 flex-col gap-6', narrow ? 'justify-start' : justify))}
    </div>);
  const root = cn('relative flex w-full', preview ? 'min-h-full' : 'min-h-screen', narrow ? 'flex-col' : 'flex-row');
  void p;
  if (d.layout === 'center') {
    return (
      <main className={cn(root, 'flex-col items-center justify-center gap-6 overflow-hidden pb-10', narrow ? 'pt-16' : 'pt-10')} style={page.style}>
        <BgVideo bg={d.page} />
        {corner}
        {(showSide || d.blocks.some((b) => b.zone === 'side')) && <div className={cn('relative w-full', cardW, narrow && !d.sideOnPhone && !editor && 'hidden')}>{zone('side', page.dark, 'flex flex-col gap-4')}</div>}
        <div className={cn('relative w-full px-5', cardW)}><div className={cn('w-full', cardCls)} style={{ borderRadius: d.card.style === 'plain' ? undefined : d.card.radius, ...btnVars }}>{zone('main', d.card.style === 'plain' ? page.dark : false, 'flex flex-col gap-5')}</div></div>
      </main>);
  }
  const sidePanel = showSide ? sideCol(cn(narrow ? 'p-6' : 'w-1/2 p-8 lg:p-12', d.layout === 'full' && 'bg-transparent')) : null;
  return (
    <main className={cn(root, d.layout === 'full' && 'overflow-hidden')} style={d.layout === 'full' ? page.style : undefined}>
      {d.layout === 'full' && <BgVideo bg={d.page.type === 'white' ? { type: 'brand' } : d.page} />}
      {corner}
      {d.layout === 'split-right' && !narrow ? <>{mainCol}{sidePanel}</> : <>{sidePanel}{mainCol}</>}
    </main>);
}
