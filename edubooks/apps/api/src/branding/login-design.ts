/**
 * The sign-in page the super admin designs (Branding → Login page): a layout, backgrounds, the form card's look and
 * a list of blocks placed by drag and drop in the side panel or the form column. Everything is checked here, so the
 * public page only ever receives known blocks, safe colours, safe links and the publisher's own uploaded pictures.
 */
export const BLOCK_TYPES = ['logo', 'heading', 'text', 'image', 'video', 'highlights', 'button', 'contact', 'install', 'register', 'spacer', 'form'] as const;
type BlockType = (typeof BLOCK_TYPES)[number];
const LAYOUTS = ['split-left', 'split-right', 'center', 'full'] as const;
const BG = ['brand', 'color', 'gradient', 'image', 'video', 'white'] as const;
const COLOR = /^#[0-9a-f]{6}$/i;
const IMG = /^[a-z0-9]{8,32}$/;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, max) : undefined);
const pick = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const color = (v: unknown) => (typeof v === 'string' && COLOR.test(v) ? v.toLowerCase() : undefined);
const num = (v: unknown, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
const link = (v: unknown) => { const s = str(v, 300)?.trim(); return s && (/^https:\/\/[^\s"'<>]+$/i.test(s) || /^\/(?!\/)[^\s"'<>]*$/.test(s)) ? s : undefined; };
const img = (v: unknown) => (typeof v === 'string' && IMG.test(v) ? v : undefined);
const vid = img;
/** A video page on YouTube or Vimeo (shown in their player). */
const videoLink = (v: unknown) => { const s = link(v); return s && /^https:\/\/(www\.|m\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com|player\.vimeo\.com)\//i.test(s) ? s : undefined; };

function background(v: any, d: { type: (typeof BG)[number] }) {
  const o = v && typeof v === 'object' ? v : {};
  return { type: pick(o.type, BG, d.type), color: color(o.color), color2: color(o.color2), image: img(o.image), video: vid(o.video), dim: num(o.dim, 0, 80, 30), angle: num(o.angle, 0, 360, 135), loop: o.loop !== false };
}

function props(type: BlockType, p: any) {
  const o = p && typeof p === 'object' ? p : {};
  const base = { align: pick(o.align, ['left', 'center', 'right'] as const, 'left'), color: color(o.color) };
  switch (type) {
    case 'heading': return { ...base, text: str(o.text, 200) ?? '', size: pick(o.size, ['md', 'lg', 'xl', '2xl'] as const, 'xl') };
    case 'text': return { ...base, text: str(o.text, 600) ?? '', size: pick(o.size, ['sm', 'md', 'lg'] as const, 'md') };
    case 'logo': return { ...base, size: pick(o.size, ['sm', 'md', 'lg'] as const, 'md'), showName: o.showName !== false, plate: o.plate !== false };
    case 'image': return { ...base, image: img(o.image), height: num(o.height, 40, 600, 220), fit: pick(o.fit, ['cover', 'contain'] as const, 'cover'), rounded: o.rounded !== false, alt: str(o.alt, 120) ?? '' };
    case 'video': return { ...base, video: vid(o.video), url: videoLink(o.url), height: num(o.height, 80, 600, 240), rounded: o.rounded !== false, autoplay: o.autoplay !== false, controls: !!o.controls, loop: o.loop !== false };
    case 'highlights': return { ...base, items: (Array.isArray(o.items) ? o.items : []).slice(0, 6).map((x: unknown) => str(x, 80) ?? '').filter(Boolean), icon: str(o.icon, 4) ?? '✓' };
    case 'button': return { ...base, label: str(o.label, 60) ?? '', url: link(o.url), style: pick(o.style, ['solid', 'outline', 'light'] as const, 'solid') };
    case 'contact': return { ...base, dark: !!o.dark };
    case 'spacer': return { height: num(o.height, 4, 200, 24) };
    default: return base;
  }
}

/** The parts of one design, cleaned; exactly one sign-in form, always in the form column (onlyMain: phone design). */
function cleanBlocks(list: unknown, onlyMain = false) {
  const seen = new Set<string>();
  const blocks = (Array.isArray(list) ? list : []).slice(0, 30).map((b: any) => {
    const type = pick(b?.type, BLOCK_TYPES, 'text');
    let id = typeof b?.id === 'string' && /^[a-z0-9]{1,16}$/i.test(b.id) ? b.id : Math.random().toString(36).slice(2, 10);
    while (seen.has(id)) id = Math.random().toString(36).slice(2, 10); seen.add(id);
    return { id, type, zone: type === 'form' || onlyMain ? 'main' : pick(b?.zone, ['side', 'main'] as const, 'main'), props: props(type, b?.props) };
  });
  const forms = blocks.filter((b: any) => b.type === 'form');
  const kept = blocks.filter((b: any) => b.type !== 'form');
  const form = forms[0] ?? { id: 'form', type: 'form', zone: 'main', props: props('form', {}) };
  const firstMain = kept.findIndex((b: any) => b.zone === 'main');
  const at = forms[0] ? blocks.filter((b: any) => b.type !== 'form' || b === forms[0]).indexOf(forms[0]) : firstMain < 0 ? kept.length : firstMain;
  kept.splice(Math.max(0, at), 0, form);
  return kept;
}
function cleanCard(v: any, d: 'plain' | 'white' | 'glass') {
  const c = v && typeof v === 'object' ? v : {};
  return { style: pick(c.style, ['plain', 'white', 'glass'] as const, d), radius: num(c.radius, 0, 32, 16), width: pick(c.width, ['sm', 'md', 'lg'] as const, 'sm'), button: color(c.button) };
}

export function sanitizeLoginDesign(d: any) {
  const o = d && typeof d === 'object' ? d : {};
  const m = o.mobile && typeof o.mobile === 'object' ? o.mobile : null;
  return {
    v: 2,
    layout: pick(o.layout, LAYOUTS, 'split-left'),
    page: background(o.page, { type: 'white' }),
    side: background(o.side, { type: 'brand' }),
    card: cleanCard(o.card, 'plain'),
    sideOnPhone: !!o.sideOnPhone,
    sideAlign: pick(o.sideAlign, ['top', 'center', 'spread'] as const, 'spread'),
    blocks: cleanBlocks(o.blocks),
    // the phone design: one panel only — a background and one column of parts
    mobile: m ? { page: background(m.page, { type: 'brand' }), card: cleanCard(m.card, 'glass'), blocks: cleanBlocks(m.blocks, true) } : null,
  };
}

/** The pictures and videos a design uses (the ones not used any more are forgotten). */
export function mediaOf(d: ReturnType<typeof sanitizeLoginDesign>) {
  const images = new Set<string>(); const videos = new Set<string>();
  for (const bg of [d.page, d.side, ...(d.mobile ? [d.mobile.page] : [])]) { if (bg.image) images.add(bg.image); if (bg.video) videos.add(bg.video); }
  for (const b of [...d.blocks, ...(d.mobile?.blocks ?? [])]) { const p = b.props as any; if (p.image) images.add(p.image); if (p.video) videos.add(p.video); }
  return { images, videos };
}
