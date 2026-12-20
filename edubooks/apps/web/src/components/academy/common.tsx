'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as Icons from 'lucide-react';
import { CheckCircle2, Clock, Layers, Search, Star } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, Input, Select, cn } from '@/components/ui';

export const LEVELS: Record<number, { name: string; short: string; color: string }> = {
  1: { name: 'Level 1: Essential Teacher Training', short: 'Essential', color: '#0f766e' },
  2: { name: 'Level 2: Specialist Teacher Training', short: 'Specialist', color: '#7c3aed' },
  3: { name: 'Level 3: School Leadership & Management', short: 'Leadership', color: '#b45309' },
};
export const DIFFICULTY: Record<string, string> = { BEGINNER: 'Beginner', INTERMEDIATE: 'Intermediate', ADVANCED: 'Advanced' };
export const Q_KIND: Record<string, string> = { MCQ: 'Multiple choice', TF: 'True / false', MULTI: 'Multiple answers', MATCH: 'Matching', SCENARIO: 'Scenario', WRITTEN: 'Written reflection' };
export const L_KIND: Record<string, string> = { TEXT: 'Reading', VIDEO: 'Video', PDF: 'PDF', PPT: 'PowerPoint', LINK: 'Link' };
export const ICONS = ['GraduationCap', 'BookOpen', 'Users', 'ClipboardCheck', 'ShieldCheck', 'HeartHandshake', 'Baby', 'Languages', 'Puzzle', 'Laptop', 'MessagesSquare', 'Compass', 'Network', 'LineChart', 'Landmark', 'Lightbulb'];

export interface Meta { roles: { key: string; label: string }[]; stages: { key: string; label: string }[]; goals: { key: string; label: string }[] }
export const useMeta = () => useQuery({ queryKey: ['academy', 'meta'], queryFn: () => api.get<Meta>('/academy/meta'), staleTime: Infinity });
export const label = (list: { key: string; label: string }[] | undefined, k: string) => list?.find((x) => x.key === k)?.label ?? k;

export function CourseIcon({ name, className }: { name?: string; className?: string }) {
  const I = ((Icons as any)[name ?? ''] ?? Icons.GraduationCap) as React.ComponentType<{ className?: string }>;
  return <I className={className} />;
}

/** The course picture: an uploaded image, or a drawn cover in the course colour (never a stock photo). */
export function CourseThumb({ c, className }: { c: any; className?: string }) {
  if (c.thumbFileId) return <img src={`/api/academy/files/${c.thumbFileId}`} alt="" className={cn('aspect-[16/9] w-full rounded-t-xl object-cover', className)} />;
  return (
    <div className={cn('relative flex aspect-[16/9] w-full items-end overflow-hidden rounded-t-xl p-3 text-white', className)} style={{ background: `linear-gradient(135deg, ${c.color} 0%, ${c.color}cc 60%, #0f172a 140%)` }}>
      <CourseIcon name={c.icon} className="absolute -right-3 -top-3 size-28 opacity-20" />
      <div className="relative">
        <span className="rounded bg-white/20 px-1.5 py-0.5 text-[11px] font-semibold tracking-wide">{c.code}</span>
        <p className="mt-1 text-xs font-medium opacity-90">{LEVELS[c.level]?.short}</p>
      </div>
    </div>
  );
}

export function Progress({ value, className }: { value: number; className?: string }) {
  return <div className={cn('h-2 overflow-hidden rounded-full bg-slate-100', className)} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}><div className={cn('h-full rounded-full', value >= 100 ? 'bg-emerald-500' : 'bg-brand-600')} style={{ width: `${Math.min(100, value)}%` }} /></div>;
}

export function Stars({ value, n }: { value?: number | null; n?: number }) {
  if (!value) return null;
  return <span className="inline-flex items-center gap-0.5 text-xs text-slate-600"><Star className="size-3.5 fill-amber-400 text-amber-400" />{value.toFixed(1)}{n ? <span className="text-slate-500">({n})</span> : null}</span>;
}

export function CourseCard({ c, href }: { c: any; href: string }) {
  return (
    <Link href={href} className="focus-ring group flex flex-col rounded-xl border border-slate-200 bg-white shadow-sm transition hover:shadow-md">
      <CourseThumb c={c} />
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex flex-wrap gap-1">
          {c.mandatory && <Badge tone="danger">Mandatory</Badge>}
          {c.assigned && !c.mandatory && <Badge tone="info">Assigned</Badge>}
          {c.completedAt && <Badge tone="PUBLISHED">Completed</Badge>}
          {c.schoolId && <Badge tone="neutral">Our school</Badge>}
        </div>
        <h3 className="font-semibold leading-snug text-slate-900 group-hover:text-brand-700" dir="auto">{c.title}</h3>
        <p className="line-clamp-2 text-sm text-slate-600" dir="auto">{c.description}</p>
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1"><Clock className="size-3.5" />{c.hours} h</span>
          <span className="inline-flex items-center gap-1"><Layers className="size-3.5" />{c.modules} modules</span>
          <span>{DIFFICULTY[c.difficulty]}</span><Stars value={c.rating} />
        </div>
        {c.due && !c.completedAt && <p className="text-xs font-medium text-amber-700">Due {new Date(c.due).toLocaleDateString()}</p>}
        {(c.startedAt || c.completedAt) && <div className="flex items-center gap-2"><Progress value={c.progress} className="flex-1" /><span className="text-xs text-slate-600">{c.progress}%</span></div>}
      </div>
    </Link>
  );
}

/** Searchable, filterable course list grouped by level. */
export function Catalogue({ courses, base, meta }: { courses: any[]; base: string; meta?: Meta }) {
  const [f, setF] = useState({ q: '', level: '', role: '', difficulty: '', state: '' });
  const list = useMemo(() => courses.filter((c) => {
    const q = f.q.trim().toLowerCase();
    if (q && !`${c.title} ${c.code} ${c.description}`.toLowerCase().includes(q)) return false;
    if (f.level && String(c.level) !== f.level) return false;
    if (f.role && !c.roles?.includes(f.role)) return false;
    if (f.difficulty && c.difficulty !== f.difficulty) return false;
    if (f.state === 'todo' && (c.startedAt || c.completedAt)) return false;
    if (f.state === 'doing' && (!c.startedAt || c.completedAt)) return false;
    if (f.state === 'done' && !c.completedAt) return false;
    if (f.state === 'assigned' && !c.assigned) return false;
    return true;
  }), [courses, f]);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <label className="relative min-w-[14rem] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
          <Input className="pl-9" placeholder="Search courses…" aria-label="Search courses" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></label>
        <Select className="w-auto" aria-label="Level" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}><option value="">All levels</option>{[1, 2, 3].map((l) => <option key={l} value={l}>{LEVELS[l].name}</option>)}</Select>
        <Select className="w-auto" aria-label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="">Any role</option>{meta?.roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</Select>
        <Select className="w-auto" aria-label="Difficulty" value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: e.target.value })}><option value="">Any difficulty</option>{Object.entries(DIFFICULTY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Select className="w-auto" aria-label="Progress" value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })}><option value="">Any progress</option><option value="assigned">Assigned to me</option><option value="todo">Not started</option><option value="doing">In progress</option><option value="done">Completed</option></Select>
      </div>
      {!list.length ? <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-600">{courses.length ? 'No course matches these filters.' : 'No courses are available yet. Your academy team is preparing them.'}</p> : (
        [1, 2, 3].map((lv) => {
          const cs = list.filter((c) => c.level === lv); if (!cs.length) return null;
          return (
            <section key={lv} className="space-y-3">
              <h2 className="flex items-center gap-2 font-semibold text-slate-800"><span className="size-2.5 rounded-full" style={{ background: LEVELS[lv].color }} />{LEVELS[lv].name}<span className="text-sm font-normal text-slate-500">· {cs.length}</span></h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{cs.map((c) => <CourseCard key={c.id} c={c} href={`${base}/${c.id}`} />)}</div>
            </section>
          );
        })
      )}
    </div>
  );
}

/** Paragraphs from plain text (blank line = new paragraph, "- " = bullet). */
export function Prose({ text, className }: { text?: string; className?: string }) {
  if (!text) return null;
  return (
    <div className={cn('space-y-3 leading-relaxed text-slate-700', className)} dir="auto">
      {text.split(/\n{2,}/).map((p, i) => p.trim().startsWith('- ')
        ? <ul key={i} className="list-disc space-y-1 ps-5">{p.split('\n').map((l, j) => <li key={j}>{l.replace(/^-\s*/, '')}</li>)}</ul>
        : <p key={i} className="whitespace-pre-line">{p}</p>)}
    </div>
  );
}

export const Done = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => (
  <span className={cn('inline-flex items-center gap-1 text-sm', ok ? 'text-emerald-700' : 'text-slate-500')}><CheckCircle2 className={cn('size-4', ok ? 'fill-emerald-100' : 'opacity-40')} />{children}</span>
);
