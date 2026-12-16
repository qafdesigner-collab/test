'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FlaskConical, RefreshCw, Trash2 } from 'lucide-react';
import { api, ApiError, fmtDate } from '@/lib/api';
import { PageHeader } from '@/components/common';
import { Badge, Button, Card, Dialog, ErrorBox, Field, Input, PageLoader } from '@/components/ui';
import { useToast } from '@/components/ui/toast';

const LABELS: Record<string, string> = { school: 'schools', book_packages: 'book packages', products: 'products', game_activities: 'games', training_courses: 'training course', digital_assets: 'sample files' };

export default function DemoDataPage() {
  const q = useQuery({ queryKey: ['demo'], queryFn: () => api.get<any>('/system/demo') });
  const qc = useQueryClient(); const toast = useToast();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null); const [removing, setRemoving] = useState<null | 'remove' | 'update'>(null);
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <PageLoader />;
  const d = q.data;
  const load = async () => {
    setBusy(true); setErr(null);
    try { qc.setQueryData(['demo'], await api.post('/system/demo/load', {})); qc.invalidateQueries(); toast('Demo data loaded'); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-6">
      <PageHeader title="Demo data" sub="Fill the system with sample schools, books, students and activity to try everything out — then remove it all with one click before you go live." />
      <Card className="space-y-4 p-5">
        <div className="flex items-start gap-3">
          <FlaskConical className="mt-0.5 size-6 text-brand-600" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2"><h2 className="font-semibold text-slate-900">Status</h2><Badge tone={d.loaded ? 'info' : 'neutral'}>{d.loaded ? 'Demo data is loaded' : 'No demo data'}</Badge></div>
            {d.loaded ? <p className="mt-1 text-sm text-slate-700">Loaded {fmtDate(d.loadedAt)}: {Object.entries(d.counts).map(([k, n]) => `${n} ${LABELS[k] ?? k}`).join(', ')}, plus everything inside the demo schools (classes, students, parents, homework, attendance, exams, messages…).</p>
              : <p className="mt-1 text-sm text-slate-700">Loading adds 3 demo schools (codes <b>DEMO1</b>, <b>DEMO2</b>, <b>DEMO3</b>) with teachers, students and a parent, 5 sample books marked “(Demo)”, products and licences, games, a class with homework, attendance, a timetable, an exam with results, messages, announcements, a live lesson and a training course. Your real schools, books and settings are not changed.</p>}
          </div>
        </div>
        {err ? <ErrorBox error={err} /> : null}
        <div className="flex flex-wrap gap-2">
          {!d.loaded ? <Button loading={busy} onClick={load}><FlaskConical className="size-4" />Load demo data</Button>
            : <>
              <Button onClick={() => setRemoving('update')}><RefreshCw className="size-4" />Update demo data</Button>
              <Button variant="secondary" className="text-red-700" onClick={() => setRemoving('remove')}><Trash2 className="size-4" />Remove all demo data</Button>
            </>}
        </div>
        {d.loaded && <p className="text-xs text-slate-600"><b>Update demo data</b> replaces the demo data with the newest sample content of this version (new features included). Changes made inside the demo schools are lost; your real schools stay as they are.</p>}
      </Card>
      {d.loaded && <Card className="overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-3"><h2 className="font-semibold text-slate-900">Demo sign-ins</h2><p className="text-xs text-slate-600">Use these on the sign-in page (tab “School”) to see each portal. Your own publisher sign-in shows the demo books, schools and sales too.</p></div>
        <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">Who</th><th className="px-4 py-2">School code</th><th className="px-4 py-2">Username</th><th className="px-4 py-2">Password</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{d.logins.map((l: any) => <tr key={l.who}><td className="px-4 py-2 font-medium">{l.who}</td><td className="px-4 py-2 font-mono">{l.school}</td><td className="px-4 py-2 font-mono">{l.username}</td><td className="px-4 py-2 font-mono">{l.password}</td></tr>)}</tbody></table>
      </Card>}
      <SalesSchools />
      {removing && <RemoveDialog mode={removing} onClose={() => setRemoving(null)} onDone={(r) => { qc.invalidateQueries(); qc.setQueryData(['demo'], r); toast(removing === 'update' ? 'Demo data updated. Now press “Update all demo schools” below for the sales team.' : 'All demo data has been removed'); setRemoving(null); }} />}
    </div>
  );
}

/** The demo schools of the sales team (and the super admin's own): one click gives them the newest sample content. */
function SalesSchools() {
  const q = useQuery({ queryKey: ['demo', 'sales'], queryFn: () => api.get<any[]>('/system/demo/sales-schools') });
  const toast = useToast(); const qc = useQueryClient();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null); const [done, setDone] = useState<{ name: string; added: string[]; books: string[]; error?: string }[] | null>(null);
  const list = q.data ?? [];
  const run = async () => {
    setBusy(true); setErr(null); setDone(null);
    try {
      // first the trial licences for new books (saved), then the sample content that uses them
      const b = await api.post<{ schools: { name: string; books: string[] }[] }>('/system/demo/sales-schools/books');
      const r = await api.post<{ schools: { name: string; added: string[]; error?: string }[]; list: any[] }>('/system/demo/sales-schools/update');
      qc.setQueryData(['demo', 'sales'], r.list);
      setDone(r.schools.map((x) => ({ ...x, books: b.schools.find((y) => y.name === x.name)?.books ?? [] })));
      toast(r.schools.some((x) => x.error) ? 'Some demo schools could not be updated' : 'The sales demo schools are up to date');
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-slate-900">Demo schools of the sales team</h2>
          <p className="text-xs text-slate-600">Each sales person (and you) has an own demo school under <b>My demo school</b>. Update them all to give them the newest sample content: trial licences for new books, a full class of 20 children, attendance, exams and term results, seating plans, puzzle, matching and memory games, rewards and more. Only what a school does not have yet is added — nothing the sales team made is changed or removed.</p>
        </div>
        <Button loading={busy} disabled={!list.length} onClick={run}><RefreshCw className="size-4" />Update all {list.length || ''} demo school{list.length === 1 ? '' : 's'}</Button>
      </div>
      {err ? <div className="p-4"><ErrorBox error={err} /></div> : null}
      {q.error ? <div className="p-4"><ErrorBox error={q.error} /></div> : !list.length ? <p className="px-5 py-4 text-sm text-slate-600">No sales demo schools yet. A sales person makes one under <b>My demo school</b>.</p> : (
        <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="px-4 py-2">School</th><th className="px-4 py-2">Sales person</th><th className="px-4 py-2">Code</th><th className="px-4 py-2">Children</th><th className="px-4 py-2">Newest content</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{list.map((sc: any) => { const r = done?.find((x) => x.name === sc.name); return (
            <tr key={sc.id}><td className="px-4 py-2 font-medium">{sc.name}</td><td className="px-4 py-2">{sc.owner ?? '—'}</td><td className="px-4 py-2 font-mono">{sc.code}</td><td className="px-4 py-2">{sc.children}</td>
              <td className="px-4 py-2">{r?.error ? <Badge tone="danger">{r.error}</Badge> : r ? <span className="text-xs text-slate-700">{[...(r.books.length ? [`${r.books.length} new book(s)`] : []), ...r.added].join(', ') || 'Already up to date'}</span>
                : sc.games && sc.children >= 10 ? <Badge tone="PUBLISHED">Up to date</Badge> : <Badge tone="DRAFT">Needs update</Badge>}</td></tr>); })}</tbody></table>)}
    </Card>
  );
}

type InUse = { schoolId: string; school: string; what: string | null };

function RemoveDialog({ mode, onClose, onDone }: { mode: 'remove' | 'update'; onClose: () => void; onDone: (r: any) => void }) {
  const word = mode === 'update' ? 'UPDATE' : 'REMOVE';
  const [confirm, setConfirm] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null);
  // real schools that use demo items, and whether the publisher agreed to clear those items there
  const [inUse, setInUse] = useState<InUse[]>([]); const [agreed, setAgreed] = useState<Record<string, boolean>>({});
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      const alsoSchools = inUse.filter((x) => agreed[x.schoolId]).map((x) => x.schoolId);
      onDone(await api.post(`/system/demo/${mode}`, { confirm, alsoSchools }));
    } catch (e) {
      const u = e instanceof ApiError ? (e.data?.inUse as InUse | undefined) : undefined;
      if (u && !inUse.some((x) => x.schoolId === u.schoolId)) setInUse((l) => [...l, u]);
      else setErr(e);
    } finally { setBusy(false); }
  };
  const waiting = inUse.some((x) => !agreed[x.schoolId]);
  return (
    <Dialog open onOpenChange={onClose} title={mode === 'update' ? 'Update the demo data?' : 'Remove all demo data?'}
      description={mode === 'update'
        ? 'The old demo data is removed and the newest sample data is loaded in its place, so the demo schools show every new feature. Anything you changed inside the demo schools is lost. Your real data stays as it is.'
        : 'This deletes the demo schools and everything in them (users, classes, homework, marks, messages…), the demo books, products, games and training course. Your real data stays as it is. This cannot be undone.'}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); go(); }}>
        {inUse.map((x) => (
          <div key={x.schoolId} className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <p className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" /><span>The real school <b>{x.school}</b> is using demo items{x.what ? <> ({x.what})</> : null}, so nothing was removed yet.</span></p>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={!!agreed[x.schoolId]} onChange={(e) => setAgreed((a) => ({ ...a, [x.schoolId]: e.target.checked }))} />
              <span>Also remove the demo items from <b>{x.school}</b>: its licences, seats and books that come from demo products. The school, its users and its own data stay.</span>
            </label>
          </div>
        ))}
        <Field label={`Type ${word} to confirm`}><Input autoFocus value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
        {!inUse.length && <p className="text-xs text-slate-600">If a real school has started using a demo item (for example, a demo product or licence), you are told which school and can choose to remove those demo items there too.</p>}
        {err ? <ErrorBox error={err} /> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={confirm !== word || waiting} className={mode === 'remove' ? 'bg-red-600 hover:bg-red-700' : undefined}>
            {mode === 'update' ? 'Update demo data' : 'Remove demo data'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
