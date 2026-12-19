'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Eye, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { api, downloadCsv } from '@/lib/api';
import { Badge, Button, Card, Dialog, Field, Input, PageLoader, cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { PageHeader, Table, Td } from '@/components/common';
import { AgreementDoc } from '@/components/agreement';

const COURTS: Record<string, string> = { ONSHORE: 'Courts of the emirate (onshore)', DIFC: 'DIFC Courts (Dubai International Financial Centre)', ADGM: 'ADGM Courts (Abu Dhabi Global Market)' };
const STATE: Record<string, { label: string; tone: string }> = { SIGNED: { label: '✅ Signed', tone: 'PUBLISHED' }, OLD: { label: '🔁 Older version', tone: 'DRAFT' }, PENDING: { label: '⏳ Not signed', tone: 'danger' }, DEMO: { label: 'Demo (not needed)', tone: 'neutral' } };

/** Super admin: the UAE school service agreement — settings, preview and which schools have signed. */
export default function AdminAgreement() {
  const qc = useQueryClient(); const toast = useToast();
  const s = useQuery({ queryKey: ['agreementSettings'], queryFn: () => api.get<any>('/agreement/settings') });
  const list = useQuery({ queryKey: ['agreementSchools'], queryFn: () => api.get<any>('/agreement/schools') });
  const [f, setF] = useState<any>(null); const [busy, setBusy] = useState(false); const [preview, setPreview] = useState(false); const [filter, setFilter] = useState('ALL');
  useEffect(() => { if (s.data) setF({ required: s.data.required, emirate: s.data.emirate, courts: s.data.courts, extra: s.data.extra }); }, [s.data]);
  if (!s.data || !list.data || !f) return <PageLoader />;
  const d = s.data; const schools = list.data.schools;
  const textChange = f.emirate !== d.emirate || f.courts !== d.courts || f.extra.trim() !== d.extra.trim();
  const save = async () => {
    if (textChange && !confirm('This makes a new version of the agreement. Every school’s administrator will be asked to accept it again. Continue?')) return;
    setBusy(true);
    try { await api.put('/agreement/settings', f); toast('Saved'); qc.invalidateQueries({ queryKey: ['agreementSettings'] }); qc.invalidateQueries({ queryKey: ['agreementSchools'] }); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const count = (st: string) => schools.filter((x: any) => x.state === st).length;
  const shown = schools.filter((x: any) => filter === 'ALL' || x.state === filter);
  const csv = () => downloadCsv('school-agreements.csv', schools.map((x: any) => ({ school: x.name, code: x.code, status: STATE[x.state].label.replace(/^\S+ /, ''), version: x.last?.version ?? '', signedBy: x.last ? `${x.last.signerName} (${x.last.signerTitle})` : '', signedAt: x.last?.acceptedAt ?? '' })));
  return (
    <div className="space-y-6">
      <PageHeader title="School agreement (UAE)" sub="Each school’s administrator reads and accepts this service agreement before using the school area. Every acceptance is kept unchanged as evidence.">
        <Button variant="secondary" onClick={() => setPreview(true)}><Eye className="size-4" />Read the agreement</Button>
      </PageHeader>
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <b>⚖️ Have it checked by a UAE lawyer.</b> The agreement is a careful template based on UAE federal law (personal data PDPL 45/2021, child rights “Wadeema’s Law” 3/2016, cybercrime 34/2021, copyright 38/2021, electronic transactions 46/2021, VAT 8/2017), written for this platform’s features. It is not legal advice; a lawyer licensed in the UAE should review it for your company before you rely on it. Your company details (legal name, trade licence number, address, e-mail) come from <Link href="/admin/company" className="font-medium underline">Company &amp; Currency</Link>.
      </div>
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2"><h2 className="mr-auto font-semibold text-slate-900">Settings</h2><Badge tone="info">Current version {d.version}</Badge></div>
        <label className="flex cursor-pointer items-start gap-2.5 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-indigo-600" checked={f.required} onChange={(e) => setF({ ...f, required: e.target.checked })} />
          <span><b>School admins must accept it</b> before they can use the school area (demo schools never have to).</span></label>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Emirate (governing law and courts)"><select className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm" value={f.emirate} onChange={(e) => setF({ ...f, emirate: e.target.value })}>
            {d.emirates.map((x: string) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Disputes are decided by" hint={d.edited ? 'You edited the text: change the courts in clause 19 of the text below' : undefined}><select disabled={d.edited} className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm" value={f.courts} onChange={(e) => setF({ ...f, courts: e.target.value })}>
            {Object.entries(COURTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        </div>
        <Field label="Additional terms (optional)" hint="Added as clause 21. Leave an empty line between paragraphs.">
          <textarea className="min-h-28 w-full rounded-lg border border-slate-300 p-3 text-sm" maxLength={20000} value={f.extra} onChange={(e) => setF({ ...f, extra: e.target.value })} placeholder="For example: special payment terms, a support phone number, a service level…" /></Field>
        {textChange && <p className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-900">Saving these changes makes version <b>{d.version.replace(/\d+$/, (n: string) => String(Number(n) + 1))}</b>; every school will be asked to accept it again.</p>}
        <div className="flex justify-end"><Button loading={busy} onClick={save}>Save</Button></div>
      </Card>
      <TextEditor d={d} />
      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-2"><h2 className="mr-auto font-semibold text-slate-900">Schools</h2><Button size="sm" variant="ghost" onClick={csv}>Download CSV</Button></div>
        <div className="flex flex-wrap gap-1.5">{['ALL', 'SIGNED', 'PENDING', 'OLD', 'DEMO'].map((k) => (
          <button key={k} type="button" onClick={() => setFilter(k)} className={cn('rounded-full px-3 py-1 text-sm ring-1', filter === k ? 'bg-indigo-600 text-white ring-indigo-600' : 'ring-slate-200 hover:bg-slate-50')}>
            {k === 'ALL' ? `All (${schools.length})` : `${STATE[k].label} (${count(k)})`}</button>))}</div>
        <Table head={['School', 'Status', 'Signed by', 'Date', '']} empty={!shown.length}>
          {shown.map((x: any) => (
            <tr key={x.id}><Td>{x.name} <span className="font-mono text-xs text-slate-500">{x.code}</span></Td><Td><Badge tone={STATE[x.state].tone}>{STATE[x.state].label}</Badge></Td>
              <Td>{x.last ? `${x.last.signerName} · ${x.last.signerTitle}` : '—'}{x.last && x.last.version !== list.data.version && <span className="block text-xs text-slate-500">version {x.last.version}</span>}</Td>
              <Td>{x.last ? new Date(x.last.acceptedAt).toLocaleDateString() : '—'}</Td>
              <Td>{x.last && <Link href={`/agreement/${x.last.id}`} className="text-sm font-medium text-indigo-700 hover:underline">Signed copy ›</Link>}</Td></tr>))}
        </Table>
      </Card>
      <Dialog open={preview} onOpenChange={setPreview} title="School Service Agreement" description="Preview — the school’s name and address are filled in for each school." wide>
        <div className="max-h-[70vh] overflow-y-auto pr-1"><AgreementDoc title={d.title} version={d.version} sections={d.sections} /></div>
      </Dialog>
    </div>
  );
}

type Sec = { title: string; body: string };
const toForm = (x: any[]): Sec[] => x.map((v) => ({ title: v.title, body: v.paragraphs.join('\n\n') }));

/** Edit the whole agreement: every clause's heading and text, add, move or remove clauses, or go back to the standard text. */
function TextEditor({ d }: { d: any }) {
  const qc = useQueryClient(); const toast = useToast();
  const [open, setOpen] = useState(false); const [secs, setSecs] = useState<Sec[]>(() => toForm(d.editable)); const [busy, setBusy] = useState(false);
  useEffect(() => { setSecs(toForm(d.editable)); }, [d.editable]);
  const set = (i: number, v: Partial<Sec>) => setSecs(secs.map((x, j) => (j === i ? { ...x, ...v } : x)));
  const move = (i: number, by: number) => { const n = [...secs]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x); setSecs(n); };
  const refresh = () => { qc.invalidateQueries({ queryKey: ['agreementSettings'] }); qc.invalidateQueries({ queryKey: ['agreementSchools'] }); };
  const save = async () => {
    if (!confirm('Save the edited agreement? It becomes a new version, and every school’s administrator will be asked to accept it again.')) return;
    setBusy(true);
    try { await api.put('/agreement/settings', { custom: secs.map((x) => ({ title: x.title, paragraphs: x.body.split(/\n\s*\n/) })) }); toast('Agreement saved — new version'); refresh(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const reset = async () => {
    if (!confirm('Go back to the standard UAE text? Your edits are removed, and schools will be asked to accept again.')) return;
    setBusy(true);
    try { await api.put('/agreement/settings', { reset: true }); toast('Back to the standard text'); refresh(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  if (!open) return (
    <Card className="flex flex-wrap items-center gap-3 p-5">
      <div className="min-w-0 flex-1"><h2 className="font-semibold text-slate-900">Agreement text</h2>
        <p className="text-sm text-slate-500">{d.edited ? 'You are using your own edited text.' : 'You are using the standard UAE text.'} You can change any clause, add new ones or remove them.</p></div>
      <Button variant="secondary" onClick={() => setOpen(true)}><Pencil className="size-4" />Edit the text</Button>
    </Card>);
  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold text-slate-900">Edit the agreement text</h2>
        {d.edited && <Button size="sm" variant="ghost" loading={busy} onClick={reset}><RotateCcw className="size-4" />Back to the standard text</Button>}
        <Button size="sm" variant="ghost" onClick={() => { setSecs(toForm(d.editable)); setOpen(false); }}>Close</Button>
      </div>
      <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Leave an empty line between paragraphs. These words are filled in for each school: {d.placeholders.map((x: string) => <code key={x} className="mx-0.5 rounded bg-white px-1.5 py-0.5 font-mono text-xs ring-1 ring-slate-200">{x}</code>)}. Your company’s details are already written in — change them here or in Company &amp; Currency.</p>
      <div className="space-y-3">{secs.map((x, i) => (
        <div key={i} className="space-y-2 rounded-xl border border-slate-200 p-3">
          <div className="flex items-center gap-1.5">
            <Input value={x.title} onChange={(e) => set(i, { title: e.target.value })} className="font-semibold" aria-label="Clause heading" />
            <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="size-4" /></Button>
            <Button size="sm" variant="ghost" disabled={i === secs.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="size-4" /></Button>
            <Button size="sm" variant="ghost" className="text-red-600" onClick={() => confirm(`Remove “${x.title}”?`) && setSecs(secs.filter((_, j) => j !== i))} aria-label="Remove clause"><Trash2 className="size-4" /></Button>
          </div>
          <textarea className="min-h-32 w-full rounded-lg border border-slate-300 p-3 text-sm leading-relaxed" value={x.body} onChange={(e) => set(i, { body: e.target.value })} aria-label={`Text of ${x.title}`} />
        </div>))}</div>
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="secondary" onClick={() => setSecs([...secs, { title: `${secs.length + 1}. New clause`, body: '' }])}><Plus className="size-4" />Add a clause</Button>
        <Button loading={busy} onClick={save}>Save the agreement</Button>
      </div>
    </Card>
  );
}
