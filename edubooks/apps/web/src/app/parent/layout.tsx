'use client';
import { useEffect, useRef, useState } from 'react';
import { LogOut, MoreHorizontal } from 'lucide-react';
import { cn } from '@/components/ui';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { hasRole, useMe } from '@/lib/session';
import { PageLoader } from '@/components/ui';
import { NotificationBell } from '@/components/notifications';
import { MyPhoto, WelcomePopup } from '@/components/welcome';
import { ChatDock } from '@/components/chat-dock';
import { InstallAppButton } from '@/components/install-app';
import { BackButton } from '@/components/back-button';
import { BrandMark } from '@/lib/branding';
import { LangScope, LangSwitch, useT } from '@/lib/i18n';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';

export default function ParentLayout({ children }: { children: React.ReactNode }) { return <LangScope><ParentShell>{children}</ParentShell></LangScope>; }

function ParentShell({ children }: { children: React.ReactNode }) {
  const { t } = useT();
  const { data: me, isLoading, isError } = useMe(); const router = useRouter(); const path = usePathname(); const qc = useQueryClient();
  useEffect(() => { if (isError) router.replace('/login?next=' + encodeURIComponent(path)); }, [isError, router, path]);
  if (isLoading || !me) return <PageLoader />;
  if (!hasRole(me, 'PARENT')) { router.replace('/portal'); return <PageLoader />; }
  return (
    <div className="min-h-screen overflow-x-clip bg-gradient-to-br from-sky-50 via-white to-amber-50 pb-24 md:pb-0">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-1.5 px-3 py-2 sm:gap-2 sm:px-4 sm:py-3">
          <BackButton className="shrink-0 ring-1 ring-slate-200" />
          <Link href="/parent" className="min-w-0 flex-1 ps-1">
            <div className="truncate font-bold text-slate-900"><BrandMark /></div>
            <div className="truncate text-xs text-slate-600">{me.school?.name} · {t('Parents')}</div>
          </Link>
          <span className="hidden sm:contents"><LangSwitch className="shrink-0 whitespace-nowrap border border-slate-300 text-slate-700 hover:bg-slate-50" /></span>
          <span className="hidden lg:contents"><InstallAppButton className="ring-1 ring-slate-200" /></span>
          <NotificationBell />
          <MyPhoto size={36} />
          <MoreMenu onSignOut={async () => { await api.post('/auth/logout'); qc.clear(); router.replace('/login'); }} />
        </div>
      </header>
      <ParentNav path={path} />
      <main className="mx-auto max-w-6xl px-3 py-5 sm:px-4 sm:py-6">{children}</main>
      <WelcomePopup />
      <ChatDock area="PARENT" lift="md" />
    </div>
  );
}

const NAV: { href: string; label: string; emoji: string; short?: string; exact?: boolean; count?: 'messages' | 'mail' }[] = [
  { href: '/parent', label: 'Home', emoji: '🏠', exact: true },
  { href: '/parent/week', label: 'This week', emoji: '📅' },
  { href: '/parent/messages', label: 'Messages', emoji: '💬', count: 'messages' },
  { href: '/parent/mail', label: 'Mail', emoji: '📬', count: 'mail' },
  { href: '/parent/books', label: 'Books', emoji: '📘' },
  { href: '/parent/stories', label: 'Stories', emoji: '📚' },
  { href: '/parent/timeline', label: 'Timeline', emoji: '📰' },
  { href: '/parent/competitions', label: 'Competitions', short: 'Contests', emoji: '🏆' },
];

/** Main menu: a strip under the header on tablet and computer, a bar at the bottom of the screen on a phone. */
function ParentNav({ path }: { path: string }) {
  const { t } = useT();
  const msgs = useQuery({ queryKey: ['unreadMessages'], queryFn: () => api.get<{ unread: number }>('/messages/unread'), refetchInterval: 30_000 });
  const mail = useQuery({ queryKey: ['mailUnread'], queryFn: () => api.get<{ unread: number }>('/mail/unread'), refetchInterval: 60_000 });
  const counts = { messages: msgs.data?.unread ?? 0, mail: mail.data?.unread ?? 0 };
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-1 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] backdrop-blur md:static md:border-0 md:bg-transparent md:px-4 md:pb-0 md:pt-4 md:shadow-none">
      <div className="mx-auto grid max-w-6xl grid-cols-8 gap-0.5 md:gap-2">
        {NAV.map((n) => {
          const on = n.exact ? path === n.href : path.startsWith(n.href);
          const c = n.count ? counts[n.count] : 0;
          return <Link key={n.href} href={n.href} aria-current={on ? 'page' : undefined}
            className={cn('focus-ring relative flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1.5 text-center text-[10.5px] font-semibold leading-tight transition md:gap-1 md:rounded-2xl md:py-2 md:text-[13px] lg:flex-row lg:gap-2 lg:px-3 lg:py-2.5 lg:text-sm',
              on ? 'bg-sky-600 text-white shadow md:shadow-md' : 'text-slate-700 hover:bg-sky-50 md:bg-white md:ring-1 md:ring-slate-200')}>
            <span className="relative text-xl leading-none lg:text-lg">{n.emoji}
              {c > 0 && <span className="absolute -end-2.5 -top-1.5 min-w-[1.1rem] rounded-full bg-red-600 px-1 text-[10px] font-bold leading-4 text-white lg:hidden">{c > 99 ? '99+' : c}</span>}</span>
            <span className="w-full truncate lg:w-auto">{n.short ? <><span className="lg:hidden">{t(n.short)}</span><span className="hidden lg:inline">{t(n.label)}</span></> : t(n.label)}</span>
            {c > 0 && <span className="hidden rounded-full bg-red-600 px-1.5 text-xs font-bold text-white lg:inline">{c > 99 ? '99+' : c}</span>}
          </Link>;
        })}
      </div>
    </nav>
  );
}

/** The ⋯ button: help, Hall of Fame, language (on phones), install the app and sign out. */
function MoreMenu({ onSignOut }: { onSignOut: () => void }) {
  const { t } = useT(); const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', f); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', f); document.removeEventListener('keydown', k); };
  }, [open]);
  const item = 'focus-ring flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm font-medium text-slate-800 hover:bg-slate-100';
  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" aria-label={t('More')}
        className="focus-ring grid size-9 place-items-center rounded-full text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"><MoreHorizontal className="size-5" /></button>
      {open && <div role="menu" className="absolute end-0 top-full z-50 mt-2 w-60 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setOpen(false); }}>
        <Link href="/parent/start" className={item}>🧭 {t('Help & tour')}</Link>
        <Link href="/parent/fame" className={item}>🏛️ {t('Hall of Fame')}</Link>
        <div className="px-3 py-2 sm:hidden"><LangSwitch className="w-full justify-center border border-slate-300 text-slate-700 hover:bg-slate-50" /></div>
        <div className="px-3 py-1 lg:hidden [&>*]:w-full [&>*]:justify-center"><InstallAppButton label className="ring-1 ring-slate-200" /></div>
        <div className="my-1 border-t border-slate-100" />
        <button type="button" onClick={() => { setOpen(false); onSignOut(); }} className={item}><LogOut className="size-4" /> {t('Sign out')}</button>
      </div>}
    </div>
  );
}
