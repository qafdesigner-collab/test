'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, BookHeart, CheckCircle2, FileArchive, Plus } from 'lucide-react';
import { fmtDuration, uploadBig } from '@/lib/big-upload';
import { api } from '@/lib/api';
import { Badge, Button, Card, Dialog, EmptyState, Field, Input, PageLoader, Select } from '@/components/ui';
import { PageHeader } from '@/components/common';
import { useToast } from '@/components/ui/toast';
import { COLORS, EMOJIS, LANGUAGES, StoryCover } from '@/components/stories';

export default function AdminStories() {
  const q = useQuery({ queryKey: ['libStories'], queryFn: () => api.get<any[]>('/publishing/stories') });
  const [search, setSearch] = useState(''); const [lang, setLang] = useState(''); const [open, setOpen] = useState(false); const [imp, setImp] = useState(false);
  const list = useMemo(() => (q.data ?? []).filter((s) => (!lang || s.language === lang) && (!search || `${s.title} ${s.tags?.join(' ')} ${s.level}`.toLowerCase().includes(search.toLowerCase()))), [q.data, search, lang]);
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
      </div>
      {!q.data ? <PageLoader /> : !q.data.length ? <EmptyState icon={<BookHeart className="size-10" />} title="No stories yet">Make your first story with “New story”.</EmptyState> : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {list.map((s) => (
            <Link key={s.id} href={`/admin/stories/${s.id}`} className="focus-ring group overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm hover:border-brand-300 hover:shadow">
              <StoryCover s={s} className="h-32 w-full" />
              <div className="space-y-1.5 p-3">
                <p className="line-clamp-2 font-semibold text-slate-900 group-hover:text-brand-700">{s.title}</p>
                <p className="text-xs text-slate-500">{[s.language, s.level, s.minutes ? `${s.minutes} min` : ''].filter(Boolean).join(' · ')}</p>
                <div className="flex flex-wrap gap-1">{s.published ? <Badge tone="PUBLISHED">Published</Badge> : <Badge tone="DRAFT">Draft</Badge>}<Badge>{s.resources} file{s.resources === 1 ? '' : 's'}</Badge></div>
                <p className="text-xs text-slate-500">{s.allSchools ? 'All schools' : s.schools ? `${s.schools} school${s.schools === 1 ? '' : 's'}` : 'Not given to schools yet'}{s.usedBy ? ` · used by ${s.usedBy}` : ''}</p>
              </div>
            </Link>))}
        </div>)}
      <NewStory open={open} onOpenChange={setOpen} />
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

type ImportResult = { created: { id: string; title: string; file: string; resources: number; needs: string[] }[]; skipped: { file: string; reason: string }[] };

/** A whole story CD (or many stories) in one zip: every story SWF becomes a draft story with its cover and resources. */
function ImportZip({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const toast = useToast();
  const [d, setD] = useState({ language: 'English', level: '', tags: '' }); const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<{ pct: number; left: number | null } | 'reading' | null>(null); const [res, setRes] = useState<ImportResult | null>(null);
  const close = (o: boolean) => { if (step) return; onOpenChange(o); if (!o) { setRes(null); setFile(null); } };
  const go = async () => {
    if (!file) return;
    try {
      const uploadId = await uploadBig(file, (p) => setStep({ pct: p.pct, left: p.secondsLeft }));
      setStep('reading');
      const r = await api.post<ImportResult>('/publishing/stories-import', { uploadId, language: d.language, level: d.level || undefined, tags: d.tags.split(',').map((t) => t.trim()).filter(Boolean) });
      setRes(r);
    } catch (e: any) { toast(step === 'reading' ? `${e.message} — a big CD may still be importing; the library refreshes as stories arrive.` : e.message, 'err'); } finally { setStep(null); onDone(); }
  };
  return (
    <Dialog open={open} onOpenChange={close} wide title="Upload many stories (zip)" description="Zip a story CD folder, or a folder of SWF stories, and upload it. Each story becomes a draft you can check and publish.">
      {res ? (
        <div className="space-y-4">
          <p className="flex items-center gap-2 font-semibold text-emerald-700"><CheckCircle2 className="size-5" />{res.created.length} draft stor{res.created.length === 1 ? 'y' : 'ies'} made</p>
          <ul className="max-h-72 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200">
            {res.created.map((c) => (
              <li key={c.id} className="px-3 py-2 text-sm">
                <Link href={`/admin/stories/${c.id}`} className="font-medium text-brand-700 hover:underline">{c.title}</Link>
                <span className="text-slate-500"> · {c.file}{c.resources ? ` · ${c.resources} more file${c.resources === 1 ? '' : 's'}` : ''}</span>
                {c.needs.length > 0 && <p className="mt-0.5 flex items-start gap-1 text-xs text-amber-700"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />It also loads {c.needs.slice(0, 4).join(', ')}{c.needs.length > 4 ? ` and ${c.needs.length - 4} more` : ''} — open it and check that it plays.</p>}
              </li>))}
          </ul>
          {res.skipped.length > 0 && (
            <details className="rounded-lg border border-slate-200 px-3 py-2 text-sm"><summary className="cursor-pointer text-slate-700">{res.skipped.length} file{res.skipped.length === 1 ? '' : 's'} skipped</summary>
              <ul className="mt-2 max-h-40 space-y-0.5 overflow-auto text-xs text-slate-500">{res.skipped.map((s) => <li key={s.file}><span className="font-mono">{s.file}</span> — {s.reason}</li>)}</ul>
            </details>)}
          <p className="text-sm text-slate-500">Next: open each story, check the title and cover, then publish it and choose who can use it.</p>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setRes(null)}>Upload another zip</Button><Button onClick={() => close(false)}>Done</Button></div>
        </div>
      ) : (
        <div className="space-y-3">
          <Field label="Zip file" hint="up to 2 GB"><Input type="file" accept=".zip" disabled={!!step} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Language"><Select value={d.language} onChange={(e) => setD({ ...d, language: e.target.value })}>{LANGUAGES.map((l) => <option key={l}>{l}</option>)}</Select></Field>
            <Field label="Level" hint="optional"><Input value={d.level} onChange={(e) => setD({ ...d, level: e.target.value })} placeholder="e.g. Level 1" /></Field>
            <Field label="Tags" hint="optional, comma-separated"><Input value={d.tags} onChange={(e) => setD({ ...d, tags: e.target.value })} placeholder="e.g. Readers" /></Field>
          </div>
          <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            <p className="font-medium text-slate-800">How the stories are found</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li>Every story SWF becomes a story. CD menus and small buttons are skipped.</li>
              <li>Files with the same name next to it (an MP3, a PDF worksheet) become its resources; a same-name picture becomes its cover.</li>
              <li>The top folder name becomes a tag, so each CD stays together.</li>
              <li>Want exact titles? Put a <span className="font-mono">stories.csv</span> in the zip with the columns <span className="font-mono">file,title,language,level,summary,tags</span> — then only the files listed there are imported.</li>
            </ul>
          </div>
          {step && <div className="space-y-1"><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-600 transition-all" style={{ width: `${step === 'reading' ? 100 : step.pct}%` }} /></div>
            <p className="text-xs text-slate-500">{step === 'reading' ? 'Uploaded. Finding the stories… (a big CD can take a few minutes)' : `Uploading ${step.pct}%${step.left !== null ? ` · about ${fmtDuration(step.left)} left` : ''}`}</p></div>}
          <div className="flex justify-end gap-2"><Button variant="secondary" disabled={!!step} onClick={() => close(false)}>Cancel</Button><Button loading={!!step} disabled={!file} onClick={go}>Upload and import</Button></div>
        </div>)}
    </Dialog>
  );
}
