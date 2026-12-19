import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth, homePathFor } from '../store/auth';
import { Spinner } from '../components/ui';

export function FullPageLoader({ label = 'Loading…' }) {
  return (
    <div className="min-h-screen flex items-center justify-center text-ink-muted">
      <Spinner label={label} />
    </div>
  );
}

/** Only signed-in users with one of `roles`. Users with a default password go to Change password first. */
export function RequireAuth({ roles, allowPasswordChange = false }) {
  const { user, status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (user.mustChangePassword && !allowPasswordChange) return <Navigate to="/change-password" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homePathFor(user)} replace />;
  return <Outlet />;
}

/** Login and password pages: signed-in users go straight to their home page. */
export function GuestOnly() {
  const { user, status } = useAuth();
  if (status === 'loading') return <FullPageLoader />;
  if (user) return <Navigate to={homePathFor(user)} replace />;
  return <Outlet />;
}

export function HomeRedirect() {
  const { user, status } = useAuth();
  if (status === 'loading') return <FullPageLoader />;
  return <Navigate to={homePathFor(user)} replace />;
}
