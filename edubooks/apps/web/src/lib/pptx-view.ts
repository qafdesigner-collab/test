'use client';
/**
 * Draws PowerPoint (.pptx) slides as HTML inside the platform — no download, no outside service.
 * Like PowerPoint it reads the slide, its layout, the slide master and the theme:
 *  - backgrounds (colour, gradient, picture) and the master / layout decorations;
 *  - placeholders (title, text, subtitle) in their layout position with the master's text styles: sizes, colours,
 *    fonts, bullets and numbering, alignment, line spacing, top / middle / bottom text;
 *  - shapes (rectangles, rounded, ovals, triangles, arrows, stars … and free-form shapes), lines, groups,
 *    rotation and flipping, theme colours with their light / dark variations, outlines;
 *  - pictures (with cropping), tables (cell colours, merged cells, the usual header and banded rows).
 * Charts, SmartArt without a drawing, videos and animations are not drawn.
 * Sizes are in `cqw` (1% of the slide's width), so a slide looks the same at any size.
 */
import { esc, imageUrl, kids, child, unzip, xml, path as resolve, type Files } from './office-files';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
type Rel = { target: string; type: string };
type Part = { name: string; doc: Document; rels: Map<string, Rel> };
type Theme = { colors: Record<string, string>; major: string; minor: string; lines: number[] };
type Box = { x: number; y: number; w: number; h: number };
/** child coordinates of a group → slide coordinates */
type Tx = (b: Box) => Box;
const ident: Tx = (b) => b;

interface Ctx {
  files: Files; urls: string[]; W: number; H: number; theme: Theme; clrMap: Record<string, string>;
  slideNo: number; master: Part; layout: Part | null;
}

// ------------------------------------------------------------------ parts
async function relsOf(files: Files, part: string) {
  const out = new Map<string, Rel>();
  const f = files.get(part.replace(/([^/]+)$/, '_rels/$1.rels')); if (!f) return out;
  for (const r of kids(xml(new TextDecoder().decode(await f())), 'Relationship'))
    out.set(r.getAttribute('Id')!, { target: r.getAttribute('TargetMode') === 'External' ? '' : resolve(part, r.getAttribute('Target') ?? ''), type: r.getAttribute('Type') ?? '' });
  return out;
}
const cache = new WeakMap<Files, Map<string, Promise<Part | null>>>();
function load(files: Files, name: string): Promise<Part | null> {
  let m = cache.get(files); if (!m) cache.set(files, (m = new Map()));
  if (!m.has(name)) m.set(name, (async () => {
    const f = files.get(name); if (!f) return null;
    return { name, doc: xml(new TextDecoder().decode(await f())), rels: await relsOf(files, name) };
  })());
  return m.get(name)!;
}
const relOfType = (p: Part, kind: string) => Array.from(p.rels.values()).find((r) => r.type.endsWith(`/${kind}`))?.target ?? null;
const rid = (el: Element | null | undefined, name: string) => el?.getAttributeNS(R, name) ?? el?.getAttribute(`r:${name}`) ?? null;
const num = (el: Element | null | undefined, a: string, d = 0) => { const v = el?.getAttribute(a); return v == null || v === '' ? d : Number(v); };

// ------------------------------------------------------------------ colours
const PRESET: Record<string, string> = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080',
  darkGray: 'A9A9A9', lightGray: 'D3D3D3', orange: 'FFA500', purple: '800080', navy: '000080', teal: '008080', maroon: '800000', silver: 'C0C0C0' };
function hexToRgb(h: string) { const n = parseInt(h.slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function rgbToHsl([r, g, b]: number[]) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
  return [h, s, l];
}
function hslToRgb([h, s, l]: number[]) {
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}
const COLOR_TAGS = ['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr', 'hslClr'];
/** The colour inside `el` (a solidFill, a gradient stop, a style reference …) as CSS, or null. */
function colorOf(el: Element | null | undefined, c: Ctx, phClr?: string | null): string | null {
  if (!el) return null;
  const k = COLOR_TAGS.includes(el.localName) ? el : Array.from(el.children).find((x) => COLOR_TAGS.includes(x.localName));
  if (!k) return null;
  let hex: string | null = null;
  const v = k.getAttribute('val') ?? '';
  if (k.localName === 'srgbClr') hex = v;
  else if (k.localName === 'sysClr') hex = k.getAttribute('lastClr') ?? (v === 'window' ? 'FFFFFF' : '000000');
  else if (k.localName === 'prstClr') hex = PRESET[v] ?? '000000';
  else if (k.localName === 'scrgbClr') hex = ['r', 'g', 'b'].map((a) => Math.round(Math.min(1, num(k, a) / 100000) * 255).toString(16).padStart(2, '0')).join('');
  else if (k.localName === 'hslClr') hex = hslToRgb([num(k, 'hue') / 21600000, num(k, 'sat') / 100000, num(k, 'lum') / 100000]).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
  else if (k.localName === 'schemeClr') {
    if (v === 'phClr') {
      if (!phClr) return null;
      const m = /(\d+)\D+(\d+)\D+(\d+)/.exec(phClr); // "rgb(r,g,b)" from colorOf, or "#rrggbb"
      hex = phClr.startsWith('#') ? phClr.slice(1) : m ? [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('') : null;
    }
    else hex = c.theme.colors[c.clrMap[v] ?? v] ?? c.theme.colors[v] ?? null;
  }
  if (!hex || !/^[0-9a-f]{6}/i.test(hex)) return null;
  let rgb = hexToRgb(hex); let alpha = 1;
  for (const m of Array.from(k.children)) {
    const val = num(m, 'val') / 100000;
    if (m.localName === 'alpha') alpha = val;
    else if (m.localName === 'lumMod' || m.localName === 'lumOff') { const hsl = rgbToHsl(rgb); hsl[2] = m.localName === 'lumMod' ? hsl[2] * val : Math.min(1, hsl[2] + val); rgb = hslToRgb(hsl); }
    else if (m.localName === 'tint') rgb = rgb.map((x) => x + (255 - x) * (1 - val));
    else if (m.localName === 'shade') rgb = rgb.map((x) => x * val);
    else if (m.localName === 'satMod') { const hsl = rgbToHsl(rgb); hsl[1] = Math.min(1, hsl[1] * val); rgb = hslToRgb(hsl); }
  }
  const [r, g, b] = rgb.map((x) => Math.max(0, Math.min(255, Math.round(x))));
  return alpha < 1 ? `rgba(${r},${g},${b},${alpha.toFixed(2)})` : `rgb(${r},${g},${b})`;
}

// ------------------------------------------------------------------ fills and lines
/** CSS `background` for a fill inside `pr` (spPr, bgPr, tcPr …); `undefined` = not set here, `'none'` = no fill. */
async function fillOf(pr: Element | null | undefined, c: Ctx, part: Part, phClr?: string | null): Promise<string | undefined> {
  if (!pr) return undefined;
  for (const f of Array.from(pr.children)) {
    if (f.localName === 'noFill') return 'none';
    if (f.localName === 'solidFill') return colorOf(f, c, phClr) ?? undefined;
    if (f.localName === 'gradFill') {
      const stops = kids(f, 'gs').map((g) => ({ pos: num(g, 'pos') / 1000, col: colorOf(g, c, phClr) })).filter((s) => s.col).sort((a, b) => a.pos - b.pos);
      if (!stops.length) return undefined;
      if (stops.length === 1) return stops[0].col!;
      const lin = child(f, 'lin'); const ang = lin ? num(lin, 'ang') / 60000 : 90;
      const css = stops.map((s) => `${s.col} ${s.pos}%`).join(',');
      return child(f, 'path') ? `radial-gradient(circle,${css})` : `linear-gradient(${ang + 90}deg,${css})`;
    }
    if (f.localName === 'blipFill') {
      const src = await pictureUrl(child(f, 'blip'), c, part);
      if (!src) return undefined;
      return child(f, 'tile') ? `url('${src}') repeat` : `url('${src}') center / 100% 100% no-repeat`;
    }
    if (f.localName === 'pattFill') return colorOf(child(f, 'fgClr'), c, phClr) ?? undefined;
  }
  return undefined;
}
async function pictureUrl(blip: Element | null | undefined, c: Ctx, part: Part) {
  const id = rid(blip, 'embed'); const r = id ? part.rels.get(id) : null;
  const url = r?.target ? await imageUrl(c.files, r.target, c.urls) : null;
  const change = blip && child(blip, 'clrChange'); const grey = blip && child(blip, 'grayscl');
  if (!url || (!change && !grey)) return url;
  const key = `${r!.target}|${change ? colorOf(child(change, 'clrFrom'), c) : ''}|${grey ? 'g' : ''}`;
  let done = recoloured.get(c.files); if (!done) recoloured.set(c.files, (done = new Map()));
  if (!done.has(key)) done.set(key, recolour(url, change ?? null, !!grey, c));
  return done.get(key)!;
}
const recoloured = new WeakMap<Files, Map<string, Promise<string>>>();
async function recolour(url: string, change: Element | null, grey: boolean, c: Ctx): Promise<string> {
  // PowerPoint's "Set Transparent Color" (one colour of the picture becomes see-through) and "Grayscale"
  try {
    const img = new Image(); img.src = url; await img.decode();
    const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const g = cv.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height); const px = d.data;
    const from = change ? colorOf(child(change, 'clrFrom'), c) : null; const m = from && /(\d+),(\d+),(\d+)/.exec(from);
    const [fr, fg, fb] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [-999, -999, -999];
    const tol = 40; // pictures saved as JPEG are never exactly the colour picked
    for (let k = 0; k < px.length; k += 4) {
      if (m && Math.abs(px[k] - fr) <= tol && Math.abs(px[k + 1] - fg) <= tol && Math.abs(px[k + 2] - fb) <= tol) px[k + 3] = 0;
      else if (grey) { const y = 0.299 * px[k] + 0.587 * px[k + 1] + 0.114 * px[k + 2]; px[k] = px[k + 1] = px[k + 2] = y; }
    }
    g.putImageData(d, 0, 0);
    const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, 'image/png'));
    if (!blob) return url;
    const out = URL.createObjectURL(blob); c.urls.push(out); return out;
  } catch { return url; }
}
/** CSS for an outline: width (in cqw) and colour, or null for no line. */
function lineOf(spPr: Element | null, style: Element | null, c: Ctx): { w: number; col: string; dash: boolean } | null {
  const ln = spPr ? child(spPr, 'ln') : null;
  if (ln && child(ln, 'noFill')) return null;
  let col = ln ? colorOf(child(ln, 'solidFill'), c) : null;
  let w = ln?.getAttribute('w') ? num(ln, 'w') : null;
  const ref = style ? child(style, 'lnRef') : null;
  if (!col && ref && num(ref, 'idx') > 0) { col = colorOf(ref, c); w ??= c.theme.lines[num(ref, 'idx') - 1] ?? 9525; }
  if (!col) return null;
  const dash = !!ln && kids(ln, 'prstDash').some((d) => d.getAttribute('val') !== 'solid');
  return { w: Math.max(((w ?? 9525) / c.W) * 100, 0.06), col, dash };
}

// ------------------------------------------------------------------ geometry
function boxOf(xfrm: Element | null | undefined): Box | null {
  const o = xfrm && child(xfrm, 'off'); const e = xfrm && child(xfrm, 'ext');
  if (!o || !e) return null;
  return { x: num(o, 'x'), y: num(o, 'y'), w: num(e, 'cx'), h: num(e, 'cy') };
}
/** Simple shapes as polygons in a 0…1 box. */
const POLY: Record<string, number[][]> = {
  triangle: [[0.5, 0], [1, 1], [0, 1]], rtTriangle: [[0, 0], [1, 1], [0, 1]], diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
  parallelogram: [[0.25, 0], [1, 0], [0.75, 1], [0, 1]], trapezoid: [[0.25, 0], [0.75, 0], [1, 1], [0, 1]],
  pentagon: [[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]], hexagon: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]],
  octagon: [[0.29, 0], [0.71, 0], [1, 0.29], [1, 0.71], [0.71, 1], [0.29, 1], [0, 0.71], [0, 0.29]],
  rightArrow: [[0, 0.25], [0.7, 0.25], [0.7, 0], [1, 0.5], [0.7, 1], [0.7, 0.75], [0, 0.75]], leftArrow: [[1, 0.25], [0.3, 0.25], [0.3, 0], [0, 0.5], [0.3, 1], [0.3, 0.75], [1, 0.75]],
  upArrow: [[0.25, 1], [0.25, 0.3], [0, 0.3], [0.5, 0], [1, 0.3], [0.75, 0.3], [0.75, 1]], downArrow: [[0.25, 0], [0.25, 0.7], [0, 0.7], [0.5, 1], [1, 0.7], [0.75, 0.7], [0.75, 0]],
  homePlate: [[0, 0], [0.8, 0], [1, 0.5], [0.8, 1], [0, 1]], chevron: [[0, 0], [0.8, 0], [1, 0.5], [0.8, 1], [0, 1], [0.2, 0.5]],
  star5: [[0.5, 0], [0.61, 0.35], [0.98, 0.35], [0.68, 0.57], [0.79, 0.91], [0.5, 0.7], [0.21, 0.91], [0.32, 0.57], [0.02, 0.35], [0.39, 0.35]],
  plus: [[0.35, 0], [0.65, 0], [0.65, 0.35], [1, 0.35], [1, 0.65], [0.65, 0.65], [0.65, 1], [0.35, 1], [0.35, 0.65], [0, 0.65], [0, 0.35], [0.35, 0.35]],
  flowChartDecision: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
};
/** Free-form shape (custGeom) → SVG path in the shape's own box (0…w, 0…h in EMU). */
function customPath(geo: Element, bw: number, bh: number) {
  let d = '';
  for (const p of kids(geo, 'path')) {
    const pw = num(p, 'w', bw) || bw, ph = num(p, 'h', bh) || bh; const sx = bw / pw, sy = bh / ph;
    const pt = (e: Element) => `${(num(e, 'x') * sx).toFixed(0)} ${(num(e, 'y') * sy).toFixed(0)}`;
    let cur = [0, 0];
    for (const cmd of Array.from(p.children)) {
      const pts = kids(cmd, 'pt');
      if (cmd.localName === 'moveTo') { d += `M${pt(pts[0])}`; cur = [num(pts[0], 'x') * sx, num(pts[0], 'y') * sy]; }
      else if (cmd.localName === 'lnTo') { d += `L${pt(pts[0])}`; cur = [num(pts[0], 'x') * sx, num(pts[0], 'y') * sy]; }
      else if (cmd.localName === 'cubicBezTo') { d += `C${pts.map(pt).join(' ')}`; const l = pts[pts.length - 1]; cur = [num(l, 'x') * sx, num(l, 'y') * sy]; }
      else if (cmd.localName === 'quadBezTo') { d += `Q${pts.map(pt).join(' ')}`; const l = pts[pts.length - 1]; cur = [num(l, 'x') * sx, num(l, 'y') * sy]; }
      else if (cmd.localName === 'arcTo') {
        const wr = num(cmd, 'wR') * sx, hr = num(cmd, 'hR') * sy, st = num(cmd, 'stAng') / 60000 * Math.PI / 180, sw = num(cmd, 'swAng') / 60000 * Math.PI / 180;
        const cx = cur[0] - wr * Math.cos(st), cy = cur[1] - hr * Math.sin(st);
        const ex = cx + wr * Math.cos(st + sw), ey = cy + hr * Math.sin(st + sw);
        d += `A${wr.toFixed(0)} ${hr.toFixed(0)} 0 ${Math.abs(sw) > Math.PI ? 1 : 0} ${sw > 0 ? 1 : 0} ${ex.toFixed(0)} ${ey.toFixed(0)}`; cur = [ex, ey];
      } else if (cmd.localName === 'close') d += 'Z';
    }
  }
  return d;
}

// ------------------------------------------------------------------ text styles
type Lvl = Element | null;
/** The list-style levels that apply to a paragraph, strongest first. */
function levelChain(lists: (Element | null)[], lvl: number): Lvl[] {
  return lists.map((l) => (l ? kids(l, `lvl${lvl + 1}pPr`)[0] ?? null : null));
}
const pick = (chain: Lvl[], a: string) => { for (const l of chain) { const v = l?.getAttribute(a); if (v != null) return v; } return null; };
const pickChild = (chain: Lvl[], name: string) => { for (const l of chain) { const k = l && child(l, name); if (k) return k; } return null; };
const pickDef = (chain: Lvl[], a: string) => { for (const l of chain) { const d = l && child(l, 'defRPr'); const v = d?.getAttribute(a); if (v != null) return v; } return null; };
const pickDefChild = (chain: Lvl[], name: string) => { for (const l of chain) { const d = l && child(l, 'defRPr'); const k = d && child(d, name); if (k) return k; } return null; };

function fontName(tf: string | null, c: Ctx) {
  if (!tf) return null;
  if (tf.startsWith('+mj')) return c.theme.major; if (tf.startsWith('+mn')) return c.theme.minor;
  return tf;
}
const fontCss = (f: string | null) => (f ? `font-family:'${f.replace(/'/g, '')}',Calibri,Arial,sans-serif` : '');
function roman(n: number) { const r: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]; let s = ''; for (const [v, t] of r) while (n >= v) { s += t; n -= v; } return s; }
function autoNum(type: string, n: number) {
  const [, kind, tail] = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(.*)$/.exec(type) ?? [, 'arabic', 'Period'];
  const v = kind === 'alphaLc' ? String.fromCharCode(96 + ((n - 1) % 26) + 1) : kind === 'alphaUc' ? String.fromCharCode(64 + ((n - 1) % 26) + 1)
    : kind === 'romanLc' ? roman(n) : kind === 'romanUc' ? roman(n).toUpperCase() : String(n);
  return tail === 'ParenR' ? `${v})` : tail === 'ParenBoth' ? `(${v})` : tail === 'Plain' ? v : `${v}.`;
}

/** Text of a shape as HTML. `lists` = list styles from strongest (the shape's own) to weakest (master / defaults). */
function runShadow(rPr: Element | null, c: Ctx, glow?: { r: number; col: string } | null) {
  const eff = rPr && child(rPr, 'effectLst'); const parts: string[] = [];
  const sh = shadowOf(eff, c); if (sh) parts.push(sh);
  const g = glowOf(eff, c) ?? glow; if (g) parts.push(`0 0 ${(g.r / 2).toFixed(3)}cqw ${g.col}`, `0 0 ${g.r.toFixed(3)}cqw ${g.col}`);
  return parts.length ? `text-shadow:${parts.join(',')}` : '';
}
function textHtml(txBody: Element, lists: (Element | null)[], c: Ctx, o: { fontColor?: string | null; cellColor?: string | null; scale: number; spacing: number; algn?: string; nowrap?: boolean; glow?: { r: number; col: string } | null }) {
  const pt = (v: number) => (v / (c.W / 12700)) * 100; // points → cqw
  let html = ''; const counters: number[] = [];
  let pi = -1;
  for (const p of kids(txBody, 'p')) {
    pi++;
    const pPr = child(p, 'pPr'); const lvl = num(pPr, 'lvl');
    const chain: Lvl[] = [pPr, ...levelChain(lists, lvl)];
    const algn = pick(chain.slice(0, 2), 'algn') ?? o.algn ?? pick(chain, 'algn') ?? 'l';
    const marL = Number(pick(chain, 'marL') ?? 0), indent = Number(pick(chain, 'indent') ?? 0);
    const defSz = Number(pickDef(chain, 'sz') ?? 1800) * o.scale;
    const lnPct = pickChild(chain, 'lnSpc'); const spcBef = pickChild(chain, 'spcBef'); const spcAft = pickChild(chain, 'spcAft');
    const lineH = lnPct && child(lnPct, 'spcPct') ? (num(child(lnPct, 'spcPct'), 'val') / 100000) * (1 - o.spacing) * 1.2 : 1.2 * (1 - o.spacing);
    const space = (e: Element | null) => { if (!e) return 0; const pc = child(e, 'spcPct'); const ps = child(e, 'spcPts'); return pc ? (num(pc, 'val') / 100000) * pt(defSz / 100) : ps ? pt(num(ps, 'val') / 100) : 0; };
    // runs
    let runs = ''; let firstSize = defSz; let firstColor: string | null = null; let firstFont: string | null = null; let any = false;
    for (const r of Array.from(p.children)) {
      if (r.localName === 'br') { runs += '<br>'; continue; }
      if (r.localName !== 'r' && r.localName !== 'fld') continue;
      const rPr = child(r, 'rPr');
      let t = child(r, 't')?.textContent ?? '';
      if (r.localName === 'fld' && r.getAttribute('type') === 'slidenum') t = String(c.slideNo);
      const sz = (rPr?.getAttribute('sz') ? num(rPr, 'sz') * o.scale : defSz);
      const b = rPr?.getAttribute('b') ?? pickDef(chain, 'b'); const i = rPr?.getAttribute('i') ?? pickDef(chain, 'i');
      const u = rPr?.getAttribute('u') ?? pickDef(chain, 'u'); const strike = rPr?.getAttribute('strike') ?? pickDef(chain, 'strike');
      const col = colorOf(rPr && child(rPr, 'solidFill'), c) ?? o.cellColor ?? colorOf(pickDefChild(chain, 'solidFill'), c) ?? o.fontColor ?? null;
      const font = fontName(rPr && child(rPr, 'latin')?.getAttribute('typeface') || null, c) ?? fontName(pickDefChild(chain, 'latin')?.getAttribute('typeface') ?? null, c);
      const caps = rPr?.getAttribute('cap') ?? pickDef(chain, 'cap'); const base = Number(rPr?.getAttribute('baseline') ?? 0);
      const hl = rPr && colorOf(child(rPr, 'highlight'), c);
      const st = [`font-size:${pt(sz / 100).toFixed(3)}cqw`, b === '1' ? 'font-weight:700' : b === '0' ? 'font-weight:400' : '', i === '1' ? 'font-style:italic' : i === '0' ? 'font-style:normal' : '',
        u && u !== 'none' ? 'text-decoration:underline' : '', strike && strike !== 'noStrike' ? 'text-decoration:line-through' : '', col ? `color:${col}` : '', fontCss(font),
        caps === 'all' ? 'text-transform:uppercase' : caps === 'small' ? 'font-variant:small-caps' : '', base ? `vertical-align:${base > 0 ? 'super' : 'sub'};font-size:${pt(sz / 100 * 0.65).toFixed(3)}cqw` : '',
        runShadow(rPr, c, o.glow), hl ? `background:${hl}` : '', rPr?.getAttribute('spc') ? `letter-spacing:${pt(num(rPr, 'spc') / 100).toFixed(3)}cqw` : ''].filter(Boolean).join(';');
      if (!any) { firstSize = sz; firstColor = col; firstFont = font; any = true; }
      const link = rPr && child(rPr, 'hlinkClick');
      runs += `<span style="${st}">${esc(t)}</span>`;
      void link;
    }
    // bullet
    let bullet = '';
    const hasText = runs.replace(/<[^>]+>/g, '').trim() !== '';
    if (hasText && !pickChild(chain.slice(0, 1), 'buNone')) {
      const firstBu = chain.find((l) => l && (child(l, 'buNone') || child(l, 'buChar') || child(l, 'buAutoNum') || child(l, 'buBlip')));
      const kind = firstBu ? (child(firstBu, 'buChar') ? 'char' : child(firstBu, 'buAutoNum') ? 'num' : child(firstBu, 'buBlip') ? 'char' : 'none') : 'none';
      const szPct = pickChild(chain, 'buSzPct'); const bsz = firstSize * (szPct ? num(szPct, 'val') / 100000 : 1);
      const bcol = colorOf(pickChild(chain, 'buClr'), c) ?? firstColor ?? o.fontColor ?? null;
      const bfont = pickChild(chain, 'buFont')?.getAttribute('typeface') ?? null;
      while (counters.length > lvl + 1) counters.pop();
      if (kind === 'num') {
        const an = child(firstBu!, 'buAutoNum')!; counters[lvl] = (counters[lvl] ?? (num(an, 'startAt', 1) - 1)) + 1;
        bullet = autoNum(an.getAttribute('type') ?? 'arabicPeriod', counters[lvl]);
      } else if (kind === 'char') {
        let ch = child(firstBu!, 'buChar')?.getAttribute('char') ?? '•';
        if (bfont && /wingdings|symbol/i.test(bfont)) ch = ({ '§': '■', 'Ø': '➢', 'ü': '✓', 'l': '●', 'n': '■', 'q': '❑', 'v': '❖', 'Ÿ': '•', '': '•', 'o': '○' } as Record<string, string>)[ch] ?? '•';
        bullet = ch; counters[lvl] = 0;
      }
      if (bullet) bullet = `<span style="display:inline-block;min-width:${Math.max(0, -indent / c.W * 100).toFixed(3)}cqw;margin-left:${(indent / c.W * 100).toFixed(3)}cqw;font-size:${pt(bsz / 100).toFixed(3)}cqw;${bcol ? `color:${bcol};` : ''}${fontCss(bfont && !/wingdings|symbol/i.test(bfont) ? bfont : firstFont)}">${esc(bullet)}</span>`;
    }
    const empty = !hasText;
    const rtl = pick(chain, 'rtl') === '1';
    const tab = Number(pick(chain, 'defTabSz') ?? 914400) / c.W * 100;
    html += `<p data-p="${pi}" style="margin:0;white-space:${o.nowrap ? 'pre' : 'pre-wrap'};tab-size:${tab.toFixed(3)}cqw;${rtl ? 'direction:rtl;padding-right' : 'padding-left'}:${(marL / c.W * 100).toFixed(3)}cqw;${bullet ? '' : `text-indent:${(indent / c.W * 100).toFixed(3)}cqw;`}text-align:${({ ctr: 'center', r: rtl ? 'left' : 'right', just: 'justify', dist: 'justify' } as Record<string, string>)[algn] ?? (rtl ? 'right' : 'left')};`
      + `line-height:${lineH.toFixed(3)};margin-top:${space(spcBef).toFixed(3)}cqw;margin-bottom:${space(spcAft).toFixed(3)}cqw;font-size:${pt(firstSize / 100).toFixed(3)}cqw;${fontCss(firstFont)}">`
      + `${bullet}${empty ? '&#8203;' : runs}</p>`;
  }
  return html;
}

// ------------------------------------------------------------------ placeholders
type Ph = { type: string; idx: string | null };
const phOf = (el: Element): Ph | null => { const ph = kids(child(el, 'nvSpPr') ?? child(el, 'nvPicPr') ?? child(el, 'nvGraphicFramePr') ?? el, 'ph')[0]; return ph ? { type: ph.getAttribute('type') ?? 'body', idx: ph.getAttribute('idx') } : null; };
const MASTER_TYPE: Record<string, string> = { ctrTitle: 'title', subTitle: 'body', obj: 'body', body: 'body', title: 'title', dt: 'dt', ftr: 'ftr', sldNum: 'sldNum' };
function findPh(part: Part | null, ph: Ph, master = false): Element | null {
  if (!part) return null;
  const all = kids(part.doc, 'sp').filter((s) => phOf(s));
  if (!master && ph.idx != null) { const byIdx = all.find((s) => phOf(s)!.idx === ph.idx); if (byIdx) return byIdx; }
  const want = master ? MASTER_TYPE[ph.type] ?? 'body' : ph.type;
  return all.find((s) => phOf(s)!.type === want) ?? (master ? null : all.find((s) => (MASTER_TYPE[phOf(s)!.type] ?? 'body') === (MASTER_TYPE[want] ?? 'body') && !['dt', 'ftr', 'sldNum'].includes(phOf(s)!.type)) ?? null);
}
const styleList = (master: Part, kind: 'titleStyle' | 'bodyStyle' | 'otherStyle') => kids(master.doc, 'txStyles')[0] ? child(kids(master.doc, 'txStyles')[0], kind) : null;

// ------------------------------------------------------------------ shapes
async function drawTree(tree: Element, c: Ctx, part: Part, layer: 'master' | 'layout' | 'slide' | 'diagram', tx: Tx, defaultText: Element | null): Promise<string> {
  let out = '';
  for (let el of Array.from(tree.children)) {
    if (el.localName === 'AlternateContent') { const alt = child(el, 'Fallback') ?? child(el, 'Choice'); el = alt?.firstElementChild ?? el; if (!alt) continue; }
    if (el.localName === 'grpSp') {
      const x = child(child(el, 'grpSpPr') ?? el, 'xfrm'); const b = boxOf(x);
      const co = x && child(x, 'chOff'), ce = x && child(x, 'chExt');
      const sub: Tx = b && co && ce && num(ce, 'cx') && num(ce, 'cy')
        ? (k) => { const sx = b.w / num(ce, 'cx'), sy = b.h / num(ce, 'cy'); return tx({ x: b.x + (k.x - num(co, 'x')) * sx, y: b.y + (k.y - num(co, 'y')) * sy, w: k.w * sx, h: k.h * sy }); }
        : tx;
      const inner = await drawTree(el, c, part, layer, sub, defaultText);
      out += layer === 'slide' ? `<div${sid(el, layer)} style="position:absolute;inset:0">${inner}</div>` : inner;
    } else if (el.localName === 'sp' || el.localName === 'cxnSp') out += await drawShape(el, c, part, layer, tx, defaultText);
    else if (el.localName === 'pic') out += await drawPic(el, c, part, layer, tx);
    else if (el.localName === 'graphicFrame') out += await drawFrame(el, c, part, layer, tx);
  }
  return out;
}

/** ` data-spid="…"` on slide shapes, so animations can find them */
function sid(el: Element, layer: string) {
  if (layer !== 'slide') return '';
  const id = (el.firstElementChild && child(el.firstElementChild, 'cNvPr'))?.getAttribute('id');
  return id ? ` data-spid="${esc(id)}"` : '';
}

function place(b: Box, c: Ctx, rot = 0, flipH = false, flipV = false) {
  const tr = [rot ? `rotate(${rot}deg)` : '', flipH ? 'scaleX(-1)' : '', flipV ? 'scaleY(-1)' : ''].filter(Boolean).join(' ');
  return `position:absolute;left:${(b.x / c.W * 100).toFixed(4)}%;top:${(b.y / c.H * 100).toFixed(4)}%;width:${(b.w / c.W * 100).toFixed(4)}%;height:${(b.h / c.H * 100).toFixed(4)}%;${tr ? `transform:${tr};` : ''}`;
}

async function drawShape(el: Element, c: Ctx, part: Part, layer: string, tx: Tx, defaultText: Element | null): Promise<string> {
  const ph = phOf(el);
  if (ph && layer !== 'slide') return ''; // placeholders of the master / layout are only shown through the slide's own ones
  const spPr = child(el, 'spPr'); const style = child(el, 'style');
  const lay = ph ? findPh(c.layout, ph) : null; const mas = ph ? findPh(c.master, ph, true) : null;
  const xfrm = spPr && child(spPr, 'xfrm');
  let b = boxOf(xfrm) ?? boxOf(lay && child(child(lay, 'spPr') ?? lay, 'xfrm')) ?? boxOf(mas && child(child(mas, 'spPr') ?? mas, 'xfrm'));
  if (!b) return '';
  b = tx(b);
  const rotSrc = xfrm ?? null; const rot = num(rotSrc, 'rot') / 60000; const flipH = rotSrc?.getAttribute('flipH') === '1'; const flipV = rotSrc?.getAttribute('flipV') === '1';
  // fill & line (the slide's own, else the layout / master placeholder's, else the shape style)
  let fill = await fillOf(spPr, c, part);
  if (fill === undefined && lay) fill = await fillOf(child(lay, 'spPr'), c, c.layout!);
  if (fill === undefined && mas) fill = await fillOf(child(mas, 'spPr'), c, c.master);
  const fillRef = style && child(style, 'fillRef');
  if (fill === undefined && fillRef && num(fillRef, 'idx') > 0) fill = (await themeFill(c, num(fillRef, 'idx'), colorOf(fillRef, c))) ?? colorOf(fillRef, c) ?? undefined;
  const line = el.localName === 'cxnSp' || !(spPr && child(spPr, 'ln') && child(child(spPr, 'ln')!, 'noFill')) ? lineOf(spPr, style, c) : null;
  const geo = spPr && (child(spPr, 'prstGeom') ?? child(spPr, 'custGeom'));
  const prst = geo?.localName === 'prstGeom' ? geo.getAttribute('prst') ?? 'rect' : geo ? 'custom' : 'rect';
  const pos = place(b, c, rot, flipH, flipV);
  let shapeHtml = '';
  const bg = fill && fill !== 'none' ? fill : '';
  const isLine = el.localName === 'cxnSp' || ['line', 'straightConnector1'].includes(prst) || /^(bent|curved)Connector/.test(prst);
  if (isLine) {
    if (!line) return '';
    const ln = spPr && child(spPr, 'ln');
    const tail = ln && child(ln, 'tailEnd')?.getAttribute('type'); const head = ln && child(ln, 'headEnd')?.getAttribute('type');
    const W = b.w / c.W * 100, Hh = b.h / c.W * 100; // in cqw
    const arrow = (x: number, y: number, ang: number) => { const hw = Math.max(line.w * 2.5, 0.35), ln = hw * 1.8;
      return `<span style="position:absolute;left:${x.toFixed(3)}cqw;top:${y.toFixed(3)}cqw;width:0;height:0;transform:rotate(${ang}rad)"><span style="position:absolute;left:-${ln.toFixed(3)}cqw;top:-${hw.toFixed(3)}cqw;width:0;height:0;`
        + `border-top:${hw.toFixed(3)}cqw solid transparent;border-bottom:${hw.toFixed(3)}cqw solid transparent;border-left:${ln.toFixed(3)}cqw solid ${line.col}"></span></span>`; };
    const seg = (x1: number, y1: number, x2: number, y2: number) => { const L = Math.hypot(x2 - x1, y2 - y1); const a = Math.atan2(y2 - y1, x2 - x1);
      return `<span style="position:absolute;left:${x1.toFixed(3)}cqw;top:${y1.toFixed(3)}cqw;width:${L.toFixed(3)}cqw;height:0;border-top:${line.w.toFixed(3)}cqw ${line.dash ? 'dashed' : 'solid'} ${line.col};margin-top:-${(line.w / 2).toFixed(3)}cqw;transform-origin:0 ${(line.w / 2).toFixed(3)}cqw;transform:rotate(${a}rad)"></span>`; };
    const pts: [number, number][] = prst.startsWith('bentConnector') ? [[0, 0], [W / 2, 0], [W / 2, Hh], [W, Hh]] : [[0, 0], [W, Hh]];
    for (let i = 1; i < pts.length; i++) shapeHtml += seg(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    const n = pts.length;
    if (tail && tail !== 'none') shapeHtml += arrow(pts[n - 1][0], pts[n - 1][1], Math.atan2(pts[n - 1][1] - pts[n - 2][1], pts[n - 1][0] - pts[n - 2][0]));
    if (head && head !== 'none') shapeHtml += arrow(0, 0, Math.atan2(pts[0][1] - pts[1][1], pts[0][0] - pts[1][0]));
  } else if (prst === 'rect' || prst === 'roundRect' || prst === 'ellipse' || prst === 'flowChartProcess' || prst === 'snipRoundRect' || prst === 'round2SameRect') {
    const adj = geo ? kids(geo, 'gd').find((g) => g.getAttribute('name') === 'adj') : null;
    const radius = prst === 'ellipse' ? '50%' : prst === 'roundRect' || prst === 'round2SameRect' ? `${(Math.min(b.w, b.h) * ((adj ? Number((adj.getAttribute('fmla') ?? 'val 16667').split(' ')[1]) : 16667) / 100000) / c.W * 100).toFixed(3)}cqw` : '0';
    if (bg || line) shapeHtml = `<div style="position:absolute;inset:0;${bg ? `background:${bg};` : ''}${line ? `border:${line.w.toFixed(3)}cqw ${line.dash ? 'dashed' : 'solid'} ${line.col};` : ''}border-radius:${radius};box-sizing:border-box"></div>`;
  } else {
    const d = prst === 'custom' ? customPath(geo!, b.w, b.h) : (POLY[prst] ? `M${POLY[prst].map(([x, y]) => `${(x * b.w).toFixed(0)} ${(y * b.h).toFixed(0)}`).join('L')}Z` : `M0 0L${b.w} 0L${b.w} ${b.h}L0 ${b.h}Z`);
    let paint = bg;
    let defs = '';
    if (bg.startsWith('url(')) { const u = /url\('([^']+)'\)/.exec(bg)![1]; defs = `<defs><pattern id="p${c.urls.length}${Math.round(b.x)}" patternUnits="userSpaceOnUse" width="${b.w}" height="${b.h}"><image href="${u}" width="${b.w}" height="${b.h}" preserveAspectRatio="none"/></pattern></defs>`; paint = `url(#p${c.urls.length}${Math.round(b.x)})`; }
    else if (bg.includes('gradient')) { const m = /(rgba?\([^)]+\))/.exec(bg); paint = m ? m[1] : 'none'; }
    if (paint || line) shapeHtml = `<svg viewBox="0 0 ${Math.max(b.w, 1)} ${Math.max(b.h, 1)}" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible">${defs}<path d="${d}" fill="${paint || 'none'}" ${line ? `stroke="${line.col}" vector-effect="non-scaling-stroke" style="stroke-width:${line.w}cqw"` : ''}/></svg>`;
  }
  // text
  const txBody = child(el, 'txBody');
  let text = '';
  if (txBody && kids(txBody, 't').some((t) => (t.textContent ?? '').trim()) || (txBody && kids(txBody, 'fld').length)) {
    const kind = ph ? (['title', 'ctrTitle'].includes(ph.type) ? 'titleStyle' : ['body', 'subTitle', 'obj'].includes(ph.type) ? 'bodyStyle' : 'otherStyle') : 'otherStyle';
    const lists = [child(txBody!, 'lstStyle'), lay && child(child(lay, 'txBody') ?? lay, 'lstStyle'), mas && child(child(mas, 'txBody') ?? mas, 'lstStyle'),
      ph ? styleList(c.master, kind) : null, ph ? null : defaultText];
    const bodyPr = [child(txBody!, 'bodyPr'), lay && child(child(lay, 'txBody') ?? lay, 'bodyPr'), mas && child(child(mas, 'txBody') ?? mas, 'bodyPr')];
    const bp = (a: string) => { for (const e of bodyPr) { const v = e?.getAttribute(a); if (v != null) return v; } return null; };
    const anchor = bp('anchor') ?? 't';
    const fit = kids(child(txBody!, 'bodyPr') ?? txBody!, 'normAutofit')[0];
    const scale = fit ? num(fit, 'fontScale', 100000) / 100000 : 1; const spacing = fit ? num(fit, 'lnSpcReduction') / 100000 : 0;
    const fontRef = style && child(style, 'fontRef'); const fontColor = fontRef ? colorOf(fontRef, c) : null;
    const ins = (a: string, d: number) => ((Number(bp(a) ?? d)) / c.W * 100).toFixed(3);
    const vert = bp('vert'); const wrap = bp('wrap') !== 'none';
    text = `<div style="position:absolute;inset:0;display:flex;flex-direction:column;justify-content:${anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start'};`
      + `padding:${ins('tIns', 45720)}cqw ${ins('rIns', 91440)}cqw ${ins('bIns', 45720)}cqw ${ins('lIns', 91440)}cqw;box-sizing:border-box;${wrap ? 'overflow-wrap:break-word' : 'white-space:nowrap'};`
      + `${vert === 'vert' || vert === 'eaVert' ? 'writing-mode:vertical-rl;' : vert === 'vert270' ? 'writing-mode:vertical-rl;transform:rotate(180deg);' : ''}${fontCss(c.theme.minor)};color:${colorOf(null, c) ?? (c.theme.colors[c.clrMap.tx1 ?? 'dk1'] ? `#${c.theme.colors[c.clrMap.tx1 ?? 'dk1']}` : '#000')}">`
      + textHtml(txBody!, lists, c, { fontColor, scale, spacing, algn: !ph && style ? 'ctr' : undefined, nowrap: !wrap, glow: !bg ? glowOf(spPr && child(spPr, 'effectLst'), c) : null }) + '</div>';
  }
  if (!shapeHtml && !text) return '';
  // text is not flipped with the shape
  const unflip = flipH || flipV ? `transform:${flipH ? 'scaleX(-1)' : ''} ${flipV ? 'scaleY(-1)' : ''};` : '';
  const eff = spPr && child(spPr, 'effectLst'); const sh = bg ? shadowOf(eff, c) : null; const gl = bg ? glowOf(eff, c) : null;
  const filt = [sh ? `drop-shadow(${sh})` : '', gl ? `drop-shadow(0 0 ${gl.r.toFixed(3)}cqw ${gl.col})` : ''].filter(Boolean).join(' ');
  return `<div${sid(el, layer)} style="${pos}${filt ? `filter:${filt};` : ''}">${shapeHtml}${text ? (unflip ? text.replace('<div style="', `<div style="${unflip}`) : text) : ''}</div>`;
}

/** Drop shadow (outerShdw) of an effect list, as CSS drop-shadow / text-shadow parts in cqw. */
function shadowOf(eff: Element | null | undefined, c: Ctx) {
  const sh = eff && child(eff, 'outerShdw'); if (!sh) return null;
  const col = colorOf(sh, c); if (!col) return null;
  const d = num(sh, 'dist') / c.W * 100, a = num(sh, 'dir') / 60000 * Math.PI / 180, blur = num(sh, 'blurRad') / c.W * 100;
  return `${(d * Math.cos(a)).toFixed(3)}cqw ${(d * Math.sin(a)).toFixed(3)}cqw ${blur.toFixed(3)}cqw ${col}`;
}
/** Glow around a shape or its text */
function glowOf(eff: Element | null | undefined, c: Ctx) {
  const g = eff && child(eff, 'glow'); if (!g) return null;
  const col = colorOf(g, c); if (!col) return null;
  return { r: num(g, 'rad') / c.W * 100, col };
}
const ROUND = new Set(['ellipse', 'flowChartConnector', 'flowChartMagneticTape', 'donut', 'pie', 'chord']);

async function drawPic(el: Element, c: Ctx, part: Part, layer: string, tx: Tx): Promise<string> {
  const ph = phOf(el); if (ph && layer !== 'slide') return '';
  const spPr = child(el, 'spPr'); const xfrm = spPr && child(spPr, 'xfrm');
  const lay = ph ? findPh(c.layout, ph) : null;
  let b = boxOf(xfrm) ?? boxOf(lay && child(child(lay, 'spPr') ?? lay, 'xfrm')); if (!b) return '';
  b = tx(b);
  const bf = child(el, 'blipFill'); const src = await pictureUrl(bf && child(bf, 'blip'), c, part);
  if (!src) return '';
  const sr = bf && child(bf, 'srcRect'); const l = num(sr, 'l') / 1000, t = num(sr, 't') / 1000, r = num(sr, 'r') / 1000, bo = num(sr, 'b') / 1000;
  const w = 100 / Math.max(0.01, (100 - l - r) / 100), h = 100 / Math.max(0.01, (100 - t - bo) / 100);
  const geo = spPr && child(spPr, 'prstGeom')?.getAttribute('prst');
  const line = lineOf(spPr, child(el, 'style'), c);
  // a picture style's 3D camera can tilt the picture a little
  const cam = spPr && kids(spPr, 'camera')[0]; const camRot = cam ? num(child(cam, 'rot'), 'rev') / 60000 : 0;
  const rot = num(xfrm, 'rot') / 60000 + (camRot ? (camRot > 180 ? camRot - 360 : camRot) * -1 : 0);
  const media = await mediaHtml(el, c, part, src);
  const amt = kids(bf ?? el, 'alphaModFix')[0]; const opacity = amt ? num(amt, 'amt', 100000) / 100000 : 1;
  const eff = spPr && child(spPr, 'effectLst'); const shadow = shadowOf(eff, c); const glow = glowOf(eff, c);
  const filter = [shadow ? `drop-shadow(${shadow})` : '', glow ? `drop-shadow(0 0 ${glow.r.toFixed(3)}cqw ${glow.col})` : ''].filter(Boolean).join(' ');
  const shape = geo && ROUND.has(geo) ? 'border-radius:50%;' : geo === 'roundRect' ? 'border-radius:8%;'
    : geo && POLY[geo] ? `clip-path:polygon(${POLY[geo].map(([x, y]) => `${x * 100}% ${y * 100}%`).join(',')});` : '';
  const fill = line && !shape.startsWith('clip') ? `box-shadow:0 0 0 ${(line.w / 2).toFixed(3)}cqw ${line.col};` : '';
  return `<div${sid(el, layer)} style="${place(b, c, rot, xfrm?.getAttribute('flipH') === '1', xfrm?.getAttribute('flipV') === '1')}${opacity < 1 ? `opacity:${opacity.toFixed(2)};` : ''}${filter ? `filter:${filter};` : ''}">`
    + `<div style="position:absolute;inset:0;${media ? '' : 'overflow:hidden;'}${shape}${line ? `outline:${(line.w / 2).toFixed(3)}cqw solid ${line.col};outline-offset:-${(line.w / 2).toFixed(3)}cqw;` : ''}${fill}">`
    + `<img src="${src}" alt="" draggable="false" style="position:absolute;max-width:none;left:${(-l * w / 100).toFixed(3)}%;top:${(-t * h / 100).toFixed(3)}%;width:${w.toFixed(3)}%;height:${h.toFixed(3)}%;object-fit:fill">${media}</div></div>`;
}

const MEDIA: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', aac: 'audio/aac' };
/** A video or sound placed on the slide: played with the browser's own player on top of its picture. */
async function mediaHtml(el: Element, c: Ctx, part: Part, poster: string) {
  const nv = child(child(el, 'nvPicPr'), 'nvPr'); if (!nv) return '';
  const vf = child(nv, 'videoFile'), af = child(nv, 'audioFile');
  if (!vf && !af) return '';
  const ext14 = kids(nv, 'media')[0];
  const ids = [rid(ext14, 'embed'), rid(vf ?? af, 'link'), rid(vf ?? af, 'embed')].filter(Boolean) as string[];
  let url: string | null = null;
  for (const id of ids) {
    const t = part.rels.get(id)?.target; const ext = t?.split('.').pop()?.toLowerCase() ?? '';
    const f = t ? c.files.get(t) : null; if (!f || !MEDIA[ext]) continue;
    url = URL.createObjectURL(new Blob([(await f()) as BlobPart], { type: MEDIA[ext] })); c.urls.push(url); break;
  }
  if (!url) return '';
  return vf
    ? `<video src="${url}" poster="${poster}" controls playsinline preload="metadata" controlslist="nodownload" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000"></video>`
    : `<audio src="${url}" controls preload="metadata" controlslist="nodownload" style="position:absolute;left:50%;top:100%;transform:translateX(-50%);width:max(26cqw,100%);height:4cqw;margin-top:0.5cqw"></audio>`;
}

async function drawFrame(el: Element, c: Ctx, part: Part, layer: string, tx: Tx): Promise<string> {
  const tbl = kids(el, 'tbl')[0];
  const x = child(el, 'xfrm'); let b = boxOf(x); if (!b) return '';
  b = tx(b);
  if (!tbl) {
    // SmartArt: PowerPoint keeps a ready drawing of it next to the slide
    const dm = kids(el, 'relIds')[0]; const dId = dm && (Array.from(part.rels.entries()).find(([, r]) => r.type.endsWith('/diagramDrawing'))?.[0]);
    if (dm && dId) {
      const dp = await load(c.files, part.rels.get(dId)!.target);
      const t = dp && kids(dp.doc, 'spTree')[0];
      if (t && dp) { const base = b; return `<div${sid(el, layer)} style="position:absolute;inset:0">${await drawTree(t, c, dp, 'diagram', (k) => ({ x: base.x + k.x, y: base.y + k.y, w: k.w, h: k.h }), null)}</div>`; }
    }
    if (kids(el, 'chart').length) // charts are not drawn: a calm placeholder says so
      return `<div${sid(el, layer)} style="${place(b, c)}display:flex;flex-direction:column;align-items:center;justify-content:center;border:0.15cqw dashed rgba(100,116,139,.6);border-radius:0.6cqw;background:rgba(241,245,249,.7);color:#475569;font:600 1.6cqw/1.3 system-ui,sans-serif;text-align:center"><span>📊 Chart</span><span style="font-weight:400;font-size:1.2cqw">shown in PowerPoint</span></div>`;
    return '';
  }
  const cols = kids(child(tbl, 'tblGrid') ?? tbl, 'gridCol').map((g) => num(g, 'w'));
  const tw = cols.reduce((a, v) => a + v, 0) || b.w;
  const tblPr = child(tbl, 'tblPr'); const flag = (k: string) => tblPr?.getAttribute(k) === '1';
  const style = await tableStyle(c, child(tblPr, 'tableStyleId')?.textContent?.trim() ?? null);
  const other = styleList(c.master, 'otherStyle');
  const trs = kids(tbl, 'tr'); const nR = trs.length; const nC = cols.length;
  let rows = ''; let ri = 0;
  for (const tr of trs) {
    let cells = ''; let ci = 0;
    for (const tc of Array.from(tr.children).filter((k) => k.localName === 'tc')) {
      if (tc.getAttribute('hMerge') === '1' || tc.getAttribute('vMerge') === '1') { ci++; continue; }
      const tcPr = child(tc, 'tcPr');
      const span = num(tc, 'gridSpan', 1), rspan = num(tc, 'rowSpan', 1);
      // the parts of the table style that apply to this cell, weakest first
      const dataR = ri - (flag('firstRow') ? 1 : 0), dataC = ci - (flag('firstCol') ? 1 : 0);
      const parts: string[] = ['wholeTbl'];
      if (flag('bandRow') && dataR >= 0 && !(flag('lastRow') && ri === nR - 1)) parts.push(dataR % 2 === 0 ? 'band1H' : 'band2H');
      if (flag('bandCol') && dataC >= 0) parts.push(dataC % 2 === 0 ? 'band1V' : 'band2V');
      if (flag('firstCol') && ci === 0) parts.push('firstCol');
      if (flag('lastCol') && ci + span >= nC) parts.push('lastCol');
      if (flag('lastRow') && ri === nR - 1) parts.push('lastRow');
      if (flag('firstRow') && ri === 0) parts.push('firstRow');
      const ownFill = await fillOf(tcPr, c, part); let styleFill: string | undefined; let txtCol: string | null = null; let bold = false;
      const edge: Record<string, string> = {};
      const bdr = (ln: Element | null | undefined) => {
        if (!ln) return undefined; if (child(ln, 'noFill')) return 'none';
        const col = colorOf(child(ln, 'solidFill'), c); if (!col) return undefined;
        return `${Math.max(num(ln, 'w', 12700) / c.W * 100, 0.06).toFixed(3)}cqw ${ln.getAttribute('cmpd') === 'dbl' ? 'double' : 'solid'} ${col}`;
      };
      for (const name of parts) {
        const st = style?.[name]; if (!st) continue;
        const ts = child(st, 'tcStyle'); const tx = child(st, 'tcTxStyle');
        if (tx) { const col = colorOf(tx, c); if (col) txtCol = col; if (tx.getAttribute('b') === 'on') bold = true; }
        const f = child(ts, 'fill'); const fr = child(ts, 'fillRef');
        if (f) { const v = await fillOf(f, c, part); if (v !== undefined) styleFill = v; }
        else if (fr) { const v = (await themeFill(c, num(fr, 'idx'), colorOf(fr, c))) ?? colorOf(fr, c); if (v) styleFill = v; }
        const tb = child(ts, 'tcBdr');
        const side = (k: string) => { const e = child(tb, k); return e ? child(e, 'ln') ?? e : null; };
        const L = bdr(side(ci === 0 || name !== 'wholeTbl' ? 'left' : 'insideV')) ?? (ci > 0 ? bdr(side('insideV')) : undefined);
        const Rt = bdr(side(ci + span >= nC || name !== 'wholeTbl' ? 'right' : 'insideV')) ?? (ci + span < nC ? bdr(side('insideV')) : undefined);
        const T = bdr(side(ri === 0 || name !== 'wholeTbl' ? 'top' : 'insideH')) ?? (ri > 0 ? bdr(side('insideH')) : undefined);
        const B = bdr(side(ri + rspan >= nR || name !== 'wholeTbl' ? 'bottom' : 'insideH')) ?? (ri + rspan < nR ? bdr(side('insideH')) : undefined);
        if (L) edge.l = L; if (Rt) edge.r = Rt; if (T) edge.t = T; if (B) edge.b = B;
      }
      const fill = ownFill ?? styleFill;
      // borders set on the cell itself win
      const own = (k: string) => bdr(tcPr && child(tcPr, k));
      const bL = own('lnL') ?? edge.l ?? 'none', bR = own('lnR') ?? edge.r ?? 'none', bT = own('lnT') ?? edge.t ?? 'none', bB = own('lnB') ?? edge.b ?? 'none';
      const txb = child(tc, 'txBody');
      const inner = txb ? textHtml(txb, [child(txb, 'lstStyle'), other], c, { cellColor: txtCol, scale: 1, spacing: 0 }) : '';
      const pad = (a: string, d: number) => ((Number(tcPr?.getAttribute(a) ?? d)) / c.W * 100).toFixed(3);
      cells += `<td ${span > 1 ? `colspan="${span}"` : ''} ${rspan > 1 ? `rowspan="${rspan}"` : ''} style="width:${((cols[ci] ?? 0) / tw * 100).toFixed(2)}%;${fill && fill !== 'none' ? `background:${fill};` : ''}`
        + `padding:${pad('marT', 45720)}cqw ${pad('marR', 91440)}cqw ${pad('marB', 45720)}cqw ${pad('marL', 91440)}cqw;vertical-align:${({ ctr: 'middle', b: 'bottom' } as Record<string, string>)[tcPr?.getAttribute('anchor') ?? ''] ?? 'top'};`
        + `border-left:${bL};border-right:${bR};border-top:${bT};border-bottom:${bB};${bold ? 'font-weight:700;' : ''}${txtCol ? `color:${txtCol};` : ''}">${inner}</td>`;
      ci += span;
    }
    rows += `<tr style="height:${(num(tr, 'h') / c.W * 100).toFixed(3)}cqw">${cells}</tr>`; ri++;
  }
  return `<div${sid(el, layer)} style="${place(b, c)}height:auto"><table style="width:100%;border-collapse:collapse;table-layout:fixed;${fontCss(c.theme.minor)};color:#${c.theme.colors[c.clrMap.tx1 ?? 'dk1'] ?? '000000'}">${rows}</table></div>`;
}

// ------------------------------------------------------------------ backgrounds
async function background(c: Ctx, parts: Part[]): Promise<string> {
  for (const p of parts) {
    const bg = kids(p.doc, 'bg')[0]; if (!bg) continue;
    const pr = child(bg, 'bgPr');
    if (pr) { const f = await fillOf(pr, c, p); if (f && f !== 'none') return f; }
    const ref = child(bg, 'bgRef');
    if (ref) {
      const col = colorOf(ref, c); const idx = num(ref, 'idx');
      // 1001+ = the theme's background fill styles (often a gradient or picture of that colour)
      if (idx > 1000) {
        const th = await themePart(c, p); const list = th && kids(th.doc, 'bgFillStyleLst')[0];
        const style = list?.children[idx - 1001] ?? null;
        if (style) { const wrap = th!.doc.createElement('x'); wrap.appendChild(style.cloneNode(true)); const f = await fillOf(wrap, c, th!, col); if (f && f !== 'none') return f; }
      }
      if (col) return col;
    }
  }
  return '#ffffff';
}
/** A fill from the theme's list of fill styles (1–3: shapes, 1001+: backgrounds), in the given colour. */
const MEDIUM2_ACCENT1_ID = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}';
const MEDIUM2_ACCENT1 = `<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:tblStyle styleId="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}" styleName="Medium Style 2 - Accent 1"><a:wholeTbl><a:tcTxStyle><a:fontRef idx="minor"><a:prstClr val="black"/></a:fontRef><a:schemeClr val="dk1"/></a:tcTxStyle><a:tcStyle><a:tcBdr><a:left><a:ln w="12700" cmpd="sng"><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:ln></a:left><a:right><a:ln w="12700" cmpd="sng"><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:ln></a:right><a:top><a:ln w="12700" cmpd="sng"><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:ln></a:top><a:bottom><a:ln w="12700" cmpd="sng"><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:ln></a:bottom><a:insideH><a:ln w="12700" cmpd="sng"><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:ln></a:insideH><a:insideV><a:ln w="12700" cmpd="sng"><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:ln></a:insideV></a:tcBdr><a:fill><a:solidFill><a:schemeClr val="accent1"><a:tint val="20000"/></a:schemeClr></a:solidFill></a:fill></a:tcStyle></a:wholeTbl><a:band1H><a:tcStyle><a:tcBdr/><a:fill><a:solidFill><a:schemeClr val="accent1"><a:tint val="40000"/></a:schemeClr></a:solidFill></a:fill></a:tcStyle></a:band1H><a:band2H><a:tcStyle><a:tcBdr/></a:tcStyle></a:band2H><a:band1V><a:tcStyle><a:tcBdr/><a:fill><a:solidFill><a:schemeClr val="accent1"><a:tint val="40000"/></a:schemeClr></a:solidFill></a:fill></a:tcStyle></a:band1V><a:band2V><a:tcStyle><a:tcBdr/></a:tcStyle></a:band2V><a:lastCol><a:tcTxStyle b="on"><a:fontRef idx="minor"><a:prstClr val="black"/></a:fontRef><a:schemeClr val="lt1"/></a:tcTxStyle><a:tcStyle><a:tcBdr/><a:fill><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:fill></a:tcStyle></a:lastCol><a:firstCol><a:tcTxStyle b="on"><a:fontRef idx="minor"><a:prstClr val="black"/></a:fontRef><a:schemeClr val="lt1"/></a:tcTxStyle><a:tcStyle><a:tcBdr/><a:fill><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:fill></a:tcStyle></a:firstCol><a:lastRow><a:tcTxStyle b="on"><a:fontRef idx="minor"><a:prstClr val="black"/></a:fontRef><a:schemeClr val="lt1"/></a:tcTxStyle><a:tcStyle><a:tcBdr><a:top><a:ln w="38100" cmpd="sng"><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:ln></a:top></a:tcBdr><a:fill><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:fill></a:tcStyle></a:lastRow><a:firstRow><a:tcTxStyle b="on"><a:fontRef idx="minor"><a:prstClr val="black"/></a:fontRef><a:schemeClr val="lt1"/></a:tcTxStyle><a:tcStyle><a:tcBdr><a:bottom><a:ln w="38100" cmpd="sng"><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:ln></a:bottom></a:tcBdr><a:fill><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:fill></a:tcStyle></a:firstRow></a:tblStyle></a:tblStyleLst>`;
/** A table style (from ppt/tableStyles.xml) as its parts: wholeTbl, band1H, firstRow … */
async function tableStyle(c: Ctx, id: string | null): Promise<Record<string, Element> | null> {
  const ts = await load(c.files, 'ppt/tableStyles.xml');
  const all = ts ? kids(ts.doc, 'tblStyle') : [];
  let st = id ? all.find((t) => t.getAttribute('styleId') === id) : null;
  if (!st && id === MEDIUM2_ACCENT1_ID) st = kids(xml(MEDIUM2_ACCENT1), 'tblStyle')[0] ?? null; // PowerPoint's default table style
  if (!st) return null; // no style: a plain table
  const out: Record<string, Element> = {}; for (const k of Array.from(st.children)) out[k.localName] = k; return out;
}
async function themeFill(c: Ctx, idx: number, col: string | null) {
  const th = await themePart(c, c.master); if (!th || !col) return undefined;
  const list = kids(th.doc, idx > 1000 ? 'bgFillStyleLst' : 'fillStyleLst')[0];
  const style = list?.children[(idx > 1000 ? idx - 1001 : idx - 1)] ?? null; if (!style) return undefined;
  const wrap = th.doc.createElement('x'); wrap.appendChild(style.cloneNode(true));
  const f = await fillOf(wrap, c, th, col); return f && f !== 'none' ? f : undefined;
}
async function themePart(c: Ctx, p: Part) { const t = relOfType(c.master, 'theme'); void p; return t ? load(c.files, t) : null; }

function readTheme(doc: Document | null): Theme {
  const colors: Record<string, string> = {};
  const scheme = doc ? kids(doc, 'clrScheme')[0] : null;
  for (const k of Array.from(scheme?.children ?? [])) {
    const v = k.firstElementChild; if (!v) continue;
    colors[k.localName] = v.localName === 'sysClr' ? v.getAttribute('lastClr') ?? (v.getAttribute('val') === 'window' ? 'FFFFFF' : '000000') : v.getAttribute('val') ?? '000000';
  }
  const major = doc ? kids(kids(doc, 'majorFont')[0] ?? doc, 'latin')[0]?.getAttribute('typeface') ?? 'Calibri' : 'Calibri';
  const minor = doc ? kids(kids(doc, 'minorFont')[0] ?? doc, 'latin')[0]?.getAttribute('typeface') ?? 'Calibri' : 'Calibri';
  const lines = doc ? kids(kids(doc, 'lnStyleLst')[0] ?? doc, 'ln').map((l) => num(l, 'w', 9525)) : [];
  return { colors, major, minor, lines };
}

// ------------------------------------------------------------------ the whole file
export interface PptxProgress { slides: string[]; show: SlideShow[]; ratio: number; total: number; urls: string[] }
/** `onProgress` gets the slides drawn so far (first after slide 1), so the show can start before all are ready. */
export async function renderPptx(buf: ArrayBuffer, onProgress?: (p: PptxProgress) => void) {
  const files = await unzip(buf); const urls: string[] = [];
  const pres = await load(files, 'ppt/presentation.xml'); if (!pres) throw new Error('This is not a PowerPoint (.pptx) file');
  const sz = kids(pres.doc, 'sldSz')[0];
  const W = num(sz, 'cx', 12192000), H = num(sz, 'cy', 6858000);
  const defaultText = kids(pres.doc, 'defaultTextStyle')[0] ?? null;
  const order = kids(pres.doc, 'sldId').map((s) => pres.rels.get(rid(s, 'id') ?? '')?.target).filter(Boolean) as string[];
  const slides: string[] = []; const show: SlideShow[] = [];
  for (const name of order) {
    const slide = await load(files, name); if (!slide) continue;
    if (kids(slide.doc, 'sld')[0]?.getAttribute('show') === '0') continue; // hidden slide
    const layoutName = relOfType(slide, 'slideLayout'); const layout = layoutName ? await load(files, layoutName) : null;
    const masterName = layout ? relOfType(layout, 'slideMaster') : null; const master = masterName ? await load(files, masterName) : null;
    if (!master) continue;
    const themeName = relOfType(master, 'theme'); const theme = readTheme(themeName ? (await load(files, themeName))?.doc ?? null : null);
    const map = (p: Part | null) => { const m = p && (kids(p.doc, 'clrMapOvr')[0] ? kids(kids(p.doc, 'clrMapOvr')[0], 'overrideClrMapping')[0] : null) || (p === master ? kids(master.doc, 'clrMap')[0] : null); return m; };
    const cm = map(slide) ?? map(layout) ?? kids(master.doc, 'clrMap')[0];
    const clrMap: Record<string, string> = {}; for (const a of Array.from(cm?.attributes ?? [])) clrMap[a.localName] = a.value;
    const c: Ctx = { files, urls, W, H, theme, clrMap, slideNo: slides.length + 1, master, layout };
    const bg = await background(c, [slide, layout, master].filter(Boolean) as Part[]);
    const showMaster = (p: Part | null) => kids(p?.doc ?? master.doc, p?.name.includes('slideLayout') ? 'sldLayout' : 'sld')[0]?.getAttribute('showMasterSp') !== '0';
    let body = '';
    if (showMaster(layout) && showMaster(slide)) { const t = kids(master.doc, 'spTree')[0]; if (t) body += await drawTree(t, c, master, 'master', ident, defaultText); }
    if (layout && showMaster(slide)) { const t = kids(layout.doc, 'spTree')[0]; if (t) body += await drawTree(t, c, layout, 'layout', ident, defaultText); }
    const t = kids(slide.doc, 'spTree')[0]; if (t) body += await drawTree(t, c, slide, 'slide', ident, defaultText);
    const trn = kids(slide.doc, 'transition')[0];
    show.push({ steps: readTiming(slide), transition: readTransition(slide), advance: trn?.getAttribute('advTm') ? ms(trn.getAttribute('advTm')) : undefined, noClick: trn?.getAttribute('advClick') === '0' });
    slides.push(`<section class="kg-slide" aria-label="Slide ${slides.length + 1}" style="position:relative;width:100%;aspect-ratio:${W}/${H};background:${bg};container-type:inline-size;overflow:hidden;color:#000;font-family:'${theme.minor}',Calibri,Arial,sans-serif">${body}</section>`);
    if (onProgress && (slides.length === 1 || slides.length % 6 === 0)) onProgress({ slides: [...slides], show: [...show], ratio: W / H, total: order.length, urls });
  }
  if (!slides.length) throw new Error('No slides were found in this file');
  return { slides, show, count: slides.length, total: slides.length, ratio: W / H, urls, html: slides.join('') };
}

// ------------------------------------------------------------------ animations and transitions
/** One animation effect of a shape (or of one paragraph of it). Times in ms from the start of its click. */
export interface Effect {
  spid: string; p?: number; cls: 'entr' | 'exit' | 'emph' | 'path'; preset: number; sub: number;
  filter?: string; start: number; dur: number; path?: string; scale?: number; rot?: number;
}
/** What one click does: its effects; `auto` = it starts by itself after the step before (With / After previous). */
export interface Step { effects: Effect[]; auto: boolean }
export interface Transition { type: string; dir: string; dur: number }
export interface SlideShow { steps: Step[]; transition: Transition | null; advance?: number; noClick?: boolean }

const ms = (v: string | null | undefined) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
/** the start delay of a timing node (in its <p:stCondLst><p:cond delay="…">) */
const delayOf = (cTn: Element | null | undefined) => ms(child(child(cTn, 'stCondLst'), 'cond')?.getAttribute('delay'));
function readTiming(slide: Part): Step[] {
  const timing = kids(slide.doc, 'timing')[0]; if (!timing) return [];
  const main = kids(timing, 'cTn').find((c) => c.getAttribute('nodeType') === 'mainSeq'); if (!main) return [];
  const steps: Step[] = [];
  const pars = (cTn: Element | null) => Array.from(child(cTn, 'childTnLst')?.children ?? []).filter((e) => e.localName === 'par');
  for (const outer of pars(main)) {
    const effects: Effect[] = []; let auto: boolean | null = null;
    for (const mid of pars(child(outer, 'cTn'))) {
      const mc = child(mid, 'cTn'); const md = delayOf(mc);
      for (const inner of pars(mc)) {
        const ec = child(inner, 'cTn'); const cls = ec?.getAttribute('presetClass') as Effect['cls'] | null;
        if (!ec || !cls) continue;
        if (auto === null) auto = ec.getAttribute('nodeType') !== 'clickEffect';
        const tgt = kids(ec, 'spTgt')[0]; const spid = tgt?.getAttribute('spid'); if (!spid) continue;
        let dur = 0;
        for (const k of kids(ec, 'cTn')) { const d = Number(k.getAttribute('dur')); if (Number.isFinite(d)) dur = Math.max(dur, d + delayOf(k)); }
        const pr = kids(tgt, 'pRg')[0]; const sc = kids(ec, 'animScale')[0]; const by = sc && child(sc, 'by'); const ro = kids(ec, 'animRot')[0];
        effects.push({
          spid, p: pr ? ms(pr.getAttribute('st')) : undefined, cls, preset: ms(ec.getAttribute('presetID')), sub: ms(ec.getAttribute('presetSubtype')),
          filter: kids(ec, 'animEffect')[0]?.getAttribute('filter') ?? undefined, start: md + delayOf(ec), dur: Math.max(dur, 1),
          path: kids(ec, 'animMotion')[0]?.getAttribute('path') ?? undefined,
          scale: by ? ms(by.getAttribute('x')) / 100000 : undefined, rot: ro?.getAttribute('by') ? ms(ro.getAttribute('by')) / 60000 : undefined,
        });
      }
    }
    if (effects.length) steps.push({ effects, auto: !!auto });
  }
  return steps;
}
function readTransition(slide: Part): Transition | null {
  const t = kids(slide.doc, 'transition')[0]; if (!t) return null;
  const k = t.firstElementChild;
  const dur = ms(t.getAttribute('p14:dur') ?? t.getAttributeNS('http://schemas.microsoft.com/office/powerpoint/2010/main', 'dur'))
    || ({ slow: 1000, med: 750, fast: 500 } as Record<string, number>)[t.getAttribute('spd') ?? 'fast'] || 500;
  return k ? { type: k.localName, dir: k.getAttribute('dir') ?? '', dur } : null;
}
