'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookHeart, CalendarClock, Send, Users, X } from 'lucide-react';
import { api, fmtDay } from '@/lib/api';
import { Button, Card, Dialog, EmptyState, Field, Input, PageLoader, Select, Textarea } from '@/components/ui';
import { PageHeader } from '@/components/common';
import { useToast } from '@/components/ui/toast';
import { StoryCover } from '@/components/stories';

const clsName = (c: any) => `${c.name}${c.section ? ` ${c.section}` : ''}`;

export default function TeacherStories() {
  const q = useQuery({ queryKey: ['teacherStories'], queryFn: () => api.get<any[]>('/teacher/stories') });
  const [classId, setClassId] = useState(''); const [assign, setAssign] = useState<any>(null); const [results, setResults] = useState<any>(null); const [plan, setPlan] = useState<any>(null);
  const qc = useQueryClient(); const toast = useToast();
  useEffect(() => { if (!classId && q.data?.length) setClassId((q.data.find((c) => c.stories.length) ?? q.data[0]).id); }, [q.data, classId]);
  if (!q.data) return <PageLoader />;
  const c = q.data.find((x) => x.id === classId);
  const unassign = async (id: string) => { await api.del(`/teacher/story-assignments/${id}`); qc.invalidateQueries({ queryKey: ['teacherStories'] }); toast('Removed from the class'); };
  return (
    <div className="space-y-5">
      <PageHeader title="Stories" sub="Extra stories your school turned on for your classes. Show one in class on the board, or assign it — you see who has finished.">
        {q.data.length > 0 && <Select className="w-56" aria-label="Class" value={classId} onChange={(e) => setClassId(e.target.value)}>{q.data.map((x) => <option key={x.id} value={x.id}>{clsName(x)}{x.grade ? ` · ${x.grade}` : ''} ({x.stories.length})</option>)}</Select>}
      </PageHeader>
      {!c || !c.stories.length ? <EmptyState icon={<BookHeart className="size-10" />} title="No stories for this class yet">Your school admin turns stories on for grades and classes (School → Stories).</EmptyState> : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {c.stories.map((s: any) => (
            <Card key={s.id} className="flex flex-col overflow-hidden">
              <Link href={`/teacher/stories/${s.id}`}><StoryCover s={s} className="h-32 w-full" /></Link>
              <div className="flex flex-1 flex-col gap-1 p-3">
                <Link href={`/teacher/stories/${s.id}`} className="line-clamp-2 font-semibold text-slate-900 hover:text-brand-700">{s.title}</Link>
                <p className="text-xs text-slate-500">{[s.language, s.level, s.minutes ? `${s.minutes} min` : ''].filter(Boolean).join(' · ')}</p>
                <p className="text-xs text-slate-600">{s.finished} of {c.students} finished</p>
                {s.assignmentId && <span className="inline-flex w-fit items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800">Assigned{s.dueAt && ` · due ${fmtDay(s.dueAt)}`}
                  <button aria-label="Unassign" onClick={() => unassign(s.assignmentId)}><X className="size-3" /></button></span>}
                <div className="mt-auto flex flex-wrap gap-1.5 pt-2">
                  <Link href={`/teacher/stories/${s.id}`} className="focus-ring inline-flex h-8 items-center rounded-lg bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700">Show in class</Link>
                  <Button size="sm" variant="secondary" onClick={() => setAssign(s)}><Send className="size-4" />{s.assignmentId ? 'Change' : 'Assign'}</Button>
                  <Button size="sm" variant="ghost" onClick={() => setResults(s)} aria-label="Who finished"><Users className="size-4" /></Button>
                  {s.mainExt === 'pack' && <Button size="sm" variant="secondary" onClick={() => setPlan(s)}><CalendarClock className="size-4" />Plan levels</Button>}
                </div>
              </div>
            </Card>))}
        </div>)}
      {assign && c && <Assign s={assign} cls={c} onClose={() => setAssign(null)} />}
      {results && c && <Results s={results} cls={c} onClose={() => setResults(null)} />}
      {plan && c && <PlanLevels s={plan} cls={c} onClose={() => setPlan(null)} />}
    </div>
  );
}

function Assign({ s, cls, onClose }: { s: any; cls: any; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast(); const [busy, setBusy] = useState(false);
  const [due, setDue] = useState(s.dueAt ? s.dueAt.slice(0, 10) : ''); const [note, setNote] = useState('');
  const go = async () => {
    setBusy(true);
    try { await api.post(`/teacher/stories/${s.id}/assign`, { classId: cls.id, dueAt: due ? new Date(`${due}T23:59:00`).toISOString() : null, note }); qc.invalidateQueries({ queryKey: ['teacherStories'] }); toast(`Assigned to ${clsName(cls)}`); onClose(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`Assign “${s.title}”`} description={`The students of ${clsName(cls)} see it first on their Stories shelf.`}>
      <div className="space-y-3">
        <Field label="Due" hint="optional"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        <Field label="Note for the students" hint="optional"><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Watch the story, then do the worksheet." /></Field>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={go}>Assign</Button></div>
      </div>
    </Dialog>
  );
}

function Results({ s, cls, onClose }: { s: any; cls: any; onClose: () => void }) {
  const q = useQuery({ queryKey: ['storyResults', s.id, cls.id], queryFn: () => api.get<any[]>(`/teacher/stories/${s.id}/results?classId=${cls.id}`) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={s.title} description={`${clsName(cls)}: who has watched or read it`}>
      {!q.data ? <PageLoader /> : !q.data.length ? <p className="text-sm text-slate-500">No students in this class.</p> : (
        <ul className="max-h-[60vh] divide-y divide-slate-100 overflow-auto">
          {q.data.map((r) => <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate text-slate-800">{r.name}</span>
            <span className="h-1.5 w-28 overflow-hidden rounded bg-slate-100"><span className="block h-full rounded bg-brand-500" style={{ width: `${r.percent}%` }} /></span>
            <span className="w-24 text-right text-xs text-slate-500">{r.finishedAt ? '⭐ Finished' : r.percent ? `${r.percent}%` : 'Not started'}</span>
          </li>)}
        </ul>)}
    </Dialog>
  );
}

type PlanRow = { n: number; title: string; date: string; after: boolean; items: number; started: number; finished: number };
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * A story pack's levels for one class: the day each level opens (empty = open now), and whether it waits until the
 * student has done the level before it. Students cannot open a level before then — not even with a copied link.
 */
function PlanLevels({ s, cls, onClose }: { s: any; cls: any; onClose: () => void }) {
  const toast = useToast(); const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['storyPlan', s.id, cls.id], queryFn: () => api.get<{ students: number; levels: any[] }>(`/teacher/stories/${s.id}/plan?classId=${cls.id}`) });
  const [rows, setRows] = useState<PlanRow[] | null>(null);
  const [from, setFrom] = useState(ymd(new Date())); const [every, setEvery] = useState('7');
  useEffect(() => {
    if (q.data && !rows) setRows(q.data.levels.map((l) => ({ n: l.n, title: l.title, date: l.opensAt ? ymd(new Date(l.opensAt)) : '', after: l.afterPrevious, items: l.items, started: l.started, finished: l.finished })));
  }, [q.data, rows]);
  const set = (n: number, d: Partial<PlanRow>) => setRows((r) => r!.map((x) => (x.n === n ? { ...x, ...d } : x)));
  const fill = () => {
    const start = new Date(`${from}T00:00:00`);
    setRows((r) => r!.map((x, i) => ({ ...x, date: ymd(new Date(start.getTime() + i * Number(every) * 86400_000)) })));
  };
  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/teacher/stories/${s.id}/plan`, { classId: cls.id, levels: rows!.map((x) => ({ n: x.n, opensAt: x.date ? new Date(`${x.date}T00:00:00`).toISOString() : null, afterPrevious: x.after })) });
      toast(`Level plan saved for ${clsName(cls)}`); onClose();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const today = ymd(new Date());
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`Plan the levels of “${s.title}”`} description={`${clsName(cls)}: when each level opens for the students. A level without a date is open now.`}>
      {!rows || !q.data ? <PageLoader /> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-2 rounded-xl bg-brand-50 p-3">
            <Field label="First level opens"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="Then one level"><Select value={every} onChange={(e) => setEvery(e.target.value)}>
              <option value="1">every day</option><option value="2">every 2 days</option><option value="3">every 3 days</option><option value="7">every week</option><option value="14">every 2 weeks</option>
            </Select></Field>
            <Button variant="secondary" onClick={fill}><CalendarClock className="size-4" />Fill in the dates</Button>
          </div>
          <ul className="max-h-[50vh] space-y-2 overflow-auto">
            {rows.map((x) => { const openNow = (!x.date || x.date <= today) && !x.after; return (
              <li key={x.n} className="rounded-xl border border-slate-200 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-600 text-sm font-bold text-white">{x.n}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold text-slate-900">{x.title}</span>
                  <span className={openNow ? 'rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800' : 'rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800'}>
                    {openNow ? 'Open' : x.date && x.date > today ? `🔒 Opens ${fmtDay(`${x.date}T00:00:00`)}` : '🔒 After the level before'}</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                  <Input type="date" value={x.date} onChange={(e) => set(x.n, { date: e.target.value })} aria-label={`Level ${x.n} opens on`} className="h-9 w-44" />
                  {x.n > 1 && <label className="flex items-center gap-1.5 text-slate-700"><input type="checkbox" checked={x.after} onChange={(e) => set(x.n, { after: e.target.checked })} />only after level {x.n - 1} is done</label>}
                  {!openNow && <button className="text-brand-700 underline" onClick={() => set(x.n, { date: '', after: false })}>Open now</button>}
                  <span className="ml-auto text-xs text-slate-500">{x.items} items · {x.finished} of {q.data!.students} students finished{x.started > x.finished ? ` · ${x.started - x.finished} started` : ''}</span>
                </div>
              </li>); })}
          </ul>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Save the plan</Button></div>
        </div>)}
    </Dialog>
  );
}
