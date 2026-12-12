'use client';
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, Check, CircleHelp, Download, Pencil, Plus, Printer, Star, Trash2, X } from 'lucide-react';
import { api, downloadCsv } from '@/lib/api';
import { className as clsName } from '@/lib/lms';
import { usePrintBrand } from '@/lib/branding';
import { printResultSheet } from '@/lib/print-docs';
import type { Band } from '@/lib/grading';
import { Badge, Button, Card, Dialog, ErrorBox, Field, Input, PageLoader, Select, Textarea, cn } from '@/components/ui';
import { PageHeader } from '@/components/common';
import { useToast } from '@/components/ui/toast';
import { FormulaHelp, GradingGuide, type Recipe } from '@/components/grading-guide';

type ScaleRow = { id: string; name: string; bands: Band[]; passPercent: number; isDefault: boolean; schoolWide: boolean; mine: boolean; canEdit: boolean };
type ScalesData = { scales: ScaleRow[]; builtin: { name: string; bands: Band[]; passPercent: number }; defaultId: string | null; canSetDefault: boolean; functions: Record<string, string> };

const legend = (bands: Band[]) => bands.map((b, i) => (i === bands.length - 1 ? `${b.grade} below ${bands[i - 1]?.min ?? 0}%` : `${b.grade} ${b.min}%+`)).join(' · ');

/** Ready-made grading systems to start from; every one can be changed. */
const PRESETS: { name: string; pass: number; bands: Band[] }[] = [
  { name: 'A* to E', pass: 40, bands: [{ min: 90, grade: 'A*', label: 'Outstanding' }, { min: 80, grade: 'A', label: 'Excellent' }, { min: 70, grade: 'B', label: 'Very good' }, { min: 60, grade: 'C', label: 'Good' }, { min: 50, grade: 'D', label: 'Satisfactory' }, { min: 0, grade: 'E', label: 'Needs support' }] },
  { name: 'A+ to F with GPA (4.0)', pass: 50, bands: [{ min: 90, grade: 'A+', label: 'Excellent', points: 4 }, { min: 80, grade: 'A', label: 'Very good', points: 3.7 }, { min: 70, grade: 'B', label: 'Good', points: 3 }, { min: 60, grade: 'C', label: 'Fair', points: 2 }, { min: 50, grade: 'D', label: 'Pass', points: 1 }, { min: 0, grade: 'F', label: 'Fail', points: 0 }] },
  { name: 'Distinction / Merit / Pass', pass: 40, bands: [{ min: 80, grade: 'Distinction', label: 'Distinction' }, { min: 60, grade: 'Merit', label: 'Merit' }, { min: 40, grade: 'Pass', label: 'Pass' }, { min: 0, grade: 'Not yet', label: 'Working towards' }] },
  { name: '9 to 1', pass: 40, bands: [{ min: 90, grade: '9', label: '' }, { min: 80, grade: '8', label: '' }, { min: 70, grade: '7', label: '' }, { min: 60, grade: '6', label: '' }, { min: 50, grade: '5', label: 'Strong pass' }, { min: 40, grade: '4', label: 'Pass' }, { min: 30, grade: '3', label: '' }, { min: 20, grade: '2', label: '' }, { min: 0, grade: '1', label: '' }] },
  { name: 'Stars (early years)', pass: 0, bands: [{ min: 80, grade: '⭐⭐⭐', label: 'Excellent' }, { min: 50, grade: '⭐⭐', label: 'Good' }, { min: 0, grade: '⭐', label: 'Keep trying' }] },
];

/** Grading systems and result formulas for a teacher's classes (or the whole school). */
export function GradingPage({ classes, admin }: { classes: { id: string; label: string }[]; admin: boolean }) {
  const [tab, setTab] = useState<'guide' | 'formulas' | 'scales'>('formulas');
  const [draft, setDraft] = useState<Recipe | null>(null);
  // The first time someone opens Grading, start with the guide.
  useEffect(() => { try { if (!localStorage.getItem('kg-grading-guide-seen')) { setTab('guide'); localStorage.setItem('kg-grading-guide-seen', '1'); } } catch { /* no storage */ } }, []);
  return (
    <div className="space-y-6">
      <PageHeader title="Grading" sub={admin ? 'Choose how the school gives grades, and build result formulas that combine exams, homework and attendance.' : 'Make your own grading system, and build result formulas that combine your exams, homework and attendance.'} />
      <div role="tablist" data-tour="grading-tabs" className="flex w-fit flex-wrap rounded-lg bg-slate-100 p-1 text-sm">{([['guide', 'How it works'], ['formulas', 'Result formulas'], ['scales', 'Grading systems']] as const).map(([k, l]) => (
        <button key={k} role="tab" data-tour={`tab-${k}`} aria-selected={tab === k} onClick={() => setTab(k)} className={cn('flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium', tab === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600')}>{k === 'guide' && <CircleHelp className="size-4" />}{l}</button>))}</div>
      {tab === 'guide' ? <GradingGuide onOpen={setTab} onUse={(r) => { setDraft(r); setTab('formulas'); }} />
        : tab === 'scales' ? <Scales /> : <Formulas classes={classes} draft={draft} onDraftUsed={() => setDraft(null)} />}
    </div>
  );
}

// ------------------------------------------------------------ grading systems
function Scales() {
  const q = useQuery({ queryKey: ['gradeScales'], queryFn: () => api.get<ScalesData>('/grading/scales') });
  const [edit, setEdit] = useState<Partial<ScaleRow> | null>(null);
  const qc = useQueryClient(); const toast = useToast();
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  const d = q.data;
  const refresh = () => ['gradeScales', 'gradeDefault', 'examMarks'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const setDefault = async (id: string | null) => { try { await api.post('/grading/default', { id }); refresh(); toast('The school’s grading system is changed'); } catch (x: any) { toast(x.message, 'err'); } };
  const del = async (s: ScaleRow) => { if (!confirm(`Delete “${s.name}”? Exams and formulas that use it go back to the school's default.`)) return; try { await api.del(`/grading/scales/${s.id}`); refresh(); toast('Deleted'); } catch (x: any) { toast(x.message, 'err'); } };
  const card = (k: string, name: string, bands: Band[], pass: number, badges: React.ReactNode, actions: React.ReactNode) => (
    <Card key={k} className="space-y-3 p-4">
      <div className="flex flex-wrap items-start gap-2"><div className="min-w-0 flex-1"><h3 className="font-semibold text-slate-900">{name}</h3><p className="text-xs text-slate-600">Pass mark {pass}%</p></div>{badges}</div>
      <div className="flex flex-wrap gap-1.5">{bands.map((b) => <span key={b.min} className="rounded-md bg-slate-100 px-2 py-1 text-xs" title={b.label}><b>{b.grade}</b> {b.min}%+{b.points !== null && b.points !== undefined ? ` · ${b.points}` : ''}</span>)}</div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </Card>);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm text-slate-600">Exams, results and report cards use the school’s default grading system. A teacher can choose another one for an exam or a result formula.</p>
        <Button onClick={() => setEdit({ name: '', bands: PRESETS[0].bands, passPercent: 40, schoolWide: d.canSetDefault })}><Plus className="size-4" />New grading system</Button>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {card('builtin', d.builtin.name, d.builtin.bands, d.builtin.passPercent, <>{!d.defaultId && <Badge tone="PUBLISHED"><Star className="size-3" />School default</Badge>}<Badge>Standard</Badge></>,
          <>{d.canSetDefault && d.defaultId && <Button size="sm" variant="secondary" onClick={() => setDefault(null)}>Make it the school default</Button>}
            <Button size="sm" variant="ghost" onClick={() => setEdit({ name: 'My copy of the standard grades', bands: d.builtin.bands, passPercent: d.builtin.passPercent, schoolWide: d.canSetDefault })}>Copy and change</Button></>)}
        {d.scales.map((s) => card(s.id, s.name, s.bands, s.passPercent,
          <>{s.isDefault && <Badge tone="PUBLISHED"><Star className="size-3" />School default</Badge>}<Badge tone={s.schoolWide ? 'info' : 'neutral'}>{s.schoolWide ? 'Whole school' : 'My own'}</Badge></>,
          <>{s.canEdit && <Button size="sm" variant="secondary" onClick={() => setEdit(s)}><Pencil className="size-4" />Change</Button>}
            {d.canSetDefault && s.schoolWide && !s.isDefault && <Button size="sm" variant="secondary" onClick={() => setDefault(s.id)}><Star className="size-4" />Make it the school default</Button>}
            <Button size="sm" variant="ghost" onClick={() => setEdit({ name: `${s.name} (copy)`, bands: s.bands, passPercent: s.passPercent, schoolWide: false })}>Copy</Button>
            {s.canEdit && <Button size="sm" variant="ghost" onClick={() => del(s)}><Trash2 className="size-4" />Delete</Button>}</>))}
      </div>
      {edit && <ScaleEditor initial={edit} canSchool={d.canSetDefault} onClose={() => setEdit(null)} onSaved={() => { refresh(); setEdit(null); }} />}
    </div>
  );
}

function ScaleEditor({ initial, canSchool, onClose, onSaved }: { initial: Partial<ScaleRow>; canSchool: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(initial.name ?? ''); const [pass, setPass] = useState(initial.passPercent ?? 40);
  const [rows, setRows] = useState<{ min: string; grade: string; label: string; points: string }[]>((initial.bands ?? []).map((b) => ({ min: String(b.min), grade: b.grade, label: b.label ?? '', points: b.points === null || b.points === undefined ? '' : String(b.points) })));
  const [school, setSchool] = useState(!!initial.schoolWide); const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null);
  const [tryPct, setTryPct] = useState('75'); const toast = useToast();
  const bands = rows.filter((r) => r.grade.trim() && r.min !== '').map((r) => ({ min: Number(r.min), grade: r.grade.trim(), label: r.label.trim(), points: r.points === '' ? null : Number(r.points) })).sort((a, b) => b.min - a.min);
  const tried = tryPct === '' ? null : bands.find((b) => Number(tryPct) >= b.min);
  const upd = (i: number, p: Partial<(typeof rows)[number]>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const body = { name, bands, passPercent: Number(pass), schoolWide: school };
      if (initial.id) await api.put(`/grading/scales/${initial.id}`, body); else await api.post('/grading/scales', body);
      toast('Grading system saved'); onSaved();
    } catch (x) { setErr(x); setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={onClose} wide title={initial.id ? 'Change grading system' : 'New grading system'} description="Each grade starts at a % and goes up to the next one. The lowest grade starts at 0%. Points are optional (for example GPA).">
      <div className="space-y-4">
        {!initial.id && <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-slate-600">Start from:</span>{PRESETS.map((p) => (
          <button key={p.name} type="button" className="rounded-full border border-slate-300 px-3 py-1 text-xs hover:border-brand-500 hover:text-brand-700"
            onClick={() => { setRows(p.bands.map((b) => ({ min: String(b.min), grade: b.grade, label: b.label, points: b.points === undefined || b.points === null ? '' : String(b.points) }))); setPass(p.pass); if (!name) setName(p.name); }}>{p.name}</button>))}</div>}
        <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
          <Field label="Name"><Input value={name} maxLength={80} placeholder="e.g. School grades 2026" onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Pass mark (%)"><Input type="number" min={0} max={100} value={pass} onChange={(e) => setPass(Number(e.target.value))} /></Field>
        </div>
        <table className="w-full text-sm"><thead className="text-left text-xs text-slate-600"><tr><th className="pb-1">From (%)</th><th className="pb-1">Grade</th><th className="pb-1">Description</th><th className="pb-1">Points</th><th /></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={i}>
              <td className="py-1 pe-2"><Input aria-label={`Grade ${i + 1} starts at %`} type="number" min={0} max={100} step={0.5} className="h-9 w-24" value={r.min} onChange={(e) => upd(i, { min: e.target.value })} /></td>
              <td className="py-1 pe-2"><Input aria-label={`Grade ${i + 1}`} maxLength={12} className="h-9 w-28" value={r.grade} onChange={(e) => upd(i, { grade: e.target.value })} /></td>
              <td className="py-1 pe-2"><Input aria-label={`Grade ${i + 1} description`} maxLength={60} className="h-9" value={r.label} onChange={(e) => upd(i, { label: e.target.value })} /></td>
              <td className="py-1 pe-2"><Input aria-label={`Grade ${i + 1} points`} type="number" min={0} max={100} step={0.1} className="h-9 w-20" value={r.points} onChange={(e) => upd(i, { points: e.target.value })} /></td>
              <td><button type="button" aria-label={`Remove grade ${i + 1}`} disabled={rows.length <= 2} onClick={() => setRows(rows.filter((_, j) => j !== i))} className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30"><X className="size-4" /></button></td>
            </tr>))}</tbody></table>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="secondary" disabled={rows.length >= 20} onClick={() => setRows([...rows, { min: '', grade: '', label: '', points: '' }])}><Plus className="size-4" />Add a grade</Button>
          <span className="flex-1" />
          <label className="flex items-center gap-2 text-sm text-slate-600">Try a score <Input aria-label="Try a score" type="number" min={0} max={100} className="h-8 w-20" value={tryPct} onChange={(e) => setTryPct(e.target.value)} />% →
            <b className="text-slate-900">{tried ? `${tried.grade}${tried.label ? ` (${tried.label})` : ''}` : '—'}</b>{tried && Number(tryPct) < pass && <span className="text-red-600">not passed</span>}</label>
        </div>
        <p className="text-xs text-slate-600">{bands.length ? legend(bands) : ''}</p>
        {canSchool && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={school} onChange={(e) => setSchool(e.target.checked)} disabled={!!initial.id} />For the whole school (teachers can use it; only admins change it)</label>}
        {err ? <ErrorBox error={err} /> : null}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={name.trim().length < 2 || bands.length < 2} onClick={save}><Check className="size-4" />Save</Button></div>
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------ result formulas
type Part = { key: string; label: string; kind: 'EXAMS' | 'WORK' | 'ATTENDANCE'; examIds?: string[]; kinds?: string[]; weight?: number };
type FormulaForm = { id?: string; classId: string; name: string; term: string; scaleId: string; parts: Part[]; expression: string; own: boolean; options: { absentAsZero?: boolean; emptyAsZero?: boolean }; status?: string };
const KIND: Record<Part['kind'], string> = { EXAMS: 'Exams', WORK: 'Homework, quizzes and tests', ATTENDANCE: 'Attendance' };
const RES_LABEL: Record<string, string> = { PASS: 'Pass', FAIL: 'Fail', INCOMPLETE: 'Incomplete' };
const RES_CLS: Record<string, string> = { PASS: 'bg-emerald-100 text-emerald-800', FAIL: 'bg-red-100 text-red-700', INCOMPLETE: 'bg-amber-50 text-amber-700' };

function Formulas({ classes, draft, onDraftUsed }: { classes: { id: string; label: string }[]; draft?: Recipe | null; onDraftUsed?: () => void }) {
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const q = useQuery({ queryKey: ['formulas', classId], enabled: !!classId, queryFn: () => api.get<any[]>(`/grading/formulas?classId=${classId}`) });
  const [open, setOpen] = useState<FormulaForm | null>(null); const [loading, setLoading] = useState(false); const toast = useToast();
  const openOne = async (id: string) => {
    setLoading(true);
    try { const f = await api.get<any>(`/grading/formulas/${id}`); setOpen({ id: f.id, classId: f.classId, name: f.name, term: f.term, scaleId: f.scaleId ?? '', parts: f.parts, expression: f.expression, own: !!f.expression, options: f.options ?? {}, status: f.status }); }
    catch (x: any) { toast(x.message, 'err'); } finally { setLoading(false); }
  };
  // A ready-made formula from the guide opens straight in the editor.
  useEffect(() => {
    if (!draft || !classId) return;
    setOpen({ classId, name: draft.title, term: '', scaleId: '', own: !!draft.expression, expression: draft.expression, options: {},
      parts: draft.parts.map((p) => ({ key: p.key, label: p.label, kind: p.kind, examIds: [], weight: p.weight ?? 0, ...(p.kind === 'WORK' ? { kinds: ['HOMEWORK', 'QUIZ', 'TEST'] } : {}) })) });
    onDraftUsed?.();
  }, [draft, classId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (open) return <FormulaEditor initial={open} className={classes.find((c) => c.id === open.classId)?.label ?? ''} onClose={() => setOpen(null)} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Class"><Select value={classId} onChange={(e) => setClassId(e.target.value)}>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></Field>
        <p className="flex-1 text-sm text-slate-600">A result formula adds up parts with your weights (for example 30% mid-term + 70% final), or uses your own formula. The result gets a grade from the grading system.</p>
        <Button disabled={!classId} onClick={() => setOpen({ classId, name: 'Term result', term: '', scaleId: '', own: false, expression: '', options: {},
          parts: [{ key: 'mid', label: 'Mid-term exam', kind: 'EXAMS', examIds: [], weight: 30 }, { key: 'final', label: 'Final exam', kind: 'EXAMS', examIds: [], weight: 70 }] })}><Plus className="size-4" />New result formula</Button>
      </div>
      {q.error ? <ErrorBox error={q.error} /> : !q.data || loading ? <PageLoader /> : !q.data.length ? <Card className="p-8 text-center text-sm text-slate-600">No result formulas for this class yet.</Card> : (
        <Card className="divide-y divide-slate-100">{q.data.map((f) => (
          <button key={f.id} onClick={() => openOne(f.id)} className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-slate-50">
            <Calculator className="size-5 text-brand-600" />
            <span className="min-w-0 flex-1"><b className="text-slate-900">{f.name}</b><span className="block text-xs text-slate-600">{[f.term, clsName({ name: f.className, section: f.section }), f.expression || (f.parts as Part[]).map((p) => `${p.label} ${p.weight ?? 0}`).join(' + '), f.scale].filter(Boolean).join(' · ')}</span></span>
            <Badge tone={f.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT'}>{f.status === 'PUBLISHED' ? 'Published' : 'Draft'}</Badge>
          </button>))}</Card>)}
    </div>
  );
}

function FormulaEditor({ initial, className, onClose }: { initial: FormulaForm; className: string; onClose: () => void }) {
  const [f, setF] = useState<FormulaForm>(initial);
  const exams = useQuery({ queryKey: ['exams', 'class', f.classId], queryFn: () => api.get<any[]>(`/exams?classId=${f.classId}`) });
  const scales = useQuery({ queryKey: ['gradeScales'], queryFn: () => api.get<ScalesData>('/grading/scales') });
  const [help, setHelp] = useState(false);
  const [preview, setPreview] = useState<any>(null); const [pErr, setPErr] = useState<string>(''); const [busy, setBusy] = useState('');
  const qc = useQueryClient(); const toast = useToast(); const brand = usePrintBrand();
  const body = useMemo(() => ({ classId: f.classId, name: f.name.trim() || 'Result', term: f.term, scaleId: f.scaleId || null, parts: f.parts.map((p) => ({ ...p, weight: Number(p.weight) || 0 })),
    expression: f.own ? f.expression : '', options: f.options }), [f]);
  useEffect(() => {
    const t = setTimeout(async () => {
      try { setPreview(await api.post('/grading/formulas/preview', body)); setPErr(''); } catch (x: any) { setPErr(x.message); }
    }, 450);
    return () => clearTimeout(t);
  }, [body]);
  const upd = (i: number, p: Partial<Part>) => setF({ ...f, parts: f.parts.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const keyFrom = (label: string, i: number) => (label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 20) || `part${i + 1}`);
  const save = async (publish?: boolean) => {
    setBusy(publish === undefined ? 'save' : 'pub');
    try {
      let r: any = f.id ? await api.put(`/grading/formulas/${f.id}`, body) : await api.post('/grading/formulas', body);
      if (publish !== undefined) r = await api.post(`/grading/formulas/${r.id}/${publish ? 'publish' : 'unpublish'}`, {});
      setF({ ...f, id: r.id, status: r.status }); qc.invalidateQueries({ queryKey: ['formulas'] });
      toast(publish ? 'Results published — students and parents have been told' : publish === false ? 'Results withdrawn' : 'Saved');
    } catch (x: any) { toast(x.message, 'err'); } finally { setBusy(''); }
  };
  const del = async () => { if (!f.id || !confirm('Delete this result formula?')) return; try { await api.del(`/grading/formulas/${f.id}`); qc.invalidateQueries({ queryKey: ['formulas'] }); onClose(); } catch (x: any) { toast(x.message, 'err'); } };
  const weights = f.parts.reduce((s, p) => s + (Number(p.weight) || 0), 0);
  const insert = (s: string) => setF({ ...f, own: true, expression: `${f.expression}${f.expression && !/[\s(]$/.test(f.expression) ? ' ' : ''}${s}` });
  const rows = preview?.results ?? [];
  const exportRows = () => rows.map((r: any, i: number) => ({ no: i + 1, student: r.displayName, login: r.username, ...Object.fromEntries(f.parts.map((p) => [p.label, r.values[p.key] ?? ''])), result: r.percent ?? '', grade: r.grade ?? '', points: r.points ?? '', outcome: RES_LABEL[r.result], position: r.rank ?? '' }));
  const print = () => printResultSheet({ title: f.name, kind: 'Result', school: undefined, className, subject: null, term: f.term, date: null, total: 100, passPercent: preview?.scale?.passPercent ?? 40,
    rows: rows.map((r: any) => ({ name: r.displayName, username: r.username, marks: r.percent, percent: r.percent, grade: r.grade, result: r.result === 'INCOMPLETE' ? 'PENDING' : r.result, rank: r.rank,
      remarks: f.parts.map((p) => `${p.label} ${r.values[p.key] ?? '—'}${r.values[p.key] === null || r.values[p.key] === undefined ? '' : '%'}`).join(' · ') })),
    stats: preview?.stats ? { ...preview.stats, absent: 0 } : null }, brand);
  return (
    <div className="space-y-4">
      <button onClick={onClose} className="text-sm text-slate-600 hover:text-slate-900">← Result formulas</button>
      <div className="grid gap-4 xl:grid-cols-[1fr_1.1fr]">
        <Card className="space-y-4 p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Name"><Input value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Term"><Input value={f.term} maxLength={60} placeholder="e.g. Final term" onChange={(e) => setF({ ...f, term: e.target.value })} /></Field>
            <Field label="Grading system"><Select value={f.scaleId} onChange={(e) => setF({ ...f, scaleId: e.target.value })}><option value="">School default</option>{scales.data?.scales.map((s) => <option key={s.id} value={s.id}>{s.name}{s.schoolWide ? '' : ' (mine)'}</option>)}</Select></Field>
          </div>
          <div className="text-xs text-slate-600">Class: <b>{className}</b></div>
          <div className="space-y-3">
            <h3 className="font-semibold text-slate-900">Parts</h3>
            {f.parts.map((p, i) => (
              <div key={i} className="space-y-2 rounded-lg border border-slate-200 p-3">
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Part"><Input aria-label={`Part ${i + 1} name`} className="w-44" value={p.label} maxLength={80} onChange={(e) => upd(i, { label: e.target.value, ...(p.key === keyFrom(p.label, i) ? { key: keyFrom(e.target.value, i) } : {}) })} /></Field>
                  <Field label="Name in formula"><Input aria-label={`Part ${i + 1} name in the formula`} className="w-28 font-mono" value={p.key} maxLength={20} onChange={(e) => upd(i, { key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })} /></Field>
                  <Field label="From"><Select aria-label={`Part ${i + 1} comes from`} value={p.kind} onChange={(e) => upd(i, { kind: e.target.value as Part['kind'] })}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
                  {!f.own && <Field label="Weight (%)"><Input aria-label={`Part ${i + 1} weight`} type="number" min={0} max={1000} className="w-20" value={p.weight ?? 0} onChange={(e) => upd(i, { weight: Number(e.target.value) })} /></Field>}
                  <button aria-label={`Remove part ${i + 1}`} onClick={() => setF({ ...f, parts: f.parts.filter((_, j) => j !== i) })} className="mb-2 p-1 text-slate-400 hover:text-red-600"><Trash2 className="size-4" /></button>
                </div>
                {p.kind === 'EXAMS' && (!exams.data ? <PageLoader /> : !exams.data.length ? <p className="text-xs text-slate-600">This class has no exams yet.</p> : (
                  <div className="flex flex-wrap gap-1.5">{exams.data.map((e) => { const on = p.examIds?.includes(e.id); return (
                    <button key={e.id} type="button" aria-pressed={on} onClick={() => upd(i, { examIds: on ? p.examIds!.filter((x) => x !== e.id) : [...(p.examIds ?? []), e.id] })}
                      className={cn('rounded-full border px-2.5 py-1 text-xs', on ? 'border-brand-500 bg-brand-50 font-semibold text-brand-800' : 'border-slate-300 text-slate-700 hover:border-slate-400')}>{on ? '✓ ' : ''}{e.title}{e.term ? ` · ${e.term}` : ''} <span className="text-slate-500">/{e.total}</span></button>); })}</div>))}
                {p.kind === 'EXAMS' && (p.examIds?.length ?? 0) > 1 && <p className="text-xs text-slate-500">The marks of these exams are added up, out of their totals together.</p>}
                {p.kind === 'WORK' && <div className="flex flex-wrap gap-3 text-sm">{['HOMEWORK', 'QUIZ', 'TEST'].map((k) => { const on = (p.kinds?.length ? p.kinds : ['HOMEWORK', 'QUIZ', 'TEST']).includes(k); return (
                  <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={on} onChange={() => { const cur = p.kinds?.length ? p.kinds : ['HOMEWORK', 'QUIZ', 'TEST']; const next = on ? cur.filter((x) => x !== k) : [...cur, k]; upd(i, { kinds: next.length ? next : cur }); }} />{k === 'HOMEWORK' ? 'Homework' : k === 'QUIZ' ? 'Quizzes' : 'Tests'}</label>); })}<span className="text-xs text-slate-500">Marked work of this class, as one %.</span></div>}
                {p.kind === 'ATTENDANCE' && <p className="text-xs text-slate-500">The % of days the student was present (late counts as present).</p>}
              </div>))}
            <Button size="sm" variant="secondary" disabled={f.parts.length >= 12} onClick={() => setF({ ...f, parts: [...f.parts, { key: keyFrom(`Part ${f.parts.length + 1}`, f.parts.length), label: `Part ${f.parts.length + 1}`, kind: 'EXAMS', examIds: [], weight: 0 }] })}><Plus className="size-4" />Add a part</Button>
          </div>
          <div className="space-y-2">
            <h3 className="font-semibold text-slate-900">How the result is worked out</h3>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-1.5"><input type="radio" checked={!f.own} onChange={() => setF({ ...f, own: false })} />By the weights{!f.own && <span className={cn('text-xs', weights === 100 ? 'text-emerald-700' : 'text-slate-500')}>(together {weights}{weights !== 100 ? ' — they are scaled to 100' : ''})</span>}</label>
              <label className="flex items-center gap-1.5"><input type="radio" checked={f.own} onChange={() => setF({ ...f, own: true, expression: f.expression || preview?.used || '' })} />My own formula</label>
              <button type="button" onClick={() => setHelp(true)} className="ms-auto flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"><CircleHelp className="size-4" />Formula help</button>
            </div>
            {f.own ? (
              <>
                <Textarea aria-label="Formula" rows={2} maxLength={500} className="font-mono" value={f.expression} placeholder="e.g. max(mid1, mid2)*0.4 + final*0.6" onChange={(e) => setF({ ...f, expression: e.target.value })} />
                <div className="flex flex-wrap gap-1.5 text-xs"><span className="text-slate-600">Insert:</span>
                  {f.parts.map((p) => <button key={p.key} type="button" onClick={() => insert(p.key)} className="rounded bg-brand-50 px-2 py-0.5 font-mono text-brand-800 hover:bg-brand-100">{p.key}</button>)}
                  {['+', '-', '*', '/', '(', ')'].map((o) => <button key={o} type="button" onClick={() => insert(o)} className="rounded bg-slate-100 px-2 py-0.5 font-mono hover:bg-slate-200">{o}</button>)}
                  {Object.keys(scales.data?.functions ?? {}).map((fn) => <button key={fn} type="button" title={scales.data!.functions[fn]} onClick={() => insert(`${fn}(`)} className="rounded bg-slate-100 px-2 py-0.5 font-mono hover:bg-slate-200">{fn}( )</button>)}
                </div>
                <p className="text-xs text-slate-600">Each name is that part’s % (0–100). Examples: <code>mid*0.3 + final*0.7</code> · <code>(t1 + t2 + final*2) / 4</code> · <code>best(2, t1, t2, t3)*0.5 + final*0.5</code> · <code>cap(exam + hw*0.1, 100)</code>. The result is kept between 0 and 100.</p>
              </>) : preview?.used ? <p className="text-xs text-slate-600">Formula: <code>{preview.used}</code></p> : null}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.options.absentAsZero} onChange={(e) => setF({ ...f, options: { ...f.options, absentAsZero: e.target.checked } })} />An absent student gets 0 for that exam</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.options.emptyAsZero} onChange={(e) => setF({ ...f, options: { ...f.options, emptyAsZero: e.target.checked } })} />A part with no marks counts as 0 (otherwise the result waits: “Incomplete”)</label>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
            <Button loading={busy === 'save'} disabled={!!pErr} onClick={() => save()}>Save</Button>
            {f.status === 'PUBLISHED' ? <Button variant="secondary" loading={busy === 'pub'} onClick={() => save(false)}>Withdraw results</Button>
              : <Button variant="secondary" loading={busy === 'pub'} disabled={!!pErr} onClick={() => save(true)}>Publish to students and parents</Button>}
            <span className="flex-1" />
            {f.id && <Button variant="ghost" onClick={del}><Trash2 className="size-4" />Delete</Button>}
          </div>
        </Card>
        <Card className="h-fit overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
            <h3 className="flex-1 font-semibold text-slate-900">Results <span className="text-xs font-normal text-slate-500">— updates as you change the formula</span></h3>
            <Button size="sm" variant="secondary" disabled={!rows.length} onClick={() => downloadCsv(`${f.name.replace(/[^\w -]+/g, '')} - results.csv`, exportRows())}><Download className="size-4" />Excel / CSV</Button>
            <Button size="sm" variant="secondary" disabled={!rows.length} onClick={print}><Printer className="size-4" />Print</Button>
          </div>
          {pErr ? <p className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{pErr}</p> : !preview ? <PageLoader /> : (
            <div className="overflow-x-auto">
              {preview.stats && <p className="px-4 pt-3 text-xs text-slate-600">Average <b>{preview.stats.average}%</b> · highest {preview.stats.highest}% · lowest {preview.stats.lowest}% · {preview.stats.passed} passed · {preview.stats.failed} not passed{preview.stats.incomplete ? ` · ${preview.stats.incomplete} incomplete` : ''} · grading: {preview.scale.name}</p>}
              <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-3 py-2">Student</th>{f.parts.map((p) => <th key={p.key} className="px-2 py-2 text-center"><span className="font-mono">{p.key}</span></th>)}<th className="px-2 py-2 text-center">Result</th><th className="px-2 py-2">Grade</th><th className="px-2 py-2">#</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{rows.map((r: any) => (
                  <tr key={r.id}><td className="px-3 py-1.5 font-medium">{r.displayName}</td>
                    {f.parts.map((p) => <td key={p.key} className="px-2 py-1.5 text-center tabular-nums text-slate-600">{r.values[p.key] ?? '—'}</td>)}
                    <td className="px-2 py-1.5 text-center font-semibold tabular-nums">{r.percent === null ? '—' : `${r.percent}%`}</td>
                    <td className="px-2 py-1.5"><b>{r.grade ?? '—'}</b>{r.points !== null && r.points !== undefined ? <span className="text-xs text-slate-500"> · {r.points}</span> : ''} <span className={cn('ms-1 rounded-full px-2 py-0.5 text-[11px] font-bold', RES_CLS[r.result])}>{RES_LABEL[r.result]}</span></td>
                    <td className="px-2 py-1.5 tabular-nums text-slate-500">{r.rank ?? '—'}</td></tr>))}
                  {!rows.length && <tr><td colSpan={f.parts.length + 4} className="px-4 py-8 text-center text-slate-500">No students in this class.</td></tr>}</tbody></table>
            </div>)}
        </Card>
      </div>
      {help && <Dialog open onOpenChange={() => setHelp(false)} wide title="Formula help" description="How to write your own formula, with a place to try it."><FormulaHelp names={f.parts.map((p) => p.key)} initialExpr={f.own ? f.expression : ''} /></Dialog>}
    </div>
  );
}
