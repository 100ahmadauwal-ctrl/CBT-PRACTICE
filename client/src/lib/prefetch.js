/**
 * Downloads the code of the pages in the user's menu in the background, once the current
 * page has settled, so opening them later is instant (no wait for the page's code).
 * The import paths match the lazy() imports in App.jsx, so the same files are reused.
 */
const PAGES = {
  student: [
    () => import('../pages/student/Exams'),
    () => import('../pages/student/Results'),
    () => import('../pages/shared/Leaderboard'),
    () => import('../pages/student/Practice'),
    () => import('../pages/student/Mock'),
    () => import('../pages/student/PracticeRoom'),
    () => import('../pages/student/Analytics'),
    () => import('../pages/student/History'),
    () => import('../pages/student/Bookmarks'),
    () => import('../pages/student/ExamInstructions'),
    () => import('../pages/student/ExamRoom'),
    () => import('../pages/shared/Announcements'),
    () => import('../pages/shared/Notifications'),
    () => import('../pages/shared/Profile'),
  ],
  staff: [
    () => import('../pages/shared/Questions'),
    () => import('../pages/admin/ExamBanks'),
    () => import('../pages/staff/Results'),
    () => import('../pages/shared/Leaderboard'),
    () => import('../pages/shared/ExamResults'),
    () => import('../pages/shared/QuestionEditor'),
    () => import('../pages/shared/Announcements'),
    () => import('../pages/shared/Notifications'),
    () => import('../pages/shared/Profile'),
  ],
  admin: [
    () => import('../pages/admin/Users'),
    () => import('../pages/admin/Exams'),
    () => import('../pages/admin/ExamDetail'),
    () => import('../pages/shared/Questions'),
    () => import('../pages/shared/Leaderboard'),
    () => import('../pages/admin/Classes'),
    () => import('../pages/admin/Subjects'),
    () => import('../pages/admin/Combinations'),
    () => import('../pages/shared/ExamResults'),
    () => import('../pages/shared/Announcements'),
    () => import('../pages/shared/Notifications'),
    () => import('../pages/admin/Settings'),
  ],
};

const done = new Set();

/** Starts the background downloads for a role (once per role per visit). */
export function prefetchPages(role) {
  const list = PAGES[role];
  if (!list || done.has(role)) return;
  // Respect data-saver mode and very slow connections
  const conn = typeof navigator !== 'undefined' ? navigator.connection : null;
  if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) return;
  done.add(role);

  const idle = (fn) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 1500));
  let i = 0;
  // One page at a time, each when the browser is idle, so the current page is never slowed down
  const next = () => {
    if (i >= list.length) return;
    const load = list[i];
    i += 1;
    load()
      .catch(() => {})
      .finally(() => idle(next));
  };
  // Wait for the first page and its data to finish loading
  setTimeout(() => idle(next), 2500);
}
