'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { hasRole, useMe } from '@/lib/session';
import { cn, PageLoader } from '@/components/ui';
import { NotificationBell } from '@/components/notifications';
import { MyPhoto, WelcomePopup } from '@/components/welcome';
import { ChatDock } from '@/components/chat-dock';
import { InstallAppButton } from '@/components/install-app';
import { BackButton } from '@/components/back-button';
import { useBranding } from '@/lib/branding';
import { LangScope, LangSwitch, useT } from '@/lib/i18n';
import { KidSky, levelOf } from '@/components/kid-ui';

const NAV = [
  { href: '/learn', label: 'Home', emoji: '🏠', color: 'bg-gradient-to-br from-[#e47aa5] to-[#cc5a8a]', exact: true },
  { href: '/learn/books', label: 'My Books', emoji: '📚', color: 'bg-gradient-to-br from-[#4f9fdc] to-[#2f7cbf]' },
  { href: '/learn/games', label: 'Play', emoji: '🎮', color: 'bg-gradient-to-br from-[#3fae86] to-[#24895f]' },
  { href: '/learn/stories', label: 'Stories', emoji: '📖', color: 'bg-gradient-to-br from-[#a77be0] to-[#7f55c4]' },
  { href: '/learn/timetable', label: 'Timetable', emoji: '🗓️', color: 'bg-gradient-to-br from-[#8f7fe3] to-[#6a58c9]' },
  { href: '/learn/book-work', label: 'My Book Work', emoji: '🖍️', color: 'bg-gradient-to-br from-[#e46f5c] to-[#c24a3a]' },
  { href: '/learn/me', label: 'My Stars', emoji: '⭐', color: 'bg-gradient-to-br from-[#e3a24e] to-[#c27a22]' },
];

/** Playful student shell: big tiles, bright colours, minimal reading. */
export default function LearnLayout({ children }: { children: React.ReactNode }) { return <LangScope><LearnShell>{children}</LearnShell></LangScope>; }

function LearnShell({ children }: { children: React.ReactNode }) {
  const { data: me, isLoading, isError } = useMe(); const router = useRouter(); const path = usePathname(); const qc = useQueryClient();
  const { t } = useT();
  const ach = useQuery({ queryKey: ['achievements'], queryFn: () => api.get('/student/achievements'), enabled: hasRole(me, 'STUDENT') });
  useEffect(() => { if (isError) router.replace('/login'); else if (me && !hasRole(me, 'STUDENT')) router.replace('/'); }, [isError, me, router]);
  if (isLoading || !me || !hasRole(me, 'STUDENT')) return <PageLoader />;
  return (
    <div className="relative isolate min-h-screen overflow-x-clip pb-28 lg:pb-8"
      style={{ fontFamily: '"Nunito", "Baloo 2", system-ui, sans-serif' }}>
      <KidSky />
      {/* One clean bar: the logo on the left, the child's stars in one chip, small round buttons on the right */}
      <header className="relative z-40 mx-auto max-w-5xl px-3 pt-3 sm:px-6 sm:pt-4">
        <div className="flex items-center gap-1 rounded-[1.75rem] bg-white/85 p-1.5 shadow-[0_8px_30px_rgba(91,33,182,0.10)] ring-1 ring-white backdrop-blur-md sm:gap-2 sm:p-2">
          <BackButton playful className="h-9 shrink-0 bg-violet-50 !px-2.5 shadow-none sm:h-10 sm:!px-4" />
          <Link href="/learn" className={cn('items-center gap-2 rounded-2xl pe-2', path === '/learn' ? 'flex max-[359px]:hidden' : 'hidden sm:flex')} aria-label="Knowledge Gate">
            <span className="grid size-9 place-items-center rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 text-xl shadow-sm sm:size-10 sm:text-2xl">🦉</span>
            <span className="hidden text-xl font-black leading-none text-violet-700 md:block"><KidBrand /></span>
          </Link>
          <div className="flex-1" />
          {/* on the smallest phones the stars chip shows on the home page only (the back button needs the room) */}
          <span className={path === '/learn' ? 'contents' : 'contents max-[359px]:hidden'}><StarChip stars={ach.data?.stars ?? 0} streak={ach.data?.streak ?? 0} /></span>
          <div className="flex items-center gap-1 sm:gap-1.5 [&_button]:shadow-none [&_a]:shadow-none">
            <Link href="/learn/start" className="focus-ring hidden size-10 place-items-center rounded-full bg-violet-50 text-xl hover:bg-violet-100 min-[400px]:grid" aria-label={t('Getting started')} title={t('Getting started')}>🧭</Link>
            <PupilMessagesButton />
            <LangSwitch className="shrink-0 whitespace-nowrap bg-violet-50 !px-2.5 text-violet-700 hover:bg-violet-100 sm:!px-3" />
            <span className="hidden lg:contents"><InstallAppButton variant="playful" canSaveBooks /></span>
            <NotificationBell playful />
          </div>
          <span className="hidden sm:contents"><MyPhoto size={40} className="ring-2 ring-violet-200" /></span><span className="contents sm:hidden"><MyPhoto size={34} className="ring-2 ring-violet-200" /></span>
          <button onClick={async () => { await api.post('/auth/logout'); qc.clear(); router.replace('/login'); }} className="focus-ring grid h-9 shrink-0 place-items-center rounded-full bg-slate-100 px-2.5 text-sm font-bold sm:h-10 sm:px-3 text-slate-600 hover:bg-slate-200" aria-label={t('Sign out')}>👋<span className="hidden lg:inline"> {t('Bye')}</span></button>
        </div>
      </header>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 gap-1.5 bg-white/90 p-2 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] backdrop-blur lg:static lg:mx-auto lg:mt-3 lg:max-w-5xl lg:gap-3 lg:bg-transparent lg:px-6 lg:shadow-none">
        {NAV.map((n) => {
          const on = n.exact ? path === n.href : path.startsWith(n.href);
          return <Link key={n.href} href={n.href} aria-current={on ? 'page' : undefined}
            className={cn('focus-ring flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 py-1.5 text-center text-[11px] font-black leading-tight text-white shadow-[0_4px_0_rgba(0,0,0,0.12)] transition sm:rounded-3xl sm:py-2 sm:text-sm lg:flex-row lg:gap-2 lg:rounded-2xl lg:py-2.5 lg:text-[15px]', n.color, on ? 'ring-4 ring-white lg:scale-105' : '')}>
            <span className="text-2xl sm:text-3xl lg:text-2xl">{n.emoji}</span><span className="text-balance">{t(n.label)}</span></Link>;
        })}
      </nav>
      <OfflineNote />
      <main className="mx-auto max-w-5xl px-4 pt-6 sm:px-6">{children}</main>
      <WelcomePopup />
      <ChatDock area="STUDENT" lift="lg" />
    </div>
  );
}

function OfflineNote() {
  const { t } = useT(); const [off, setOff] = useState(false);
  useEffect(() => { const f = () => setOff(!navigator.onLine); f(); window.addEventListener('online', f); window.addEventListener('offline', f); return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f); }; }, []);
  return off ? <p role="status" className="mx-auto mt-4 max-w-5xl rounded-2xl bg-slate-800 px-4 py-2 text-center font-bold text-white">📶 {t('You are offline. Saved books still open.')}</p> : null;
}

function PupilMessagesButton() {
  const { t } = useT();
  const q = useQuery({ queryKey: ['unread'], queryFn: () => api.get<{ unread: number }>('/messages/unread'), refetchInterval: 30_000 });
  return (
    <Link href="/learn/messages" className="focus-ring relative grid size-11 place-items-center rounded-full bg-white text-xl shadow" aria-label={t('Messages')} title={t('Messages')}>
      💬{(q.data?.unread ?? 0) > 0 && <span className="absolute -end-1 -top-1 grid min-w-5 place-items-center rounded-full bg-red-500 px-1 text-xs font-black text-white">{q.data!.unread}</span>}
    </Link>
  );
}

function KidBrand() { return <>{useBranding().name}</>; }

/** The child's level, stars and days in a row, together in one small chip (opens My Stars). */
function StarChip({ stars, streak }: { stars: number; streak: number }) {
  const l = levelOf(stars); const { t } = useT();
  return (
    <Link href="/learn/me" title={t('My Stars')} className="focus-ring flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-gradient-to-r max-[379px]:ps-2.5 sm:h-10 sm:gap-1.5 from-amber-50 to-orange-50 pe-3 ps-1 ring-1 ring-amber-200 hover:from-amber-100">
      <span className="grid size-7 place-items-center rounded-full bg-gradient-to-br from-amber-400 to-orange-500 text-sm font-black text-white max-[379px]:hidden sm:size-8" aria-label={`Level ${l.level}`}>{l.level}</span>
      <span className="text-sm font-black text-amber-700 sm:text-base">⭐{stars}</span>
      {streak > 0 && <span className="hidden text-base font-black text-orange-600 sm:inline">🔥 {streak}</span>}
    </Link>
  );
}
