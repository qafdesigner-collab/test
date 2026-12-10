'use client';
import { palette, type Branding } from '@/lib/branding';
import { downloadBlob, zipFiles } from '@/lib/xlsx-write';
import type { GuideData } from '@/lib/book-deck';

/**
 * Sales → Book guide as a PowerPoint (.pptx) file: the same slides as the presentation, with real text boxes the sales
 * team can edit, the book cover and the pictures of the inside pages. Written by hand (a pptx is a zip of XML files);
 * no library needed.
 */

const W = 12192000; const H = 6858000; // 16:9, in EMU (914400 per inch)
const IN = 914400; const in_ = (x: number) => Math.round(x * IN);
const x = (s: unknown) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hex = (c: string) => c.replace('#', '').toUpperCase().padEnd(6, '0').slice(0, 6);
/** Right-to-left when the first letter is Arabic, Urdu or Hebrew ("Language: Arabic (Arabic text)" stays left to right). */
const rtlText = (s: string) => /[\u0590-\u08FF\uFB1D-\uFEFF]/.test((s.match(/\p{L}/u) ?? [''])[0]);
const hasRtl = (s: string) => /[\u0590-\u08FF\uFB1D-\uFEFF]/.test(s);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const chunk = <T,>(a: T[], n: number) => { const out: T[][] = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };

type Run = { t: string; b?: boolean; sz?: number; c?: string; i?: boolean };
type Para = { runs: Run[]; bullet?: boolean; align?: 'l' | 'ctr' | 'r'; space?: number };
type Img = { data: Uint8Array; ext: 'jpeg' | 'png'; w: number; h: number };

class Slide {
  shapes: string[] = []; imgs: Img[] = []; id = 2; bg?: string;
  constructor(bg?: string) { this.bg = bg; }
  private xfrm(l: number, t: number, w: number, h: number) { return `<a:xfrm><a:off x="${in_(l)}" y="${in_(t)}"/><a:ext cx="${in_(w)}" cy="${in_(h)}"/></a:xfrm>`; }
  box(l: number, t: number, w: number, h: number, o: { fill?: string; line?: string; round?: boolean; paras?: Para[]; anchor?: 't' | 'ctr' | 'b'; pad?: number; fit?: boolean } = {}) {
    const id = this.id++; const pad = in_(o.pad ?? 0.08);
    const fill = o.fill ? `<a:solidFill><a:srgbClr val="${hex(o.fill)}"/></a:solidFill>` : '<a:noFill/>';
    const line = o.line ? `<a:ln w="9525"><a:solidFill><a:srgbClr val="${hex(o.line)}"/></a:solidFill></a:ln>` : '<a:ln><a:noFill/></a:ln>';
    const geom = o.round ? '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 8000"/></a:avLst></a:prstGeom>' : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
    const paras = (o.paras?.length ? o.paras : [{ runs: [{ t: '' }] }]).map((p) => {
      const text = p.runs.map((r) => r.t).join(''); const rtl = rtlText(text);
      const algn = p.align ?? (rtl ? 'r' : 'l');
      const bu = p.bullet ? `<a:buClr><a:srgbClr val="${hex(p.runs[0]?.c ?? '4F46E5')}"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="•"/>` : '<a:buNone/>';
      const ppr = `<a:pPr algn="${algn}"${rtl ? ' rtl="1"' : ''}${p.bullet ? ' marL="285750" indent="-285750"' : ''}>${p.space ? `<a:spcBef><a:spcPts val="${p.space * 100}"/></a:spcBef>` : ''}${bu}</a:pPr>`;
      const runs = p.runs.filter((r) => r.t !== '').map((r) => `<a:r><a:rPr lang="${hasRtl(r.t) ? 'ar-SA' : 'en-US'}" sz="${Math.round((r.sz ?? 16) * 100)}"${r.b ? ' b="1"' : ''}${r.i ? ' i="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${hex(r.c ?? '0F172A')}"/></a:solidFill><a:latin typeface="Calibri"/><a:cs typeface="Arial"/></a:rPr><a:t>${x(r.t)}</a:t></a:r>`).join('');
      return `<a:p>${ppr}${runs}<a:endParaRPr lang="en-US" sz="${Math.round((p.runs[0]?.sz ?? 16) * 100)}" dirty="0"/></a:p>`;
    }).join('');
    this.shapes.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${this.xfrm(l, t, w, h)}${geom}${fill}${line}</p:spPr>`
      + `<p:txBody><a:bodyPr wrap="square" lIns="${pad}" tIns="${pad}" rIns="${pad}" bIns="${pad}" anchor="${o.anchor ?? 't'}" rtlCol="0">${o.fit === false ? '<a:noAutofit/>' : '<a:normAutofit/>'}</a:bodyPr><a:lstStyle/>${paras}</p:txBody></p:sp>`);
  }
  /** A picture fitted inside the box (keeps its shape), centred. */
  pic(img: Img, l: number, t: number, w: number, h: number, name = 'Picture') {
    const k = Math.min(w / img.w, h / img.h); const pw = img.w * k; const ph = img.h * k;
    this.imgs.push(img); const rid = `rId${this.imgs.length + 1}`; const id = this.id++;
    this.shapes.push(`<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${x(name)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>`
      + `<p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${this.xfrm(l + (w - pw) / 2, t + (h - ph) / 2, pw, ph)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
      + '<a:ln w="9525"><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill></a:ln></p:spPr></p:pic>');
  }
  xml() {
    const bg = this.bg ? `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${hex(this.bg)}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">`
      + `<p:cSld>${bg}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`
      + `${this.shapes.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  }
}

const b64bytes = (dataUrl: string) => Uint8Array.from(atob(dataUrl.split(',')[1] ?? ''), (c) => c.charCodeAt(0));

/** Any picture the browser can show (webp, svg, png…) as a JPEG or PNG PowerPoint can open. */
async function loadImage(url: string, png = false, maxW = 1400): Promise<Img | null> {
  try {
    const res = await fetch(url, { credentials: 'include' }); if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob());
    const k = Math.min(1, maxW / bmp.width); const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d')!; if (!png) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return { data: b64bytes(c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.85)), ext: png ? 'png' : 'jpeg', w: c.width, h: c.height };
  } catch { return null; }
}

/** Builds the .pptx file of the book's introduction. */
export async function makeDeckPptx(d: GuideData, brand: Branding): Promise<Blob> {
  const f = d.facts; const b = f.book; const i = d.intro; const p = palette(brand.primaryColor);
  const C = { b: p[600], b7: p[700], b1: p[100], b05: p[50], ink: '0F172A', body: '334155', mut: '64748B' };
  const origin = location.origin;
  const cover = b.coverUrl ? await loadImage(`${origin}${b.coverUrl}${b.coverUrl.includes('?') ? '&' : '?'}w=800`) : null;
  const logo = brand.logoUrl ? await loadImage(origin + brand.logoUrl, true, 500) : null;
  const S: Slide[] = [];

  const page = (title: string, kicker = '') => {
    const s = new Slide('FFFFFF'); S.push(s);
    if (kicker) s.box(0.6, 0.35, 12, 0.4, { paras: [{ runs: [{ t: kicker.toUpperCase(), b: true, sz: 12, c: C.b }] }], fit: false, pad: 0 });
    s.box(0.6, 0.7, 12.1, 0.85, { paras: [{ runs: [{ t: title, b: true, sz: 32, c: C.ink }] }], pad: 0 });
    s.box(0.6, 7.02, 12.1, 0.02, { fill: 'E2E8F0' });
    if (logo) s.pic(logo, 0.6, 7.1, 1.4, 0.3, 'Logo');
    s.box(logo ? 2.2 : 0.6, 7.08, 8, 0.32, { paras: [{ runs: [{ t: logo ? b.title : `${brand.name} · ${b.title}`, sz: 10, c: '94A3B8' }] }], fit: false, pad: 0 });
    s.box(11.7, 7.08, 1, 0.32, { paras: [{ runs: [{ t: String(S.length), sz: 10, c: '94A3B8' }], align: 'r' }], fit: false, pad: 0 });
    return s;
  };
  const para = (t: string, o: Partial<Run> = {}, extra: Partial<Para> = {}): Para => ({ runs: [{ t, sz: 16, c: C.body, ...o }], ...extra });

  // 1 — cover
  {
    const s = new Slide(C.b); S.push(s);
    if (logo) { s.box(0.7, 0.6, 2.1, 0.62, { fill: 'FFFFFF', round: true }); s.pic(logo, 0.78, 0.66, 1.94, 0.5, 'Logo'); }
    else s.box(0.7, 0.6, 5, 0.5, { paras: [{ runs: [{ t: brand.name, b: true, sz: 16, c: 'FFFFFF' }] }], pad: 0 });
    const meta = [b.grade, b.subject, b.curriculum].filter(Boolean).join(' · ');
    const tagline = i?.tagline || (b.description ? String(b.description).split(/(?<=[.!?])\s/)[0] : '') || `${b.subject} for ${b.grade}`;
    s.box(0.7, 2.0, 7.2, 0.4, { paras: [{ runs: [{ t: meta, b: true, sz: 14, c: 'E0E7FF' }] }], pad: 0 });
    s.box(0.7, 2.45, 7.2, 1.6, { paras: [{ runs: [{ t: b.title, b: true, sz: 44, c: 'FFFFFF' }] }], anchor: 'b', pad: 0 });
    s.box(0.7, 4.15, 7.2, 1.0, { paras: [{ runs: [{ t: tagline, sz: 20, c: 'FFFFFF' }] }], pad: 0 });
    if (f.edition) s.box(0.7, 5.15, 7.2, 0.35, { paras: [{ runs: [{ t: `${f.edition.label} · ${f.edition.year}`, sz: 12, c: 'E0E7FF' }] }], pad: 0 });
    const stats = ([[f.totals.parts, 'parts'], [f.totals.units, 'units'], [f.totals.lessons, 'lessons'], [f.totals.pages, 'pages']] as [number, string][]).filter(([n]) => Number(n) > 0);
    stats.forEach(([n, w], k) => s.box(0.7 + k * 1.55, 5.75, 1.4, 0.95, { fill: C.b7, round: true, anchor: 'ctr', paras: [{ runs: [{ t: String(n), b: true, sz: 24, c: 'FFFFFF' }], align: 'ctr' }, { runs: [{ t: w, sz: 11, c: 'E0E7FF' }], align: 'ctr' }] }));
    if (cover) s.pic(cover, 8.4, 0.7, 4.3, 6.1, 'Book cover');
  }

  // 2 — about the book
  {
    const s = page('About the book', 'Introduction');
    const overview = i?.overview || b.description || `${b.title} is a complete ${b.subject} course for ${b.grade}, with print books and the full package on the ${brand.name} platform.`;
    const ps: Para[] = [para(overview, { sz: 18 })];
    if (i?.approach) ps.push(para('Teaching approach', { b: true, c: C.b7, sz: 16 }, { space: 10 }), para(i.approach, { sz: 15 }));
    s.box(0.6, 1.7, 7.4, 5.1, { paras: ps, pad: 0 });
    const facts = ([['Author', i?.author], ['Series', i?.series], ['Grade', b.grade], ['Subject', b.subject], ['Curriculum', b.curriculum],
      ['Edition', f.edition ? `${f.edition.label} (${f.edition.year})` : null], ['For', i?.audience], ['Language', f.language && f.language.code !== 'en' ? `${f.language.name} (${f.language.native})` : null], ['Level', i?.level]] as [string, string | null][])
      .filter(([, v]) => v);
    s.box(8.4, 1.7, 4.3, 5.1, { fill: C.b05, line: C.b1, round: true, pad: 0.2, paras: facts.flatMap(([k, v], n) => [
      { runs: [{ t: k, sz: 11, c: C.mut }], space: n ? 8 : 0 }, { runs: [{ t: String(v), b: true, sz: 15, c: C.ink }] }]) });
  }

  // 3 — what is in the package
  {
    const s = page('What is in the package', 'Package');
    const parts = f.parts as any[]; const cols = parts.length > 6 ? 4 : 3; const shown = parts.slice(0, cols * 3);
    const tw = (12.1 - (cols - 1) * 0.2) / cols; const th = 1.35;
    shown.forEach((pt, k) => {
      const st = [pt.pages ? plural(pt.pages, 'page') : '', pt.units ? plural(pt.units, 'unit') : '', pt.lessons ? plural(pt.lessons, 'lesson') : '', pt.cdUnits ? plural(pt.cdUnits, 'interactive unit') : ''].filter(Boolean).join(' · ');
      s.box(0.6 + (k % cols) * (tw + 0.2), 1.75 + Math.floor(k / cols) * (th + 0.18), tw, th, { fill: C.b05, line: C.b1, round: true, pad: 0.14, paras: [
        { runs: [{ t: String(pt.label).toUpperCase(), b: true, sz: 10, c: C.b }] }, { runs: [{ t: pt.title, b: true, sz: 15, c: C.ink }] },
        ...(st ? [{ runs: [{ t: st, sz: 11, c: C.mut }] }] : []), ...(pt.visibleTo === 'TEACHER' ? [{ runs: [{ t: 'For teachers', b: true, sz: 10, c: '92400E' }] }] : [])] });
    });
    const extra = [...f.resources.map((r: any) => plural(r.n, String(r.type).toLowerCase().replace(/_/g, ' '))), f.games ? plural(f.games, 'learning game') : ''].filter(Boolean);
    s.box(0.6, 6.15, 12.1, 0.7, { fill: C.ink, round: true, anchor: 'ctr', pad: 0.18, paras: [{ runs: extra.length
      ? [{ t: 'Also included: ', b: true, sz: 14, c: 'FFFFFF' }, { t: `${extra.join(' · ')} · everything on the ${brand.name} platform`, sz: 14, c: 'FFFFFF' }]
      : [{ t: `Everything is also on the ${brand.name} platform: digital books, homework, assessments and reports.`, sz: 14, c: 'FFFFFF' }] }] });
  }

  // 3b — inside the book
  if (d.pages?.length) {
    const wide = d.pages.filter((g) => g.w > g.h * 1.1).length > d.pages.length / 2; const per = wide ? 2 : 3;
    chunk(d.pages, per).forEach((g, k) => {
      const s = page(k ? 'Inside the book (continued)' : 'Inside the book', 'A look at the pages');
      const cw = (12.1 - (per - 1) * 0.35) / per;
      g.forEach((pg, n) => {
        const l = 0.6 + n * (cw + 0.35);
        s.pic({ data: b64bytes(pg.img), ext: 'jpeg', w: pg.w, h: pg.h }, l, 1.65, cw, 4.55, `${pg.part}, page ${pg.page}`);
        s.box(l, 6.25, cw, 0.7, { paras: [{ runs: [{ t: pg.label, b: true, sz: 12, c: C.ink }], align: 'ctr' }, { runs: [{ t: `${pg.part} · page ${pg.page}`, sz: 10, c: C.mut }], align: 'ctr' }], pad: 0 });
      });
    });
  }

  // 4 — scope and sequence
  for (const sc of f.scope as any[]) {
    const groups = chunk(sc.units as any[], 8);
    groups.forEach((us, k) => {
      const s = page(`Scope and sequence${groups.length > 1 ? ` (${k + 1}/${groups.length})` : ''}`, sc.part);
      chunk(us, 4).forEach((col, c) => s.box(0.6 + c * 6.15, 1.7, 5.95, 5.15, { pad: 0, paras: col.flatMap((u: any, n: number) => [
        { runs: [{ t: `Unit ${u.number}: `, b: true, sz: 15, c: C.b7 }, { t: u.title, b: true, sz: 15, c: C.ink }], space: n ? 12 : 0 },
        { runs: [{ t: u.lessons.length ? u.lessons.slice(0, 10).map((l: any) => l.title).join(' · ') + (u.lessons.length > 10 ? ` · +${u.lessons.length - 10} more` : '') : (u.description || '—'), sz: 12, c: C.body }] }]) }));
    });
  }

  if (i) {
    // 5 — unit highlights
    chunk(i.unitHighlights as any[], 8).forEach((us, k) => {
      const s = page('What children learn', k ? 'Unit highlights (continued)' : 'Unit highlights');
      us.forEach((u: any, n: number) => s.box(0.6 + (n % 2) * 6.15, 1.7 + Math.floor(n / 2) * 1.3, 5.95, 1.15, { fill: C.b05, line: C.b1, round: true, pad: 0.14,
        paras: [{ runs: [{ t: u.unit, b: true, sz: 14, c: C.ink }] }, { runs: [{ t: u.summary, sz: 12, c: C.body }] }] }));
    });
    // 6 — standards and skills
    if (i.standards.length || i.skills.length || i.level) {
      const s = page('Standards and skills', 'Learning');
      const st: Para[] = [];
      if (i.level) st.push({ runs: [{ t: 'Level: ', b: true, sz: 15, c: C.b7 }, { t: i.level, b: true, sz: 15, c: C.ink }] });
      for (const sd of i.standards as any[]) st.push(
        { runs: [{ t: sd.name, b: true, sz: 15, c: C.ink }, { t: sd.fromBook ? '   ✓ From the book' : '   Suggested — please confirm', b: true, sz: 10, c: sd.fromBook ? '166534' : '92400E' }], space: st.length ? 10 : 0 },
        ...(sd.detail ? [{ runs: [{ t: sd.detail, sz: 12, c: C.body }] }] : []));
      s.box(0.6, 1.7, 7.6, 5.15, { pad: 0, paras: st.length ? st : [para('—')] });
      if (i.skills.length) s.box(8.6, 1.7, 4.1, 5.15, { fill: C.b05, line: C.b1, round: true, pad: 0.2, paras: [
        { runs: [{ t: 'Skills children build', b: true, sz: 15, c: C.b7 }] }, ...i.skills.map((t: string) => ({ runs: [{ t, sz: 14, c: C.ink }], bullet: true, space: 4 }))] });
    }
    // 7 — features
    if (i.features.length) {
      const s = page('Key features', 'Why it works');
      chunk(i.features as string[], Math.ceil(i.features.length / 2)).forEach((col, c) => s.box(0.6 + c * 6.15, 1.75, 5.95, 5.1, { pad: 0,
        paras: col.map((t, n) => ({ runs: [{ t, sz: 17, c: C.ink }], bullet: true, space: n ? 10 : 0 })) }));
    }
    // 8 — support
    const sup = ([['Teacher support', i.teacherSupport], ['Assessment', i.assessment], ['Digital learning', i.digital]] as [string, string][]).filter(([, t]) => t);
    if (sup.length) {
      const s = page('Support for schools', 'Teachers · Assessment · Digital'); const cw = (12.1 - (sup.length - 1) * 0.3) / sup.length;
      sup.forEach(([t, body], n) => s.box(0.6 + n * (cw + 0.3), 1.75, cw, 4.9, { fill: C.b05, line: C.b1, round: true, pad: 0.2,
        paras: [{ runs: [{ t, b: true, sz: 18, c: C.b7 }] }, { runs: [{ t: body, sz: 14, c: C.body }], space: 6 }] }));
    }
    // 9 — in the book's own language
    if (i.native && f.language && f.language.code !== 'en') {
      const s = page(`In ${f.language.name} · ${f.language.native}`, 'For schools that read the book’s language');
      const ps: Para[] = [];
      if (i.native.tagline) ps.push({ runs: [{ t: i.native.tagline, b: true, sz: 20, c: C.ink }] });
      if (i.native.overview) ps.push({ runs: [{ t: i.native.overview, sz: 16, c: C.body }], space: 8 });
      for (const t of i.native.whyChoose ?? []) ps.push({ runs: [{ t, sz: 15, c: C.ink }], bullet: true, space: 6 });
      s.box(0.6, 1.7, 12.1, 5.15, { pad: 0, paras: ps });
    }
  }

  // last — why choose
  {
    const s = page('Why schools choose it', b.title);
    const why: string[] = i?.whyChoose?.length ? i.whyChoose : ['A complete package: books, teacher support and digital learning together', `Every part on the ${brand.name} platform — read, practise and track progress`, 'Homework, assessments and reports ready for teachers'];
    s.box(0.6, 1.8, 12.1, 4.9, { pad: 0, paras: why.map((t, n) => ({ runs: [{ t, sz: 24, c: C.ink }], bullet: true, space: n ? 16 : 0 })) });
  }

  // the package
  const files: { name: string; data: string | Uint8Array }[] = [];
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rels = (items: [string, string][]) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([type, target], k) => `<Relationship Id="rId${k + 1}" Type="${type.startsWith('http') ? type : `${REL}/${type}`}" Target="${target}"/>`).join('')}</Relationships>`;
  let media = 0;
  S.forEach((s, k) => {
    const items: [string, string][] = [['slideLayout', '../slideLayouts/slideLayout1.xml']];
    for (const im of s.imgs) { media++; const name = `image${media}.${im.ext === 'png' ? 'png' : 'jpeg'}`; files.push({ name: `ppt/media/${name}`, data: im.data }); items.push(['image', `../media/${name}`]); }
    files.push({ name: `ppt/slides/slide${k + 1}.xml`, data: s.xml() }, { name: `ppt/slides/_rels/slide${k + 1}.xml.rels`, data: rels(items) });
  });
  const grp = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/>`
    + '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
    + '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
    + '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>'
    + '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
    + '<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>'
    + '<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>'
    + '<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>'
    + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
    + '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
    + S.map((_, k) => `<Override PartName="/ppt/slides/slide${k + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('') + '</Types>';
  const font = (sz: number) => `<a:defRPr sz="${sz}" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr>`;
  const theme = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Knowledge Gate"><a:themeElements>`
    + `<a:clrScheme name="Knowledge Gate"><a:dk1><a:srgbClr val="0F172A"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="334155"/></a:dk2><a:lt2><a:srgbClr val="F1F5F9"/></a:lt2>`
    + `<a:accent1><a:srgbClr val="${hex(C.b)}"/></a:accent1><a:accent2><a:srgbClr val="${hex(C.b7)}"/></a:accent2><a:accent3><a:srgbClr val="10B981"/></a:accent3><a:accent4><a:srgbClr val="F59E0B"/></a:accent4><a:accent5><a:srgbClr val="EC4899"/></a:accent5><a:accent6><a:srgbClr val="0EA5E9"/></a:accent6>`
    + '<a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme>'
    + '<a:fontScheme name="Knowledge Gate"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface="Arial"/></a:minorFont></a:fontScheme>'
    + '<a:fmtScheme name="Knowledge Gate"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>'
    + '<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>'
    + '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>'
    + '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>';
  const master = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${grp}</p:spTree></p:cSld>`
    + '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
    + `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr>${font(4400)}</a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr>${font(2000)}</a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr>${font(1800)}</a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
  const layout = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${grp}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
  const pres = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>`
    + `<p:sldIdLst>${S.map((_, k) => `<p:sldId id="${256 + k}" r:id="rId${k + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="6858000" cy="9144000"/>`
    + `<p:defaultTextStyle><a:lvl1pPr>${font(1800)}</a:lvl1pPr></p:defaultTextStyle></p:presentation>`;
  const presRels = rels([['slideMaster', 'slideMasters/slideMaster1.xml'], ...S.map((_, k) => ['slide', `slides/slide${k + 1}.xml`] as [string, string]),
    ['presProps', 'presProps.xml'], ['viewProps', 'viewProps.xml'], ['theme', 'theme/theme1.xml'], ['tableStyles', 'tableStyles.xml']]);
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  files.unshift(
    { name: '[Content_Types].xml', data: ct },
    { name: '_rels/.rels', data: rels([['officeDocument', 'ppt/presentation.xml'], ['http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml'], ['extended-properties', 'docProps/app.xml']]) },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(b.title)}</dc:title><dc:creator>${x(brand.name)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>` },
    { name: 'docProps/app.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>${x(brand.name)}</Application><Slides>${S.length}</Slides></Properties>` },
    { name: 'ppt/presentation.xml', data: pres }, { name: 'ppt/_rels/presentation.xml.rels', data: presRels },
    { name: 'ppt/presProps.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentationPr ${NS}/>` },
    { name: 'ppt/viewProps.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:viewPr ${NS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>` },
    { name: 'ppt/tableStyles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>' },
    { name: 'ppt/theme/theme1.xml', data: theme },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: master },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: rels([['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']]) },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: layout },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: rels([['slideMaster', '../slideMasters/slideMaster1.xml']]) },
  );
  return zipFiles(files, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
}

/** Builds the PowerPoint and saves it. */
export async function downloadDeckPptx(d: GuideData, brand: Branding) {
  const blob = await makeDeckPptx(d, brand);
  downloadBlob(blob, `${String(d.facts.book.title).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Book'} - introduction.pptx`);
}
