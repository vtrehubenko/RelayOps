'use client';
import Link from 'next/link';
import { useWorkspace } from '../../../components/app-shell';

export default function DashboardPage() {
  const { active, user } = useWorkspace();
  if (!active) return <p role="status">Opening workspace setup…</p>;
  return (
    <>
      <span className="eyebrow">WORKSPACE OVERVIEW</span>
      <h1>Welcome, {user.name.split(' ')[0]}.</h1>
      <p className="muted mt-3">
        Your workspace is ready. This is where your integrations will take shape.
      </p>
      <section className="panel mt-9 flex flex-wrap items-start justify-between gap-5">
        <div>
          <span className="eyebrow">CURRENT WORKSPACE</span>
          <h2 className="mt-3">{active.name}</h2>
          <p className="mt-2 text-sm muted font-mono break-all">{active.slug}</p>
        </div>
        <span className="badge">{active.role}</span>
      </section>
      <section className="empty-state">
        <span className="empty-icon" aria-hidden="true">
          ↗
        </span>
        <h2>A clean slate for your integrations.</h2>
        <p className="muted max-w-md mx-auto mt-3">
          Configure webhook endpoints and destinations for your workspace. Receiving events and
          delivering them will arrive in later phases.
        </p>
        <Link className="button secondary mt-7" href="/endpoints">
          Manage endpoints →
        </Link>
      </section>
    </>
  );
}
