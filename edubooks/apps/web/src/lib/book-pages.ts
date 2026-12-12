'use client';
import { api } from '@/lib/api';
import { openPdf, type FileLink } from '@/lib/protected-pdf';

/**
 * Pictures of a book's inside pages for the sales presentation: the start of the units (from the scope and sequence),
 * spread through the book, plus a page of the workbook or homework book. Rendered in the browser from the book's own
 * PDF (the same protected file the reader opens); nothing is stored.
 */

export type PagePick = { componentId: string; part: string; type: string; page: number; label: string };
export type PageShot = PagePick & { img: string; w: number; h: number };

const MAIN = ['STUDENT_BOOK', 'WORKBOOK', 'HOMEWORK_BOOK', 'TEACHER_GUIDE'];
const spread = <T,>(a: T[], n: number) => (a.length <= n ? a : Array.from({ length: n }, (_, k) => a[Math.round((k * (a.length - 1)) / (n - 1 || 1))]));

/** A good first choice of pages: about six, from the main book's units, and one from a second book. */
export function suggestPages(facts: any, max = 6): PagePick[] {
  const parts = (facts.parts as any[]).filter((p) => p.hasPdf && p.pages > 0 && p.visibleTo !== 'TEACHER')
    .sort((a, b) => (MAIN.indexOf(a.type) + 1 || 9) - (MAIN.indexOf(b.type) + 1 || 9));
  if (!parts.length) return [];
  const out: PagePick[] = []; const seen = new Set<string>();
  const add = (p: any, page: number, label: string) => {
    page = Math.max(1, Math.min(p.pages, Math.round(page))); const k = `${p.id}:${page}`;
    if (!seen.has(k) && out.length < max) { seen.add(k); out.push({ componentId: p.id, part: p.title, type: p.type, page, label }); }
  };
  const main = parts[0]; const second = parts.find((p) => p.id !== main.id);
  const mainMax = second ? max - 1 : max;
  // the first page of each unit, where the scope and sequence knows it
  const units = (facts.scope as any[]).find((s) => s.partId === main.id)?.units ?? [];
  const starts = units.map((u: any) => {
    const first = (u.lessons as any[]).map((l) => l.pageStart).filter((n) => Number(n) > 0).sort((a, b) => a - b)[0];
    return first ? { page: Number(first), label: `Unit ${u.number}: ${u.title}` } : null;
  }).filter(Boolean) as { page: number; label: string }[];
  // a page inside the unit often shows more than its title page: take the second page of each chosen unit
  for (const s of spread(starts, mainMax)) add(main, Math.min(s.page + 1, main.pages), s.label);
  if (out.length < mainMax) { // no page numbers known: pages spread through the book, past the title pages
    const from = Math.min(4, main.pages); const n = mainMax - out.length;
    for (let k = 0; k < n; k++) add(main, from + ((main.pages - from) * (k + 0.5)) / n, `${main.title}`);
  }
  if (second) add(second, Math.min(5, second.pages), second.title);
  return out;
}

/** Renders the chosen pages to JPEG pictures (about 1100 px wide). Parts are opened once each. */
export async function renderPages(picks: PagePick[], onStep?: (done: number, total: number) => void, width = 1100): Promise<PageShot[]> {
  const docs = new Map<string, Promise<any>>();
  const open = (id: string) => {
    if (!docs.has(id)) docs.set(id, (async () => { const link = await api.get<FileLink>(`/reader/components/${id}/pdf`); return openPdf(link, () => api.get<FileLink>(`/reader/components/${id}/pdf`)); })());
    return docs.get(id)!;
  };
  const out: PageShot[] = []; let done = 0;
  for (const p of picks) {
    try {
      const doc = await open(p.componentId);
      const page = await doc.getPage(Math.min(p.page, doc.numPages));
      const v1 = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: width / v1.width });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      out.push({ ...p, img: c.toDataURL('image/jpeg', 0.82), w: c.width, h: c.height });
    } catch { /* a page that cannot be drawn is left out */ }
    onStep?.(++done, picks.length);
  }
  for (const d of docs.values()) d.then((x) => x?.destroy?.()).catch(() => undefined);
  return out;
}
