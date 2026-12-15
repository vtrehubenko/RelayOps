'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useWorkspace } from '../../../components/app-shell';
export default function Workspaces() {
  const { workspaces, active, select } = useWorkspace();
  const router = useRouter();
  return (
    <>
      <div className="page-heading">
        <h1>Workspaces</h1>
        <Link className="button primary" href="/onboarding">
          + Create workspace
        </Link>
      </div>
      <div className="panel">
        {workspaces.map((w) => (
          <div className="directory-row" key={w.id}>
            <div>
              <h2>{w.name}</h2>
              <p className="muted text-xs mt-1">
                {w.role} · {w.slug}
              </p>
            </div>
            {w.id === active?.id ? (
              <Link className="accent text-sm" href="/settings">
                Current · Settings →
              </Link>
            ) : (
              <button
                className="button secondary"
                onClick={() => {
                  select(w.id);
                  router.push('/dashboard');
                }}
              >
                Switch workspace
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
