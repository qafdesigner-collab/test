'use client';
import { FeedbackEditor } from '@/components/classroom';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Badge, Button, Card, Dialog, EmptyState, ErrorBox, Input, PageLoader, Select, Textarea, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { PageHeader } from '@/components/common';
import { VoicePlayer } from '@/components/voice';
import { GAME_ICON, resultText, type GameResult } from '@/components/games/page-games';

type Work = { result?: GameResult | null; id: string; kind: 'TRACE' | 'DRAW' | 'READ' | 'PUZZLE' | 'MATCH' | 'MEMORY'; page: number; stars: number | null; comment: string; verdict: 'OK' | 'REDO' | null; audioId: string | null; hasImage: boolean; seenAt: string | null; createdAt: string; try?: number; student: string; part: string | null; book: string | null; element: string | null };

const LABEL: Record<string, string> = { DRAW: 'Drawing', READ: 'Read aloud', TRACE: 'Tracing', PUZZLE: 'Puzzle', MATCH: 'Matching', MEMORY: 'Memory game' };
const label = (k: string) => LABEL[k] ?? k;
const icon = (k: string) => GAME_ICON[k] ?? (k === 'DRAW' ? '🖍️' : k === 'READ' ? '🎤' : '✍️');
/** How a puzzle, matching or memory game went (instead of a picture). */
function GameCardTop({ w, big }: { w: Work; big?: boolean }) {
  const done = !!w.result?.done;
  return (
    <div className={cn('flex w-full flex-col items-center justify-center gap-1 px-3 text-center', big ? 'py-8' : 'h-36', done ? 'bg-gradient-to-br from-emerald-50 to-sky-50' : 'bg-gradient-to-br from-amber-50 to-orange-50')}>
      <span className={big ? 'text-6xl' : 'text-5xl'}>{GAME_ICON[w.kind]}</span>
      <span className={cn('rounded-full px-2.5 py-0.5 font-bold', big ? 'text-base' : 'text-xs', done ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900')}>{resultText(w.kind, w.result)}</span>
    </div>
  );
}

type ClassRow = { id: string; name: string; section: string; children: number; tasks: number; sent: number; new: number };
type Task = { type: 'BOOK' | 'HOMEWORK'; id: string; kind: string; title: string; page: number | null; book: string | null; createdAt: string; dueAt: string | null };
type Sub = { id: string; taskId: string; studentId: string; status: 'SUBMITTED' | 'GRADED' | 'RETURNED'; score: number | null; maxScore: number; late: boolean; createdAt: string };
type ClassWork = { class: { id: string; name: string; section: string }; date: string | null; dates: { date: string; tasks: number }[]; students: { id: string; name: string }[]; tasks: Task[]; works: (Work & { taskId: string; studentId: string })[]; homework: Sub[] };
const className = (c: { name: string; section?: string }) => `${c.name}${c.section ? ` ${c.section}` : ''}`;

/** Book work: first the teacher's classes, then one class — every child and every task, who sent it and who did not yet.
 *  "Newest work" keeps the old list of everything that came in. */
export function BookWorkPage() {
  const [view, setView] = useState<'classes' | 'newest'>('classes');
  const [classId, setClassId] = useState<string | null>(null);
  return (
    <div className="space-y-6">
      <PageHeader title="Book work" sub="Open a class to see, for every child, which book tasks (tracing, drawing, reading aloud, puzzle, matching and memory games) and homework they sent — and who has not yet. Open any work to look or listen, give stars, answer “well done” or “do it again” and write a comment." />
      <div className="flex flex-wrap gap-2" role="tablist">
        {([['classes', '🏫 By class'], ['newest', '🕒 Newest work']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={view === k} onClick={() => { setView(k); setClassId(null); }}
            className={cn('rounded-xl px-4 py-2 text-sm font-bold', view === k ? 'bg-brand-600 text-white shadow' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50')}>{l}</button>))}
      </div>
      {view === 'newest' ? <NewestWork /> : classId ? <ClassGrid classId={classId} onBack={() => setClassId(null)} /> : <ClassCards onOpen={setClassId} />}
    </div>
  );
}

function ClassCards({ onOpen }: { onOpen: (id: string) => void }) {
  const q = useQuery({ queryKey: ['book-work', 'classes'], queryFn: () => api.get<ClassRow[]>('/reader/work/classes') });
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  if (!q.data.length) return <EmptyState icon="🏫" title="No classes yet">When you teach a class, it shows here with the book work of every child.</EmptyState>;
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">{q.data.map((c) => {
      const max = c.children * c.tasks; const pct = max ? Math.round((c.sent / max) * 100) : 0;
      return (
        <button key={c.id} onClick={() => onOpen(c.id)} className="focus-ring space-y-3 rounded-2xl bg-white p-5 text-left shadow-sm ring-1 ring-slate-200 transition hover:shadow-md hover:ring-brand-300">
          <div className="flex items-center gap-3"><span className="grid size-12 place-items-center rounded-xl bg-brand-50 text-2xl">🏫</span>
            <div className="min-w-0 flex-1"><div className="truncate text-lg font-bold text-slate-900">{className(c)}</div>
              <div className="text-sm text-slate-600">{c.children} children · {c.tasks} task{c.tasks === 1 ? '' : 's'}</div></div>
            {c.new > 0 && <Badge tone="info">{c.new} new</Badge>}</div>
          {c.tasks > 0 ? <>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
            <p className="text-xs text-slate-600"><b className="text-emerald-700">{c.sent}</b> sent · <b className="text-rose-700">{max - c.sent}</b> not yet ({pct}% done)</p>
          </> : <p className="text-xs text-slate-500">No book tasks or homework for this class yet.</p>}
          <span className="inline-block text-sm font-bold text-brand-700">Open the class →</span>
        </button>);
    })}</div>
  );
}

/** One cell: what a child did with one task. */
function cellOf(d: ClassWork, t: Task, kid: string) {
  if (t.type === 'BOOK') {
    const w = d.works.find((x) => x.taskId === t.id && x.studentId === kid);
    return w ? { sent: true as const, w } : { sent: false as const };
  }
  const h = d.homework.find((x) => x.taskId === t.id && x.studentId === kid);
  return h ? { sent: true as const, h } : { sent: false as const, late: !!t.dueAt && new Date(t.dueAt) < new Date() };
}

function ClassGrid({ classId, onBack }: { classId: string; onBack: () => void }) {
  const [date, setDate] = useState('');
  const q = useQuery({ queryKey: ['book-work', 'class', classId, date], queryFn: () => api.get<ClassWork>(`/reader/work/classes/${classId}${date ? `?date=${date}` : ''}`), placeholderData: (p) => p });
  const [show, setShow] = useState<'all' | 'BOOK' | 'HOMEWORK'>('all'); const [onlyMissing, setOnlyMissing] = useState(false);
  const [open, setOpen] = useState<Work | null>(null);
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  const d = q.data;
  const tasks = d.tasks.filter((t) => show === 'all' || t.type === show);
  const doneOf = (kid: string) => tasks.filter((t) => cellOf(d, t, kid).sent).length;
  const kids = d.students.filter((k) => !onlyMissing || doneOf(k.id) < tasks.length);
  const sent = d.students.reduce((n, k) => n + doneOf(k.id), 0); const max = d.students.length * tasks.length;
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <Button variant="secondary" size="sm" onClick={onBack}>← All classes</Button>
        <h2 className="text-lg font-bold text-slate-900">{className(d.class)}</h2>
        <span className="text-sm text-slate-600">{d.students.length} children · {tasks.length} task{tasks.length === 1 ? '' : 's'}</span>
        {max > 0 && <span className="text-sm"><b className="text-emerald-700">{sent} sent</b> · <b className="text-rose-700">{max - sent} not yet</b></span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select value={show} onChange={(e) => setShow(e.target.value as any)} className="w-60" aria-label="Which tasks"><option value="all">Book work and homework</option><option value="BOOK">Book work only</option><option value="HOMEWORK">Homework only</option></Select>
          <label className="flex items-center gap-1.5 text-sm text-slate-700"><input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} className="size-4 accent-brand-600" />Only children with work missing</label>
        </div>
      </Card>
      <DateBar date={date} dates={d.dates ?? []} onPick={setDate} />
      {!tasks.length ? (date
        ? <EmptyState icon="📅" title={`No work was given on ${longDay(date)}`}>Choose another day, or one of the days above that has work.</EmptyState>
        : <EmptyState icon="📋" title="No tasks yet">Add a task on a book page (Open book → ✏️ Add task) or set homework — then you see here who sent it.</EmptyState>) : (
        <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <table className="min-w-full border-separate border-spacing-0 text-sm">
            <thead><tr>
              <th className="sticky left-0 z-10 min-w-[170px] border-b border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-bold text-slate-600">Child</th>
              <th className="border-b border-slate-200 bg-slate-50 px-2 py-2 text-xs font-bold text-slate-600">Done</th>
              {tasks.map((t) => { const n = d.students.filter((k) => cellOf(d, t, k.id).sent).length; return (
                <th key={t.id} className="min-w-[112px] max-w-[140px] border-b border-l border-slate-200 bg-slate-50 px-2 py-2 text-left align-top text-xs font-medium text-slate-700" title={t.title}>
                  <div className="flex items-start gap-1"><span className="text-base leading-none">{t.type === 'HOMEWORK' ? '📝' : icon(t.kind)}</span><span className="line-clamp-2 font-bold text-slate-900">{t.title || (t.type === 'HOMEWORK' ? 'Homework' : label(t.kind))}</span></div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-500">{t.type === 'HOMEWORK' ? (t.dueAt ? `Homework · due ${new Date(t.dueAt).toLocaleDateString()}` : 'Homework') : `${label(t.kind)}${t.page ? ` · p.${t.page}` : ''}`}</div>
                  {!date && <div className="truncate text-[11px] text-slate-400">given {shortDay(t.createdAt)}</div>}
                  <div className={cn('mt-1 inline-block rounded-full px-1.5 text-[11px] font-bold', n === d.students.length ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700')}>{n}/{d.students.length}</div>
                </th>); })}
            </tr></thead>
            <tbody>{kids.map((k) => { const done = doneOf(k.id); return (
              <tr key={k.id} className="group">
                <td className="sticky left-0 z-10 border-b border-slate-100 bg-white px-3 py-1.5 font-medium text-slate-900 group-hover:bg-slate-50">{k.name}</td>
                <td className="border-b border-slate-100 px-2 py-1.5 text-center group-hover:bg-slate-50"><span className={cn('rounded-full px-2 py-0.5 text-xs font-bold', done === tasks.length ? 'bg-emerald-100 text-emerald-800' : done === 0 ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900')}>{done}/{tasks.length}</span></td>
                {tasks.map((t) => <td key={t.id} className="border-b border-l border-slate-100 p-1 group-hover:bg-slate-50"><Cell c={cellOf(d, t, k.id)} t={t} onOpen={setOpen} /></td>)}
              </tr>); })}</tbody>
          </table>
        </div>)}
      <p className="text-xs text-slate-500">✅ well done · 📥 sent, not looked at yet · ✔ sent and seen · 🔁 asked to do it again · ⏳ not sent yet · ❗ homework past its due date. Click a sent book task to open it; click homework to mark it.</p>
      {open && <WorkDialog w={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** A day as YYYY-MM-DD in the browser's time zone. */
const ymd = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
const fromYmd = (v: string) => { const [y, m, dd] = v.split('-').map(Number); return new Date(y, m - 1, dd); };
const longDay = (v: string) => fromYmd(v).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Pick the day the work was given: any date, the day before or after, or one of the days that have work. */
function DateBar({ date, dates, onPick }: { date: string; dates: { date: string; tasks: number }[]; onPick: (v: string) => void }) {
  const today = ymd(new Date());
  const step = (n: number) => { const x = fromYmd(date || today); x.setDate(x.getDate() + n); onPick(ymd(x)); };
  return (
    <Card className="space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-slate-800">📅 Work given on</span>
        <Button size="sm" variant={date ? 'secondary' : 'primary'} onClick={() => onPick('')}>All days</Button>
        <Button size="sm" variant={date === today ? 'primary' : 'secondary'} onClick={() => onPick(today)}>Today</Button>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" aria-label="The day before" onClick={() => step(-1)}>‹</Button>
          <Input type="date" value={date} max={today} onChange={(e) => onPick(e.target.value)} className="h-9 w-40" aria-label="Choose a day" />
          <Button size="sm" variant="ghost" aria-label="The day after" onClick={() => step(1)} disabled={!date || date >= today}>›</Button>
        </div>
        {date && <span className="text-sm text-slate-600">{longDay(date)}</span>}
      </div>
      {dates.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-500">Days with work:</span>
          {dates.slice(0, 10).map((x) => (
            <button key={x.date} type="button" onClick={() => onPick(x.date)} aria-pressed={date === x.date}
              className={cn('focus-ring rounded-full px-2.5 py-1 text-xs font-medium ring-1', date === x.date ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50')}>
              {fromYmd(x.date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · {x.tasks}
            </button>))}
        </div>)}
    </Card>
  );
}

function Cell({ c, t, onOpen }: { c: ReturnType<typeof cellOf>; t: Task; onOpen: (w: Work) => void }) {
  const box = 'flex h-11 w-full flex-col items-center justify-center rounded-lg text-xs font-bold leading-tight';
  if (!c.sent) {
    const late = 'late' in c && c.late;
    return <div className={cn(box, late ? 'bg-rose-100 text-rose-800' : 'bg-slate-50 text-slate-400')} title={late ? 'Not sent — past the due date' : 'Not sent yet'}>{late ? '❗ Missing' : '⏳ Not yet'}</div>;
  }
  if ('h' in c && c.h) {
    const marked = c.h.status !== 'SUBMITTED';
    return <a href={`/teacher/assessments/${t.id}`} className={cn(box, 'focus-ring', marked ? 'bg-emerald-100 text-emerald-800' : 'bg-violet-100 text-violet-800')} title={c.h.late ? 'Sent late' : 'Sent'}>
      {marked ? `✅ ${c.h.score ?? '–'}/${c.h.maxScore}` : '📥 Sent'}{c.h.late && <span className="text-[10px] font-medium">late</span>}</a>;
  }
  const w = (c as any).w as Work;
  const tone = w.verdict === 'OK' ? 'bg-emerald-100 text-emerald-800' : w.verdict === 'REDO' ? 'bg-amber-100 text-amber-900' : !w.seenAt ? 'bg-violet-100 text-violet-800' : 'bg-sky-100 text-sky-800';
  const mark = w.verdict === 'OK' ? '✅' : w.verdict === 'REDO' ? '🔁' : !w.seenAt ? '📥' : '✔';
  return (
    <button type="button" onClick={() => onOpen(w)} className={cn(box, 'focus-ring hover:ring-2 hover:ring-brand-300', tone)} title={GAME_ICON[w.kind] ? resultText(w.kind, w.result) : `Sent ${new Date(w.createdAt).toLocaleString()}`}>
      <span>{mark} {w.stars !== null ? '⭐'.repeat(w.stars) || '0⭐' : !w.seenAt ? 'New' : 'Sent'}</span>
      {(w.try ?? 1) > 1 && <span className="text-[10px] font-medium">{w.try} tries</span>}
    </button>);
}

/** Everything students sent, newest first (the earlier Book work list). */
function NewestWork() {
  const classes = useQuery({ queryKey: ['compareClasses'], queryFn: () => api.get<any[]>('/compare/classes') });
  const [classId, setClassId] = useState('');
  const q = useQuery({ queryKey: ['book-work', classId], queryFn: () => api.get<Work[]>(`/reader/work${classId ? `?classId=${classId}` : ''}`) });
  const [open, setOpen] = useState<Work | null>(null);
  const mine = (classes.data ?? []).filter((c) => c.mine);
  return (
    <div className="space-y-6">
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <span className="text-sm font-medium text-slate-700">Class</span>
        <Select value={classId} onChange={(e) => setClassId(e.target.value)} className="w-60"><option value="">All my classes</option>{mine.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <span className="text-sm text-slate-500">{q.data ? `${q.data.length} sent · ${q.data.filter((w) => !w.seenAt).length} new` : ''}</span>
      </Card>
      {q.error ? <ErrorBox error={q.error} /> : !q.data ? <PageLoader /> : !q.data.length ? <EmptyState icon="🖍️" title="Nothing sent yet">When students trace or draw on a book page and press “Send to teacher”, it shows here.</EmptyState> : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">{q.data.map((w) => (
          <button key={w.id} onClick={() => setOpen(w)} className={cn('focus-ring overflow-hidden rounded-2xl bg-white text-left shadow-sm ring-1 ring-slate-200 transition hover:shadow-md', !w.seenAt && 'ring-2 ring-violet-400')}>
            {GAME_ICON[w.kind] ? <GameCardTop w={w} /> : w.kind === 'READ' ? <div className="grid h-36 w-full place-items-center bg-gradient-to-br from-amber-50 to-rose-50 text-5xl">🎤</div>
              : <img src={`/api/reader/work/${w.id}/image`} alt={`${w.student}'s ${w.kind === 'DRAW' ? 'drawing' : 'tracing'}`} loading="lazy" className="h-36 w-full bg-slate-50 object-contain" />}
            <div className="space-y-1 p-3 text-sm">
              <div className="flex items-center gap-2"><b className="flex-1 truncate text-slate-900">{w.student}</b>{!w.seenAt && <Badge tone="info">New</Badge>}
                {(w.try ?? 1) > 1 && <Badge tone="info">Try {w.try}</Badge>}{w.verdict === 'OK' && <Badge tone="PUBLISHED">✅ Good</Badge>}{w.verdict === 'REDO' && <Badge tone="DRAFT">🔁 Again</Badge>}</div>
              <p className="truncate text-slate-600">{icon(w.kind)} {w.element || label(w.kind)} · {w.book ?? ''} p.{w.page}</p>
              <p className="text-xs text-slate-500">{new Date(w.createdAt).toLocaleString()}{w.stars !== null ? ` · ${'⭐'.repeat(w.stars) || '0 ⭐'}` : ''}{w.comment ? ' · 💬' : ''}</p>
            </div>
          </button>))}</div>)}
      {open && <WorkDialog w={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function WorkDialog({ w, onClose }: { w: Work; onClose: () => void }) {
  const [comment, setComment] = useState(w.comment); const [stars, setStars] = useState<number | null>(w.stars); const [busy, setBusy] = useState(false);
  const [verdict, setVerdict] = useState<'OK' | 'REDO' | null>(w.verdict);
  const qc = useQueryClient(); const toast = useToast();
  const save = async () => {
    setBusy(true);
    try { await api.patch(`/reader/work/${w.id}`, { comment, ...(stars !== null ? { stars } : {}), ...(verdict ? { verdict } : {}) }); toast('Saved — the student can see your comment'); qc.invalidateQueries({ queryKey: ['book-work'] }); onClose(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={onClose} wide title={`${w.student} — ${w.element || label(w.kind)}`} description={`${w.book ?? ''}${w.part ? ` · ${w.part}` : ''} · page ${w.page} · sent ${new Date(w.createdAt).toLocaleString()}`}>
      <div className="space-y-4">
        {GAME_ICON[w.kind] ? <div className="overflow-hidden rounded-2xl ring-1 ring-slate-200"><GameCardTop w={w} big /></div> : w.kind === 'READ' ? (w.audioId ? <div className="rounded-2xl bg-amber-50 p-6"><p className="mb-2 text-sm font-medium text-slate-700">🎤 Listen to the reading</p><VoicePlayer id={w.audioId} big /></div>
            : <p className="text-slate-500">The recording was removed.</p>)
          : <img src={`/api/reader/work/${w.id}/image`} alt="Student's work" className="mx-auto max-h-[55vh] rounded-xl bg-slate-50 object-contain ring-1 ring-slate-200" />}
        <FeedbackEditor kind="page-work" targetId={w.id} />
        <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium text-slate-700">Your answer</span>
          <button type="button" onClick={() => setVerdict('OK')} className={cn('rounded-lg px-3 py-1.5 text-sm font-bold', verdict === 'OK' ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-800')}>✅ Well done</button>
          <button type="button" onClick={() => setVerdict('REDO')} className={cn('rounded-lg px-3 py-1.5 text-sm font-bold', verdict === 'REDO' ? 'bg-amber-500 text-white' : 'bg-amber-50 text-amber-900')}>🔁 Do it again</button></div>
        <div className="flex items-center gap-2"><span className="text-sm font-medium text-slate-700">Stars</span>
          {[0, 1, 2, 3].map((n) => <button key={n} type="button" onClick={() => setStars(n)} className={cn('rounded-lg px-2.5 py-1 text-sm', stars === n ? 'bg-amber-100 font-bold ring-2 ring-amber-400' : 'bg-slate-100')}>{n ? '⭐'.repeat(n) : '0'}</button>)}</div>
        <Textarea rows={3} maxLength={500} placeholder="Well done! Next time start from the top…" value={comment} onChange={(e) => setComment(e.target.value)} />
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Close</Button><Button loading={busy} onClick={save}>Save comment</Button></div>
      </div>
    </Dialog>
  );
}
