'use client';
/** The story shop: stories by level for a child, "ask the school", and paying (bank transfer with a proof, a payment link or a card). */
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, CreditCard, Landmark, Link2, School, Upload } from 'lucide-react';
import { api, fmtDay } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { Badge, Button, cn, Dialog, Field, Input, PageLoader, Select, Textarea } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { StoryCover } from '@/components/stories';

export const PAY_STATUS: Record<string, { label: string; tone: string }> = {
  PENDING: { label: 'Waiting for payment', tone: 'DRAFT' },
  PROOF_SENT: { label: 'Proof sent · being checked', tone: 'info' },
  PAID: { label: 'Paid', tone: 'PUBLISHED' },
  REJECTED: { label: 'Not accepted', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'ARCHIVED' },
  FAILED: { label: 'Did not go through', tone: 'danger' },
  BILL_SCHOOL: { label: 'Given by the school · bill the school', tone: 'info' },
};
export const PayBadge = ({ s }: { s: string }) => <Badge tone={PAY_STATUS[s]?.tone ?? 'neutral'}>{PAY_STATUS[s]?.label ?? s}</Badge>;
export const METHOD_LABEL: Record<string, string> = { BANK: 'Bank transfer', LINK: 'Payment link', CARD: 'Card', SCHOOL: 'Through the school' };
const METHOD_ICON: Record<string, React.ComponentType<{ className?: string }>> = { BANK: Landmark, LINK: Link2, CARD: CreditCard };
export const price = (cents: number | null | undefined, cur: string) => (cents ? `${cur} ${(cents / 100).toFixed(2)}` : '');

/** A small on/off switch. */
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={cn('focus-ring relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50', on ? 'bg-emerald-500' : 'bg-slate-300')}>
      <span className={cn('inline-block size-5 rounded-full bg-white shadow transition', on ? 'translate-x-5' : 'translate-x-0.5')} />
    </button>
  );
}

function CopyRow({ label, value, big }: { label: string; value: string; big?: boolean }) {
  const [done, setDone] = useState(false);
  if (!value) return null;
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-2 last:border-0">
      <div className="min-w-0"><p className="text-xs font-medium uppercase text-slate-500">{label}</p>
        <p className={cn('break-all font-mono text-slate-800', big ? 'text-xl font-bold tracking-wider' : 'text-sm')}>{value}</p></div>
      <button type="button" aria-label={`Copy ${label}`} className="focus-ring rounded-lg p-2 text-slate-500 hover:bg-slate-100"
        onClick={() => { navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>
        {done ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}</button>
    </div>
  );
}

/** One payment: how to pay (bank details / link), the reference, and sending the proof. */
export function PurchaseDialog({ purchase, onClose }: { purchase: any; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  const [p, setP] = useState(purchase);
  const [file, setFile] = useState<File | null>(null); const [note, setNote] = useState(''); const [pct, setPct] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['shop'] }); qc.invalidateQueries({ queryKey: ['bookShop'] }); qc.invalidateQueries({ queryKey: ['myPayments'] }); };
  const send = async () => {
    if (!file) return;
    const form = new FormData(); form.append('file', file); if (note.trim()) form.append('note', note.trim());
    setPct(0);
    try { setP(await api.upload(`/shop/purchases/${p.id}/proof`, form, setPct)); toast('Thank you! The proof was sent. You will be told when the payment is checked.'); refresh(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setPct(null); }
  };
  const cancel = useAction(() => api.post(`/shop/purchases/${p.id}/cancel`), { ok: 'Payment cancelled', after: (r) => { setP(r); refresh(); } });
  const open = ['PENDING', 'PROOF_SENT'].includes(p.status);
  return (
    <Dialog open onOpenChange={onClose} title={`${p.title} · ${p.amount}`} description={`For ${p.studentName} · ${METHOD_LABEL[p.method] ?? p.method}`}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2"><PayBadge s={p.status} />{p.paidAt && <span className="text-sm text-slate-500">on {fmtDay(p.paidAt)}</span>}</div>
        {p.reviewNote && p.status === 'REJECTED' && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{p.reviewNote}</p>}
        {p.status === 'PAID' && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{p.kind === 'BOOK' ? (p.bookGiven ? `The book is ready in ${p.studentName}’s books.` : `Thank you. The book will be given to ${p.studentName} shortly.`) : `The story is ready in ${p.studentName}’s stories.`}</p>}
        {open && (p.bank || p.link) && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2">
            <CopyRow label="Payment reference (write it in the transfer)" value={p.reference} big />
            <CopyRow label="Amount" value={p.amount} />
            {p.bank && <>
              <CopyRow label="Account name" value={p.bank.accountName} />
              <CopyRow label="Bank" value={[p.bank.bankName, p.bank.branch].filter(Boolean).join(' · ')} />
              <CopyRow label="IBAN" value={p.bank.iban} />
              <CopyRow label="Account number" value={p.bank.accountNumber} />
              <CopyRow label="SWIFT / BIC" value={p.bank.swift} />
            </>}
          </div>)}
        {open && (p.bank?.instructions || p.link?.instructions) && <p className="whitespace-pre-line text-sm text-slate-600">{p.bank?.instructions || p.link?.instructions}</p>}
        {open && p.link?.url && <a href={p.link.url} target="_blank" rel="noopener noreferrer" className="focus-ring inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"><Link2 className="size-4" />{p.link.label || 'Open the payment page'}</a>}
        {open && (p.method === 'BANK' || p.method === 'LINK') && (
          <div className="space-y-2 rounded-xl border border-dashed border-slate-300 p-4">
            <p className="font-semibold text-slate-800">{p.hasProof ? 'Proof sent ✓ — send another one if needed' : 'After paying, send the proof'}</p>
            <p className="text-sm text-slate-500">A photo or screenshot of the transfer receipt, or its PDF (up to 5 MB).</p>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => fileRef.current?.click()}><Upload className="size-4" />{file ? 'Change file' : 'Choose file'}</Button>
              {file && <span className="truncate text-sm text-slate-600">{file.name}</span>}
            </div>
            <Input placeholder="Note (optional): e.g. paid from my ADCB account" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
            <Button type="button" disabled={!file} loading={pct !== null} onClick={send}>{pct !== null ? `Sending… ${pct}%` : 'Send the proof'}</Button>
          </div>)}
        {p.method === 'CARD' && p.status === 'PENDING' && p.checkoutUrl && <Button type="button" onClick={() => { location.href = p.checkoutUrl; }}><CreditCard className="size-4" />Go to the card payment page</Button>}
        <div className="flex justify-between gap-2 pt-1">
          {open ? <Button type="button" variant="ghost" loading={cancel.isPending} onClick={() => cancel.mutate()}>Cancel this payment</Button> : <span />}
          <Button type="button" variant="secondary" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Choose how to pay for a story (`story`) or a book (`book`), then start the payment. */
export function BuyDialog({ story, book, studentId, childName, pay, onClose, onStarted }: { story?: any; book?: any; studentId: string; childName: string; pay: any; onClose: () => void; onStarted: (p: any) => void }) {
  const [method, setMethod] = useState<string>(pay.methods[0]?.id ?? '');
  const item = book ? { title: book.name, priceCents: book.priceCents } : story;
  const buy = useAction(() => (book ? api.post('/shop/book-purchases', { studentId, productId: book.id, method }) : api.post('/shop/purchases', { studentId, storyId: story.id, method })), {
    keys: ['shop', 'bookShop', 'myPayments'],
    after: (p) => { if (p.method === 'CARD' && p.checkoutUrl) location.href = p.checkoutUrl; else onStarted(p); },
  });
  return (
    <Dialog open onOpenChange={onClose} title={`Buy “${item.title}”`} description={`For ${childName} · ${price(item.priceCents, pay.currency)}`}>
      <div className="space-y-4">
        <div className="space-y-2" role="radiogroup" aria-label="How to pay">
          {pay.methods.map((m: any) => {
            const Icon = METHOD_ICON[m.id] ?? CreditCard;
            return (
              <label key={m.id} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border p-3', method === m.id ? 'border-brand-500 bg-brand-50' : 'border-slate-200 hover:bg-slate-50')}>
                <input type="radio" name="method" className="sr-only" checked={method === m.id} onChange={() => setMethod(m.id)} />
                <Icon className="size-5 text-slate-600" />
                <span className="flex-1"><span className="block font-semibold text-slate-800">{m.label}</span>
                  <span className="text-sm text-slate-500">{m.id === 'BANK' ? 'Transfer to our bank account, then send a photo of the receipt' : m.id === 'LINK' ? 'Pay on the payment page, then send the receipt' : 'Pay now on the secure payment page'}</span></span>
                {method === m.id && <Check className="size-5 text-brand-600" />}
              </label>);
          })}
        </div>
        {pay.note && <p className="whitespace-pre-line text-sm text-slate-500">{pay.note}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={!method} loading={buy.isPending} onClick={() => buy.mutate()}>{method === 'CARD' ? 'Pay now' : 'Continue'}</Button></div>
      </div>
    </Dialog>
  );
}

function AskDialog({ story, studentId, asParent, onClose }: { story: any; studentId: string; asParent: boolean; onClose: () => void }) {
  const [note, setNote] = useState('');
  const ask = useAction(() => api.post('/shop/requests', { studentId, storyId: story.id, note }), { ok: 'Sent to the school', keys: ['shop'], after: onClose });
  return (
    <Dialog open onOpenChange={onClose} title={`Ask the school for “${story.title}”`} description="The school admin will see your request and can give the story through the school.">
      <div className="space-y-4">
        <Field label="Message (optional)"><Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={asParent ? 'e.g. We will pay at the school office' : 'Why would you like this story?'} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="button" loading={ask.isPending} onClick={() => ask.mutate()}>Send request</Button></div>
      </div>
    </Dialog>
  );
}

/** The shop itself. `asParent`: a child picker, buying and the parent's payments; otherwise the student's own "ask my school". */
export function StoryShop({ asParent, kid }: { asParent?: boolean; kid?: boolean }) {
  const [studentId, setStudentId] = useState('');
  const q = useQuery({ queryKey: ['shop', studentId], queryFn: () => api.get(`/shop/stories${studentId ? `?studentId=${studentId}` : ''}`) });
  const [buying, setBuying] = useState<any>(null); const [asking, setAsking] = useState<any>(null); const [showing, setShowing] = useState<any>(null);
  useEffect(() => { if (q.data && !studentId) setStudentId(q.data.studentId); }, [q.data, studentId]);
  if (q.error) return <p className="rounded-xl bg-amber-50 p-4 text-amber-800">{(q.error as Error).message}</p>;
  if (!q.data) return <PageLoader />;
  const d = q.data; const pay = d.pay;
  const child = d.children.find((c: any) => c.id === d.studentId);
  // a child sees only the stories they don't have yet (theirs are on their shelves)
  const levels = kid ? d.levels.map((l: any) => ({ ...l, stories: l.stories.filter((s: any) => !s.owned) })).filter((l: any) => l.stories.length) : d.levels;
  const all = levels.flatMap((l: any) => l.stories);
  if (kid && !all.length) return null;
  return (
    <div className="space-y-6">
      {asParent && d.children.length > 1 && (
        <Field label="Shopping for" className="max-w-xs"><Select value={d.studentId} onChange={(e) => setStudentId(e.target.value)}>{d.children.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>)}
      {asParent && !pay.online && (
        <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900"><School className="size-5 shrink-0" />
          <div><p className="font-semibold">{pay.message}</p>{pay.schoolOn && <p className="mt-1 text-sm">You can still ask {d.school || 'the school'} for a story below.</p>}</div></div>)}
      {!all.length && <p className={cn('rounded-xl bg-white p-8 text-center text-slate-500', kid && 'rounded-[2rem] text-xl font-bold')}>No stories in the shop yet.</p>}
      {kid && <h2 className="text-2xl font-black text-sky-600">🛍️ More stories to ask for</h2>}
      {levels.map((l: any) => (
        <section key={l.level}>
          <h2 className={cn('mb-3 font-bold text-slate-800', kid ? 'text-xl font-black text-sky-700' : 'text-lg')}>{l.level}</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {l.stories.map((s: any) => (
              <div key={s.id} className={cn('flex flex-col overflow-hidden bg-white shadow-sm ring-1 ring-slate-200', kid ? 'rounded-[1.5rem] shadow-md ring-0' : 'rounded-xl')}>
                <StoryCover s={s} className="h-32 w-full" />
                <div className="flex flex-1 flex-col gap-2 p-3">
                  <p className={cn('line-clamp-2 font-bold text-slate-800', kid && 'text-lg font-black')}>{s.title}</p>
                  <p className="text-xs text-slate-500">{[s.pack && 'Story pack', s.language, s.minutes ? `${s.minutes} min` : '', asParent && price(s.priceCents, pay.currency)].filter(Boolean).join(' · ')}</p>
                  <div className="mt-auto flex flex-col gap-1.5">
                    {s.owned ? <Badge tone="PUBLISHED" className="self-start">✓ {asParent ? `${child?.name ?? 'Your child'} has it` : 'You have it'}</Badge>
                      : s.openPurchase ? (asParent ? <Button size="sm" variant="secondary" onClick={async () => setShowing(await api.get(`/shop/purchases/${s.openPurchase.id}`))}>{PAY_STATUS[s.openPurchase.status]?.label}</Button>
                        : <Badge tone="info" className="self-start">Being paid for</Badge>)
                      : s.requestStatus === 'PENDING' ? <Badge tone="info" className="self-start">Asked the school</Badge>
                      : <>
                        {asParent && s.priceCents && pay.online && <Button size="sm" onClick={() => setBuying(s)}>Buy · {price(s.priceCents, pay.currency)}</Button>}
                        {pay.schoolOn && <Button size="sm" variant={asParent && s.priceCents && pay.online ? 'ghost' : 'secondary'} onClick={() => setAsking(s)}>{asParent ? 'Ask the school' : '🙋 Ask my school'}</Button>}
                        {s.requestStatus === 'DECLINED' && <span className="text-xs text-slate-500">The school said no last time</span>}
                      </>}
                  </div>
                </div>
              </div>))}
          </div>
        </section>))}
      {!asParent && !pay.schoolOn && all.length > 0 && <p className="text-sm text-slate-500">Ask your parents, your teacher or the school admin about these stories.</p>}
      {buying && <BuyDialog story={buying} studentId={d.studentId} childName={child?.name ?? ''} pay={pay} onClose={() => setBuying(null)} onStarted={(p) => { setBuying(null); setShowing(p); }} />}
      {asking && <AskDialog story={asking} studentId={d.studentId} asParent={!!asParent} onClose={() => setAsking(null)} />}
      {showing && <PurchaseDialog purchase={showing} onClose={() => setShowing(null)} />}
    </div>
  );
}
