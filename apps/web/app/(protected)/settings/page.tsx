'use client';
import { useWorkspace } from '../../../components/app-shell';
import { WorkspaceForm } from '../../../components/workspace-form';

export default function SettingsPage() {
  const { active, user } = useWorkspace();
  if (!active) return null;
  return (
    <div className="max-w-2xl">
      <span className="eyebrow">SETTINGS</span>
      <h1>Your workspace, your way.</h1>
      <p className="muted mt-3">Manage the details that make this space yours.</p>
      <section className="panel mt-8">
        <h2>Workspace details</h2>
        <p className="muted text-sm mt-2 mb-7">
          Your workspace URL identifier stays the same when you rename it.
        </p>
        {active.role === 'OWNER' ? (
          <WorkspaceForm key={active.id} workspace={active} />
        ) : (
          <p className="muted">Only the workspace owner can edit these settings.</p>
        )}
      </section>
      <section className="panel mt-6">
        <h2>Your profile</h2>
        <dl className="mt-6 grid grid-cols-[90px_1fr] gap-3 text-sm">
          <dt className="muted">Name</dt>
          <dd>{user.name}</dd>
          <dt className="muted">Email</dt>
          <dd className="break-all">{user.email}</dd>
          <dt className="muted">Role</dt>
          <dd>{active.role}</dd>
        </dl>
      </section>
    </div>
  );
}
