'use client';
import { uploadBig } from '@/lib/big-upload';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, CloudDownload, History, Loader2, RotateCcw, Upload, XCircle } from 'lucide-react';
import { api, fmtDate } from '@/lib/api';
import { Badge, Button, Card, Dialog, ErrorBox, Field, Input, PageLoader } from '@/components/ui';
import { PageHeader, Table, Td } from '@/components/common';
import { hasRole, useMe } from '@/lib/session';

const short = (b?: string | null) => (b ? b.split(' ').map((p, i) => (i === 0 ? fmtDate(p) : `#${p}`)).join(' · ') : '—');
const BUSY = ['applying', 'restarting'];

export default function UpdatesPage() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [waiting, setWaiting] = useState(false);
  const q = useQuery({ queryKey: ['updates'], queryFn: () => api.get('/system/updates'), refetchInterval: (qq) => (waiting || BUSY.includes((qq.state.data as any)?.state?.state) ? 3000 : false), retry: false });
  const st = q.data?.state;
  const busy = waiting || BUSY.includes(st?.state);
  const atBefore = useRef<string | null>(null);

  // While updating, the app restarts: requests fail for a while, then it answers with the final result
  // (updated, automatically rolled back, or failed) — recognised as a result written after we started (server timestamps only).
  useEffect(() => {
    if (!waiting || !st?.at) return;
    if (['done', 'rolled_back', 'failed'].includes(st.state) && st.at !== atBefore.current) setWaiting(false);
  }, [st, waiting]);

  if (!hasRole(me, 'PUBLISHER_ADMIN')) return <Card className="p-8 text-center text-slate-600">Only the super admin can install updates.</Card>;
  if (q.isLoading && !waiting) return <PageLoader />;
  if (q.data && !q.data.supported) return (
    <div className="space-y-6"><PageHeader title="Updates" />
      <Card className="p-6 text-slate-600">This server is updated by deploying a new version (Docker). Updating from the admin panel is available on cPanel installations.</Card>
      <OptimiseCard /><MediaCard /></div>
  );
  const start = () => { atBefore.current = st?.at ?? null; setWaiting(true); };
  return (
    <div className="space-y-6">
      <PageHeader title="Updates" sub="Install a new version of Knowledge Gate. Your data is kept, a safety backup of the database is made first, and database changes are applied automatically." />

      <Card className="flex flex-wrap items-center gap-4 p-5">
        <CheckCircle2 className="size-8 text-emerald-600" />
        <div className="min-w-0 flex-1"><div className="text-sm text-slate-600">Installed version</div><div className="font-semibold">{short(q.data?.current)}</div></div>
        {q.data?.previous && !busy && <RollbackButton previous={q.data.previous} onStarted={start} />}
      </Card>
      <OptimiseCard />
      <MediaCard />

      {busy ? <Progress state={st} offline={q.isError} />
        : st?.state === 'staged' ? <Review st={st} onStarted={start} onCancel={() => api.post('/system/updates/cancel').then(() => qc.invalidateQueries({ queryKey: ['updates'] }))} />
        : <>
          <Result st={st} />
          <UploadCard onStaged={() => qc.invalidateQueries({ queryKey: ['updates'] })} />
          <SpaceCard />
        </>}

      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3 font-semibold"><History className="size-4" />Update history</div>
        <Table head={['When', 'Action', 'From', 'To', 'Result']} empty={!q.data?.history?.length}>
          {q.data?.history?.map((h: any, i: number) => (
            <tr key={i}><Td>{fmtDate(h.at)}</Td><Td>{h.action === 'rollback' ? 'Roll back' : 'Update'}{h.newDatabaseChanges ? <span className="ml-1 text-xs text-slate-600">({h.newDatabaseChanges} database change{h.newDatabaseChanges > 1 ? 's' : ''})</span> : null}</Td>
              <Td className="text-xs">{short(h.from)}</Td><Td className="text-xs">{short(h.to)}</Td>
              <Td>{h.result === 'ok' ? <Badge tone="PUBLISHED">OK</Badge> : <span title={h.message}><Badge tone="danger">Failed</Badge></span>}</Td></tr>))}
        </Table>
      </Card>
    </div>
  );
}

function UploadCard({ onStaged }: { onStaged: () => void }) {
  const [file, setFile] = useState<File | null>(null); const [url, setUrl] = useState('');
  const [pct, setPct] = useState<number | null>(null); const [checking, setChecking] = useState(false); const [err, setErr] = useState<unknown>(null);
  const upload = async () => {
    if (!file) return; setErr(null); setPct(0);
    // sent in 8 MB pieces: no single huge request that a web server (CyberPanel/OpenLiteSpeed, Cloudflare) could stall
    try {
      const id = await uploadBig(file, (p) => setPct(p.pct));
      setChecking(true); await api.post('/system/updates/upload-pieces', { uploadId: id }); onStaged();
    }
    catch (e) { setErr(e); } finally { setPct(null); setChecking(false); }
  };
  const download = async () => {
    setErr(null); setChecking(true);
    try { await api.post('/system/updates/download', { url }); onStaged(); } catch (e) { setErr(e); } finally { setChecking(false); }
  };
  const working = pct !== null || checking;
  return (
    <Card className="space-y-5 p-5">
      <div className="flex items-center gap-2 font-semibold"><Upload className="size-4" />Install an update</div>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-3">
          <Field label="Update file (.zip)"><Input type="file" accept=".zip,application/zip" disabled={working} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          <p className="text-xs text-slate-600">Use the small <b>edubooks-lms-update.zip</b>, or the full <b>edubooks-lms-public_html.zip</b>.</p>
          <Button onClick={upload} disabled={!file || working} loading={pct !== null && !checking}>{pct !== null && !checking ? `Uploading ${pct}%` : 'Upload and check'}</Button>
        </div>
        <div className="space-y-3">
          <Field label="…or download it from a link"><Input placeholder="https://…/edubooks-lms-update.zip" value={url} disabled={working} onChange={(e) => setUrl(e.target.value)} /></Field>
          <p className="text-xs text-slate-600">Useful for large files: the server downloads the package itself.</p>
          <Button variant="secondary" onClick={download} disabled={!url.startsWith('https://') || working}><CloudDownload className="size-4" />Download and check</Button>
        </div>
      </div>
      {checking && <div className="flex items-center gap-2 text-sm text-slate-700"><Loader2 className="size-4 animate-spin" />Unpacking and checking the package… (this can take a minute)</div>}
      {err ? <ErrorBox error={err} /> : null}
      <p className="text-xs text-slate-600">Nothing changes until you confirm on the next screen.</p>
    </Card>
  );
}

function Review({ st, onStarted, onCancel }: { st: any; onStarted: () => void; onCancel: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Card className="space-y-4 border-brand-200 p-5">
      <div className="text-lg font-semibold">Ready to install</div>
      <ul className="space-y-2 text-sm">
        <li>📦 New version: <b>{short(st.build)}</b> (installed: {short(st.current)})</li>
        <li>🗄️ Database changes: <b>{st.newDatabaseChanges ? `${st.newDatabaseChanges} — applied automatically` : 'none'}</b></li>
        <li>🛟 A safety backup of the database is made first. If the new version cannot start, the previous version is restored automatically.</li>
        <li>⏱️ The site is unavailable for about a minute while it restarts. Best done outside school hours.</li>
      </ul>
      <div className="flex gap-2"><Button onClick={() => setOpen(true)}>Install update</Button><Button variant="ghost" onClick={onCancel}>Cancel</Button></div>
      {open && <PasswordDialog title="Install update" action="Install now" path="/system/updates/apply" onClose={() => setOpen(false)} onDone={onStarted} />}
    </Card>
  );
}

function RollbackButton({ previous, onStarted }: { previous: string; onStarted: () => void }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="secondary" onClick={() => setOpen(true)}><RotateCcw className="size-4" />Roll back</Button>
    {open && <PasswordDialog title="Return to the previous version" action="Roll back" path="/system/updates/rollback" onClose={() => setOpen(false)} onDone={onStarted}
      note={<>Returns to <b>{short(previous)}</b>, and restores the database from the backup made just before the last update. <b>Changes made since that update are lost</b>, and everyone, including you, has to sign in again.</>} />}
  </>;
}

function PasswordDialog({ title, action, path, note, onClose, onDone }: { title: string; action: string; path: string; note?: React.ReactNode; onClose: () => void; onDone: () => void }) {
  const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null);
  const go = async () => { setBusy(true); setErr(null); try { await api.post(path, { password: pw }); onClose(); onDone(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={title}>
      <div className="space-y-4">
        {note && <p className="flex gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="size-4 shrink-0" /><span>{note}</span></p>}
        <Field label="Your password (to confirm)"><Input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && pw && go()} /></Field>
        {err ? <ErrorBox error={err} /> : null}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={go} loading={busy} disabled={!pw}>{action}</Button></div>
      </div>
    </Dialog>
  );
}

function Progress({ state, offline }: { state: any; offline: boolean }) {
  const [t0] = useState(() => Date.now());
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(i); }, []);
  const since = state?.at ? Date.now() - new Date(state.at).getTime() : 0;
  const mins = Math.floor(Math.max(Date.now() - t0, since) / 60_000);
  return (
    <Card className="space-y-3 p-6">
      <div className="flex items-center gap-4">
        <Loader2 className="size-8 animate-spin text-brand-600" />
        <div><div className="font-semibold">{offline ? 'Restarting Knowledge Gate…' : state?.step || 'Working…'}</div>
          <div className="text-sm text-slate-600">Please keep this page open. It updates by itself, usually within a minute or two.{mins > 0 && ` (${mins} min)`}</div></div>
      </div>
      {mins >= 3 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <b>This is taking longer than usual.</b> Your hosting may not have restarted the app by itself. Open <b>cPanel → Setup Node.js App</b>, click <b>Restart</b> next to Knowledge Gate, wait a minute and reload this page.
          The update finishes on its own after the restart; if anything went wrong, the previous version is put back automatically.
        </div>
      )}
    </Card>
  );
}

function Result({ st }: { st: any }) {
  if (!st) return null;
  if (st.state === 'done') return <Card className="flex items-center gap-3 border-emerald-200 bg-emerald-50 p-4 text-emerald-900"><CheckCircle2 className="size-5" />Updated to {short(st.build)}{st.newDatabaseChanges ? ` · ${st.newDatabaseChanges} database change(s) applied` : ''}.</Card>;
  if (st.state === 'rolled_back') return <Card className="flex items-center gap-3 border-amber-200 bg-amber-50 p-4 text-amber-900"><RotateCcw className="size-5 shrink-0" />{st.message}</Card>;
  if (st.state === 'failed') return <Card className="flex items-center gap-3 border-red-200 bg-red-50 p-4 text-red-900"><XCircle className="size-5 shrink-0" />{st.error}</Card>;
  return null;
}

const mb = (n: number | null | undefined) => (n == null ? '—' : n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.round(n / 1048576)} MB`);
/** Disk space: what the platform keeps besides your data, and freeing it (old backups, temporary files). */
function SpaceCard() {
  const q = useQuery({ queryKey: ['updateSpace'], queryFn: () => api.get<any>('/system/updates/space') });
  const [busy, setBusy] = useState(false); const [prev, setPrev] = useState(false); const [msg, setMsg] = useState(''); const [err, setErr] = useState<unknown>(null);
  const qc = useQueryClient();
  const free = async () => {
    setBusy(true); setErr(null); setMsg('');
    try { const r = await api.post<any>('/system/updates/free-space', { keepBackups: 2, previousVersion: prev || undefined }); setMsg(`Freed ${mb(r.freed)}.`); qc.setQueryData(['updateSpace'], r); }
    catch (e) { setErr(e); } finally { setBusy(false); }
  };
  if (!q.data) return null; const d = q.data;
  const rows: [string, string, string][] = [
    ['Database backups', `${d.backups.count} · ${mb(d.backups.bytes)}`, 'made before each update; the 2 newest are kept'],
    ['Previous version', mb(d.previous), 'used by “Roll back”'],
    ['Temporary files', mb(d.temp), 'uploads and unpacked updates'],
    ['Logs', mb(d.logs), ''], ['OCR', mb(d.ocr), 'if installed from the AI page'], ['Natural voice', mb(d.voice ?? 0), 'voices and spoken pages, if installed'], ['Your files (books, resources)', mb(d.storage), 'never deleted here'],
  ];
  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-slate-900">💾 Disk space</h2>
        {d.free != null && <span className={`text-sm font-medium ${d.free < 1024 ** 3 ? 'text-red-600' : 'text-slate-600'}`}>Free on the server: {mb(d.free)}{d.free < 1024 ** 3 ? ' — low' : ''}</span>}</div>
      <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">{rows.map(([a, b, c]) => <tr key={a}><td className="py-1.5 font-medium text-slate-700">{a}</td><td className="py-1.5 tabular-nums">{b}</td><td className="py-1.5 text-xs text-slate-500">{c}</td></tr>)}</tbody></table>
      <p className="text-xs text-slate-500">An update needs free space for the upload and for unpacking it (about 3× the file). If an upload fails with “Unexpected server error” or “no free disk space”, free up space here, or use the <b>small</b> update file.</p>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={prev} onChange={(e) => setPrev(e.target.checked)} />Also delete the previous version (then Roll back is no longer possible)</label>
      {err ? <ErrorBox error={err} /> : null}{msg && <p className="text-sm text-emerald-700">{msg}</p>}
      <div className="flex justify-end"><Button variant="secondary" loading={busy} onClick={free}>Free up space</Button></div>
    </Card>
  );
}

/** File compression: which uploads this server makes smaller, and one-click video compression. */
function MediaCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['mediaStatus'], queryFn: () => api.get<any>('/system/media') });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null);
  const add = async () => { setBusy(true); setErr(null); try { qc.setQueryData(['mediaStatus'], await api.post('/system/media/ffmpeg')); } catch (e) { setErr(e); } finally { setBusy(false); } };
  const d = q.data; if (!d) return null;
  const row = (ok: boolean, label: string, detail: string) => (
    <li className="flex items-start gap-2 text-sm">{ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />}<span><b>{label}</b> — {detail}</span></li>);
  return (
    <Card className="space-y-3 p-5">
      <div className="font-semibold">File compression</div>
      <p className="text-sm text-slate-600">Uploaded files are made smaller in the background so they open faster. The original is kept when compression does not save at least 10%.</p>
      {!d.enabled ? <p className="text-sm text-amber-700">Switched off on this server (MEDIA_OPTIMIZE=0).</p> : (
        <ul className="space-y-1.5">
          {row(!!d.pdf, 'PDFs', d.pdf ? `pictures inside are reduced to screen quality; text stays sharp (${d.pdf})` : 'not available')}
          {row(d.images, 'Photos (JPG, PNG, WebP)', d.images ? 'at most 1920 px, 72 dpi, extra data removed' : 'not available')}
          {row(!!d.video, 'Videos (MP4)', d.video ? `720p for the web (${d.video})` : 'needs the free video tool ffmpeg')}
        </ul>)}
      {d.enabled && !d.video && d.canInstallVideo && <div className="flex flex-wrap items-center gap-3">
        <Button onClick={add} loading={busy}>Turn on video compression</Button>
        <span className="text-xs text-slate-500">The server downloads ffmpeg (about 30 MB) into the app folder. Nothing else changes.</span></div>}
      {err ? <ErrorBox error={err} /> : null}
    </Card>
  );
}

const size = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(0, Math.round(n / 1024))} KB`);
const STEP: Record<string, string> = { clean: 'Removing leftover files…', database: 'Tidying the database…', files: 'Making older files smaller…' };
/** One button that makes the whole site lighter and quicker: leftovers removed, database tidied, older files made smaller. */
function OptimiseCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['optimise'], queryFn: () => api.get<any>('/system/optimise'), refetchInterval: (qq) => ((qq.state.data as any)?.job?.running ? 2000 : false) });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null);
  const call = async (p: string) => { setBusy(true); setErr(null); try { await api.post(p); await qc.invalidateQueries({ queryKey: ['optimise'] }); } catch (e) { setErr(e); } finally { setBusy(false); } };
  const d = q.data; if (!d) return null;
  const j = d.job; const running = !!j?.running;
  const pct = j?.total ? Math.round((j.done / j.total) * 100) : 0;
  const row = (ok: boolean, label: string) => (
    <li className="flex items-start gap-2 text-sm">{ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />}<span>{label}</span></li>);
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-4 bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 p-5 text-white sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/20 text-2xl shadow-inner" aria-hidden>⚡</span>
          <div className="min-w-0">
            <h2 className="text-lg font-bold">Optimise website</h2>
            <p className="text-sm text-white/85">Makes the whole site lighter and quicker. Your books, users and work are never deleted.</p>
          </div>
        </div>
        {running
          ? <Button variant="secondary" loading={busy} onClick={() => call('/system/optimise/stop')}>Stop</Button>
          : <button type="button" disabled={busy} onClick={() => call('/system/optimise/run')}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-white px-6 py-3 font-bold text-indigo-700 shadow-[0_6px_0_rgba(0,0,0,0.15)] transition hover:-translate-y-0.5 disabled:opacity-60">
              {busy ? <Loader2 className="size-5 animate-spin" /> : <span aria-hidden>⚡</span>}Optimise now</button>}
      </div>
      <div className="space-y-4 p-5">
        {running && (
          <div className="space-y-2 rounded-xl bg-indigo-50 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-indigo-900"><Loader2 className="size-4 animate-spin" />{STEP[j.step] ?? 'Working…'}</div>
            {j.step === 'files' && j.total > 0 && <>
              <div className="h-2.5 overflow-hidden rounded-full bg-indigo-100"><div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${pct}%` }} /></div>
              <div className="text-xs text-indigo-900/80">{j.done} of {j.total} files{j.current ? ` · now: ${j.current}` : ''} · saved so far {size(j.before - j.after)}</div></>}
            <p className="text-xs text-slate-500">You can leave this page; it keeps going on the server, one file at a time, so the site stays quick.</p>
          </div>)}
        <div>
          <div className="mb-2 text-sm font-semibold text-slate-700">Health check</div>
          <ul className="space-y-1.5">
            {row(d.waiting.count === 0, d.waiting.count === 0 ? 'All files that can be made smaller are done' : `${d.waiting.count} older ${d.waiting.count === 1 ? 'file' : 'files'} (${size(d.waiting.bytes)}) can be made smaller`)}
            {row(d.junk.files === 0, d.junk.files === 0 ? 'No leftover temporary files' : `${d.junk.files} leftover temporary ${d.junk.files === 1 ? 'file' : 'files'} (${size(d.junk.bytes)}) can be removed`)}
            {row(!!d.tools.video, d.tools.video ? 'Video compression is on' : 'Video compression is off — turn it on under File compression below, so videos get smaller too')}
            {row(!!j?.finishedAt, j?.finishedAt ? `Database tidied ${fmtDate(j.finishedAt)}` : 'Database not tidied yet')}
          </ul>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500"><span>Database: <b className="text-slate-700">{size(d.database)}</b></span><span>Uploaded files: <b className="text-slate-700">{d.files.count} · {size(d.files.bytes)}</b></span></div>
        </div>
        {j?.finishedAt && !running && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <div className="font-semibold">{j.stopped ? 'Stopped' : j.error ? 'Finished with a problem' : 'Done'} · {fmtDate(j.finishedAt)}</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li>{j.done} {j.done === 1 ? 'file' : 'files'} checked, {size(j.before - j.after)} saved{j.failed ? ` (${j.failed} could not be changed and were kept as they are)` : ''}</li>
              <li>{j.junkFiles} leftover {j.junkFiles === 1 ? 'file' : 'files'} removed ({size(j.junkBytes)})</li>
              <li>{j.sessions} old sign-ins, {j.notifications} old notifications and {j.messages} sent messages cleared</li>
            </ul>
            {j.error && <p className="mt-1 text-red-700">{j.error}</p>}
          </div>)}
        {d.biggest.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold text-slate-700">Biggest files</summary>
            <ul className="mt-2 divide-y divide-slate-100">
              {d.biggest.map((b: any, i: number) => (
                <li key={i} className="flex items-center gap-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate text-slate-700" title={b.name}>{b.name}</span>
                  <span className="shrink-0 tabular-nums">{size(b.size)}</span>
                  <span className="w-24 shrink-0 text-right text-xs">{b.optimized ? <span className="text-emerald-700">made smaller</span> : <span className="text-slate-400">—</span>}</span>
                </li>))}
            </ul>
          </details>)}
        <p className="text-xs text-slate-500">What it does: removes pieces of uploads that never finished; clears sign-ins that ended, notifications read more than 90 days ago and messages sent more than 30 days ago; refreshes database statistics; and makes older PDFs, photos and videos smaller (the original is kept when that does not save at least 10%).</p>
        {err ? <ErrorBox error={err} /> : null}
      </div>
    </Card>
  );
}
