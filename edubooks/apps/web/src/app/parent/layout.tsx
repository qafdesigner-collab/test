'use client';
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { hasRole, useMe } from '@/lib/session';
import { PageLoader } from '@/components/ui';
import { NotificationBell } from '@/components/notifications';
import { MyPhoto, WelcomePopup } from '@/components/welcome';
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
    <div className="min-h-screen bg-gradient-to-br from-sky-50 via-white to-amber-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <BackButton className="ring-1 ring-slate-200" />
          <div className="min-w-0 flex-1"><div className="font-bold text-slate-900"><BrandMark /></div><div className="truncate text-xs text-slate-600">{me.school?.name} · {t('Parents')}</div></div>
          <Link href="/parent/start" className="focus-ring rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100" title={t('Getting started')} aria-label={t('Getting started')}>🧭<span className="hidden md:inline"> {t('Help & tour')}</span></Link>
          <MessagesLink />
          <MailLink />
          <LangSwitch className="border border-slate-300 text-slate-700 hover:bg-slate-50" />
          <InstallAppButton className="ring-1 ring-slate-200" />
          <NotificationBell />
          <MyPhoto size={36} />
          <button onClick={async () => { await api.post('/auth/logout'); qc.clear(); router.replace('/login'); }} className="focus-ring rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100">{t('Sign out')}</button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      <WelcomePopup />
    </div>
  );
}

function MailLink() {
  const { t } = useT();
  const q = useQuery({ queryKey: ['mailUnread'], queryFn: () => api.get<{ unread: number }>('/mail/unread'), refetchInterval: 60_000 });
  return <Link href="/parent/mail" className="focus-ring relative rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100">📬 {t('Mail')}
    {!!q.data?.unread && <span className="absolute -end-1 -top-1 rounded-full bg-red-600 px-1.5 text-xs font-bold text-white">{q.data.unread}</span>}</Link>;
}

function MessagesLink() {
  const { t } = useT();
  const q = useQuery({ queryKey: ['unreadMessages'], queryFn: () => api.get<{ unread: number }>('/messages/unread'), refetchInterval: 30_000 });
  return <Link href="/parent/messages" className="focus-ring relative rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100">💬 {t('Messages')}
    {!!q.data?.unread && <span className="absolute -end-1 -top-1 rounded-full bg-red-600 px-1.5 text-xs font-bold text-white">{q.data.unread}</span>}</Link>;
}
