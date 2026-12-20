'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import {
  ArrowLeft, Award, Bookmark, BookmarkCheck, CheckCircle2, ChevronDown, ClipboardList, Download, ExternalLink, FileText, Flag, GraduationCap, Lock, MessageSquareQuote,
  NotebookPen, PenLine, Printer, Route, Sparkles, Star, Target, Upload,
} from 'lucide-react';
import { api, downloadCsv, fmtDay } from '@/lib/api';
import { useBranding } from '@/lib/branding';
import { printAcademyCertificate, printTableReport, printWorksheet } from '@/lib/print-docs';
import { Stat, PageHeader } from '@/components/common';
import { Badge, Button, Card, Dialog, ErrorBox, Field, PageLoader, Select, Tabs, Textarea, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { embedUrl } from '@/components/training';
import { OfficeDoc } from '@/components/office-doc';
import { Catalogue, CourseCard, DIFFICULTY, LEVELS, Progress, Prose, Stars, label, useMeta } from './common';

// ================================================================ dashboard
/** `platform` holds the short courses on using the books and the platform: shown in their own tab. */
export function AcademyHome({ base, portfolio, platform }: { base: string; portfolio: string; platform?: React.ReactNode }) {
  const d = useQuery({ queryKey: ['academy', 'dashboard'], queryFn: () => api.get<any>('/academy/me/dashboard') });
  const cat = useQuery({ queryKey: ['academy', 'catalogue'], queryFn: () => api.get<any[]>('/academy/catalogue') });
  const meta = useMeta().data;
  const [tab, setTab] = useState<'home' | 'all' | 'platform'>('home'); const [edit, setEdit] = useState(false);
  useEffect(() => { const t = new URLSearchParams(window.location.search).get('tab'); if (t === 'platform') setTab('platform'); }, []);
  if (d.error || cat.error) return <ErrorBox error={d.error || cat.error} />;
  if (!d.data || !cat.data) return <PageLoader />;
  const x = d.data; const p = x.profile;
  return (
    <div className="space-y-6">
      <PageHeader title="Teacher Training" sub="Professional development courses for your role, and short courses on using your books and the platform. Learn at your own pace, keep a reflective journal and earn certificates for your portfolio.">
        <Link href={portfolio}><Button variant="secondary"><Award className="size-4" />My portfolio</Button></Link>
      </PageHeader>
      <Card className="flex flex-wrap items-center gap-4 p-4">
        <div className="grid size-11 place-items-center rounded-full bg-brand-50 text-brand-700"><Target className="size-5" /></div>
        <div className="min-w-0 flex-1">
          {p.role ? <p className="font-medium text-slate-900">{label(meta?.roles, p.role)}{p.stage ? ` · ${label(meta?.stages, p.stage)}` : ''}{p.department ? ` · ${p.department}` : ''}</p>
            : <p className="font-medium text-slate-900">Tell us your role to get course recommendations</p>}
          <p className="text-sm text-slate-600">{p.goals?.length ? `Goals: ${p.goals.map((g: string) => label(meta?.goals, g)).join(', ')}` : 'Choose your career goals too: we suggest courses that match them.'}</p>
        </div>
        <Button variant="secondary" onClick={() => setEdit(true)}>{p.role ? 'Change' : 'Set my role and goals'}</Button>
      </Card>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Assigned" value={x.assigned.length} sub={x.mandatoryLeft ? `${x.mandatoryLeft} mandatory left` : 'all mandatory done'} tone={x.mandatoryLeft ? 'amber' : 'green'} />
        <Stat label="In progress" value={x.inProgress.length} />
        <Stat label="Completed" value={x.completed.length} tone="green" />
        <Stat label="Training hours" value={x.hours} sub="from certificates" tone="brand" />
        <Stat label="Certificates" value={x.certificates.length} />
      </div>
      <div className="overflow-x-auto"><Tabs value={tab} onChange={setTab} tabs={[{ id: 'home', label: 'My learning' }, { id: 'all', label: 'All courses', count: cat.data.length }, ...(platform ? [{ id: 'platform' as const, label: 'Using the platform' }] : [])]} /></div>
      {tab === 'platform' ? platform : tab === 'all' ? <Catalogue courses={cat.data} base={base} meta={meta} /> : (
        <div className="space-y-8">
          <Shelf title="Assigned to me" empty="Your school has not assigned any courses yet." list={x.assigned} base={base} />
          <Shelf title="Continue learning" empty="Courses you start appear here, so you can carry on where you stopped." list={x.inProgress.filter((c: any) => !c.assigned)} base={base} hideEmpty={!!x.inProgress.length} />
          <Shelf title="Recommended for you" icon={<Sparkles className="size-4 text-amber-500" />} empty={p.role ? 'You have started every course that matches your profile. Browse All courses for more.' : 'Set your role and goals to see recommendations.'} list={x.recommended} base={base} />
          <Pathway steps={x.pathway} base={base} />
          {!!x.results.length && (
            <Card className="overflow-hidden"><h2 className="border-b border-slate-100 px-5 py-3 font-semibold">Recent assessment results</h2>
              <ul className="divide-y divide-slate-100 text-sm">{x.results.slice(0, 8).map((r: any) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5"><Link href={`${base}/${r.courseId}`} className="min-w-0 flex-1 truncate font-medium text-brand-700 hover:underline">{r.course}<span className="font-normal text-slate-600"> · {r.module ?? 'Final assessment'}</span></Link>
                  <ResultBadge r={r} /><span className="text-xs text-slate-500">{fmtDay(r.at)}</span></li>))}</ul></Card>)}
        </div>)}
      {edit && <ProfileDialog profile={p} onClose={() => setEdit(false)} />}
    </div>
  );
}
export const ResultBadge = ({ r }: { r: any }) => r.status === 'PENDING' ? <Badge tone="DRAFT">Waiting to be marked</Badge> : r.status === 'PASSED' ? <Badge tone="PUBLISHED">Passed · {r.score}%</Badge> : <Badge tone="danger">Not yet · {r.score}%</Badge>;

function Shelf({ title, list, base, empty, icon, hideEmpty }: { title: string; list: any[]; base: string; empty: string; icon?: React.ReactNode; hideEmpty?: boolean }) {
  if (!list.length && hideEmpty) return null;
  return (
    <section className="space-y-3"><h2 className="flex items-center gap-2 font-semibold text-slate-800">{icon}{title}</h2>
      {!list.length ? <p className="rounded-xl border border-dashed border-slate-300 p-5 text-sm text-slate-600">{empty}</p>
        : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{list.map((c) => <CourseCard key={c.id} c={c} href={`${base}/${c.id}`} />)}</div>}
    </section>
  );
}

function Pathway({ steps, base }: { steps: any[]; base: string }) {
  return (
    <Card className="p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Route className="size-4 text-brand-600" />Career development pathway</h2>
      <p className="mt-1 text-sm text-slate-600">The courses that build each stage of a school career. Your current stage is highlighted.</p>
      <ol className="mt-4 grid gap-3 md:grid-cols-4">
        {steps.map((s, i) => {
          const done = s.courses.filter((c: any) => c.done).length;
          return (
            <li key={s.key} className={cn('rounded-lg border p-3', s.current ? 'border-brand-300 bg-brand-50/60' : 'border-slate-200')}>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Stage {i + 1}{s.current && <span className="ms-2 rounded bg-brand-600 px-1.5 py-0.5 text-[10px] text-white">You</span>}</p>
              <p className="font-medium text-slate-900">{s.label}</p>
              <Progress value={s.courses.length ? (done / s.courses.length) * 100 : 0} className="my-2" />
              <ul className="space-y-1 text-sm">{s.courses.slice(0, 6).map((c: any) => (
                <li key={c.id} className="flex items-start gap-1.5"><CheckCircle2 className={cn('mt-0.5 size-3.5 shrink-0', c.done ? 'text-emerald-600' : 'text-slate-300')} /><Link href={`${base}/${c.id}`} className="hover:underline">{c.title}</Link></li>))}
                {!s.courses.length && <li className="text-slate-500">No published courses yet.</li>}</ul>
            </li>);
        })}
      </ol>
    </Card>
  );
}

export function ProfileDialog({ profile, onClose }: { profile: any; onClose: () => void }) {
  const meta = useMeta().data; const qc = useQueryClient(); const toast = useToast();
  const [f, setF] = useState({ role: profile.role ?? '', stage: profile.stage ?? '', department: profile.department ?? '', goals: (profile.goals ?? []) as string[] });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null);
  const save = async () => { setBusy(true); setErr(null); try { await api.put('/academy/me/profile', f); qc.invalidateQueries({ queryKey: ['academy'] }); toast('Saved'); onClose(); } catch (e) { setErr(e); setBusy(false); } };
  return (
    <Dialog open onOpenChange={onClose} title="My role and goals" description="We use these only to recommend courses. Your school can see your role and department.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="My role"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="">Choose…</option>{meta?.roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</Select></Field>
          <Field label="I teach"><Select value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}><option value="">Choose…</option>{meta?.stages.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</Select></Field>
        </div>
        <fieldset><legend className="mb-2 text-sm font-medium text-slate-700">My career development goals</legend>
          <div className="flex flex-wrap gap-2">{meta?.goals.map((g) => { const on = f.goals.includes(g.key); return (
            <button type="button" key={g.key} aria-pressed={on} onClick={() => setF({ ...f, goals: on ? f.goals.filter((x) => x !== g.key) : [...f.goals, g.key] })}
              className={cn('rounded-full border px-3 py-1 text-sm', on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 text-slate-700 hover:border-brand-400')}>{g.label}</button>); })}</div></fieldset>
        {err ? <ErrorBox error={err} /> : null}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy}>Save</Button></div>
      </form>
    </Dialog>
  );
}

// ================================================================ the course player
type View = { t: 'overview' } | { t: 'module'; id: string } | { t: 'lesson'; id: string } | { t: 'practice'; id: string } | { t: 'quiz'; id: string } | { t: 'final' } | { t: 'work' } | { t: 'finish' };
const key = (v: View) => `${v.t}:${'id' in v ? v.id : ''}`;

export function AcademyPlayer({ id, back }: { id: string; back: string }) {
  const q = useQuery({ queryKey: ['academy', 'course', id], queryFn: () => api.get<any>(`/academy/courses/${id}`) });
  const qc = useQueryClient(); const toast = useToast();
  const [view, setView] = useState<View | null>(null); const [outline, setOutline] = useState(false);
  const c = q.data;
  // resume where the teacher stopped
  useEffect(() => {
    if (!c || view) return;
    const lessons = c.modules.flatMap((m: any) => m.lessons);
    const last = c.enrolment?.lastLessonId && lessons.find((l: any) => l.id === c.enrolment.lastLessonId);
    setView(last ? { t: 'lesson', id: last.id } : { t: 'overview' });
  }, [c, view]);
  const flat = useMemo<View[]>(() => !c ? [] : [{ t: 'overview' }, ...c.modules.flatMap((m: any) => [{ t: 'module', id: m.id }, ...m.lessons.map((l: any) => ({ t: 'lesson', id: l.id })), { t: 'practice', id: m.id }, ...(m.quiz.length ? [{ t: 'quiz', id: m.id }] : [])]),
    ...(c.final.length ? [{ t: 'final' }] : []), ...(c.assignment?.title ? [{ t: 'work' }] : []), { t: 'finish' }] as View[], [c]);
  if (q.error) return <ErrorBox error={q.error} />;
  if (!c || !view) return <PageLoader />;
  const refresh = () => qc.invalidateQueries({ queryKey: ['academy'] });
  const go = (v: View) => {
    setView(v); setOutline(false); window.scrollTo({ top: 0, behavior: 'smooth' });
    if (v.t === 'lesson') api.post(`/academy/lessons/${v.id}/open`).catch(() => undefined);
  };
  const i = flat.findIndex((v) => key(v) === key(view));
  const next = flat[i + 1]; const prev = flat[i - 1];
  const lesson = view.t === 'lesson' ? c.modules.flatMap((m: any) => m.lessons).find((l: any) => l.id === view.id) : null;
  const mod = view.t === 'module' || view.t === 'practice' || view.t === 'quiz' ? c.modules.find((m: any) => m.id === view.id) : lesson ? c.modules.find((m: any) => m.id === lesson.moduleId) : null;

  return (
    <div className="space-y-4" dir={c.lang === 'ar' ? 'rtl' : undefined}>
      <Link href={back} className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline"><ArrowLeft className="size-4" />Teacher Training</Link>
      <Card className="flex flex-wrap items-center gap-4 p-4">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{c.code} · {LEVELS[c.level]?.name}</p>
          <h1 className="text-xl font-semibold text-slate-900" dir="auto">{c.title}</h1>
        </div>
        <div className="w-full sm:w-56"><div className="mb-1 flex justify-between text-xs text-slate-600"><span>Progress</span><span>{c.progress}%</span></div><Progress value={c.progress} /></div>
        <Button variant="secondary" className="lg:hidden" onClick={() => setOutline(!outline)}><ClipboardList className="size-4" />Contents<ChevronDown className={cn('size-4 transition', outline && 'rotate-180')} /></Button>
      </Card>
      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <nav aria-label="Course contents" className={cn('lg:block', outline ? 'block' : 'hidden')}><Outline c={c} view={view} go={go} /></nav>
        <div className="min-w-0 space-y-4">
          {view.t === 'overview' && <Overview c={c} start={() => { api.post(`/academy/courses/${c.id}/start`).then(refresh); const l = c.modules[0]?.lessons[0]; go(l ? { t: 'module', id: c.modules[0].id } : { t: 'overview' }); }} />}
          {view.t === 'module' && mod && <ModuleIntro m={mod} n={c.modules.indexOf(mod) + 1} />}
          {view.t === 'lesson' && lesson && <LessonView c={c} l={lesson} m={mod} onDone={async () => {
            try { const r = await api.post<any>(`/academy/lessons/${lesson.id}/complete`); await refresh(); if (r.completed) toast('Course complete. Your certificate is ready!'); if (next) go(next); }
            catch (e: any) { toast(e.message, 'err'); } }} />}
          {view.t === 'practice' && mod && <Practice c={c} m={mod} />}
          {view.t === 'quiz' && mod && <Quiz key={mod.id} c={c} title={`Module ${c.modules.indexOf(mod) + 1} quiz`} questions={mod.quiz} locked={mod.quizLocked ? 'Finish this module\'s lessons first.' : null}
            last={mod.quizResult} url={`/academy/courses/${c.id}/modules/${mod.id}/quiz`} onDone={refresh} />}
          {view.t === 'final' && <Quiz key="final" c={c} title="Final assessment" questions={c.final} locked={c.finalLocked ? 'Finish every lesson and module quiz to unlock the final assessment.' : null}
            last={c.finalResult} url={`/academy/courses/${c.id}/final`} onDone={refresh} final />}
          {view.t === 'work' && <Assignment c={c} onDone={refresh} />}
          {view.t === 'finish' && <Finish c={c} />}
          <div className="flex justify-between gap-2">
            {prev ? <Button variant="secondary" onClick={() => go(prev)}>Back</Button> : <span />}
            {next && view.t !== 'lesson' && <Button onClick={() => go(next)}>Next</Button>}
          </div>
        </div>
      </div>
    </div>
  );
}

function Outline({ c, view, go }: { c: any; view: View; go: (v: View) => void }) {
  const cur = key(view);
  const item = (v: View, text: React.ReactNode, state: 'done' | 'locked' | 'open', small = false) => (
    <button onClick={() => go(v)} aria-current={cur === key(v) ? 'step' : undefined}
      className={cn('flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-start text-sm', cur === key(v) ? 'bg-brand-50 font-medium text-brand-800' : 'text-slate-700 hover:bg-slate-50', small && 'ps-6')}>
      {state === 'done' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : state === 'locked' ? <Lock className="mt-0.5 size-4 shrink-0 text-slate-400" /> : <span className="mt-1.5 size-2 shrink-0 rounded-full border border-slate-400" />}
      <span className="min-w-0" dir="auto">{text}</span>
    </button>);
  return (
    <Card className="max-h-[75vh] space-y-1 overflow-y-auto p-2 lg:sticky lg:top-4">
      {item({ t: 'overview' }, 'Course overview', c.enrolment ? 'done' : 'open')}
      {c.modules.map((m: any, mi: number) => (
        <div key={m.id} className="pt-1">
          {item({ t: 'module', id: m.id }, <><span className="text-slate-500">Module {mi + 1}.</span> {m.title}</>, m.lessons.every((l: any) => l.completedAt) && (!m.quiz.length || m.quizResult?.status === 'PASSED') ? 'done' : 'open')}
          {m.lessons.map((l: any) => item({ t: 'lesson', id: l.id }, l.title, l.completedAt ? 'done' : l.locked ? 'locked' : 'open', true))}
          {item({ t: 'practice', id: m.id }, 'Case study, activity & journal', 'open', true)}
          {!!m.quiz.length && item({ t: 'quiz', id: m.id }, 'Module quiz', m.quizResult?.status === 'PASSED' ? 'done' : m.quizLocked ? 'locked' : 'open', true)}
        </div>))}
      <div className="border-t border-slate-100 pt-1">
        {!!c.final.length && item({ t: 'final' }, 'Final assessment', c.finalResult?.status === 'PASSED' ? 'done' : c.finalLocked ? 'locked' : 'open')}
        {c.assignment?.title && item({ t: 'work' }, 'Practical assignment', c.submission?.status === 'APPROVED' ? 'done' : 'open')}
        {item({ t: 'finish' }, 'Certificate & review', c.certificate ? 'done' : 'open')}
      </div>
    </Card>
  );
}

function Overview({ c, start }: { c: any; start: () => void }) {
  const meta = useMeta().data;
  return (
    <Card className="space-y-5 p-5">
      <Prose text={c.description} />
      <div className="flex flex-wrap gap-2 text-sm">
        <Badge>{c.hours} learning hours</Badge><Badge>{DIFFICULTY[c.difficulty]}</Badge><Badge>{c.modules.length} modules</Badge>
        <Badge>{c.mode === 'SEQUENTIAL' ? 'Step by step' : 'Any order'}</Badge><Badge>Pass mark {c.passMark}%</Badge><Stars value={c.rating?.avg} n={c.rating?.n} />
      </div>
      {c.audience && <p className="text-sm text-slate-700"><b>Who it is for:</b> {c.audience}</p>}
      {!!c.roles?.length && <p className="text-sm text-slate-600"><b className="text-slate-700">Roles:</b> {c.roles.map((r: string) => label(meta?.roles, r)).join(', ')}</p>}
      <div className="grid gap-5 md:grid-cols-2">
        <div><h3 className="mb-2 font-semibold">What you will be able to do</h3><ul className="list-disc space-y-1 ps-5 text-sm text-slate-700">{c.outcomes.map((o: string, i: number) => <li key={i}>{o}</li>)}</ul></div>
        <div><h3 className="mb-2 font-semibold">Before you start</h3><ul className="list-disc space-y-1 ps-5 text-sm text-slate-700">{c.prerequisites.map((o: string, i: number) => <li key={i}>{o}</li>)}</ul>
          <h3 className="mb-2 mt-4 font-semibold">To complete the course</h3>
          <ul className="list-disc space-y-1 ps-5 text-sm text-slate-700"><li>Finish every lesson</li><li>Pass each module quiz ({c.passMark}% or more)</li>{!!c.final.length && <li>Pass the final assessment</li>}{c.assignment?.title && <li>Have your practical assignment approved</li>}</ul></div>
      </div>
      {!!c.policies?.length && <Policies list={c.policies} />}
      <Button onClick={start}>{c.enrolment ? 'Continue' : 'Start the course'}</Button>
    </Card>
  );
}
function Policies({ list }: { list: any[] }) {
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4"><h3 className="flex items-center gap-2 font-semibold text-amber-900"><Flag className="size-4" />Local policies that apply to you</h3>
      <p className="mb-2 text-xs text-amber-900/80">Written and checked by your school or publisher. Always follow your school’s current policy.</p>
      {list.map((p) => <details key={p.id} className="border-t border-amber-200 py-2"><summary className="cursor-pointer text-sm font-medium text-amber-950">{p.title}{p.region ? ` · ${p.region}` : ''}</summary>
        <Prose text={p.body} className="mt-2 text-sm" />{p.source && <p className="mt-1 text-xs text-slate-600">Source: {p.source}</p>}</details>)}
    </div>);
}

function ModuleIntro({ m, n }: { m: any; n: number }) {
  return (
    <Card className="space-y-4 p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Module {n}</p>
      <h2 className="text-xl font-semibold" dir="auto">{m.title}</h2>
      <Prose text={m.intro} />
      <div><h3 className="mb-2 flex items-center gap-2 font-semibold"><Target className="size-4 text-brand-600" />Learning objectives</h3>
        <ul className="list-disc space-y-1 ps-5 text-sm text-slate-700" dir="auto">{m.objectives.map((o: string, i: number) => <li key={i}>{o}</li>)}</ul></div>
      <p className="text-sm text-slate-600">{m.lessons.length} lessons · about {m.lessons.reduce((s: number, l: any) => s + l.minutes, 0)} minutes{m.quiz.length ? ` · quiz of ${m.quiz.length} questions` : ''}</p>
    </Card>
  );
}

function LessonView({ c, l, m, onDone }: { c: any; l: any; m: any; onDone: () => Promise<void> }) {
  const qc = useQueryClient(); const toast = useToast();
  const marked = c.notes.some((n: any) => n.kind === 'BOOKMARK' && n.lessonId === l.id);
  const note = c.notes.find((n: any) => n.kind === 'NOTE' && n.lessonId === l.id);
  const [text, setText] = useState(note?.text ?? ''); const [busy, setBusy] = useState(false);
  useEffect(() => { setText(note?.text ?? ''); }, [l.id, note?.text]);
  const embed = l.kind === 'VIDEO' ? embedUrl(l.url) : null;
  const toggle = async () => { await api.post('/academy/notes', { courseId: c.id, lessonId: l.id, moduleId: m?.id, kind: 'BOOKMARK' }); qc.invalidateQueries({ queryKey: ['academy', 'course', c.id] }); };
  const saveNote = async () => {
    if (note) await api.patch(`/academy/notes/${note.id}`, { text }); else await api.post('/academy/notes', { courseId: c.id, lessonId: l.id, moduleId: m?.id, kind: 'NOTE', text });
    qc.invalidateQueries({ queryKey: ['academy', 'course', c.id] }); toast('Note saved');
  };
  return (
    <Card className="space-y-5 p-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{m?.title} · {l.minutes} min</p><h2 className="text-xl font-semibold" dir="auto">{l.title}</h2></div>
        <button onClick={toggle} className="focus-ring rounded-md p-2 text-slate-600 hover:bg-slate-100" aria-pressed={marked} aria-label={marked ? 'Remove bookmark' : 'Bookmark this lesson'} title={marked ? 'Remove bookmark' : 'Bookmark'}>
          {marked ? <BookmarkCheck className="size-5 fill-brand-100 text-brand-700" /> : <Bookmark className="size-5" />}</button>
      </div>
      {embed && <div className="relative aspect-video overflow-hidden rounded-lg bg-black"><iframe src={embed} title={l.title} className="absolute inset-0 size-full" allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen /></div>}
      {l.kind === 'LINK' && l.url && <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"><ExternalLink className="size-4" />Open the resource</a>}
      {l.fileId && l.fileMime === 'application/pdf' && <iframe src={`/api/academy/files/${l.fileId}`} title={l.fileName} className="h-[70vh] w-full rounded-lg border border-slate-200" />}
      {l.fileId && l.fileMime?.includes('presentation') && <div className="relative h-[60vh] overflow-hidden rounded-lg border border-slate-200 bg-slate-900"><OfficeDoc url={`/api/academy/files/${l.fileId}`} kind="pptx" /></div>}
      {l.fileId && <a href={`/api/academy/files/${l.fileId}`} className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline" download><Download className="size-4" />{l.fileName}</a>}
      <Prose text={l.body} />
      {l.example && <div className="rounded-lg border-s-4 border-brand-500 bg-brand-50/60 p-4"><h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-brand-800"><GraduationCap className="size-4" />In the classroom</h3><Prose text={l.example} className="text-sm" /></div>}
      {!!l.strategies?.length && <div><h3 className="mb-2 font-semibold">Strategies to try</h3><ul className="space-y-1.5 text-sm text-slate-700" dir="auto">{l.strategies.map((s: string, i: number) => <li key={i} className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />{s}</li>)}</ul></div>}
      <details className="rounded-lg border border-slate-200 p-3" open={!!note}>
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700"><NotebookPen className="size-4" />My private notes</summary>
        <Textarea className="mt-2" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Only you can see these notes." aria-label="My notes" />
        <div className="mt-2 flex justify-end"><Button size="sm" variant="secondary" onClick={saveNote} disabled={!text.trim() && !note}>Save note</Button></div>
      </details>
      <div className="flex justify-end">
        {l.locked ? <p className="flex items-center gap-1 text-sm text-slate-600"><Lock className="size-4" />Finish the earlier lessons and quizzes first.</p>
          : <Button loading={busy} onClick={async () => { setBusy(true); await onDone(); setBusy(false); }}>{l.completedAt ? 'Next' : 'Mark as complete and continue'}</Button>}
      </div>
    </Card>
  );
}

function Practice({ c, m }: { c: any; m: any }) {
  const qc = useQueryClient(); const toast = useToast(); const brand = useBranding();
  const answers = Object.fromEntries(c.notes.filter((n: any) => n.kind === 'JOURNAL' && n.moduleId === m.id).map((n: any) => [n.prompt, n.text]));
  const [j, setJ] = useState<Record<number, string>>(answers);
  useEffect(() => { setJ(answers); }, [m.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (i: number) => { await api.post('/academy/notes', { courseId: c.id, moduleId: m.id, kind: 'JOURNAL', prompt: i, text: j[i] ?? '' }); qc.invalidateQueries({ queryKey: ['academy', 'course', c.id] }); toast('Journal saved'); };
  return (
    <Card className="space-y-6 p-5">
      <h2 className="text-xl font-semibold" dir="auto">{m.title}: putting it into practice</h2>
      {m.caseStudy && <section><h3 className="mb-2 flex items-center gap-2 font-semibold"><MessageSquareQuote className="size-4 text-brand-600" />Case study</h3><div className="rounded-lg bg-slate-50 p-4"><Prose text={m.caseStudy} className="text-sm" /></div></section>}
      {m.activity && <section><h3 className="mb-2 flex items-center gap-2 font-semibold"><PenLine className="size-4 text-brand-600" />Learning activity</h3><Prose text={m.activity} className="text-sm" /></section>}
      {m.worksheet?.items?.length ? (
        <section className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-4"><FileText className="size-8 text-brand-600" />
          <div className="min-w-0 flex-1"><p className="font-medium">{m.worksheet.t}</p><p className="text-sm text-slate-600">Worksheet / template with {m.worksheet.items.length} prompts. Print it, or save it as a PDF.</p></div>
          <Button variant="secondary" onClick={() => printWorksheet({ course: c.title, module: m.title, title: m.worksheet.t, items: m.worksheet.items, journal: m.journal }, brand)}><Printer className="size-4" />Worksheet</Button>
        </section>) : null}
      {!!m.journal?.length && (
        <section className="space-y-3"><h3 className="flex items-center gap-2 font-semibold"><NotebookPen className="size-4 text-brand-600" />Reflective learning journal</h3>
          <p className="text-sm text-slate-600">Your journal is private: only you can read it.</p>
          {m.journal.map((jq: string, i: number) => (
            <div key={i}><label className="mb-1 block text-sm font-medium text-slate-700" htmlFor={`j-${m.id}-${i}`} dir="auto">{jq}</label>
              <Textarea id={`j-${m.id}-${i}`} rows={3} value={j[i] ?? ''} onChange={(e) => setJ({ ...j, [i]: e.target.value })} />
              <div className="mt-1 flex justify-end"><Button size="sm" variant="secondary" disabled={(j[i] ?? '') === (answers[i] ?? '')} onClick={() => save(i)}>Save</Button></div></div>))}
        </section>)}
      {m.summary && <section className="rounded-lg border-s-4 border-emerald-500 bg-emerald-50/60 p-4"><h3 className="mb-1 font-semibold text-emerald-900">Module summary</h3><Prose text={m.summary} className="text-sm" /></section>}
    </Card>
  );
}

/** One quiz: module quiz or final assessment, every question type. */
function Quiz({ c, title, questions, locked, last, url, onDone, final }: { c: any; title: string; questions: any[]; locked: string | null; last: any; url: string; onDone: () => void; final?: boolean }) {
  const toast = useToast();
  const [ans, setAns] = useState<Record<string, any>>({}); const [res, setRes] = useState<any>(null); const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try { const r = await api.post<any>(url, { answers: ans }); setRes(r); onDone(); if (r.completed) toast('Course complete. Your certificate is ready!'); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const byId = Object.fromEntries((res?.results ?? []).map((r: any) => [r.id, r]));
  const passed = last?.status === 'PASSED' && !res;
  return (
    <Card className="space-y-5 p-5">
      <div><h2 className="text-xl font-semibold">{title}</h2><p className="text-sm text-slate-600">{questions.length} questions · pass mark {c.passMark}%{final && questions.some((x) => x.kind === 'WRITTEN') ? ' · written answers are marked by your school' : ''}</p></div>
      {locked && <p className="flex items-center gap-2 rounded-lg bg-slate-50 p-4 text-sm text-slate-700"><Lock className="size-4" />{locked}</p>}
      {last && !res && <div className="flex flex-wrap items-center gap-2 text-sm">Last result: <ResultBadge r={last} />{last.feedback && <span className="text-slate-600">“{last.feedback}”</span>}</div>}
      {res && (
        <div className={cn('rounded-lg p-4 text-sm', res.status === 'PASSED' ? 'bg-emerald-50 text-emerald-900' : res.status === 'PENDING' ? 'bg-amber-50 text-amber-900' : 'bg-red-50 text-red-900')}>
          {res.status === 'PASSED' ? `Well done: ${res.score}%. You passed.` : res.status === 'PENDING' ? 'Thank you. Your objective answers are marked; your written answers will be marked by your school.' : `${res.score}%. You need ${res.pass}% to pass. Read the feedback and try again.`}
        </div>)}
      {!locked && !passed && last?.status !== 'PENDING' && (
        <ol className="space-y-5">
          {questions.map((x, n) => <li key={x.id} className="space-y-2"><QuestionInput n={n + 1} x={x} value={ans[x.id]} onChange={(v) => setAns({ ...ans, [x.id]: v })} result={byId[x.id]} /></li>)}
        </ol>)}
      {!locked && !passed && last?.status !== 'PENDING' && (!res || res.status === 'FAILED') && (
        <div className="flex justify-end gap-2">{res && <Button variant="secondary" onClick={() => { setRes(null); setAns({}); }}>Try again</Button>}
          {!res && <Button loading={busy} onClick={submit} disabled={questions.some((x) => ans[x.id] === undefined || ans[x.id] === '' || (Array.isArray(ans[x.id]) && !ans[x.id].length))}>Submit answers</Button>}</div>)}
    </Card>
  );
}

function QuestionInput({ n, x, value, onChange, result }: { n: number; x: any; value: any; onChange: (v: any) => void; result?: any }) {
  const locked = !!result;
  const head = <p className="font-medium text-slate-900" dir="auto"><span className="text-slate-500">{n}.</span> {x.prompt} <span className="text-xs font-normal text-slate-500">({x.points} {x.points === 1 ? 'mark' : 'marks'})</span></p>;
  const fb = result && result.correct !== null && (
    <p className={cn('text-sm', result.correct ? 'text-emerald-700' : 'text-red-700')}>{result.correct ? '✓ Correct' : result.marks > 0 ? `Partly correct (${result.marks}/${result.points})` : '✗ Not correct'}{result.explanation ? ` — ${result.explanation}` : ''}</p>);
  if (x.kind === 'WRITTEN') return <>{head}<Textarea rows={5} disabled={locked} value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-label={`Answer to question ${n}`} placeholder="Write a few sentences…" /></>;
  if (x.kind === 'MATCH') return (
    <>{head}<div className="space-y-2">{x.options.left.map((l: string, i: number) => (
      <div key={i} className="grid items-center gap-2 sm:grid-cols-2"><span className="text-sm text-slate-700" dir="auto">{l}</span>
        <Select disabled={locked} aria-label={`Match for ${l}`} value={value?.[i] ?? ''} onChange={(e) => { const a = [...(value ?? x.options.left.map(() => null))]; a[i] = e.target.value === '' ? null : Number(e.target.value); onChange(a.some((v) => v === null) ? a : a); }}>
          <option value="">Choose…</option>{x.options.right.map((r: string, j: number) => <option key={j} value={j}>{r}</option>)}</Select></div>))}</div>{fb}</>);
  const multi = x.kind === 'MULTI';
  return (
    <>{head}{multi && <p className="text-xs text-slate-500">Choose every correct answer.</p>}
      <div className="space-y-1.5">{x.options.map((o: string, i: number) => {
        const on = multi ? (value ?? []).includes(i) : value === i;
        return (
          <label key={i} className={cn('flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm', on ? 'border-brand-500 bg-brand-50' : 'border-slate-200 hover:bg-slate-50', locked && 'cursor-default')}>
            <input type={multi ? 'checkbox' : 'radio'} name={x.id} className="mt-0.5" disabled={locked} checked={on}
              onChange={() => onChange(multi ? (on ? (value ?? []).filter((v: number) => v !== i) : [...(value ?? []), i]) : i)} />
            <span dir="auto">{o}</span>
          </label>);
      })}</div>{fb}</>);
}

function Assignment({ c, onDone }: { c: any; onDone: () => void }) {
  const toast = useToast(); const s = c.submission;
  const [text, setText] = useState(s?.text ?? ''); const [file, setFile] = useState<any>(s?.fileId ? { id: s.fileId, name: s.fileName } : null); const [busy, setBusy] = useState(false); const [pct, setPct] = useState<number | null>(null);
  const upload = async (f: File) => {
    const fd = new FormData(); fd.append('file', f);
    try { setPct(0); const r = await api.upload<any>('/academy/my/files', fd, setPct); setFile(r); } catch (e: any) { toast(e.message, 'err'); } finally { setPct(null); }
  };
  const send = async () => { setBusy(true); try { await api.put(`/academy/courses/${c.id}/submission`, { text, fileId: file?.id ?? null }); toast('Sent for marking'); onDone(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); } };
  return (
    <Card className="space-y-4 p-5">
      <h2 className="text-xl font-semibold" dir="auto">Practical assignment: {c.assignment.title}</h2>
      <Prose text={c.assignment.brief} />
      {!!c.assignment.rubric?.length && <div><h3 className="mb-2 font-semibold">How it will be assessed</h3><ul className="list-disc space-y-1 ps-5 text-sm text-slate-700">{c.assignment.rubric.map((r: string, i: number) => <li key={i}>{r}</li>)}</ul></div>}
      {s && <div className="flex flex-wrap items-center gap-2 text-sm">Status: {s.status === 'APPROVED' ? <Badge tone="PUBLISHED">Approved</Badge> : s.status === 'REDO' ? <Badge tone="danger">Please improve and send again</Badge> : <Badge tone="DRAFT">Sent · waiting for marking</Badge>}
        {s.feedback && <span className="text-slate-700">“{s.feedback}”</span>}</div>}
      {s?.status !== 'APPROVED' && (<>
        <Field label="Your answer"><Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write your reflection here, or attach your work below." /></Field>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"><Upload className="size-4" />{pct !== null ? `Uploading ${pct}%` : 'Attach a file'}
            <input type="file" hidden accept=".pdf,.docx,.pptx,.xlsx,.jpg,.jpeg,.png,.webp" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} /></label>
          {file && <span className="text-sm text-slate-700">{file.name}</span>}
          <span className="text-xs text-slate-500">PDF, Word, PowerPoint, Excel or a photo · up to 15 MB. Remove pupils’ names from anything you upload.</span>
        </div>
        <div className="flex justify-end"><Button loading={busy} disabled={!text.trim() && !file} onClick={send}>Send for marking</Button></div>
      </>)}
    </Card>
  );
}

function Finish({ c }: { c: any }) {
  const qc = useQueryClient(); const toast = useToast();
  const [stars, setStars] = useState(c.review?.stars ?? 0); const [text, setText] = useState(c.review?.text ?? '');
  const save = async () => { try { await api.put(`/academy/courses/${c.id}/review`, { stars, text }); qc.invalidateQueries({ queryKey: ['academy', 'course', c.id] }); toast('Thank you for your review'); } catch (e: any) { toast(e.message, 'err'); } };
  return (
    <div className="space-y-4">
      <Card className="p-5">
        {c.certificate ? (
          <div className="flex flex-wrap items-center gap-4"><Award className="size-12 text-amber-500" /><div className="min-w-0 flex-1"><h2 className="text-xl font-semibold">Course complete</h2><p className="text-sm text-slate-600">Certificate {c.certificate.number}</p></div>
            <PrintCertificate id={c.certificate.id} /></div>
        ) : (
          <div><h2 className="text-xl font-semibold">Your certificate</h2><p className="mt-1 text-sm text-slate-600">Your certificate is issued as soon as you finish every lesson, pass the quizzes{c.final.length ? ' and the final assessment' : ''}{c.assignment?.title ? ', and your practical assignment is approved' : ''}.</p>
            <Progress value={c.progress} className="mt-3" /></div>)}
      </Card>
      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">Rate this course</h2>
        {!c.enrolment ? <p className="text-sm text-slate-600">Start the course to rate it.</p> : (<>
          <div className="flex gap-1" role="radiogroup" aria-label="Stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} role="radio" aria-checked={stars === n} aria-label={`${n} stars`} onClick={() => setStars(n)} className="focus-ring rounded"><Star className={cn('size-7', n <= stars ? 'fill-amber-400 text-amber-400' : 'text-slate-300')} /></button>)}</div>
          <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="What was most useful? What could be better? (optional)" aria-label="Review" />
          <div className="flex justify-end"><Button disabled={!stars} onClick={save}>Save review</Button></div></>)}
        {!!c.reviews.length && <ul className="divide-y divide-slate-100 border-t border-slate-100 pt-2">{c.reviews.map((r: any, i: number) => <li key={i} className="py-2 text-sm"><Stars value={r.stars} /> <span className="font-medium">{r.name}</span><p className="text-slate-700">{r.text}</p></li>)}</ul>}
      </Card>
    </div>
  );
}

export function PrintCertificate({ id, small }: { id: string; small?: boolean }) {
  const brand = useBranding(); const toast = useToast(); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const c = await api.get<any>(`/academy/certificates/${id}`);
      const url = `${location.origin}/verify/${c.number}`;
      const qr = await QRCode.toDataURL(url, { margin: 1, width: 300, errorCorrectionLevel: 'M' });
      printAcademyCertificate(c, c.settings, brand, qr, url);
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return <Button size={small ? 'sm' : 'md'} variant={small ? 'secondary' : 'primary'} loading={busy} onClick={go}><Printer className="size-4" />{small ? 'Certificate' : 'Print or save certificate'}</Button>;
}

// ================================================================ portfolio
export function Portfolio({ base, home = base }: { base: string; home?: string }) {
  const d = useQuery({ queryKey: ['academy', 'dashboard'], queryFn: () => api.get<any>('/academy/me/dashboard') });
  const notes = useQuery({ queryKey: ['academy', 'notes'], queryFn: () => api.get<any[]>('/academy/me/notes') });
  const brand = useBranding(); const [tab, setTab] = useState<'certs' | 'journal' | 'results'>('certs');
  if (d.error) return <ErrorBox error={d.error} />;
  if (!d.data || !notes.data) return <PageLoader />;
  const x = d.data;
  const rows = x.certificates.map((c: any) => [c.course, c.code, fmtDay(c.issuedAt), c.hours, c.number]);
  return (
    <div className="space-y-6">
      <Link href={home} className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline"><ArrowLeft className="size-4" />Teacher Training</Link>
      <PageHeader title="My professional development portfolio" sub="Your certificates, learning hours, journal and assessment results in one place.">
        <Button variant="secondary" disabled={!rows.length} onClick={() => downloadCsv('my-cpd-portfolio.csv', x.certificates.map((c: any) => ({ course: c.course, code: c.code, completed: fmtDay(c.issuedAt), hours: c.hours, certificate: c.number })))}><Download className="size-4" />Excel (CSV)</Button>
        <Button variant="secondary" disabled={!rows.length} onClick={() => printTableReport({ title: 'Professional development record', sub: x.certificates[0]?.name, head: ['Course', 'Code', 'Completed', 'Hours', 'Certificate no.'], rows, summary: [['Courses completed', x.completed.length], ['Learning hours', x.hours], ['Certificates', x.certificates.length]] }, brand)}><Printer className="size-4" />PDF</Button>
      </PageHeader>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Learning hours" value={x.hours} tone="brand" /><Stat label="Courses completed" value={x.completed.length} tone="green" /><Stat label="In progress" value={x.inProgress.length} /><Stat label="Journal entries" value={notes.data.filter((n) => n.kind === 'JOURNAL').length} />
      </div>
      <div className="overflow-x-auto"><Tabs value={tab} onChange={setTab} tabs={[{ id: 'certs', label: 'Certificates', count: x.certificates.length }, { id: 'journal', label: 'Journal, notes & bookmarks', count: notes.data.length }, { id: 'results', label: 'Results', count: x.results.length }]} /></div>
      {tab === 'certs' && (!x.certificates.length ? <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-600">Finish a course to earn your first certificate.</p> : (
        <div className="grid gap-3 md:grid-cols-2">{x.certificates.map((c: any) => (
          <Card key={c.id} className="flex items-center gap-3 p-4"><Award className="size-9 shrink-0 text-amber-500" /><div className="min-w-0 flex-1"><p className="font-medium">{c.course}</p><p className="text-xs text-slate-600">{c.code} · {fmtDay(c.issuedAt)} · {c.hours} h · {c.number}</p></div><PrintCertificate id={c.id} small /></Card>))}</div>))}
      {tab === 'journal' && (!notes.data.length ? <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-600">Your journal answers, notes and bookmarks will appear here. Only you can see them.</p> : (
        <Card className="divide-y divide-slate-100">{notes.data.map((n) => (
          <div key={n.id} className="p-4"><p className="text-xs text-slate-500"><Badge>{n.kind === 'JOURNAL' ? 'Journal' : n.kind === 'NOTE' ? 'Note' : 'Bookmark'}</Badge> <Link className="text-brand-700 hover:underline" href={`${base}/${n.courseId}`}>{n.course}</Link>{n.module ? ` · ${n.module}` : ''}{n.lesson ? ` · ${n.lesson}` : ''} · {fmtDay(n.at)}</p>
            {n.text && <p className="mt-1 whitespace-pre-line text-sm text-slate-800">{n.text}</p>}</div>))}</Card>))}
      {tab === 'results' && (
        <Card className="overflow-hidden"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">Course</th><th className="px-4 py-2">Assessment</th><th className="px-4 py-2">Result</th><th className="px-4 py-2">Feedback</th><th className="px-4 py-2">Date</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{x.results.map((r: any) => <tr key={r.id}><td className="px-4 py-2">{r.course}</td><td className="px-4 py-2">{r.module ?? 'Final assessment'}</td><td className="px-4 py-2"><ResultBadge r={r} /></td><td className="px-4 py-2 text-slate-600">{r.feedback}</td><td className="px-4 py-2">{fmtDay(r.at)}</td></tr>)}
            {x.submissions.map((s: any, i: number) => <tr key={`s${i}`}><td className="px-4 py-2">{s.course}</td><td className="px-4 py-2">Practical assignment</td><td className="px-4 py-2">{s.status === 'APPROVED' ? <Badge tone="PUBLISHED">Approved</Badge> : s.status === 'REDO' ? <Badge tone="danger">Improve</Badge> : <Badge tone="DRAFT">Waiting</Badge>}</td><td className="px-4 py-2 text-slate-600">{s.feedback}</td><td className="px-4 py-2">{fmtDay(s.at)}</td></tr>)}
          </tbody></table>{!x.results.length && !x.submissions.length && <p className="p-5 text-sm text-slate-600">No results yet.</p>}</Card>)}
    </div>
  );
}
