'use client';
export default function ProtectedError({ reset }: { reset: () => void }) {
  return (
    <main className="p-10">
      <h1>Unable to load your workspace.</h1>
      <p className="muted my-4">Check that the API is running, then try again.</p>
      <button className="button primary" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
