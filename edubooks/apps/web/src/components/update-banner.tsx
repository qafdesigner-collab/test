'use client';
import { useEffect, useRef, useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { useT } from '@/lib/i18n';

let MINE = ''; // the server's build when this app was opened
const EVERY = 5 * 60_000; // check every 5 minutes while the app is open
const LATER = 60 * 60_000; // "Later" hides the note for an hour

/**
 * Shows "New update available" on every phone, tablet and computer that has the LMS open (in the browser or as an
 * installed app) as soon as the server runs a newer build, with one button that loads the new version.
 */
export function UpdateBanner() {
  const { t } = useT();
  const [ready, setReady] = useState(false); const [busy, setBusy] = useState(false);
  const snooze = useRef(0);
  useEffect(() => {
    let stop = false;
    const check = async () => {
      if (stop || document.visibilityState === 'hidden' || !navigator.onLine || Date.now() < snooze.current) return;
      try {
        const r = await fetch(`/app-version?t=${Date.now()}`, { cache: 'no-store', credentials: 'same-origin' });
        if (!r.ok) return;
        const { build } = await r.json();
        if (!build || stop) return;
        if (!MINE) MINE = build; else if (build !== MINE) setReady(true);
      } catch { /* offline or server restarting: try again later */ }
    };
    const first = setTimeout(check, 1500); const id = setInterval(check, EVERY);
    const onShow = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onShow); window.addEventListener('online', check); window.addEventListener('focus', onShow);
    return () => { stop = true; clearTimeout(first); clearInterval(id); document.removeEventListener('visibilitychange', onShow); window.removeEventListener('online', check); window.removeEventListener('focus', onShow); };
  }, []);

  const update = async () => {
    setBusy(true);
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update().catch(() => undefined);
      }
      if ('caches' in window) await caches.delete('kg-pages').catch(() => false); // old page copies kept for offline use
    } finally { location.reload(); }
  };

  if (!ready) return null;
  return (
    <div role="status" aria-live="polite" className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-[95] mx-auto max-w-md print:hidden md:bottom-6">
      <div className="flex items-center gap-3 rounded-2xl bg-slate-900 p-3 pe-2 text-white shadow-2xl ring-1 ring-white/10">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-sky-500"><Sparkles className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{t('New update available')}</div>
          <div className="text-xs text-slate-300">{t('Tap Update to get the newest version.')}</div>
        </div>
        <button type="button" onClick={update} disabled={busy} className="focus-ring inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm font-bold text-slate-900 hover:bg-slate-100 disabled:opacity-70">
          <RefreshCw className={busy ? 'size-4 animate-spin' : 'size-4'} />{t('Update')}</button>
        <button type="button" onClick={() => { snooze.current = Date.now() + LATER; setReady(false); }} aria-label={t('Later')} title={t('Later')} className="focus-ring grid size-8 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-white/10"><X className="size-4" /></button>
      </div>
    </div>
  );
}
