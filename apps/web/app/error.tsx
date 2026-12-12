'use client';
export default function AppError({ reset }: { reset: () => void }) {
  return (
    <main className="p-10">
      <h1>We couldn’t load this page.</h1>
      <p className="muted my-4">The service may be unavailable. Please try again.</p>
      <button className="button primary" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
