'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, Copy, Eye, EyeOff, Pencil, Plus, RotateCcw, Search, Trash2, Upload } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session';
import { Badge, Button, Card, Confirm, Dialog, ErrorBox, Field, Input, PageLoader, Select, StatusBadge, Tabs, Textarea, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { CourseIcon, CourseThumb, DIFFICULTY, ICONS, L_KIND, LEVELS, Prose, Q_KIND, label, useMeta } from './common';

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const COLORS = ['#4f46e5', '#0f766e', '#7c3aed', '#b45309', '#be185d', '#0e7490', '#b91c1c', '#334155'];

// ================================================================ course list
export function CourseManager({ base, school }: { base: string; school?: boolean }) {
  const q = useQuery({ queryKey: ['academy', 'manage'], queryFn: () => api.get<any[]>('/academy/manage/courses') });
  const me = useMe().data as any; const isAdmin = me?.roles?.includes('PUBLISHER_ADMIN');
  const st = useQuery({ queryKey: ['academy', 'settings'], queryFn: () => api.get<any>('/academy/settings'), enabled: !school });
  const qc = useQueryClient(); const toast = useToast(); const router = useRouter();
  const [adding, setAdding] = useState(false); const [f, setF] = useState({ q: '', status: '', level: '' }); const [busy, setBusy] = useState('');
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  const match = (c: any) => (!f.q || `${c.title} ${c.code}`.toLowerCase().includes(f.q.toLowerCase())) && (!f.status || c.status === f.status) && (!f.level || String(c.level) === f.level);
  const own = q.data.filter((c) => c.editable && match(c)); const lib = q.data.filter((c) => !c.editable && match(c));
  const act = async (k: string, fn: () => Promise<any>, ok: string) => { setBusy(k); try { const r = await fn(); qc.invalidateQueries({ queryKey: ['academy'] }); toast(ok); return r; } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); } };
  const removed = st.data?.removedCodes ?? [];
  const row = (c: any) => (
    <tr key={c.id} className={cn(c.hidden && 'opacity-60')}>
      <td className="px-4 py-2.5"><Link href={`${base}/${c.id}`} className="flex items-center gap-2 font-medium text-brand-700 hover:underline"><span className="grid size-7 shrink-0 place-items-center rounded text-white" style={{ background: c.color }}><CourseIcon name={c.icon} className="size-4" /></span>
        <span className="min-w-0"><span className="block">{c.title}</span><span className="text-xs font-normal text-slate-500">{c.code} · {LEVELS[c.level]?.short} · {c.hours} h</span></span></Link></td>
      <td className="hidden px-4 py-2.5 md:table-cell">{c.modules} · {c.lessons} · {c.questions}</td>
      <td className="hidden px-4 py-2.5 sm:table-cell">{c.learners} / {c.completed}</td>
      <td className="px-4 py-2.5"><div className="flex flex-wrap gap-1"><StatusBadge status={c.status} />{c.mandatory && <Badge tone="danger">Mandatory</Badge>}{c.hidden && <Badge>Hidden</Badge>}</div></td>
      <td className="px-4 py-2.5 text-end">{school && !c.editable && (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="secondary" loading={busy === `c${c.id}`} onClick={async () => { const r = await act(`c${c.id}`, () => api.post(`/academy/manage/courses/${c.id}/copy`), 'Copied. Edit your copy, then publish it for your teachers.'); if (r) router.push(`${base}/${r.id}`); }} title="Make our own copy to edit"><Copy className="size-4" /><span className="hidden lg:inline">Copy to edit</span></Button>
          <Button size="sm" variant="ghost" loading={busy === `h${c.id}`} onClick={() => act(`h${c.id}`, () => api.post(`/academy/school/hidden/${c.id}`, { hidden: !c.hidden }), c.hidden ? 'Shown to your teachers' : 'Hidden from your teachers')} aria-label={c.hidden ? 'Show to our teachers' : 'Hide from our teachers'} title={c.hidden ? 'Show to our teachers' : 'Hide from our teachers'}>{c.hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}</Button>
        </div>)}</td>
    </tr>);
  const table = (list: any[], empty: string) => (
    <Card className="overflow-x-auto">{!list.length ? <p className="p-6 text-center text-sm text-slate-600">{empty}</p> : (
      <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">Course</th><th className="hidden px-4 py-2 md:table-cell">Modules · lessons · questions</th><th className="hidden px-4 py-2 sm:table-cell">Learners / completed</th><th className="px-4 py-2">Status</th><th className="px-4 py-2" /></tr></thead>
        <tbody className="divide-y divide-slate-100">{list.map(row)}</tbody></table>)}</Card>);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[12rem] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" /><Input className="pl-9" placeholder="Search courses…" aria-label="Search courses" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></label>
        <Select className="w-auto" aria-label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Any status</option><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option><option value="ARCHIVED">Archived</option></Select>
        <Select className="w-auto" aria-label="Level" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}><option value="">All levels</option>{[1, 2, 3].map((l) => <option key={l} value={l}>{LEVELS[l].name}</option>)}</Select>
        {!school && isAdmin && removed.length > 0 && <Button variant="secondary" loading={busy === 'r'} onClick={() => act('r', () => api.post('/academy/library/restore', {}), 'Built-in courses restored as drafts')}><RotateCcw className="size-4" />Restore {removed.length} removed built-in course{removed.length > 1 ? 's' : ''}</Button>}
        <Button onClick={() => setAdding(true)}><Plus className="size-4" />New course</Button>
      </div>
      {!school && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">New and built-in content stays in <b>Draft</b> until an academic admin (publisher admin) reviews it and presses <b>Approve and publish</b>. Teachers only see published courses.</p>}
      {school ? (<>
        <section className="space-y-2"><h2 className="font-semibold">Our school’s courses</h2>{table(own, 'No courses of your own yet. Copy a library course to adapt it, or make a new one.')}</section>
        <section className="space-y-2"><h2 className="font-semibold">Publisher library</h2><p className="text-sm text-slate-600">Published by your publisher. Hide a course you do not want your teachers to see, or copy it to edit your own version.</p>{table(lib, 'Your publisher has not published any courses yet.')}</section>
      </>) : table(own, 'No courses yet.')}
      {adding && <NewCourse base={base} onClose={() => setAdding(false)} />}
    </div>
  );
}

function NewCourse({ base, onClose }: { base: string; onClose: () => void }) {
  const [f, setF] = useState({ code: '', title: '', level: 1 }); const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null); const router = useRouter();
  const save = async () => { setBusy(true); setErr(null); try { const c = await api.post<any>('/academy/manage/courses', f); router.push(`${base}/${c.id}`); } catch (e) { setErr(e); setBusy(false); } };
  return (
    <Dialog open onOpenChange={onClose} title="New course">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
          <Field label="Code"><Input required value={f.code} maxLength={20} placeholder="SCH-101" onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
          <Field label="Title"><Input required minLength={2} maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        </div>
        <Field label="Level"><Select value={f.level} onChange={(e) => setF({ ...f, level: Number(e.target.value) })}>{[1, 2, 3].map((l) => <option key={l} value={l}>{LEVELS[l].name}</option>)}</Select></Field>
        {err ? <ErrorBox error={err} /> : null}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy}>Create and add modules</Button></div>
      </form>
    </Dialog>
  );
}

// ================================================================ course editor
export function CourseEditor({ id, back }: { id: string; back: string }) {
  const q = useQuery({ queryKey: ['academy', 'manage', id], queryFn: () => api.get<any>(`/academy/manage/courses/${id}`) });
  const me = useMe().data as any; const qc = useQueryClient(); const toast = useToast(); const router = useRouter();
  const [tab, setTab] = useState<'details' | 'modules' | 'assess' | 'work'>('modules'); const [confirm, setConfirm] = useState(false); const [busy, setBusy] = useState('');
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  const c = q.data; const ed = c.editable;
  const canPublish = ed && (c.schoolId ? true : me?.roles?.includes('PUBLISHER_ADMIN'));
  const refresh = () => qc.invalidateQueries({ queryKey: ['academy'] });
  const setStatus = async (status: string) => { setBusy(status); try { await api.patch(`/academy/manage/courses/${id}`, { status }); refresh(); toast(status === 'PUBLISHED' ? 'Reviewed and published' : status === 'ARCHIVED' ? 'Archived' : 'Moved back to draft'); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); } };
  const copy = async () => { setBusy('copy'); try { const r = await api.post<any>(`/academy/manage/courses/${id}/copy`); refresh(); router.push(`${back}/${r.id}`); } catch (e: any) { toast(e.message, 'err'); setBusy(''); } };
  const questions = c.modules.reduce((s: number, m: any) => s + m.questions.length, 0) + c.final.length;
  return (
    <div className="space-y-5">
      <Link href={back} className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline"><ArrowLeft className="size-4" />All courses</Link>
      <Card className="overflow-hidden">
        <div className="grid md:grid-cols-[16rem_1fr]">
          <CourseThumb c={c} className="rounded-none md:h-full md:rounded-s-xl md:rounded-tr-none" />
          <div className="space-y-2 p-5">
            <div className="flex flex-wrap items-center gap-2"><StatusBadge status={c.status} /><Badge>{c.code}</Badge><Badge>{LEVELS[c.level]?.name}</Badge>{c.builtIn && <Badge tone="info">Built-in</Badge>}{c.schoolId && <Badge>Our school</Badge>}</div>
            <h1 className="text-xl font-semibold" dir="auto">{c.title}</h1>
            <p className="text-sm text-slate-600">{c.modules.length} modules · {c.modules.reduce((s: number, m: any) => s + m.lessons.length, 0)} lessons · {questions} questions · {c.hours} h
              {c.reviewedAt && ` · reviewed by ${c.reviewedBy ?? 'an admin'} on ${new Date(c.reviewedAt).toLocaleDateString()}`}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {canPublish && c.status !== 'PUBLISHED' && <Button loading={busy === 'PUBLISHED'} onClick={() => setStatus('PUBLISHED')}>Approve and publish</Button>}
              {ed && c.status === 'PUBLISHED' && <Button variant="secondary" loading={busy === 'DRAFT'} onClick={() => setStatus('DRAFT')}>Unpublish</Button>}
              {ed && c.status !== 'ARCHIVED' && <Button variant="secondary" loading={busy === 'ARCHIVED'} onClick={() => setStatus('ARCHIVED')}>Archive</Button>}
              {ed && <Button variant="ghost" onClick={() => setConfirm(true)}><Trash2 className="size-4" />Remove</Button>}
              {!ed && me?.roles?.includes('SCHOOL_ADMIN') && <Button loading={busy === 'copy'} onClick={copy}><Copy className="size-4" />Copy to edit</Button>}
              {ed && !canPublish && c.status === 'DRAFT' && <p className="self-center text-sm text-slate-600">An academic admin will review and publish this course.</p>}
            </div>
          </div>
        </div>
      </Card>
      {!ed && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">This is a publisher library course, shown read-only. Copy it to make your own version you can change.</p>}
      <div className="overflow-x-auto"><Tabs value={tab} onChange={setTab} tabs={[{ id: 'modules', label: 'Modules & lessons', count: c.modules.length }, { id: 'assess', label: 'Assessments', count: questions }, { id: 'work', label: 'Practical assignment' }, { id: 'details', label: 'Course details' }]} /></div>
      {tab === 'details' && <Details c={c} ed={ed} />}
      {tab === 'modules' && <Modules c={c} ed={ed} />}
      {tab === 'assess' && <Assessments c={c} ed={ed} />}
      {tab === 'work' && <WorkEditor c={c} ed={ed} />}
      <Confirm open={confirm} onOpenChange={setConfirm} danger title={`Remove ${c.title}?`} confirmLabel="Remove course" loading={busy === 'del'}
        body={c.builtIn && !c.schoolId ? 'The course, its modules, lessons and questions are removed. Certificates already earned stay valid. You can restore the built-in version later from the course list.' : 'The course, its modules, lessons, questions and teachers\u2019 progress are removed. Certificates already earned stay valid.'}
        onConfirm={async () => { setBusy('del'); try { await api.del(`/academy/manage/courses/${id}`); refresh(); router.push(back); } catch (e: any) { toast(e.message, 'err'); setBusy(''); } }} />
    </div>
  );
}

function Upload1({ accept, onDone, children }: { accept: string; onDone: (f: any) => void; children: React.ReactNode }) {
  const toast = useToast(); const [pct, setPct] = useState<number | null>(null);
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"><Upload className="size-4" />{pct !== null ? `Uploading ${pct}%` : children}
      <input type="file" hidden accept={accept} onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; const fd = new FormData(); fd.append('file', f);
        try { setPct(0); onDone(await api.upload('/academy/files', fd, setPct)); } catch (er: any) { toast(er.message, 'err'); } finally { setPct(null); } }} /></label>);
}

function Chips({ list, value, onChange, disabled }: { list?: { key: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  return <div className="flex flex-wrap gap-1.5">{list?.map((r) => { const on = value.includes(r.key); return (
    <button type="button" key={r.key} disabled={disabled} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== r.key) : [...value, r.key])}
      className={cn('rounded-full border px-2.5 py-0.5 text-xs', on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 text-slate-700', !disabled && 'hover:border-brand-400')}>{r.label}</button>); })}</div>;
}

function Details({ c, ed }: { c: any; ed: boolean }) {
  const meta = useMeta().data; const qc = useQueryClient(); const toast = useToast();
  const [f, setF] = useState({ code: c.code, title: c.title, description: c.description, level: c.level, difficulty: c.difficulty, audience: c.audience, roles: c.roles, stages: c.stages, goals: c.goals,
    hours: c.hours, outcomes: c.outcomes.join('\n'), prerequisites: c.prerequisites.join('\n'), mandatory: c.mandatory, mode: c.mode, passMark: c.passMark ?? '', lang: c.lang, color: c.color, icon: c.icon, thumbFileId: c.thumbFileId });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try { await api.patch(`/academy/manage/courses/${c.id}`, { ...f, hours: Number(f.hours), passMark: f.passMark === '' ? null : Number(f.passMark), outcomes: lines(f.outcomes), prerequisites: lines(f.prerequisites) }); qc.invalidateQueries({ queryKey: ['academy'] }); toast('Saved'); }
    catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const s = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <Card className="p-5">
      <form className="grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <fieldset disabled={!ed} className="contents">
          <Field label="Course code"><Input value={f.code} onChange={s('code')} maxLength={20} required /></Field>
          <Field label="Course title"><Input value={f.title} onChange={s('title')} maxLength={160} required /></Field>
          <Field label="Description" className="md:col-span-2"><Textarea rows={4} value={f.description} onChange={s('description')} maxLength={4000} /></Field>
          <Field label="Training category (level)"><Select value={f.level} onChange={(e) => setF({ ...f, level: Number(e.target.value) })}>{[1, 2, 3].map((l) => <option key={l} value={l}>{LEVELS[l].name}</option>)}</Select></Field>
          <Field label="Difficulty"><Select value={f.difficulty} onChange={s('difficulty')}>{Object.entries(DIFFICULTY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Target audience" className="md:col-span-2"><Input value={f.audience} onChange={s('audience')} maxLength={400} /></Field>
          <Field label="Roles it is for" className="md:col-span-2"><Chips list={meta?.roles} value={f.roles} onChange={(v) => setF({ ...f, roles: v })} disabled={!ed} /></Field>
          <Field label="Stages"><Chips list={meta?.stages} value={f.stages} onChange={(v) => setF({ ...f, stages: v })} disabled={!ed} /></Field>
          <Field label="Career goals it supports"><Chips list={meta?.goals} value={f.goals} onChange={(v) => setF({ ...f, goals: v })} disabled={!ed} /></Field>
          <Field label="Learning outcomes" hint="One per line"><Textarea rows={5} value={f.outcomes} onChange={s('outcomes')} /></Field>
          <Field label="Prerequisites" hint="One per line"><Textarea rows={5} value={f.prerequisites} onChange={s('prerequisites')} /></Field>
          <Field label="Estimated learning hours"><Input type="number" min={0.5} max={500} step={0.5} value={f.hours} onChange={s('hours')} /></Field>
          <Field label="Pass mark (%)" hint="Empty = the default pass mark"><Input type="number" min={1} max={100} value={f.passMark} onChange={s('passMark')} /></Field>
          <Field label="Learning mode"><Select value={f.mode} onChange={s('mode')}><option value="SEQUENTIAL">Sequential: lessons open in order</option><option value="FLEXIBLE">Flexible: any order</option></Select></Field>
          <Field label="Content language"><Select value={f.lang} onChange={s('lang')}><option value="en">English</option><option value="ar">Arabic (right to left)</option><option value="fr">French</option><option value="ur">Urdu</option><option value="hi">Hindi</option></Select></Field>
          <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={f.mandatory} onChange={s('mandatory')} />Suggest as mandatory (school admins can assign all suggested mandatory courses in one click)</label>
          <Field label="Colour"><div className="flex flex-wrap gap-2">{COLORS.map((x) => <button type="button" key={x} aria-label={x} aria-pressed={f.color === x} onClick={() => setF({ ...f, color: x })} className={cn('size-7 rounded-full ring-offset-2', f.color === x && 'ring-2 ring-slate-900')} style={{ background: x }} />)}</div></Field>
          <Field label="Icon"><div className="flex flex-wrap gap-1">{ICONS.map((x) => <button type="button" key={x} aria-label={x} aria-pressed={f.icon === x} onClick={() => setF({ ...f, icon: x })} className={cn('grid size-8 place-items-center rounded border', f.icon === x ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-600')}><CourseIcon name={x} className="size-4" /></button>)}</div></Field>
          <Field label="Thumbnail" hint="Optional: a JPG, PNG or WebP picture you have the right to use" className="md:col-span-2">
            <div className="flex flex-wrap items-center gap-3"><div className="w-40"><CourseThumb c={{ ...c, ...f }} className="rounded-xl" /></div>
              {ed && <Upload1 accept=".jpg,.jpeg,.png,.webp" onDone={(r) => setF({ ...f, thumbFileId: r.id })}>Upload picture</Upload1>}
              {ed && f.thumbFileId && <Button type="button" variant="ghost" onClick={() => setF({ ...f, thumbFileId: null })}>Use the drawn cover</Button>}</div></Field>
        </fieldset>
        {err ? <div className="md:col-span-2"><ErrorBox error={err} /></div> : null}
        {ed && <div className="flex justify-end md:col-span-2"><Button loading={busy}>Save details</Button></div>}
      </form>
    </Card>
  );
}

function Modules({ c, ed }: { c: any; ed: boolean }) {
  const qc = useQueryClient(); const toast = useToast();
  const [mod, setMod] = useState<any>(null); const [les, setLes] = useState<any>(null); const [open, setOpen] = useState<string | null>(c.modules[0]?.id ?? null); const [del, setDel] = useState<any>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['academy', 'manage', c.id] });
  const move = async (url: string, ids: string[], i: number, d: number) => { const a = [...ids]; [a[i], a[i + d]] = [a[i + d], a[i]]; await api.post(url, { ids: a }); refresh(); };
  return (
    <div className="space-y-3">
      {c.modules.map((m: any, i: number) => (
        <Card key={m.id} className="overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3">
            <button className="min-w-0 flex-1 text-start" onClick={() => setOpen(open === m.id ? null : m.id)} aria-expanded={open === m.id}>
              <span className="text-xs font-semibold uppercase text-slate-500">Module {i + 1}</span><span className="block font-medium" dir="auto">{m.title}</span>
              <span className="text-xs text-slate-500">{m.lessons.length} lessons · {m.questions.length} quiz questions</span></button>
            {ed && <><Button size="sm" variant="ghost" disabled={!i} aria-label="Move up" onClick={() => move(`/academy/manage/courses/${c.id}/modules/order`, c.modules.map((x: any) => x.id), i, -1)}><ArrowUp className="size-4" /></Button>
              <Button size="sm" variant="ghost" disabled={i === c.modules.length - 1} aria-label="Move down" onClick={() => move(`/academy/manage/courses/${c.id}/modules/order`, c.modules.map((x: any) => x.id), i, 1)}><ArrowDown className="size-4" /></Button>
              <Button size="sm" variant="ghost" aria-label="Edit module" onClick={() => setMod(m)}><Pencil className="size-4" /></Button>
              <Button size="sm" variant="ghost" aria-label="Delete module" onClick={() => setDel({ kind: 'module', id: m.id, title: m.title })}><Trash2 className="size-4" /></Button></>}
          </div>
          {open === m.id && (
            <div className="space-y-4 border-t border-slate-100 p-4">
              <Prose text={m.intro} className="text-sm" />
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">{m.lessons.map((l: any, j: number) => (
                <li key={l.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1" dir="auto"><span className="text-slate-500">{j + 1}.</span> {l.title} <Badge>{L_KIND[l.kind]}</Badge> <span className="text-xs text-slate-500">{l.minutes} min</span></span>
                  {ed ? <><Button size="sm" variant="ghost" disabled={!j} aria-label="Move up" onClick={() => move(`/academy/manage/modules/${m.id}/lessons/order`, m.lessons.map((x: any) => x.id), j, -1)}><ArrowUp className="size-4" /></Button>
                    <Button size="sm" variant="ghost" disabled={j === m.lessons.length - 1} aria-label="Move down" onClick={() => move(`/academy/manage/modules/${m.id}/lessons/order`, m.lessons.map((x: any) => x.id), j, 1)}><ArrowDown className="size-4" /></Button>
                    <Button size="sm" variant="ghost" aria-label="Edit lesson" onClick={() => setLes({ ...l, moduleId: m.id })}><Pencil className="size-4" /></Button>
                    <Button size="sm" variant="ghost" aria-label="Delete lesson" onClick={() => setDel({ kind: 'lesson', id: l.id, title: l.title })}><Trash2 className="size-4" /></Button></>
                    : <Button size="sm" variant="ghost" onClick={() => setLes({ ...l, moduleId: m.id, view: true })}>Read</Button>}
                </li>))}
                {!m.lessons.length && <li className="p-3 text-sm text-slate-600">No lessons yet.</li>}</ul>
              {ed && <Button size="sm" variant="secondary" onClick={() => setLes({ moduleId: m.id, title: '', kind: 'TEXT', body: '', example: '', strategies: [], minutes: 10 })}><Plus className="size-4" />Add lesson</Button>}
            </div>)}
        </Card>))}
      {ed && <Button variant="secondary" onClick={() => setMod({ title: '', intro: '', objectives: [], caseStudy: '', activity: '', worksheet: { t: '', items: [] }, journal: [], summary: '' })}><Plus className="size-4" />Add module</Button>}
      {mod && <ModuleDialog c={c} m={mod} onClose={() => { setMod(null); refresh(); }} />}
      {les && <LessonDialog l={les} onClose={() => { setLes(null); refresh(); }} />}
      <Confirm open={!!del} onOpenChange={() => setDel(null)} danger title={`Delete ${del?.title}?`} confirmLabel="Delete" body={del?.kind === 'module' ? 'Its lessons and quiz questions are deleted too.' : 'Teachers\u2019 progress on this lesson is removed.'}
        onConfirm={async () => { try { await api.del(`/academy/manage/${del.kind === 'module' ? 'modules' : 'lessons'}/${del.id}`); refresh(); setDel(null); } catch (e: any) { toast(e.message, 'err'); } }} />
    </div>
  );
}

function ModuleDialog({ c, m, onClose }: { c: any; m: any; onClose: () => void }) {
  const [f, setF] = useState({ title: m.title, intro: m.intro, objectives: m.objectives.join('\n'), caseStudy: m.caseStudy, activity: m.activity, wsT: m.worksheet?.t ?? '', wsItems: (m.worksheet?.items ?? []).join('\n'), journal: m.journal.join('\n'), summary: m.summary });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    const body = { title: f.title, intro: f.intro, objectives: lines(f.objectives), caseStudy: f.caseStudy, activity: f.activity, worksheet: { t: f.wsT, items: lines(f.wsItems) }, journal: lines(f.journal), summary: f.summary };
    try { if (m.id) await api.patch(`/academy/manage/modules/${m.id}`, body); else await api.post(`/academy/manage/courses/${c.id}/modules`, body); onClose(); } catch (e) { setErr(e); setBusy(false); }
  };
  const s = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open onOpenChange={onClose} title={m.id ? 'Edit module' : 'New module'} wide>
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label="Title" className="md:col-span-2"><Input required value={f.title} onChange={s('title')} maxLength={200} /></Field>
        <Field label="Module introduction" className="md:col-span-2"><Textarea rows={3} value={f.intro} onChange={s('intro')} /></Field>
        <Field label="Learning objectives" hint="One per line"><Textarea rows={4} value={f.objectives} onChange={s('objectives')} /></Field>
        <Field label="Reflective journal questions" hint="One per line"><Textarea rows={4} value={f.journal} onChange={s('journal')} /></Field>
        <Field label="Case study" className="md:col-span-2"><Textarea rows={4} value={f.caseStudy} onChange={s('caseStudy')} /></Field>
        <Field label="Interactive learning activity" className="md:col-span-2"><Textarea rows={3} value={f.activity} onChange={s('activity')} /></Field>
        <Field label="Worksheet / template title"><Input value={f.wsT} onChange={s('wsT')} /></Field>
        <Field label="Worksheet prompts" hint="One per line"><Textarea rows={4} value={f.wsItems} onChange={s('wsItems')} /></Field>
        <Field label="Module summary" className="md:col-span-2"><Textarea rows={3} value={f.summary} onChange={s('summary')} /></Field>
        {err ? <div className="md:col-span-2"><ErrorBox error={err} /></div> : null}
        <div className="flex justify-end gap-2 md:col-span-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy}>Save module</Button></div>
      </form>
    </Dialog>
  );
}

function LessonDialog({ l, onClose }: { l: any; onClose: () => void }) {
  const [f, setF] = useState({ title: l.title, kind: l.kind, body: l.body, example: l.example, strategies: (l.strategies ?? []).join('\n'), url: l.url ?? '', fileId: l.fileId ?? null, fileName: l.fileName ?? '', minutes: l.minutes });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null);
  if (l.view) return (
    <Dialog open onOpenChange={onClose} title={l.title} wide><div className="space-y-4"><Prose text={l.body} />{l.example && <div className="rounded-lg bg-brand-50 p-3"><b className="text-sm">In the classroom</b><Prose text={l.example} className="text-sm" /></div>}
      {!!l.strategies?.length && <ul className="list-disc ps-5 text-sm">{l.strategies.map((s: string, i: number) => <li key={i}>{s}</li>)}</ul>}</div></Dialog>);
  const save = async () => {
    setBusy(true); setErr(null);
    const body = { title: f.title, kind: f.kind, body: f.body, example: f.example, strategies: lines(f.strategies), url: ['VIDEO', 'LINK'].includes(f.kind) ? f.url : null, fileId: ['PDF', 'PPT'].includes(f.kind) ? f.fileId : null, minutes: Number(f.minutes) };
    try { if (l.id) await api.patch(`/academy/manage/lessons/${l.id}`, body); else await api.post(`/academy/manage/modules/${l.moduleId}/lessons`, body); onClose(); } catch (e) { setErr(e); setBusy(false); }
  };
  const s = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open onOpenChange={onClose} title={l.id ? 'Edit lesson' : 'New lesson'} wide>
      <form className="grid gap-3 md:grid-cols-[1fr_10rem_8rem]" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label="Title"><Input required value={f.title} onChange={s('title')} maxLength={200} /></Field>
        <Field label="Type"><Select value={f.kind} onChange={s('kind')}>{Object.entries(L_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Minutes"><Input type="number" min={1} max={600} value={f.minutes} onChange={s('minutes')} /></Field>
        {['VIDEO', 'LINK'].includes(f.kind) && <Field label={f.kind === 'VIDEO' ? 'YouTube or Vimeo link' : 'Link (https://)'} className="md:col-span-3" hint="Only add links you have checked and are allowed to share."><Input value={f.url} onChange={s('url')} placeholder="https://" /></Field>}
        {['PDF', 'PPT'].includes(f.kind) && <div className="flex flex-wrap items-center gap-3 md:col-span-3"><Upload1 accept={f.kind === 'PDF' ? '.pdf' : '.pptx'} onDone={(r) => setF({ ...f, fileId: r.id, fileName: r.name })}>{f.kind === 'PDF' ? 'Upload PDF' : 'Upload PowerPoint (.pptx)'}</Upload1><span className="text-sm text-slate-600">{f.fileName}</span></div>}
        <Field label="Lesson content" className="md:col-span-3" hint="Leave a blank line between paragraphs. Start a line with “- ” for a bullet."><Textarea rows={9} value={f.body} onChange={s('body')} /></Field>
        <Field label="Classroom example" className="md:col-span-3"><Textarea rows={3} value={f.example} onChange={s('example')} /></Field>
        <Field label="Practical teaching strategies" hint="One per line" className="md:col-span-3"><Textarea rows={3} value={f.strategies} onChange={s('strategies')} /></Field>
        {err ? <div className="md:col-span-3"><ErrorBox error={err} /></div> : null}
        <div className="flex justify-end gap-2 md:col-span-3"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy}>Save lesson</Button></div>
      </form>
    </Dialog>
  );
}

function Assessments({ c, ed }: { c: any; ed: boolean }) {
  const qc = useQueryClient(); const toast = useToast(); const [edit, setEdit] = useState<any>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['academy', 'manage', c.id] });
  const groups = [...c.modules.map((m: any, i: number) => ({ id: m.id, title: `Module ${i + 1} quiz: ${m.title}`, qs: m.questions })), { id: null, title: 'Final assessment', qs: c.final }];
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Objective questions are marked automatically. Written reflections in the final assessment are marked by the school admin (or the publisher for teachers without a school). Pass mark: {c.passMark ?? 'the default'}{c.passMark ? '%' : ''}.</p>
      {groups.map((g) => (
        <Card key={g.id ?? 'final'} className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><h3 className="font-semibold" dir="auto">{g.title}</h3>{ed && <Button size="sm" variant="secondary" onClick={() => setEdit({ moduleId: g.id, kind: 'MCQ', prompt: '', options: ['', ''], answer: 0, explanation: '', points: 1 })}><Plus className="size-4" />Question</Button>}</div>
          <ol className="divide-y divide-slate-100">{g.qs.map((x: any, i: number) => <QuestionRow key={x.id} x={x} n={i + 1} ed={ed} onEdit={() => setEdit(x)} onDelete={async () => { try { await api.del(`/academy/manage/questions/${x.id}`); refresh(); } catch (e: any) { toast(e.message, 'err'); } }} />)}
            {!g.qs.length && <li className="p-4 text-sm text-slate-600">No questions.</li>}</ol>
        </Card>))}
      {edit && <QuestionDialog courseId={c.id} x={edit} onClose={() => { setEdit(null); refresh(); }} />}
    </div>
  );
}

export function QuestionRow({ x, n, ed, onEdit, onDelete, extra }: { x: any; n: number; ed: boolean; onEdit?: () => void; onDelete?: () => void; extra?: React.ReactNode }) {
  const right = (i: number) => (Array.isArray(x.answer) ? x.answer.includes(i) : x.answer === i);
  return (
    <li className="flex gap-3 px-4 py-3 text-sm">
      <span className="text-slate-500">{n}.</span>
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-medium text-slate-900" dir="auto">{x.prompt} <Badge>{Q_KIND[x.kind]}</Badge> <span className="text-xs text-slate-500">{x.points} pt</span></p>
        {extra}
        {x.kind === 'MATCH' ? <ul className="text-slate-700">{x.options.left.map((l: string, i: number) => <li key={i}>{l} → <b>{x.options.right[x.answer[i]]}</b></li>)}</ul>
          : x.kind !== 'WRITTEN' && <ul className="flex flex-wrap gap-x-4 gap-y-0.5">{x.options.map((o: string, i: number) => <li key={i} className={right(i) ? 'font-medium text-emerald-700' : 'text-slate-600'}>{right(i) ? '✓ ' : ''}{o}</li>)}</ul>}
        {x.explanation && <p className="text-xs text-slate-500">{x.explanation}</p>}
      </div>
      {ed && <div className="flex shrink-0 gap-1"><Button size="sm" variant="ghost" aria-label="Edit question" onClick={onEdit}><Pencil className="size-4" /></Button><Button size="sm" variant="ghost" aria-label="Delete question" onClick={onDelete}><Trash2 className="size-4" /></Button></div>}
    </li>);
}

function QuestionDialog({ courseId, x, onClose }: { courseId: string; x: any; onClose: () => void }) {
  const [f, setF] = useState<any>(() => ({ ...x, options: x.kind === 'MATCH' ? x.options : [...(x.options ?? [])], pairs: x.kind === 'MATCH' ? x.options.left.map((l: string, i: number) => [l, x.options.right[x.answer[i]]]) : [['', ''], ['', '']] }));
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null);
  const setKind = (kind: string) => setF({ ...f, kind, options: kind === 'TF' ? ['True', 'False'] : kind === 'WRITTEN' ? [] : f.options?.length && !Array.isArray(f.options?.left) && f.kind !== 'TF' ? f.options : ['', ''], answer: kind === 'MULTI' ? [] : 0, points: kind === 'WRITTEN' ? 5 : kind === 'MULTI' || kind === 'MATCH' || kind === 'SCENARIO' ? 2 : 1 });
  const save = async () => {
    setBusy(true); setErr(null);
    let options = f.options; let answer = f.answer;
    if (f.kind === 'MATCH') { const pairs = f.pairs.filter((p: string[]) => p[0].trim() || p[1].trim()); const order = pairs.map((_: any, i: number) => i).reverse(); options = { left: pairs.map((p: string[]) => p[0]), right: order.map((i: number) => pairs[i][1]) }; answer = pairs.map((_: any, i: number) => order.indexOf(i)); }
    if (f.kind === 'WRITTEN') { options = []; answer = null; }
    const body = { moduleId: f.moduleId ?? null, kind: f.kind, prompt: f.prompt, options, answer, explanation: f.explanation, points: Number(f.points) };
    try { if (x.id) await api.patch(`/academy/manage/questions/${x.id}`, body); else await api.post(`/academy/manage/courses/${courseId}/questions`, body); onClose(); } catch (e) { setErr(e); setBusy(false); }
  };
  const choice = ['MCQ', 'SCENARIO', 'TF', 'MULTI'].includes(f.kind);
  return (
    <Dialog open onOpenChange={onClose} title={x.id ? 'Edit question' : 'New question'} wide>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
          <Field label="Type"><Select value={f.kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(Q_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Marks"><Input type="number" min={1} max={20} value={f.points} onChange={(e) => setF({ ...f, points: e.target.value })} /></Field>
        </div>
        <Field label={f.kind === 'SCENARIO' ? 'Scenario and question' : 'Question'}><Textarea required rows={3} value={f.prompt} onChange={(e) => setF({ ...f, prompt: e.target.value })} /></Field>
        {choice && <fieldset className="space-y-2"><legend className="text-sm font-medium text-slate-700">{f.kind === 'MULTI' ? 'Answers (tick every right one)' : 'Answers (choose the right one)'}</legend>
          {f.options.map((o: string, i: number) => (
            <div key={i} className="flex items-center gap-2">
              <input type={f.kind === 'MULTI' ? 'checkbox' : 'radio'} name="right" aria-label={`Answer ${i + 1} is right`} checked={f.kind === 'MULTI' ? f.answer.includes(i) : f.answer === i}
                onChange={() => setF({ ...f, answer: f.kind === 'MULTI' ? (f.answer.includes(i) ? f.answer.filter((a: number) => a !== i) : [...f.answer, i]) : i })} />
              <Input value={o} disabled={f.kind === 'TF'} aria-label={`Answer ${i + 1}`} onChange={(e) => { const a = [...f.options]; a[i] = e.target.value; setF({ ...f, options: a }); }} />
              {f.kind !== 'TF' && f.options.length > 2 && <Button type="button" size="sm" variant="ghost" aria-label="Remove answer" onClick={() => setF({ ...f, options: f.options.filter((_: any, j: number) => j !== i), answer: f.kind === 'MULTI' ? f.answer.filter((a: number) => a !== i).map((a: number) => (a > i ? a - 1 : a)) : f.answer === i ? 0 : f.answer > i ? f.answer - 1 : f.answer })}><Trash2 className="size-4" /></Button>}
            </div>))}
          {f.kind !== 'TF' && f.options.length < 8 && <Button type="button" size="sm" variant="secondary" onClick={() => setF({ ...f, options: [...f.options, ''] })}><Plus className="size-4" />Answer</Button>}
        </fieldset>}
        {f.kind === 'MATCH' && <fieldset className="space-y-2"><legend className="text-sm font-medium text-slate-700">Pairs (written in the right order; teachers see the right column mixed up)</legend>
          {f.pairs.map((p: string[], i: number) => <div key={i} className="grid grid-cols-2 gap-2"><Input value={p[0]} aria-label={`Item ${i + 1}`} onChange={(e) => { const a = f.pairs.map((x: string[]) => [...x]); a[i][0] = e.target.value; setF({ ...f, pairs: a }); }} />
            <Input value={p[1]} aria-label={`Match ${i + 1}`} onChange={(e) => { const a = f.pairs.map((x: string[]) => [...x]); a[i][1] = e.target.value; setF({ ...f, pairs: a }); }} /></div>)}
          {f.pairs.length < 8 && <Button type="button" size="sm" variant="secondary" onClick={() => setF({ ...f, pairs: [...f.pairs, ['', '']] })}><Plus className="size-4" />Pair</Button>}</fieldset>}
        {f.kind === 'WRITTEN' && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Written answers are marked by a person. Use the explanation box for marking guidance.</p>}
        <Field label={f.kind === 'WRITTEN' ? 'Marking guidance' : 'Explanation shown after answering'}><Textarea rows={2} value={f.explanation} onChange={(e) => setF({ ...f, explanation: e.target.value })} /></Field>
        {err ? <ErrorBox error={err} /> : null}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy}>Save question</Button></div>
      </form>
    </Dialog>
  );
}

function WorkEditor({ c, ed }: { c: any; ed: boolean }) {
  const qc = useQueryClient(); const toast = useToast();
  const [f, setF] = useState({ title: c.assignment?.title ?? '', brief: c.assignment?.brief ?? '', rubric: (c.assignment?.rubric ?? []).join('\n') }); const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await api.patch(`/academy/manage/courses/${c.id}`, { assignment: { title: f.title.trim(), brief: f.brief, rubric: lines(f.rubric) } }); qc.invalidateQueries({ queryKey: ['academy'] }); toast('Saved'); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); } };
  return (
    <Card className="p-5"><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}><fieldset disabled={!ed} className="space-y-3">
      <p className="text-sm text-slate-600">A practical task teachers do in their own classroom and send for marking. Leave the title empty for a course without an assignment.</p>
      <Field label="Assignment title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={200} /></Field>
      <Field label="What the teacher must do"><Textarea rows={6} value={f.brief} onChange={(e) => setF({ ...f, brief: e.target.value })} /></Field>
      <Field label="Assessment criteria" hint="One per line"><Textarea rows={4} value={f.rubric} onChange={(e) => setF({ ...f, rubric: e.target.value })} /></Field>
    </fieldset>{ed && <div className="flex justify-end"><Button loading={busy}>Save assignment</Button></div>}</form></Card>
  );
}

// ================================================================ question bank
export function QuestionBank({ base }: { base: string }) {
  const [f, setF] = useState({ q: '', kind: '' });
  const q = useQuery({ queryKey: ['academy', 'bank', f], queryFn: () => api.get<any[]>(`/academy/manage/questions?q=${encodeURIComponent(f.q)}&kind=${f.kind}`) });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <label className="relative min-w-[12rem] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" /><Input className="pl-9" placeholder="Search questions…" aria-label="Search questions" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></label>
        <Select className="w-auto" aria-label="Type" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="">All types</option>{Object.entries(Q_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </div>
      {q.error ? <ErrorBox error={q.error} /> : !q.data ? <PageLoader /> : (
        <Card className="overflow-hidden"><p className="border-b border-slate-100 px-4 py-2 text-sm text-slate-600">{q.data.length}{q.data.length === 1000 ? '+' : ''} questions. Open a course to edit its questions.</p>
          <ol className="divide-y divide-slate-100">{q.data.slice(0, 300).map((x, i) => <QuestionRow key={x.id} x={x} n={i + 1} ed={false}
            extra={<p className="text-xs"><Link className="text-brand-700 hover:underline" href={`${base}/${x.courseId}`}>{x.code} · {x.course}</Link>{x.module ? ` · ${x.module}` : ' · Final assessment'}</p>} />)}</ol></Card>)}
    </div>
  );
}
