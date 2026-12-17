'use client';
/** Shared helpers for showing Office files: a small zip reader and XML helpers. */
export type Files = Map<string, () => Promise<Uint8Array>>;

// ------------------------------------------------------------------ zip (central directory + browser deflate)
export async function unzip(buf: ArrayBuffer) {
  const v = new DataView(buf); const u8 = new Uint8Array(buf); const files = new Map<string, () => Promise<Uint8Array>>();
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This file is damaged or not an Office file');
  const count = v.getUint16(eocd + 10, true); let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true); const csize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true); const extraLen = v.getUint16(p + 30, true); const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true); const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    files.set(name, async () => {
      const ln = v.getUint16(local + 26, true); const le = v.getUint16(local + 28, true);
      const data = u8.subarray(local + 30 + ln + le, local + 30 + ln + le + csize);
      if (method === 0) return data;
      const ds = new Response(new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')));
      return new Uint8Array(await ds.arrayBuffer());
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
export const kids = (el: Element | Document, local: string) => Array.from(el.getElementsByTagNameNS('*', local));
export const child = (el: Element | null | undefined, local: string) => !el ? null : Array.from(el.children).find((c) => c.localName === local) ?? null;
export const path = (base: string, target: string) => { // resolve "../media/image1.png" against "ppt/slides/slide1.xml"
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); }
  return parts.join('/');
};
export const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp' };

export async function rels(files: Map<string, () => Promise<Uint8Array>>, part: string) {
  const relPath = part.replace(/([^/]+)$/, '_rels/$1.rels'); const out = new Map<string, string>();
  const f = files.get(relPath); if (!f) return out;
  for (const r of kids(xml(new TextDecoder().decode(await f())), 'Relationship')) out.set(r.getAttribute('Id')!, path(part, r.getAttribute('Target') ?? ''));
  return out;
}
const made = new WeakMap<Files, Map<string, Promise<string | null>>>();
/** A picture inside the file as a blob: URL — made once per picture, however often it is used. */
export function imageUrl(files: Files, name: string, urls: string[]) {
  let m = made.get(files); if (!m) made.set(files, (m = new Map()));
  if (!m.has(name)) m.set(name, (async () => {
    const f = files.get(name); const ext = name.split('.').pop()!.toLowerCase();
    if (!f || !MIME[ext]) return null; // e.g. .emf / .wmf drawings cannot be shown in a browser
    const u = URL.createObjectURL(new Blob([(await f()) as BlobPart], { type: MIME[ext] })); urls.push(u); return u;
  })());
  return m.get(name)!;
}
