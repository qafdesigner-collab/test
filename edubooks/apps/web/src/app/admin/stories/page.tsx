'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, BookHeart, CheckCircle2, FileArchive, Plus, Trash2, X } from 'lucide-react';
import { fmtDuration, uploadBig } from '@/lib/big-upload';
import { api } from '@/lib/api';
import { Badge, Button, Card, Confirm, Dialog, EmptyState, Field, Input, PageLoader, Select } from '@/components/ui';
import { PageHeader } from '@/components/common';
import { useToast } from '@/components/ui/toast';
import { COLORS, EMOJIS, LANGUAGES, StoryCover } from '@/components/stories';

export default function AdminStories() {
  const q = useQuery({ queryKey: ['libStories'], queryFn: () => api.get<any[]>('/publishing/stories') });
  const [search, setSearch] = useState(''); const [lang, setLang] = useState(''); const [open, setOpen] = useState(false); const [imp, setImp] = useState(false); const [status, setStatus] = useState('');
  const toast = useToast(); const [sel, setSel] = useState<Set<string>>(new Set()); const [ask, setAsk] = useState(false); const [deleting, setDeleting] = useState(false);
  const list = useMemo(() => (q.data ?? []).filter((s) => (!lang || s.language === lang) && (!status || (status === 'draft' ? !s.published : s.published)) && (!search || `${s.title} ${s.tags?.join(' ')} ${s.level}`.toLowerCase().includes(search.toLowerCase()))), [q.data, search, lang, status]);
  const toggle = (id: string) => setSel((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allShown = list.length > 0 && list.every((s) => sel.has(s.id));
  const delSelected = async () => {
    setDeleting(true);
    try { const r = await api.post<{ deleted: number }>('/publishing/stories-delete', { ids: [...sel] }); toast(`${r.deleted} stor${r.deleted === 1 ? 'y' : 'ies'} deleted`); setSel(new Set()); setAsk(false); q.refetch(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setDeleting(false); }
  };
  const langs = [...new Set((q.data ?? []).map((s) => s.language))];
  return (
    <div className="space-y-6">
      <PageHeader title="Story library" sub="Extra stories outside the curriculum: upload a story once with its resources, then give it to schools and grades.">
        <Button variant="secondary" onClick={() => setImp(true)}><FileArchive className="size-4" />Upload many (zip)</Button>
        <Button onClick={() => setOpen(true)}><Plus className="size-4" />New story</Button>
      </PageHeader>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[['1', 'Upload a story', 'The story video, SWF or PDF, a cover, and as many resources as you like.'],
          ['2', 'Give it to schools', 'All schools, or chosen schools — and the grades they may use it for.'],
          ['3', 'The school picks grades', 'The school admin turns each story on for its grades or single classes.'],
          ['4', 'Read and learn', 'Teachers show or assign it; students find it on their Stories shelf.']].map(([n, t, d]) =>
          <Card key={n} className="p-4"><span className="grid size-7 place-items-center rounded-full bg-brand-600 text-sm font-bold text-white">{n}</span><p className="mt-2 font-semibold text-slate-900">{t}</p><p className="text-sm text-slate-500">{d}</p></Card>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <Input className="w-64" placeholder="Search stories…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search" />
        <Select className="w-48" value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language"><option value="">All languages</option>{langs.map((l) => <option key={l}>{l}</option>)}</Select>
        <Select className="w-40" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Drafts and published</option><option value="draft">Drafts only</option><option value="published">Published only</option></Select>
        {list.length > 0 && <Button variant="ghost" onClick={() => setSel(allShown ? new Set() : new Set([...sel, ...list.map((s) => s.id)]))}>{allShown ? 'Clear selection' : `Select all${list.length !== (q.data ?? []).length ? ' shown' : ''} (${list.length})`}</Button>}
      </div>
      {sel.size > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 shadow-sm">
          <span className="font-medium text-brand-900">{sel.size} stor{sel.size === 1 ? 'y' : 'ies'} selected</span>
          <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}><X className="size-4" />Clear</Button>
          <Button size="sm" variant="danger" className="ml-auto" onClick={() => setAsk(true)}><Trash2 className="size-4" />Delete selected</Button>
        </div>)}
      {!q.data ? <PageLoader /> : !q.data.length ? <EmptyState icon={<BookHeart className="size-10" />} title="No stories yet">Make your first story with “New story”.</EmptyState> : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {list.map((s) => (
            <div key={s.id} className="group/card relative">
            <label className={`absolute left-2 top-2 z-[1] grid size-8 cursor-pointer place-items-center rounded-lg bg-white/90 shadow ring-1 ring-slate-200 ${sel.size || sel.has(s.id) ? '' : 'opacity-0 group-hover/card:opacity-100 focus-within:opacity-100'}`} title="Select">
              <input type="checkbox" className="size-4 accent-brand-600" checked={sel.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Select ${s.title}`} />
            </label>
            <Link href={`/admin/stories/${s.id}`} onClick={(e) => { if (sel.size) { e.preventDefault(); toggle(s.id); } }} className={`focus-ring group block h-full overflow-hidden rounded-xl border bg-white shadow-sm hover:border-brand-300 hover:shadow ${sel.has(s.id) ? 'border-brand-500 ring-2 ring-brand-500' : 'border-slate-200'}`}>
              <StoryCover s={s} className="h-32 w-full" />
              <div className="space-y-1.5 p-3">
                <p className="line-clamp-2 font-semibold text-slate-900 group-hover:text-brand-700">{s.title}</p>
                <p className="text-xs text-slate-500">{[s.language, s.level, s.minutes ? `${s.minutes} min` : ''].filter(Boolean).join(' · ')}</p>
                <div className="flex flex-wrap gap-1">{s.published ? <Badge tone="PUBLISHED">Published</Badge> : <Badge tone="DRAFT">Draft</Badge>}<Badge>{s.resources} file{s.resources === 1 ? '' : 's'}</Badge></div>
                <p className="text-xs text-slate-500">{s.allSchools ? 'All schools' : s.schools ? `${s.schools} school${s.schools === 1 ? '' : 's'}` : 'Not given to schools yet'}{s.usedBy ? ` · used by ${s.usedBy}` : ''}</p>
              </div>
            </Link>
            </div>))}
        </div>)}
      <NewStory open={open} onOpenChange={setOpen} />
      <Confirm open={ask} onOpenChange={setAsk} danger loading={deleting} confirmLabel={`Delete ${sel.size} stor${sel.size === 1 ? 'y' : 'ies'}`} onConfirm={delSelected}
        title="Delete the selected stories?"
        body={<><p>{(q.data ?? []).filter((s) => sel.has(s.id)).slice(0, 8).map((s) => s.title).join(', ')}{sel.size > 8 ? ` and ${sel.size - 8} more` : ''}.</p>
          <p>They go away for every school, with their files, assignments and reading progress. This cannot be undone.</p>
          {(q.data ?? []).some((s) => sel.has(s.id) && s.published) && <p className="font-medium text-red-700">Some of them are published and may be in use.</p>}</>} />
      <ImportZip open={imp} onOpenChange={setImp} onDone={() => q.refetch()} />
    </div>
  );
}

function NewStory({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter(); const toast = useToast();
  const [d, setD] = useState({ title: '', language: 'English', level: '', emoji: '📖', color: COLORS[0] }); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { const s = await api.post<any>('/publishing/stories', d); router.push(`/admin/stories/${s.id}`); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New story" description="Next you add the story file and its resources.">
      <div className="space-y-3">
        <Field label="Title"><Input autoFocus value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} placeholder="e.g. The Brave Little Lion" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Language"><Select value={d.language} onChange={(e) => setD({ ...d, language: e.target.value })}>{LANGUAGES.map((l) => <option key={l}>{l}</option>)}</Select></Field>
          <Field label="Level" hint="optional"><Input value={d.level} onChange={(e) => setD({ ...d, level: e.target.value })} placeholder="e.g. Level 1 (KG)" /></Field>
        </div>
        <Field label="Picture (until you upload a cover)"><div className="flex flex-wrap gap-1">{EMOJIS.map((e) => <button key={e} type="button" onClick={() => setD({ ...d, emoji: e })} className={`size-9 rounded-lg text-xl ${d.emoji === e ? 'bg-brand-100 ring-2 ring-brand-500' : 'hover:bg-slate-100'}`}>{e}</button>)}</div></Field>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button loading={busy} disabled={d.title.trim().length < 2} onClick={go}>Create story</Button></div>
      </div>
    </Dialog>
  );
}

type ImportResult = { created: { id: string; title: string; file: string; resources: number; needs: string[]; pages?: number }[]; skipped: { file: string; reason: string }[] };

/** A whole story CD (or many stories) in one zip: every story SWF becomes a draft story with its cover and resources. */
function ImportZip({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const toast = useToast();
  const [d, setD] = useState({ language: 'English', level: '', tags: '' }); const [files, setFiles] = useState<File[]>([]);
  const [step, setStep] = useState<{ n: number; pct: number; left: number | null; reading?: boolean } | null>(null); const [res, setRes] = useState<ImportResult | null>(null);
  const close = (o: boolean) => { if (step) return; onOpenChange(o); if (!o) { setRes(null); setFiles([]); } };
  const go = async () => {
    if (!files.length) return;
    // one zip after the other; a zip that fails is reported and the rest go on
    const all: ImportResult = { created: [], skipped: [] };
    for (const [n, file] of files.entries()) {
      let reading = false;
      try {
        const uploadId = await uploadBig(file, (p) => setStep({ n, pct: p.pct, left: p.secondsLeft }));
        reading = true; setStep({ n, pct: 100, left: null, reading: true });
        const r = await api.post<ImportResult>('/publishing/stories-import', { uploadId, language: d.language, level: d.level || undefined, tags: d.tags.split(',').map((t) => t.trim()).filter(Boolean) });
        all.created.push(...r.created); all.skipped.push(...r.skipped.map((x) => ({ ...x, file: files.length > 1 ? `${file.name}: ${x.file}` : x.file })));
      } catch (e: any) {
        all.skipped.push({ file: file.name, reason: reading ? `${e.message} (a very big zip may still be importing — look in the library in a few minutes)` : e.message });
      }
      onDone();
    }
    setStep(null); setRes(all);
    if (!all.created.length) toast('No stories were imported — see the report.', 'err');
  };
  return (
    <Dialog open={open} onOpenChange={close} wide title="Upload many stories (zip)" description="Choose story zips — one story with its resources per zip, or a whole CD folder zipped. Each story becomes a draft you can check and publish.">
      {res ? (
        <div className="space-y-4">
          <p className="flex items-center gap-2 font-semibold text-emerald-700"><CheckCircle2 className="size-5" />{res.created.length} draft stor{res.created.length === 1 ? 'y' : 'ies'} made</p>
          <ul className="max-h-72 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200">
            {res.created.map((c) => (
              <li key={c.id} className="px-3 py-2 text-sm">
                <Link href={`/admin/stories/${c.id}`} className="font-medium text-brand-700 hover:underline">{c.title}</Link>
                <span className="text-slate-500"> · {c.pages ? `story app, ${c.pages} pages` : c.file}{c.resources ? ` · ${c.resources} more file${c.resources === 1 ? '' : 's'}` : ''}</span>
                {c.needs.length > 0 && <p className="mt-0.5 flex items-start gap-1 text-xs text-amber-700"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />It also loads {c.needs.slice(0, 4).join(', ')}{c.needs.length > 4 ? ` and ${c.needs.length - 4} more` : ''} — open it and check that it plays.</p>}
              </li>))}
          </ul>
          {res.skipped.length > 0 && (
            <details className="rounded-lg border border-slate-200 px-3 py-2 text-sm"><summary className="cursor-pointer text-slate-700">{res.skipped.length} file{res.skipped.length === 1 ? '' : 's'} skipped</summary>
              <ul className="mt-2 max-h-40 space-y-0.5 overflow-auto text-xs text-slate-500">{res.skipped.map((s) => <li key={s.file}><span className="font-mono">{s.file}</span> — {s.reason}</li>)}</ul>
            </details>)}
          <p className="text-sm text-slate-500">Next: open each story, check the title and cover, then publish it and choose who can use it.</p>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setRes(null)}>Upload more zips</Button><Button onClick={() => close(false)}>Done</Button></div>
        </div>
      ) : (
        <div className="space-y-3">
          <Field label="Zip files" hint="choose one or many (Ctrl+A in the file window picks them all) · up to 2 GB each"><Input type="file" accept=".zip" multiple disabled={!!step} onChange={(e) => setFiles(Array.from(e.target.files ?? []))} /></Field>
          {files.length > 1 && <p className="text-sm text-slate-600">{files.length} zip files chosen — they are imported one after the other.</p>}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Language"><Select value={d.language} onChange={(e) => setD({ ...d, language: e.target.value })}>{LANGUAGES.map((l) => <option key={l}>{l}</option>)}</Select></Field>
            <Field label="Level" hint="optional"><Input value={d.level} onChange={(e) => setD({ ...d, level: e.target.value })} placeholder="e.g. Level 1" /></Field>
            <Field label="Tags" hint="optional, comma-separated"><Input value={d.tags} onChange={(e) => setD({ ...d, tags: e.target.value })} placeholder="e.g. Readers" /></Field>
          </div>
          <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            <p className="font-medium text-slate-800">Many folders and zips on a Windows PC?</p>
            <p className="mt-0.5">Download the <a className="font-medium text-brand-700 underline" href="/tools/make-story-zips.ps1" download>story zip helper</a>, then run <span className="font-mono text-xs">powershell -ExecutionPolicy Bypass -File &quot;$HOME\Downloads\make-story-zips.ps1&quot; -Source &quot;E:\Readers\CD&quot;</span>. It puts every story zip — and a zip of every loose story folder — into one <span className="font-mono">story-zips</span> folder on your Desktop. Choose them all here.</p>
            <p className="mt-3 font-medium text-slate-800">How the stories are found</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li>Every story SWF becomes a story. CD menus and small buttons are skipped.</li>
              <li>A story app made from a CD (an Adobe AIR <span className="font-mono">.app</span> folder) stays one story: it opens on its first page, readers go page by page, and its icon becomes the cover.</li>
              <li>A zip (or folder) with one story: all its other files — worksheets, audio, pictures — become that story’s resources, and a picture called <span className="font-mono">cover</span> becomes its cover.</li>
              <li>Several stories in one folder: files with the same name as a story (an MP3, a PDF worksheet) become its resources; a same-name picture becomes its cover.</li>
              <li>The top folder name becomes a tag, so each CD stays together.</li>
              <li>Want exact titles? Put a <span className="font-mono">stories.csv</span> in the zip with the columns <span className="font-mono">file,title,language,level,summary,tags</span> — then only the files listed there are imported.</li>
            </ul>
          </div>
          {step && <div className="space-y-1"><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-600 transition-all" style={{ width: `${step.pct}%` }} /></div>
            <p className="text-xs text-slate-500">{files.length > 1 ? `Zip ${step.n + 1} of ${files.length} (${files[step.n]?.name}) · ` : ''}{step.reading ? 'Uploaded. Finding the stories… (a big CD can take a few minutes)' : `Uploading ${step.pct}%${step.left !== null ? ` · about ${fmtDuration(step.left)} left` : ''}`}</p></div>}
          <div className="flex justify-end gap-2"><Button variant="secondary" disabled={!!step} onClick={() => close(false)}>Cancel</Button><Button loading={!!step} disabled={!files.length} onClick={go}>{files.length > 1 ? `Upload and import ${files.length} zips` : 'Upload and import'}</Button></div>
        </div>)}
    </Dialog>
  );
}
