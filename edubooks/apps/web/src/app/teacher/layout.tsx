'use client';
import { Compass, BookMarked, ClipboardList, Gamepad2, Library, LayoutDashboard, NotebookPen, Sparkles, Users, CalendarDays, UserCheck, Clock, GraduationCap, LineChart, FileText, MessagesSquare, Bird, Building, Presentation, Mail, ListChecks, BarChart3, Palette, Newspaper, Trophy, Landmark, Medal, Calculator, Armchair, BookHeart, Award } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { NavGroup, NavItem, Shell } from '@/components/shell';

const GROUPS: NavGroup[] = [
  { id: 'teach', label: 'Teach', color: '#a78bfa' }, { id: 'marks', label: 'Tests & marks', color: '#60a5fa' }, { id: 'day', label: 'My day', color: '#4ade80' },
  { id: 'talk', label: 'Messages', color: '#38bdf8' }, { id: 'events', label: 'Rewards & events', color: '#facc15' },
];
const NAV: NavItem[] = [
  { href: '/teacher', label: 'Dashboard', icon: LayoutDashboard, exact: true },
  { href: '/teacher/books', label: 'My books', icon: Library },
  { href: '/teacher/classes', label: 'Classes & reports', icon: Users },
  { href: '/teacher/whiteboard', label: 'Whiteboard', icon: Presentation, group: 'teach' },
  { href: '/teacher/plans', label: 'Lesson planner', icon: NotebookPen, group: 'teach' },
  { href: '/teacher/book-work', label: 'Book work', icon: Palette, group: 'teach' },
  { href: '/teacher/games', label: 'Games', icon: Gamepad2, group: 'teach' },
  { href: '/teacher/stories', label: 'Stories', icon: BookHeart, group: 'teach' },
  { href: '/teacher/ai', label: 'AI assistant', icon: Sparkles, group: 'teach' },
  { href: '/teacher/tutor', label: 'Ask Owl (AI tutor)', icon: Bird, group: 'teach' },
  { href: '/teacher/assessments', label: 'Assessments', icon: ClipboardList, group: 'marks' },
  { href: '/teacher/questions', label: 'Question bank', icon: BookMarked, group: 'marks' },
  { href: '/teacher/exams', label: 'Exams', icon: FileText, group: 'marks' },
  { href: '/teacher/grading', label: 'Grading', icon: Calculator, group: 'marks' },
  { href: '/teacher/insights', label: 'Insights', icon: LineChart, group: 'marks' },
  { href: '/teacher/compare', label: 'Compare classes', icon: BarChart3, group: 'marks' },
  { href: '/teacher/attendance', label: 'Attendance', icon: UserCheck, group: 'day' },
  { href: '/teacher/timetable', label: 'Timetable', icon: Clock, group: 'day' },
  { href: '/teacher/calendar', label: 'Academic calendar', icon: CalendarDays, group: 'day' },
  { href: '/teacher/seating', label: 'Seating plans', icon: Armchair, group: 'day' },
  { href: '/teacher/checklists', label: 'Checklists', icon: ListChecks, group: 'day' },
  { href: '/teacher/mail', label: 'Mail', icon: Mail, group: 'talk', badge: 'mail' },
  { href: '/teacher/messages', label: 'Messages', icon: MessagesSquare, group: 'talk', badge: 'messages' },
  { href: '/teacher/timeline', label: 'Timeline', icon: Newspaper, group: 'talk' },
  { href: '/teacher/rewards', label: 'Class rewards', icon: Trophy, group: 'events' },
  { href: '/teacher/fame', label: 'Hall of Fame', icon: Landmark, group: 'events' },
  { href: '/teacher/competitions', label: 'Competitions', icon: Medal, group: 'events' },
  { href: '/teacher/academy', label: 'Teacher Academy', icon: Award, foot: true },
  { href: '/teacher/training', label: 'Training', icon: GraduationCap, foot: true },
  { href: '/teacher/publisher', label: 'Our publisher', icon: Building, foot: true },
  { href: '/teacher/start', label: 'Getting started', icon: Compass, foot: true },
];
export default function TeacherLayout({ children }: { children: React.ReactNode }) {
  // the Hall of Fame is in the menu only when the school admin shows it to teachers
  const fame = useQuery({ queryKey: ['fameShown'], queryFn: () => api.get<{ shown: boolean }>('/fame/shown'), staleTime: 300_000 });
  const msgs = useQuery({ queryKey: ['unreadMessages'], queryFn: () => api.get<{ unread: number }>('/messages/unread'), refetchInterval: 30_000, retry: false });
  const mail = useQuery({ queryKey: ['mailUnread'], queryFn: () => api.get<{ unread: number }>('/mail/unread'), refetchInterval: 60_000, retry: false });
  return <Shell role="TEACHER" roleLabel="Teacher" groups={GROUPS} counts={{ messages: msgs.data?.unread, mail: mail.data?.unread }} nav={NAV.filter((n) => n.href !== '/teacher/fame' || fame.data?.shown)}>{children}</Shell>;
}
