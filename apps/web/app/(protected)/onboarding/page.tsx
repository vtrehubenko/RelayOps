'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useWorkspace } from '../../../components/app-shell';
import { WorkspaceForm } from '../../../components/workspace-form';

export default function OnboardingPage() {
  const { workspaces, select } = useWorkspace();
  const router = useRouter();
  return (
    <div className="max-w-xl">
      <span className="eyebrow">A PLACE FOR YOUR TEAM</span>
      <h1>{workspaces.length ? 'Create another workspace.' : 'Start with a workspace.'}</h1>
      <p className="muted mt-4 leading-relaxed">
        Keep your integration setup in its own space. You’ll be the owner, with access to manage
        workspace settings.
      </p>
      <section className="panel mt-8">
        <WorkspaceForm
          onSuccess={(workspace) => {
            select(workspace.id);
            router.push('/dashboard');
          }}
        />
      </section>
      {workspaces.length > 0 && (
        <Link className="mt-6 inline-block text-sm text-indigo-300" href="/dashboard">
          ← Continue to your workspace
        </Link>
      )}
    </div>
  );
}
