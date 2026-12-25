'use client';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { School } from 'lucide-react';
import { api, fmtDay } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { Badge, Button, Field, PageLoader, Select, Spinner } from '@/components/ui';
import { BuyDialog, METHOD_LABEL, PAY_STATUS, PayBadge, PurchaseDialog, price } from '@/components/story-shop';

/** Parents: buy the school books for their child online (when the publisher sells them and has payments on). */
export default function ParentBooksPage() { return <Suspense fallback={<PageLoader />}><ParentBooks /></Suspense>; }

function ParentBooks() {
  const { t } = useT(); const params = useSearchParams(); const router = useRouter(); const qc = useQueryClient();
  const [studentId, setStudentId] = useState('');
  const q = useQuery({ queryKey: ['bookShop', studentId], queryFn: () => api.get<any>(`/shop/books${studentId ? `?studentId=${studentId}` : ''}`) });
  const mine = useQuery({ queryKey: ['myPayments'], queryFn: () => api.get<any[]>('/shop/purchases') });
  const [buying, setBuying] = useState<any>(null); const [showing, setShowing] = useState<any>(null); const [checking, setChecking] = useState(false);
  useEffect(() => { if (q.data && !studentId) setStudentId(q.data.studentId); }, [q.data, studentId]);
  // back from the card payment page: ask the gateway whether it went through (keep just the payment id from the address)
  const back = (params.get('purchase') ?? '').match(/^[0-9a-f-]{36}/i)?.[0] ?? null; const done = useRef(false);
  useEffect(() => {
    if (!back || done.current) return;
    done.current = true; setChecking(true);
    api.post(`/shop/purchases/${back}/check`).then((p) => { setShowing(p); qc.invalidateQueries({ queryKey: ['bookShop'] }); qc.invalidateQueries({ queryKey: ['myPayments'] }); })
      .catch(() => api.get(`/shop/purchases/${back}`).then(setShowing).catch(() => undefined))
      .finally(() => { setChecking(false); router.replace('/parent/books'); });
  }, [back, qc, router]);
  const payments = (mine.data ?? []).filter((p) => p.kind === 'BOOK');
  return (
    <div className="space-y-6 pb-24">
      <div><h1 className="text-2xl font-bold text-slate-900">📘 {t('Books')}</h1>
        <p className="text-sm text-slate-500">{t('Buy your child’s school books online. Once the payment is received, the book opens in your child’s My books for the school year.')}</p></div>
      {checking && <p className="flex items-center gap-2 rounded-xl bg-sky-50 p-4 text-sky-800"><Spinner className="size-4" />{t('Checking your card payment…')}</p>}
      {q.error ? <p className="rounded-xl bg-amber-50 p-4 text-amber-800">{(q.error as Error).message}</p> : !q.data ? <PageLoader /> : <Shop d={q.data} onChild={setStudentId} onBuy={setBuying} onShow={setShowing} />}
      {!!payments.length && (
        <section className="space-y-2"><h2 className="text-lg font-bold text-slate-800">{t('My payments for books')}</h2>
          <div className="divide-y divide-slate-100 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
            {payments.map((p) => (
              <button key={p.id} type="button" onClick={() => setShowing(p)} className="focus-ring flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-slate-50">
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-slate-800">{p.title}</span>
                  <span className="text-xs text-slate-500">{p.studentName} · {METHOD_LABEL[p.method]} · {p.reference} · {fmtDay(p.createdAt)}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-2"><span className="font-semibold text-slate-700">{p.amount}</span><PayBadge s={p.status} /></span></span>
              </button>))}
          </div>
        </section>)}
      {buying && q.data && <BuyDialog book={buying} studentId={q.data.studentId} childName={q.data.children.find((c: any) => c.id === q.data.studentId)?.name ?? ''} pay={q.data.pay}
        onClose={() => setBuying(null)} onStarted={(p) => { setBuying(null); setShowing(p); }} />}
      {showing && <PurchaseDialog purchase={showing} onClose={() => setShowing(null)} />}
    </div>
  );
}

function Shop({ d, onChild, onBuy, onShow }: { d: any; onChild: (id: string) => void; onBuy: (b: any) => void; onShow: (p: any) => void }) {
  const pay = d.pay; const child = d.children.find((c: any) => c.id === d.studentId);
  const byOwned = (l: any[]) => [...l.filter((b) => !b.owned), ...l.filter((b) => b.owned)];
  const groups = [{ title: `For ${child?.name ?? 'your child'}’s class`, list: byOwned(d.books.filter((b: any) => b.forGrade)) }, { title: d.books.some((b: any) => b.forGrade) ? 'More books' : 'Books', list: byOwned(d.books.filter((b: any) => !b.forGrade)) }].filter((g) => g.list.length);
  return (
    <div className="space-y-6">
      {d.children.length > 1 && (
        <Field label="Buying for" className="max-w-xs"><Select value={d.studentId} onChange={(e) => onChild(e.target.value)}>{d.children.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>)}
      {!pay.online && (
        <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900"><School className="size-5 shrink-0" />
          <p className="font-semibold">{pay.message}</p></div>)}
      {pay.online && !d.year && <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">{d.school || 'The school'} has not set up its school year yet, so books cannot be bought online for now. Please ask the school.</p>}
      {!d.books.length && <p className="rounded-xl bg-white p-8 text-center text-slate-500">No books are sold online yet.</p>}
      {groups.map((g) => (
        <section key={g.title}>
          <h2 className="mb-3 text-lg font-bold text-slate-800">{g.title}</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {g.list.map((b: any) => (
              <div key={b.id} className="flex flex-col overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
                {b.coverUrl ? <img src={`${b.coverUrl}&w=320`} alt="" className="aspect-[4/3] w-full bg-slate-100 object-contain" />
                  : <div className="grid aspect-[4/3] w-full place-items-center text-5xl" style={{ background: b.coverColor ?? '#e0e7ff' }}>📘</div>}
                <div className="flex flex-1 flex-col gap-2 p-3">
                  <p className="line-clamp-2 font-bold text-slate-800">{b.name}</p>
                  <p className="text-xs text-slate-500">{[b.grade, price(b.priceCents, pay.currency)].filter(Boolean).join(' · ')}</p>
                  <div className="mt-auto">
                    {b.owned ? <Badge tone="PUBLISHED">✓ {child?.name ?? 'Your child'} has it</Badge>
                      : b.openPurchase ? <Button size="sm" variant="secondary" onClick={async () => onShow(await api.get(`/shop/purchases/${b.openPurchase.id}`))}>{PAY_STATUS[b.openPurchase.status]?.label}</Button>
                      : pay.online && d.year ? <Button size="sm" onClick={() => onBuy(b)}>Buy · {price(b.priceCents, pay.currency)}</Button>
                      : <span className="text-xs text-slate-500">Ask the school</span>}
                  </div>
                </div>
              </div>))}
          </div>
        </section>))}
      {d.year && !!d.books.length && <p className="text-xs text-slate-500">A bought book is for the school year {d.year.name} (until {fmtDay(d.year.endsOn)}).</p>}
    </div>
  );
}
