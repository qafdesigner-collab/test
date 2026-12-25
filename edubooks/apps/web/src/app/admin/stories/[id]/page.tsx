'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, Eye, Lock, Star, Trash2, Upload, Users, X } from 'lucide-react';
import { api, fmtBytes } from '@/lib/api';
import { uploadBig } from '@/lib/big-upload';
import { Badge, Button, Card, Confirm, ErrorBox, Field, Input, PageLoader, Select, Textarea, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { COLORS, EMOJIS, KIND, LANGUAGES, StoryCover, kindOf, viewHref } from '@/components/stories';
import { SECTION, SECTION_ORDER } from '@/components/story-pack';
import { Switch } from '@/components/story-shop';

const MAIN_ACCEPT = '.zip,.mp4,.webm,.swf,.pdf,.pptx,.ppsx,.mp3,.m4a,.html,.htm';

export default function StoryEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ['libStory', id], queryFn: () => api.get<any>(`/publishing/stories/${id}`) });
  const opts = useQuery({ queryKey: ['storyOptions'], queryFn: () => api.get<any>('/publishing/stories-options') });
  const qc = useQueryClient(); const toast = useToast(); const router = useRouter();
  const [del, setDel] = useState(false);
  const set = (s: any) => { qc.setQueryData(['libStory', id], s); qc.invalidateQueries({ queryKey: ['libStories'] }); };
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data || !opts.data) return <PageLoader />;
  const s = q.data;
  const publish = async (on: boolean) => { try { set(await api.patch(`/publishing/stories/${id}`, { published: on })); toast(on ? 'Published — schools you gave it to can use it now' : 'Unpublished'); } catch (e: any) { toast(e.message, 'err'); } };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/stories" className="focus-ring rounded-lg p-2 hover:bg-slate-100" aria-label="Back"><ArrowLeft className="size-5" /></Link>
        <div className="min-w-0 flex-1"><h1 className="truncate text-2xl font-semibold text-slate-900">{s.title}</h1><p className="text-sm text-slate-500">Story, resources and who can use it</p></div>
        {s.published ? <Badge tone="PUBLISHED">Published</Badge> : <Badge tone="DRAFT">Draft</Badge>}
        <Link href={`/admin/stories/${id}/view`} className="focus-ring inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"><Eye className="size-4" />Preview</Link>
        {s.published ? <Button variant="secondary" onClick={() => publish(false)}>Unpublish</Button> : <Button onClick={() => publish(true)}>Publish</Button>}
        <Button variant="ghost" onClick={() => setDel(true)} aria-label="Delete the story"><Trash2 className="size-4 text-red-600" /></Button>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-2 2xl:grid-cols-[1fr_1.3fr_1fr]">
        <Details s={s} onSaved={set} />
        <Resources s={s} onSaved={set} />
        <div className="lg:col-span-2 2xl:col-span-1"><Access s={s} opts={opts.data} onSaved={set} /></div>
      </div>
      {s.pack && <PackEditor s={s} onSaved={set} />}
      <Confirm open={del} onOpenChange={setDel} danger title="Delete this story?" confirmLabel="Delete"
        body="The story, its resources, and every school's settings and students' progress for it are removed. This cannot be undone."
        onConfirm={async () => { await api.del(`/publishing/stories/${id}`); qc.invalidateQueries({ queryKey: ['libStories'] }); router.push('/admin/stories'); }} />
    </div>
  );
}

function Details({ s, onSaved }: { s: any; onSaved: (s: any) => void }) {
  const toast = useToast();
  const [d, setD] = useState({ title: s.title, summary: s.summary, language: s.language, level: s.level, minutes: s.minutes ?? '', tags: (s.tags ?? []).join(', '), emoji: s.emoji, color: s.color, inShop: !!s.inShop, price: s.priceCents != null ? (s.priceCents / 100).toFixed(2) : '' });
  const [busy, setBusy] = useState(false); const [coverPct, setCoverPct] = useState<number | null>(null); const file = useRef<HTMLInputElement>(null);
  useEffect(() => { setD({ title: s.title, summary: s.summary, language: s.language, level: s.level, minutes: s.minutes ?? '', tags: (s.tags ?? []).join(', '), emoji: s.emoji, color: s.color, inShop: !!s.inShop, price: s.priceCents != null ? (s.priceCents / 100).toFixed(2) : '' }); }, [s.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    setBusy(true);
    try {
      onSaved(await api.patch(`/publishing/stories/${s.id}`, { ...d, minutes: d.minutes === '' ? null : Number(d.minutes), price: d.price === '' ? null : Number(d.price), tags: d.tags.split(',').map((t: string) => t.trim()).filter(Boolean) }));
      toast('Saved');
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const cover = async (f: File) => {
    try { setCoverPct(0); const uploadId = await uploadBig(f, (p) => setCoverPct(p.pct)); onSaved(await api.put(`/publishing/stories/${s.id}/cover`, { uploadId })); }
    catch (e: any) { toast(e.message, 'err'); } finally { setCoverPct(null); }
  };
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold text-slate-900">Story details</h2>
      <div className="flex gap-3">
        <div className="w-28 shrink-0 space-y-1">
          <StoryCover s={{ ...s, emoji: d.emoji, color: d.color }} className="h-36 w-28 rounded-xl" />
          <input ref={file} type="file" accept=".jpg,.jpeg,.png,.webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) cover(f); }} />
          <Button size="sm" variant="secondary" className="w-full" loading={coverPct !== null} onClick={() => file.current?.click()}>{coverPct !== null ? `${coverPct}%` : s.coverUrl ? 'New cover' : 'Upload cover'}</Button>
          {s.coverUrl && <button className="w-full text-xs text-slate-500 hover:text-red-600" onClick={async () => onSaved(await api.put(`/publishing/stories/${s.id}/cover`, { uploadId: null }))}>Remove cover</button>}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <Field label="Title"><Input value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Language"><Select value={d.language} onChange={(e) => setD({ ...d, language: e.target.value })}>{[...new Set([...LANGUAGES, d.language])].map((l) => <option key={l}>{l}</option>)}</Select></Field>
            <Field label="Level"><Input value={d.level} onChange={(e) => setD({ ...d, level: e.target.value })} placeholder="Level 1 (KG)" /></Field>
          </div>
          <Field label="Length (minutes)"><Input type="number" min={1} max={600} value={d.minutes} onChange={(e) => setD({ ...d, minutes: e.target.value })} /></Field>
        </div>
      </div>
      <Field label="Short summary"><Textarea rows={3} value={d.summary} onChange={(e) => setD({ ...d, summary: e.target.value })} placeholder="What the story is about, in one or two sentences." /></Field>
      <Field label="Tags" hint="separated by commas"><Input value={d.tags} onChange={(e) => setD({ ...d, tags: e.target.value })} placeholder="Friendship, Animals, Courage" /></Field>
      <div className="flex flex-wrap items-end gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700"><Switch label="In the story shop" on={d.inShop} onChange={(v) => setD({ ...d, inShop: v })} />In the story shop</label>
        <Field label="Price (AED)" hint="empty = families ask the school" className="w-40"><Input type="number" min={0} step="0.01" value={d.price} onChange={(e) => setD({ ...d, price: e.target.value })} placeholder="15.00" disabled={!d.inShop} /></Field>
        <p className="min-w-[12rem] flex-1 text-xs text-slate-500">Students and parents see shop stories by level. They can ask their school for one, and parents can buy it online when payments are turned on (Payments page).</p>
      </div>
      {!s.coverUrl && <>
        <Field label="Picture"><div className="flex flex-wrap gap-1">{EMOJIS.map((e) => <button key={e} type="button" onClick={() => setD({ ...d, emoji: e })} className={cn('size-8 rounded-lg text-lg', d.emoji === e ? 'bg-brand-100 ring-2 ring-brand-500' : 'hover:bg-slate-100')}>{e}</button>)}</div></Field>
        <Field label="Colour"><div className="flex gap-1.5">{COLORS.map((c) => <button key={c} type="button" aria-label={c} onClick={() => setD({ ...d, color: c })} className={cn('size-7 rounded-full ring-1 ring-slate-300', d.color === c && 'ring-2 ring-brand-600')} style={{ background: c }} />)}</div></Field>
      </>}
      <div className="flex justify-end"><Button loading={busy} onClick={save}>Save details</Button></div>
    </Card>
  );
}

function Resources({ s, onSaved }: { s: any; onSaved: (s: any) => void }) {
  const toast = useToast();
  // a pack's own items are edited in the pack section below
  const list: any[] = (s.resourcesList ?? []).filter((r: any) => r.level == null);
  const [up, setUp] = useState<{ name: string; pct: number } | null>(null);
  const mainInput = useRef<HTMLInputElement>(null); const moreInput = useRef<HTMLInputElement>(null);
  const games = useQuery({ queryKey: ['libGames', '', ''], queryFn: () => api.get<any[]>('/publishing/games') });
  const send = async (files: File[], main: boolean) => {
    const zipped: { pages?: number; resources?: number }[] = [];
    try {
      for (const f of files) {
        setUp({ name: f.name, pct: 0 });
        const uploadId = await uploadBig(f, (p) => setUp({ name: f.name, pct: p.pct }));
        const r = await api.post<{ pages?: number; resources?: number }>(`/publishing/stories/${s.id}/files`, { uploadId, main });
        if (/\.zip$/i.test(f.name)) zipped.push(r);
      }
      onSaved(await api.get(`/publishing/stories/${s.id}`));
      const pages = zipped.reduce((n, r) => n + (r.pages ?? 0), 0); const res = zipped.reduce((n, r) => n + (r.resources ?? 0), 0) + files.length - zipped.length;
      toast(main ? (pages ? `Story added: ${pages} pages, read page by page${res ? ` · ${res} resource${res === 1 ? '' : 's'}` : ''}` : `Story file added${res ? ` · ${res} resource${res === 1 ? '' : 's'}` : ''}`)
        : `${res} resource${res === 1 ? '' : 's'} added`);
    } catch (e: any) { toast(e.message, 'err'); } finally { setUp(null); }
  };
  const patch = async (rid: string, d: any) => { try { onSaved(await api.patch(`/publishing/story-resources/${rid}`, d)); } catch (e: any) { toast(e.message, 'err'); } };
  const move = async (i: number, by: number) => {
    const rest = list.filter((r) => !r.isMain); const j = rest.findIndex((r) => r.id === list[i].id); const k = j + by;
    if (k < 0 || k >= rest.length) return;
    [rest[j], rest[k]] = [rest[k], rest[j]];
    onSaved(await api.put(`/publishing/stories/${s.id}/order`, { ids: rest.map((r) => r.id) }));
  };
  const usable = (games.data ?? []).filter((g) => g.published && (g.categories ?? []).length && !list.some((r) => r.gameId === g.id));
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold text-slate-900">Story and resources</h2>
      {!list.some((r) => r.isMain) && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Add the story itself first: an MP4 video (best: opens fast everywhere), an SWF, a PDF book or slides — or a zip of a story in parts (units / parts as SWF files) or an app (.app) folder.</div>}
      <ul className="space-y-2">
        {list.map((r, i) => { const k = KIND[kindOf(r)]; const Icon = k.icon; return (
          <li key={r.id} className={cn('flex items-center gap-2 rounded-lg border p-2', r.isMain ? 'border-emerald-300 bg-emerald-50/50' : 'border-slate-200')}>
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><Icon className="size-5" /></span>
            <div className="min-w-0 flex-1">
              <input defaultValue={r.title} aria-label="Title" disabled={r.isMain} onBlur={(e) => e.target.value.trim() && e.target.value !== r.title && patch(r.id, { title: e.target.value })}
                className="w-full truncate rounded bg-transparent px-1 font-medium text-slate-900 hover:bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-brand-400 disabled:hover:bg-transparent" />
              <p className="truncate px-1 text-xs text-slate-500" title={r.fileName ?? ''}>{k.label}{r.size ? ` · ${fmtBytes(Number(r.size))}` : ''}</p>
            </div>
            {r.isMain ? <Badge tone="PUBLISHED">Story</Badge> : <>
              <button title={r.audience === 'TEACHER' ? 'Teachers only — click to show students too' : 'Teachers and students — click for teachers only'} onClick={() => patch(r.id, { audience: r.audience === 'TEACHER' ? 'ALL' : 'TEACHER' })}
                className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium', r.audience === 'TEACHER' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600')}>
                {r.audience === 'TEACHER' ? <><Lock className="size-3" />Teachers</> : <><Users className="size-3" />Everyone</>}</button>
              {r.assetId && ['VIDEO', 'SWF', 'PDF', 'SLIDES', 'AUDIO'].includes(kindOf(r)) && <button title="Make this the story" onClick={() => patch(r.id, { main: true })} className="rounded p-1 text-slate-400 hover:text-amber-500"><Star className="size-4" /></button>}
              <button title="Up" onClick={() => move(i, -1)} className="rounded p-1 text-slate-400 hover:text-slate-700"><ArrowUp className="size-4" /></button>
              <button title="Down" onClick={() => move(i, 1)} className="rounded p-1 text-slate-400 hover:text-slate-700"><ArrowDown className="size-4" /></button>
            </>}
            {r.assetId && <a href={viewHref(r)} target="_blank" rel="noreferrer" title="Open" className="rounded p-1 text-slate-400 hover:text-brand-700"><Eye className="size-4" /></a>}
            {r.packageId && <Link href={`/admin/stories/${s.id}/view`} title="Open" className="rounded p-1 text-slate-400 hover:text-brand-700"><Eye className="size-4" /></Link>}
            <button title="Remove" onClick={async () => onSaved(await api.del(`/publishing/story-resources/${r.id}`))} className="rounded p-1 text-slate-400 hover:text-red-600"><Trash2 className="size-4" /></button>
          </li>); })}
      </ul>
      {up && <div className="rounded-lg bg-brand-50 p-2 text-sm text-brand-800">Uploading {up.name} … {up.pct}%<div className="mt-1 h-1.5 rounded bg-brand-100"><div className="h-full rounded bg-brand-600" style={{ width: `${up.pct}%` }} /></div></div>}
      <input ref={mainInput} type="file" accept={MAIN_ACCEPT} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) send([f], true); }} />
      <input ref={moreInput} type="file" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) send(f, false); }} />
      <div className="grid gap-2 sm:grid-cols-2">
        <button disabled={!!up} onClick={() => mainInput.current?.click()} className="focus-ring rounded-xl border-2 border-dashed border-brand-300 bg-brand-50/50 p-3 text-center text-sm text-brand-800 hover:bg-brand-50 disabled:opacity-50">
          <Upload className="mx-auto mb-1 size-5" /><b>{list.some((r) => r.isMain) ? 'Replace the story' : 'Upload the story'}</b><br /><span className="text-xs">MP4 video, SWF, PDF, slides, or a zip (story in parts / app)</span></button>
        <button disabled={!!up} onClick={() => moreInput.current?.click()} className="focus-ring rounded-xl border-2 border-dashed border-slate-300 p-3 text-center text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          <Upload className="mx-auto mb-1 size-5" /><b>Add resources</b><br /><span className="text-xs">worksheets, audio, pictures, slides… (several at once, or a zip)</span></button>
      </div>
      {usable.length > 0 && <Select value="" onChange={async (e) => { if (e.target.value) onSaved(await api.post(`/publishing/stories/${s.id}/games`, { gameId: e.target.value })); }} aria-label="Add a game">
        <option value="">🎮 Add a game from the Game library…</option>{usable.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}</Select>}
    </Card>
  );
}

function GradeChips({ grades, value, onChange }: { grades: any[]; value: string[]; onChange: (v: string[]) => void }) {
  const curricula = [...new Set(grades.map((g) => g.curriculum))];
  const name = (id: string) => { const g = grades.find((x) => x.id === id); return g ? `${g.name}${curricula.length > 1 && g.curriculum ? ` · ${g.curriculum}` : ''}` : '?'; };
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1">
        {!value.length ? <span className="rounded-full bg-brand-600 px-2.5 py-0.5 text-xs font-medium text-white">All grades</span>
          : value.map((id) => <span key={id} className="inline-flex items-center gap-1 rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-medium text-brand-800">{name(id)}
            <button type="button" aria-label="Remove grade" onClick={() => onChange(value.filter((x) => x !== id))}><X className="size-3" /></button></span>)}
      </div>
      <Select value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])} aria-label="Add a grade" className="h-9 text-sm">
        <option value="">{value.length ? '+ Add a grade…' : 'Only some grades? Choose…'}</option>
        {curricula.map((c) => <optgroup key={c} label={c || 'Other'}>{grades.filter((g) => g.curriculum === c && !value.includes(g.id)).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</optgroup>)}
      </Select>
    </div>
  );
}

function Access({ s, opts, onSaved }: { s: any; opts: any; onSaved: (s: any) => void }) {
  const toast = useToast();
  const [all, setAll] = useState<boolean>(s.allSchools); const [grades, setGrades] = useState<string[]>(s.gradeIds ?? []);
  const [schools, setSchools] = useState<{ schoolId: string; gradeIds: string[] }[]>(s.access.map((a: any) => ({ schoolId: a.schoolId, gradeIds: a.gradeIds })));
  const [busy, setBusy] = useState(false);
  const name = (id: string) => opts.schools.find((x: any) => x.id === id)?.name ?? '?';
  const save = async () => {
    setBusy(true);
    try { onSaved(await api.put(`/publishing/stories/${s.id}/access`, { allSchools: all, gradeIds: grades, schools: all ? [] : schools })); toast(s.published ? 'Saved — the schools see it now' : 'Saved — publish the story so the schools can use it'); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const left = opts.schools.filter((x: any) => !schools.some((y) => y.schoolId === x.id));
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold text-slate-900">Who can use it</h2>
      <label className="flex items-center gap-2 text-sm"><input type="radio" checked={all} onChange={() => setAll(true)} /> All schools</label>
      <label className="flex items-center gap-2 text-sm"><input type="radio" checked={!all} onChange={() => setAll(false)} /> Chosen schools</label>
      <Field label={all ? 'For the grades' : 'Grades (when a school has none of its own below)'}><GradeChips grades={opts.grades} value={grades} onChange={setGrades} /></Field>
      {!all && <div className="space-y-2">
        {schools.map((x, i) => <div key={x.schoolId} className="rounded-lg border border-slate-200 p-2">
          <div className="mb-1 flex items-center justify-between"><b className="text-sm text-slate-800">{name(x.schoolId)}</b>
            <button onClick={() => setSchools(schools.filter((_, j) => j !== i))} className="text-slate-400 hover:text-red-600" aria-label="Remove school"><Trash2 className="size-4" /></button></div>
          <GradeChips grades={opts.grades} value={x.gradeIds} onChange={(v) => setSchools(schools.map((y, j) => (j === i ? { ...y, gradeIds: v } : y)))} />
          {!x.gradeIds.length && grades.length > 0 && <p className="mt-1 text-xs text-slate-500">Uses the grades above.</p>}
        </div>)}
        {left.length > 0 && <Select value="" onChange={(e) => e.target.value && setSchools([...schools, { schoolId: e.target.value, gradeIds: [] }])} aria-label="Add a school">
          <option value="">+ Add a school…</option>{left.map((x: any) => <option key={x.id} value={x.id}>{x.name}{x.isDemo ? ' (demo)' : ''}</option>)}</Select>}
      </div>}
      <div className="flex justify-end"><Button loading={busy} onClick={save}>Save access</Button></div>
      <div className="rounded-lg bg-brand-50 p-3 text-sm text-brand-900">Stories are extra reading. They are not part of any curriculum, need no subject, and don’t use book licences.</div>
      {s.usedBy?.length > 0 && <div><p className="mb-1 text-sm font-medium text-slate-700">Turned on by schools</p>
        <ul className="space-y-0.5 text-sm text-slate-600">{s.usedBy.map((u: any, i: number) => <li key={i}>{u.school} · {u.grade}{u.classes ? ` (${u.classes} class${u.classes === 1 ? '' : 'es'})` : ''}</li>)}</ul></div>}
    </Card>
  );
}

/**
 * A story pack's levels and items: the publisher names the levels and puts each item in its section and level
 * (the zip was sorted by its folder and file names; this is for what the names did not tell).
 */
function PackEditor({ s, onSaved }: { s: any; onSaved: (s: any) => void }) {
  const toast = useToast();
  const items: any[] = (s.resourcesList ?? []).filter((r: any) => r.level != null);
  const levels: { n: number; title: string }[] = s.levels ?? [];
  const patch = async (rid: string, d: any) => { try { onSaved(await api.patch(`/publishing/story-resources/${rid}`, d)); } catch (e: any) { toast(e.message, 'err'); } };
  const rename = async (n: number, title: string) => { try { onSaved(await api.put(`/publishing/stories/${s.id}/levels`, { levels: [{ n, title }] })); toast('Level renamed'); } catch (e: any) { toast(e.message, 'err'); } };
  const open = async (r: any) => {
    if (r.assetId) { window.open(viewHref(r), '_blank'); return; }
    try { const o = await api.get<{ url: string }>(`/story-resources/${r.id}/open`); window.open(o.url, '_blank'); } catch (e: any) { toast(e.message, 'err'); }
  };
  const nextLevel = Math.max(0, ...levels.map((l) => l.n)) + 1;
  return (
    <Card className="space-y-4 p-4">
      <div>
        <h2 className="font-semibold text-slate-900">Story pack · {levels.length} {levels.length === 1 ? 'level' : 'levels'}</h2>
        <p className="text-sm text-slate-500">Sorted from the zip's folders and file names. Put anything in the right section or level here. The pack's own logo, start, end and menu files are under “Left out”: the story opens and ends with your logo instead. Teachers choose when each level opens for their class.</p>
      </div>
      {levels.map((l) => { const mine = items.filter((r) => r.level === l.n); return (
        <section key={l.n} className="rounded-xl border border-slate-200">
          <header className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-600 text-sm font-bold text-white">{l.n}</span>
            <input defaultValue={l.title} aria-label={`Name of level ${l.n}`} onBlur={(e) => e.target.value.trim() && e.target.value !== l.title && rename(l.n, e.target.value)}
              className="min-w-0 flex-1 rounded bg-transparent px-1 font-semibold text-slate-900 hover:bg-white focus:bg-white focus:outline-none focus:ring-1 focus:ring-brand-400" />
            <span className="text-xs text-slate-500">{mine.filter((r) => r.section !== 'HIDDEN').length} items</span>
          </header>
          <ul className="divide-y divide-slate-100">
            {[...SECTION_ORDER, 'HIDDEN'].flatMap((sec) => mine.filter((r) => r.section === sec)).map((r) => (
              <li key={r.id} className={cn('flex flex-wrap items-center gap-2 px-3 py-1.5', r.section === 'HIDDEN' && 'bg-slate-50 text-slate-400')}>
                <span className="w-6 text-center" aria-hidden>{SECTION[r.section]?.emoji}</span>
                <input defaultValue={r.title} aria-label="Title" onBlur={(e) => e.target.value.trim() && e.target.value !== r.title && patch(r.id, { title: e.target.value })}
                  className="min-w-40 flex-1 truncate rounded bg-transparent px-1 text-sm font-medium text-slate-900 hover:bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-brand-400" />
                <span className="hidden text-xs text-slate-400 md:inline" title={r.path ?? r.fileName}>{(r.ext ?? '').toUpperCase()}</span>
                <select value={r.section} onChange={(e) => patch(r.id, { section: e.target.value })} aria-label="Section" className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-sm">
                  {[...SECTION_ORDER, 'HIDDEN'].map((x) => <option key={x} value={x}>{SECTION[x].emoji} {x === 'HIDDEN' ? 'Left out (not shown)' : SECTION[x].one}</option>)}
                </select>
                <select value={r.level} onChange={(e) => patch(r.id, { level: Number(e.target.value) })} aria-label="Level" className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-sm">
                  {levels.map((x) => <option key={x.n} value={x.n}>Level {x.n}</option>)}
                  <option value={nextLevel}>+ New level {nextLevel}</option>
                </select>
                <button title={r.audience === 'TEACHER' ? 'Teachers only — click to show students too' : 'Teachers and students — click for teachers only'} onClick={() => patch(r.id, { audience: r.audience === 'TEACHER' ? 'ALL' : 'TEACHER' })}
                  className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium', r.audience === 'TEACHER' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600')}>
                  {r.audience === 'TEACHER' ? <><Lock className="size-3" />Teachers</> : <><Users className="size-3" />Everyone</>}</button>
                <button title="Open" onClick={() => open(r)} className="rounded p-1 text-slate-400 hover:text-brand-700"><Eye className="size-4" /></button>
                <button title="Remove" onClick={async () => onSaved(await api.del(`/publishing/story-resources/${r.id}`))} className="rounded p-1 text-slate-400 hover:text-red-600"><Trash2 className="size-4" /></button>
              </li>))}
            {!mine.length && <li className="px-3 py-2 text-sm text-slate-500">Nothing in this level.</li>}
          </ul>
        </section>); })}
    </Card>
  );
}
