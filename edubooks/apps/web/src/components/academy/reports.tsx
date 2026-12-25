'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileSpreadsheet, Plus, Printer, ShieldCheck, Trash2, Wand2 } from 'lucide-react';
import { api, fmtDay } from '@/lib/api';
import { useBranding } from '@/lib/branding';
import { makeXlsx, downloadBlob } from '@/lib/xlsx-write';
import { printTableReport } from '@/lib/print-docs';
import { Stat } from '@/components/common';
import { Badge, Button, Card, Confirm, Dialog, ErrorBox, Field, Input, PageLoader, Select, Textarea, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { LEVELS, Progress, Prose, Stars, label, useMeta } from './common';
import { PrintCertificate } from './learn';

const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v}%`);
function Exports({ name, title, head, rows, summary }: { name: string; title: string; head: string[]; rows: (string | number | null | undefined)[][]; summary?: [string, string | number][] }) {
  const brand = useBranding();
  return (
    <div className="flex gap-2">
      <Button size="sm" variant="secondary" disabled={!rows.length} onClick={() => downloadBlob(makeXlsx([{ name: title.slice(0, 30), rows: [head, ...rows] }]), `${name}.xlsx`)}><FileSpreadsheet className="size-4" />Excel</Button>
      <Button size="sm" variant="secondary" disabled={!rows.length} onClick={() => printTableReport({ title, head, rows, summary }, brand)}><Printer className="size-4" />PDF</Button>
    </div>);
}

// ================================================================ school admin dashboard
export function SchoolOverview({ teacherBase }: { teacherBase?: string }) {
  const q = useQuery({ queryKey: ['academy', 'school', 'report'], queryFn: () => api.get<any>('/academy/school/report') });
  const meta = useMeta().data; const [dept, setDept] = useState(''); const [who, setWho] = useState<string | null>(null);
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  const r = q.data; const t = r.totals;
  const teachers = r.teachers.filter((x: any) => !dept || (x.department || 'No department') === dept);
  const rows = teachers.map((x: any) => [x.name, x.department, label(meta?.roles, x.role), x.assigned, `${x.mandatoryDone}/${x.mandatory}`, x.inProgress, x.completed, x.overdue, x.hours, x.avgScore ?? '', x.certificates]);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Mandatory training done" value={pct(t.compliance)} sub={`${t.mandatoryDone} of ${t.mandatory}`} tone={t.compliance === null ? 'slate' : t.compliance >= 90 ? 'green' : t.compliance >= 60 ? 'amber' : 'red'} />
        <Stat label="Teachers" value={t.teachers} /><Stat label="Training hours" value={t.hours} tone="brand" /><Stat label="Certificates" value={t.certificates} />
        <Stat label="Average score" value={pct(t.avgScore)} /><Stat label="Overdue / to mark" value={`${t.overdue} / ${t.pending}`} tone={t.overdue || t.pending ? 'amber' : 'green'} />
      </div>
      <Card className="overflow-x-auto">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3"><h2 className="font-semibold">By department</h2></div>
        <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">Department</th><th className="px-4 py-2">Teachers</th><th className="px-4 py-2">Mandatory done</th><th className="px-4 py-2">In progress</th><th className="px-4 py-2">Completed</th><th className="px-4 py-2">Hours</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{r.departments.map((d: any) => (
            <tr key={d.name} className={cn('cursor-pointer hover:bg-slate-50', dept === d.name && 'bg-brand-50')} onClick={() => setDept(dept === d.name ? '' : d.name)}><td className="px-4 py-2 font-medium">{d.name}</td><td className="px-4 py-2">{d.teachers}</td>
              <td className="px-4 py-2"><div className="flex items-center gap-2"><Progress value={d.compliance ?? 0} className="w-20" />{pct(d.compliance)}</div></td><td className="px-4 py-2">{d.inProgress}</td><td className="px-4 py-2">{d.completed}</td><td className="px-4 py-2">{d.hours}</td></tr>))}</tbody></table>
      </Card>
      <Card className="overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3"><h2 className="font-semibold">Teachers{dept && <span className="font-normal text-slate-600"> · {dept} <button className="text-brand-700 hover:underline" onClick={() => setDept('')}>show all</button></span>}</h2>
          <Exports name="staff-training" title="Staff training report" head={['Teacher', 'Department', 'Role', 'Assigned', 'Mandatory done', 'In progress', 'Completed', 'Overdue', 'Hours', 'Avg score %', 'Certificates']} rows={rows}
            summary={[['Mandatory done', pct(t.compliance)], ['Hours', t.hours], ['Certificates', t.certificates]]} /></div>
        <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">Teacher</th><th className="hidden px-4 py-2 md:table-cell">Department</th><th className="px-4 py-2">Mandatory</th><th className="hidden px-4 py-2 sm:table-cell">In progress</th><th className="px-4 py-2">Completed</th><th className="hidden px-4 py-2 sm:table-cell">Hours</th><th className="hidden px-4 py-2 md:table-cell">Avg score</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{teachers.map((x: any) => (
            <tr key={x.id}><td className="px-4 py-2"><button className="font-medium text-brand-700 hover:underline" onClick={() => setWho(x.id)}>{x.name}</button>{x.overdue > 0 && <Badge tone="danger" className="ms-2">{x.overdue} overdue</Badge>}<span className="block text-xs text-slate-500">{label(meta?.roles, x.role) || 'Role not set'}</span></td>
              <td className="hidden px-4 py-2 md:table-cell">{x.department || '—'}</td><td className="px-4 py-2">{x.mandatory ? `${x.mandatoryDone}/${x.mandatory}` : '—'}</td><td className="hidden px-4 py-2 sm:table-cell">{x.inProgress}</td><td className="px-4 py-2">{x.completed}</td><td className="hidden px-4 py-2 sm:table-cell">{x.hours}</td><td className="hidden px-4 py-2 md:table-cell">{pct(x.avgScore)}</td></tr>))}</tbody></table>
        {!teachers.length && <p className="p-5 text-sm text-slate-600">No teachers yet.</p>}
      </Card>
      <Card className="overflow-x-auto">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3"><h2 className="font-semibold">By course</h2>
          <Exports name="course-training" title="Training by course" head={['Code', 'Course', 'Level', 'Assigned', 'Started', 'Completed']} rows={r.courses.map((c: any) => [c.code, c.title, c.level, c.assigned, c.started, c.completed])} /></div>
        <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">Course</th><th className="px-4 py-2">Assigned</th><th className="px-4 py-2">Started</th><th className="px-4 py-2">Completed</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{r.courses.map((c: any) => <tr key={c.id}><td className="px-4 py-2">{c.title}<span className="block text-xs text-slate-500">{c.code} · {LEVELS[c.level]?.short}</span></td><td className="px-4 py-2">{c.assigned}</td><td className="px-4 py-2">{c.started}</td><td className="px-4 py-2">{c.completed}</td></tr>)}</tbody></table>
        {!r.courses.length && <p className="p-5 text-sm text-slate-600">No published courses yet.</p>}
      </Card>
      {who && <TeacherReport id={who} onClose={() => setWho(null)} />}
    </div>
  );
}

export function TeacherReport({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['academy', 'teacher', id], queryFn: () => api.get<any>(`/academy/teachers/${id}`) }); const meta = useMeta().data; const brand = useBranding();
  return (
    <Dialog open onOpenChange={onClose} title={q.data?.name ?? 'Teacher'} wide>
      {q.error ? <ErrorBox error={q.error} /> : !q.data ? <PageLoader /> : (
        <div className="space-y-4 text-sm">
          <p className="text-slate-600">{label(meta?.roles, q.data.profile.role) || 'Role not set'}{q.data.profile.department ? ` · ${q.data.profile.department}` : ''}</p>
          <div className="flex justify-end"><Button size="sm" variant="secondary" onClick={() => printTableReport({ title: `Training record: ${q.data.name}`, head: ['Course', 'Started', 'Progress', 'Completed'], rows: q.data.courses.map((c: any) => [c.title, fmtDay(c.startedAt), c.completedAt ? '100%' : `${c.lessons ? Math.round((c.done / c.lessons) * 100) : 0}%`, c.completedAt ? fmtDay(c.completedAt) : '']),
            summary: [['Certificates', q.data.certificates.length], ['Hours', q.data.certificates.reduce((s: number, c: any) => s + c.hours, 0)]] }, brand)}><Printer className="size-4" />PDF</Button></div>
          <div><h3 className="mb-1 font-semibold">Courses</h3><ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">{q.data.courses.map((c: any) => (
            <li key={c.id} className="flex items-center gap-3 px-3 py-2"><span className="min-w-0 flex-1">{c.title}</span><Progress value={c.completedAt ? 100 : c.lessons ? (c.done / c.lessons) * 100 : 0} className="w-24" />{c.completedAt ? <Badge tone="PUBLISHED">Done</Badge> : <span className="text-xs text-slate-500">{fmtDay(c.lastAt)}</span>}</li>))}
            {!q.data.courses.length && <li className="p-3 text-slate-600">Not started any course yet.</li>}</ul></div>
          <div><h3 className="mb-1 font-semibold">Assessment results</h3><ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">{q.data.attempts.slice(0, 20).map((a: any, i: number) => (
            <li key={i} className="flex gap-3 px-3 py-2"><span className="min-w-0 flex-1">{a.course} · {a.module ?? 'Final assessment'}</span><span>{a.status === 'PENDING' ? 'To mark' : `${a.score}% ${a.status === 'PASSED' ? '✓' : ''}`}</span></li>))}
            {!q.data.attempts.length && <li className="p-3 text-slate-600">No results yet.</li>}</ul></div>
          <div><h3 className="mb-1 font-semibold">Certificates</h3>{q.data.certificates.map((c: any) => <p key={c.id}>{c.course} · {fmtDay(c.issuedAt)} · {c.number}</p>)}{!q.data.certificates.length && <p className="text-slate-600">None yet.</p>}</div>
        </div>)}
    </Dialog>
  );
}

// ================================================================ assigning courses
export function Assignments() {
  const rules = useQuery({ queryKey: ['academy', 'rules'], queryFn: () => api.get<any[]>('/academy/school/assign') });
  const staff = useQuery({ queryKey: ['academy', 'staff'], queryFn: () => api.get<any[]>('/academy/school/staff') });
  const courses = useQuery({ queryKey: ['academy', 'manage'], queryFn: () => api.get<any[]>('/academy/manage/courses') });
  const meta = useMeta().data; const qc = useQueryClient(); const toast = useToast();
  const [f, setF] = useState({ courseId: '', target: 'ALL', value: '', mandatory: true, dueOn: '' }); const [busy, setBusy] = useState(false);
  if (rules.error || staff.error || courses.error) return <ErrorBox error={rules.error || staff.error || courses.error} />;
  if (!rules.data || !staff.data || !courses.data) return <PageLoader />;
  const visible = courses.data.filter((c) => c.status === 'PUBLISHED' && !c.hidden);
  const depts = [...new Set(staff.data.map((s) => s.department).filter(Boolean))].sort();
  const refresh = () => qc.invalidateQueries({ queryKey: ['academy'] });
  const add = async () => { setBusy(true); try { await api.post('/academy/school/assign', { ...f, dueOn: f.dueOn || null }); refresh(); toast('Assigned'); setF({ ...f, value: '' }); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); } };
  const setStaff = async (id: string, d: any) => { try { await api.patch(`/academy/school/staff/${id}`, d); refresh(); } catch (e: any) { toast(e.message, 'err'); } };
  return (
    <div className="space-y-6">
      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">Assign a course</h2>
        <form className="grid gap-3 md:grid-cols-[2fr_minmax(10rem,1fr)_1.2fr_auto_auto_auto] md:items-end" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <Field label="Course"><Select required value={f.courseId} onChange={(e) => setF({ ...f, courseId: e.target.value })}><option value="">Choose…</option>{visible.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.title}</option>)}</Select></Field>
          <Field label="To"><Select value={f.target} onChange={(e) => setF({ ...f, target: e.target.value, value: '' })}><option value="ALL">All teachers</option><option value="DEPARTMENT">A department</option><option value="USER">One teacher</option></Select></Field>
          {f.target === 'ALL' ? <div className="hidden md:block" /> : f.target === 'USER'
            ? <Field label="Teacher"><Select required value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })}><option value="">Choose…</option>{staff.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
            : <Field label="Department"><Input required list="depts" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} placeholder="e.g. English" /><datalist id="depts">{depts.map((d) => <option key={d} value={d} />)}</datalist></Field>}
          <Field label="Due"><Input type="date" value={f.dueOn} onChange={(e) => setF({ ...f, dueOn: e.target.value })} /></Field>
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={f.mandatory} onChange={(e) => setF({ ...f, mandatory: e.target.checked })} />Mandatory</label>
          <Button loading={busy}><Plus className="size-4" />Assign</Button>
        </form>
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-sm text-slate-600">
          <Button size="sm" variant="secondary" onClick={async () => { const r = await api.post<any>('/academy/school/assign/suggested'); refresh(); toast(`${r.assigned} suggested mandatory course(s) assigned to all teachers`); }}><Wand2 className="size-4" />Assign all suggested mandatory courses to everyone</Button>
          Optional courses stay in every teacher’s catalogue; assigned ones appear at the top of their Teacher Training page.
        </div>
      </Card>
      <Card className="overflow-x-auto"><h2 className="border-b border-slate-100 px-5 py-3 font-semibold">Current assignments</h2>
        <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">Course</th><th className="px-4 py-2">Assigned to</th><th className="px-4 py-2">Type</th><th className="px-4 py-2">Due</th><th className="px-4 py-2" /></tr></thead>
          <tbody className="divide-y divide-slate-100">{rules.data.map((r) => (
            <tr key={r.id}><td className="px-4 py-2">{r.course}<span className="block text-xs text-slate-500">{r.code}</span></td><td className="px-4 py-2">{r.target === 'ALL' ? 'All teachers' : r.target === 'DEPARTMENT' ? `Department: ${r.value}` : r.userName ?? 'A teacher'}</td>
              <td className="px-4 py-2">{r.mandatory ? <Badge tone="danger">Mandatory</Badge> : <Badge>Optional</Badge>}</td><td className="px-4 py-2">{r.dueOn ? fmtDay(r.dueOn) : '—'}</td>
              <td className="px-4 py-2 text-end"><Button size="sm" variant="ghost" aria-label="Remove assignment" onClick={async () => { await api.del(`/academy/school/assign/${r.id}`); refresh(); }}><Trash2 className="size-4" /></Button></td></tr>))}</tbody></table>
        {!rules.data.length && <p className="p-5 text-sm text-slate-600">Nothing assigned yet.</p>}</Card>
      <Card className="overflow-x-auto"><h2 className="border-b border-slate-100 px-5 py-3 font-semibold">Teachers’ roles and departments</h2>
        <p className="px-5 pt-3 text-sm text-slate-600">Departments are used to assign courses and in the reports. Teachers can also set their own role and goals.</p>
        <table className="w-full text-sm"><thead className="text-left text-xs text-slate-600"><tr><th className="px-4 py-2">Teacher</th><th className="px-4 py-2">Role</th><th className="px-4 py-2">Department</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{staff.data.map((s) => (
            <tr key={s.id}><td className="px-4 py-2 font-medium">{s.name}<span className="block text-xs font-normal text-slate-500">{s.username}</span></td>
              <td className="px-4 py-2"><Select aria-label={`Role of ${s.name}`} value={s.role} onChange={(e) => setStaff(s.id, { role: e.target.value })}><option value="">—</option>{meta?.roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</Select></td>
              <td className="px-4 py-2"><Input aria-label={`Department of ${s.name}`} list="depts2" defaultValue={s.department} onBlur={(e) => e.target.value !== s.department && setStaff(s.id, { department: e.target.value })} /></td></tr>))}</tbody></table>
        <datalist id="depts2">{depts.map((d) => <option key={d} value={d} />)}</datalist></Card>
    </div>
  );
}

// ================================================================ marking
export function Grading() {
  const q = useQuery({ queryKey: ['academy', 'grading'], queryFn: () => api.get<any>('/academy/grading') });
  const [open, setOpen] = useState<any>(null);
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  const items = [...q.data.attempts.map((a: any) => ({ ...a, type: 'attempt' })), ...q.data.work.map((w: any) => ({ ...w, type: 'work' }))].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <Card className="overflow-hidden">
      {!items.length ? <p className="p-8 text-center text-sm text-slate-600">Nothing to mark. Written answers and practical assignments appear here.</p> : (
        <ul className="divide-y divide-slate-100">{items.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm"><Badge tone={x.type === 'attempt' ? 'info' : 'DRAFT'}>{x.type === 'attempt' ? 'Final assessment' : 'Practical assignment'}</Badge>
            <span className="min-w-0 flex-1"><b>{x.teacher}</b> · {x.course}</span><span className="text-xs text-slate-500">{fmtDay(x.at)}</span><Button size="sm" onClick={() => setOpen(x)}>Mark</Button></li>))}</ul>)}
      {open && <MarkDialog x={open} onClose={() => { setOpen(null); q.refetch(); }} />}
    </Card>
  );
}

function MarkDialog({ x, onClose }: { x: any; onClose: () => void }) {
  const toast = useToast(); const qc = useQueryClient();
  const [marks, setMarks] = useState<Record<string, number>>({}); const [fb, setFb] = useState(''); const [busy, setBusy] = useState('');
  const send = async (status?: string) => {
    setBusy(status ?? 'a');
    try {
      if (x.type === 'attempt') { const r = await api.post<any>(`/academy/grading/attempts/${x.id}`, { marks, feedback: fb }); toast(`Marked: ${r.score}% (${r.status === 'PASSED' ? 'passed' : 'not yet passed'})`); }
      else { await api.post(`/academy/grading/submissions/${x.id}`, { status, feedback: fb }); toast(status === 'APPROVED' ? 'Approved' : 'Sent back for improvement'); }
      qc.invalidateQueries({ queryKey: ['academy'] }); onClose();
    } catch (e: any) { toast(e.message, 'err'); setBusy(''); }
  };
  const written = x.type === 'attempt' ? x.questions.filter((q: any) => q.kind === 'WRITTEN') : [];
  return (
    <Dialog open onOpenChange={onClose} title={`${x.teacher} · ${x.course}`} wide>
      <div className="space-y-4 text-sm">
        {x.type === 'attempt' ? (<>
          <p className="text-slate-600">Objective questions are already marked ({x.questions.filter((q: any) => q.kind !== 'WRITTEN').reduce((s: number, q: any) => s + (x.marks[q.id] ?? 0), 0)} of {x.questions.filter((q: any) => q.kind !== 'WRITTEN').reduce((s: number, q: any) => s + q.points, 0)} marks). Mark the written answers:</p>
          {written.map((q: any) => (
            <div key={q.id} className="space-y-2 rounded-lg border border-slate-200 p-3"><p className="font-medium" dir="auto">{q.prompt}</p>{q.explanation && <p className="text-xs text-slate-500">Guidance: {q.explanation}</p>}
              <p className="whitespace-pre-line rounded bg-slate-50 p-3 text-slate-800" dir="auto">{x.answers[q.id]}</p>
              <Field label={`Marks (0–${q.points})`}><Input type="number" min={0} max={q.points} step={0.5} className="w-28" value={marks[q.id] ?? ''} onChange={(e) => setMarks({ ...marks, [q.id]: Number(e.target.value) })} /></Field></div>))}
        </>) : (<>
          <p className="font-medium">{x.assignment?.title}</p>
          {!!x.assignment?.rubric?.length && <ul className="list-disc ps-5 text-slate-600">{x.assignment.rubric.map((r: string, i: number) => <li key={i}>{r}</li>)}</ul>}
          {x.text && <Prose text={x.text} className="rounded bg-slate-50 p-3 text-sm" />}
          {x.fileId && <a className="inline-flex items-center gap-1 text-brand-700 hover:underline" href={`/api/academy/files/${x.fileId}`} target="_blank" rel="noopener noreferrer"><Download className="size-4" />{x.fileName}</a>}
        </>)}
        <Field label="Feedback for the teacher"><Textarea rows={3} value={fb} onChange={(e) => setFb(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          {x.type === 'attempt' ? <Button loading={!!busy} disabled={written.some((q: any) => marks[q.id] === undefined)} onClick={() => send()}>Save marks</Button>
            : <><Button variant="secondary" loading={busy === 'REDO'} onClick={() => send('REDO')}>Ask to improve</Button><Button loading={busy === 'APPROVED'} onClick={() => send('APPROVED')}>Approve</Button></>}
        </div>
      </div>
    </Dialog>
  );
}

// ================================================================ certificates
export function Certificates({ list, canRevoke }: { list: any[]; canRevoke?: boolean }) {
  const qc = useQueryClient(); const toast = useToast(); const [f, setF] = useState('');
  const rows = list.filter((c) => !f || `${c.name} ${c.course} ${c.number} ${c.school ?? ''}`.toLowerCase().includes(f.toLowerCase()));
  return (
    <Card className="overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
        <Input className="max-w-xs" placeholder="Search certificates…" aria-label="Search certificates" value={f} onChange={(e) => setF(e.target.value)} />
        <Exports name="certificates" title="Certificate records" head={['Certificate no.', 'Teacher', 'School', 'Course', 'Code', 'Hours', 'Issued', 'Status']}
          rows={rows.map((c) => [c.number, c.name, c.school ?? '', c.course, c.code, c.hours, fmtDay(c.issuedAt), c.revokedAt ? 'Withdrawn' : 'Valid'])} />
      </div>
      <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">Teacher</th><th className="px-4 py-2">Course</th><th className="hidden px-4 py-2 md:table-cell">Number</th><th className="hidden px-4 py-2 sm:table-cell">Issued</th><th className="px-4 py-2" /></tr></thead>
        <tbody className="divide-y divide-slate-100">{rows.map((c) => (
          <tr key={c.id} className={cn(c.revokedAt && 'opacity-60')}><td className="px-4 py-2 font-medium">{c.name}{c.school && <span className="block text-xs font-normal text-slate-500">{c.school}</span>}</td><td className="px-4 py-2">{c.course}<span className="block text-xs text-slate-500">{c.hours} h</span></td>
            <td className="hidden px-4 py-2 font-mono text-xs md:table-cell"><Link href={`/verify/${c.number}`} target="_blank" className="text-brand-700 hover:underline">{c.number}</Link></td><td className="hidden px-4 py-2 sm:table-cell">{fmtDay(c.issuedAt)}</td>
            <td className="px-4 py-2 text-end"><div className="flex justify-end gap-1">{c.revokedAt ? <Badge tone="danger">Withdrawn</Badge> : <PrintCertificate id={c.id} small />}
              {canRevoke && <Button size="sm" variant="ghost" onClick={async () => { await api.post(`/academy/admin/certificates/${c.id}/revoke`, { revoked: !c.revokedAt }); qc.invalidateQueries({ queryKey: ['academy'] }); toast(c.revokedAt ? 'Restored' : 'Withdrawn'); }}>{c.revokedAt ? 'Restore' : 'Withdraw'}</Button>}</div></td></tr>))}</tbody></table>
      {!rows.length && <p className="p-5 text-sm text-slate-600">No certificates yet.</p>}
    </Card>
  );
}
export function SchoolCertificates() {
  const q = useQuery({ queryKey: ['academy', 'school', 'report'], queryFn: () => api.get<any>('/academy/school/report') });
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  return <Certificates list={q.data.certificates} />;
}

// ================================================================ local policies
export function LocalPolicies({ school }: { school?: boolean }) {
  const q = useQuery({ queryKey: ['academy', 'policies'], queryFn: () => api.get<any[]>('/academy/policies') });
  const [edit, setEdit] = useState<any>(null); const [del, setDel] = useState<any>(null); const qc = useQueryClient();
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  const mine = q.data.filter((p) => (school ? p.schoolId : !p.schoolId));
  return (
    <div className="space-y-4">
      <Card className="flex gap-3 border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><ShieldCheck className="size-5 shrink-0" />
        <p>Course lessons teach general good practice. Rules that depend on where you are (for example a UAE emirate’s child protection or inspection requirements) are kept here, separate from the courses, so they can be updated without changing the lessons.
          Write them from the official source, add the source, and publish only after you have checked them. Published policies are shown to teachers on the courses about wellbeing, safeguarding and leadership.</p></Card>
      <div className="flex justify-end"><Button onClick={() => setEdit({ title: '', region: '', topic: '', body: '', source: '', status: 'DRAFT' })}><Plus className="size-4" />Add a local policy</Button></div>
      <Card className="divide-y divide-slate-100">{mine.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-3 p-4 text-sm"><div className="min-w-0 flex-1"><p className="font-medium">{p.title}</p><p className="text-xs text-slate-500">{[p.region, p.topic].filter(Boolean).join(' · ')}{p.verifiedAt ? ` · checked by ${p.verifiedBy} on ${fmtDay(p.verifiedAt)}` : ''}</p></div>
          <Badge tone={p.status}>{p.status === 'PUBLISHED' ? 'Published' : 'Draft'}</Badge><Button size="sm" variant="secondary" onClick={() => setEdit(p)}>Edit</Button><Button size="sm" variant="ghost" aria-label="Delete" onClick={() => setDel(p)}><Trash2 className="size-4" /></Button></div>))}
        {!mine.length && <p className="p-5 text-sm text-slate-600">No local policies yet.</p>}</Card>
      {school && q.data.some((p) => !p.schoolId) && <Card className="p-4 text-sm"><h3 className="mb-2 font-semibold">From the publisher</h3>{q.data.filter((p) => !p.schoolId).map((p) => <p key={p.id}>{p.title}{p.region ? ` · ${p.region}` : ''}</p>)}</Card>}
      {edit && <PolicyDialog p={edit} onClose={() => { setEdit(null); qc.invalidateQueries({ queryKey: ['academy', 'policies'] }); }} />}
      <Confirm open={!!del} onOpenChange={() => setDel(null)} danger title={`Delete ${del?.title}?`} confirmLabel="Delete" body="Teachers will no longer see it." onConfirm={async () => { await api.del(`/academy/policies/${del.id}`); setDel(null); qc.invalidateQueries({ queryKey: ['academy', 'policies'] }); }} />
    </div>
  );
}
function PolicyDialog({ p, onClose }: { p: any; onClose: () => void }) {
  const [f, setF] = useState({ title: p.title, region: p.region, topic: p.topic, body: p.body, source: p.source, status: p.status, verified: false }); const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null);
  const save = async () => { setBusy(true); setErr(null); try { if (p.id) await api.put(`/academy/policies/${p.id}`, f); else await api.post('/academy/policies', f); onClose(); } catch (e) { setErr(e); setBusy(false); } };
  const s = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <Dialog open onOpenChange={onClose} title={p.id ? 'Edit local policy' : 'New local policy'} wide>
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label="Title" className="md:col-span-2"><Input required value={f.title} onChange={s('title')} /></Field>
        <Field label="Region (e.g. Dubai, Abu Dhabi, Sharjah, UK)"><Input value={f.region} onChange={s('region')} /></Field>
        <Field label="Topic (e.g. Safeguarding, Inspection)"><Input value={f.topic} onChange={s('topic')} /></Field>
        <Field label="What teachers need to know" className="md:col-span-2"><Textarea rows={8} value={f.body} onChange={s('body')} /></Field>
        <Field label="Official source (document name, version or link)" className="md:col-span-2"><Input value={f.source} onChange={s('source')} /></Field>
        <Field label="Status"><Select value={f.status} onChange={s('status')}><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option></Select></Field>
        {f.status === 'PUBLISHED' && <label className="flex items-start gap-2 self-end text-sm"><input type="checkbox" className="mt-1" checked={f.verified} onChange={s('verified')} />I have checked this text against the official source and it is current.</label>}
        {err ? <div className="md:col-span-2"><ErrorBox error={err} /></div> : null}
        <div className="flex justify-end gap-2 md:col-span-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy}>Save</Button></div>
      </form>
    </Dialog>
  );
}

// ================================================================ super admin
export function AdminAnalytics() {
  const q = useQuery({ queryKey: ['academy', 'admin', 'report'], queryFn: () => api.get<any>('/academy/admin/report') });
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  const r = q.data;
  const totals = { enrolled: r.courses.reduce((s: number, c: any) => s + c.enrolled, 0), completed: r.courses.reduce((s: number, c: any) => s + c.completed, 0), certs: r.certificates.filter((c: any) => !c.revokedAt).length, hours: r.schools.reduce((s: number, x: any) => s + x.hours, 0) };
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Enrolments" value={totals.enrolled} /><Stat label="Completions" value={totals.completed} tone="green" sub={totals.enrolled ? `${Math.round((totals.completed / totals.enrolled) * 100)}% completion` : undefined} />
        <Stat label="Certificates" value={totals.certs} /><Stat label="Training hours" value={totals.hours} tone="brand" />
      </div>
      <Card className="overflow-x-auto"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-3"><h2 className="font-semibold">By school</h2>
        <Exports name="training-schools" title="Teacher Training: school-wise report" head={['School', 'City', 'Teachers', 'Learners', 'Completed', 'Certificates', 'Hours', 'Own courses']} rows={r.schools.map((s: any) => [s.name, s.city ?? '', s.teachers, s.learners, s.completed, s.certificates, s.hours, s.ownCourses])} /></div>
        <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">School</th><th className="px-4 py-2">Teachers</th><th className="px-4 py-2">Learning</th><th className="px-4 py-2">Completed</th><th className="hidden px-4 py-2 sm:table-cell">Certificates</th><th className="hidden px-4 py-2 sm:table-cell">Hours</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{r.schools.map((s: any) => <tr key={s.id}><td className="px-4 py-2 font-medium">{s.name}<span className="block text-xs font-normal text-slate-500">{s.city}</span></td><td className="px-4 py-2">{s.teachers}</td><td className="px-4 py-2">{s.learners}</td><td className="px-4 py-2">{s.completed}</td><td className="hidden px-4 py-2 sm:table-cell">{s.certificates}</td><td className="hidden px-4 py-2 sm:table-cell">{s.hours}</td></tr>)}</tbody></table></Card>
      <Card className="overflow-x-auto"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-3"><h2 className="font-semibold">Training analytics by course</h2>
        <Exports name="training-courses" title="Teacher Training: course analytics" head={['Code', 'Course', 'Level', 'Status', 'Enrolled', 'Completed', 'Avg final %', 'Rating', 'Ratings']} rows={r.courses.map((c: any) => [c.code, c.title, c.level, c.status, c.enrolled, c.completed, c.avgFinal ?? '', c.rating ?? '', c.ratings])} /></div>
        <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">Course</th><th className="px-4 py-2">Enrolled</th><th className="px-4 py-2">Completed</th><th className="hidden px-4 py-2 sm:table-cell">Avg final</th><th className="hidden px-4 py-2 sm:table-cell">Rating</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{r.courses.map((c: any) => <tr key={c.id}><td className="px-4 py-2">{c.title}<span className="block text-xs text-slate-500">{c.code} · {c.status.toLowerCase()}</span></td><td className="px-4 py-2">{c.enrolled}</td><td className="px-4 py-2">{c.completed}</td><td className="hidden px-4 py-2 sm:table-cell">{pct(c.avgFinal)}</td><td className="hidden px-4 py-2 sm:table-cell"><Stars value={c.rating} n={c.ratings} /></td></tr>)}</tbody></table></Card>
      {!!r.reviews.length && <Card className="p-5"><h2 className="mb-2 font-semibold">Latest reviews</h2><ul className="divide-y divide-slate-100 text-sm">{r.reviews.slice(0, 15).map((v: any, i: number) => <li key={i} className="py-2"><Stars value={v.stars} /> <b>{v.course}</b><p className="text-slate-700">{v.text}</p></li>)}</ul></Card>}
    </div>
  );
}
export function Enrolments() {
  const q = useQuery({ queryKey: ['academy', 'admin', 'report'], queryFn: () => api.get<any>('/academy/admin/report') }); const qc = useQueryClient(); const toast = useToast(); const [f, setF] = useState(''); const [reset, setReset] = useState<any>(null);
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  const rows = q.data.enrolments.filter((e: any) => !f || `${e.name} ${e.school ?? ''} ${e.course}`.toLowerCase().includes(f.toLowerCase()));
  return (
    <Card className="overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3"><Input className="max-w-xs" placeholder="Search…" aria-label="Search enrolments" value={f} onChange={(e) => setF(e.target.value)} />
        <Exports name="training-enrolments" title="Teacher Training enrolments" head={['Teacher', 'School', 'Course', 'Started', 'Progress %', 'Completed']} rows={rows.map((e: any) => [e.name, e.school ?? '', e.course, fmtDay(e.startedAt), e.completedAt ? 100 : e.lessons ? Math.round((e.done / e.lessons) * 100) : 0, e.completedAt ? fmtDay(e.completedAt) : ''])} /></div>
      <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">Teacher</th><th className="px-4 py-2">Course</th><th className="px-4 py-2">Progress</th><th className="px-4 py-2" /></tr></thead>
        <tbody className="divide-y divide-slate-100">{rows.map((e: any, i: number) => {
          const p = e.completedAt ? 100 : e.lessons ? Math.round((e.done / e.lessons) * 100) : 0;
          return <tr key={i}><td className="px-4 py-2 font-medium">{e.name}<span className="block text-xs font-normal text-slate-500">{e.school ?? 'No school'}</span></td><td className="px-4 py-2">{e.course}</td><td className="px-4 py-2"><div className="flex items-center gap-2"><Progress value={p} className="w-20" />{p}%</div></td>
            <td className="px-4 py-2 text-end"><Button size="sm" variant="ghost" onClick={() => setReset(e)}>Reset</Button></td></tr>;
        })}</tbody></table>
      {!rows.length && <p className="p-5 text-sm text-slate-600">No enrolments yet.</p>}
      <Confirm open={!!reset} onOpenChange={() => setReset(null)} danger title="Reset this enrolment?" confirmLabel="Reset" body={`${reset?.name}’s progress and attempts on ${reset?.course} are removed so they can start again. A certificate already earned stays.`}
        onConfirm={async () => { try { await api.del(`/academy/admin/enrolments/${reset.userId}/${reset.courseId}`); qc.invalidateQueries({ queryKey: ['academy'] }); setReset(null); } catch (e: any) { toast(e.message, 'err'); } }} />
    </Card>
  );
}
export function AdminCertificates() {
  const q = useQuery({ queryKey: ['academy', 'admin', 'report'], queryFn: () => api.get<any>('/academy/admin/report') });
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  return <div className="space-y-4"><CertificateTemplate /><Certificates list={q.data.certificates} canRevoke /></div>;
}
function CertificateTemplate() {
  const q = useQuery({ queryKey: ['academy', 'settings'], queryFn: () => api.get<any>('/academy/settings') }); const qc = useQueryClient(); const toast = useToast();
  const [f, setF] = useState<any>(null); const [busy, setBusy] = useState(false);
  if (!q.data) return null;
  const v = f ?? q.data;
  const s = (k: string) => (e: any) => setF({ ...v, [k]: e.target.type === 'number' ? Number(e.target.value) : e.target.value });
  const save = async () => { setBusy(true); try { const { removedCodes, ...body } = v; await api.patch('/academy/settings', body); qc.invalidateQueries({ queryKey: ['academy', 'settings'] }); setF(null); toast('Saved'); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); } };
  return (
    <Card className="p-5">
      <h2 className="font-semibold">Training settings and certificate template</h2>
      <p className="mb-3 text-sm text-slate-600">Shown on every certificate. Do not describe certificates as government-approved or accredited unless that has been independently confirmed.</p>
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label="Programme name (on certificates)"><Input value={v.academyName} onChange={s('academyName')} /></Field>
        <Field label="Default pass mark (%)"><Input type="number" min={1} max={100} value={v.passMark} onChange={s('passMark')} /></Field>
        <Field label="Certificate title"><Input value={v.certTitle} onChange={s('certTitle')} /></Field>
        <Field label="Line before the course name"><Input value={v.certLine} onChange={s('certLine')} /></Field>
        <Field label="Signature 1: name"><Input value={v.signer1Name} onChange={s('signer1Name')} /></Field>
        <Field label="Signature 1: title"><Input value={v.signer1Title} onChange={s('signer1Title')} /></Field>
        <Field label="Signature 2: name"><Input value={v.signer2Name} onChange={s('signer2Name')} /></Field>
        <Field label="Signature 2: title"><Input value={v.signer2Title} onChange={s('signer2Title')} /></Field>
        <Field label="Small print" className="md:col-span-2"><Textarea rows={2} value={v.certNote} onChange={s('certNote')} /></Field>
        <div className="flex justify-end md:col-span-2"><Button loading={busy} disabled={!f}>Save settings</Button></div>
      </form>
    </Card>
  );
}
