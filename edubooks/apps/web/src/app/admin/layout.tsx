'use client';
import { BookMarked, BookOpen, Trophy, LayoutDashboard, Library, Tags, ScrollText, Package, Building2, KeyRound, Sparkles, Receipt, Gamepad2, RefreshCw, DatabaseBackup, CalendarDays, MessageCircle, Palette, TrendingUp, GraduationCap, LineChart, FlaskConical, Building, Users, Mail, AtSign, UserCog, Presentation, FileSignature, BookHeart, Wallet } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session';
import { NavGroup, NavItem, Shell } from '@/components/shell';

const A = 'PUBLISHER_ADMIN', E = 'PUBLISHER_EDITOR', S = 'PUBLISHER_SALES';
const GROUPS = (r: string[]): NavGroup[] => (r.includes(A) || r.includes(E)
  ? [{ id: 'content', label: 'Books & content', color: '#a78bfa' }, { id: 'money', label: 'Schools & sales', color: '#4ade80' }, { id: 'talk', label: 'Messages', color: '#38bdf8' },
    { id: 'teachers', label: 'Teachers & events', color: '#fb923c' }, { id: 'reports', label: 'Reports', color: '#60a5fa' }, { id: 'settings', label: 'Settings', color: '#94a3b8' }]
  : [{ id: 'money', label: 'Schools & sales', color: '#4ade80' }, { id: 'catalogue', label: 'Catalogue', color: '#a78bfa' }, { id: 'talk', label: 'Messages', color: '#38bdf8' },
    { id: 'help', label: 'Help for schools', color: '#fb923c' }, { id: 'reports', label: 'Reports', color: '#60a5fa' }]);
const NAV: NavItem[] = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard, exact: true, roles: [A, E] },
  { href: '/admin/library', label: 'All books', icon: BookOpen, roles: [A, E, S], group: (r) => (r.includes(A) || r.includes(E) ? 'content' : 'catalogue') },
  { href: '/admin/books', label: 'Book Packages', icon: Library, roles: [A, E], group: 'content' },
  { href: '/admin/products', label: 'Products & Bundles', icon: Package, roles: [A, E, S], group: (r) => (r.includes(A) || r.includes(E) ? 'content' : 'catalogue') },
  { href: '/admin/stories', label: 'Story Library', icon: BookHeart, roles: [A, E], group: 'content' },
  { href: '/admin/games', label: 'Game Library', icon: Gamepad2, roles: [A, E], group: 'content' },
  { href: '/admin/catalog', label: 'Curricula & Grades', icon: Tags, roles: [A, E], group: 'content' },
  { href: '/admin/book-guide', label: 'Book guide (AI)', icon: BookMarked, roles: [A, E, S], group: (r) => (r.includes(A) || r.includes(E) ? 'content' : 'help') },
  { href: '/admin/schools', label: 'Schools', icon: Building2, roles: [A, E, S], group: 'money' },
  { href: '/admin/orders', label: 'Orders', icon: Receipt, roles: [A, S], group: 'money' },
  { href: '/admin/payments', label: 'Payments', icon: Wallet, roles: [A, S], group: 'money', badge: 'payments' },
  { href: '/admin/licences', label: 'Licences', icon: KeyRound, roles: [A, E, S], group: 'money' },
  { href: '/admin/sales', label: 'Sales', icon: TrendingUp, roles: [A, S], group: (r) => (r.includes(A) || r.includes(E) ? 'money' : undefined) },
  { href: '/admin/my-demo', label: 'My demo accounts', icon: Presentation, roles: [A, S], group: 'money' },
  { href: '/admin/mail', label: 'Mail', icon: Mail, roles: [A, E, S], group: 'talk', badge: 'mail' },
  { href: '/admin/messages', label: 'Messages', icon: MessageCircle, roles: [A], group: 'talk', badge: 'messages' },
  { href: '/admin/training', label: 'Teacher Training', icon: GraduationCap, roles: [A, E, S], group: (r) => (r.includes(A) || r.includes(E) ? 'teachers' : 'help') },
  { href: '/admin/academy', label: 'Teacher Academy', icon: BookOpen, roles: [A, E, S], group: (r) => (r.includes(A) || r.includes(E) ? 'teachers' : 'help') },
  { href: '/admin/competitions', label: 'Competitions', icon: Trophy, roles: [A], group: 'teachers' },
  { href: '/admin/calendar', label: 'Academic Calendar', icon: CalendarDays, roles: [A, E, S], group: (r) => (r.includes(A) || r.includes(E) ? 'teachers' : 'help') },
  { href: '/admin/ai', label: 'AI Assistant', icon: Sparkles, roles: [A, E, S], group: (r) => (r.includes(A) || r.includes(E) ? 'teachers' : 'help') },
  { href: '/admin/insights', label: 'Usage Insights', icon: LineChart, roles: [A, E], group: 'reports' },
  { href: '/admin/audit', label: 'Audit Log', icon: ScrollText, roles: [A, E], group: 'reports' },
  { href: '/admin/users', label: 'Users', icon: Users, roles: [A], group: 'settings' },
  { href: '/admin/team', label: 'Team', icon: UserCog, roles: [A], group: 'settings' },
  { href: '/admin/company', label: 'Company & Currency', icon: Building, roles: [A], group: 'settings' },
  { href: '/admin/branding', label: 'Branding', icon: Palette, roles: [A], group: 'settings' },
  { href: '/admin/email', label: 'Email settings', icon: AtSign, roles: [A], group: 'settings' },
  { href: '/admin/agreement', label: 'School agreement', icon: FileSignature, roles: [A], group: 'settings' },
  { href: '/admin/demo', label: 'Demo data', icon: FlaskConical, roles: [A], group: 'settings' },
  { href: '/admin/updates', label: 'Updates', icon: RefreshCw, roles: [A], group: 'settings' },
  { href: '/admin/backups', label: 'Backups', icon: DatabaseBackup, roles: [A], group: 'settings' },
];
const LABEL: Record<string, string> = { PUBLISHER_ADMIN: 'Super admin', PUBLISHER_EDITOR: 'Editor', PUBLISHER_SALES: 'Sales' };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = useMe(); const money = !!me.data?.roles.some((r) => r === A || r === S);
  // red counts in the menu: payment proofs to check, unread mail
  const pay = useQuery({ queryKey: ['navPayments'], queryFn: () => api.get<any>('/publishing/payments?status=PROOF_SENT'), enabled: money, refetchInterval: 120_000, retry: false });
  const mail = useQuery({ queryKey: ['mailUnread'], queryFn: () => api.get<{ unread: number }>('/mail/unread'), enabled: !!me.data, refetchInterval: 60_000, retry: false });
  return (
    <Shell role={[A, E, S]} theme="publisher" nav={NAV} groups={GROUPS} counts={{ payments: pay.data?.totals?.proofs, mail: mail.data?.unread }} subtitle="Publisher" deny="This area is for publisher staff only."
      roleLabel={(me) => me.roles.map((r) => LABEL[r]).filter(Boolean).join(', ')}>{children}</Shell>
  );
}
