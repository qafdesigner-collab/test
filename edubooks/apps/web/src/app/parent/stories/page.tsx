'use client';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fmtDay } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { PageLoader, Spinner } from '@/components/ui';
import { METHOD_LABEL, PayBadge, PurchaseDialog, StoryShop } from '@/components/story-shop';

/** Parents: stories for their children by level — ask the school, or buy online (when the publisher has payments on). */
export default function ParentStoriesPage() { return <Suspense fallback={<PageLoader />}><ParentStories /></Suspense>; }

function ParentStories() {
  const { t } = useT(); const params = useSearchParams(); const router = useRouter(); const qc = useQueryClient();
  const mine = useQuery({ queryKey: ['myPayments'], queryFn: () => api.get<any[]>('/shop/purchases') });
  const [showing, setShowing] = useState<any>(null); const [checking, setChecking] = useState(false);
  // back from the card payment page: ask the gateway whether it went through
  // the gateway may add its own values to the address (N-Genius adds ?ref=…): keep just the payment id
  const back = (params.get('purchase') ?? '').match(/^[0-9a-f-]{36}/i)?.[0] ?? null; const done = useRef(false);
  useEffect(() => {
    if (!back || done.current || !/^[0-9a-f-]{36}$/i.test(back)) return;
    done.current = true; setChecking(true);
    api.post(`/shop/purchases/${back}/check`).then((p) => { setShowing(p); qc.invalidateQueries({ queryKey: ['shop'] }); qc.invalidateQueries({ queryKey: ['myPayments'] }); })
      .catch(() => api.get(`/shop/purchases/${back}`).then(setShowing).catch(() => undefined))
      .finally(() => { setChecking(false); router.replace('/parent/stories'); });
  }, [back, qc, router]);
  return (
    <div className="space-y-6 pb-24">
      <div><h1 className="text-2xl font-bold text-slate-900">📚 {t('Stories')}</h1>
        <p className="text-sm text-slate-500">{t('Stories for your child, by level. Ask the school for a story, or buy it here when online payment is available.')}</p></div>
      {checking && <p className="flex items-center gap-2 rounded-xl bg-sky-50 p-4 text-sky-800"><Spinner className="size-4" />{t('Checking your card payment…')}</p>}
      <StoryShop asParent />
      {!!mine.data?.some((p) => p.kind !== 'BOOK') && (
        <section className="space-y-2"><h2 className="text-lg font-bold text-slate-800">{t('My payments')}</h2>
          <div className="divide-y divide-slate-100 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
            {mine.data.filter((p) => p.kind !== 'BOOK').map((p) => (
              <button key={p.id} type="button" onClick={() => setShowing(p)} className="focus-ring flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-slate-50">
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-slate-800">{p.title}</span>
                  <span className="text-xs text-slate-500">{p.studentName} · {METHOD_LABEL[p.method]} · {p.reference} · {fmtDay(p.createdAt)}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-2"><span className="font-semibold text-slate-700">{p.amount}</span><PayBadge s={p.status} /></span></span>
              </button>))}
          </div>
        </section>)}
      {showing && <PurchaseDialog purchase={showing} onClose={() => setShowing(null)} />}
    </div>
  );
}
