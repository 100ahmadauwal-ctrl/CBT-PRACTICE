/**
 * The app's own logo (an open book with a chalk tick), drawn inline so it is always there:
 * no file to load, nothing to lose. Same artwork as public/logo.svg and the app icons.
 */
export function AppLogo({ className, title }) {
  return (
    <svg viewBox="0 0 64 64" className={className} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <rect width="64" height="64" rx="15" fill="#165E3C" />
      <path d="M30.8 19.6C25.4 16 18.6 14.7 11 15.3v31c7.5-.6 14.3.7 19.8 4.4z" fill="#FFFFFF" />
      <path d="M33.2 19.6C38.6 16 45.4 14.7 53 15.3v31c-7.5-.6-14.3.7-19.8 4.4z" fill="#DCEBE2" />
      <path d="M21.5 32.5l7.5 7.5L45 23.5" fill="none" stroke="#165E3C" strokeWidth="9.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M21.5 32.5l7.5 7.5L45 23.5" fill="none" stroke="#F2B544" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
