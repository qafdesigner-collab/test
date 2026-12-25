'use client';
/**
 * Shows PowerPoint (.pptx) and Word (.docx) files inside the platform, without downloading them and without any
 * outside service. The file is unpacked in the browser (it is a zip of XML parts) and drawn as HTML:
 *  - slides: see pptx-view.ts;
 *  - documents: headings, paragraphs (bold / italic / underline), lists, tables and pictures.
 */

import { unzip, esc, xml, kids, child, path, rels, imageUrl } from './office-files';

export { renderPptx } from './pptx-view';

// ------------------------------------------------------------------ Word
export async function renderDocx(buf: ArrayBuffer) {
  const files = await unzip(buf); const urls: string[] = []; const td = new TextDecoder();
  const f = files.get('word/document.xml'); if (!f) throw new Error('This is not a Word (.docx) file');
  const d = xml(td.decode(await f())); const rel = await rels(files, 'word/document.xml');
  const run = async (r: Element) => {
    let h = '';
    for (const c of Array.from(r.children)) {
      if (c.localName === 't') h += esc(c.textContent ?? '');
      else if (c.localName === 'tab') h += '&emsp;';
      else if (c.localName === 'br') h += '<br>';
      else if (c.localName === 'drawing' || c.localName === 'pict') {
        const blip = kids(c, 'blip')[0]; const id = blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed') ?? blip?.getAttribute('r:embed');
        const src = id && rel.get(id) ? await imageUrl(files, rel.get(id)!, urls) : null;
        if (src) h += `<img src="${src}" alt="" style="max-width:100%;height:auto;vertical-align:middle">`;
      }
    }
    const pr = child(r, 'rPr'); if (!pr || !h) return h;
    if (child(pr, 'b')) h = `<b>${h}</b>`; if (child(pr, 'i')) h = `<i>${h}</i>`; if (child(pr, 'u')) h = `<u>${h}</u>`;
    const c = child(pr, 'color')?.getAttribute('w:val') ?? child(pr, 'color')?.getAttributeNS('*', 'val'); if (c && /^[0-9a-f]{6}$/i.test(c)) h = `<span style="color:#${c}">${h}</span>`;
    return h;
  };
  const para = async (p: Element) => {
    let inner = ''; for (const r of Array.from(p.children)) { if (r.localName === 'r') inner += await run(r); else if (r.localName === 'hyperlink') for (const rr of kids(r, 'r')) inner += await run(rr); }
    const style = kids(p, 'pStyle')[0]?.getAttribute('w:val') ?? '';
    const list = kids(p, 'numPr').length > 0 || /^List/i.test(style);
    const h = /^(Heading|Title)(\d?)$/i.exec(style); const lvl = h ? Math.min(4, Number(h[2] || 1) + 1) : 0;
    const sizes: Record<number, string> = { 2: '1.75em', 3: '1.4em', 4: '1.2em' };
    if (lvl) return `<h${lvl} style="margin:.8em 0 .35em;font-size:${sizes[lvl]};font-weight:700;color:#1e3a8a;line-height:1.25">${inner}</h${lvl}>`;
    return list ? `<li>${inner}</li>` : `<p style="margin:0 0 .6em;min-height:1em">${inner}</p>`;
  };
  let html = ''; let inList = false;
  const bodyEl = kids(d, 'body')[0];
  for (const el of Array.from(bodyEl?.children ?? [])) {
    if (el.localName === 'p') {
      const h = await para(el); const li = h.startsWith('<li>');
      if (li && !inList) { html += '<ul style="list-style:disc;padding-left:1.6em;margin:0 0 .6em">'; inList = true; } if (!li && inList) { html += '</ul>'; inList = false; }
      html += h;
    } else if (el.localName === 'tbl') {
      if (inList) { html += '</ul>'; inList = false; }
      let t = '<table style="border-collapse:collapse;width:100%;margin:.6em 0">';
      for (const tr of kids(el, 'tr')) { t += '<tr>'; for (const tc of kids(tr, 'tc')) { let c = ''; for (const p of kids(tc, 'p')) c += await para(p); t += `<td style="border:1px solid #cbd5e1;padding:4px 6px;vertical-align:top">${c}</td>`; } t += '</tr>'; }
      html += `${t}</table>`;
    }
  }
  if (inList) html += '</ul>';
  return { html: `<article style="max-width:820px;margin:0 auto;background:#fff;padding:48px 56px;box-shadow:0 2px 10px rgba(0,0,0,.12);border-radius:8px;font-family:Calibri,Arial,sans-serif;font-size:16px;line-height:1.55;color:#111">${html}</article>`, urls };
}
