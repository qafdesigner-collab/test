'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookHeart } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, Button, Dialog, EmptyState, PageLoader, Tabs, cn } from '@/components/ui';
import { PageHeader, Table, Td } from '@/components/common';
import { useToast } from '@/components/ui/toast';
import { StoryCover } from '@/components/stories';

export default function SchoolStories() {
  const q = useQuery({ queryKey: ['schoolStories'], queryFn: () => api.get<any[]>('/school/stories') });
  const opts = useQuery({ queryKey: ['schoolStoryOptions'], queryFn: () => api.get<any>('/school/stories-options') });
  const [tab, setTab] = useState<'all' | 'on' | 'off'>('all'); const [edit, setEdit] = useState<any>(null);
  if (!q.data || !opts.data) return <PageLoader />;
  const cls = (id: string) => { const c = opts.data.classes.find((x: any) => x.id === id); return c ? `${c.name}${c.section ? ` ${c.section}` : ''}` : '?'; };
  const on = q.data.filter((s) => s.on.length); const list = tab === 'on' ? on : tab === 'off' ? q.data.filter((s) => !s.on.length) : q.data;
  return (
    <div className="space-y-5">
      <PageHeader title="Stories" sub="Extra stories from your publisher, outside the curriculum. Turn each one on for the grades — or single classes — that should read it." />
      <StoryRequests />
      {!q.data.length ? <EmptyState icon={<BookHeart className="size-10" />} title="No stories yet">When your publisher gives your school stories, they appear here.</EmptyState> : <>
        <div className="rounded-xl bg-brand-50 p-4 text-sm text-brand-900">Your publisher has given your school <b>{q.data.length} {q.data.length === 1 ? 'story' : 'stories'}</b>. Turned on: {on.length}. Teachers of those classes can show and assign them; students find them on their Stories shelf.</div>
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'all', label: 'All stories', count: q.data.length }, { id: 'on', label: 'On', count: on.length }, { id: 'off', label: 'Not used yet', count: q.data.length - on.length }]} />
        <Table head={['Story', 'Language · level', 'Allowed for', 'On for', '']}>
          {list.map((s) => <tr key={s.id} className="hover:bg-slate-50">
            <Td><Link href={`/school/stories/${s.id}`} className="flex items-center gap-3 font-medium text-slate-900 hover:text-brand-700"><StoryCover s={s} className="size-10 shrink-0 rounded-lg text-2xl" />{s.title}</Link></Td>
            <Td className="text-slate-600">{[s.language, s.level].filter(Boolean).join(' · ')}</Td>
            <Td className="text-slate-600">{s.allowedGrades.length ? s.allowedGrades.map((g: any) => g.name).join(', ') : 'All grades'}</Td>
            <Td>{s.on.length ? <div className="flex flex-wrap gap-1">{s.on.map((o: any) => <Badge key={o.gradeId} tone="PUBLISHED">{o.grade} – {o.classIds.length ? o.classIds.map(cls).join(', ') : 'all classes'}</Badge>)}</div> : <Badge>Not on yet</Badge>}</Td>
            <Td><Button size="sm" variant={s.on.length ? 'secondary' : 'primary'} onClick={() => setEdit(s)}>{s.on.length ? 'Change' : 'Turn on'}</Button></Td>
          </tr>)}
        </Table>
      </>}
      {edit && <TurnOn s={edit} opts={opts.data} onClose={() => setEdit(null)} />}
    </div>
  );
}

/** Students and parents ask for shop stories: say yes (the school gives the story; the publisher bills the school) or no. */
function StoryRequests() {
  const q = useQuery({ queryKey: ['storyRequests'], queryFn: () => api.get<any[]>('/school/story-requests') });
  const qc = useQueryClient(); const toast = useToast(); const [busy, setBusy] = useState('');
  if (!q.data?.length) return null;
  const decide = async (r: any, approve: boolean) => {
    const reply = approve ? '' : (window.prompt('Reason (optional, the family sees it)') ?? null);
    if (reply === null) return;
    setBusy(r.id);
    try { await api.post(`/school/story-requests/${r.id}/decide`, { approve, reply }); toast(approve ? `${r.studentName} has “${r.title}” now` : 'Request declined'); qc.invalidateQueries({ queryKey: ['storyRequests'] }); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  };
  return (
    <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
      <h2 className="font-semibold text-slate-900">🙋 Story requests <Badge tone="info">{q.data.length}</Badge></h2>
      <p className="text-sm text-slate-600">Students and parents asked for these stories from the story shop. If you say yes, the student gets the story now and your publisher bills the school for it.</p>
      <Table head={['Story', 'For', 'Asked by', 'Message', '']}>
        {q.data.map((r) => <tr key={r.id}>
          <Td><span className="font-medium text-slate-900">{r.emoji} {r.title}</span><span className="block text-xs text-slate-500">{[r.level, r.priceCents ? `price ${(r.priceCents / 100).toFixed(2)}` : ''].filter(Boolean).join(' · ')}</span></Td>
          <Td>{r.studentName}<span className="block text-xs text-slate-500">{r.className}</span></Td>
          <Td className="text-slate-600">{r.byParent ? `${r.requestedBy} (parent)` : 'The student'}</Td>
          <Td className="max-w-xs text-sm text-slate-600">{r.note}</Td>
          <Td><div className="flex gap-2"><Button size="sm" loading={busy === r.id} onClick={() => decide(r, true)}>Give the story</Button><Button size="sm" variant="ghost" disabled={busy === r.id} onClick={() => decide(r, false)}>No</Button></div></Td>
        </tr>)}
      </Table>
    </section>
  );
}

function TurnOn({ s, opts, onClose }: { s: any; opts: any; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast(); const [busy, setBusy] = useState(false);
  const grades = opts.grades.filter((g: any) => !s.allowedGrades.length || s.allowedGrades.some((a: any) => a.id === g.id));
  const [sel, setSel] = useState<Record<string, string[] | undefined>>(Object.fromEntries(s.on.map((o: any) => [o.gradeId, o.classIds])));
  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/school/stories/${s.id}`, { grades: Object.entries(sel).filter(([, v]) => v).map(([gradeId, classIds]) => ({ gradeId, classIds })) });
      qc.invalidateQueries({ queryKey: ['schoolStories'] }); toast('Saved'); onClose();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`Turn on “${s.title}”`} description="Choose the grades. For a grade you can also pick only some of its classes.">
      <div className="space-y-3">
        {!grades.length && <p className="text-sm text-slate-600">None of your classes is in a grade this story is offered for{s.allowedGrades.length ? ` (${s.allowedGrades.map((g: any) => g.name).join(', ')})` : ''}. Give your classes a grade in Classes first.</p>}
        {grades.map((g: any) => { const v = sel[g.id]; const classes = opts.classes.filter((c: any) => c.gradeId === g.id); return (
          <div key={g.id} className="rounded-lg border border-slate-200 p-3">
            <label className="flex items-center gap-2 font-medium text-slate-800"><input type="checkbox" checked={!!v} onChange={(e) => setSel({ ...sel, [g.id]: e.target.checked ? [] : undefined })} />{g.name}
              <span className="text-sm font-normal text-slate-500">{v ? (v.length ? `${v.length} of ${classes.length} classes` : 'all classes') : ''}</span></label>
            {v && classes.length > 1 && <div className="mt-2 flex flex-wrap gap-1 pl-6">
              <button type="button" onClick={() => setSel({ ...sel, [g.id]: [] })} className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', !v.length ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600')}>All classes</button>
              {classes.map((c: any) => { const on = v.includes(c.id); return <button key={c.id} type="button" onClick={() => setSel({ ...sel, [g.id]: on ? v.filter((x) => x !== c.id) : [...v, c.id] })}
                className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', on ? 'bg-brand-100 text-brand-800 ring-1 ring-brand-400' : 'bg-slate-50 text-slate-600 ring-1 ring-slate-200')}>{c.name}{c.section ? ` ${c.section}` : ''}</button>; })}
            </div>}
          </div>); })}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Save</Button></div>
      </div>
    </Dialog>
  );
}
