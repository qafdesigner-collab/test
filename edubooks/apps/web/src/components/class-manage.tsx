'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Armchair, Plus, UserMinus, UserCog } from 'lucide-react';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { Button, Card, Dialog, PageLoader, Select } from '@/components/ui';
import { StudentReportDialog } from '@/components/student-report';

/** Students and teachers of a class, for the school admin and the class teacher. */
export function ClassManage({ c, seatingHref, admin }: { c: any; seatingHref: string; admin?: boolean }) {
  const id = c.id;
  const [dlg, setDlg] = useState<'' | 'enrol' | 'teachers'>(''); const [report, setReport] = useState<string | null>(null);
  const unenrol = useAction((sid: string) => api.del(`/classes/${id}/students/${sid}`), { ok: 'Removed from class', keys: ['class', 'classes'] });
  return (
    <>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card><div className="flex items-center justify-between border-b border-slate-100 px-5 py-3"><h2 className="font-semibold">Students ({c.roster.length})</h2><Button size="sm" onClick={() => setDlg('enrol')}><Plus className="size-4" />Enrol</Button></div>
          <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto">{c.roster.map((s: any) => (
            <li key={s.id} className="flex items-center gap-3 px-5 py-2.5 text-sm"><button className="flex-1 text-left font-medium hover:text-emerald-700" onClick={() => setReport(s.id)}>{s.displayName}</button>
              <span className="font-mono text-xs text-slate-500">{s.username}</span><button aria-label={`Remove ${s.displayName}`} onClick={() => { if (confirm(`Remove ${s.displayName} from this class?`)) unenrol.mutate(s.id); }} className="text-slate-500 hover:text-red-600"><UserMinus className="size-4" /></button></li>))}
            {!c.roster.length && <li className="px-5 py-8 text-center text-sm text-slate-500">No students yet.</li>}</ul></Card>
        <div className="space-y-4">
          <ClassTeacherCard c={c} admin={admin} />
          <Card className="h-fit"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-3"><h2 className="font-semibold">Teachers</h2><Button size="sm" variant="secondary" onClick={() => setDlg('teachers')}>Edit</Button></div>
            <ul className="divide-y divide-slate-100 text-sm">{c.teachers.map((t: any) => <li key={t.id} className="px-5 py-2.5"><b>{t.displayName}</b>{t.subject && <span className="text-slate-500"> · {t.subject}</span>}{t.id === c.classTeacherId && <span className="ms-1 rounded bg-brand-50 px-1.5 text-xs text-brand-800">class teacher</span>}</li>)}
              {!c.teachers.length && <li className="px-5 py-6 text-center text-slate-500">No teacher assigned.</li>}</ul></Card>
          <Link href={seatingHref} className="focus-ring flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-medium shadow-sm hover:bg-slate-50"><Armchair className="size-5 text-brand-600" /><span className="flex-1">Seating plan</span><span className="text-slate-500">Open →</span></Link>
        </div>
      </div>
      {dlg === 'enrol' && <EnrolDialog classId={id} onClose={() => setDlg('')} />}
      {dlg === 'teachers' && <TeachersDialog classId={id} current={c.teachers} onClose={() => setDlg('')} />}
      {report && <StudentReportDialog studentId={report} classId={id} onClose={() => setReport(null)} />}
    </>
  );
}

/** The class teacher: chosen by the school admin. */
function ClassTeacherCard({ c, admin }: { c: any; admin?: boolean }) {
  const staff = useQuery({ queryKey: ['classStaff'], queryFn: () => api.get<any[]>('/classes/staff'), enabled: !!admin });
  const set = useAction((userId: string) => api.post(`/classes/${c.id}/class-teacher`, { userId: userId || null }), { ok: 'Class teacher saved', keys: ['class', 'classes'] });
  const name = c.teachers.find((t: any) => t.id === c.classTeacherId)?.displayName ?? c.classTeacher;
  return (
    <Card className="p-5">
      <div className="mb-2 flex items-center gap-2"><UserCog className="size-5 text-brand-600" /><h2 className="font-semibold">Class teacher</h2></div>
      {admin ? (
        <Select aria-label="Class teacher" value={c.classTeacherId ?? ''} disabled={set.isPending} onChange={(e) => set.mutate(e.target.value)}>
          <option value="">— not chosen —</option>{staff.data?.map((t: any) => <option key={t.id} value={t.id}>{t.displayName}</option>)}</Select>
      ) : <p className="text-sm font-medium">{name ?? 'Not chosen yet'}{c.isClassTeacher ? ' (you)' : ''}</p>}
      <p className="mt-2 text-xs text-slate-500">The class teacher looks after the class: enrols and removes students, chooses the class’s teachers, sees every teacher’s seating plans and chooses the class seating plan.</p>
    </Card>
  );
}

export function EnrolDialog({ classId, onClose }: { classId: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['unplaced', classId], queryFn: () => api.get(`/classes/${classId}/unplaced`) });
  const [ids, setIds] = useState<string[]>([]);
  const m = useAction(() => api.post(`/classes/${classId}/students`, { studentIds: ids }), { ok: (r) => 'Students enrolled', keys: ['class', 'classes', 'unplaced'], after: onClose });
  return (
    <Dialog open onOpenChange={onClose} title="Enrol students" description="Students not yet in a class this academic year.">
      {!q.data ? <PageLoader /> : !q.data.length ? <p className="text-sm text-slate-500">Every student is already in a class. Add students under “Students”.</p> : (
        <>
          <button className="mb-2 text-xs text-emerald-700 hover:underline" onClick={() => setIds(q.data.map((s: any) => s.id))}>Select all ({q.data.length})</button>
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">{q.data.map((s: any) => (
            <li key={s.id}><label className="flex items-center gap-3 px-3 py-2 text-sm"><input type="checkbox" checked={ids.includes(s.id)} onChange={(e) => setIds(e.target.checked ? [...ids, s.id] : ids.filter((x) => x !== s.id))} />
              <span className="flex-1">{s.displayName}</span><span className="font-mono text-xs text-slate-500">{s.username}</span></label></li>))}</ul>
        </>
      )}
      <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!ids.length} loading={m.isPending} onClick={() => m.mutate()}>Enrol {ids.length || ''}</Button></div>
    </Dialog>
  );
}

export function TeachersDialog({ classId, current, onClose }: { classId: string; current: any[]; onClose: () => void }) {
  const teachers = useQuery({ queryKey: ['classStaff'], queryFn: () => api.get<any[]>('/classes/staff') });
  const opts = useQuery({ queryKey: ['classOptions'], queryFn: () => api.get('/classes/options') });
  const [rows, setRows] = useState<{ userId: string; subjectId: string }[]>(current.map((t) => ({ userId: t.id, subjectId: t.subjectId ?? '' })));
  const m = useAction(() => api.post(`/classes/${classId}/teachers`, { teachers: rows.filter((r) => r.userId).map((r) => ({ userId: r.userId, subjectId: r.subjectId || null })) }), { ok: 'Teachers updated', keys: ['class', 'classes'], after: onClose });
  return (
    <Dialog open onOpenChange={onClose} title="Teachers of this class" description="A class can have several teachers, e.g. one per subject. The class teacher always stays one of them.">
      <div className="space-y-2">{rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_160px_32px] gap-2">
          <Select aria-label="Teacher" value={r.userId} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, userId: e.target.value } : x)))}><option value="">Select…</option>{teachers.data?.map((t: any) => <option key={t.id} value={t.id}>{t.displayName}</option>)}</Select>
          <Select aria-label="Subject" value={r.subjectId} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, subjectId: e.target.value } : x)))}><option value="">All subjects</option>{opts.data?.subjects.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
          <button aria-label="Remove" onClick={() => setRows(rows.filter((_, j) => j !== i))} className="text-slate-500 hover:text-red-600"><UserMinus className="size-4" /></button>
        </div>))}
        <Button size="sm" variant="ghost" onClick={() => setRows([...rows, { userId: '', subjectId: '' }])}><Plus className="size-4" />Add teacher</Button></div>
      <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Save</Button></div>
    </Dialog>
  );
}
