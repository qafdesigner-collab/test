'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, ChevronRight, LogOut, Menu, Search, X } from 'lucide-react';
import { api } from '@/lib/api';
import { hasRole, Me, useMe } from '@/lib/session';
import { cn, PageLoader } from '@/components/ui';
import { NotificationBell } from '@/components/notifications';
import { InstallAppButton } from '@/components/install-app';
import { BackButton } from '@/components/back-button';
import { MyPhoto, WelcomePopup } from '@/components/welcome';
import { ChatDock } from '@/components/chat-dock';
import { useBranding } from '@/lib/branding';

type RoleFn<T> = T | ((roles: string[]) => T);
/** A menu page. `group`: the group it sits in (none = pinned at the top); `foot`: under the groups; `badge`: a key of the `counts` given to the Shell. */
export interface NavItem { href: string; label: string; icon: React.ComponentType<{ className?: string }>; exact?: boolean; color?: string; roles?: string[]; group?: RoleFn<string | undefined>; foot?: boolean; badge?: string }
export interface NavGroup { id: string; label: string; color: string }
const pick = <T,>(v: RoleFn<T>, roles: string[]) => (typeof v === 'function' ? (v as (r: string[]) => T)(roles) : v);

/** Calm-but-bright colours for the little icon chips in the sidebar (cycled when an item has none). */
const CHIP = ['#8b8ff0', '#ec8fb8', '#6aaeea', '#b294e6', '#57c39b', '#f0a46b', '#e98a8a', '#e3bd55', '#4fbfb4', '#97a3f0', '#79c98a', '#62b9e2', '#d18fdc', '#e6ad5c', '#9fc76a', '#5cc2d6', '#ee8fa1'];

/** One colour family per portal, so each looks colourful but stays easy on the eye. */
export const THEMES = {
  publisher: { side: 'linear-gradient(180deg,#1f2a5c 0%,#263774 55%,#33408c 100%)', hero: 'linear-gradient(115deg,#4d63d1 0%,#6a63d6 50%,#9d72cf 100%)', page: '#f4f6fc', sub: '#c7d0f5' },
  school: { side: 'linear-gradient(180deg,#123f45 0%,#155159 55%,#1b6470 100%)', hero: 'linear-gradient(115deg,#1f968d 0%,#3488c4 55%,#6b78d6 100%)', page: '#f1f8f7', sub: '#bfe3df' },
  teacher: { side: 'linear-gradient(180deg,#2c2766 0%,#3a2d78 55%,#4f3480 100%)', hero: 'linear-gradient(115deg,#6857cf 0%,#9a5cc3 50%,#d9847a 100%)', page: '#f6f4fb', sub: '#d9d0f5' },
} as const;
export type ThemeName = keyof typeof THEMES;

/** Colourful sidebar layout shared by the school-admin and teacher portals. */
export function Shell({ role, roleLabel, nav, groups = [], counts = {}, children, deny, theme = 'teacher', subtitle }: { role: string | string[]; roleLabel: string | ((me: Me) => string); nav: NavItem[]; groups?: RoleFn<NavGroup[]>; counts?: Record<string, number | undefined>; children: React.ReactNode; deny?: string; accent?: string; theme?: ThemeName; subtitle?: string }) {
  const { data: me, isLoading, isError } = useMe(); const router = useRouter(); const path = usePathname(); const qc = useQueryClient();
  const b = useBranding(); const T = THEMES[theme];
  const [open, setOpen] = useState(false);
  useEffect(() => { if (isError) router.replace('/login?next=' + encodeURIComponent(path)); }, [isError, router, path]);
  useEffect(() => setOpen(false), [path]);
  if (isLoading || !me) return <PageLoader />;
  if (!hasRole(me, ...(Array.isArray(role) ? role : [role]))) return <div className="p-10 text-center text-slate-600">{deny ?? 'This area is not available for your account.'} <Link className="text-brand-600 underline" href="/">Go home</Link></div>;
  const logout = async () => { await api.post('/auth/logout'); qc.clear(); router.replace('/login'); };
  return (
    <div className="min-h-screen lg:flex" style={{ background: T.page, ['--hero' as any]: T.hero }}>
      <aside style={{ background: T.side }} className={cn('fixed inset-y-0 left-0 z-40 flex w-64 transform flex-col overflow-y-auto px-3 py-5 text-white transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
        <div className="mb-5 flex items-center gap-2.5 px-2">
          <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-white text-violet-700 shadow">
            {b.logoUrl ? <img src={b.logoUrl} alt="" className="size-8 object-contain" /> : <BookOpen className="size-5" />}</span>
          <span className="min-w-0"><span className="block truncate text-lg font-extrabold leading-tight">{b.name}</span>
            <span className="block truncate text-xs" style={{ color: T.sub }}>{subtitle ?? `${me.school?.name ?? ''}${me.school?.code ? ` · ${me.school.code}` : ''}`}</span></span>
          <button className="ml-auto rounded-lg p-1.5 text-white/70 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X className="size-5" /></button>
        </div>
        <SideNav nav={nav.filter((n) => !n.roles || n.roles.some((r) => me.roles.includes(r)))} groups={pick(groups, me.roles)} counts={counts} roles={me.roles} path={path} store={`nav:${theme}`} />
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 px-4 backdrop-blur lg:px-8" style={{ background: `color-mix(in srgb, ${T.page} 85%, transparent)` }}>
          <button className="focus-ring rounded-xl bg-white p-2 shadow-sm lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="size-5" /></button>
          <BackButton />
          <div className="flex-1" />
          <InstallAppButton canSaveBooks={me.roles.includes('TEACHER') || me.roles.includes('SCHOOL_ADMIN')} />
          <span className="rounded-2xl bg-white shadow-sm"><NotificationBell /></span>
          <div className="hidden text-right text-sm leading-tight sm:block"><div className="font-semibold text-slate-800">{me.displayName}</div><div className="text-xs text-slate-500">{typeof roleLabel === 'function' ? roleLabel(me) : roleLabel}</div></div>
          <MyPhoto size={40} style={{ background: T.hero }} />
          <button onClick={logout} className="focus-ring rounded-xl bg-white p-2 text-slate-500 shadow-sm hover:text-slate-800" aria-label="Sign out"><LogOut className="size-5" /></button>
        </header>
        <main className="mx-auto max-w-7xl p-4 lg:p-8 lg:pt-4">{children}</main>
        <WelcomePopup />
        {(role === 'TEACHER' || role === 'SCHOOL_ADMIN') && <ChatDock area={role} />}
      </div>
    </div>
  );
}

/** The sidebar menu: pinned pages, groups that open and close (remembered on this device), pages under the groups, and a search box. */
function SideNav({ nav, groups, counts, roles, path, store }: { nav: NavItem[]; groups: NavGroup[]; counts: Record<string, number | undefined>; roles: string[]; path: string; store: string }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => { try { setOpen(JSON.parse(localStorage.getItem(store) || '{}')); } catch { /* no saved state */ } }, [store]);
  const toggle = (id: string, v: boolean) => setOpen((o) => { const n = { ...o, [id]: v }; try { localStorage.setItem(store, JSON.stringify(n)); } catch { /* private window */ } return n; });
  const isOn = (n: NavItem) => (n.exact ? path === n.href : path.startsWith(n.href) && !nav.some((o) => o.href.length > n.href.length && path.startsWith(o.href)));
  const items = useMemo(() => nav.map((n) => ({ ...n, g: pick(n.group, roles) })), [nav, roles]);
  const known = new Set(groups.map((g) => g.id));
  const term = q.trim().toLowerCase();
  const match = (n: NavItem) => !term || n.label.toLowerCase().includes(term);
  const n = (k?: string) => (k ? counts[k] ?? 0 : 0);
  const item = (it: NavItem, color: string, small?: boolean) => {
    const on = isOn(it); const c = n(it.badge); const Icon = it.icon;
    return (
      <Link key={it.href} href={it.href} aria-current={on ? 'page' : undefined}
        className={cn('flex items-center gap-3 rounded-2xl px-2.5 font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-white/70', small ? 'py-1.5 text-[13.5px]' : 'py-2 text-[14px]',
          on ? 'bg-white/15 text-white ring-1 ring-inset ring-white/20' : 'text-white/80 hover:bg-white/10 hover:text-white')}>
        <span className={cn('grid shrink-0 place-items-center rounded-xl text-white shadow-sm', small ? 'size-7' : 'size-8')} style={{ background: it.color ?? color }}><Icon className="size-4" /></span>
        <span className="truncate">{it.label}</span>
        {c > 0 && <span className="ml-auto rounded-full bg-rose-500 px-1.5 text-xs font-bold text-white">{c > 99 ? '99+' : c}</span>}
      </Link>
    );
  };
  const top = items.filter((i) => (!i.g || !known.has(i.g)) && !i.foot && match(i));
  const foot = items.filter((i) => i.foot && match(i));
  let shown = top.length + foot.length;
  const blocks = groups.map((g) => {
    const list = items.filter((i) => i.g === g.id && !i.foot && match(i));
    shown += list.length;
    if (!list.length) return null;
    const here = list.some(isOn);
    const isOpen = !!term || here || !!open[g.id];
    const total = list.reduce((t, i) => t + n(i.badge), 0);
    return (
      <div key={g.id} className="pt-1">
        <button type="button" aria-expanded={isOpen} onClick={() => toggle(g.id, !isOpen)} disabled={here && !term}
          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-[12.5px] font-bold text-white/70 outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-default disabled:hover:text-white/70">
          <span className="size-2.5 shrink-0 rounded-[4px]" style={{ background: g.color }} />
          <span className="truncate">{g.label}</span>
          {!isOpen && total > 0 && <span className="rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white">{total > 99 ? '99+' : total}</span>}
          <ChevronRight className={cn('ml-auto size-4 shrink-0 transition-transform motion-reduce:transition-none', isOpen && 'rotate-90')} />
        </button>
        {isOpen && <div className="space-y-0.5 pl-1.5">{list.map((it) => item(it, g.color, true))}</div>}
      </div>
    );
  });
  return (
    <nav aria-label="Main" className="space-y-0.5">
      {items.length > 8 && (
        <label className="mb-2 flex items-center gap-2 rounded-xl bg-white/10 px-3 focus-within:ring-2 focus-within:ring-white/60">
          <Search className="size-4 shrink-0 text-white/60" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a page…" aria-label="Find a page"
            className="min-w-0 flex-1 bg-transparent py-2 text-[14px] text-white outline-none placeholder:text-white/60" />
        </label>)}
      {top.map((it, i) => item(it, CHIP[i % CHIP.length]))}
      {blocks}
      {foot.length > 0 && <div className="mx-2 my-2 h-px bg-white/15" />}
      {foot.map((it) => item(it, 'rgba(255,255,255,0.22)', true))}
      {!shown && <p className="px-3 py-2 text-sm text-white/70">No page called “{q}”.</p>}
    </nav>
  );
}
