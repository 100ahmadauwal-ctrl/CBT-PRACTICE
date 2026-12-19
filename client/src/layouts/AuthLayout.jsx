import { Outlet } from 'react-router-dom';
import { SchoolMark } from '../components/SchoolMark';
import { useSchool } from '../hooks/useCommon';

export function AuthLayout() {
  const { data } = useSchool();
  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-line bg-surface">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4">
          <SchoolMark size="lg" showMotto />
        </div>
      </header>
      <main id="main" className="flex-1 w-full max-w-md mx-auto px-4 py-8 sm:py-14">
        <Outlet />
      </main>
      <footer className="border-t border-line text-[0.875rem] text-ink-muted">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap justify-between gap-2">
          <span>{data?.address}</span>
          <span>Chalkline CBT</span>
        </div>
      </footer>
    </div>
  );
}
