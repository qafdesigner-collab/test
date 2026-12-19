'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Circle, Compass, PlayCircle, RotateCcw } from 'lucide-react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { GUIDES, GuideRole, mainTour, TourStep } from '@/lib/guides';
import { cn } from '@/components/ui';

// ---------- a tiny global store so any page can start a tour, and one host draws it ----------
type Run = { steps: TourStep[]; onDone?: () => void } | null;
let run: Run = null; const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function startTour(steps: TourStep[], onDone?: () => void) { run = { steps, onDone }; emit(); }
const useRun = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => run, () => null);

export function useGuide() {
  return useQuery({ queryKey: ['guide'], queryFn: () => api.get<{ tourDone: boolean; done: string[] }>('/me/guide'), staleTime: 60_000 });
}
export async function markGuide(body: { part?: string; tour?: boolean }) { return api.post('/me/guide', body); }

const visible = (el: Element | null) => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2 || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) return null;
  return r;
};

/** Draws the running tour: a spotlight on the menu item or element, and a card with Back / Next. */
export function TourHost() {
  const r = useRun(); const { t } = useT(); const router = useRouter(); const path = usePathname();
  const [i, setI] = useState(0); const [rect, setRect] = useState<DOMRect | null>(null); const [, tick] = useState(0);
  useEffect(() => { setI(0); }, [r]);
  const step = r?.steps[i];
  useEffect(() => {
    if (!step) return;
    if (step.go && path !== step.go.split('?')[0]) { router.push(step.go); }
    let tries = 0; let stop = false;
    const find = () => {
      if (stop) return;
      const sel = step.sel ?? (step.href ? `a[href="${step.href}"]` : '');
      const els = sel ? Array.from(document.querySelectorAll(sel)) : [];
      // On screen first; otherwise one further down the page, scrolled into view.
      const el = els.find((e) => visible(e)) ?? els.find((e) => { const b = e.getBoundingClientRect(); return b.width >= 2 && b.height >= 2; }) ?? null;
      if (el) { const away = !visible(el); el.scrollIntoView({ block: away ? 'center' : 'nearest', behavior: 'smooth' }); setTimeout(() => !stop && setRect(visible(el)), away ? 600 : 250); return; }
      setRect(null);
      if (sel && tries++ < 12) setTimeout(find, 250); // the page may still be loading
    };
    find();
    const onResize = () => tick((x) => x + 1);
    addEventListener('resize', onResize);
    return () => { stop = true; removeEventListener('resize', onResize); };
  }, [step, path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!r) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') finish(false); if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1)); };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });
  if (!r || !step) return null;
  const last = i === r.steps.length - 1;
  function finish(done: boolean) { const cb = r!.onDone; run = null; emit(); setRect(null); if (done) cb?.(); }
  function next() { if (last) finish(true); else { setRect(null); setI(i + 1); } }
  const pad = 6;
  const card = 320;
  // place the card beside the spotlight (right of a sidebar item, else below/above), or in the middle
  let style: React.CSSProperties = { left: '50%', top: '50%', transform: 'translate(-50%,-50%)' };
  if (rect) {
    const w = Math.min(card, innerWidth - 24);
    if (rect.right + w + 24 < innerWidth) style = { left: rect.right + 16, top: Math.min(Math.max(12, rect.top - 8), innerHeight - 260) };
    else if (rect.bottom + 230 < innerHeight) style = { left: Math.min(Math.max(12, rect.left), innerWidth - w - 12), top: rect.bottom + 12 };
    else style = { left: Math.min(Math.max(12, rect.left), innerWidth - w - 12), top: Math.max(12, rect.top - 240) };
  }
  return createPortal(
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {rect ? <div className="pointer-events-none fixed rounded-xl ring-4 ring-amber-300 transition-all duration-300"
          style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: '0 0 0 9999px rgba(15,23,42,0.55)' }} />
        : <div className="fixed inset-0 bg-slate-900/55" />}
      <div className="fixed w-[min(320px,calc(100vw-24px))] rounded-2xl bg-white p-4 shadow-2xl" style={style}>
        <div className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-500"><span className="flex items-center gap-1"><Compass className="size-3.5" />{t('Tour')}</span><span>{i + 1} / {r.steps.length}</span></div>
        <h2 id="tour-title" className="text-lg font-bold text-slate-900">{t(step.title)}</h2>
        <p className="mt-1 text-sm leading-relaxed text-slate-700">{t(step.text)}</p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-violet-500 transition-all" style={{ width: `${((i + 1) / r.steps.length) * 100}%` }} /></div>
        <div className="mt-3 flex items-center gap-2">
          <button type="button" onClick={() => finish(false)} className="text-sm text-slate-500 hover:text-slate-800">{t('Skip')}</button>
          <span className="flex-1" />
          {i > 0 && <button type="button" onClick={() => { setRect(null); setI(i - 1); }} className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">{t('Back')}</button>}
          <button type="button" autoFocus onClick={next} className="rounded-lg bg-violet-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-violet-700">{last ? t('Done ✓') : t('Next')}</button>
        </div>
      </div>
    </div>, document.body);
}

/** Starts the first-login tour; when it finishes the tour is marked done and the person lands on “Getting started”. */
export function useStartMainTour(role: GuideRole | null) {
  const qc = useQueryClient(); const router = useRouter();
  return () => {
    if (!role) return;
    startTour(mainTour(role), async () => { await markGuide({ tour: true }).catch(() => undefined); qc.invalidateQueries({ queryKey: ['guide'] }); router.push(GUIDES[role].start); });
  };
}

/** The “Getting started” page: the training parts for this role, each with a short “Show me” tour and a tick. */
export function GettingStarted({ role, playful }: { role: GuideRole; playful?: boolean }) {
  const { t } = useT(); const qc = useQueryClient(); const router = useRouter(); const g = GUIDES[role];
  const q = useGuide(); const done = new Set(q.data?.done ?? []);
  const startMain = useStartMainTour(role);
  const count = g.parts.filter((p) => done.has(p.id)).length; const pct = Math.round((count / g.parts.length) * 100);
  const show = (id: string) => {
    const p = g.parts.find((x) => x.id === id)!;
    startTour(p.steps.map((s, n) => ({ ...s, go: s.go ?? (n === 0 && !s.href ? p.go : s.go) })), async () => {
      await markGuide({ part: id }).catch(() => undefined); qc.invalidateQueries({ queryKey: ['guide'] });
      router.push(g.start);
    });
  };
  const reset = async () => { await api.post('/me/guide/reset'); qc.invalidateQueries({ queryKey: ['guide'] }); };
  return (
    <div className="space-y-5">
      <div className={cn('rounded-3xl p-6 text-white shadow', playful ? 'bg-gradient-to-br from-pink-400 via-violet-500 to-sky-500' : 'bg-gradient-to-br from-violet-600 via-indigo-600 to-sky-500')}>
        <p className="flex items-center gap-2 text-sm font-semibold text-white/85"><Compass className="size-4" />{t('Getting started')}</p>
        <h1 className="mt-1 text-2xl font-black sm:text-3xl">{count === g.parts.length ? t('Training complete! 🎉') : t('Complete your training')}</h1>
        <p className="mt-1 max-w-2xl text-white/90">{t(g.intro)}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="h-3 w-56 overflow-hidden rounded-full bg-white/30"><div className="h-full rounded-full bg-white transition-all" style={{ width: `${pct}%` }} /></div>
          <span className="text-sm font-bold">{t('{n} of {m} parts done', { n: count, m: g.parts.length })}</span>
          <button type="button" onClick={startMain} className="ms-auto flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-bold text-violet-700 shadow hover:bg-violet-50"><PlayCircle className="size-4" />{t('Take the tour')}</button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {g.parts.map((p, n) => {
          const ok = done.has(p.id);
          return (
            <div key={p.id} className={cn('flex items-start gap-3 rounded-2xl border bg-white p-4 shadow-sm', ok ? 'border-emerald-200' : 'border-slate-200')}>
              <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-violet-50 text-2xl">{p.emoji}</span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 font-bold text-slate-900">{ok ? <CheckCircle2 className="size-4 text-emerald-600" /> : <Circle className="size-4 text-slate-300" />}{n + 1}. {t(p.title)}</p>
                <p className="mt-0.5 text-sm text-slate-600">{t(p.text)}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={() => show(p.id)} className={cn('rounded-full px-3 py-1 text-sm font-semibold', ok ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-violet-600 text-white hover:bg-violet-700')}>{ok ? t('Show me again') : t('Show me')}</button>
                  <Link href={p.go} className="rounded-full px-3 py-1 text-sm font-medium text-violet-700 hover:bg-violet-50">{t('Open')} →</Link>
                </div>
              </div>
            </div>);
        })}
      </div>
      {role === 'TEACHER' && <Link href="/teacher/training" className="block rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900 hover:bg-amber-100">🎓 <b>{t('Teacher training courses')}</b> — {t('videos and lessons from your publisher. Finish them to get your certificate.')}</Link>}
      {count > 0 && <button type="button" onClick={reset} className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"><RotateCcw className="size-3" />{t('Start my training again')}</button>}
    </div>
  );
}
