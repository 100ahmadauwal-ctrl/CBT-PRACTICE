import {
  Home, ClipboardList, Award, BookOpen, Timer, LineChart, Bookmark, History, Trophy, Megaphone,
  CreditCard, UserCircle, Users, GraduationCap, School, Layers, FileQuestion, Library, KeyRound,
  ScrollText, Settings, PlusCircle, BarChart3, Bell, Archive,
} from 'lucide-react';

/** Sidebar groups and the four bottom-nav items for each role. */
export const NAV = {
  student: {
    groups: [
      {
        label: null,
        items: [
          { to: '/student', label: 'Home', icon: Home, end: true },
          { to: '/student/exams', label: 'Exams', icon: ClipboardList },
          { to: '/student/results', label: 'Results', icon: Award },
          { to: '/student/leaderboard', label: 'Leaderboard', icon: Trophy },
        ],
      },
      {
        label: 'Practice',
        items: [
          { to: '/student/practice', label: 'Practice questions', short: 'Practice', icon: BookOpen },
          { to: '/student/mock', label: 'Mock exam', icon: Timer },
          { to: '/student/analytics', label: 'My progress', icon: LineChart },
          { to: '/student/bookmarks', label: 'Bookmarks', icon: Bookmark },
          { to: '/student/history', label: 'History', icon: History },
        ],
      },
      {
        label: 'Account',
        items: [
          { to: '/announcements', label: 'Announcements', icon: Megaphone },
          { to: '/notifications', label: 'Notifications', icon: Bell },
          { to: '/student/subscription', label: 'Subscription', icon: CreditCard, subscriptionOnly: true },
          { to: '/profile', label: 'My profile', icon: UserCircle },
        ],
      },
    ],
    bottom: ['/student', '/student/exams', '/student/practice', '/student/results'],
  },
  staff: {
    groups: [
      {
        label: null,
        items: [
          { to: '/staff', label: 'Home', icon: Home, end: true },
          { to: '/staff/questions', label: 'My questions', short: 'Questions', icon: FileQuestion, end: true },
          { to: '/staff/questions/new', label: 'Add a question', short: 'Add new', icon: PlusCircle },
          { to: '/staff/results', label: 'Class results', short: 'Results', icon: BarChart3 },
          { to: '/staff/leaderboard', label: 'Leaderboard', icon: Trophy },
          { to: '/staff/announcements', label: 'Announcements', icon: Megaphone },
        ],
      },
      {
        label: 'Account',
        items: [
          { to: '/notifications', label: 'Notifications', icon: Bell },
          { to: '/profile', label: 'My profile', icon: UserCircle },
        ],
      },
    ],
    bottom: ['/staff', '/staff/questions', '/staff/questions/new', '/staff/results'],
  },
  admin: {
    groups: [
      {
        label: null,
        items: [{ to: '/admin', label: 'Overview', icon: Home, end: true }],
      },
      {
        label: 'People',
        items: [
          { to: '/admin/students', label: 'Students', icon: GraduationCap },
          { to: '/admin/staff', label: 'Staff', icon: Users },
          { to: '/admin/classes', label: 'Classes', icon: School },
          { to: '/admin/combinations', label: 'Subject combinations', icon: Layers },
        ],
      },
      {
        label: 'Exams',
        items: [
          { to: '/admin/exams', label: 'Exams and results', short: 'Exams', icon: ClipboardList },
          { to: '/admin/leaderboard', label: 'Leaderboard', icon: Trophy },
          { to: '/admin/questions', label: 'Question bank', short: 'Questions', icon: FileQuestion },
          { to: '/admin/exam-banks', label: 'Exam banks', icon: Archive },
          { to: '/admin/subjects', label: 'Subjects and topics', icon: Library },
        ],
      },
      {
        label: 'School',
        items: [
          { to: '/admin/announcements', label: 'Announcements', icon: Megaphone },
          { to: '/admin/codes', label: 'Activation codes', icon: KeyRound },
          { to: '/admin/audit-log', label: 'Audit log', icon: ScrollText },
          { to: '/admin/settings', label: 'Settings', icon: Settings },
          { to: '/profile', label: 'My profile', icon: UserCircle },
        ],
      },
    ],
    bottom: ['/admin', '/admin/students', '/admin/exams', '/admin/questions'],
  },
};

export function flatNav(role) {
  return NAV[role]?.groups.flatMap((g) => g.items) || [];
}
