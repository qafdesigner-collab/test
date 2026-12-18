'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookHeart, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, Button, Card, Dialog, EmptyState, Field, Input, PageLoader, Select } from '@/components/ui';
import { PageHeader } from '@/components/common';
import { useToast } from '@/components/ui/toast';
import { COLORS, EMOJIS, LANGUAGES, StoryCover } from '@/components/stories';

export default function AdminStories() {
  const q = useQuery({ queryKey: ['libStories'], queryFn: () => api.get<any[]>('/publishing/stories') });
  const [search, setSearch] = useState(''); const [lang, setLang] = useState(''); const [open, setOpen] = useState(false);
  const list = useMemo(() => (q.data ?? []).filter((s) => (!lang || s.language === lang) && (!search || `${s.title} ${s.tags?.join(' ')} ${s.level}`.toLowerCase().includes(search.toLowerCase()))), [q.data, search, lang]);
  const langs = [...new Set((q.data ?? []).map((s) => s.language))];
  return (
    <div className="space-y-6">
      <PageHeader title="Story library" sub="Extra stories outside the curriculum: upload a story once with its resources, then give it to schools and grades.">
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
