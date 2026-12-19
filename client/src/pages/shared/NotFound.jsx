import { useAuth, homePathFor } from '../../store/auth';
import { ButtonLink } from '../../components/ui';
import { SchoolMark } from '../../components/SchoolMark';

export default function NotFound() {
  const user = useAuth((s) => s.user);
  return (
    <main className="min-h-screen bg-page flex items-center justify-center p-6">
      <div className="max-w-md w-full">
        <SchoolMark />
        <h1 className="text-2xl mt-8">This page does not exist</h1>
        <p className="text-ink-muted mt-2">
          The link may be old or typed wrongly. If someone sent you this link, ask them to check it.
        </p>
        <ButtonLink to={homePathFor(user)} className="mt-6">
          {user ? 'Go to my home page' : 'Go to the login page'}
        </ButtonLink>
      </div>
    </main>
  );
}
