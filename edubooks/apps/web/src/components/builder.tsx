'use client';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown, ArrowUp, BookOpen, GripVertical, Sparkles, ChevronRight, ExternalLink, FileUp, FolderOpen, GraduationCap, Layers, Lock, Pencil, Plus, Recycle, ShieldAlert, Trash2, UploadCloud,
} from 'lucide-react';
import { fmtDuration, uploadBig } from '@/lib/big-upload';
import { api, fmtBytes, fmtDate, qs } from '@/lib/api';
import { AUDIENCES, COMPONENT_TYPES, RESOURCE_TYPES } from '@/lib/catalog';
import { Badge, Button, Card, Confirm, Dialog, EmptyState, ErrorBox, Field, Input, Select, Spinner, Textarea, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { FirstPagePicker } from '@/components/first-page';
import { DieLineDialog, type DieLine } from '@/components/die-line';
import { IndexMaker } from '@/components/index-maker';

// ---------- types ----------
export type Visible = 'ALL' | 'TEACHER' | 'STUDENT';
export interface Lesson { id: string; number: number; title: string; objectives: string; pageStart: number | null; pageEnd: number | null; unitId: string; visibleTo?: Visible }
export interface Unit { id: string; number: number; title: string; description: string; componentId: string; lessons: Lesson[]; visibleTo?: Visible }
export interface Flipbook { id: string; kind: 'HTML' | 'SWF'; entry: string; fileCount: number; totalBytes: number; originalName: string; skippedFiles: number; createdAt: string }
export interface FlipUnit { id: string; unitTitle: string; groupTitle?: string | null; sort: number; kind: 'HTML' | 'SWF'; fileCount: number; totalBytes: number; originalName: string; createdAt: string }
export interface Component { id: string; type: string; title: string; visibleTo?: Visible; partNumber: number | null; description: string; pageCount: number | null; units: Unit[]; bookFile: { id: string; name: string; size: number } | null; flipbook: Flipbook | null; flipUnits?: FlipUnit[]; indexStatus: string; indexedPages: number; indexError: string | null; contentsSuggestion?: FoundContents | null; displayMode?: 'PDF' | 'FLIP' | 'CARDS' | 'DANGLER'; dieLine?: DieLine | null; flipLayout?: 'COVER' | 'PAIRS' | 'SINGLE'; readingDirection?: 'AUTO' | 'LTR' | 'RTL' | 'TOP'; firstPage?: number }
export interface FoundContents { source: 'AI' | 'HEADINGS'; units: { number: number; title: string; page: number; lessons: { number: number; title: string; page: number; pageEnd?: number }[] }[]; foundAt: string; applied?: boolean; result?: string; running?: boolean; error?: string; step?: string; tocPages?: number[] }
export interface Resource {
  id: string; title: string; resourceType: string; audience: string; componentId: string | null; unitId: string | null; lessonId: string | null;
  createdAt: string; sharedWith: number; asset: { id: string; originalName: string; ext: string; sizeBytes: number; scanStatus: string };
}
export interface EditionTree {
  id: string; label: string; editionYear: number; status: string; notes: string; packageId: string; publishedAt: string | null;
  package: { id: string; title: string; status: string; coverColor: string };
  locked: { structure: boolean; all: boolean }; components: Component[]; resources: Resource[];
}
export type Sel = { kind: 'edition' } | { kind: 'component'; id: string } | { kind: 'unit'; id: string } | { kind: 'lesson'; id: string };

/** Mutation that refreshes the builder data and reports errors as toasts. */
export function useBuilderMutation<V>(fn: (v: V) => Promise<unknown>, ok?: string, after?: (r: any) => void) {
  const qc = useQueryClient(); const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      ['edition', 'package', 'packages', 'stats', 'audit'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      if (ok) toast(ok); after?.(r);
    },
    onError: (e: Error) => toast(e.message, 'err'),
  });
}

export async function openAsset(assetId: string, download = false) {
  const w = window.open('', '_blank');
  try {
    const { url } = await api.get(`/assets/${assetId}/link${download ? '?download=1' : ''}`);
    if (w) { w.opener = null; w.location.href = url; } else location.href = url;
  } catch (e) { w?.close(); throw e; }
}

// ---------- helpers ----------
export function scopeLabel(tree: EditionTree, r: Pick<Resource, 'componentId' | 'unitId' | 'lessonId'>) {
  const c = tree.components.find((x) => x.id === r.componentId);
  if (!c) return 'Whole book';
  const u = c.units.find((x) => x.id === r.unitId);
  if (!u) return c.title;
  const l = u.lessons.find((x) => x.id === r.lessonId);
  return l ? `${c.title} › Unit ${u.number} › Lesson ${l.number}` : `${c.title} › Unit ${u.number}`;
}
const isScope = (r: Resource, s: Sel) =>
  s.kind === 'edition' ? !r.componentId : s.kind === 'component' ? r.componentId === s.id && !r.unitId : s.kind === 'unit' ? r.unitId === s.id && !r.lessonId : r.lessonId === s.id;

// ================= Structure tab =================
const VIS: { v: Visible; label: string; hint: string }[] = [
  { v: 'ALL', label: '👥 Everyone', hint: 'Teachers and students' },
  { v: 'TEACHER', label: '👩‍🏫 Teachers only', hint: 'Hidden from students' },
  { v: 'STUDENT', label: '🎒 Students only', hint: 'Hidden from teachers' },
];
const teacherPart = (type: string) => type === 'TEACHER_GUIDE' || type === 'TEACHER_CARDS';
/** Small label in the structure list for anything not shown to everyone. */
function VisTag({ v }: { v?: Visible }) {
  if (!v || v === 'ALL') return null;
  return <span className={cn('shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold', v === 'TEACHER' ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800')}>{v === 'TEACHER' ? 'Teachers only' : 'Students only'}</span>;
}
/**
 * Who sees a part, unit or lesson. Saved at once. Publisher staff and school admins always see everything.
 * Can be changed on published editions too.
 */
function VisibilityPicker({ kind, id, value, readOnly }: { kind: 'components' | 'units' | 'lessons'; id: string; value?: Visible; readOnly?: boolean }) {
  const m = useBuilderMutation((v: Visible) => api.patch(`/publishing/${kind}/${id}`, { visibleTo: v }), 'Visibility saved');
  const cur = value ?? 'ALL';
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-slate-700">Visible to</p>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Visible to">
        {VIS.map((o) => (
          <button key={o.v} type="button" role="radio" aria-checked={cur === o.v} disabled={readOnly || m.isPending} onClick={() => cur !== o.v && m.mutate(o.v)} title={o.hint}
            className={cn('rounded-full px-3 py-1.5 text-sm font-semibold ring-1 disabled:opacity-60', cur === o.v ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50')}>{o.label}</button>))}
      </div>
      <p className="text-xs text-slate-500">{VIS.find((o) => o.v === cur)!.hint}{kind !== 'components' ? ' — its resources too.' : ' — its pages, flipbook/CD, app and resources too.'} You (the publisher) and school admins always see everything.</p>
    </div>
  );
}

export function StructureTab({ tree }: { tree: EditionTree }) {
  const [sel, setSel] = useState<Sel>({ kind: 'edition' });
  const [open, setOpen] = useState<Record<string, boolean>>(() => Object.fromEntries(tree.components.slice(0, 1).map((c) => [c.id, true])));
  const [addComp, setAddComp] = useState(false);
  const locked = tree.locked.structure;

  const reorder = useBuilderMutation((v: { kind: string; ids: string[] }) => api.post('/publishing/reorder', v));
  const move = (kind: string, list: { id: string }[], i: number, d: -1 | 1) => {
    const ids = list.map((x) => x.id); const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]]; reorder.mutate({ kind, ids });
  };
  const count = (s: Sel) => tree.resources.filter((r) => isScope(r, s)).length;

  const [editRow, setEditRow] = useState<Component | null>(null); const [delRow, setDelRow] = useState<Component | null>(null);
  const delComp = useBuilderMutation((id: string) => api.del(`/publishing/components/${id}`), 'Part removed', () => { setDelRow(null); setSel({ kind: 'edition' }); });
  const Row = ({ s, depth, icon, label, sub, actions, toggle, isOpen, canAct, vis }: { s: Sel; depth: number; icon: React.ReactNode; label: string; sub?: string; actions?: React.ReactNode; toggle?: () => void; isOpen?: boolean; canAct?: boolean; vis?: Visible }) => {
    const active = sel.kind === s.kind && (s.kind === 'edition' || (sel as any).id === (s as any).id);
    const n = count(s);
    return (
      <div className={cn('group flex items-center gap-1 rounded-lg pr-1 text-sm', active ? 'bg-brand-50 text-brand-800' : 'hover:bg-slate-50')} style={{ paddingLeft: depth * 18 }}>
        <button onClick={toggle} className={cn('rounded p-1 text-slate-500', !toggle && 'invisible')} aria-label={isOpen ? 'Collapse' : 'Expand'}>
          <ChevronRight className={cn('size-4 transition-transform', isOpen && 'rotate-90')} />
        </button>
        <button onClick={() => setSel(s)} className="focus-ring flex min-w-0 flex-1 items-center gap-2 rounded py-2 text-left">
          <span className="shrink-0">{icon}</span><span className="truncate font-medium">{label}</span>{sub && <span className="truncate text-xs text-slate-600">{sub}</span>}<VisTag v={vis} />
          {n > 0 && <Badge className="ml-auto">{n}</Badge>}
        </button>
        {(canAct ?? !locked) && <div className="flex opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">{actions}</div>}
      </div>
    );
  };
  const MoveBtns = ({ kind, list, i }: { kind: string; list: { id: string }[]; i: number }) => (
    <>
      <button className="rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30" disabled={i === 0} onClick={() => move(kind, list, i, -1)} aria-label="Move up"><ArrowUp className="size-3.5" /></button>
      <button className="rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30" disabled={i === list.length - 1} onClick={() => move(kind, list, i, 1)} aria-label="Move down"><ArrowDown className="size-3.5" /></button>
    </>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(280px,380px)_1fr]">
      <Card className="h-fit p-3">
        <div className="mb-2 flex items-center justify-between px-2"><span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Book structure</span>
          {!tree.locked.all && <Button size="sm" variant="ghost" onClick={() => setAddComp(true)}><Plus className="size-4" />Add part</Button>}</div>
        <Row s={{ kind: 'edition' }} depth={0} icon={<BookOpen className="size-4 text-slate-500" />} label="Whole book" sub={tree.label} />
        {tree.components.map((c, ci) => (
          <div key={c.id}>
            <Row s={{ kind: 'component', id: c.id }} depth={0} isOpen={open[c.id]} toggle={() => setOpen({ ...open, [c.id]: !open[c.id] })}
              icon={<Layers className="size-4 text-brand-500" />} label={c.title} sub={COMPONENT_TYPES[c.type]} vis={c.visibleTo} canAct={!tree.locked.all}
              actions={<><MoveBtns kind="component" list={tree.components} i={ci} />
                <button className="rounded p-1 text-slate-500 hover:bg-white" onClick={() => setEditRow(c)} aria-label={`Edit ${c.title}`}><Pencil className="size-3.5" /></button>
                <button className="rounded p-1 text-red-500 hover:bg-white" onClick={() => setDelRow(c)} aria-label={`Remove ${c.title}`}><Trash2 className="size-3.5" /></button></>} />
            {open[c.id] && c.units.map((u, ui) => (
              <div key={u.id}>
                <Row s={{ kind: 'unit', id: u.id }} depth={1} isOpen={open[u.id] !== false} toggle={() => setOpen({ ...open, [u.id]: open[u.id] === false })}
                  icon={<FolderOpen className="size-4 text-amber-500" />} label={`Unit ${u.number}`} sub={u.title} vis={u.visibleTo} actions={<MoveBtns kind="unit" list={c.units} i={ui} />} />
                {open[u.id] !== false && u.lessons.map((l, li) => (
                  <Row key={l.id} s={{ kind: 'lesson', id: l.id }} depth={2} icon={<GraduationCap className="size-4 text-emerald-500" />}
                    label={`Lesson ${l.number}`} sub={l.title} vis={l.visibleTo} actions={<MoveBtns kind="lesson" list={u.lessons} i={li} />} />
                ))}
              </div>
            ))}
            {open[c.id] && c.units.length === 0 && <p className="py-1 pl-12 text-xs text-slate-600">No units yet</p>}
          </div>
        ))}
        {tree.components.length === 0 && <p className="p-4 text-center text-sm text-slate-500">Add the first part, e.g. “Student Book Part 1”.</p>}
        {!tree.locked.all && tree.components.length > 0 && <p className="px-2 pt-2 text-xs text-slate-500">Hover a part to rename, move or remove it. Use “Add part” for anything you left out.</p>}
      </Card>
      <NodePanel tree={tree} sel={sel} setSel={setSel} onExpand={(id) => setOpen((o) => ({ ...o, [id]: true }))} />
      {addComp && <ComponentDialog editionId={tree.id} onClose={() => setAddComp(false)} />}
      {editRow && <ComponentDialog editionId={tree.id} comp={editRow} locked={locked} onClose={() => setEditRow(null)} />}
      {delRow && <RemovePartDialog comp={delRow} published={tree.status !== 'DRAFT'} loading={delComp.isPending} onCancel={() => setDelRow(null)} onConfirm={() => delComp.mutate(delRow.id)} />}
    </div>
  );
}

function RemovePartDialog({ comp, published, loading, onCancel, onConfirm }: { comp: Component; published: boolean; loading: boolean; onCancel: () => void; onConfirm: () => void }) {
  const lessons = comp.units.reduce((n, u) => n + u.lessons.length, 0);
  return (
    <Dialog open onOpenChange={onCancel} title={`Remove “${comp.title}”?`} description="The part disappears from this edition for publisher, teachers and students.">
      <div className="space-y-3 text-sm text-slate-700">
        {(comp.units.length > 0 || lessons > 0) && <p>It has <b>{comp.units.length} units</b> and <b>{lessons} lessons</b>; these and the files linked to them go too.</p>}
        {published && <p className="rounded-lg bg-amber-50 p-3 text-amber-900">This edition is published. Students lose their reading place and bookmarks in this part. Licences for the edition stay valid.</p>}
        <p>You can add the part again later with “Add part”, but its contents would need uploading again.</p>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onCancel}>Keep it</Button>
          <Button variant="danger" loading={loading} onClick={onConfirm}><Trash2 className="size-4" />Remove part</Button></div>
      </div>
    </Dialog>
  );
}

function ComponentDialog({ editionId, comp, onClose, locked }: { editionId: string; comp?: Component; onClose: () => void; locked?: boolean }) {
  const [f, setF] = useState({ type: comp?.type ?? 'STUDENT_BOOK', title: comp?.title ?? '', partNumber: comp?.partNumber ?? '', description: comp?.description ?? '', pageCount: comp?.pageCount ?? '', visibleTo: (comp?.visibleTo ?? 'ALL') as Visible });
  const m = useBuilderMutation(() => {
    const body = { ...f, partNumber: f.partNumber === '' ? null : Number(f.partNumber), pageCount: f.pageCount === '' ? null : Number(f.pageCount) };
    if (locked) delete (body as any).pageCount;
    return comp ? api.patch(`/publishing/components/${comp.id}`, body) : api.post(`/publishing/editions/${editionId}/components`, body);
  }, comp ? 'Part updated' : 'Part added', onClose);
  return (
    <Dialog open onOpenChange={onClose} title={comp ? 'Edit part' : 'Add part'} description="Parts are the items in the package: student book parts, homework book, cards, danglers, CD, mobile app…">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(undefined); }}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value, ...(comp ? {} : { visibleTo: teacherPart(e.target.value) ? 'TEACHER' : 'ALL' }) })}>{Object.entries(COMPONENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Part number" hint="Optional"><Input type="number" min={1} max={20} value={f.partNumber} onChange={(e) => setF({ ...f, partNumber: e.target.value })} /></Field>
        </div>
        <Field label="Title"><Input required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Student Book Part 1" autoFocus /></Field>
        <Field label="Pages" hint="Optional — used by the digital reader"><Input disabled={locked} type="number" min={1} value={f.pageCount} onChange={(e) => setF({ ...f, pageCount: e.target.value })} /></Field>
        <Field label="Description"><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Visible to" hint="Publisher and school admins always see everything"><Select value={f.visibleTo} onChange={(e) => setF({ ...f, visibleTo: e.target.value as Visible })}>
          {VIS.map((o) => <option key={o.v} value={o.v}>{o.label.replace(/^\S+ /, '')} — {o.hint.toLowerCase()}</option>)}</Select></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending}>Save</Button></div>
      </form>
    </Dialog>
  );
}

function NodePanel({ tree, sel, setSel, onExpand }: { tree: EditionTree; sel: Sel; setSel: (s: Sel) => void; onExpand: (id: string) => void }) {
  const locked = tree.locked.structure; const readOnly = tree.locked.all;
  const [upload, setUpload] = useState(false); const [editComp, setEditComp] = useState(false); const [confirmDel, setConfirmDel] = useState(false);
  const comp = sel.kind === 'component' ? tree.components.find((c) => c.id === sel.id) : undefined;
  const unit = sel.kind === 'unit' ? tree.components.flatMap((c) => c.units).find((u) => u.id === sel.id) : undefined;
  const lesson = sel.kind === 'lesson' ? tree.components.flatMap((c) => c.units.flatMap((u) => u.lessons)).find((l) => l.id === sel.id) : undefined;
  const resources = tree.resources.filter((r) => isScope(r, sel));

  const [unitTitle, setUnitTitle] = useState(''); const [lessonTitle, setLessonTitle] = useState('');
  const addUnit = useBuilderMutation((t: string) => api.post(`/publishing/components/${comp!.id}/units`, { title: t }), 'Unit added', () => { setUnitTitle(''); onExpand(comp!.id); });
  const addLesson = useBuilderMutation((t: string) => api.post(`/publishing/units/${unit!.id}/lessons`, { title: t }), 'Lesson added', () => setLessonTitle(''));
  const delNode = useBuilderMutation(() => api.del(`/publishing/${sel.kind === 'component' ? 'components' : sel.kind === 'unit' ? 'units' : 'lessons'}/${(sel as any).id}`),
    'Removed', () => { setConfirmDel(false); setSel({ kind: 'edition' }); });

  const stale = (sel.kind === 'component' && !comp) || (sel.kind === 'unit' && !unit) || (sel.kind === 'lesson' && !lesson);
  if (stale) { setTimeout(() => setSel({ kind: 'edition' })); return null; }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        {sel.kind === 'edition' && (
          <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Whole book</p>
            <h3 className="mt-1 text-lg font-semibold">{tree.package.title} — {tree.label}</h3>
            <p className="mt-1 text-sm text-slate-500">Resources here apply to the whole edition (e.g. a teacher guide PDF or the complete flashcard set). Select a part, unit or lesson on the left to attach resources more precisely.</p></div>
        )}
        {comp && (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{COMPONENT_TYPES[comp.type]}{comp.partNumber ? ` · Part ${comp.partNumber}` : ''}</p>
                <h3 className="mt-1 text-lg font-semibold">{comp.title}</h3>
                <p className="text-sm text-slate-500">{comp.units.length} units · {comp.units.reduce((n, u) => n + u.lessons.length, 0)} lessons{comp.pageCount ? ` · ${comp.pageCount} pages` : ''}</p></div>
              {!readOnly && <div className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => setEditComp(true)}><Pencil className="size-3.5" />Edit</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDel(true)} aria-label="Remove part"><Trash2 className="size-4 text-red-500" /></Button></div>}
            </div>
            <VisibilityPicker key={comp.id} kind="components" id={comp.id} value={comp.visibleTo} readOnly={readOnly} />
            {comp.type === 'MOBILE_APP' ? <MobileAppRow comp={comp} readOnly={readOnly} />
              : <>{comp.type !== 'CD' && <BookPdf comp={comp} editionId={tree.id} editionStatus={tree.status} readOnly={readOnly} />}
                <FlipbookRow comp={comp} editionStatus={tree.status} readOnly={readOnly} />
                {!comp.bookFile && comp.flipbook?.kind === 'HTML' && <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3"><AiIndexStatus comp={comp} flip /></div>}
                <FlipUnits comp={comp} editionStatus={tree.status} readOnly={readOnly} /></>}
            {!locked && !['MOBILE_APP', 'CD'].includes(comp.type) && (
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (unitTitle.trim()) addUnit.mutate(unitTitle.trim()); }}>
                <Input value={unitTitle} onChange={(e) => setUnitTitle(e.target.value)} placeholder={`New unit title, e.g. “Letters A–E”`} aria-label="New unit title" />
                <Button loading={addUnit.isPending} disabled={!unitTitle.trim()}><Plus className="size-4" />Add unit</Button>
              </form>
            )}
          </div>
        )}
        {unit && <UnitEditor key={unit.id} unit={unit} locked={locked} readOnly={readOnly} onDelete={() => setConfirmDel(true)}>
          {!locked && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (lessonTitle.trim()) addLesson.mutate(lessonTitle.trim()); }}>
              <Input value={lessonTitle} onChange={(e) => setLessonTitle(e.target.value)} placeholder="New lesson title, e.g. “Letter B”" aria-label="New lesson title" />
              <Button loading={addLesson.isPending} disabled={!lessonTitle.trim()}><Plus className="size-4" />Add lesson</Button>
            </form>
          )}
        </UnitEditor>}
        {lesson && <LessonEditor key={lesson.id} lesson={lesson} locked={locked} readOnly={readOnly} onDelete={() => setConfirmDel(true)} />}
      </Card>

      <Card>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h4 className="font-semibold text-slate-900">Resources here <span className="text-sm font-normal text-slate-500">({resources.length})</span></h4>
          {!readOnly && <Button size="sm" onClick={() => setUpload(true)}><FileUp className="size-4" />Upload</Button>}
        </div>
        <ResourceList tree={tree} items={resources} showScope={false} />
      </Card>
      {upload && <UploadDialog tree={tree} initial={sel} onClose={() => setUpload(false)} />}
      {editComp && comp && <ComponentDialog editionId={tree.id} comp={comp} locked={locked} onClose={() => setEditComp(false)} />}
      <Confirm open={confirmDel} onOpenChange={setConfirmDel} danger confirmLabel="Remove" loading={delNode.isPending} onConfirm={() => delNode.mutate(undefined)}
        title="Remove this item?" body={<p>Everything inside it (units, lessons) and the resource links attached to it are removed from this draft edition. Uploaded files stay available for other editions.</p>} />
    </div>
  );
}

/** The digital pages of a book part, shown in the reader. Replaceable while the edition is a draft. */
function BookPdf({ comp, editionId, editionStatus, readOnly }: { comp: Component; editionId: string; editionStatus: string; readOnly: boolean }) {
  const qc = useQueryClient(); const toast = useToast(); const input = useRef<HTMLInputElement>(null);
  const [pct, setPct] = useState<number | null>(null);
  const remove = useBuilderMutation(() => api.del(`/publishing/components/${comp.id}/book-pdf`), 'Book PDF removed');
  // replacing the PDF of a published edition is fine: only the pages change, the elements on them stay
  const canUpload = !readOnly && editionStatus !== 'ARCHIVED';
  // after choosing the PDF: show it as a flipbook (page turn, with videos and elements) or as simple PDF pages?
  const [asking, setAsking] = useState<File | null>(null); const [indexing, setIndexing] = useState(false);
  // which PDF page is page 1 of the printed book (asked after every upload; can be changed later)
  const [firstAsk, setFirstAsk] = useState<null | 'upload' | 'edit'>(null);
  // the second, simple step for a flipbook: reading direction, page shape and cover
  const [flipQs, setFlipQs] = useState<{ dir: 'LTR' | 'RTL' | 'TOP'; shape: 'PORTRAIT' | 'LANDSCAPE'; cover: boolean } | null>(null);
  const [dieQ, setDieQ] = useState(false); const [dieOpen, setDieOpen] = useState<null | 'upload' | 'edit'>(null);
  useEffect(() => { if (!asking) { setFlipQs(null); setDieQ(false); } }, [asking]);
  const setDir = useBuilderMutation((d: 'AUTO' | 'LTR' | 'RTL' | 'TOP') => api.patch(`/publishing/components/${comp.id}`, { readingDirection: d }), 'Reading direction saved');
  const setMode = useBuilderMutation((m: 'PDF' | 'FLIP' | 'CARDS' | 'DANGLER') => api.patch(`/publishing/components/${comp.id}`, { displayMode: m }), undefined);
  const setLayout = useBuilderMutation((l: 'COVER' | 'PAIRS' | 'SINGLE') => api.patch(`/publishing/components/${comp.id}`, { flipLayout: l }), 'Page layout saved');
  const upload = async (file?: File, mode?: 'PDF' | 'FLIP' | 'CARDS' | 'DANGLER', q?: { dir: 'LTR' | 'RTL' | 'TOP'; shape: 'PORTRAIT' | 'LANDSCAPE'; cover: boolean } | null, die?: boolean) => {
    if (!file) return;
    setAsking(null); setPct(0);
    const extra = mode === 'FLIP' && q ? { readingDirection: q.dir, flipLayout: q.shape === 'LANDSCAPE' ? 'SINGLE' : q.cover ? 'COVER' : 'PAIRS' } : {};
    if (mode && (mode !== comp.displayMode || Object.keys(extra).length)) await api.patch(`/publishing/components/${comp.id}`, { displayMode: mode, ...extra }).catch(() => undefined);
    try {
      // sent in pieces: big books do not time out, and an interrupted upload continues where it stopped
      const uploadId = await uploadBig(file, (p) => setPct(Math.min(99, p.pct)));
      const r = await api.post<any>(`/publishing/components/${comp.id}/book-pdf-from-upload`, { uploadId });
      toast(`Book PDF attached${mode === 'FLIP' ? ' as a flipbook' : mode === 'CARDS' ? ' as cards' : mode === 'DANGLER' ? ' as danglers' : ''}${r.pages ? ` — ${r.pages} pages` : ''}${r.compressing && !r.reused ? '. It is being made smaller on the server — readers will get the light version in a few minutes.' : ''}`);
      if (r.replaced && r.elementsKept) toast(`The ${r.elementsKept} element${r.elementsKept === 1 ? '' : 's'} on the pages (videos, links, games…) stayed where they were${r.elementsBeyond ? ` — ${r.elementsBeyond} of them are on pages after the new last page and come back if those pages are added again` : ''}.`);
      ['edition', 'package', 'stats'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      if (die) setDieOpen('upload'); else if (mode !== 'DANGLER') setFirstAsk('upload');
    } catch (e: any) { toast(e.message, 'err'); } finally { setPct(null); }
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-sm">
      <BookOpen className="size-5 text-slate-500" />
      <div className="min-w-[16rem] flex-1">{comp.bookFile ? <><b>Digital pages:</b> <span className="text-slate-600">{comp.bookFile.name} · {fmtBytes(comp.bookFile.size)}{comp.pageCount ? ` · ${comp.pageCount} pages` : ''}</span></>
        : <span className="text-slate-500">No digital pages yet — upload the PDF of this part for the digital reader.</span>}</div>
      {pct !== null && <span className="text-xs text-slate-600">{pct}%</span>}
      {comp.bookFile && <a href={`/read/${editionId}?component=${comp.id}`} title="Open in the reader, press ✏️ Hotspots and drag on a page to add a video, audio, picture, link, game or note" className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm font-medium text-brand-700 hover:bg-brand-50">✏️ Add videos & elements</a>}
      {comp.bookFile && <Button size="sm" variant="ghost" onClick={() => setIndexing(true)}>📑 Make the index</Button>}
      {comp.bookFile && <a href={`/read/${editionId}?component=${comp.id}&preview=student`} title="See the book exactly as a student sees it" className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm font-medium text-brand-700 hover:bg-brand-50">👁 Preview as student</a>}
      {indexing && <IndexMaker componentId={comp.id} title={comp.title} onClose={() => setIndexing(false)} />}
      {comp.bookFile && <Button size="sm" variant="ghost" onClick={() => openAsset(comp.bookFile!.id).catch((e) => toast(e.message, 'err'))}><ExternalLink className="size-4" />Open</Button>}
      {canUpload && <><input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setAsking(f); }} />
        <Button size="sm" variant="secondary" loading={pct !== null} onClick={() => input.current?.click()}><UploadCloud className="size-4" />{comp.bookFile ? 'Replace PDF' : 'Upload PDF'}</Button></>}
      {comp.bookFile && editionStatus === 'DRAFT' && !readOnly && <Button size="sm" variant="ghost" onClick={() => remove.mutate(undefined)} aria-label="Remove book PDF"><Trash2 className="size-4 text-red-500" /></Button>}
      {comp.bookFile && (
        <div className="flex w-full flex-wrap items-center gap-2 border-t border-slate-200 pt-2 text-xs">
          <span className="font-medium text-slate-700">Readers see it as:</span>
          <div role="radiogroup" aria-label="Readers see it as" className="flex rounded-lg bg-white p-0.5 ring-1 ring-slate-200">
            {([['FLIP', '📖 Flipbook'], ['CARDS', '🃏 Cards'], ['DANGLER', '🎐 Dangler'], ['PDF', '📄 PDF pages']] as const).map(([m, l]) => (
              <button key={m} type="button" role="radio" aria-checked={(comp.displayMode ?? 'PDF') === m} disabled={readOnly || setMode.isPending} onClick={() => setMode.mutate(m)}
                className={cn('rounded-md px-2.5 py-1 font-medium', (comp.displayMode ?? 'PDF') === m ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-50')}>{l}</button>))}
          </div>
          {(comp.displayMode === 'DANGLER' || comp.displayMode === 'CARDS') && !readOnly && <button type="button" onClick={() => setDieOpen('edit')}
            className={cn('rounded-lg px-2.5 py-1 font-medium ring-1', comp.dieLine ? 'bg-fuchsia-50 text-fuchsia-800 ring-fuchsia-200' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50')}>✂️ Die line{comp.dieLine ? ' ✓' : ''}</button>}
          <span className="text-slate-500">{comp.displayMode === 'FLIP' ? 'Pages turn like a real book. Add videos, audio, pictures, links and games with “Add videos & elements”.' : comp.displayMode === 'CARDS' ? 'Every page is a card: card stack, slideshow with effects, collage, 3D carousel, hide & guess, spotlight and a memory game. Teachers switch the look in the reader.' : comp.displayMode === 'DANGLER' ? 'Every page hangs on a string and swings in the air like a real dangler — it twists slowly to show its back, and readers tap it to give it a push. Only the dangler look is shown.' : 'Plain pages with zoom.'}</span>
          {comp.displayMode === 'FLIP' && <div className="flex w-full flex-wrap items-center gap-2">
            <span className="font-medium text-slate-700">Page layout:</span>
            <div role="radiogroup" aria-label="Page layout" className="flex flex-wrap rounded-lg bg-white p-0.5 ring-1 ring-slate-200">
              {([['COVER', '📕 Cover first (1 | 2–3 | 4–5)'], ['PAIRS', '📖 Pairs (1–2 | 3–4)'], ['SINGLE', '📄 One page at a time']] as const).map(([l, t]) => (
                <button key={l} type="button" role="radio" aria-checked={(comp.flipLayout ?? 'COVER') === l} disabled={readOnly || setLayout.isPending} onClick={() => setLayout.mutate(l)}
                  className={cn('rounded-md px-2.5 py-1 font-medium', (comp.flipLayout ?? 'COVER') === l ? 'bg-violet-600 text-white' : 'text-slate-700 hover:bg-slate-50')}>{t}</button>))}
            </div>
            <span className="text-slate-500">Choose so left-hand pages (inner margin on the right) sit on the left. Landscape pages are always shown alone, full width.</span>
            <span className="w-full" />
            <span className="font-medium text-slate-700">Reading direction:</span>
            <div role="radiogroup" aria-label="Reading direction" className="flex flex-wrap rounded-lg bg-white p-0.5 ring-1 ring-slate-200">
              {([['AUTO', '🔤 Automatic'], ['LTR', '➡️ Left to right'], ['RTL', '⬅️ Right to left (Arabic, Urdu)'], ['TOP', '⬆️ Top flip (like a calendar)']] as const).map(([d, t]) => (
                <button key={d} type="button" role="radio" aria-checked={(comp.readingDirection ?? 'AUTO') === d} disabled={readOnly || setDir.isPending} onClick={() => setDir.mutate(d)}
                  className={cn('rounded-md px-2.5 py-1 font-medium', (comp.readingDirection ?? 'AUTO') === d ? 'bg-violet-600 text-white' : 'text-slate-700 hover:bg-slate-50')}>{t}</button>))}
            </div>
          </div>}
        </div>)}
      {comp.bookFile && (
        <div className="flex w-full flex-wrap items-center gap-2 border-t border-slate-200 pt-2 text-xs">
          <span className="font-medium text-slate-700">🔢 Page numbers:</span>
          <span className="text-slate-600">{(comp.firstPage ?? 1) > 1 ? <>book page 1 is <b>PDF page {comp.firstPage}</b> · the {(comp.firstPage ?? 1) - 1} page{comp.firstPage === 2 ? '' : 's'} before it show as <b>Intro</b></> : 'start at the first page of the PDF'}</span>
          {!readOnly && <Button size="sm" variant="ghost" onClick={() => setFirstAsk('edit')}>Choose page 1…</Button>}
        </div>)}
      {dieOpen && <DieLineDialog componentId={comp.id} value={comp.dieLine} afterUpload={dieOpen === 'upload'} onClose={() => setDieOpen(null)} />}
      {firstAsk && <FirstPagePicker componentId={comp.id} value={comp.firstPage ?? 1} pages={comp.pageCount} afterUpload={firstAsk === 'upload'} onClose={() => setFirstAsk(null)} />}
      {comp.bookFile && <AiIndexStatus comp={comp} />}
      <Dialog open={!!asking} onOpenChange={(o) => !o && setAsking(null)} title="How should readers see this book?" description={asking ? `${asking.name} · ${fmtBytes(asking.size)}` : ''}>
        <div className={cn('grid gap-3', flipQs || dieQ ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4')}>
          <button type="button" onClick={() => setFlipQs({ dir: 'LTR', shape: 'PORTRAIT', cover: true })} className={cn('rounded-xl border-2 border-brand-200 bg-brand-50 p-4 text-left hover:border-brand-500', (flipQs || dieQ) && 'hidden')}>
            <div className="text-3xl">📖</div><div className="mt-1 font-bold text-slate-900">Make a flipbook</div>
            <p className="mt-1 text-sm text-slate-600">Pages turn like a real book (two pages side by side, swipe on phones). Add your own videos, audio, pictures, links and games on the pages.</p></button>
          <button type="button" onClick={() => upload(asking!, 'PDF')} className={cn('rounded-xl border-2 border-slate-200 bg-white p-4 text-left hover:border-slate-400', (flipQs || dieQ) && 'hidden')}>
            <div className="text-3xl">📄</div><div className="mt-1 font-bold text-slate-900">Keep as a simple PDF</div>
            <p className="mt-1 text-sm text-slate-600">One page at a time with zoom. You can still add elements, and switch to a flipbook later.</p></button>
          <button type="button" onClick={() => upload(asking!, 'CARDS')} className={cn('rounded-xl border-2 p-4 text-left', CARD_TYPES.has(comp.type) ? 'border-amber-300 bg-amber-50 hover:border-amber-500' : 'border-slate-200 bg-white hover:border-slate-400', (flipQs || dieQ) && 'hidden')}>
            <div className="text-3xl">🃏</div><div className="mt-1 font-bold text-slate-900">Show as cards{CARD_TYPES.has(comp.type) && <span className="ml-1 rounded-full bg-amber-200 px-2 py-0.5 text-xs text-amber-900">best for {comp.title}</span>}</div>
            <p className="mt-1 text-sm text-slate-600">Every page is a card: card stack, slideshow with effects, collage, 3D carousel, hide & guess, spotlight and memory game.</p></button>
          <button type="button" onClick={() => setDieQ(true)} className={cn('rounded-xl border-2 border-sky-200 bg-sky-50 p-4 text-left hover:border-sky-500', (flipQs || dieQ) && 'hidden')}>
            <div className="text-3xl">🎐</div><div className="mt-1 font-bold text-slate-900">Show as a dangler</div>
            <p className="mt-1 text-sm text-slate-600">Every page hangs on a string and swings in the air like a real dangler. It twists to show its back; tap it to give it a push.</p></button>
          {dieQ && <>
            <p className="font-semibold text-slate-800 sm:col-span-2">✂️ Do you have the die line (the cutting outline) of these danglers?</p>
            <button type="button" onClick={() => upload(asking!, 'DANGLER', null, true)} className="rounded-xl border-2 border-fuchsia-200 bg-fuchsia-50 p-4 text-left hover:border-fuchsia-500">
              <div className="text-3xl">✂️</div><div className="mt-1 font-bold text-slate-900">Yes — I’ll add the die line</div>
              <p className="mt-1 text-sm text-slate-600">Upload the die line file (PDF, SVG, PNG or JPG) next, drag it onto the shape and every dangler is cut exactly on that line.</p></button>
            <button type="button" onClick={() => upload(asking!, 'DANGLER')} className="rounded-xl border-2 border-slate-200 bg-white p-4 text-left hover:border-slate-400">
              <div className="text-3xl">🎐</div><div className="mt-1 font-bold text-slate-900">No die line</div>
              <p className="mt-1 text-sm text-slate-600">The shape is taken from the page itself (the white paper around it is cut away). You can add a die line later.</p></button>
            <button type="button" onClick={() => setDieQ(false)} className="justify-self-start text-sm text-slate-500 underline sm:col-span-2">← Back</button>
          </>}
          {flipQs && (
            <div className="space-y-4 sm:col-span-2">
              {([
                ['How is the book read?', 'dir', [['LTR', '➡️ Left to right', 'English, French…'], ['RTL', '⬅️ Right to left', 'Arabic, Urdu'], ['TOP', '⬆️ Top flip', 'Pages turn upwards, like a calendar']]],
                ['Page shape', 'shape', [['PORTRAIT', '📕 Portrait', 'tall pages'], ['LANDSCAPE', '📒 Landscape', 'wide pages, shown one at a time']]],
              ] as const).map(([q, key, opts]) => (
                <div key={key}><p className="mb-1.5 font-semibold text-slate-800">{q}</p>
                  <div className={cn('grid gap-2', opts.length > 2 ? 'grid-cols-3' : 'grid-cols-2')}>{opts.map(([v, l, d]) => (
                    <button key={v} type="button" onClick={() => setFlipQs({ ...flipQs, [key]: v } as any)}
                      className={cn('rounded-xl border-2 p-3 text-left', (flipQs as any)[key] === v ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:border-slate-400')}>
                      <div className="font-bold text-slate-900">{l}</div><div className="text-xs text-slate-500">{d}</div></button>))}</div></div>))}
              {flipQs.shape === 'PORTRAIT' && flipQs.dir !== 'TOP' && <div><p className="mb-1.5 font-semibold text-slate-800">First page</p>
                <div className="grid grid-cols-2 gap-2">{([[true, '📘 Cover alone', 'page 1 alone, then 2–3, 4–5…'], [false, '📖 Pages in pairs', '1–2, 3–4… (no cover page)']] as const).map(([v, l, d]) => (
                  <button key={String(v)} type="button" onClick={() => setFlipQs({ ...flipQs, cover: v })}
                    className={cn('rounded-xl border-2 p-3 text-left', flipQs.cover === v ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:border-slate-400')}>
                    <div className="font-bold text-slate-900">{l}</div><div className="text-xs text-slate-500">{d}</div></button>))}</div></div>}
              <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setFlipQs(null)}>Back</Button><Button onClick={() => upload(asking!, 'FLIP', flipQs)}>📖 Make the flipbook</Button></div>
            </div>)}
        </div>
      </Dialog>
    </div>
  );
}

const CARD_TYPES = new Set(['FLASHCARDS', 'DANGLERS', 'TEACHER_CARDS', 'POSTERS']);

/**
 * A whole CD package (a zip with a home / menu SWF and the SWFs it opens): which SWF it opens on.
 * Clicking in the home SWF opens the other SWFs of the package; a 🏠 button brings readers back.
 */
function StartPicker({ fid, readOnly }: { fid: string; readOnly: boolean }) {
  const qc = useQueryClient(); const toast = useToast(); const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['startFiles', fid], queryFn: () => api.get<{ entry: string; swfs: string[]; total: number }>(`/publishing/flipbooks/${fid}/start-files`), enabled: open });
  const save = async (file: string) => {
    try { await api.patch(`/publishing/flipbooks/${fid}/start`, { file }); toast(`The CD now opens on ${file}`); ['startFiles', 'edition', 'package'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); }
    catch (e: any) { toast(e.message, 'err'); }
  };
  if (!open) return <span className="block text-xs text-slate-600">💿 CD package — clicking on its home page opens the other files. {!readOnly && <button type="button" onClick={() => setOpen(true)} className="font-semibold text-violet-700 underline">Choose the home page</button>}</span>;
  return (
    <label className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-700">💿 Opens on
      {!q.data ? <Spinner className="size-4" /> : (
        <select value={q.data.entry} onChange={(e) => save(e.target.value)} className="max-w-[22rem] rounded-md border border-slate-300 bg-white px-2 py-1 text-xs">
          {!q.data.swfs.includes(q.data.entry) && <option value={q.data.entry}>{q.data.entry}</option>}
          {q.data.swfs.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>)}
      <span className="text-slate-500">— the home / menu file; its buttons open the others.</span>
    </label>
  );
}

/** Flipbook of the part: an HTML flipbook (zip whose main page is index.html) or a Flash flipbook (.swf, played with Ruffle). */
function FlipbookRow({ comp, editionStatus, readOnly }: { comp: Component; editionStatus: string; readOnly: boolean }) {
  const qc = useQueryClient(); const toast = useToast(); const input = useRef<HTMLInputElement>(null);
  const [pct, setPct] = useState<number | null>(null); const [unpacking, setUnpacking] = useState(false);
  const f = comp.flipbook;
  const refresh = () => ['edition', 'package'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const remove = useBuilderMutation(() => api.del(`/publishing/components/${comp.id}/flipbook`), 'Flipbook removed');
  const upload = async (file?: File) => {
    if (!file) return;
    const fd = new FormData(); fd.append('file', file); setPct(0);
    try {
      const r = await api.upload<any>(`/publishing/components/${comp.id}/flipbook`, fd, (p) => { setPct(p); if (p === 100) setUnpacking(true); });
      toast(`${r.kind === 'SWF' ? 'Flash' : 'HTML'} flipbook ready: ${r.fileCount} files${r.skippedFiles ? ` (${r.skippedFiles} not allowed and left out)` : ''}`);
      refresh();
    } catch (e: any) { toast(e.message, 'err'); } finally { setPct(null); setUnpacking(false); }
  };
  const preview = async () => {
    const w = window.open('', '_blank');
    try { const { url } = await api.get<any>(`/reader/components/${comp.id}/flipbook`); if (w) w.location.href = url; }
    catch (e: any) { w?.close(); toast(e.message, 'err'); }
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-violet-300 bg-violet-50/60 p-3 text-sm">
      <span className="text-xl" aria-hidden>📖</span>
      <div className="min-w-[16rem] flex-1 break-words">
        {f ? <><b>Flipbook ({f.kind === 'SWF' ? 'Flash' : 'HTML'}):</b> <span className="text-slate-700">{f.originalName} · {f.fileCount} files · {fmtBytes(f.totalBytes)} · opens <code className="text-xs">{f.entry}</code></span>
          {f.kind === 'SWF' && f.fileCount > 1 && <StartPicker fid={f.id} readOnly={readOnly || editionStatus === 'ARCHIVED'} />}
          {f.skippedFiles > 0 && <span className="block text-xs text-amber-800">{f.skippedFiles} file(s) of a type that is not allowed were left out.</span>}</>
          : comp.type === 'CD' ? <span className="text-slate-700">No CD content yet. Upload the CD’s Flash file (<b>.swf</b>), or the <b>whole CD folder as a .zip</b>: it opens on the CD’s home / menu page, its buttons open the other files just like on the CD, and <b>every file also gets a button under the player</b> (🏠 Home, A, B, C … End). It plays in the browser — no Flash Player needed.</span>
          : <span className="text-slate-700">No flipbook yet. Upload the flipbook as a <b>.zip</b> (its main page must be <b>index.html</b>) or a Flash <b>.swf</b>.</span>}
        {unpacking && <span className="block text-xs text-slate-700">Unpacking and checking the files…</span>}
      </div>
      {pct !== null && !unpacking && <span className="text-xs text-slate-700">{pct}%</span>}
      {f && <Button size="sm" variant="ghost" onClick={preview}><ExternalLink className="size-4" />Preview</Button>}
      {!readOnly && editionStatus !== 'ARCHIVED' && <><input ref={input} type="file" accept=".zip,application/zip,.swf,application/x-shockwave-flash" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
        <Button size="sm" variant="secondary" loading={pct !== null} onClick={() => input.current?.click()}><UploadCloud className="size-4" />{f ? 'Replace flipbook' : 'Upload flipbook'}</Button></>}
      {f && !readOnly && editionStatus !== 'ARCHIVED' && <Button size="sm" variant="ghost" onClick={() => remove.mutate(undefined)} aria-label="Remove flipbook"><Trash2 className="size-4 text-red-500" /></Button>}
    </div>
  );
}

/**
 * The unit and lesson of an uploaded CD file, from its folder or its name:
 * “U1/2.swf” or “Unit 1/2.swf” → Unit 1 · Lesson 2; “U1-2.swf”, “U1 L2.swf”, “Unit1_Lesson2.swf” → Unit 1 · Lesson 2; “ABC.swf” → no unit · ABC.
 */
export function guessCdUnit(name: string, relPath = ''): { group: string; title: string } {
  const clean = (x: string) => x.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const base = clean(name.replace(/\.(swf|zip)$/i, ''));
  const lessonOf = (x: string) => { const r = clean(x.replace(/^[\s.\-]+/, '')); const m = r.match(/^(?:l|lesson|les|ch|chapter)?\s*[.\-]?\s*(\d+)$/i); return m ? `Lesson ${Number(m[1])}` : r; };
  const unitRe = /^(?:u|unit)\s*[.\-]?\s*(\d+)(?:\s*[.\-:]\s*|\s+|(?=[a-z]))?(.*)$/i;
  const parts = relPath.split('/').filter(Boolean);
  const folder = parts.length >= 3 ? clean(parts[parts.length - 2]) : '';
  if (folder) {
    const fm = folder.match(/^(?:u|unit)\s*[.\-]?\s*(\d+)$/i);
    const m = base.match(unitRe);
    return { group: fm ? `Unit ${Number(fm[1])}` : folder, title: (m && m[2] ? lessonOf(m[2]) : lessonOf(base)) || base };
  }
  const m = base.match(unitRe);
  if (m && m[2]?.trim()) return { group: `Unit ${Number(m[1])}`, title: lessonOf(m[2]) || base };
  return { group: '', title: base };
}

/** Units of a CD / flipbook uploaded one by one (e.g. one SWF per unit). Readers pick the unit they want. */
function FlipUnits({ comp, editionStatus, readOnly }: { comp: Component; editionStatus: string; readOnly: boolean }) {
  const qc = useQueryClient(); const toast = useToast(); const one = useRef<HTMLInputElement>(null); const many = useRef<HTMLInputElement>(null); const rep = useRef<HTMLInputElement>(null);
  const canEdit = !readOnly && editionStatus !== 'ARCHIVED';
  // the order shown here changes at once when units are moved; it is saved in the background
  const [order, setOrder] = useState<FlipUnit[] | null>(null);
  useEffect(() => { setOrder(null); }, [comp.flipUnits]);
  const units = order ?? comp.flipUnits ?? [];
  // several units can be ticked and moved up / down together
  const [picked, setPicked] = useState<Set<string>>(new Set()); const lastTick = useRef<number | null>(null);
  const [title, setTitle] = useState(''); const [group, setGroup] = useState(''); const [busy, setBusy] = useState<string | null>(null); const [replaceId, setReplaceId] = useState<string | null>(null);
  const folder = useRef<HTMLInputElement>(null);
  useEffect(() => { folder.current?.setAttribute('webkitdirectory', ''); folder.current?.setAttribute('directory', ''); }, []);
  const groups = [...new Set(units.map((u) => u.groupTitle).filter((g): g is string => !!g))];
  const listId = `cd-units-${comp.id}`;
  const refresh = () => ['edition', 'package'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const nextName = (n = units.length) => `Unit ${n + 1}`;
  // the unit is named after its file (“ABCD.swf” → “ABCD”); readers see this name on the buttons under the CD player
  const nameFromFile = (f: File, i: number) => f.name.replace(/\.(swf|zip)$/i, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || nextName(units.length + i);
  const send = async (file: File, q: string, label: string) => {
    const fd = new FormData(); fd.append('file', file);
    await api.upload(`/publishing/components/${comp.id}/flipbook?${q}`, fd, (p) => setBusy(`${label} — ${p}%`));
  };
  const q = (t: string, g: string) => `unit=${encodeURIComponent(t)}${g ? `&group=${encodeURIComponent(g)}` : ''}`;
  const addOne = async (file?: File) => {
    if (!file) return; const t = title.trim() || nameFromFile(file, 0); const g = group.trim();
    try { setBusy(t); await send(file, q(t, g), t); toast(`“${t}” added${g ? ` to ${g}` : ''}`); setTitle(''); refresh(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(null); }
  };
  /** Several files (or a whole folder): each file is a lesson; its unit comes from its folder (U1, U2…) or its name (U1-1, U1 L2…). */
  const addMany = async (picked: File[]) => {
    const path = (f: File) => (f as any).webkitRelativePath || f.name;
    const files = picked.filter((f) => /\.(swf|zip)$/i.test(f.name)).sort((a, b) => path(a).localeCompare(path(b), undefined, { numeric: true }));
    if (!files.length) { toast('No .swf or .zip files found', 'err'); return; }
    let ok = 0; const made = new Set<string>();
    for (const [i, f] of files.entries()) {
      const gu = guessCdUnit(f.name, (f as any).webkitRelativePath); const t = gu.title || nameFromFile(f, i); const g = gu.group || group.trim();
      try { setBusy(`${g ? `${g} · ` : ''}${t} (${i + 1}/${files.length})`); await send(f, q(t, g), t); ok++; if (g) made.add(g); } catch (e: any) { toast(`${f.name}: ${e.message}`, 'err'); }
    }
    setBusy(null); if (ok) toast(`${ok} lesson(s) added${made.size ? ` in ${made.size} unit(s): ${[...made].slice(0, 4).join(', ')}${made.size > 4 ? '…' : ''}` : ''}`); refresh();
  };
  /** Puts the ticked lessons in a unit (or takes them out with an empty name). */
  const putIn = async (g: string | null) => {
    if (g === null) return;
    try { await Promise.all(sel.map((u) => api.patch(`/publishing/flipbooks/${u.id}`, { groupTitle: g.trim() }))); toast(g.trim() ? `${sel.length} lesson(s) put in ${g.trim()}` : `${sel.length} lesson(s) taken out of their unit`); setPicked(new Set()); refresh(); }
    catch (e: any) { toast(e.message, 'err'); }
  };
  const replace = async (file?: File) => {
    const id = replaceId; setReplaceId(null); if (!file || !id) return;
    try { setBusy('Replacing'); await send(file, `replace=${id}`, 'Replacing'); toast('Unit file replaced'); refresh(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(null); }
  };
  const patch = async (id: string, d: any) => { try { await api.patch(`/publishing/flipbooks/${id}`, d); refresh(); } catch (e: any) { toast(e.message, 'err'); } };
  const save = async (list: FlipUnit[]) => {
    if (list.every((u, k) => u.id === units[k]?.id)) return;
    setOrder(list);
    try { await api.put(`/publishing/components/${comp.id}/flipbook-order`, { ids: list.map((u) => u.id) }); }
    catch (e: any) { toast(e.message, 'err'); setOrder(null); }
    refresh();
  };
  /** Moves the ticked units (or one unit) one place up / down, to the top or to the bottom, keeping their own order. */
  const moveSet = (ids: Set<string>, to: 'up' | 'down' | 'top' | 'bottom') => {
    const list = [...units]; const on = (u: FlipUnit) => ids.has(u.id);
    if (to === 'top' || to === 'bottom') { const a = list.filter(on), b = list.filter((u) => !on(u)); return save(to === 'top' ? [...a, ...b] : [...b, ...a]); }
    if (to === 'up') { for (let k = 1; k < list.length; k++) if (on(list[k]) && !on(list[k - 1])) [list[k - 1], list[k]] = [list[k], list[k - 1]]; }
    else { for (let k = list.length - 2; k >= 0; k--) if (on(list[k]) && !on(list[k + 1])) [list[k], list[k + 1]] = [list[k + 1], list[k]]; }
    return save(list);
  };
  const move = (i: number, d: number) => moveSet(new Set([units[i].id]), d < 0 ? 'up' : 'down');
  /** Puts the ticked units (or one unit) at place n (1 = first); the others move one place down to make room. */
  const moveTo = (ids: Set<string>, n: number) => {
    if (!Number.isFinite(n) || !ids.size) return;
    const a = units.filter((u) => ids.has(u.id)), b = units.filter((u) => !ids.has(u.id));
    const at = Math.min(Math.max(Math.round(n) - 1, 0), b.length);
    const list = [...b.slice(0, at), ...a, ...b.slice(at)];
    if (a.length) toast(a.length === 1 ? `“${a[0].unitTitle}” is now number ${at + 1}` : `${a.length} units moved to numbers ${at + 1}–${at + a.length}`);
    return save(list);
  };
  /** Typed in a unit's number box: that unit (or, if it is ticked, all the ticked units) goes to that place. */
  const placeTyped = (u: FlipUnit, i: number, el: HTMLInputElement) => {
    const n = parseInt(el.value, 10);
    if (!n || n === i + 1) { el.value = String(i + 1); return; }
    moveTo(picked.has(u.id) && picked.size > 1 ? picked : new Set([u.id]), n);
  };
  const [placeAt, setPlaceAt] = useState('');
  /** Puts the moved units just before the unit at list position `over` (units.length: at the end). */
  const moveBefore = (ids: Set<string>, over: number) => {
    const a = units.filter((u) => ids.has(u.id)), b = units.filter((u) => !ids.has(u.id));
    const at = units.slice(0, over).filter((u) => !ids.has(u.id)).length;
    return save([...b.slice(0, at), ...a, ...b.slice(at)]);
  };
  // drag and drop with the ⠿ handle (mouse, pen or finger): a ticked unit takes all the ticked units with it
  const listRef = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ ids: Set<string>; over: number; x: number; y: number } | null>(null);
  const dragRef = useRef(drag); dragRef.current = drag;
  const scroller = () => { let el = listRef.current?.parentElement ?? null; while (el) { const o = getComputedStyle(el).overflowY; if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight) return el; el = el.parentElement; } return null; };
  const overAt = (y: number) => {
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('li[data-idx]') ?? [])];
    for (const r of rows) { const b = r.getBoundingClientRect(); if (y < b.top + b.height / 2) return Number(r.dataset.idx); }
    return units.length;
  };
  const dragStart = (e: React.PointerEvent, i: number) => {
    if (e.button !== 0) return; e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const id = units[i].id; setDrag({ ids: picked.has(id) && picked.size > 1 ? new Set(picked) : new Set([id]), over: i, x: e.clientX, y: e.clientY });
  };
  const dragMove = (e: React.PointerEvent) => {
    const d = dragRef.current; if (!d) return;
    // near the top / bottom of the window (or of the panel) the list scrolls by itself
    const sc = scroller(); const top = sc ? sc.getBoundingClientRect().top : 0; const bottom = sc ? sc.getBoundingClientRect().bottom : window.innerHeight;
    const step = e.clientY < top + 70 ? -14 : e.clientY > bottom - 70 ? 14 : 0;
    if (step) (sc ?? window).scrollBy(0, step);
    setDrag({ ...d, over: overAt(e.clientY), x: e.clientX, y: e.clientY });
  };
  const dragEnd = (cancel = false) => {
    const d = dragRef.current; setDrag(null); if (!d || cancel) return;
    const at = units.slice(0, d.over).filter((u) => !d.ids.has(u.id)).length;
    const first = units.findIndex((u) => d.ids.has(u.id));
    if (d.ids.size === 1 && (d.over === first || d.over === first + 1)) return; // dropped where it was
    toast(d.ids.size === 1 ? `“${units[first].unitTitle}” is now number ${at + 1}` : `${d.ids.size} units moved to numbers ${at + 1}–${at + d.ids.size}`);
    moveBefore(d.ids, d.over);
  };
  useEffect(() => {
    if (!drag) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') dragEnd(true); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [!!drag]); // eslint-disable-line react-hooks/exhaustive-deps
  const dropPlace = drag ? units.slice(0, drag.over).filter((u) => !drag.ids.has(u.id)).length + 1 : 0;
  const tick = (i: number, shift: boolean) => {
    const next = new Set(picked); const id = units[i].id; const val = !next.has(id);
    if (shift && lastTick.current !== null) { const [a, b] = [Math.min(lastTick.current, i), Math.max(lastTick.current, i)]; for (let k = a; k <= b; k++) val ? next.add(units[k].id) : next.delete(units[k].id); }
    else val ? next.add(id) : next.delete(id);
    lastTick.current = i; setPicked(next);
  };
  const sel = units.filter((u) => picked.has(u.id)); const firstSel = units.findIndex((u) => picked.has(u.id)); const lastSel = units.map((u) => picked.has(u.id)).lastIndexOf(true);
  const packedTop = sel.length > 0 && lastSel === sel.length - 1; const packedBottom = sel.length > 0 && firstSel === units.length - sel.length;
  const del = async (u: FlipUnit) => { if (!confirm(`Remove “${u.unitTitle}”?`)) return; try { await api.del(`/publishing/flipbooks/${u.id}`); toast('Unit removed'); refresh(); } catch (e: any) { toast(e.message, 'err'); } };
  const preview = async (id: string) => {
    const w = window.open('', '_blank');
    try { const { url } = await api.get<any>(`/reader/components/${comp.id}/flipbook?unit=${id}`); if (w) w.location.href = url; } catch (e: any) { w?.close(); toast(e.message, 'err'); }
  };
  if (!units.length && !canEdit) return null;
  return (
    <div className="space-y-2 rounded-lg border border-violet-200 bg-white p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-lg" aria-hidden>💿</span>
        <b className="text-slate-800">{comp.type === 'CD' ? 'CD units' : 'Flipbook units'}</b>
        <span className="text-xs text-slate-600">Upload each lesson (one .swf or .zip each) and put lessons in <b>units</b> (Unit 1, Unit 2…): students open the CD, choose a unit, then its lesson. Files named <b>U1-1, U1-2, U2-1…</b> or a folder with <b>U1, U2…</b> folders are put in their units by themselves.</span>
      </div>
      {canEdit && units.length > 1 && (
        <div className={cn('sticky top-0 z-10 flex flex-wrap items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs', sel.length ? 'bg-violet-600 text-white shadow' : 'bg-slate-50 text-slate-600')} role="toolbar" aria-label="Move the ticked units">
          <label className="flex items-center gap-1.5 font-medium"><input type="checkbox" className="size-4 accent-violet-600" checked={sel.length === units.length} ref={(el) => { if (el) el.indeterminate = sel.length > 0 && sel.length < units.length; }}
            onChange={() => setPicked(sel.length === units.length ? new Set() : new Set(units.map((u) => u.id)))} aria-label="Tick all units" />
            {sel.length ? `${sel.length} unit${sel.length === 1 ? '' : 's'} ticked — drag one of them by ⠿ to move them all` : 'Drag a unit by ⠿, type a new number in its number box, or tick several to move them together (Shift-click ticks a range)'}</label>
          {sel.length > 0 && <>
            <span className="flex-1" />
            <button type="button" className="rounded-md bg-white/15 px-2 py-1 font-semibold hover:bg-white/25 disabled:opacity-40" disabled={packedTop} onClick={() => moveSet(picked, 'top')}>⤒ To top</button>
            <button type="button" className="rounded-md bg-white/15 px-2 py-1 font-semibold hover:bg-white/25 disabled:opacity-40" disabled={packedTop} onClick={() => moveSet(picked, 'up')}>↑ Up</button>
            <button type="button" className="rounded-md bg-white/15 px-2 py-1 font-semibold hover:bg-white/25 disabled:opacity-40" disabled={packedBottom} onClick={() => moveSet(picked, 'down')}>↓ Down</button>
            <button type="button" className="rounded-md bg-white/15 px-2 py-1 font-semibold hover:bg-white/25 disabled:opacity-40" disabled={packedBottom} onClick={() => moveSet(picked, 'bottom')}>⤓ To bottom</button>
            <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); const n = parseInt(placeAt, 10); if (n) { moveTo(picked, n); setPlaceAt(''); } }}>
              <label className="font-semibold" htmlFor={`place-${comp.id}`}>Move to number</label>
              <input id={`place-${comp.id}`} type="number" inputMode="numeric" min={1} max={units.length} value={placeAt} onChange={(e) => setPlaceAt(e.target.value)} placeholder="#"
                className="h-7 w-14 rounded-md border-0 px-1.5 text-center text-slate-900" />
              <button type="submit" disabled={!parseInt(placeAt, 10)} className="rounded-md bg-white px-2 py-1 font-semibold text-violet-700 hover:bg-violet-50 disabled:opacity-50">Go</button>
            </form>
            <button type="button" className="rounded-md bg-white/15 px-2 py-1 font-semibold hover:bg-white/25" onClick={() => putIn(prompt('Put the ticked lessons in which unit? (e.g. Unit 1)', groups[0] ?? 'Unit 1'))}>📁 Put in unit…</button>
            {sel.some((u) => u.groupTitle) && <button type="button" className="rounded-md bg-white/15 px-2 py-1 font-semibold hover:bg-white/25" onClick={() => putIn('')}>Take out of unit</button>}
            <button type="button" className="rounded-md px-2 py-1 hover:bg-white/15" onClick={() => setPicked(new Set())}>Clear</button></>}
        </div>
      )}
      {units.length > 0 && (
        <ol ref={listRef} className={cn('divide-y divide-slate-100 rounded-lg border border-slate-200', drag && 'select-none')}>
          {units.map((u, i) => (<Fragment key={u.id}>
            {u.groupTitle && u.groupTitle !== units[i - 1]?.groupTitle && (
              <li className="flex items-center gap-2 bg-violet-50 px-2 py-1.5 text-xs font-bold uppercase tracking-wide text-violet-800">📁 {u.groupTitle}
                <span className="font-normal normal-case text-violet-600">· {units.filter((x) => x.groupTitle === u.groupTitle).length} lesson(s)</span></li>)}
            <li data-idx={i} className={cn('flex flex-wrap items-center gap-2 px-2 py-1.5 transition-opacity', u.groupTitle && 'pl-6', picked.has(u.id) && 'bg-violet-50',
              drag?.ids.has(u.id) && 'opacity-40', drag && drag.over === i && 'shadow-[inset_0_3px_0_0_#7c3aed]', drag && drag.over === units.length && i === units.length - 1 && 'shadow-[inset_0_-3px_0_0_#7c3aed]')}>
              {canEdit && units.length > 1 && <button type="button" aria-label={`Drag ${u.unitTitle} to move it`} title="Drag to move (a ticked unit takes all the ticked ones with it)"
                onPointerDown={(e) => dragStart(e, i)} onPointerMove={dragMove} onPointerUp={() => dragEnd()} onPointerCancel={() => dragEnd(true)}
                className={cn('-ml-1 touch-none rounded p-1 text-slate-400 hover:bg-violet-100 hover:text-violet-700', drag ? 'cursor-grabbing' : 'cursor-grab')}><GripVertical className="size-4" /></button>}
              {canEdit && units.length > 1 && <input type="checkbox" className="size-4 accent-violet-600" checked={picked.has(u.id)} aria-label={`Tick ${u.unitTitle}`}
                onChange={(e) => tick(i, !!(e.nativeEvent as MouseEvent).shiftKey)} />}
              {canEdit && units.length > 1
                ? <input key={`n-${u.id}-${i}`} type="number" inputMode="numeric" min={1} max={units.length} defaultValue={i + 1} aria-label={`Number of ${u.unitTitle} (type a new number to move it)`}
                    title="Type a new number and press Enter: the unit moves there and the others move down to make room"
                    onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } if (e.key === 'Escape') { e.currentTarget.value = String(i + 1); e.currentTarget.blur(); } }}
                    onBlur={(e) => placeTyped(u, i, e.currentTarget)}
                    className="h-7 w-12 rounded-md border border-slate-200 bg-slate-50 px-1 text-center text-xs font-semibold text-slate-700 [appearance:textfield] hover:border-violet-300 focus:border-violet-500 focus:bg-white focus:outline-none [&::-webkit-inner-spin-button]:appearance-none" />
                : <span className="w-6 text-center text-xs font-semibold text-slate-500">{i + 1}</span>}
              {canEdit ? <input key={u.unitTitle} defaultValue={u.unitTitle} aria-label="Unit name" maxLength={120} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== u.unitTitle) patch(u.id, { unitTitle: v }); }}
                className="min-w-[10rem] flex-1 rounded-md border border-transparent px-2 py-1 font-medium hover:border-slate-200 focus:border-violet-400 focus:outline-none" />
                : <span className="flex-1 font-medium">{u.unitTitle}</span>}
              {canEdit ? <input key={`g-${u.groupTitle ?? ''}`} defaultValue={u.groupTitle ?? ''} list={listId} placeholder="Unit…" aria-label={`Unit of ${u.unitTitle}`} maxLength={120} title="The unit this lesson belongs to (readers open the unit, then the lesson). Empty: on its own."
                  onBlur={(e) => { const v = e.target.value.trim(); if (v !== (u.groupTitle ?? '')) patch(u.id, { groupTitle: v }); }}
                  className="w-28 rounded-md border border-slate-200 px-2 py-1 text-xs text-violet-800 placeholder:text-slate-400 focus:border-violet-400 focus:outline-none" />
                : u.groupTitle ? <span className="text-xs text-violet-700">📁 {u.groupTitle}</span> : null}
              <span className="text-xs text-slate-500">{u.kind === 'SWF' ? 'Flash' : 'HTML'} · {u.originalName} · {fmtBytes(u.totalBytes)}</span>
              {u.kind === 'SWF' && u.fileCount > 1 && <StartPicker fid={u.id} readOnly={!canEdit} />}
              <Button size="sm" variant="ghost" onClick={() => preview(u.id)} aria-label={`Preview ${u.unitTitle}`}><ExternalLink className="size-4" /></Button>
              {canEdit && <>
                <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</Button>
                <Button size="sm" variant="ghost" disabled={i === units.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</Button>
                <Button size="sm" variant="ghost" onClick={() => { setReplaceId(u.id); rep.current?.click(); }} aria-label={`Replace the file of ${u.unitTitle}`}><UploadCloud className="size-4" /></Button>
                <Button size="sm" variant="ghost" onClick={() => del(u)} aria-label={`Remove ${u.unitTitle}`}><Trash2 className="size-4 text-red-500" /></Button></>}
            </li></Fragment>))}
        </ol>
      )}
      {drag && <div role="status" className="pointer-events-none fixed z-50 rounded-full bg-violet-700 px-3 py-1.5 text-xs font-semibold text-white shadow-lg" style={{ left: drag.x + 14, top: drag.y + 14 }}>
        {drag.ids.size === 1 ? units.find((u) => drag.ids.has(u.id))?.unitTitle : `${drag.ids.size} units`} → number {dropPlace}</div>}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <datalist id={listId}>{groups.map((g) => <option key={g} value={g} />)}</datalist>
          <input value={group} onChange={(e) => setGroup(e.target.value)} list={listId} placeholder="Unit (e.g. Unit 1) — optional" aria-label="Unit of the new lesson" maxLength={120}
            className="h-9 w-48 rounded-lg border border-slate-300 px-3" />
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Lesson name (empty: the file's name is used)" aria-label="New unit name" maxLength={120}
            className="h-9 min-w-[14rem] flex-1 rounded-lg border border-slate-300 px-3" />
          <input ref={one} type="file" accept=".swf,.zip,application/zip,application/x-shockwave-flash" hidden onChange={(e) => { addOne(e.target.files?.[0]); e.target.value = ''; }} />
          <input ref={many} type="file" multiple accept=".swf,.zip,application/zip,application/x-shockwave-flash" hidden onChange={(e) => { addMany(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
          <input ref={rep} type="file" accept=".swf,.zip,application/zip,application/x-shockwave-flash" hidden onChange={(e) => { replace(e.target.files?.[0]); e.target.value = ''; }} />
          <Button size="sm" variant="secondary" loading={!!busy} onClick={() => one.current?.click()}><UploadCloud className="size-4" />Add unit</Button>
          <input ref={folder} type="file" multiple hidden onChange={(e) => { addMany(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
          <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => many.current?.click()} title="Files named U1-1, U1-2, U2-1… go into Unit 1, Unit 2… by themselves">Add several at once…</Button>
          <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => folder.current?.click()} title="A folder with one folder per unit (U1, U2…), each holding that unit's lessons">📁 Add a whole folder (U1, U2…)</Button>
          {busy && <span className="text-xs text-slate-600">Uploading {busy}</span>}
        </div>
      )}
    </div>
  );
}

/** Text index used by the AI assistant: status + manual re-index. Polls while running. */
function AiIndexStatus({ comp, flip }: { comp: Component; flip?: boolean }) {
  const qc = useQueryClient();
  const reindex = useBuilderMutation(() => api.post(`/ai/index/components/${comp.id}`), flip ? 'Reading the flipbook pages started' : 'Text extraction started');
  useEffect(() => {
    if (comp.indexStatus !== 'RUNNING') return;
    const t = setInterval(() => qc.invalidateQueries({ queryKey: ['edition'] }), 2000);
    return () => clearInterval(t);
  }, [comp.indexStatus, qc]);
  const label = { NONE: flip ? 'Flipbook pages not read for AI yet' : 'Not indexed for AI', RUNNING: flip ? 'Reading the flipbook pages (OCR)…' : 'Extracting text for AI…', DONE: `AI-ready · ${comp.indexedPages} pages of text`, NO_TEXT: 'No text found (scanned PDF?)', ERROR: 'Text extraction failed' }[comp.indexStatus] ?? comp.indexStatus;
  const tone = comp.indexStatus === 'DONE' ? 'PUBLISHED' : comp.indexStatus === 'RUNNING' ? 'info' : comp.indexStatus === 'NONE' ? 'neutral' : 'danger';
  return (
    <div className="flex w-full flex-wrap items-center gap-2 border-t border-slate-200 pt-2 text-xs">
      <Badge tone={tone}><Sparkles className="size-3" />{label}</Badge>
      {comp.indexError && <span className="truncate text-slate-500" title={comp.indexError}>{comp.indexError}</span>}
      <span className="flex-1" />
      {comp.indexStatus !== 'RUNNING' && <Button size="sm" variant="ghost" onClick={() => reindex.mutate(undefined)} loading={reindex.isPending}>{flip ? (comp.indexStatus === 'NONE' ? 'Read pages for AI' : 'Read again') : 'Re-index'}</Button>}
      {comp.indexStatus === 'DONE' && <ContentsFound comp={comp} />}
    </div>
  );
}

/** Units and lessons (with their first pages) found from the part's pages, by headings or the AI. */
function ContentsFound({ comp }: { comp: Component }) {
  const qc = useQueryClient(); const s = comp.contentsSuggestion; const [open, setOpen] = useState(false);
  const toast = useToast(); const toastRef = useRef(toast); toastRef.current = toast;
  const find = useBuilderMutation(() => api.post(`/ai/contents/components/${comp.id}/find`), 'Looking for the units and lessons…');
  const apply = useBuilderMutation(() => api.post<any>(`/ai/contents/components/${comp.id}/apply`), undefined, (r) => toastRef.current?.(`Contents added: ${r.unitsAdded} unit(s), ${r.lessonsAdded} lesson(s), ${r.pagesSet} page number(s) filled in`));
  const [askReplace, setAskReplace] = useState(false);
  const replace = useBuilderMutation(() => api.post<any>(`/ai/contents/components/${comp.id}/apply?replace=1`), undefined, (r) => { setAskReplace(false); toastRef.current?.(`Contents replaced${r.kept ? ` (${r.kept} old one(s) kept: teaching files are attached)` : ''}`); });
  const hasOwn = comp.units.length > 0;
  const dismiss = useBuilderMutation(() => api.del(`/ai/contents/components/${comp.id}`), 'Dismissed');
  useEffect(() => {
    if (!s?.running) return;
    const t = setInterval(() => qc.invalidateQueries({ queryKey: ['edition'] }), 2500);
    return () => clearInterval(t);
  }, [s?.running, qc]);
  const lessons = s?.units.reduce((n, u) => n + u.lessons.length, 0) ?? 0;
  return (
    <div className="w-full basis-full rounded-lg border border-violet-200 bg-violet-50/60 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-violet-900">📑 Contents from the pages</b>
        {s?.running ? <span className="inline-flex items-center gap-2 text-violet-700"><Spinner className="size-3" />{s.step ?? 'Looking for units and lessons…'} <span className="text-slate-500">— careful reading; a long book can take a few minutes</span></span>
          : s?.error ? <span className="text-red-700">{s.error}</span>
            : s?.units.length ? <span className="text-slate-700">{s.units.length} unit(s), {lessons} lesson(s) found {s.source === 'AI' ? 'by the AI' : 'from the headings'}{s.applied ? ` · ✅ ${s.result ?? 'added'}` : ' · not added yet'}</span>
              : s ? <span className="text-slate-600">No units or lessons found in the text.</span> : <span className="text-slate-600">Find where each unit and lesson begins, and build the index automatically.</span>}
        <span className="flex-1" />
        {!!s?.units.length && <Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</Button>}
        {!!s?.units.length && !s.applied && <Button size="sm" variant={hasOwn ? 'secondary' : 'primary'} onClick={() => apply.mutate(undefined)} loading={apply.isPending}>{hasOwn ? 'Add only the missing ones' : 'Add to contents'}</Button>}
        {!!s?.units.length && !s.running && hasOwn && <Button size="sm" onClick={() => setAskReplace(true)}>Replace contents with these</Button>}
        {!s?.running && <Button size="sm" variant="secondary" onClick={() => find.mutate(undefined)} loading={find.isPending}>{s ? 'Read again carefully' : 'Find units & lessons'}</Button>}
        {!!s && !s.running && <Button size="sm" variant="ghost" onClick={() => dismiss.mutate(undefined)} loading={dismiss.isPending}>Dismiss</Button>}
      </div>
      {open && !!s?.units.length && (
        <ol className="mt-2 space-y-1 text-slate-800">{s.units.map((u) => (
          <li key={`${u.number}-${u.page}`}><b>Unit {u.number}: {u.title}</b> <span className="text-slate-500">— starts on page {u.page}</span>
            <ul className="ms-4 list-disc">{u.lessons.map((l) => <li key={`${l.number}-${l.page}`}>Lesson {l.number}: {l.title} <span className="text-slate-500">— pages {l.page}{l.pageEnd && l.pageEnd !== l.page ? `–${l.pageEnd}` : ''}</span></li>)}</ul></li>))}</ol>
      )}
      {!!s?.units.length && !s.applied && <p className="mt-1 text-[11px] text-slate-500">“{hasOwn ? 'Add only the missing ones' : 'Add to contents'}” adds the units and lessons that are missing and fills empty page numbers. It never changes what you already entered, and works on published editions too.{hasOwn && ' If the units and lessons already there are wrong, use “Replace contents with these”.'}</p>}
      {!!s?.tocPages?.length && !s.running && <p className="mt-1 text-[11px] text-slate-500">Read from the book’s contents page (page {s.tocPages.join(', ')}) and from every page.</p>}
      <Confirm open={askReplace} onOpenChange={setAskReplace} title="Replace the units and lessons?" confirmLabel="Replace" loading={replace.isPending} onConfirm={() => replace.mutate(undefined)}
        body={<><p>The units and lessons of “{comp.title}” become exactly the {s?.units.length} unit(s) and {lessons} lesson(s) found here, with their titles and page numbers.</p>
          <p>They are changed in order, so homework, lesson plans and games linked to a lesson stay linked. Left-over old ones are removed, except those with teaching files attached.</p>
          <p>Check the list (“Show”) first.</p></>} />
    </div>
  );
}

function UnitEditor({ unit, locked, readOnly, onDelete, children }: { unit: Unit; locked: boolean; readOnly: boolean; onDelete: () => void; children: React.ReactNode }) {
  const [f, setF] = useState({ number: unit.number, title: unit.title, description: unit.description });
  const save = useBuilderMutation(() => api.patch(`/publishing/units/${unit.id}`, locked ? { title: f.title, description: f.description } : f), 'Unit saved');
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between"><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Unit</p><h3 className="mt-1 text-lg font-semibold">Unit {unit.number}: {unit.title}</h3></div>
        {!locked && <Button size="sm" variant="ghost" onClick={onDelete} aria-label="Delete unit"><Trash2 className="size-4 text-red-500" /></Button>}</div>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <div className="grid grid-cols-[100px_1fr] gap-3">
          <Field label="Number"><Input type="number" min={0} disabled={locked || readOnly} value={f.number} onChange={(e) => setF({ ...f, number: Number(e.target.value) })} /></Field>
          <Field label="Title"><Input required disabled={readOnly} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        </div>
        <Field label="Description"><Textarea rows={2} disabled={readOnly} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        {!readOnly && <div className="flex justify-end"><Button size="sm" loading={save.isPending}>Save unit</Button></div>}
      </form>
      <VisibilityPicker kind="units" id={unit.id} value={unit.visibleTo} readOnly={readOnly} />
      {children}
      <p className="text-sm text-slate-500">{unit.lessons.length} lesson{unit.lessons.length === 1 ? '' : 's'}</p>
    </div>
  );
}

function LessonEditor({ lesson, locked, readOnly, onDelete }: { lesson: Lesson; locked: boolean; readOnly: boolean; onDelete: () => void }) {
  const [f, setF] = useState({ number: lesson.number, title: lesson.title, objectives: lesson.objectives, pageStart: lesson.pageStart ?? '', pageEnd: lesson.pageEnd ?? '' });
  const save = useBuilderMutation(() => {
    const body: any = { title: f.title, objectives: f.objectives };
    if (!locked) Object.assign(body, { number: f.number, pageStart: f.pageStart === '' ? null : Number(f.pageStart), pageEnd: f.pageEnd === '' ? null : Number(f.pageEnd) });
    return api.patch(`/publishing/lessons/${lesson.id}`, body);
  }, 'Lesson saved');
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between"><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Lesson</p><h3 className="mt-1 text-lg font-semibold">Lesson {lesson.number}: {lesson.title}</h3></div>
        {!locked && <Button size="sm" variant="ghost" onClick={onDelete} aria-label="Delete lesson"><Trash2 className="size-4 text-red-500" /></Button>}</div>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <div className="grid grid-cols-[100px_1fr] gap-3">
          <Field label="Number"><Input type="number" min={0} disabled={locked || readOnly} value={f.number} onChange={(e) => setF({ ...f, number: Number(e.target.value) })} /></Field>
          <Field label="Title"><Input required disabled={readOnly} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From page"><Input type="number" min={1} disabled={locked || readOnly} value={f.pageStart} onChange={(e) => setF({ ...f, pageStart: e.target.value })} /></Field>
          <Field label="To page"><Input type="number" min={1} disabled={locked || readOnly} value={f.pageEnd} onChange={(e) => setF({ ...f, pageEnd: e.target.value })} /></Field>
        </div>
        <Field label="Learning objectives" hint="Used later by the AI assistant to ground lesson plans."><Textarea rows={3} disabled={readOnly} value={f.objectives} onChange={(e) => setF({ ...f, objectives: e.target.value })} /></Field>
        {!readOnly && <div className="flex justify-end"><Button size="sm" loading={save.isPending}>Save lesson</Button></div>}
      </form>
      <VisibilityPicker kind="lessons" id={lesson.id} value={lesson.visibleTo} readOnly={readOnly} />
    </div>
  );
}

// ================= Resources =================
export function ResourceList({ tree, items, showScope = true }: { tree: EditionTree; items: Resource[]; showScope?: boolean }) {
  const toast = useToast(); const readOnly = tree.locked.all;
  const [edit, setEdit] = useState<Resource | null>(null); const [del, setDel] = useState<Resource | null>(null);
  const remove = useBuilderMutation((id: string) => api.del(`/publishing/resources/${id}`), 'Resource removed', () => setDel(null));
  if (!items.length) return <p className="px-5 py-8 text-center text-sm text-slate-500">No resources attached here yet.</p>;
  return (
    <>
      <ul className="divide-y divide-slate-100">
        {items.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
            <span className="grid size-9 place-items-center rounded-lg bg-slate-100 text-[10px] font-bold uppercase text-slate-600">{r.asset.ext}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium text-slate-800">{r.title}</div>
              <div className="flex flex-wrap gap-x-2 text-xs text-slate-600">
                <span>{RESOURCE_TYPES[r.resourceType]}</span><span>· {fmtBytes(r.asset.sizeBytes)}</span>
                {showScope && <span>· {scopeLabel(tree, r)}</span>}
                {r.sharedWith > 0 && <span className="text-brand-600" title="This file is stored once and reused">· <Recycle className="inline size-3" /> shared ×{r.sharedWith + 1}</span>}
                {r.asset.scanStatus === 'SKIPPED' && <span title="Malware scanner not configured">· not scanned</span>}
              </div>
            </div>
            <Badge tone={r.audience === 'TEACHER' ? 'neutral' : 'info'}>{AUDIENCES[r.audience]}</Badge>
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => openAsset(r.asset.id).catch((e) => toast(e.message, 'err'))} aria-label={`Open ${r.title}`}><ExternalLink className="size-4" /></Button>
              {!readOnly && <Button size="sm" variant="ghost" onClick={() => setEdit(r)} aria-label={`Edit ${r.title}`}><Pencil className="size-4" /></Button>}
              {!readOnly && <Button size="sm" variant="ghost" onClick={() => setDel(r)} aria-label={`Remove ${r.title}`}><Trash2 className="size-4 text-red-500" /></Button>}
            </div>
          </li>
        ))}
      </ul>
      {edit && <EditResourceDialog tree={tree} r={edit} onClose={() => setEdit(null)} />}
      <Confirm open={!!del} onOpenChange={() => setDel(null)} title={`Remove “${del?.title}”?`} danger confirmLabel="Remove" loading={remove.isPending}
        onConfirm={() => remove.mutate(del!.id)} body={<p>The link is removed from this edition. The file itself is kept if other editions use it.</p>} />
    </>
  );
}

function ScopeSelect({ tree, value, onChange }: { tree: EditionTree; value: string; onChange: (v: string) => void }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="edition">Whole book</option>
      {tree.components.map((c) => (
        <optgroup key={c.id} label={c.title}>
          <option value={`component:${c.id}`}>{c.title} (whole component)</option>
          {c.units.map((u) => [
            <option key={u.id} value={`unit:${u.id}`}>&nbsp;&nbsp;Unit {u.number}: {u.title}</option>,
            ...u.lessons.map((l) => <option key={l.id} value={`lesson:${l.id}`}>&nbsp;&nbsp;&nbsp;&nbsp;Lesson {l.number}: {l.title}</option>),
          ])}
        </optgroup>
      ))}
    </Select>
  );
}
const scopeToBody = (v: string) => {
  const [k, id] = v.split(':');
  return { componentId: k === 'component' ? id : undefined, unitId: k === 'unit' ? id : undefined, lessonId: k === 'lesson' ? id : undefined };
};
const selToScope = (s: Sel) => (s.kind === 'edition' ? 'edition' : `${s.kind}:${s.id}`);
const resToScope = (r: Resource) => (r.lessonId ? `lesson:${r.lessonId}` : r.unitId ? `unit:${r.unitId}` : r.componentId ? `component:${r.componentId}` : 'edition');

function EditResourceDialog({ tree, r, onClose }: { tree: EditionTree; r: Resource; onClose: () => void }) {
  const [f, setF] = useState({ title: r.title, resourceType: r.resourceType, audience: r.audience, scope: resToScope(r) });
  const m = useBuilderMutation(() => {
    const s = scopeToBody(f.scope);
    return api.patch(`/publishing/resources/${r.id}`, { title: f.title, resourceType: f.resourceType, audience: f.audience, componentId: s.componentId ?? null, unitId: s.unitId ?? null, lessonId: s.lessonId ?? null });
  }, 'Resource updated', onClose);
  return (
    <Dialog open onOpenChange={onClose} title="Edit resource" description={r.asset.originalName}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(undefined); }}>
        <Field label="Title"><Input required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type"><Select value={f.resourceType} onChange={(e) => setF({ ...f, resourceType: e.target.value })}>{Object.entries(RESOURCE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Visible to"><Select value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>{Object.entries(AUDIENCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        </div>
        <Field label="Attached to"><ScopeSelect tree={tree} value={f.scope} onChange={(scope) => setF({ ...f, scope })} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending}>Save</Button></div>
      </form>
    </Dialog>
  );
}

export function UploadDialog({ tree, initial, onClose }: { tree: EditionTree; initial: Sel; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  const [files, setFiles] = useState<File[]>([]); const [drag, setDrag] = useState(false);
  const [f, setF] = useState({ scope: selToScope(initial), resourceType: '', audience: 'TEACHER', title: '' });
  const [pct, setPct] = useState<number | null>(null); const [error, setError] = useState<unknown>(null);
  const input = useRef<HTMLInputElement>(null);
  const add = (list: FileList | null) => list && setFiles((x) => [...x, ...Array.from(list)].slice(0, 20));
  const submit = async () => {
    setError(null); setPct(0);
    const fd = new FormData();
    const s = scopeToBody(f.scope);
    Object.entries({ ...s, resourceType: f.resourceType || undefined, audience: f.audience, title: files.length === 1 ? f.title || undefined : undefined })
      .forEach(([k, v]) => v && fd.append(k, v));
    // big files (over 20 MB) are sent in pieces, one after another; small ones together in one request
    const big = files.filter((x) => x.size > 20 * 1048576); const small = files.filter((x) => x.size <= 20 * 1048576);
    small.forEach((file) => fd.append('files', file));
    const total = files.reduce((n, x) => n + x.size, 0) || 1; let doneBytes = 0;
    try {
      const r: any[] = [];
      for (const file of big) {
        const uploadId = await uploadBig(file, (p) => setPct(Math.min(99, Math.floor(((doneBytes + p.sent) / total) * 100))));
        const body: Record<string, unknown> = { uploadId, ...s, resourceType: f.resourceType || undefined, audience: f.audience, title: files.length === 1 ? f.title || undefined : undefined };
        r.push(...await api.post<any[]>(`/publishing/editions/${tree.id}/resources-from-upload`, Object.fromEntries(Object.entries(body).filter(([, v]) => v))));
        doneBytes += file.size;
      }
      if (small.length) r.push(...await api.upload<any[]>(`/publishing/editions/${tree.id}/resources`, fd, (p) => setPct(Math.min(99, Math.floor(((doneBytes + (p / 100) * (total - doneBytes)) / total) * 100)))));
      const reused = r.filter((x) => x.reusedExistingFile).length;
      toast(`${r.length} resource${r.length === 1 ? '' : 's'} attached${reused ? ` (${reused} existing file${reused === 1 ? '' : 's'} reused — no duplicate storage)` : ''}`);
      ['edition', 'package', 'packages', 'stats', 'audit'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    } catch (e) { setError(e); setPct(null); }
  };
  return (
    <Dialog open onOpenChange={onClose} title="Upload teaching resources" description="PDF, PowerPoint, Word, Excel, HTML5, images, audio and video. Up to 20 files at once." wide>
      <div className="space-y-4">
        <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}
          className={cn('flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center', drag ? 'border-brand-500 bg-brand-50' : 'border-slate-300')}>
          <UploadCloud className="size-8 text-slate-500" />
          <p className="mt-2 text-sm text-slate-600">Drag files here or <button type="button" className="font-medium text-brand-600 underline" onClick={() => input.current?.click()}>browse</button></p>
          <input ref={input} type="file" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }}
            accept=".pdf,.ppt,.pptx,.ppsx,.doc,.docx,.xls,.xlsx,.html,.htm,.zip,.swf,.png,.jpg,.jpeg,.gif,.webp,.svg,.mp3,.wav,.m4a,.mp4,.webm,.txt" />
        </div>
        {files.length > 0 && (
          <ul className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 text-sm">
            {files.map((file, i) => (
              <li key={i} className="flex items-center justify-between px-3 py-2"><span className="truncate">{file.name}</span>
                <span className="flex items-center gap-2 text-xs text-slate-600">{fmtBytes(file.size)}
                  <button aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><Trash2 className="size-3.5" /></button></span></li>
            ))}
          </ul>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Attach to" className="sm:col-span-2"><ScopeSelect tree={tree} value={f.scope} onChange={(scope) => setF({ ...f, scope })} /></Field>
          <Field label="Type" hint="Auto-detected from the file if left empty"><Select value={f.resourceType} onChange={(e) => setF({ ...f, resourceType: e.target.value })}>
            <option value="">Detect automatically</option>{Object.entries(RESOURCE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Visible to"><Select value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>{Object.entries(AUDIENCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          {files.length === 1 && <Field label="Title" hint="Defaults to the file name" className="sm:col-span-2"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>}
        </div>
        {pct !== null && <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct}><div className="h-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} /></div>}
        {error ? <ErrorBox error={error} /> : null}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={!files.length} loading={pct !== null}><UploadCloud className="size-4" />Upload {files.length || ''} file{files.length === 1 ? '' : 's'}</Button></div>
      </div>
    </Dialog>
  );
}

export function ResourcesTab({ tree }: { tree: EditionTree }) {
  const [filter, setFilter] = useState({ type: '', audience: '', q: '' }); const [upload, setUpload] = useState(false);
  const items = useMemo(() => tree.resources.filter((r) => (!filter.type || r.resourceType === filter.type) && (!filter.audience || r.audience === filter.audience)
    && (!filter.q || r.title.toLowerCase().includes(filter.q.toLowerCase()))), [tree.resources, filter]);
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
        <Input className="max-w-xs" placeholder="Search resources…" aria-label="Search resources" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
        <Select className="w-44" aria-label="Type" value={filter.type} onChange={(e) => setFilter({ ...filter, type: e.target.value })}><option value="">All types</option>{Object.entries(RESOURCE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Select className="w-48" aria-label="Audience" value={filter.audience} onChange={(e) => setFilter({ ...filter, audience: e.target.value })}><option value="">Any audience</option>{Object.entries(AUDIENCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <div className="flex-1" />
        {!tree.locked.all && <Button onClick={() => setUpload(true)}><FileUp className="size-4" />Upload resources</Button>}
      </div>
      {tree.resources.length === 0 ? <div className="p-6"><EmptyState icon={<FileUp className="size-10" />} title="No resources yet">Upload PPTs, PDFs, Word files, HTML activities, audio or video.</EmptyState></div>
        : <ResourceList tree={tree} items={items} />}
      {upload && <UploadDialog tree={tree} initial={{ kind: 'edition' }} onClose={() => setUpload(false)} />}
    </Card>
  );
}

export function HistoryTab({ packageId, editionId }: { packageId: string; editionId: string }) {
  const pkg = useQuery({ queryKey: ['audit', 'pkg', packageId], queryFn: () => api.get(`/audit${qs({ entityType: 'book_package', entityId: packageId, pageSize: 50 })}`) });
  const ed = useQuery({ queryKey: ['audit', 'ed', editionId], queryFn: () => api.get(`/audit${qs({ entityType: 'book_edition', entityId: editionId, pageSize: 50 })}`) });
  const items = [...(pkg.data?.items ?? []), ...(ed.data?.items ?? [])].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  return (
    <Card>
      <ul className="divide-y divide-slate-100 text-sm">
        {items.map((a) => <li key={a.id} className="flex flex-wrap justify-between gap-2 px-5 py-3"><span className="text-slate-800">{a.summary}</span><span className="text-xs text-slate-600">{a.actor} · {fmtDate(a.createdAt)}</span></li>)}
        {!items.length && <li className="px-5 py-8 text-center text-slate-500">No history yet.</li>}
      </ul>
      <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-600">Changes to individual parts, units, lessons and resources are listed in the full <a className="text-brand-600 underline" href="/admin/audit">Audit Log</a>.</p>
    </Card>
  );
}

export function LockBanner({ tree }: { tree: EditionTree }) {
  if (tree.locked.all) return <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-100 p-4 text-sm text-slate-700"><ShieldAlert className="size-5 shrink-0" />This {tree.package.status === 'ARCHIVED' ? 'package' : 'edition'} is archived and read-only.</div>;
  if (tree.locked.structure) return (
    <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
      <Lock className="size-5 shrink-0" /><div><b>Published — units and lessons locked.</b> Schools may hold licences for this edition, so units, lessons and page ranges can’t change. You can still add, rename or remove whole parts, fix titles and objectives, and attach or update resources. “Contents from the pages” can still add missing units and lessons and fill empty page numbers. To restructure, create a new edition.</div>
    </div>
  );
  return null;
}

/** The "Mobile App" part: an Android .apk and/or store links. Pupils see a QR code to install it. */
function MobileAppRow({ comp, readOnly }: { comp: Component; readOnly: boolean }) {
  const q = useQuery({ queryKey: ['bookApp', comp.id], queryFn: () => api.get<any>(`/publishing/components/${comp.id}/app`) });
  const [f, setF] = useState<any>(null); const input = useRef<HTMLInputElement>(null); const [pct, setPct] = useState<number | null>(null); const [info, setInfo] = useState('');
  const qc = useQueryClient(); const toast = useToast();
  useEffect(() => { if (q.data) setF({ androidUrl: q.data.androidUrl ?? '', iosUrl: q.data.iosUrl ?? '', version: q.data.version ?? '', notes: q.data.notes ?? '' }); }, [q.data]);
  if (!q.data || !f) return null;
  const set = (d: any) => qc.setQueryData(['bookApp', comp.id], d);
  // Sent in small pieces: big apps (hundreds of MB) are not cut off, dropped pieces are re-sent, and choosing the same file again continues.
  const upload = async (file?: File) => {
    if (!file) return; setPct(0); setInfo('');
    const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', stay);
    try {
      const id = await uploadBig(file, (p) => { setPct(p.pct); setInfo(`${fmtBytes(p.sent)} of ${fmtBytes(p.total)}${p.secondsLeft !== null && p.pct < 100 ? ` · about ${fmtDuration(p.secondsLeft)} left` : ''}`); });
      setInfo('Checking the app file…');
      set(await api.post(`/publishing/components/${comp.id}/app/apk-from-upload`, { uploadId: id })); toast('App uploaded');
    } catch (e: any) { toast(`${e.message} — choose the same file again to continue where it stopped.`, 'err'); }
    finally { window.removeEventListener('beforeunload', stay); setPct(null); setInfo(''); }
  };
  return (
    <div className="space-y-3 rounded-lg border border-dashed border-emerald-300 bg-emerald-50/60 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-3"><span className="text-xl" aria-hidden>📱</span>
        <div className="min-w-[14rem] flex-1">{q.data.apkName ? <><b>Android app:</b> {q.data.apkName} · {fmtBytes(q.data.apkSize)}</> : <span className="text-slate-700">No Android app file yet. Upload the <b>.apk</b>, and/or add store links below.</span>}
          <span className="block text-xs text-slate-600">Students with a licence see a QR code in the book to install the app on a phone. The app is the only thing students can download.</span></div>
        {pct !== null && <span className="w-full space-y-1 sm:w-64"><span className="block h-2 overflow-hidden rounded-full bg-emerald-100"><span className="block h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} /></span>
          <span className="block text-xs text-slate-700">{pct}% · {info || 'starting…'}</span><span className="block text-[11px] text-slate-500">Keep this page open. If the internet drops, it carries on by itself.</span></span>}
        {!readOnly && <><input ref={input} type="file" accept=".apk,application/vnd.android.package-archive" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
          <Button size="sm" variant="secondary" loading={pct !== null} onClick={() => input.current?.click()}><UploadCloud className="size-4" />{q.data.apkName ? 'Replace .apk' : 'Upload .apk'}</Button>
          {q.data.apkName && <Button size="sm" variant="ghost" aria-label="Remove the app file" onClick={async () => { set(await api.del(`/publishing/components/${comp.id}/app/apk`)); toast('App file removed'); }}><Trash2 className="size-4 text-red-500" /></Button>}</>}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Google Play link (optional)"><Input disabled={readOnly} placeholder="https://play.google.com/store/apps/…" value={f.androidUrl} onChange={(e) => setF({ ...f, androidUrl: e.target.value })} /></Field>
        <Field label="App Store link for iPhone (optional)"><Input disabled={readOnly} placeholder="https://apps.apple.com/…" value={f.iosUrl} onChange={(e) => setF({ ...f, iosUrl: e.target.value })} /></Field>
        <Field label="Version"><Input disabled={readOnly} maxLength={40} value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} /></Field>
        <Field label="Note for students"><Input disabled={readOnly} maxLength={1000} placeholder="e.g. Scan the pictures in your book with the app" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
      {!readOnly && <div className="flex justify-end"><Button size="sm" onClick={async () => { try { set(await api.put(`/publishing/components/${comp.id}/app`, f)); toast('Saved'); } catch (e: any) { toast(e.message, 'err'); } }}>Save app details</Button></div>}
    </div>
  );
}
