import { useState, useEffect } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Moon, Sun, LogOut, Menu, Bell, WifiOff } from 'lucide-react';
import { NAV, flatNav } from './nav';
import { SchoolMark } from '../components/SchoolMark';
import { useAuth } from '../store/auth';
import { useTheme } from '../store/ui';
import { api } from '../lib/api';
import { cn, ROLE_LABELS } from '../lib/format';
import { useOnline, useSchool } from '../hooks/useCommon';
import { Modal } from '../components/ui';
import { prefetchPages } from '../lib/prefetch';

function useLogout() {
  const qc = useQueryClient();
  const clear = useAuth((s) => s.clear);
  const navigate = useNavigate();
  return async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      qc.clear();
      clear('You have logged out.');
      navigate('/login', { replace: true });
    }
  };
}

function useUnread() {
  return useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: () => api.get('/notifications/unread-count').then((r) => r.data.unread),
    refetchInterval: 60000,
    staleTime: 30000,
  });
}

function NavItems({ role, onNavigate }) {
  const { data: school } = useSchool();
  return NAV[role].groups.map((group, gi) => (
    <div key={gi} className="mb-4">
      {group.label && <p className="px-3 mb-1 text-[0.8125rem] font-semibold uppercase tracking-wide text-ink-muted">{group.label}</p>}
      <ul className="space-y-0.5">
        {group.items
          .filter((item) => !item.subscriptionOnly || school?.requireSubscription)
          .map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 px-3 min-h-[44px] rounded no-underline font-medium',
                    isActive ? 'bg-brand-soft text-brand-text font-semibold' : 'text-ink hover:bg-subtle'
                  )
                }
              >
                <item.icon aria-hidden className="h-[19px] w-[19px] shrink-0" />
                {item.label}
              </NavLink>
            </li>
          ))}
      </ul>
    </div>
  ));
}

function UserBlock({ user, onLogout }) {
  return (
    <div className="border-t border-line p-3">
      <Link to="/profile" className="flex items-center gap-3 px-2 py-2 rounded no-underline text-ink hover:bg-subtle">
        {user.avatar?.url ? (
          <img src={user.avatar.url} alt="" className="h-9 w-9 rounded object-cover border border-line" />
        ) : (
          <span aria-hidden className="h-9 w-9 rounded bg-subtle border border-line inline-flex items-center justify-center font-semibold">
            {user.name?.[0]}
          </span>
        )}
        <span className="min-w-0">
          <span className="block font-semibold truncate">{user.name}</span>
          <span className="block text-[0.8125rem] text-ink-muted truncate">
            {ROLE_LABELS[user.role]} · {user.regNumber}
          </span>
        </span>
      </Link>
      <button type="button" onClick={onLogout} className="mt-1 w-full flex items-center gap-3 px-3 min-h-[44px] rounded text-ink hover:bg-subtle font-medium">
        <LogOut aria-hidden className="h-[19px] w-[19px]" /> Log out
      </button>
    </div>
  );
}

export function AppLayout() {
  const user = useAuth((s) => s.user);
  const { theme, toggle } = useTheme();
  const logout = useLogout();
  const location = useLocation();
  const online = useOnline();
  const { data: unread = 0 } = useUnread();
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => setMoreOpen(false), [location.pathname]);
  // Fetch the other pages' code in the background so opening them is instant
  useEffect(() => {
    if (user?.role) prefetchPages(user.role);
  }, [user?.role]);
  if (!user) return null;
  const items = flatNav(user.role);
  const bottom = NAV[user.role].bottom.map((to) => items.find((i) => i.to === to)).filter(Boolean);

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 bg-surface border border-line px-3 py-2 rounded">
        Skip to main content
      </a>

      {/* Desktop sidebar */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-64 flex-col bg-surface border-r border-line z-20">
        <div className="px-4 py-4 border-b border-line">
          <SchoolMark />
        </div>
        <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 py-4">
          <NavItems role={user.role} />
        </nav>
        <UserBlock user={user} onLogout={logout} />
      </aside>

      <div className="lg:pl-64">
        {/* Top bar */}
        <header className="sticky top-0 z-10 bg-surface/95 backdrop-blur-sm border-b border-line no-print">
          <div className="flex items-center gap-2 px-4 sm:px-6 h-14">
            <div className="lg:hidden min-w-0 flex-1">
              <SchoolMark />
            </div>
            <div className="hidden lg:block flex-1" />
            {!online && (
              <span className="inline-flex items-center gap-1.5 text-warning font-semibold text-[0.875rem] mr-2">
                <WifiOff className="h-4 w-4" aria-hidden /> Offline
              </span>
            )}
            <Link
              to="/notifications"
              className="relative p-2.5 rounded text-ink hover:bg-subtle"
              aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
            >
              <Bell className="h-5 w-5" aria-hidden />
              {unread > 0 && (
                <span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded bg-danger text-white text-[0.6875rem] font-bold inline-flex items-center justify-center">
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </Link>
            <button type="button" onClick={toggle} className="p-2.5 rounded hover:bg-subtle" aria-label={theme === 'dark' ? 'Use light colours' : 'Use dark colours'}>
              {theme === 'dark' ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
            </button>
          </div>
        </header>

        <main id="main" tabIndex={-1} className="max-w-content mx-auto px-3.5 sm:px-6 py-4 sm:py-6 pb-28 lg:pb-12 focus:outline-none">
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav aria-label="Main" className="lg:hidden fixed bottom-0 inset-x-0 z-20 bg-surface border-t border-line no-print pb-[env(safe-area-inset-bottom)]">
        <ul className="grid grid-cols-5">
          {bottom.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn('flex flex-col items-center justify-center gap-0.5 h-16 no-underline text-[0.75rem] font-semibold', isActive ? 'text-brand-text' : 'text-ink-muted')
                }
              >
                <item.icon aria-hidden className="h-[22px] w-[22px]" />
                <span className="truncate max-w-full px-1">{item.short || item.label}</span>
              </NavLink>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className="w-full flex flex-col items-center justify-center gap-0.5 h-16 text-[0.75rem] font-semibold text-ink-muted"
              aria-haspopup="dialog"
            >
              <Menu aria-hidden className="h-[22px] w-[22px]" />
              More
            </button>
          </li>
        </ul>
      </nav>

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="Menu">
        <nav aria-label="All pages">
          <NavItems role={user.role} onNavigate={() => setMoreOpen(false)} />
        </nav>
        <div className="-mx-5 -mb-4">
          <UserBlock user={user} onLogout={logout} />
        </div>
      </Modal>
    </div>
  );
}
