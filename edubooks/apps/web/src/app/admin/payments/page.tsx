'use client';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, CreditCard, FileImage, Landmark, Link2, School, Wallet } from 'lucide-react';
import { api, fmtDay } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { useMe } from '@/lib/session';
import { Badge, Button, Card, Dialog, EmptyState, Field, Input, PageLoader, Select, Tabs, Textarea, cn } from '@/components/ui';
import { PageHeader, Stat, Table, Td } from '@/components/common';
import { useToast } from '@/components/ui/toast';
import { METHOD_LABEL, PayBadge, Switch } from '@/components/story-shop';

/** Story and book payments from parents (and stories schools gave to their students), the books parents can buy, and the ways to pay. */
export default function PaymentsPage() {
  const [tab, setTab] = useState<'payments' | 'books' | 'settings'>('payments');
  return (
    <div className="space-y-5">
      <PageHeader title="Payments" sub="Parents buying books and stories for their children, and stories schools give to their students. Check bank transfers against your account and approve them." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'payments', label: 'Payments' }, { id: 'books', label: 'Books for parents' }, { id: 'settings', label: 'Ways to pay' }]} />
      {tab === 'payments' ? <PaymentList /> : tab === 'books' ? <ParentBooks /> : <Settings />}
    </div>
  );
}

function PaymentList() {
  const [status, setStatus] = useState('TODO');
  const q = useQuery({ queryKey: ['payments', status], queryFn: () => api.get(`/publishing/payments?status=${status}`) });
  const [rejecting, setRejecting] = useState<any>(null);
  const toast = useToast(); const qc = useQueryClient(); const [busy, setBusy] = useState('');
  const act = async (p: any, what: 'approve' | 'check') => {
    setBusy(p.id);
    try {
      const r = await api.post(what === 'approve' ? `/publishing/payments/${p.id}/approve` : `/shop/purchases/${p.id}/check`, {});
      toast(r.status === 'PAID' ? `${p.reference}: paid — ${p.studentName} has the ${p.kind === 'BOOK' ? 'book' : 'story'}` : `${p.reference}: ${r.status.toLowerCase().replace('_', ' ')}`);
      qc.invalidateQueries({ queryKey: ['payments'] });
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  };
  if (!q.data) return <PageLoader />;
  const t = q.data.totals;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Proofs to check" value={t.proofs} tone={t.proofs ? 'amber' : 'slate'} />
        <Stat label="Waiting for payment" value={t.pending} />
        <Stat label="Given by schools · to bill" value={t.billSchool} />
        <Stat label="Paid in the last 30 days" value={`${t.currency} ${(t.paid30 / 100).toFixed(2)}`} tone="green" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Show" value={status} onChange={(e) => setStatus(e.target.value)} className="w-56">
          <option value="TODO">To do</option><option value="PROOF_SENT">Proof sent</option><option value="PENDING">Waiting for payment</option>
          <option value="BILL_SCHOOL">Given by schools</option><option value="PAID">Paid</option><option value="REJECTED">Not accepted</option>
          <option value="FAILED">Did not go through</option><option value="CANCELLED">Cancelled</option><option value="">All</option>
        </Select>
      </div>
      {!q.data.items.length ? <EmptyState icon={<Wallet className="size-10" />} title="Nothing here">Payments appear when parents buy books or stories, or when schools give shop stories to their students.</EmptyState> : (
        <Table head={['Reference', 'Book or story', 'For', 'Paid by', 'Amount', 'How', 'Status', '']}>
          {q.data.items.map((p: any) => <tr key={p.id} className={cn(p.status === 'PROOF_SENT' && 'bg-amber-50/50')}>
            <Td className="whitespace-nowrap font-mono text-sm">{p.reference}<span className="block font-sans text-xs text-slate-500">{fmtDay(p.createdAt)}</span></Td>
            <Td className="font-medium text-slate-900">{p.kind === 'BOOK' ? '📘 ' : ''}{p.title}{p.kind === 'BOOK' && p.status === 'PAID' && !p.bookGiven && <span className="block text-xs font-normal text-amber-700">Not given yet: add the school year, then press Give the book</span>}</Td>
            <Td>{p.studentName}<span className="block text-xs text-slate-500">{p.schoolName}</span></Td>
            <Td className="text-slate-600">{p.payerName ?? '—'}{p.payerNote && <span className="block max-w-[14rem] text-xs text-slate-500">“{p.payerNote}”</span>}</Td>
            <Td className="font-semibold">{p.amount}</Td>
            <Td className="text-slate-600">{METHOD_LABEL[p.method]}{p.provider ? ` · ${p.provider}` : ''}</Td>
            <Td><PayBadge s={p.status} />{p.reviewNote && <span className="block max-w-[14rem] text-xs text-slate-500">{p.reviewNote}</span>}</Td>
            <Td><div className="flex flex-wrap justify-end gap-1.5">
              {p.hasProof && <a href={`/api/shop/purchases/${p.id}/proof`} target="_blank" rel="noopener noreferrer" className="focus-ring inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-brand-700 hover:bg-brand-50"><FileImage className="size-4" />Proof</a>}
              {p.method === 'CARD' && ['PENDING', 'FAILED'].includes(p.status) && <Button size="sm" variant="secondary" loading={busy === p.id} onClick={() => act(p, 'check')}>Check</Button>}
              {p.kind === 'BOOK' && p.status === 'PAID' && !p.bookGiven && <Button size="sm" loading={busy === p.id} onClick={() => act(p, 'approve')}>Give the book</Button>}
              {['PENDING', 'PROOF_SENT', 'BILL_SCHOOL'].includes(p.status) && <>
                <Button size="sm" loading={busy === p.id} onClick={() => act(p, 'approve')}>{p.method === 'SCHOOL' ? 'School paid' : 'Money received'}</Button>
                <Button size="sm" variant="ghost" disabled={busy === p.id} onClick={() => setRejecting(p)}>Reject</Button></>}
            </div></Td>
          </tr>)}
        </Table>)}
      {rejecting && <Reject p={rejecting} onClose={() => setRejecting(null)} />}
    </div>
  );
}

function Reject({ p, onClose }: { p: any; onClose: () => void }) {
  const [note, setNote] = useState('The money did not arrive in our account');
  const m = useAction(() => api.post(`/publishing/payments/${p.id}/reject`, { note }), { ok: 'Rejected — the parent is told', keys: ['payments'], after: onClose });
  return (
    <Dialog open onOpenChange={onClose} title={`Reject ${p.reference}`} description={`${p.amount} for “${p.title}” (${p.studentName}). The parent sees your reason.`}>
      <div className="space-y-4"><Field label="Reason"><Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={m.isPending} onClick={() => m.mutate()}>Reject</Button></div></div>
    </Dialog>
  );
}

function Section({ icon: Icon, title, sub, on, onToggle, ready, children, admin }: { icon: React.ComponentType<{ className?: string }>; title: string; sub: string; on: boolean; onToggle: (v: boolean) => void; ready?: boolean; children?: React.ReactNode; admin: boolean }) {
  return (
    <Card className="p-5">
      <div className="flex items-start gap-3"><Icon className="mt-0.5 size-5 text-slate-500" />
        <div className="flex-1"><h3 className="font-semibold text-slate-900">{title} {on && (ready ? <Badge tone="PUBLISHED">Ready</Badge> : <Badge tone="DRAFT">Fill in the details</Badge>)}</h3><p className="text-sm text-slate-500">{sub}</p></div>
        <Switch label={title} on={on} onChange={onToggle} disabled={!admin} />
      </div>
      {on && children && <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">{children}</div>}
    </Card>
  );
}

function Settings() {
  const q = useQuery({ queryKey: ['paymentSettings'], queryFn: () => api.get('/publishing/payment-settings') });
  const me = useMe(); const admin = !!me.data?.roles?.includes('PUBLISHER_ADMIN');
  const [d, setD] = useState<any>(null); const [secret, setSecret] = useState('');
  useEffect(() => { if (q.data) setD(q.data); }, [q.data]);
  const save = useAction(() => api.put('/publishing/payment-settings', {
    enabled: d.enabled, currency: d.currency, note: d.note, schoolOn: d.schoolOn, bankOn: d.bankOn, bank: d.bank, linkOn: d.linkOn, link: d.link,
    cardOn: d.cardOn, cardProvider: d.cardProvider, cardConfig: d.cardConfig, ...(secret.trim() ? { cardSecret: secret.trim() } : {}),
  }), { ok: 'Saved', keys: ['paymentSettings'], after: (r) => { setD(r); setSecret(''); } });
  const test = useAction(() => api.post('/publishing/payment-settings/test'), { ok: (r) => r.message });
  if (!d) return <PageLoader />;
  const prov = d.cardProvider ? d.providers[d.cardProvider] : null;
  const bank = (k: string, v: string) => setD({ ...d, bank: { ...d.bank, [k]: v } });
  const link = (k: string, v: string) => setD({ ...d, link: { ...d.link, [k]: v } });
  return (
    <form className="max-w-3xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {!admin && <p className="rounded-lg bg-slate-100 p-3 text-sm text-slate-600">Only a publisher admin can change these settings.</p>}
      <Card className="p-5">
        <div className="flex items-start gap-3">
          <div className="flex-1"><h3 className="font-semibold text-slate-900">Online payments</h3>
            <p className="text-sm text-slate-500">The main switch. While it is off — or no way to pay below is ready — parents see: <i>“Online payment is not available yet. Please contact your school, your teacher or the school admin.”</i></p></div>
          <Switch label="Online payments" on={d.enabled} onChange={(v) => setD({ ...d, enabled: v })} disabled={!admin} />
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-[8rem_1fr]">
          <Field label="Currency"><Input value={d.currency} maxLength={3} onChange={(e) => setD({ ...d, currency: e.target.value.toUpperCase() })} /></Field>
          <Field label="Note for parents at checkout" hint="e.g. Prices include 5% VAT"><Input value={d.note} maxLength={1000} onChange={(e) => setD({ ...d, note: e.target.value })} /></Field>
        </div>
        <p className="mt-3 text-sm">{d.ready.length ? <>Parents can pay by: <b>{d.ready.map((m: string) => METHOD_LABEL[m]).join(', ')}</b></> : <span className="text-amber-700">Parents can’t pay online right now.</span>}</p>
      </Card>

      <Section admin={admin} icon={Landmark} title="Bank transfer" sub="Parents transfer to your company account with the payment reference, then send a photo of the receipt. You check your account and approve." on={d.bankOn} onToggle={(v) => setD({ ...d, bankOn: v })} ready={d.ready.includes('BANK')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Account name"><Input value={d.bank.accountName} onChange={(e) => bank('accountName', e.target.value)} placeholder="Your company name as on the account" /></Field>
          <Field label="Bank"><Input value={d.bank.bankName} onChange={(e) => bank('bankName', e.target.value)} placeholder="Emirates NBD" /></Field>
          <Field label="IBAN" hint="AE + 21 digits"><Input value={d.bank.iban} onChange={(e) => bank('iban', e.target.value)} placeholder="AE07 0331 2345 6789 0123 456" /></Field>
          <Field label="SWIFT / BIC"><Input value={d.bank.swift} onChange={(e) => bank('swift', e.target.value)} placeholder="EBILAEAD" /></Field>
          <Field label="Account number (optional)"><Input value={d.bank.accountNumber} onChange={(e) => bank('accountNumber', e.target.value)} /></Field>
          <Field label="Branch (optional)"><Input value={d.bank.branch} onChange={(e) => bank('branch', e.target.value)} /></Field>
        </div>
        <Field label="Instructions (optional)"><Textarea rows={2} value={d.bank.instructions} onChange={(e) => bank('instructions', e.target.value)} placeholder="Please write the payment reference in the transfer details." /></Field>
      </Section>

      <Section admin={admin} icon={Link2} title="Payment link" sub="A link from your bank or payment app (for example a pay-by-link page). Parents pay there, then send the receipt; you approve." on={d.linkOn} onToggle={(v) => setD({ ...d, linkOn: v })} ready={d.ready.includes('LINK')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Link (https://…)"><Input value={d.link.url} onChange={(e) => link('url', e.target.value)} placeholder="https://" /></Field>
          <Field label="Button name"><Input value={d.link.label} onChange={(e) => link('label', e.target.value)} placeholder="Pay by link" /></Field>
        </div>
        <Field label="Instructions (optional)"><Textarea rows={2} value={d.link.instructions} onChange={(e) => link('instructions', e.target.value)} placeholder="Enter the payment reference as the description." /></Field>
      </Section>

      <Section admin={admin} icon={CreditCard} title="Card, Apple Pay and Google Pay" sub="Parents pay on the gateway’s secure page and get the story straight away. You need a merchant account with one of these gateways." on={d.cardOn} onToggle={(v) => setD({ ...d, cardOn: v })} ready={d.ready.includes('CARD')}>
        <Field label="Gateway"><Select value={d.cardProvider ?? ''} onChange={(e) => { setD({ ...d, cardProvider: e.target.value || null, cardConfig: { sandbox: true } }); setSecret(''); }}>
          <option value="">Choose…</option>{Object.entries(d.providers).map(([k, p]: any) => <option key={k} value={k}>{p.label}</option>)}</Select></Field>
        {prov && <>
          <p className="text-sm text-slate-500">{prov.about}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {prov.fields.map((f: any) => f.secret
              ? <Field key={f.key} label={f.label} hint={d.hasSecret && d.cardProvider === q.data?.cardProvider ? `Saved (${d.secretHint}). Leave empty to keep it.` : f.hint}>
                  <Input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={d.hasSecret && d.cardProvider === q.data?.cardProvider ? '••••••••' : ''} /></Field>
              : <Field key={f.key} label={f.label} hint={f.hint}><Input value={d.cardConfig?.[f.key] ?? ''} onChange={(e) => setD({ ...d, cardConfig: { ...d.cardConfig, [f.key]: e.target.value } })} /></Field>)}
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700"><Switch label="Test mode" on={!!d.cardConfig?.sandbox} onChange={(v) => setD({ ...d, cardConfig: { ...d.cardConfig, sandbox: v } })} disabled={!admin} />
            Test mode (sandbox: no real money). Turn it off when the gateway has approved your account.</label>
          <div className="flex flex-wrap items-center gap-2"><Button type="button" variant="secondary" size="sm" disabled={!admin || !q.data?.hasSecret} loading={test.isPending} onClick={() => test.mutate()}>Test the saved keys</Button>
            <span className="text-xs text-slate-500">The key is stored encrypted and is never shown again.</span></div>
        </>}
      </Section>

      <Section admin={admin} icon={School} title="Ask the school" sub="Students and parents can ask their school for a story. The school admin gives it, and the story appears here for you to bill the school." on={d.schoolOn} onToggle={(v) => setD({ ...d, schoolOn: v })} ready />

      {admin && <div className="sticky bottom-4 flex justify-end"><Button loading={save.isPending}>Save</Button></div>}
    </form>
  );
}

/** Which books parents can buy online, and their price (in the payment currency). Only publisher admins change it. */
function ParentBooks() {
  const q = useQuery({ queryKey: ['parentBooks'], queryFn: () => api.get<any>('/publishing/parent-books') });
  const me = useMe().data as any; const canEdit = !!me?.roles?.includes('PUBLISHER_ADMIN');
  const [filter, setFilter] = useState(''); const [onlyOn, setOnlyOn] = useState(false);
  if (!q.data) return <PageLoader />;
  const d = q.data; const f = filter.trim().toLowerCase();
  const list = d.books.filter((b: any) => (!onlyOn || b.on) && (!f || `${b.name} ${b.sku} ${b.grade ?? ''}`.toLowerCase().includes(f)));
  const selling = d.books.filter((b: any) => b.on).length;
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-start gap-3 p-4"><BookOpen className="mt-0.5 size-5 shrink-0 text-brand-600" />
        <div className="min-w-0 flex-1 space-y-1 text-sm text-slate-600">
          <p className="font-semibold text-slate-900">Parents can buy these books for their child</p>
          <p>Turn a book on and set its price. Parents see it under <b>Books</b>. When the payment is received, the child gets the book at once, for the school year (as a one-seat licence of their school, marked “bought by a parent”).</p>
          {!d.online && <p className="font-medium text-amber-700">Online payment is off. Turn on a way to pay under “Ways to pay”: until then parents see the books with the message that online payment is not available yet.</p>}
        </div>
        <Badge tone={selling ? 'PUBLISHED' : 'neutral'}>{selling} on sale</Badge>
      </Card>
      <div className="flex flex-wrap items-center gap-3">
        <Input aria-label="Find a book" placeholder="Find a book…" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-64" />
        <label className="flex items-center gap-2 text-sm text-slate-700"><Switch on={onlyOn} onChange={setOnlyOn} label="Only books on sale" />Only books on sale</label>
      </div>
      {!list.length ? <EmptyState icon={<BookOpen className="size-10" />} title="No books">{d.books.length ? 'No book matches.' : 'Books appear here when they have an active product version (Products & Bundles).'}</EmptyState> : (
        <Table head={['Book', 'Grade', 'School price', `Price for parents (${d.currency})`, 'Sold', 'On sale']}>
          {list.map((b: any) => <BookRow key={b.id} b={b} currency={d.currency} canEdit={canEdit} />)}
        </Table>)}
    </div>
  );
}

function BookRow({ b, currency, canEdit }: { b: any; currency: string; canEdit: boolean }) {
  const qc = useQueryClient(); const toast = useToast();
  const [price, setPrice] = useState(b.priceCents ? (b.priceCents / 100).toFixed(2) : ''); const [busy, setBusy] = useState(false);
  useEffect(() => { setPrice(b.priceCents ? (b.priceCents / 100).toFixed(2) : ''); }, [b.priceCents]);
  const cents = price.trim() ? Math.round(Number(price) * 100) : null;
  const valid = cents === null || (Number.isFinite(cents) && cents >= 0);
  const save = async (on: boolean) => {
    if (!valid) { toast('Enter the price as a number, e.g. 45.00', 'err'); return; }
    setBusy(true);
    try { await api.put(`/publishing/parent-books/${b.id}`, { on, priceCents: cents }); toast(on ? `“${b.name}” is on sale to parents` : `“${b.name}” saved`); qc.invalidateQueries({ queryKey: ['parentBooks'] }); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const changed = cents !== (b.priceCents ?? null);
  return (
    <tr>
      <Td className="font-medium text-slate-900">{b.name}<span className="block text-xs font-normal text-slate-500">{b.sku}{b.bundle ? ' · bundle' : ''}</span></Td>
      <Td className="text-slate-600">{b.grade ?? '—'}</Td>
      <Td className="whitespace-nowrap text-slate-600">{b.schoolPrice != null ? `${b.schoolCurrency} ${(b.schoolPrice / 100).toFixed(2)}` : '—'}</Td>
      <Td><div className="flex items-center gap-2">
        <Input aria-label={`Price for parents: ${b.name}`} inputMode="decimal" className={cn('h-9 w-28', !valid && 'border-red-400')} placeholder="0.00" value={price} disabled={!canEdit} onChange={(e) => setPrice(e.target.value)} />
        {canEdit && changed && <Button size="sm" variant="secondary" loading={busy} onClick={() => save(b.on && !!cents)}>Save</Button>}
      </div></Td>
      <Td>{b.sold}</Td>
      <Td><Switch on={b.on} disabled={!canEdit || busy} label={`Sell “${b.name}” to parents`} onChange={(v) => save(v)} /></Td>
    </tr>
  );
}
