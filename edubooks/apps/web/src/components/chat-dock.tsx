'use client';
/* The 💬 Chat and ✨ Assistant buttons at the side of every page (school admin, teachers, students, parents).
 * Chat: one-to-one chats and groups with the people each role may write to, voice notes, mute, block and report.
 * Assistant: "where do I find …?" — answers from this role's page guide, with the school's AI when it is switched on. */
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BellOff, Bell, Ban, Flag, LogOut, MoreVertical, Search, Send, ShieldCheck, Sparkles, Trash2, UserPlus, Users, X, MessageCircle, Pencil } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { GUIDES, type GuideRole } from '@/lib/guides';
import { cn } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { Avatar } from '@/components/welcome';
import { VoiceButton, VoicePlayer } from '@/components/voice';

type Group = 'ADMIN' | 'TEACHER' | 'STUDENT' | 'PARENT';
interface Contact { id: string; name: string; photoUrl: string | null; kind: string; group: Group }
interface Thread { id: string; kind: 'DIRECT' | 'GROUP'; name: string; emoji: string; mine: boolean; muted: boolean; members: number; otherId: string | null; otherName: string | null; photoUrl: string | null; blocked: boolean; last: { body: string; by: string; mine: boolean } | null; unread: number; lastAt: string }
interface Msg { id: string; body: string; createdAt: string; senderId: string | null; senderName: string | null; audioId: string | null; audioMs: number | null }
interface Full { id: string; kind: 'DIRECT' | 'GROUP'; name: string; emoji: string; me: string; subtitle: string; photoUrl: string | null; otherId: string | null; members: { id: string; name: string; owner: boolean; photoUrl: string | null }[];
  mine: boolean; ownerOnly: boolean; muted: boolean; blocked: boolean; canBlock: boolean; readOnly: boolean; reported: boolean; canWrite: boolean; messages: Msg[] }

const GROUP_LABEL: Record<Group, string> = { ADMIN: 'Principal / school office', TEACHER: 'Teachers', STUDENT: 'Students', PARENT: 'Parents' };
const WHO: Record<GuideRole, string> = {
  SCHOOL_ADMIN: 'You can message everyone in the school.',
  TEACHER: 'You can message the principal, other teachers, and the students and parents of your classes.',
  STUDENT: 'You can message your own teachers.',
  PARENT: 'You can message the school office and your child’s teachers.',
};
const time = (s: string) => new Date(s).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dayOf = (s: string) => { const d = new Date(s); const today = new Date(); const y = new Date(Date.now() - 864e5);
  return d.toDateString() === today.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' }); };
const when = (s: string) => { const d = new Date(s); return d.toDateString() === new Date().toDateString() ? time(s) : dayOf(s); };

/** Which part of the app (and guide) the person is in. */
function areaOf(roles: string[], area?: GuideRole): GuideRole | null {
  if (area) return area;
  return roles.includes('SCHOOL_ADMIN') ? 'SCHOOL_ADMIN' : roles.includes('TEACHER') ? 'TEACHER' : roles.includes('PARENT') ? 'PARENT' : roles.includes('STUDENT') ? 'STUDENT' : null;
}

export function ChatDock({ area, lift }: { area?: GuideRole; lift?: 'md' | 'lg' }) {
  const { data: me } = useMe(); const { t } = useT();
  const [panel, setPanel] = useState<'chat' | 'ai' | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const role = me ? areaOf(me.roles, area) : null;
  const unread = useQuery({ queryKey: ['chatUnread'], queryFn: () => api.get<{ unread: number }>('/chat/unread'), refetchInterval: 20_000, enabled: !!me?.school && !!role });
  if (!me?.school || !role) return null;
  const n = unread.data?.unread ?? 0;
  const bottom = lift === 'lg' ? 'bottom-24 lg:bottom-6' : lift === 'md' ? 'bottom-24 md:bottom-6' : 'bottom-6';
  const fab = 'focus-ring relative grid size-14 place-items-center rounded-full text-white shadow-[0_8px_20px_rgba(59,31,163,0.3)] transition hover:scale-105';
  return (
    <>
      <Suspense><OpenFromLink onOpen={(id) => { setPanel('chat'); setOpenId(id); }} /></Suspense>
      <div className={cn('fixed end-4 z-40 flex flex-col gap-3 print:hidden', bottom)}>
        <button type="button" onClick={() => setPanel(panel === 'ai' ? null : 'ai')} aria-label={t('Assistant')} title={t('Assistant')} aria-expanded={panel === 'ai'}
          className={cn(fab, 'bg-gradient-to-br from-amber-400 to-pink-500')}><Sparkles className="size-6" /></button>
        <button type="button" onClick={() => setPanel(panel === 'chat' ? null : 'chat')} aria-label={n ? t('Chat ({n} new)', { n }) : t('Chat')} title={t('Chat')} aria-expanded={panel === 'chat'}
          className={cn(fab, 'bg-gradient-to-br from-indigo-600 to-violet-600')}>
          <MessageCircle className="size-6" />
          {n > 0 && <span className="absolute -end-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full border-2 border-white bg-red-500 px-1 text-[11px] font-extrabold">{n > 99 ? '99+' : n}</span>}
        </button>
      </div>
      {panel && (
        <section role="dialog" aria-label={panel === 'chat' ? t('Chat') : t('Assistant')}
          className={cn('fixed z-50 flex flex-col overflow-hidden bg-white shadow-[0_20px_50px_rgba(30,27,75,0.25)] print:hidden',
            'inset-x-0 bottom-0 h-[88dvh] rounded-t-3xl sm:inset-x-auto sm:bottom-6 sm:end-24 sm:h-[min(620px,calc(100dvh-3rem))] sm:w-[390px] sm:rounded-3xl')}>
          {panel === 'chat'
            ? <ChatPanel role={role} me={me.id} openId={openId} setOpenId={setOpenId} onClose={() => setPanel(null)} />
            : <AssistantPanel role={role} onClose={() => setPanel(null)} />}
        </section>
      )}
    </>
  );
}

/** A notification link such as /teacher?chat=<id> opens that chat. */
function OpenFromLink({ onOpen }: { onOpen: (id: string) => void }) {
  const sp = useSearchParams(); const path = usePathname(); const router = useRouter();
  const id = sp.get('chat');
  useEffect(() => {
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    onOpen(id);
    const rest = new URLSearchParams(sp.toString()); rest.delete('chat');
    router.replace(rest.toString() ? `${path}?${rest}` : path, { scroll: false });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function Head({ title, icon, onClose, tone }: { title: string; icon: React.ReactNode; onClose: () => void; tone: 'chat' | 'ai' }) {
  const { t } = useT();
  return (
    <div className={cn('flex items-center gap-2.5 px-4 py-3 text-white', tone === 'chat' ? 'bg-gradient-to-br from-indigo-600 to-violet-600' : 'bg-gradient-to-br from-amber-400 to-pink-500')}>
      {icon}<h2 className="flex-1 text-base font-bold">{title}</h2>
      <button type="button" onClick={onClose} aria-label={t('Close')} className="focus-ring grid size-8 place-items-center rounded-lg bg-white/20 hover:bg-white/30"><X className="size-4" /></button>
    </div>
  );
}

// ================================================================ chat
function ChatPanel({ role, me, openId, setOpenId, onClose }: { role: GuideRole; me: string; openId: string | null; setOpenId: (id: string | null) => void; onClose: () => void }) {
  const { t } = useT();
  const canGroup = role === 'TEACHER' || role === 'SCHOOL_ADMIN';
  const [tab, setTab] = useState<'chats' | 'groups' | 'new' | 'school'>('chats');
  const [q, setQ] = useState('');
  const [making, setMaking] = useState(false);
  const qc = useQueryClient();
  const threads = useQuery({ queryKey: ['chatThreads'], queryFn: () => api.get<Thread[]>('/chat/threads'), refetchInterval: 10_000 });
  const groups = (threads.data ?? []).filter((x) => x.kind === 'GROUP');
  const tabs: [typeof tab, string][] = [['chats', t('Chats')], ...((canGroup || groups.length ? [['groups', t('Groups')]] : []) as [typeof tab, string][]), ['new', `+ ${t('New')}`],
    ...((role === 'SCHOOL_ADMIN' ? [['school', t('Safety')]] : []) as [typeof tab, string][])];
  const open = async (id: string) => { setOpenId(id); };
  if (openId) return <><Head title={t('Chat')} icon={<MessageCircle className="size-5" />} onClose={onClose} tone="chat" />
    <Conversation id={openId} me={me} role={role} onBack={() => { setOpenId(null); qc.invalidateQueries({ queryKey: ['chatThreads'] }); qc.invalidateQueries({ queryKey: ['chatUnread'] }); }} /></>;
  return (
    <>
      <Head title={t('Chat')} icon={<MessageCircle className="size-5" />} onClose={onClose} tone="chat" />
      <div role="tablist" className="flex border-b border-slate-200">
        {tabs.map(([k, n]) => <button key={k} role="tab" aria-selected={tab === k} type="button" onClick={() => setTab(k)}
          className={cn('flex-1 border-b-2 px-2 py-2.5 text-sm font-bold', tab === k ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-700')}>{n}</button>)}
      </div>
      {tab !== 'school' && <label className="mx-3 mt-3 flex items-center gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-slate-500">
        <Search className="size-4 shrink-0" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search a name')} className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none" />
      </label>}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'chats' && <ThreadList items={(threads.data ?? []).filter((x) => x.kind === 'DIRECT' || x.last).filter((x) => (x.kind === 'GROUP' ? x.name : x.otherName ?? '').toLowerCase().includes(q.toLowerCase()))}
          loading={threads.isLoading} empty={t('No chats yet. Press “+ New” to start one.')} onOpen={open} />}
        {tab === 'groups' && <>
          <ThreadList items={groups.filter((x) => x.name.toLowerCase().includes(q.toLowerCase()))} loading={threads.isLoading} empty={canGroup ? t('No groups yet.') : t('You are not in a group yet.')} onOpen={open} />
          {canGroup && <div className="p-3"><button type="button" onClick={() => setMaking(true)} className="focus-ring flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700"><Users className="size-4" />{t('Make a group')}</button></div>}
          <Note>{t('Group members see only each other’s names — no phone, e-mail or login ID.')}</Note>
        </>}
        {tab === 'new' && <NewChat role={role} q={q} onOpen={open} />}
        {tab === 'school' && <SchoolView onOpen={open} />}
        {tab === 'chats' && role === 'STUDENT' && <Note>🛡️ {t('You can message your own teachers. Your school can see these chats to keep everyone safe.')}</Note>}
      </div>
      {making && <GroupSheet onClose={() => setMaking(false)} onMade={(id) => { setMaking(false); qc.invalidateQueries({ queryKey: ['chatThreads'] }); setOpenId(id); }} />}
    </>
  );
}

function Note({ children }: { children: React.ReactNode }) { return <p className="mx-3 my-2.5 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">{children}</p>; }

function GroupIcon({ emoji, size = 40 }: { emoji?: string; size?: number }) {
  return <span className="grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-sky-400 to-indigo-500 text-white" style={{ width: size, height: size, fontSize: size * 0.45 }}>{emoji || <Users className="size-5" />}</span>;
}

function ThreadList({ items, loading, empty, onOpen }: { items: Thread[]; loading: boolean; empty: string; onOpen: (id: string) => void }) {
  const { t } = useT();
  if (loading) return <div className="space-y-2 p-3">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100" />)}</div>;
  if (!items.length) return <Note>{empty}</Note>;
  return <ul>{items.map((x) => (
    <li key={x.id}><button type="button" onClick={() => onOpen(x.id)} className="flex w-full items-center gap-3 border-b border-slate-100 px-3.5 py-2.5 text-start hover:bg-indigo-50/50">
      {x.kind === 'GROUP' ? <GroupIcon emoji={x.emoji} /> : <Avatar name={x.otherName ?? ''} photoUrl={x.photoUrl} size={40} />}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 font-bold text-slate-800"><span className="truncate">{x.kind === 'GROUP' ? x.name : x.otherName}</span>
          {x.blocked && <span className="rounded-full bg-red-100 px-2 text-[10px] font-extrabold text-red-700">{t('Blocked')}</span>}
          {x.muted && <BellOff className="size-3.5 shrink-0 text-slate-400" aria-label={t('Muted')} />}</span>
        <span className="block truncate text-xs text-slate-500">{x.last ? `${x.last.mine ? `${t('You')}: ` : x.kind === 'GROUP' ? `${x.last.by}: ` : ''}${x.last.body}` : x.kind === 'GROUP' ? t('{n} members', { n: x.members }) : t('No messages yet')}</span>
      </span>
      <span className="shrink-0 text-end"><span className="block text-[11px] text-slate-400">{when(x.lastAt)}</span>
        {x.unread > 0 && <span className="ms-auto mt-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-indigo-600 px-1 text-[11px] font-extrabold text-white">{x.unread}</span>}</span>
    </button></li>))}</ul>;
}

function useContacts(q: string) {
  const [dq, setDq] = useState(q);
  useEffect(() => { const h = setTimeout(() => setDq(q.trim()), 250); return () => clearTimeout(h); }, [q]);
  return useQuery({ queryKey: ['chatContacts', dq], queryFn: () => api.get<Contact[]>(`/chat/contacts${dq ? `?q=${encodeURIComponent(dq)}` : ''}`), staleTime: 60_000 });
}

function NewChat({ role, q, onOpen }: { role: GuideRole; q: string; onOpen: (id: string) => void }) {
  const { t } = useT(); const toast = useToast();
  const c = useContacts(q);
  const start = async (userId: string) => { try { const r = await api.post<{ id: string }>('/chat/threads', { userId }); onOpen(r.id); } catch (e: any) { toast(e.message, 'err'); } };
  const list = c.data ?? [];
  return (
    <>
      <Note>{t(WHO[role])}</Note>
      {c.isLoading && <div className="space-y-2 p-3">{[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100" />)}</div>}
      {!c.isLoading && !list.length && <Note>{q ? t('Nobody with that name.') : t('There is nobody you can message yet.')}</Note>}
      {(['ADMIN', 'TEACHER', 'STUDENT', 'PARENT'] as Group[]).map((g) => {
        const of = list.filter((x) => x.group === g); if (!of.length) return null;
        return <div key={g}><h3 className="px-3.5 pb-1 pt-2.5 text-[11px] font-extrabold uppercase tracking-wide text-slate-400">{t(GROUP_LABEL[g])}</h3>
          <ul>{of.map((x) => <li key={x.id}><button type="button" onClick={() => start(x.id)} className="flex w-full items-center gap-3 border-b border-slate-100 px-3.5 py-2 text-start hover:bg-indigo-50/50">
            <Avatar name={x.name} photoUrl={x.photoUrl} size={36} />
            <span className="min-w-0 flex-1"><span className="block truncate font-bold text-slate-800">{x.name}</span><span className="block truncate text-xs text-slate-500">{x.kind}</span></span>
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-700">{t('Message')}</span>
          </button></li>)}</ul></div>;
      })}
    </>
  );
}

function SchoolView({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useT();
  const s = useQuery({ queryKey: ['chatSchool'], queryFn: () => api.get<{ chats: { id: string; kind: string; name: string; emoji: string; people: string; lastAt: string; reportedAt: string | null; messages: number }[]; blocks: { blocker: string; blocked: string; createdAt: string }[] }>('/chat/school') });
  return (
    <>
      <Note><ShieldCheck className="me-1 inline size-3.5" />{t('To keep children safe, you can read every chat a student is in, and every chat someone reported. You only read; you cannot write in them.')}</Note>
      {s.isLoading && <div className="h-14 animate-pulse rounded-xl bg-slate-100 m-3" />}
      {s.data && !s.data.chats.length && <Note>{t('No student chats yet.')}</Note>}
      <ul>{s.data?.chats.map((x) => <li key={x.id}><button type="button" onClick={() => onOpen(x.id)} className="flex w-full items-center gap-3 border-b border-slate-100 px-3.5 py-2.5 text-start hover:bg-indigo-50/50">
        {x.kind === 'GROUP' ? <GroupIcon emoji={x.emoji} size={36} /> : <span className="grid size-9 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500"><MessageCircle className="size-4" /></span>}
        <span className="min-w-0 flex-1"><span className="flex items-center gap-1.5 font-bold text-slate-800"><span className="truncate">{x.kind === 'GROUP' ? x.name : x.people}</span>
          {x.reportedAt && <span className="rounded-full bg-red-100 px-2 text-[10px] font-extrabold text-red-700">🚩 {t('Reported')}</span>}</span>
          <span className="block truncate text-xs text-slate-500">{x.kind === 'GROUP' ? x.people : t('{n} messages', { n: x.messages })}</span></span>
        <span className="text-[11px] text-slate-400">{when(x.lastAt)}</span>
      </button></li>)}</ul>
      {!!s.data?.blocks.length && <>
        <h3 className="px-3.5 pb-1 pt-3 text-[11px] font-extrabold uppercase tracking-wide text-slate-400">{t('Blocks')}</h3>
        <ul className="px-3.5 pb-3 text-sm">{s.data.blocks.map((b, i) => <li key={i} className="border-b border-slate-100 py-1.5"><b>{b.blocker}</b> {t('blocked')} <b>{b.blocked}</b> <span className="text-xs text-slate-400">· {dayOf(b.createdAt)}</span></li>)}</ul>
      </>}
    </>
  );
}

// ---------------------------------------------------------------- one chat
function Conversation({ id, me, role, onBack }: { id: string; me: string; role: GuideRole; onBack: () => void }) {
  const { t } = useT(); const toast = useToast(); const qc = useQueryClient();
  const c = useQuery({ queryKey: ['chatThread', id], queryFn: () => api.get<Full>(`/chat/threads/${id}`), refetchInterval: 5_000 });
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false); const [sheet, setSheet] = useState<'block' | 'members' | 'add' | 'edit' | 'report' | 'delete' | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const d = c.data;
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [d?.messages.length]);
  useEffect(() => { qc.invalidateQueries({ queryKey: ['chatUnread'] }); }, [d?.messages.length, qc]);
  const fail = (e: any) => toast(e.message, 'err');
  const ok = (m: string) => toast(m);
  const send = async (audioId?: string) => {
    const body = text.trim(); if (!body && !audioId) return;
    setBusy(true);
    try { const r = await api.post<Full>(`/chat/threads/${id}/messages`, audioId ? { audioId } : { body }); qc.setQueryData(['chatThread', id], r); if (!audioId) setText(''); }
    catch (e) { fail(e); } finally { setBusy(false); }
  };
  const act = async (fn: () => Promise<unknown>, msg?: string) => { setMenu(false); try { await fn(); if (msg) ok(msg); await c.refetch(); qc.invalidateQueries({ queryKey: ['chatThreads'] }); } catch (e) { fail(e); } };
  if (c.isError) return <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-slate-500">{(c.error as Error).message}<button type="button" onClick={onBack} className="font-bold text-indigo-700">{t('Back')}</button></div>;
  if (!d) return <div className="flex flex-1 items-center justify-center"><span className="size-6 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" /></div>;
  let lastDay = '';
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2.5 border-b border-slate-200 px-3 py-2">
        <button type="button" onClick={onBack} aria-label={t('Back')} className="focus-ring grid size-8 place-items-center rounded-lg bg-indigo-50 text-indigo-700"><ArrowLeft className="size-4 rtl:rotate-180" /></button>
        {d.kind === 'GROUP' ? <GroupIcon emoji={d.emoji} size={38} /> : <Avatar name={d.name} photoUrl={d.photoUrl} size={38} />}
        <button type="button" disabled={d.kind !== 'GROUP'} onClick={() => setSheet('members')} className="min-w-0 flex-1 text-start">
          <span className="block truncate font-extrabold text-slate-800">{d.name}</span>
          <span className="block truncate text-xs text-slate-500">{d.kind === 'GROUP' ? d.members.map((m) => m.name).join(', ') : d.subtitle}</span>
        </button>
        {!d.readOnly && <div className="relative">
          <button type="button" onClick={() => setMenu(!menu)} aria-label={t('More')} aria-expanded={menu} className="focus-ring grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><MoreVertical className="size-5" /></button>
          {menu && <div role="menu" className="absolute end-0 top-9 z-10 w-56 overflow-hidden rounded-xl bg-white py-1 text-sm shadow-xl ring-1 ring-slate-200">
            {d.kind === 'GROUP' && <Item icon={<Users />} onClick={() => { setMenu(false); setSheet('members'); }}>{t('Members (names only)')}</Item>}
            {d.kind === 'GROUP' && (d.mine || role === 'SCHOOL_ADMIN') && <>
              <Item icon={<UserPlus />} onClick={() => { setMenu(false); setSheet('add'); }}>{t('Add members')}</Item>
              <Item icon={<Pencil />} onClick={() => { setMenu(false); setSheet('edit'); }}>{t('Name and who can write')}</Item>
            </>}
            <Item icon={d.muted ? <Bell /> : <BellOff />} onClick={() => act(() => api.post(`/chat/threads/${id}/mute`, { muted: !d.muted }), d.muted ? t('Notifications on') : t('Muted'))}>{d.muted ? t('Unmute') : t('Mute')}</Item>
            {d.kind === 'DIRECT' && d.canBlock && (d.blocked
              ? <Item icon={<Ban />} onClick={() => act(() => api.del(`/chat/blocks/${d.otherId}`), t('Unblocked'))}>{t('Unblock')}</Item>
              : <Item danger icon={<Ban />} onClick={() => { setMenu(false); setSheet('block'); }}>{t('Block')}</Item>)}
            {role !== 'SCHOOL_ADMIN' && <Item danger icon={<Flag />} onClick={() => { setMenu(false); setSheet('report'); }}>{t('Report to the principal')}</Item>}
            {d.kind === 'GROUP' && !d.mine && <Item danger icon={<LogOut />} onClick={() => act(async () => { await api.post(`/chat/threads/${id}/leave`); onBack(); }, t('You left the group'))}>{t('Leave group')}</Item>}
            {d.kind === 'GROUP' && (d.mine || role === 'SCHOOL_ADMIN') && <Item danger icon={<Trash2 />} onClick={() => { setMenu(false); setSheet('delete'); }}>{t('Delete group')}</Item>}
          </div>}
        </div>}
      </div>
      {d.readOnly && <p className="bg-amber-50 px-3 py-1.5 text-center text-xs font-semibold text-amber-800"><ShieldCheck className="me-1 inline size-3.5" />{t('School safety view: you can read this chat, not write in it.')}</p>}
      <div ref={box} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto bg-indigo-50/40 p-3" aria-live="polite">
        {!d.messages.length && <p className="m-auto max-w-[16rem] text-center text-sm text-slate-500">{d.kind === 'GROUP' ? t('Say hello to the group 👋') : t('Write your first message 👋')}</p>}
        {d.messages.map((m) => {
          const day = dayOf(m.createdAt); const sep = day !== lastDay; lastDay = day;
          const mine = m.senderId === me;
          return <div key={m.id} className="contents">
            {sep && <span className="self-center rounded-full bg-white px-2.5 py-0.5 text-[11px] text-slate-500 shadow-sm">{t(day)}</span>}
            <div className={cn('max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm', mine ? 'self-end rounded-ee-md bg-indigo-600 text-white' : 'self-start rounded-es-md bg-white text-slate-800')}>
              {!mine && (d.kind === 'GROUP' || d.readOnly) && <span className="block text-[11px] font-extrabold text-violet-700">{m.senderName ?? t('Someone')}</span>}
              {m.audioId && <div className="py-1"><VoicePlayer id={m.audioId} ms={m.audioMs} light={mine} /></div>}
              {m.body && <span className="whitespace-pre-wrap break-words">{m.body}</span>}
              <span className={cn('block text-end text-[10px]', mine ? 'text-indigo-100' : 'text-slate-400')}>{time(m.createdAt)}</span>
            </div>
          </div>;
        })}
      </div>
      {d.readOnly ? null : d.blocked
        ? <div className="border-t border-red-100 bg-red-50 p-3 text-center text-sm font-semibold text-red-700">⛔ {t('You blocked {name}. You don’t see their messages.', { name: d.name })}
            <button type="button" onClick={() => act(() => api.del(`/chat/blocks/${d.otherId}`), t('Unblocked'))} className="mx-auto mt-2 block rounded-xl bg-white px-4 py-1.5 text-indigo-700 shadow-sm">{t('Unblock')}</button></div>
        : !d.canWrite
          ? <p className="border-t border-slate-200 p-3 text-center text-xs text-slate-500">{t('Only the group owner writes in this group.')}</p>
          : <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex items-end gap-2 border-t border-slate-200 p-2.5">
              <VoiceButton disabled={busy} onClip={(clip) => send(clip.id)} />
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={2000} placeholder={t('Write a message…')} aria-label={t('Message')}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                className="max-h-28 min-h-10 min-w-0 flex-1 resize-none rounded-2xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-indigo-400" />
              <button type="submit" disabled={busy || !text.trim()} aria-label={t('Send')} className="focus-ring grid size-10 shrink-0 place-items-center rounded-full bg-indigo-600 text-white disabled:opacity-40"><Send className="size-4 rtl:rotate-180" /></button>
            </form>}

      {sheet === 'block' && <Sheet onClose={() => setSheet(null)} title={`⛔ ${t('Block {name}?', { name: d.name })}`}>
        <p className="text-sm text-slate-600">{t('You will not see their messages any more, and you get no notifications from them. They are not told. You can unblock them at any time. The principal can see who blocked whom.')}</p>
        <Actions onCancel={() => setSheet(null)} danger label={t('Block')} onOk={() => act(async () => { await api.post(`/chat/blocks/${d.otherId}`); setSheet(null); }, t('Blocked'))} />
      </Sheet>}
      {sheet === 'report' && <ReportSheet id={id} onClose={() => setSheet(null)} onDone={() => { setSheet(null); ok(t('Sent to the principal')); }} />}
      {sheet === 'delete' && <Sheet onClose={() => setSheet(null)} title={`🗑️ ${t('Delete this group?')}`}>
        <p className="text-sm text-slate-600">{t('The group and all its messages are deleted for everyone.')}</p>
        <Actions onCancel={() => setSheet(null)} danger label={t('Delete group')} onOk={() => act(async () => { await api.del(`/chat/groups/${id}`); onBack(); }, t('Group deleted'))} />
      </Sheet>}
      {sheet === 'members' && <Sheet onClose={() => setSheet(null)} title={`👥 ${t('Members')}`}>
        <p className="mb-2 text-xs text-slate-500">{t('Only names are shown.')}</p>
        <ul>{d.members.map((m) => <li key={m.id} className="flex items-center gap-2.5 border-b border-slate-100 py-1.5">
          <Avatar name={m.name} photoUrl={m.photoUrl} size={30} /><b className="flex-1 text-sm text-slate-800">{m.name}</b>
          {m.owner && <span className="rounded-full bg-indigo-50 px-2 text-[11px] font-extrabold text-indigo-700">{t('Group owner')}</span>}
          {!m.owner && (d.mine || role === 'SCHOOL_ADMIN') && <button type="button" aria-label={t('Remove {name}', { name: m.name })} onClick={() => act(() => api.patch(`/chat/groups/${id}`, { remove: [m.id] }), t('Removed'))} className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><X className="size-4" /></button>}
        </li>)}</ul>
      </Sheet>}
      {sheet === 'add' && <PickSheet title={`➕ ${t('Add members')}`} skip={d.members.map((m) => m.id)} onClose={() => setSheet(null)}
        onPick={(add) => act(async () => { await api.patch(`/chat/groups/${id}`, { add }); setSheet(null); }, t('Members added'))} />}
      {sheet === 'edit' && <EditSheet d={d} onClose={() => setSheet(null)} onSave={(v) => act(async () => { await api.patch(`/chat/groups/${id}`, v); setSheet(null); }, t('Saved'))} />}
    </div>
  );
}

function Item({ icon, children, onClick, danger }: { icon: React.ReactElement<{ className?: string }>; children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return <button type="button" role="menuitem" onClick={onClick} className={cn('flex w-full items-center gap-2.5 px-3.5 py-2 text-start font-semibold hover:bg-slate-50', danger ? 'text-red-600' : 'text-slate-700')}>
    <span className="[&>svg]:size-4">{icon}</span>{children}</button>;
}

function Sheet({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  const { t } = useT();
  return <div className="absolute inset-0 z-20 flex items-end bg-slate-900/40" onClick={onClose}>
    <div role="dialog" aria-label={title} className="max-h-[90%] w-full overflow-y-auto rounded-t-2xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
      <div className="mb-2 flex items-center gap-2"><h3 className="flex-1 text-base font-extrabold text-slate-800">{title}</h3>
        <button type="button" onClick={onClose} aria-label={t('Close')} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"><X className="size-4" /></button></div>
      {children}
    </div>
  </div>;
}

function Actions({ onCancel, onOk, label, danger, disabled }: { onCancel: () => void; onOk: () => void; label: string; danger?: boolean; disabled?: boolean }) {
  const { t } = useT();
  return <div className="mt-4 flex justify-end gap-2">
    <button type="button" onClick={onCancel} className="rounded-xl bg-slate-100 px-4 py-2 text-sm font-bold text-slate-700">{t('Cancel')}</button>
    <button type="button" disabled={disabled} onClick={onOk} className={cn('rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-40', danger ? 'bg-red-100 text-red-700' : 'bg-indigo-600 text-white')}>{label}</button>
  </div>;
}

function ReportSheet({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const { t } = useT(); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false); const toast = useToast();
  return <Sheet onClose={onClose} title={`🚩 ${t('Report to the principal')}`}>
    <p className="text-sm text-slate-600">{t('The principal is told and can read this chat. Write what is wrong (you can leave it empty).')}</p>
    <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} className="mt-2 w-full rounded-xl border border-slate-200 p-2.5 text-sm outline-none focus:border-indigo-400" placeholder={t('What happened?')} />
    <Actions onCancel={onClose} danger disabled={busy} label={t('Report')} onOk={async () => { setBusy(true); try { await api.post(`/chat/threads/${id}/report`, { note }); onDone(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); } }} />
  </Sheet>;
}

const EMOJI = ['👥', '📚', '🧮', '🎨', '⚽', '🔬', '🎵', '🌟', '🦁', '🐬', '🦜', '📣'];

/** Choose people from my contacts (for a new group, or to add to one). */
function Picker({ picked, setPicked, skip = [] }: { picked: string[]; setPicked: (v: string[]) => void; skip?: string[] }) {
  const { t } = useT(); const [q, setQ] = useState(''); const [g, setG] = useState<Group | 'ALL'>('ALL');
  const c = useContacts(q);
  const list = (c.data ?? []).filter((x) => !skip.includes(x.id) && (g === 'ALL' || x.group === g));
  const groups = [...new Set((c.data ?? []).map((x) => x.group))];
  const all = list.length > 0 && list.every((x) => picked.includes(x.id));
  return <div>
    <label className="flex items-center gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-slate-500"><Search className="size-4" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search a name')} className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none" /></label>
    {groups.length > 1 && <div className="mt-2 flex flex-wrap gap-1.5">{(['ALL', ...groups] as (Group | 'ALL')[]).map((k) => <button key={k} type="button" onClick={() => setG(k)}
      className={cn('rounded-full px-3 py-1 text-xs font-bold', g === k ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600')}>{k === 'ALL' ? t('Everyone') : t(GROUP_LABEL[k])}</button>)}</div>}
    {list.length > 1 && <label className="mt-2 flex items-center gap-2 text-xs font-bold text-indigo-700"><input type="checkbox" checked={all} onChange={() => setPicked(all ? picked.filter((p) => !list.some((x) => x.id === p)) : [...new Set([...picked, ...list.map((x) => x.id)])])} className="size-4 accent-indigo-600" />{t('Choose all shown ({n})', { n: list.length })}</label>}
    <ul className="mt-1 max-h-64 overflow-y-auto">{list.map((x) => <li key={x.id}><label className="flex items-center gap-2.5 border-b border-slate-100 py-1.5">
      <input type="checkbox" checked={picked.includes(x.id)} onChange={() => setPicked(picked.includes(x.id) ? picked.filter((p) => p !== x.id) : [...picked, x.id])} className="size-4 accent-indigo-600" />
      <Avatar name={x.name} photoUrl={x.photoUrl} size={28} /><span className="min-w-0 flex-1"><b className="block truncate text-sm text-slate-800">{x.name}</b><span className="block truncate text-[11px] text-slate-500">{x.kind}</span></span>
    </label></li>)}</ul>
    {c.isLoading && <div className="mt-2 h-10 animate-pulse rounded-xl bg-slate-100" />}
  </div>;
}

function GroupSheet({ onClose, onMade }: { onClose: () => void; onMade: (id: string) => void }) {
  const { t } = useT(); const toast = useToast();
  const [name, setName] = useState(''); const [emoji, setEmoji] = useState('👥'); const [picked, setPicked] = useState<string[]>([]); const [ownerOnly, setOwnerOnly] = useState(false); const [busy, setBusy] = useState(false);
  return <Sheet onClose={onClose} title={`👥 ${t('Make a group')}`}>
    <p className="mb-2 text-xs text-slate-500">{t('Members see only each other’s names.')}</p>
    <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={t('Group name, e.g. Maths helpers')} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
    <div className="mt-2 flex flex-wrap gap-1">{EMOJI.map((e) => <button key={e} type="button" onClick={() => setEmoji(e)} aria-pressed={emoji === e} className={cn('grid size-8 place-items-center rounded-lg text-lg', emoji === e ? 'bg-indigo-100 ring-2 ring-indigo-400' : 'bg-slate-50')}>{e}</button>)}</div>
    <h4 className="mt-3 text-[11px] font-extrabold uppercase tracking-wide text-slate-400">{t('Choose members')} {picked.length ? `· ${picked.length}` : ''}</h4>
    <Picker picked={picked} setPicked={setPicked} />
    <label className="mt-3 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={ownerOnly} onChange={(e) => setOwnerOnly(e.target.checked)} className="size-4 accent-indigo-600" />{t('Only I can write (like a notice board)')}</label>
    <Actions onCancel={onClose} disabled={busy || name.trim().length < 2 || !picked.length} label={t('Make group')}
      onOk={async () => { setBusy(true); try { const r = await api.post<{ id: string }>('/chat/groups', { name: name.trim(), emoji, memberIds: picked, ownerOnly }); onMade(r.id); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); } }} />
  </Sheet>;
}

function PickSheet({ title, skip, onClose, onPick }: { title: string; skip: string[]; onClose: () => void; onPick: (ids: string[]) => void }) {
  const { t } = useT(); const [picked, setPicked] = useState<string[]>([]);
  return <Sheet onClose={onClose} title={title}><Picker picked={picked} setPicked={setPicked} skip={skip} />
    <Actions onCancel={onClose} disabled={!picked.length} label={t('Add {n}', { n: picked.length })} onOk={() => onPick(picked)} /></Sheet>;
}

function EditSheet({ d, onClose, onSave }: { d: Full; onClose: () => void; onSave: (v: { name: string; emoji: string; ownerOnly: boolean }) => void }) {
  const { t } = useT(); const [name, setName] = useState(d.name); const [emoji, setEmoji] = useState(d.emoji || '👥'); const [ownerOnly, setOwnerOnly] = useState(d.ownerOnly);
  return <Sheet onClose={onClose} title={`✏️ ${t('Group')}`}>
    <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
    <div className="mt-2 flex flex-wrap gap-1">{EMOJI.map((e) => <button key={e} type="button" onClick={() => setEmoji(e)} aria-pressed={emoji === e} className={cn('grid size-8 place-items-center rounded-lg text-lg', emoji === e ? 'bg-indigo-100 ring-2 ring-indigo-400' : 'bg-slate-50')}>{e}</button>)}</div>
    <label className="mt-3 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={ownerOnly} onChange={(e) => setOwnerOnly(e.target.checked)} className="size-4 accent-indigo-600" />{t('Only the owner can write (like a notice board)')}</label>
    <Actions onCancel={onClose} disabled={name.trim().length < 2} label={t('Save')} onOk={() => onSave({ name: name.trim(), emoji, ownerOnly })} />
  </Sheet>;
}

// ================================================================ assistant
interface Page { href: string; title: string; text: string }
/** Every page of this role's guide (and its start page), once. */
function pagesFor(role: GuideRole): Page[] {
  const g = GUIDES[role]; const seen = new Map<string, Page>();
  seen.set(g.start, { href: g.start, title: 'Getting started', text: 'Step-by-step training and a tour of every part of Knowledge Gate.' });
  for (const p of g.parts) for (const s of p.steps) if (s.href && !seen.has(s.href)) seen.set(s.href, { href: s.href, title: s.title, text: s.text });
  return [...seen.values()];
}
/** Words people write (also in Roman Urdu / Hindi) and the English words used in the guide. */
const SYN: [RegExp, string][] = [
  [/haa?zri|hazree|حاضری|हाज़िरी|हाजिरी|absent|present|register/i, 'attendance'], [/ghar ka kaam|kaam|होमवर्क|ہوم ورک/i, 'homework'], [/imt[ie]han|paper|test|امتحان|परीक्षा/i, 'exams tests'],
  [/nat[ie]ja|result|marks|number|grade|report card|نتیجہ|रिजल्ट|नतीजा/i, 'results marks grading report'], [/kitab|kitaab|کتاب|किताब|page/i, 'books'], [/khel|کھیل|खेल|puzzle/i, 'games'],
  [/paigh?am|baat|chat|message|پیغام|संदेश|मैसेज/i, 'messages chat'], [/password|login|sign in|پاس ورڈ|पासवर्ड/i, 'password login cards'], [/timetable|time table|period|ٹائم ٹیبل|टाइमटेबल/i, 'timetable'],
  [/chutt?i|holiday|calendar|چھٹی|छुट्टी/i, 'calendar holidays'], [/lesson plan|plan|سبق|पाठ/i, 'lesson planner plans'], [/whiteboard|board/i, 'whiteboard'], [/ai|owl|robot/i, 'ai owl'],
  [/student|bach|bachay|بچے|बच्चे|child/i, 'students children'], [/teacher|ustad|استاد|शिक्षक/i, 'teachers'], [/licen[cs]e|seat/i, 'licences'], [/seat|seating|bethna/i, 'seating plans'],
  [/star|badge|reward|inaam|انعام|इनाम/i, 'rewards stars badges'], [/news|timeline|photo/i, 'timeline'], [/mail|email|letter/i, 'mail'],
];
const STOP = new Set('a an the to of in on for and or i my me how do does can where what is are find see go get want with from it this that at be'.split(' '));
function match(q: string, pages: Page[]) {
  const extra = SYN.filter(([r]) => r.test(q)).map(([, w]) => w).join(' ');
  const words = `${q} ${extra}`.toLowerCase().split(/[^a-z0-9\u0600-\u06ff\u0900-\u097f]+/).filter((w) => w.length > 2 && !STOP.has(w));
  if (!words.length) return [];
  return pages.map((p) => {
    const title = p.title.toLowerCase(); const text = `${p.text} ${p.href}`.toLowerCase();
    const score = words.reduce((n, w) => n + (title.includes(w) ? 3 : 0) + (text.includes(w) ? 1 : 0) + (w.length > 4 && title.includes(w.slice(0, -1)) ? 1 : 0), 0);
    return { p, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3).map((x) => x.p);
}
const CHIPS: Record<GuideRole, string[]> = {
  SCHOOL_ADMIN: ['Who is absent today?', 'Add a new student', 'Print login cards', 'Report cards'],
  TEACHER: ['How do I mark attendance?', 'Give homework', 'Enter exam marks', 'Make a lesson plan'],
  STUDENT: ['Where is my homework?', 'Play a game', 'Read my book'],
  PARENT: ['My child’s homework', 'Exam results', 'Message the teacher'],
};

interface AiMsg { mine?: boolean; text: string; links?: Page[]; wait?: boolean }
function AssistantPanel({ role, onClose }: { role: GuideRole; onClose: () => void }) {
  const { t, lang } = useT();
  const pages = useMemo(() => pagesFor(role), [role]);
  const [msgs, setMsgs] = useState<AiMsg[]>([{ text: t('👋 Hi! I am your helper. Ask me anything about Knowledge Gate and I will show you where to find it.') }]);
  const [q, setQ] = useState(''); const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' }); }, [msgs]);
  const ask = async (question: string) => {
    question = question.trim(); if (!question) return; setQ('');
    setMsgs((m) => [...m, { mine: true, text: question }, { text: '…', wait: true }]);
    const local = match(question, pages);
    let reply: AiMsg;
    try {
      const r = await api.post<{ ai: boolean; answer?: string; links?: string[] }>('/assistant/ask', { question, pages, lang });
      const links = (r.links ?? []).map((h) => pages.find((p) => p.href === h)).filter(Boolean) as Page[];
      reply = r.ai && r.answer ? { text: r.answer, links: links.length ? links : undefined } : fallback(local);
    } catch { reply = fallback(local); }
    setMsgs((m) => [...m.filter((x) => !x.wait), reply]);
  };
  const fallback = (local: Page[]): AiMsg => local.length
    ? { text: t('This is where to go:'), links: local }
    : { text: t('I am not sure yet. Try other words, or open Getting started for a tour of every page.'), links: [pages[0]] };
  return (
    <>
      <Head title={t('Assistant')} icon={<Sparkles className="size-5" />} onClose={onClose} tone="ai" />
      <div ref={box} className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto bg-amber-50/50 p-3" aria-live="polite">
        {msgs.map((m, i) => <div key={i} className={cn('max-w-[88%] rounded-2xl px-3 py-2 text-sm shadow-sm', m.mine ? 'self-end bg-amber-500 text-white' : 'self-start bg-white text-slate-800')}>
          {m.wait ? <span className="inline-flex gap-1 py-1">{[0, 1, 2].map((k) => <span key={k} className="size-1.5 animate-bounce rounded-full bg-amber-400" style={{ animationDelay: `${k * 120}ms` }} />)}</span> : <span className="whitespace-pre-wrap">{m.text}</span>}
          {m.links?.map((p) => <Link key={p.href} href={p.href} onClick={onClose} className="mt-2 flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 hover:bg-amber-100">
            <span className="min-w-0 flex-1"><b className="block text-[13px] text-slate-800">{t(p.title)}</b><span className="line-clamp-2 block text-xs text-slate-500">{t(p.text)}</span></span>
            <span className="shrink-0 whitespace-nowrap text-xs font-extrabold text-orange-600">{t('Go')} ›</span>
          </Link>)}
        </div>)}
      </div>
      <div className="flex flex-wrap gap-1.5 bg-amber-50/50 px-3 pb-2">{CHIPS[role].map((c) => <button key={c} type="button" onClick={() => ask(t(c))} className="rounded-full border border-amber-200 bg-white px-3 py-1 text-xs font-bold text-orange-700 hover:bg-amber-50">{t(c)}</button>)}</div>
      <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex items-center gap-2 border-t border-slate-200 p-2.5">
        <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={500} placeholder={t('Ask anything… e.g. where do I find the results?')} aria-label={t('Your question')}
          className="min-w-0 flex-1 rounded-full border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-amber-400" />
        <button type="submit" disabled={!q.trim()} aria-label={t('Ask')} className="focus-ring grid size-10 shrink-0 place-items-center rounded-full bg-amber-500 text-white disabled:opacity-40"><Send className="size-4 rtl:rotate-180" /></button>
      </form>
    </>
  );
}
