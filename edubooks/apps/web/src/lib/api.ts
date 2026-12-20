export class ApiError extends Error {
  constructor(public status: number, message: string, public data?: any) { super(message); }
}

async function parse(res: Response) {
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch {
    // not JSON: an error page from the web server or hosting (e.g. a time limit while the AI or OCR was still working)
    const slow = [502, 503, 504, 408, 524].includes(res.status) || res.ok;
    throw new ApiError(res.status, slow
      ? 'The server took too long to answer. If it was reading book pages or waiting for the AI, try again in a minute — it is usually quicker the second time.'
      : `The server sent an unexpected answer (HTTP ${res.status}). Please try again.`);
  }
  if (!res.ok) {
    const msg = Array.isArray(body?.message) ? body.message.join('; ') : body?.message || `Request failed (${res.status})`;
    // pages that work without logging in never jump to the sign-in page
    if (res.status === 401 && typeof window !== 'undefined' && !['/login', '/register', '/room-scan', '/verify'].some((p) => location.pathname.startsWith(p))) {
      location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
    }
    throw new ApiError(res.status, msg, body);
  }
  return body;
}

export const api = {
  get: <T = any>(path: string) => fetch(`/api${path}`, { credentials: 'same-origin' }).then(parse) as Promise<T>,
  send: <T = any>(method: 'POST' | 'PATCH' | 'DELETE' | 'PUT', path: string, body?: unknown) =>
    fetch(`/api${path}`, {
      method, credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(parse) as Promise<T>,
  post: <T = any>(p: string, b?: unknown) => api.send<T>('POST', p, b ?? {}),
  patch: <T = any>(p: string, b: unknown) => api.send<T>('PATCH', p, b),
  del: <T = any>(p: string) => api.send<T>('DELETE', p),
  put: <T = any>(p: string, b: unknown) => api.send<T>('PUT', p, b),
  /** Multipart upload with progress (fetch has no upload progress). */
  upload: <T = any>(path: string, form: FormData, onProgress?: (pct: number) => void) =>
    new Promise<T>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api${path}`);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
      xhr.onload = () => parse(new Response(xhr.responseText, { status: xhr.status })).then(resolve, reject);
      xhr.onerror = () => reject(new ApiError(0, 'Network error during upload'));
      xhr.send(form);
    }),
};

export const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
export const fmtBytes = (b: number) => (b >= 1 << 30 ? `${(b / (1 << 30)).toFixed(1)} GB` : b >= 1 << 20 ? `${(b / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const fmtDate = (d: string | Date) => new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const fmtMoney = (minor: number | null | undefined, currency = 'PKR') =>
  minor === null || minor === undefined ? '—' : `${currency} ${(minor / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
export const fmtDay = (d: string | Date) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const daysLeft = (d: string | Date) => Math.ceil((new Date(d).getTime() - Date.now()) / 864e5);
export function downloadCsv(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
