'use client';
import { Compass, ArrowLeftRight, School, GraduationCap, KeyRound, LayoutDashboard, Users, CalendarDays, HeartHandshake, UserCheck, Clock, Award, LineChart, FileText, MessagesSquare, Bird, Building, Mail , ListChecks, Sparkles, BarChart3, Newspaper, Trophy, Landmark, Medal, Calculator, Armchair, FileSignature, BookHeart } from 'lucide-react';
import { AgreementGate } from '@/components/agreement';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { NavGroup, NavItem, Shell } from '@/components/shell';

const GROUPS: NavGroup[] = [
  { id: 'people', label: 'People', color: '#f472b6' }, { id: 'day', label: 'Daily school', color: '#4ade80' }, { id: 'results', label: 'Exams & results', color: '#60a5fa' },
  { id: 'books', label: 'Books & stories', color: '#a78bfa' }, { id: 'talk', label: 'Messages', color: '#38bdf8' }, { id: 'events', label: 'Rewards & events', color: '#facc15' },
  { id: 'ai', label: 'AI & training', color: '#fb923c' },
];
const NAV: NavItem[] = [
  { href: '/school', label: 'Overview', icon: LayoutDashboard, exact: true },
  { href: '/school/students', label: 'Students', icon: Users, group: 'people' },
  { href: '/school/teachers', label: 'Teachers', icon: GraduationCap, group: 'people' },
  { href: '/school/parents', label: 'Parents', icon: HeartHandshake, group: 'people' },
  { href: '/school/classes', label: 'Classes', icon: School, group: 'people' },
  { href: '/school/transfers', label: 'Transfer requests', icon: ArrowLeftRight, group: 'people' },
  { href: '/school/attendance', label: 'Attendance', icon: UserCheck, group: 'day' },
  { href: '/school/timetable', label: 'Timetable', icon: Clock, group: 'day' },
  { href: '/school/calendar', label: 'Academic calendar', icon: CalendarDays, group: 'day' },
  { href: '/school/seating', label: 'Seating plans', icon: Armchair, group: 'day' },
  { href: '/school/checklists', label: 'Checklists', icon: ListChecks, group: 'day' },
  { href: '/school/exams', label: 'Exams', icon: FileText, group: 'results' },
  { href: '/school/grading', label: 'Grading', icon: Calculator, group: 'results' },
  { href: '/school/insights', label: 'Insights', icon: LineChart, group: 'results' },
  { href: '/school/compare', label: 'Compare classes', icon: BarChart3, group: 'results' },
  { href: '/school/licences', label: 'Book licences', icon: KeyRound, group: 'books' },
  { href: '/school/stories', label: 'Stories', icon: BookHeart, group: 'books', badge: 'requests' },
  { href: '/school/publisher', label: 'Our publisher', icon: Building, group: 'books' },
  { href: '/school/agreement', label: 'Agreement', icon: FileSignature, group: 'books' },
  { href: '/school/mail', label: 'Mail', icon: Mail, group: 'talk', badge: 'mail' },
  { href: '/school/messages', label: 'Messages', icon: MessagesSquare, group: 'talk', badge: 'messages' },
  { href: '/school/timeline', label: 'Timeline', icon: Newspaper, group: 'talk' },
  { href: '/school/rewards', label: 'Class rewards', icon: Trophy, group: 'events' },
  { href: '/school/fame', label: 'Hall of Fame', icon: Landmark, group: 'events' },
  { href: '/school/competitions', label: 'Competitions', icon: Medal, group: 'events' },
  { href: '/school/ai', label: 'AI', icon: Sparkles, group: 'ai' },
  { href: '/school/tutor', label: 'Ask Owl (AI tutor)', icon: Bird, group: 'ai' },
  { href: '/school/academy', label: 'Teacher Academy', icon: GraduationCap, group: 'ai' },
  { href: '/school/training', label: 'Teacher training', icon: Award, group: 'ai' },
  { href: '/school/start', label: 'Getting started', icon: Compass, foot: true },
];

export default function SchoolLayout({ children }: { children: React.ReactNode }) {
  // red counts in the menu: story requests, unread messages and mail
  const reqs = useQuery({ queryKey: ['storyRequests'], queryFn: () => api.get<any[]>('/school/story-requests'), refetchInterval: 120_000, retry: false });
  const msgs = useQuery({ queryKey: ['unreadMessages'], queryFn: () => api.get<{ unread: number }>('/messages/unread'), refetchInterval: 30_000, retry: false });
  const mail = useQuery({ queryKey: ['mailUnread'], queryFn: () => api.get<{ unread: number }>('/mail/unread'), refetchInterval: 60_000, retry: false });
  return <Shell role="SCHOOL_ADMIN" roleLabel="School admin" nav={NAV} groups={GROUPS} counts={{ requests: reqs.data?.length, messages: msgs.data?.unread, mail: mail.data?.unread }} theme="school" deny="This area is for school administrators."><AgreementGate>{children}</AgreementGate></Shell>;
}
